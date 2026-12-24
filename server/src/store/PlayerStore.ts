/**
 * Where player states live. The game logic only ever talks to this interface,
 * so tests (and `MONGODB_URI=memory`) can run without a database.
 */

import type { Age, Nation, PlayerState } from '@shared/types';
import { AGE_ORDER } from '@shared/constants';
import { isComplete } from '@shared/game/formulas';

export interface OpponentQuery {
  /** The player who is searching: never returned. */
  excludeId: string;
  /** Position of the searcher's age in AGE_ORDER; opponents are within one age of it. */
  ageIndex: number;
  medals: number;
  now: number;
  limit: number;
}

export interface LeaderboardRow {
  playerId: string;
  name: string;
  nation: Nation | null;
  age: Age;
  medals: number;
}

export interface PlayerStore {
  /** The saved state exactly as stored (not migrated, not advanced), or null. */
  load(playerId: string): Promise<PlayerState | null>;
  save(state: PlayerState): Promise<void>;
  /**
   * Real players worth raiding: nation chosen, no active shield, a base of at
   * least MIN_OPPONENT_BUILDINGS buildings, age within one of the searcher's.
   * Nearest medal count first.
   */
  findOpponents(query: OpponentQuery): Promise<PlayerState[]>;
  /** Players who finished setup, most medals first. */
  top(limit: number): Promise<LeaderboardRow[]>;
  close(): Promise<void>;
}

/** A base smaller than this is not offered to raiders. */
export const MIN_OPPONENT_BUILDINGS = 4;

/** Finished buildings other than walls: what makes a base worth a raid. */
export function countRaidableBuildings(state: PlayerState): number {
  let n = 0;
  for (const b of state.buildings) if (b.type !== 'wall' && isComplete(b)) n++;
  return n;
}

/** The ages a player of `ageIndex` may be matched against. */
export function opponentAges(ageIndex: number): Age[] {
  return AGE_ORDER.filter((_, index) => Math.abs(index - ageIndex) <= 1);
}
