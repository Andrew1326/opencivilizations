/**
 * The one shared object between the Phaser scenes and the HTML interface:
 * current state, the backend, and a small event bus.
 */

import type {
  Alliance, BattleOutcome, BattleReplay, BattleResult, BattleSetup, BuildingType, GameAction, GameEvent, PlayerState, UnitType,
} from '@shared/types';
import type { GameBackend } from './net/Backend';

export interface AppEvents {
  state: PlayerState;
  /** Fired about once a second so countdowns can refresh. */
  second: number;
  gameEvents: GameEvent[];
  toast: { text: string; kind: 'info' | 'error' | 'good' };
  /** A building was selected on the map (null = nothing). */
  select: string | null;
  /** Start placing a new building / moving an existing one / stop. */
  place: BuildingType | null;
  move: string | null;
  /** The map reports what it is placing or moving, and whether the spot is valid. */
  placing: { type: BuildingType; moving: boolean; valid: boolean } | null;
  confirmPlace: null;
  /** Centre the camera on a building. */
  focus: string;
  battle: { setup: BattleSetup; replay?: BattleReplay };
  battleHud: BattleHudState | null;
  /** Interface -> battle: pick a troop, end the battle, change replay speed. */
  battleSelect: UnitType;
  battleStop: null;
  battleSpeed: number;
  /** Battle -> interface: it is over. `outcome` is missing for replays. */
  battleResult: { setup: BattleSetup; result: BattleResult; outcome: BattleOutcome | null; replay: boolean; storageFull?: boolean };
  home: null;
  /** The connection is gone. `replaced`: the settlement was opened on another device. */
  disconnected: { replaced: boolean };
  /** The player's alliance changed (new message, member, request...). */
  alliance: Alliance | null;
}

export interface BattleHudState {
  setup: BattleSetup;
  replay: boolean;
  started: boolean;
  ended: boolean;
  secondsLeft: number;
  stars: number;
  destruction: number;
  loot: { food: number; gold: number; oil: number };
  remaining: Record<UnitType, number>;
  selected: UnitType | null;
  speed: number;
}

type Listener<T> = (payload: T) => void;

const ALLIANCE_SEEN_KEY = 'opencivilizations_alliance_seen';

class App {
  backend!: GameBackend;
  private listeners = new Map<string, Set<Listener<unknown>>>();

  get state(): PlayerState {
    return this.backend.getState();
  }

  now(): number {
    return this.backend.now();
  }

  /** The player's alliance (always null offline). */
  get alliance(): Alliance | null {
    return this.backend.getAlliance?.() ?? null;
  }

  /** Chat messages from others that arrived since the chat was last open. */
  allianceUnread(): number {
    const alliance = this.alliance;
    if (!alliance) return 0;
    const seen = Number(localStorage.getItem(ALLIANCE_SEEN_KEY) ?? 0);
    const me = this.state.id;
    return alliance.chat.filter((m) => m.at > seen && m.from !== me && m.kind !== 'notice').length;
  }

  markAllianceRead(): void {
    const chat = this.alliance?.chat;
    if (!chat || chat.length === 0) return;
    localStorage.setItem(ALLIANCE_SEEN_KEY, String(chat[chat.length - 1].at));
  }

  on<K extends keyof AppEvents>(event: K, listener: Listener<AppEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(listener as Listener<unknown>);
    return () => set?.delete(listener as Listener<unknown>);
  }

  emit<K extends keyof AppEvents>(event: K, payload: AppEvents[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of [...set]) listener(payload);
  }

  toast(text: string, kind: 'info' | 'error' | 'good' = 'info'): void {
    this.emit('toast', { text, kind });
  }

  /** Send an action; shows the reason when it is refused. */
  async act(action: GameAction, quiet = false): Promise<boolean> {
    const result = await this.backend.dispatch(action);
    if (result.events.length > 0) this.emit('gameEvents', result.events);
    if (!result.ok && !quiet) this.toast(result.error ?? 'That did not work', 'error');
    return result.ok;
  }

  start(backend: GameBackend): void {
    this.backend = backend;
    backend.onState((state) => this.emit('state', state));
    backend.onDisconnect((replaced) => this.emit('disconnected', { replaced }));
    backend.onAlliance?.((alliance) => this.emit('alliance', alliance));
    backend.onRefusal?.((message) => this.toast(message, 'error'));

    let lastSecond = 0;
    window.setInterval(() => {
      const events = backend.tick();
      if (events.length > 0) {
        this.emit('gameEvents', events);
        this.emit('state', this.state);
      }
      const second = Math.floor(this.now() / 1000);
      if (second !== lastSecond) {
        lastSecond = second;
        this.emit('second', second);
      }
    }, 250);
  }
}

export const app = new App();
