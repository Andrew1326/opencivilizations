/**
 * One connected player: owns their state while they are online and answers
 * every message of the wire protocol. No networking in here, so it can be
 * driven directly from tests; the Colyseus room is a thin shell around it.
 *
 * Messages are handled strictly one after another (see `enqueue`), so a slow
 * database call can never let two requests interleave on the same state.
 */

import { randomUUID } from 'node:crypto';
import type {
  ActionResult, Alliance, BattleCommand, BattleDefender, BattleResult, BattleSetup,
  LeaderboardEntry, PlayerState, ServerMessages,
} from '@shared/types';
import { BATTLE_TICK_RATE } from '@shared/constants';
import { applyAction } from '@shared/game/actions';
import {
  ALLIANCE_NAME_MAX, claimReinforcements, cleanText, createAlliance, createBlocker,
  donateTroop, findMember, joinAlliance, kickMember, leaveAlliance, requestTroops,
  sayInAlliance, syncMember,
} from '@shared/game/alliances';
import { generateBot } from '@shared/game/bases';
import { simulateBattle } from '@shared/game/battle';
import { ageIndex, searchCost } from '@shared/game/formulas';
import {
  applyAbandonedRaid, applyBattleOutcome, applyDefenseOutcome, battleBlocker,
  createMissionBattle, createRaid, makeBotDefender, makePlayerDefender,
} from '@shared/game/raids';
import { advance, cloneState, createInitialState, migrateState } from '@shared/game/state';
import { countRaidableBuildings, type PlayerStore } from '../store/PlayerStore';
import type { AllianceHub } from './AllianceHub';
import { withPlayerLock } from './locks';
import { isRecord, parseAction, parseAllianceOp, parseCommands, parseId, parseSeq } from './validate';

export type Send = <K extends keyof ServerMessages>(type: K, payload: ServerMessages[K]) => void;

/** A finished raid, as the defender needs to hear about it. */
export interface DefenseReport {
  setup: BattleSetup;
  result: BattleResult;
  commands: BattleCommand[];
}

export interface SessionOptions {
  /** Allow the `devGrant` cheat (never in production). */
  dev: boolean;
  /** Is this player connected right now? Connected players are never offered as opponents. */
  isOnline(playerId: string): boolean;
  /**
   * Hand a raid result to a defender who came online while they were being
   * raided. Resolves false when they have no live session. Without this hook
   * such a defender simply keeps their resources.
   */
  deliverDefense?(playerId: string, report: DefenseReport): Promise<boolean>;
  /** Alliances; without a hub the session answers that they are unavailable. */
  alliances?: AllianceHub;
  /** Clock and dice, replaceable in tests. */
  now?(): number;
  random?(): number;
  /** How long changes may wait before they are written (default 1000 ms). */
  saveDelayMs?: number;
}

interface PendingBattle {
  setup: BattleSetup;
  createdAt: number;
  /** Set by `battleBegin`; null while the player is still looking at the base. */
  begunAt: number | null;
  /** The real player being raided, or null for a bot or a mission. */
  defenderId: string | null;
}

/** A recording may claim this much more battle time than really passed. */
export const BATTLE_TIME_SLACK_SECONDS = 5;
/** A raid on a real player must begin this soon after the match was made. */
export const SCOUT_LIMIT_MS = 5 * 60_000;
/** Longest a base stays reserved for one attacker: scouting, the battle, and some slack. */
const RAID_HOLD_MS = SCOUT_LIMIT_MS + 4 * 60_000;

/**
 * Bases that some attacker is looking at or fighting right now, with the time
 * the claim runs out. Nobody else is offered them, so loot is never paid twice.
 */
const underAttack = new Map<string, number>();

function isUnderAttack(playerId: string, now: number): boolean {
  const until = underAttack.get(playerId);
  if (until === undefined) return false;
  if (until > now) return true;
  underAttack.delete(playerId);
  return false;
}

/** For tests. */
export function clearRaidHolds(): void {
  underAttack.clear();
}
export const LEADERBOARD_SIZE = 20;
export const ALLIANCE_LIST_SIZE = 30;
/** Shortest pause between two chat messages of one player. */
const CHAT_GAP_MS = 700;
const OPPONENT_POOL = 20;
/** An opponent is not offered again for this many searches. */
const RECENT_OPPONENTS = 3;

export class GameSession {
  private state: PlayerState | null = null;
  private pending: PendingBattle | null = null;
  private queue: Promise<void> = Promise.resolve();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private closed = false;
  private stopping: Promise<void> | null = null;
  private recent: string[] = [];
  private lastSaidAt = 0;
  private readonly saveDelayMs: number;

  constructor(
    private readonly store: PlayerStore,
    readonly playerId: string,
    private readonly send: Send,
    private readonly options: SessionOptions
  ) {
    this.saveDelayMs = options.saveDelayMs ?? 1000;
  }

  /** True once `stop()` has run: the state is saved and no longer owned here. */
  get stopped(): boolean {
    return this.closed;
  }

  /** The live state (read only, for logs and tests). */
  peek(): PlayerState | null {
    return this.state;
  }

  /** Load the player (or create a new one) and send the first `state`. Rejects if the store fails. */
  start(): Promise<void> {
    const run = this.queue.then(() => this.load());
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Answer one client message. Never rejects; anything wrong becomes an `error` message. */
  handle(type: unknown, payload: unknown): Promise<void> {
    return this.enqueue(async () => {
      if (this.closed) return;
      const state = this.state;
      if (!state) {
        this.fail('NOT_READY', 'The game is still loading');
        return;
      }
      switch (type) {
        case 'action': return this.onAction(state, payload);
        case 'findMatch': return this.onFindMatch(state, payload);
        case 'startMission': return this.onStartMission(state, payload);
        case 'battleBegin': return this.onBattleBegin(payload);
        case 'battleEnd': return this.onBattleEnd(state, payload);
        case 'leaderboard': return this.onLeaderboard();
        case 'alliance': return this.onAlliance(state, payload);
        default: this.fail('UNKNOWN_MESSAGE', 'Unknown message');
      }
    });
  }

  /** Finish timers and send a fresh `state` (the room calls this once a minute). */
  pushState(): Promise<void> {
    return this.enqueue(() => {
      if (this.closed || !this.state) return;
      const now = this.now();
      advance(this.state, now);
      this.sendState(this.state, now);
    });
  }

  /**
   * Apply a raid that just ended against this (connected) player.
   * Resolves false when the session is gone and the caller must use the store.
   */
  receiveDefense(report: DefenseReport): Promise<boolean> {
    let applied = false;
    return this.enqueue(() => {
      if (this.closed || !this.state) return;
      const now = this.now();
      advance(this.state, now);
      // A private copy: the attacker's session keeps the same objects in its own log.
      const copy = JSON.parse(JSON.stringify(report)) as DefenseReport;
      applyDefenseOutcome(this.state, copy.setup, copy.result, copy.commands, now);
      applied = true;
      this.sendState(this.state, now);
      this.scheduleSave();
    }).then(() => applied);
  }

  /** The player left: an unfinished raid counts as a defeat, then everything is saved. */
  stop(): Promise<void> {
    if (!this.stopping) {
      this.stopping = this.enqueue(async () => {
        if (this.state && this.pending && this.pending.begunAt !== null) {
          applyAbandonedRaid(this.state, this.pending.setup);
          this.dirty = true;
        }
        this.release(this.pending);
        this.pending = null;
        this.options.alliances?.unwatch(this.playerId, this.allianceListener);
        this.closed = true;
        if (!(await this.flush())) await this.flush();
      });
    }
    return this.stopping;
  }

  // ------------------------------------------------------------
  // Plumbing
  // ------------------------------------------------------------

  private now(): number {
    return this.options.now ? this.options.now() : Date.now();
  }

  private randomSeed(): number {
    const roll = this.options.random ? this.options.random() : Math.random();
    return Math.floor(roll * 0x100000000) >>> 0;
  }

  private enqueue(task: () => Promise<void> | void): Promise<void> {
    const run = this.queue.then(async () => {
      try {
        await task();
      } catch (error) {
        console.error(`[session ${this.playerId}] request failed`, error);
        this.fail('INTERNAL', 'Something went wrong on the server');
      }
    });
    this.queue = run;
    return run;
  }

  private emit<K extends keyof ServerMessages>(type: K, payload: ServerMessages[K]): void {
    try {
      this.send(type, payload);
    } catch (error) {
      console.error(`[session ${this.playerId}] could not send ${type}`, error);
    }
  }

  private fail(code: string, message: string): void {
    this.emit('error', { code, message });
  }

  private sendState(state: PlayerState, now: number): void {
    this.emit('state', { state, now });
  }

  private async load(): Promise<void> {
    const now = this.now();
    const state = await withPlayerLock(this.playerId, async () => {
      const saved = await this.store.load(this.playerId);
      const migrated = saved ? migrateState(saved, now) : null;
      if (saved && !migrated) {
        console.warn(`[session ${this.playerId}] saved state is not usable, starting over`);
      }
      return migrated ?? createInitialState(this.playerId, now);
    });
    state.id = this.playerId;
    advance(state, now);
    this.state = state;
    this.sendState(state, now);
    await this.enterAlliance(state);
  }

  private scheduleSave(): void {
    this.dirty = true;
    if (this.saveTimer || this.closed) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.enqueue(async () => {
        await this.flush();
      });
    }, this.saveDelayMs);
    this.saveTimer.unref?.();
  }

  /** Write the state now if it has changed. Resolves false when the store refused. */
  private async flush(): Promise<boolean> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.dirty || !this.state) return true;
    this.dirty = false;
    try {
      await this.store.save(this.state);
      return true;
    } catch (error) {
      this.dirty = true;
      console.error(`[session ${this.playerId}] save failed`, error);
      return false;
    }
  }

  /** Let other attackers find this base again. */
  private release(pending: PendingBattle | null): void {
    if (pending?.defenderId) underAttack.delete(pending.defenderId);
  }

  /** Forget the pending battle. Walking out of one that had begun is a defeat. */
  private dropPending(state: PlayerState): void {
    const old = this.pending;
    this.pending = null;
    this.release(old);
    if (old && old.begunAt !== null) {
      applyAbandonedRaid(state, old.setup);
      this.scheduleSave();
    }
  }

  // ------------------------------------------------------------
  // Messages
  // ------------------------------------------------------------

  private onAction(state: PlayerState, payload: unknown): void {
    const seq = isRecord(payload) ? parseSeq(payload.seq) : null;
    if (!isRecord(payload) || seq === null) {
      this.fail('BAD_REQUEST', 'Malformed action message');
      return;
    }
    const now = this.now();
    const action = parseAction(payload.action);
    let result: ActionResult;
    if (!action) {
      result = { ok: false, error: 'Invalid action', events: [] };
    } else {
      try {
        result = applyAction(state, action, now, { dev: this.options.dev });
      } catch (error) {
        console.error(`[session ${this.playerId}] action ${action.type} threw`, error);
        result = { ok: false, error: 'That did not work', events: [] };
      }
    }
    this.emit('actionResult', { seq, result });
    this.sendState(state, now);
    if (result.ok) this.scheduleSave();
  }

  private async onFindMatch(state: PlayerState, payload: unknown): Promise<void> {
    const skip = isRecord(payload) ? payload.skip : undefined;
    const shapeOk = payload === undefined || payload === null || isRecord(payload);
    if (!shapeOk || (skip !== undefined && typeof skip !== 'boolean')) {
      this.fail('BAD_REQUEST', 'Malformed findMatch message');
      return;
    }
    let now = this.now();
    advance(state, now);
    const blocker = battleBlocker(state);
    if (blocker) {
      this.fail('BATTLE_BLOCKED', blocker);
      return;
    }
    const cost = searchCost(state.age);
    if (state.resources.gold < cost) {
      this.fail('NO_GOLD', 'Not enough gold to search for an opponent');
      return;
    }

    // First, so the base just left is free again before a new one is claimed.
    this.dropPending(state);
    const found = await this.pickDefender(state, now);
    now = this.now();
    advance(state, now);
    state.resources.gold -= cost;
    const setup = createRaid(state, found.defender, this.randomSeed(), now);
    this.pending = { setup, createdAt: now, begunAt: null, defenderId: found.playerId };
    this.recent.push(found.defender.id);
    if (this.recent.length > RECENT_OPPONENTS) this.recent.shift();

    this.emit('battleSetup', { setup });
    this.sendState(state, now);
    this.scheduleSave();
  }

  /** A real player who is offline and not just seen, or else a computer rival. */
  private async pickDefender(
    state: PlayerState,
    now: number
  ): Promise<{ defender: BattleDefender; playerId: string | null }> {
    let candidates: PlayerState[] = [];
    try {
      candidates = await this.store.findOpponents({
        excludeId: this.playerId,
        ageIndex: ageIndex(state.age),
        medals: state.medals,
        now,
        limit: OPPONENT_POOL,
      });
    } catch (error) {
      console.error(`[session ${this.playerId}] opponent search failed, using a bot`, error);
    }

    const pool = candidates.filter((c) =>
      c && typeof c.id === 'string' && c.id !== this.playerId &&
      !this.recent.includes(c.id) && !this.options.isOnline(c.id) && !isUnderAttack(c.id, now)
    );
    while (pool.length > 0) {
      const index = Math.min(pool.length - 1, Math.floor((this.options.random ?? Math.random)() * pool.length));
      const [candidate] = pool.splice(index, 1);
      try {
        const rival = migrateState(cloneState(candidate), now);
        if (!rival || !rival.nation) continue;
        advance(rival, now);
        if (rival.shieldUntil > now || countRaidableBuildings(rival) === 0) continue;
        underAttack.set(rival.id, now + RAID_HOLD_MS);
        return { defender: makePlayerDefender(rival, now), playerId: rival.id };
      } catch (error) {
        console.error(`[session ${this.playerId}] skipping unreadable opponent ${candidate.id}`, error);
      }
    }

    const bot = generateBot(this.randomSeed(), state.age, state.medals);
    return { defender: makeBotDefender(bot), playerId: null };
  }

  private onStartMission(state: PlayerState, payload: unknown): void {
    const missionId = isRecord(payload) ? parseId(payload.missionId) : null;
    if (!missionId) {
      this.fail('BAD_REQUEST', 'Malformed startMission message');
      return;
    }
    const now = this.now();
    advance(state, now);
    const setup = createMissionBattle(state, missionId, now);
    if (typeof setup === 'string') {
      this.fail('MISSION_UNAVAILABLE', setup);
      return;
    }
    this.dropPending(state);
    this.pending = { setup, createdAt: now, begunAt: null, defenderId: null };
    this.emit('battleSetup', { setup });
    this.scheduleSave();
  }

  private onBattleBegin(payload: unknown): void {
    const battleId = isRecord(payload) ? parseId(payload.battleId) : null;
    const pending = this.pending;
    if (!battleId || !pending || pending.setup.id !== battleId) {
      this.fail('NO_BATTLE', 'No such battle');
      return;
    }
    if (pending.begunAt !== null) return;
    const now = this.now();
    if (pending.defenderId && now - pending.createdAt > SCOUT_LIMIT_MS) {
      // The base seen back then may be shielded, richer or poorer by now.
      this.release(pending);
      this.pending = null;
      this.fail('BATTLE_EXPIRED', 'That opponent is no longer available');
      return;
    }
    pending.begunAt = now;
  }

  private async onBattleEnd(state: PlayerState, payload: unknown): Promise<void> {
    const battleId = isRecord(payload) ? parseId(payload.battleId) : null;
    const pending = this.pending;
    if (!isRecord(payload) || !battleId || !pending || pending.setup.id !== battleId) {
      this.fail('NO_BATTLE', 'No such battle');
      return;
    }
    this.pending = null;
    const now = this.now();
    advance(state, now);

    const commands = parseCommands(payload.commands);
    const result = commands && pending.begunAt !== null ? simulateBattle(pending.setup, commands) : null;
    const realSeconds = pending.begunAt === null ? 0 : (now - pending.begunAt) / 1000;
    const honest = !!result && result.ticks / BATTLE_TICK_RATE <= realSeconds + BATTLE_TIME_SLACK_SECONDS;
    if (!commands || !result || !honest) {
      this.release(pending);
      applyAbandonedRaid(state, pending.setup);
      this.dirty = true;
      this.fail('INVALID_BATTLE', 'The battle could not be verified');
      this.sendState(state, now);
      await this.flush();
      return;
    }

    const outcome = applyBattleOutcome(state, pending.setup, result, commands, now);
    this.dirty = true;
    this.emit('battleOutcome', { outcome });
    this.sendState(state, now);
    await this.flush();

    if (pending.setup.kind === 'raid') await this.refreshMembership(state);

    if (pending.defenderId) {
      try {
        await this.settleDefense(pending.defenderId, { setup: pending.setup, result, commands }, now);
      } finally {
        this.release(pending);
      }
    }
  }

  /** Tell the raided player what happened: in their live session, or straight in the store. */
  private async settleDefense(defenderId: string, report: DefenseReport, now: number): Promise<void> {
    const deliver = async (): Promise<boolean> =>
      this.options.deliverDefense ? this.options.deliverDefense(defenderId, report) : false;
    try {
      if (await deliver()) return;
      const settled = await withPlayerLock(defenderId, async () => {
        if (this.options.isOnline(defenderId)) return false;
        const saved = await this.store.load(defenderId);
        const defender = saved ? migrateState(saved, now) : null;
        if (!defender) return true;
        advance(defender, now);
        applyDefenseOutcome(defender, report.setup, report.result, report.commands, now);
        await this.store.save(defender);
        return true;
      });
      // They logged in between the two checks: their session has the state now.
      if (!settled) await deliver();
    } catch (error) {
      console.error(`[session ${this.playerId}] could not record the raid for ${defenderId}`, error);
    }
  }

  // ------------------------------------------------------------
  // Alliances
  // ------------------------------------------------------------

  private readonly allianceListener = (alliance: Alliance | null): void => {
    void this.enqueue(() => this.onAllianceNews(alliance));
  };

  /** On login: check the membership still stands, collect donated troops, start listening. */
  private async enterAlliance(state: PlayerState): Promise<void> {
    const hub = this.options.alliances;
    if (!hub) return;
    hub.watch(this.playerId, this.allianceListener);
    try {
      if (!state.allianceId) {
        this.emit('alliance', { alliance: null });
        return;
      }
      await hub.change(state.allianceId, async (alliance) => {
        if (!alliance || !findMember(alliance, this.playerId)) {
          // Removed or disbanded while away.
          state.allianceId = null;
          this.scheduleSave();
          this.emit('alliance', { alliance: null });
          return;
        }
        const arrived = claimReinforcements(alliance, state);
        if (arrived) this.scheduleSave();
        if (syncMember(alliance, state)) await hub.publish(alliance);
        else if (arrived) await hub.saveQuietly(alliance);
        this.emit('alliance', { alliance });
        if (arrived) this.sendState(state, this.now());
      });
    } catch (error) {
      console.error(`[session ${this.playerId}] could not load the alliance`, error);
    }
  }

  /** Something changed in the alliance (or this player is out of it). */
  private async onAllianceNews(alliance: Alliance | null): Promise<void> {
    const state = this.state;
    const hub = this.options.alliances;
    if (this.closed || !state || !hub) return;
    if (!alliance) {
      if (state.allianceId) {
        state.allianceId = null;
        this.scheduleSave();
        this.sendState(state, this.now());
      }
      this.emit('alliance', { alliance: null });
      return;
    }
    if (state.allianceId !== alliance.id) return;
    const waiting = alliance.chat.some((m) => m.from === this.playerId && m.request && m.request.claimed < m.request.filled.length);
    if (!waiting) {
      this.emit('alliance', { alliance });
      return;
    }
    await hub.change(alliance.id, async (fresh) => {
      if (!fresh) return;
      if (claimReinforcements(fresh, state)) {
        await hub.saveQuietly(fresh);
        this.scheduleSave();
        this.sendState(state, this.now());
      }
      this.emit('alliance', { alliance: fresh });
    });
  }

  /** Keep the member list's medals and age current. */
  private async refreshMembership(state: PlayerState): Promise<void> {
    const hub = this.options.alliances;
    if (!hub || !state.allianceId) return;
    try {
      await hub.change(state.allianceId, async (alliance) => {
        if (alliance && syncMember(alliance, state)) await hub.publish(alliance);
      });
    } catch (error) {
      console.error(`[session ${this.playerId}] could not update the alliance`, error);
    }
  }

  private async onAlliance(state: PlayerState, payload: unknown): Promise<void> {
    const hub = this.options.alliances;
    if (!hub) {
      this.fail('ALLIANCE', 'Alliances are not available on this server');
      return;
    }
    const request = parseAllianceOp(payload);
    if (!request) {
      this.fail('BAD_REQUEST', 'Malformed alliance message');
      return;
    }
    const now = this.now();
    advance(state, now);
    const refuse = (message: string): void => this.fail('ALLIANCE', message);

    if (request.op === 'list') {
      this.emit('allianceList', { entries: await hub.store.list(ALLIANCE_LIST_SIZE) });
      return;
    }

    if (request.op === 'create') {
      const blocker = createBlocker(state, request.name);
      if (blocker) return refuse(blocker);
      const name = cleanText(request.name, ALLIANCE_NAME_MAX);
      await hub.reserveName(name.toLowerCase(), async () => {
        if (await hub.store.findByName(name)) return refuse('That name is taken');
        const id = `a_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
        const alliance = createAlliance(state, id, name, request.description, now);
        if (typeof alliance === 'string') return refuse(alliance);
        await hub.publish(alliance);
        this.sendState(state, now);
        await this.saveNow();
      });
      return;
    }

    if (request.op === 'join') {
      if (state.allianceId && state.allianceId !== request.allianceId) return refuse('Leave your alliance first');
      await hub.change(request.allianceId, async (alliance) => {
        if (!alliance) return refuse('That alliance no longer exists');
        const error = joinAlliance(alliance, state, now);
        if (error) return refuse(error);
        await hub.publish(alliance);
        this.sendState(state, now);
        await this.saveNow();
      });
      return;
    }

    // Everything below needs a membership.
    const allianceId = state.allianceId;
    if (!allianceId) return refuse('You are not in an alliance');
    if (request.op === 'say') {
      if (now - this.lastSaidAt < CHAT_GAP_MS) return refuse('Slow down a little');
      this.lastSaidAt = now;
    }

    await hub.change(allianceId, async (alliance) => {
      if (!alliance || !findMember(alliance, this.playerId)) {
        state.allianceId = null;
        this.emit('alliance', { alliance: null });
        this.sendState(state, now);
        await this.saveNow();
        return;
      }
      switch (request.op) {
        case 'leave': {
          const empty = leaveAlliance(alliance, state, now);
          if (empty) await hub.disband(alliance);
          else await hub.publish(alliance);
          this.emit('alliance', { alliance: null });
          break;
        }
        case 'kick': {
          const error = kickMember(alliance, this.playerId, request.memberId, now);
          if (error) return refuse(error);
          await hub.publish(alliance, [request.memberId]);
          return;
        }
        case 'say': {
          const error = sayInAlliance(alliance, state, request.text, now);
          if (error) return refuse(error);
          await hub.publish(alliance);
          return;
        }
        case 'request': {
          const error = requestTroops(alliance, state, now);
          if (error) return refuse(error);
          await hub.publish(alliance);
          break;
        }
        case 'donate': {
          const error = donateTroop(alliance, state, request.messageId, request.unit);
          if (error) return refuse(error);
          await hub.publish(alliance);
          break;
        }
      }
      this.sendState(state, now);
      await this.saveNow();
    });
  }

  private async saveNow(): Promise<void> {
    this.dirty = true;
    await this.flush();
  }

  private async onLeaderboard(): Promise<void> {
    await this.flush();
    const rows = await this.store.top(LEADERBOARD_SIZE);
    const entries: LeaderboardEntry[] = rows.map((row) => {
      const entry: LeaderboardEntry = { name: row.name, nation: row.nation, age: row.age, medals: row.medals };
      if (row.playerId === this.playerId) entry.you = true;
      return entry;
    });
    this.emit('leaderboard', { entries });
  }
}
