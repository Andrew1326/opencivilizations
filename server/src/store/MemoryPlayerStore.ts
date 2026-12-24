/**
 * Player store that keeps everything in a Map. Nothing survives a restart:
 * for tests and for trying the server without MongoDB.
 */

import type { PlayerState } from '@shared/types';
import { cloneState } from '@shared/game/state';
import {
  countRaidableBuildings, MIN_OPPONENT_BUILDINGS, opponentAges,
  type LeaderboardRow, type OpponentQuery, type PlayerStore,
} from './PlayerStore';

export class MemoryPlayerStore implements PlayerStore {
  private players = new Map<string, PlayerState>();

  get size(): number {
    return this.players.size;
  }

  async load(playerId: string): Promise<PlayerState | null> {
    const state = this.players.get(playerId);
    return state ? cloneState(state) : null;
  }

  async save(state: PlayerState): Promise<void> {
    this.players.set(state.id, cloneState(state));
  }

  async findOpponents(query: OpponentQuery): Promise<PlayerState[]> {
    const ages = new Set<string>(opponentAges(query.ageIndex));
    const found: PlayerState[] = [];
    for (const state of this.players.values()) {
      if (state.id === query.excludeId) continue;
      if (!state.nation) continue;
      if (state.shieldUntil > query.now) continue;
      if (!ages.has(state.age)) continue;
      if (countRaidableBuildings(state) < MIN_OPPONENT_BUILDINGS) continue;
      found.push(state);
    }
    found.sort((a, b) => Math.abs(a.medals - query.medals) - Math.abs(b.medals - query.medals));
    return found.slice(0, Math.max(0, query.limit)).map(cloneState);
  }

  async top(limit: number): Promise<LeaderboardRow[]> {
    return [...this.players.values()]
      .filter((state) => state.nation)
      .sort((a, b) => b.medals - a.medals)
      .slice(0, Math.max(0, Math.floor(limit)))
      .map((state) => ({
        playerId: state.id,
        name: state.name,
        nation: state.nation,
        age: state.age,
        medals: state.medals,
      }));
  }

  async close(): Promise<void> {
    // Nothing to release.
  }
}
