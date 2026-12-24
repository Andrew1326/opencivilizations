/**
 * Balance check: plays every campaign mission with an army a player of that
 * age could field and prints how it went.
 *
 * Run: npx tsx scripts/balance.ts
 */

import type { Age, ArmyCounts, BattleCommand, BattleSetup, UnitType } from '../../shared/types';
import { AGE_ORDER, BUILDINGS, UNITS, emptyArmy } from '../../shared/constants';
import { CAMPAIGN, missionBase } from '../../shared/game/bases';
import { simulateBattle } from '../../shared/game/battle';
import { maxBuildingLevel } from '../../shared/game/formulas';

/** A sensible army for someone who has just finished building up in `age`. */
function armyFor(age: Age, effort: number): { army: ArmyCounts; levels: ArmyCounts } {
  const idx = AGE_ORDER.indexOf(age);
  const barracksAge = AGE_ORDER[Math.max(1, idx)];
  const count = (type: 'barracks' | 'stable' | 'castle' | 'factory' | 'airfield'): number =>
    BUILDINGS[type].limits[Math.max(1, idx)] ?? 0;
  const cap = (type: 'barracks' | 'stable' | 'castle' | 'factory' | 'airfield'): number => {
    const spec = BUILDINGS[type].armyCapacity!;
    const level = Math.max(1, Math.round(maxBuildingLevel(type, barracksAge) * effort));
    return count(type) * (spec[0] + spec[1] * level);
  };
  const space = Math.floor(cap('barracks') + cap('stable') + cap('castle') + cap('factory') + cap('airfield'));
  const barracksLevel = Math.max(1, Math.round(maxBuildingLevel('barracks', barracksAge) * effort));

  const army = emptyArmy();
  let left = space;
  const take = (unit: UnitType, share: number): void => {
    const n = Math.floor((space * share) / UNITS[unit].space);
    const fit = Math.min(n, Math.floor(left / UNITS[unit].space));
    army[unit] += fit;
    left -= fit * UNITS[unit].space;
  };
  if (count('airfield') > 0) take('bomber', 0.15);
  if (count('factory') > 0) take('tank', 0.3);
  if (count('stable') > 0) take('cavalry', 0.2);
  if (barracksLevel >= 4) take('catapult', 0.15);
  if (barracksLevel >= 2) take('archer', 0.3);
  army.warrior += left;

  const smith = idx >= 2 ? Math.max(1, Math.round(maxBuildingLevel('blacksmith', age) * effort)) : 0;
  const levels = emptyArmy();
  for (const unit of Object.keys(levels) as UnitType[]) levels[unit] = Math.min(8, smith + 1);
  return { army, levels };
}

/** Drop everything on one side, tough units first. */
function commandsFor(setup: BattleSetup): BattleCommand[] {
  let maxRow = 0;
  let minCol = 99;
  let maxCol = 0;
  for (const b of setup.defender.buildings) {
    const size = BUILDINGS[b.type].width;
    maxRow = Math.max(maxRow, b.row + size);
    minCol = Math.min(minCol, b.col);
    maxCol = Math.max(maxCol, b.col + size);
  }
  const row = Math.min(42, maxRow + 2.5);
  const mid = (minCol + maxCol) / 2;
  const order: UnitType[] = ['tank', 'cavalry', 'warrior', 'catapult', 'archer', 'bomber'];
  const commands: BattleCommand[] = [];
  let tick = 0;
  for (const unit of order) {
    for (let i = 0; i < setup.attacker.army[unit]; i++) {
      const spread = ((i % 9) - 4) * 0.9;
      const back = unit === 'archer' || unit === 'catapult' ? 0.4 : 0;
      commands.push({ tick, type: 'deploy', unit, row: Math.min(42.5, row + back), col: mid + spread });
      if (i % 3 === 2) tick += 2;
    }
    tick += 10;
  }
  return commands;
}

const rows: string[] = [];
for (const m of CAMPAIGN) {
  const cells: string[] = [];
  for (const effort of [0.5, 1]) {
    const { army, levels } = armyFor(m.age, effort);
    const setup: BattleSetup = {
      id: 'sim', kind: 'campaign', seed: m.seed, missionId: m.id,
      defender: {
        id: m.id, name: m.name, nation: null, age: m.age, medals: 0, isBot: true,
        buildings: missionBase(m), loot: m.loot, hpBonus: 0, defenseBonus: 0,
      },
      attacker: { id: 'p', name: 'p', nation: null, army, unitLevels: levels, damageBonus: 0, lootBonus: 0 },
    };
    const started = Date.now();
    const result = simulateBattle(setup, commandsFor(setup));
    const ms = Date.now() - started;
    if (!result) {
      cells.push('ILLEGAL');
      continue;
    }
    const sent = Object.values(result.deployed).reduce((a, b) => a + b, 0);
    const lost = Object.values(result.losses).reduce((a, b) => a + b, 0);
    cells.push(`${result.stars}* ${String(result.destruction).padStart(3)}% lost ${lost}/${sent} ${(result.ticks / 20).toFixed(0)}s ${ms}ms`);
  }
  const base = missionBase(m);
  const walls = base.filter((b) => b.type === 'wall').length;
  const towers = base.filter((b) => BUILDINGS[b.type].defense).length;
  rows.push(
    `${m.id.padEnd(4)} ${m.name.padEnd(18)} ${m.age.padEnd(13)} bld ${String(base.length - walls).padStart(2)} walls ${String(walls).padStart(3)} def ${towers} | half: ${cells[0].padEnd(34)} | full: ${cells[1]}`
  );
}
console.log(rows.join('\n'));
