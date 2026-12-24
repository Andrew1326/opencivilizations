/**
 * Derived values: everything that is computed from a player's state and the
 * balance tables. Pure functions, shared by client and server.
 */

import type {
  Age, BuildingData, BuildingType, PlayerState, ResourceCost, Resources,
  ResourceType, TechId, UnitType,
} from '../types';
import {
  AGES, AGE_ORDER, BUILDINGS, UNITS, TECHS, MAX_BUILDING_LEVEL,
  UPGRADE_COST_MULTIPLIER, BUILD_TIME_MULTIPLIER, PRODUCTION_RATE_MULTIPLIER,
  STORAGE_MULTIPLIER, BUILDING_HP_MULTIPLIER, DEFENSE_DAMAGE_MULTIPLIER,
  BUILDING_REFUND_RATE, PRODUCER_BUFFER_HOURS, STORAGE_OIL_SHARE, DATA_CENTRE_BONUS,
  BASE_WORKERS, SECONDS_PER_CROWN, NODE_BASE_REWARD, NODE_REWARD_GROWTH,
  BLESSING_BASE_COST, BLESSING_VALUES, MARKET_BASE_RATE, MARKET_RATE_PER_LEVEL,
  RESEARCH_BASE_COST, RESEARCH_COST_GROWTH, RESEARCH_BASE_TIME, RESEARCH_TIME_GROWTH,
  MAX_TECH_LEVEL, LIBRARY_TECH_CAP, MAX_UNIT_LEVEL, UNIT_LEVEL_MULTIPLIER,
  UNIT_UPGRADE_COST_FACTOR, UNIT_UPGRADE_COST_GROWTH, UNIT_UPGRADE_BASE_TIME,
  UNIT_UPGRADE_TIME_GROWTH, SEARCH_BASE_COST, nationBonus,
} from '../constants';

export function ageIndex(age: Age): number {
  return AGE_ORDER.indexOf(age);
}

export function nextAge(age: Age): Age | null {
  return AGE_ORDER[ageIndex(age) + 1] ?? null;
}

/** Round to two significant-ish digits so prices read cleanly (1 234 -> 1 230). */
export function tidy(value: number): number {
  if (value < 100) return Math.round(value);
  if (value < 1000) return Math.round(value / 5) * 5;
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)) - 2);
  return Math.round(value / magnitude) * magnitude;
}

// ------------------------------------------------------------
// Buildings
// ------------------------------------------------------------

export function isBuildingUnlocked(type: BuildingType, age: Age): boolean {
  return ageIndex(age) >= ageIndex(BUILDINGS[type].availableFrom);
}

export function buildingLimit(type: BuildingType, age: Age): number {
  return BUILDINGS[type].limits[ageIndex(age)] ?? 0;
}

export function countBuildings(buildings: BuildingData[], type: BuildingType): number {
  let n = 0;
  for (const b of buildings) if (b.type === type) n++;
  return n;
}

/** Highest level a building may reach in the given age. */
export function maxBuildingLevel(type: BuildingType, age: Age): number {
  const def = BUILDINGS[type];
  if (def.fixedLevel) return ageIndex(age) + 1;
  const cap = ageIndex(age) - ageIndex(def.availableFrom) + 2;
  return Math.max(1, Math.min(MAX_BUILDING_LEVEL, cap));
}

/** Gold needed to reach `level` (1 = initial build). */
export function buildingCost(type: BuildingType, level: number = 1): number {
  return tidy(BUILDINGS[type].cost * Math.pow(UPGRADE_COST_MULTIPLIER, level - 1));
}

/** Seconds needed to reach `level`, before speed bonuses. */
export function baseBuildTime(type: BuildingType, level: number = 1): number {
  return Math.round(BUILDINGS[type].buildTime * Math.pow(BUILD_TIME_MULTIPLIER, level - 1));
}

export function buildSpeedBonus(state: PlayerState): number {
  return nationBonus(state.nation, 'buildSpeed') + techBonus(state, 'engineering');
}

export function buildTime(state: PlayerState, type: BuildingType, level: number = 1): number {
  const base = baseBuildTime(type, level);
  return Math.max(0, Math.round(base / (1 + buildSpeedBonus(state) / 100)));
}

/** Gold returned when a building at `level` is demolished. */
export function buildingRefund(type: BuildingType, level: number): number {
  let total = 0;
  for (let l = 1; l <= level; l++) total += buildingCost(type, l);
  return Math.floor(total * BUILDING_REFUND_RATE);
}

export function buildingMaxHp(type: BuildingType, level: number, age: Age, bonusPercent = 0): number {
  const base = type === 'townCenter'
    ? AGES[age].townCenterHp
    : BUILDINGS[type].hp * Math.pow(BUILDING_HP_MULTIPLIER, level - 1);
  return Math.round(base * (1 + bonusPercent / 100));
}

export function defenseDamage(type: BuildingType, level: number, bonusPercent = 0): number {
  const def = BUILDINGS[type].defense;
  if (!def) return 0;
  return def.damage * Math.pow(DEFENSE_DAMAGE_MULTIPLIER, level - 1) * (1 + bonusPercent / 100);
}

export function isComplete(b: BuildingData): boolean {
  return !b.constructionEndsAt;
}

export function isBusy(b: BuildingData): boolean {
  return !!b.constructionEndsAt || !!b.upgradeEndsAt;
}

export function findBuilding(state: PlayerState, id: string): BuildingData | undefined {
  return state.buildings.find((b) => b.id === id);
}

/** Highest completed level of a building type the player owns (0 if none). */
export function bestLevel(state: PlayerState, type: BuildingType): number {
  let best = 0;
  for (const b of state.buildings) {
    if (b.type === type && isComplete(b) && b.level > best) best = b.level;
  }
  return best;
}

// ------------------------------------------------------------
// Workers
// ------------------------------------------------------------

export function totalWorkers(state: PlayerState): number {
  let n = BASE_WORKERS;
  for (const b of state.buildings) if (b.type === 'house' && isComplete(b)) n++;
  return n;
}

export function busyWorkers(state: PlayerState): number {
  let n = 0;
  for (const b of state.buildings) {
    if (isBusy(b) && !BUILDINGS[b.type].instant) n++;
  }
  if (state.ageAdvance) n++;
  return n;
}

export function freeWorkers(state: PlayerState): number {
  return totalWorkers(state) - busyWorkers(state);
}

// ------------------------------------------------------------
// Technology and blessings
// ------------------------------------------------------------

export function techLevel(state: PlayerState, tech: TechId): number {
  return state.techs[tech] ?? 0;
}

export function techBonus(state: PlayerState, tech: TechId): number {
  return techLevel(state, tech) * TECHS[tech].perLevel;
}

/** Highest level any technology may be researched to right now. */
export function maxTechLevel(state: PlayerState): number {
  const library = bestLevel(state, 'library');
  if (library === 0) return 0;
  const fromLibrary = Math.min(LIBRARY_TECH_CAP, library);
  const fromUniversity = bestLevel(state, 'university') > 0 ? MAX_TECH_LEVEL - LIBRARY_TECH_CAP : 0;
  return Math.min(MAX_TECH_LEVEL, fromLibrary + (fromLibrary >= LIBRARY_TECH_CAP ? fromUniversity : 0));
}

export function researchCost(toLevel: number): ResourceCost {
  const amount = tidy(RESEARCH_BASE_COST * Math.pow(RESEARCH_COST_GROWTH, toLevel - 1));
  return { food: amount, gold: amount };
}

export function researchTime(toLevel: number): number {
  return Math.round(RESEARCH_BASE_TIME * Math.pow(RESEARCH_TIME_GROWTH, toLevel - 1));
}

export function activeBlessing(state: PlayerState, now: number): PlayerState['blessing'] {
  return state.blessing && state.blessing.endsAt > now ? state.blessing : null;
}

export function blessingBonus(state: PlayerState, id: 'harvest' | 'valor' | 'aegis', now: number): number {
  const active = activeBlessing(state, now);
  return active && active.id === id ? BLESSING_VALUES[id] : 0;
}

export function blessingCost(age: Age): number {
  return tidy(BLESSING_BASE_COST * Math.pow(ageIndex(age) + 1, 1.5));
}

// ------------------------------------------------------------
// Production and storage
// ------------------------------------------------------------

export function productionBonus(state: PlayerState, resource: ResourceType, now: number): number {
  let bonus = nationBonus(state.nation, 'resourceProduction') + blessingBonus(state, 'harvest', now);
  if (resource === 'food') bonus += techBonus(state, 'irrigation');
  if (resource === 'gold') bonus += techBonus(state, 'prospecting');
  bonus += bestLevel(state, 'dataCentre') * DATA_CENTRE_BONUS;
  return bonus;
}

/** Units per hour a single producer makes (0 while it is being built). */
export function productionRate(state: PlayerState, b: BuildingData, now: number): number {
  const def = BUILDINGS[b.type];
  if (!def.produces || !def.productionRate || !isComplete(b)) return 0;
  const base = def.productionRate * Math.pow(PRODUCTION_RATE_MULTIPLIER, b.level - 1);
  return base * (1 + productionBonus(state, def.produces, now) / 100);
}

/** How much a producer can hold before it stops working. */
export function producerCapacity(b: BuildingData): number {
  const def = BUILDINGS[b.type];
  if (!def.productionRate) return 0;
  const base = def.productionRate * Math.pow(PRODUCTION_RATE_MULTIPLIER, b.level - 1);
  return Math.round(base * PRODUCER_BUFFER_HOURS);
}

/** Resources waiting inside a producer. */
export function producerStored(state: PlayerState, b: BuildingData, now: number): number {
  const rate = productionRate(state, b, now);
  if (rate <= 0 || b.lastCollectedAt === undefined) return 0;
  const hours = Math.max(0, now - b.lastCollectedAt) / 3_600_000;
  return Math.min(producerCapacity(b), Math.floor(rate * hours));
}

export function hourlyProduction(state: PlayerState, now: number): Resources {
  const total: Resources = { food: 0, gold: 0, oil: 0 };
  for (const b of state.buildings) {
    const produces = BUILDINGS[b.type].produces;
    if (produces) total[produces] += productionRate(state, b, now);
  }
  return { food: Math.round(total.food), gold: Math.round(total.gold), oil: Math.round(total.oil) };
}

export function storageCaps(state: PlayerState): Resources {
  const age = AGES[state.age];
  let extra = 0;
  for (const b of state.buildings) {
    const base = BUILDINGS[b.type].storage;
    if (base && isComplete(b)) extra += base * Math.pow(STORAGE_MULTIPLIER, b.level - 1);
  }
  const mult = 1 + nationBonus(state.nation, 'storageCapacity') / 100;
  const main = Math.round((age.storageCap + extra) * mult);
  const oil = age.oilCap > 0 ? Math.round((age.oilCap + extra * STORAGE_OIL_SHARE) * mult) : 0;
  return { food: main, gold: main, oil };
}

export function canAfford(resources: Resources, cost: ResourceCost): boolean {
  return (
    resources.food >= (cost.food ?? 0) &&
    resources.gold >= (cost.gold ?? 0) &&
    resources.oil >= (cost.oil ?? 0)
  );
}

export function pay(resources: Resources, cost: ResourceCost): void {
  resources.food -= cost.food ?? 0;
  resources.gold -= cost.gold ?? 0;
  resources.oil -= cost.oil ?? 0;
}

/** Add resources up to the storage caps. Returns what actually fitted. */
export function grant(state: PlayerState, amount: ResourceCost): Resources {
  const caps = storageCaps(state);
  const added: Resources = { food: 0, gold: 0, oil: 0 };
  for (const key of ['food', 'gold', 'oil'] as ResourceType[]) {
    const want = amount[key] ?? 0;
    if (want <= 0) continue;
    const room = Math.max(0, caps[key] - state.resources[key]);
    const take = Math.min(room, Math.floor(want));
    state.resources[key] += take;
    added[key] = take;
  }
  return added;
}

export function nodeReward(age: Age): number {
  return tidy(NODE_BASE_REWARD * Math.pow(NODE_REWARD_GROWTH, ageIndex(age)));
}

export function marketRate(state: PlayerState): number {
  const level = bestLevel(state, 'market');
  if (level === 0) return 0;
  return Math.min(1, MARKET_BASE_RATE + MARKET_RATE_PER_LEVEL * level);
}

// ------------------------------------------------------------
// Timers and crowns
// ------------------------------------------------------------

export function rushCost(msRemaining: number): number {
  if (msRemaining <= 0) return 0;
  return Math.max(1, Math.ceil(msRemaining / 1000 / SECONDS_PER_CROWN));
}

// ------------------------------------------------------------
// Army
// ------------------------------------------------------------

export function armyCapacity(state: PlayerState): number {
  let cap = 0;
  for (const b of state.buildings) {
    const spec = BUILDINGS[b.type].armyCapacity;
    if (spec && isComplete(b)) cap += spec[0] + spec[1] * b.level;
  }
  return cap + techLevel(state, 'logistics') * TECHS.logistics.perLevel;
}

export function armySpaceUsed(state: PlayerState): number {
  let used = 0;
  for (const unit of Object.keys(state.army) as UnitType[]) {
    used += state.army[unit] * UNITS[unit].space;
  }
  for (const job of state.training) used += UNITS[job.unit].space;
  return used;
}

export function armySize(state: PlayerState): number {
  let n = 0;
  for (const unit of Object.keys(state.army) as UnitType[]) n += state.army[unit];
  return n;
}

/** Can this unit be trained (its building exists at the needed level)? */
export function isUnitUnlocked(state: PlayerState, unit: UnitType): boolean {
  const def = UNITS[unit];
  return bestLevel(state, def.trainedAt) >= def.requiresLevel;
}

export function trainingTime(state: PlayerState, unit: UnitType): number {
  const bonus = nationBonus(state.nation, 'unitTraining');
  return Math.max(1, Math.round(UNITS[unit].trainingTime / (1 + bonus / 100)));
}

export function unitHp(unit: UnitType, level: number): number {
  return Math.round(UNITS[unit].hp * Math.pow(UNIT_LEVEL_MULTIPLIER, level - 1));
}

export function unitDamage(unit: UnitType, level: number, bonusPercent = 0): number {
  return UNITS[unit].damage * Math.pow(UNIT_LEVEL_MULTIPLIER, level - 1) * (1 + bonusPercent / 100);
}

export function maxUnitLevel(state: PlayerState): number {
  const smith = bestLevel(state, 'blacksmith');
  return smith === 0 ? 1 : Math.min(MAX_UNIT_LEVEL, smith + 1);
}

export function unitUpgradeCost(unit: UnitType, toLevel: number): ResourceCost {
  const base = (UNITS[unit].cost.food ?? 0) + (UNITS[unit].cost.gold ?? 0) + (UNITS[unit].cost.oil ?? 0);
  const food = tidy(base * UNIT_UPGRADE_COST_FACTOR * Math.pow(UNIT_UPGRADE_COST_GROWTH, toLevel - 2));
  return { food, gold: tidy(food * 0.6) };
}

export function unitUpgradeTime(toLevel: number): number {
  return Math.round(UNIT_UPGRADE_BASE_TIME * Math.pow(UNIT_UPGRADE_TIME_GROWTH, toLevel - 2));
}

/** Percent bonus to troop damage when this player attacks. */
export function attackDamageBonus(state: PlayerState, now: number): number {
  return nationBonus(state.nation, 'combatDamage') + techBonus(state, 'tactics') + blessingBonus(state, 'valor', now);
}

export function lootBonus(state: PlayerState): number {
  return nationBonus(state.nation, 'lootBonus') + techBonus(state, 'plunder');
}

export function defenderHpBonus(state: PlayerState, now: number): number {
  return nationBonus(state.nation, 'buildingHp') + techBonus(state, 'masonry') + blessingBonus(state, 'aegis', now);
}

export function defenderDamageBonus(state: PlayerState, now: number): number {
  return techBonus(state, 'ballistics') + blessingBonus(state, 'aegis', now);
}

export function searchCost(age: Age): number {
  return SEARCH_BASE_COST * Math.pow(2, ageIndex(age));
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`;
}

export function formatNumber(value: number): string {
  const v = Math.floor(value);
  if (v < 10_000) return v.toLocaleString('en-US');
  if (v < 1_000_000) return `${(v / 1000).toFixed(v < 100_000 ? 1 : 0)}k`;
  return `${(v / 1_000_000).toFixed(2)}M`;
}
