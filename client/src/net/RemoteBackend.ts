/**
 * Online mode: the server owns the state; the client sends requests and
 * mirrors what comes back.
 */

import * as Colyseus from 'colyseus.js';
import type {
  ActionResult, Alliance, AllianceOp, AllianceSummary, BattleCommand, BattleOutcome,
  BattleSetup, GameAction, GameEvent, LeaderboardEntry, PlayerState, ServerMessages,
} from '@shared/types';
import { advance } from '@shared/game/state';
import type { GameBackend } from './Backend';
import { getGuestId } from './LocalBackend';

const CONNECT_TIMEOUT = 4000;
const REQUEST_TIMEOUT = 10000;
/** The server's close code for "this settlement was opened somewhere else". */
const CLOSE_REPLACED = 4101;

interface Waiter<T> {
  resolve: (value: T) => void;
  reject: (error: Error) => void;
  timer: number;
}

export function defaultServerUrl(): string {
  const fromEnv = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (fromEnv) return fromEnv;
  const secure = location.protocol === 'https:';
  if (import.meta.env.DEV) return `ws://${location.hostname}:2567`;
  return `${secure ? 'wss' : 'ws'}://${location.host}`;
}

export class RemoteBackend implements GameBackend {
  readonly online = true;
  private room!: Colyseus.Room;
  private state!: PlayerState;
  private clockOffset = 0;
  private seq = 0;
  private actionWaiters = new Map<number, Waiter<ActionResult>>();
  private setupWaiter: Waiter<BattleSetup> | null = null;
  private outcomeWaiter: Waiter<BattleOutcome> | null = null;
  private boardWaiter: Waiter<LeaderboardEntry[]> | null = null;
  private listWaiter: Waiter<AllianceSummary[]> | null = null;
  private alliance: Alliance | null = null;
  private allianceListeners: Array<(alliance: Alliance | null) => void> = [];
  private refusalListeners: Array<(message: string) => void> = [];
  private listeners: Array<(state: PlayerState) => void> = [];
  private disconnectListeners: Array<(replaced: boolean) => void> = [];

  /** Resolves once the first state has arrived; rejects if the server is unreachable. */
  static async connect(url: string = defaultServerUrl()): Promise<RemoteBackend> {
    const backend = new RemoteBackend();
    const client = new Colyseus.Client(url);
    const joined = client.joinOrCreate('game', { guestId: getGuestId() });
    const timeout = new Promise<never>((_, reject) => {
      window.setTimeout(() => reject(new Error('Server did not answer')), CONNECT_TIMEOUT);
    });
    backend.room = await Promise.race([joined, timeout]);
    await backend.listen();
    return backend;
  }

  private listen(): Promise<void> {
    return new Promise((resolve, reject) => {
      let ready = false;
      const timer = window.setTimeout(() => reject(new Error('No state from the server')), CONNECT_TIMEOUT);

      this.room.onMessage('state', (message: ServerMessages['state']) => {
        this.state = message.state;
        this.clockOffset = message.now - Date.now();
        if (!ready) {
          ready = true;
          window.clearTimeout(timer);
          resolve();
        }
        for (const listener of this.listeners) listener(this.state);
      });

      this.room.onMessage('actionResult', (message: ServerMessages['actionResult']) => {
        const waiter = this.actionWaiters.get(message.seq);
        if (!waiter) return;
        this.actionWaiters.delete(message.seq);
        window.clearTimeout(waiter.timer);
        waiter.resolve(message.result);
      });

      this.room.onMessage('battleSetup', (message: ServerMessages['battleSetup']) => {
        this.settle(this.setupWaiter, message.setup);
        this.setupWaiter = null;
      });

      this.room.onMessage('battleOutcome', (message: ServerMessages['battleOutcome']) => {
        this.settle(this.outcomeWaiter, message.outcome);
        this.outcomeWaiter = null;
      });

      this.room.onMessage('leaderboard', (message: ServerMessages['leaderboard']) => {
        this.settle(this.boardWaiter, message.entries);
        this.boardWaiter = null;
      });

      this.room.onMessage('alliance', (message: ServerMessages['alliance']) => {
        this.alliance = message.alliance;
        for (const listener of this.allianceListeners) listener(this.alliance);
      });

      this.room.onMessage('allianceList', (message: ServerMessages['allianceList']) => {
        this.settle(this.listWaiter, message.entries);
        this.listWaiter = null;
      });

      this.room.onMessage('error', (message: ServerMessages['error']) => {
        const error = new Error(message.message || 'Server error');
        if (message.code === 'ALLIANCE') {
          // Alliance requests are not awaited one by one: show the reason.
          if (this.listWaiter) {
            window.clearTimeout(this.listWaiter.timer);
            this.listWaiter.reject(error);
            this.listWaiter = null;
          }
          for (const listener of this.refusalListeners) listener(error.message);
          return;
        }
        // Any other error answers whichever request is waiting.
        for (const waiter of [this.setupWaiter, this.outcomeWaiter, this.boardWaiter]) {
          if (waiter) {
            window.clearTimeout(waiter.timer);
            waiter.reject(error);
          }
        }
        this.setupWaiter = this.outcomeWaiter = this.boardWaiter = null;
      });

      this.room.onLeave((code) => {
        if (!ready) reject(new Error('Disconnected'));
        for (const listener of this.disconnectListeners) listener(code === CLOSE_REPLACED);
      });
    });
  }

  private settle<T>(waiter: Waiter<T> | null, value: T): void {
    if (!waiter) return;
    window.clearTimeout(waiter.timer);
    waiter.resolve(value);
  }

  private wait<T>(assign: (waiter: Waiter<T>) => void): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('The server did not answer')), REQUEST_TIMEOUT);
      assign({ resolve, reject, timer });
    });
  }

  getState(): PlayerState {
    return this.state;
  }

  now(): number {
    return Date.now() + this.clockOffset;
  }

  dispatch(action: GameAction): Promise<ActionResult> {
    const seq = ++this.seq;
    const promise = this.wait<ActionResult>((waiter) => this.actionWaiters.set(seq, waiter));
    this.room.send('action', { seq, action });
    return promise.catch((error: Error) => ({ ok: false, error: error.message, events: [] }));
  }

  findMatch(skip: boolean): Promise<BattleSetup> {
    const promise = this.wait<BattleSetup>((waiter) => { this.setupWaiter = waiter; });
    this.room.send('findMatch', { skip });
    return promise;
  }

  startMission(missionId: string): Promise<BattleSetup> {
    const promise = this.wait<BattleSetup>((waiter) => { this.setupWaiter = waiter; });
    this.room.send('startMission', { missionId });
    return promise;
  }

  battleBegin(battleId: string): void {
    this.room.send('battleBegin', { battleId });
  }

  battleEnd(battleId: string, commands: BattleCommand[]): Promise<BattleOutcome> {
    const promise = this.wait<BattleOutcome>((waiter) => { this.outcomeWaiter = waiter; });
    this.room.send('battleEnd', { battleId, commands });
    return promise;
  }

  leaderboard(): Promise<LeaderboardEntry[]> {
    const promise = this.wait<LeaderboardEntry[]>((waiter) => { this.boardWaiter = waiter; });
    this.room.send('leaderboard', {});
    return promise;
  }

  tick(): GameEvent[] {
    // Display only: the server finishes the same timers on its side.
    return advance(this.state, this.now());
  }

  onState(listener: (state: PlayerState) => void): void {
    this.listeners.push(listener);
  }

  onDisconnect(listener: (replaced: boolean) => void): void {
    this.disconnectListeners.push(listener);
  }

  getAlliance(): Alliance | null {
    return this.alliance;
  }

  sendAlliance(op: AllianceOp): void {
    this.room.send('alliance', op);
  }

  listAlliances(): Promise<AllianceSummary[]> {
    const promise = this.wait<AllianceSummary[]>((waiter) => { this.listWaiter = waiter; });
    this.room.send('alliance', { op: 'list' });
    return promise;
  }

  onAlliance(listener: (alliance: Alliance | null) => void): void {
    this.allianceListeners.push(listener);
  }

  onRefusal(listener: (message: string) => void): void {
    this.refusalListeners.push(listener);
  }
}
