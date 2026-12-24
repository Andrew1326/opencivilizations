/**
 * Computer-controlled bases: the campaign missions and the rival chiefs that
 * fill the map when no real player is available to raid.
 */

import type { Age, BuildingData, BuildingType, CampaignMission, Nation, Resources } from '../types';
import { AGE_ORDER, ALL_BUILDING_TYPES, BUILDINGS, GRID_SIZE, NATIONS } from '../constants';
import { Rng } from '../rng';
import { ageIndex, buildingLimit, isBuildingUnlocked, maxBuildingLevel } from './formulas';

export interface BaseSpec {
  age: Age;
  strength: number;   // 0 = a few huts, 1 = everything the age allows, fully upgraded
  seed: number;
}

const CORE_TYPES: BuildingType[] = ['castle', 'storage', 'tower'];
const FILL_ORDER: BuildingType[] = [
  'tower', 'barracks', 'goldMine', 'farm', 'oilWell', 'stable', 'factory', 'airfield',
  'temple', 'library', 'market', 'blacksmith', 'university', 'dataCentre', 'house',
];

class Plot {
  private taken = new Uint8Array(GRID_SIZE * GRID_SIZE);   // any building
  private solid = new Uint8Array(GRID_SIZE * GRID_SIZE);   // non-wall buildings
  readonly buildings: BuildingData[] = [];
  private counter = 0;

  canPut(type: BuildingType, row: number, col: number): boolean {
    const size = BUILDINGS[type].width;
    if (row < 1 || col < 1 || row + size > GRID_SIZE - 1 || col + size > GRID_SIZE - 1) return false;
    for (let r = row; r < row + size; r++) {
      for (let c = col; c < col + size; c++) {
        if (this.taken[r * GRID_SIZE + c]) return false;
      }
    }
    if (type === 'wall') return true;
    for (let r = row - 1; r <= row + size; r++) {
      for (let c = col - 1; c <= col + size; c++) {
        if (this.solid[r * GRID_SIZE + c]) return false;
      }
    }
    return true;
  }

  put(type: BuildingType, row: number, col: number, level: number): void {
    const size = BUILDINGS[type].width;
    for (let r = row; r < row + size; r++) {
      for (let c = col; c < col + size; c++) {
        this.taken[r * GRID_SIZE + c] = 1;
        if (type !== 'wall') this.solid[r * GRID_SIZE + c] = 1;
      }
    }
    this.buildings.push({ id: `${type}_${this.counter++}`, type, row, col, level });
  }

  bounds(): { r0: number; c0: number; r1: number; c1: number } {
    let r0 = GRID_SIZE, c0 = GRID_SIZE, r1 = 0, c1 = 0;
    for (const b of this.buildings) {
      if (b.type === 'wall') continue;
      const size = BUILDINGS[b.type].width;
      r0 = Math.min(r0, b.row);
      c0 = Math.min(c0, b.col);
      r1 = Math.max(r1, b.row + size - 1);
      c1 = Math.max(c1, b.col + size - 1);
    }
    return { r0, c0, r1, c1 };
  }
}

/** Every tile, nearest to the centre first (ties broken by the seed). */
function spiral(rng: Rng): Array<[number, number]> {
  const mid = GRID_SIZE / 2;
  const cells: Array<[number, number, number]> = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const d = Math.max(Math.abs(r - mid), Math.abs(c - mid)) + rng.next() * 0.9;
      cells.push([r, c, d]);
    }
  }
  cells.sort((a, b) => a[2] - b[2]);
  return cells.map(([r, c]) => [r, c]);
}

function placeNearest(plot: Plot, order: Array<[number, number]>, type: BuildingType, level: number): boolean {
  const half = BUILDINGS[type].width / 2;
  for (const [r, c] of order) {
    const row = Math.round(r - half);
    const col = Math.round(c - half);
    if (plot.canPut(type, row, col)) {
      plot.put(type, row, col, level);
      return true;
    }
  }
  return false;
}

/** Lay walls on the outline of a rectangle. Returns how many were placed. */
function wallRing(plot: Plot, r0: number, c0: number, r1: number, c1: number, level: number, budget: number): number {
  const ring: Array<[number, number]> = [];
  for (let c = c0; c <= c1; c++) ring.push([r0, c], [r1, c]);
  for (let r = r0 + 1; r < r1; r++) ring.push([r, c0], [r, c1]);
  const free = ring.filter(([r, c]) => plot.canPut('wall', r, c));
  if (free.length === 0 || free.length > budget) return 0;
  for (const [r, c] of free) plot.put('wall', r, c, level);
  return free.length;
}

export function generateBase(spec: BaseSpec): BuildingData[] {
  const rng = new Rng(spec.seed);
  const strength = Math.min(1, Math.max(0, spec.strength));
  const plot = new Plot();
  const order = spiral(rng);

  const levelFor = (type: BuildingType): number => {
    const max = maxBuildingLevel(type, spec.age);
    if (BUILDINGS[type].fixedLevel) return max;
    const wanted = 1 + (max - 1) * strength * (0.75 + rng.next() * 0.25);
    return Math.min(max, Math.max(1, Math.round(wanted)));
  };
  const countFor = (type: BuildingType): number => {
    const limit = buildingLimit(type, spec.age);
    if (limit === 0) return 0;
    return Math.min(limit, Math.max(strength > 0.25 ? 1 : 0, Math.round(limit * (0.25 + 0.75 * strength))));
  };

  const centre = Math.floor(GRID_SIZE / 2) - 2;
  plot.put('townCenter', centre, centre, levelFor('townCenter'));

  const want = new Map<BuildingType, number>();
  for (const type of ALL_BUILDING_TYPES) {
    if (type === 'townCenter' || type === 'wall') continue;
    if (isBuildingUnlocked(type, spec.age)) want.set(type, countFor(type));
  }
  // The weakest camps still need something to raid.
  if ((want.get('farm') ?? 0) === 0) want.set('farm', 1);
  if ((want.get('house') ?? 0) === 0) want.set('house', 1);

  // Core: the valuables and half the towers, hugged by the first wall.
  for (const type of CORE_TYPES) {
    const total = want.get(type) ?? 0;
    const inside = type === 'tower' ? Math.ceil(total / 2) : total;
    let placed = 0;
    for (let i = 0; i < inside; i++) {
      if (placeNearest(plot, order, type, levelFor(type))) placed++;
    }
    want.set(type, total - placed);
  }

  let wallBudget = Math.round(buildingLimit('wall', spec.age) * (0.35 + 0.65 * strength));
  if (strength < 0.15) wallBudget = 0;
  const wallLevel = levelFor('wall');
  if (wallBudget > 0) {
    const core = plot.bounds();
    wallBudget -= wallRing(plot, core.r0 - 1, core.c0 - 1, core.r1 + 1, core.c1 + 1, wallLevel, wallBudget);
  }

  for (const type of FILL_ORDER) {
    const total = want.get(type) ?? 0;
    for (let i = 0; i < total; i++) placeNearest(plot, order, type, levelFor(type));
  }

  if (wallBudget > 0 && strength >= 0.6) {
    const all = plot.bounds();
    wallRing(plot, all.r0 - 1, all.c0 - 1, all.r1 + 1, all.c1 + 1, wallLevel, wallBudget);
  }

  return plot.buildings;
}

// ------------------------------------------------------------
// Loot and names
// ------------------------------------------------------------

/** What a computer base of this age is worth, before any multiplier. */
export function baseLoot(age: Age, factor = 1): Resources {
  const idx = ageIndex(age);
  const main = Math.round((250 * Math.pow(2, idx) * factor) / 10) * 10;
  const oil = idx >= ageIndex('industrial') ? Math.round((main * 0.25) / 10) * 10 : 0;
  return { food: main, gold: main, oil };
}

const NAME_START = ['Ald', 'Bren', 'Cor', 'Dav', 'Eld', 'Fen', 'Gar', 'Hal', 'Ivo', 'Jor', 'Kel', 'Lor', 'Mar', 'Nor', 'Orl', 'Per', 'Quin', 'Ros', 'Sig', 'Tor', 'Ul', 'Val', 'Wen', 'Yar', 'Zan'];
const NAME_END = ['a', 'an', 'ar', 'en', 'ia', 'in', 'is', 'on', 'or', 'us', 'wyn', 'ric', 'mund', 'hild'];
const TITLES = ['Chief', 'Warden', 'Captain', 'Elder', 'Marshal', 'Consul', 'Regent', 'Baron'];

export interface BotProfile {
  id: string;
  name: string;
  nation: Nation;
  age: Age;
  medals: number;
  buildings: BuildingData[];
  loot: Resources;
}

/** A rival of roughly the player's own strength. */
export function generateBot(seed: number, playerAge: Age, playerMedals: number): BotProfile {
  const rng = new Rng(seed);
  const idx = ageIndex(playerAge);
  const roll = rng.next();
  const botIdx = Math.min(AGE_ORDER.length - 1, Math.max(0, idx + (roll < 0.25 ? -1 : roll > 0.85 ? 1 : 0)));
  const age = AGE_ORDER[botIdx];
  const strength = 0.3 + rng.next() * 0.6;
  const nations = Object.keys(NATIONS) as Nation[];
  return {
    id: `bot_${seed.toString(36)}`,
    name: `${rng.pick(TITLES)} ${rng.pick(NAME_START)}${rng.pick(NAME_END)}`,
    nation: rng.pick(nations),
    age,
    medals: Math.max(0, Math.round(playerMedals + (rng.next() - 0.5) * 80)),
    buildings: generateBase({ age, strength, seed: seed ^ 0x51ed }),
    loot: baseLoot(age, 0.6 + strength),
  };
}

// ------------------------------------------------------------
// Campaign
// ------------------------------------------------------------

function mission(index: number, name: string, blurb: string, age: Age, strength: number, crowns: number): CampaignMission {
  return {
    id: `m${index}`,
    name,
    blurb,
    age,
    strength,
    seed: 7919 * index + 104729,
    loot: baseLoot(age, 0.7 + strength),
    crowns,
  };
}

export const CAMPAIGN: CampaignMission[] = [
  mission(1, 'Raider Camp', 'A few huts and no guards. A good first target.', 'stone', 0.1, 5),
  mission(2, 'Hillside Hamlet', 'A growing village with full granaries.', 'stone', 0.6, 5),
  mission(3, 'The Palisade', 'Their Town Center hides behind a wall.', 'stone', 1, 8),
  mission(4, 'Bronze Ford', 'A watch tower guards the river crossing.', 'bronze', 0.45, 8),
  mission(5, 'Watchtower Ridge', 'Walls, a tower and a trained garrison town.', 'bronze', 1, 10),
  mission(6, 'Iron Gate', 'Two towers cover each other. Bring archers.', 'iron', 0.55, 10),
  mission(7, "Smith's Hold", 'Thick walls around a rich forge town.', 'iron', 1, 12),
  mission(8, 'Marble Quarter', 'A wealthy trading city with three towers.', 'classical', 0.55, 12),
  mission(9, 'Horse Lords', 'Their riders are gone. Their gold is not.', 'classical', 1, 15),
  mission(10, 'Stone Keep', 'A castle watches every approach.', 'medieval', 0.55, 15),
  mission(11, 'The Citadel', 'Double walls and a fully manned castle.', 'medieval', 1, 20),
  mission(12, 'Powder Works', 'Heavily upgraded towers. Break them with siege.', 'gunpowder', 0.8, 20),
  mission(13, "Scholar's Reach", 'A fortified university city.', 'enlightenment', 0.8, 25),
  mission(14, 'Iron Works', 'Smokestacks and the first oil.', 'industrial', 0.6, 25),
  mission(15, 'Black Gold', 'Oil fields behind rings of guns.', 'industrial', 1, 30),
  mission(16, 'Air Command', 'An airfield ringed with defenses.', 'modern', 0.85, 35),
  mission(17, 'The Mainframe', 'A data centre fortress.', 'digital', 0.7, 40),
  mission(18, 'Last Bastion', 'The strongest base there is.', 'digital', 1, 60),
];

export function getMission(id: string): CampaignMission | undefined {
  return CAMPAIGN.find((m) => m.id === id);
}

/** A mission opens once the one before it has at least one star. */
export function isMissionUnlocked(progress: Record<string, number>, id: string): boolean {
  const index = CAMPAIGN.findIndex((m) => m.id === id);
  if (index < 0) return false;
  if (index === 0) return true;
  return (progress[CAMPAIGN[index - 1].id] ?? 0) >= 1;
}

export function missionBase(m: CampaignMission): BuildingData[] {
  return generateBase({ age: m.age, strength: m.strength, seed: m.seed });
}
