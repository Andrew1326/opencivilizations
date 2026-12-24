/**
 * Small builders shared by the test files.
 */

import type {
  Age, ArmyCounts, BattleCommand, BattleSetup, BuildingData, BuildingType,
  Nation, PlayerState, Resources, UnitType,
} from '@shared/types';
import { AGE_ORDER, emptyArmy } from '@shared/constants';
import { createInitialState } from '@shared/game/state';
import { storageCaps } from '@shared/game/formulas';

export const T0 = 1_750_000_000_000;
export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;

/** A brand-new player (no nation yet), created at T0. */
export function fresh(id = 'tester', now = T0): PlayerState {
  return createInitialState(id, now);
}

/** A new player who has already picked a name and a nation. */
export function settled(nation: Nation = 'persians', id = 'tester', now = T0): PlayerState {
  const state = createInitialState(id, now);
  state.name = 'Tester';
  state.nation = nation;
  return state;
}

let counter = 0;

/** Put a finished building straight into the state (no rules checked). */
export function give(state: PlayerState, type: BuildingType, row: number, col: number, level = 1): BuildingData {
  const building: BuildingData = { id: `t_${type}_${++counter}`, type, row, col, level };
  state.buildings.push(building);
  return building;
}

/** Jump to an age the way `advance` would leave it. */
export function setAge(state: PlayerState, age: Age): void {
  state.age = age;
  const tc = state.buildings.find((b) => b.type === 'townCenter');
  if (tc) tc.level = AGE_ORDER.indexOf(age) + 1;
}

/** Fill every store to its cap. */
export function fillStores(state: PlayerState): Resources {
  state.resources = { ...storageCaps(state) };
  return state.resources;
}

export function armyOf(counts: Partial<ArmyCounts>): ArmyCounts {
  return { ...emptyArmy(), ...counts };
}

export function levelsOf(level = 1): ArmyCounts {
  const levels = emptyArmy();
  for (const unit of Object.keys(levels) as UnitType[]) levels[unit] = level;
  return levels;
}

export interface SetupOptions {
  buildings: BuildingData[];
  army?: Partial<ArmyCounts>;
  unitLevel?: number;
  age?: Age;
  loot?: Partial<Resources>;
  seed?: number;
  damageBonus?: number;
  lootBonus?: number;
  hpBonus?: number;
  defenseBonus?: number;
  kind?: 'raid' | 'campaign';
}

/** A battle against a hand-made base. */
export function makeSetup(options: SetupOptions): BattleSetup {
  return {
    id: 'battle_test',
    kind: options.kind ?? 'raid',
    seed: options.seed ?? 12345,
    defender: {
      id: 'defender',
      name: 'Defender',
      nation: null,
      age: options.age ?? 'stone',
      medals: 0,
      isBot: true,
      buildings: options.buildings,
      loot: { food: 0, gold: 0, oil: 0, ...options.loot },
      hpBonus: options.hpBonus ?? 0,
      defenseBonus: options.defenseBonus ?? 0,
    },
    attacker: {
      id: 'attacker',
      name: 'Attacker',
      nation: null,
      army: armyOf(options.army ?? {}),
      unitLevels: levelsOf(options.unitLevel ?? 1),
      damageBonus: options.damageBonus ?? 0,
      lootBonus: options.lootBonus ?? 0,
    },
  };
}

let buildingCounter = 0;

/** A finished building for a hand-made base. */
export function building(type: BuildingType, row: number, col: number, level = 1): BuildingData {
  return { id: `b_${type}_${++buildingCounter}`, type, row, col, level };
}

/** Drop `count` troops of one type at the same spot, all on `tick`. */
export function drop(unit: UnitType, count: number, row: number, col: number, tick = 0): BattleCommand[] {
  const commands: BattleCommand[] = [];
  for (let i = 0; i < count; i++) commands.push({ tick, type: 'deploy', unit, row, col });
  return commands;
}
