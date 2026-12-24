/**
 * What the game needs from "the world": the player's state and the handful of
 * requests that change it. Implemented by the server connection and by the
 * offline (local save) mode.
 */

import type {
  ActionResult, Alliance, AllianceOp, AllianceSummary, BattleCommand, BattleOutcome,
  BattleSetup, GameAction, GameEvent, LeaderboardEntry, PlayerState,
} from '@shared/types';

export interface GameBackend {
  readonly online: boolean;
  getState(): PlayerState;
  /** Current time on the authority's clock (ms). */
  now(): number;
  dispatch(action: GameAction): Promise<ActionResult>;
  findMatch(skip: boolean): Promise<BattleSetup>;
  startMission(missionId: string): Promise<BattleSetup>;
  battleBegin(battleId: string): void;
  battleEnd(battleId: string, commands: BattleCommand[]): Promise<BattleOutcome>;
  leaderboard(): Promise<LeaderboardEntry[]>;
  /** Finish local timers for display. Returns what completed. */
  tick(): GameEvent[];
  onState(listener: (state: PlayerState) => void): void;
  /** `replaced`: the same settlement was opened somewhere else. */
  onDisconnect(listener: (replaced: boolean) => void): void;
  /** Wipe the save and start over (offline only). */
  reset?(): void;

  // Alliances exist only online; the offline backend leaves these out.
  /** The player's alliance, or null when in none. */
  getAlliance?(): Alliance | null;
  /** Ask for a change; the answer arrives through `onAlliance` (or `onRefusal`). */
  sendAlliance?(op: AllianceOp): void;
  listAlliances?(): Promise<AllianceSummary[]>;
  onAlliance?(listener: (alliance: Alliance | null) => void): void;
  /** The server said no to something that nobody was waiting on. */
  onRefusal?(listener: (message: string) => void): void;
}
