/**
 * Offline mode: the same game rules, run in the browser against a local save.
 */

import type {
  ActionResult, BattleCommand, BattleOutcome, BattleSetup, GameAction, GameEvent,
  LeaderboardEntry, PlayerState,
} from '@shared/types';
import { GUEST_ID_KEY, STORAGE_KEY } from '@shared/constants';
import { applyAction } from '@shared/game/actions';
import { advance, createInitialState, migrateState } from '@shared/game/state';
import { generateBot } from '@shared/game/bases';
import { simulateBattle } from '@shared/game/battle';
import { searchCost } from '@shared/game/formulas';
import {
  applyBattleOutcome, battleBlocker, createMissionBattle, createRaid, makeBotDefender,
} from '@shared/game/raids';
import { Rng, hashString } from '@shared/rng';
import type { GameBackend } from './Backend';

const GUEST_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;

/**
 * The id this browser plays as. Online it works like a password: whoever has
 * it plays this settlement, so it is drawn from the secure random source.
 */
export function getGuestId(): string {
  let id = localStorage.getItem(GUEST_ID_KEY);
  if (!id || !GUEST_ID_PATTERN.test(id)) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(GUEST_ID_KEY, id);
  }
  return id;
}

/** Play as another settlement from now on (a code copied from another device). False when it is not a code. */
export function useGuestId(code: string): boolean {
  const id = code.trim();
  if (!GUEST_ID_PATTERN.test(id)) return false;
  localStorage.setItem(GUEST_ID_KEY, id);
  return true;
}

export class LocalBackend implements GameBackend {
  readonly online = false;
  private state: PlayerState;
  private pending: BattleSetup | null = null;
  private listeners: Array<(state: PlayerState) => void> = [];
  private saveTimer: number | null = null;
  private readonly dev: boolean;

  constructor(dev = false) {
    this.dev = dev;
    this.state = this.load();
    advance(this.state, Date.now());
  }

  private load(): PlayerState {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const state = migrateState(JSON.parse(raw), Date.now());
        if (state) return state;
      }
    } catch (error) {
      console.warn('Could not read the save, starting fresh', error);
    }
    return createInitialState(getGuestId(), Date.now());
  }

  private save(): void {
    if (this.saveTimer !== null) return;
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (error) {
        console.warn('Could not save', error);
      }
    }, 300);
  }

  private changed(): void {
    this.save();
    for (const listener of this.listeners) listener(this.state);
  }

  getState(): PlayerState {
    return this.state;
  }

  now(): number {
    return Date.now();
  }

  async dispatch(action: GameAction): Promise<ActionResult> {
    const result = applyAction(this.state, action, Date.now(), { dev: this.dev });
    this.changed();
    return result;
  }

  async findMatch(_skip: boolean): Promise<BattleSetup> {
    const now = Date.now();
    advance(this.state, now);
    const blocker = battleBlocker(this.state);
    if (blocker) throw new Error(blocker);
    const cost = searchCost(this.state.age);
    if (this.state.resources.gold < cost) throw new Error('Not enough gold to scout');
    this.state.resources.gold -= cost;
    const seed = (Math.random() * 0xffffffff) >>> 0;
    const bot = generateBot(seed, this.state.age, this.state.medals);
    this.pending = createRaid(this.state, makeBotDefender(bot), seed, now);
    this.changed();
    return this.pending;
  }

  async startMission(missionId: string): Promise<BattleSetup> {
    const now = Date.now();
    advance(this.state, now);
    const setup = createMissionBattle(this.state, missionId, now);
    if (typeof setup === 'string') throw new Error(setup);
    this.pending = setup;
    this.changed();
    return setup;
  }

  battleBegin(_battleId: string): void {
    // Nothing to record offline.
  }

  async battleEnd(battleId: string, commands: BattleCommand[]): Promise<BattleOutcome> {
    const setup = this.pending;
    if (!setup || setup.id !== battleId) throw new Error('No such battle');
    this.pending = null;
    const result = simulateBattle(setup, commands);
    if (!result) throw new Error('The battle could not be verified');
    const outcome = applyBattleOutcome(this.state, setup, result, commands, Date.now());
    this.changed();
    return outcome;
  }

  async leaderboard(): Promise<LeaderboardEntry[]> {
    // Offline there are only computer rivals to compare with.
    const rng = new Rng(hashString(this.state.id));
    const entries: LeaderboardEntry[] = [];
    for (let i = 0; i < 14; i++) {
      const bot = generateBot(rng.int(1, 1e9), this.state.age, 0);
      entries.push({ name: bot.name, nation: bot.nation, age: bot.age, medals: 40 + i * 35 + rng.int(0, 30) });
    }
    entries.push({ name: this.state.name || 'You', nation: this.state.nation, age: this.state.age, medals: this.state.medals, you: true });
    return entries.sort((a, b) => b.medals - a.medals);
  }

  tick(): GameEvent[] {
    const events = advance(this.state, Date.now());
    if (events.length > 0) this.save();
    return events;
  }

  onState(listener: (state: PlayerState) => void): void {
    this.listeners.push(listener);
  }

  onDisconnect(): void {
    // Offline never disconnects.
  }

  reset(): void {
    localStorage.removeItem(STORAGE_KEY);
    this.state = createInitialState(getGuestId(), Date.now());
    this.pending = null;
    this.changed();
  }
}
