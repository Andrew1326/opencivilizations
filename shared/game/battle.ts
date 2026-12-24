/**
 * Deterministic battle simulation.
 *
 * The attacker's client runs it live at BATTLE_TICK_RATE and records every
 * deploy as a command. The server replays the commands through the same code
 * to verify the result, and the same recording is the replay.
 *
 * Only +, -, *, / and sqrt are used on positions so every engine agrees.
 */

import type {
  ArmyCounts, BattleCommand, BattleResult, BattleSetup, BuildingType, Resources,
  ResourceType, UnitType,
} from '../types';
import {
  BATTLE_MARGIN, BATTLE_MAX_DURATION, BATTLE_TICK_RATE, BUILDINGS, DEPLOY_BUFFER,
  GRID_SIZE, STAR_DESTRUCTION_THRESHOLD, UNITS, WALL_PATH_COST, emptyArmy,
} from '../constants';
import { Rng } from '../rng';
import { buildingMaxHp, defenseDamage, isComplete, unitDamage, unitHp } from './formulas';

export type UnitState = 'idle' | 'moving' | 'attacking' | 'dead';

export interface SimBuilding {
  id: string;
  index: number;
  type: BuildingType;
  level: number;
  row: number;
  col: number;
  size: number;
  centerR: number;
  centerC: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  isWall: boolean;
  loot: Resources;
  cooldown: number;
  defense: { damage: number; range: number; cooldownTicks: number; splash: number } | null;
}

export interface SimUnit {
  id: number;
  type: UnitType;
  level: number;
  hp: number;
  maxHp: number;
  r: number;
  c: number;
  prevR: number;
  prevC: number;
  faceR: number;
  faceC: number;
  state: UnitState;
  targetId: number;       // building index, -1 when none
  path: number[] | null;  // sim-grid cell indices still to walk
  pathIdx: number;
  pathVersion: number;
  cooldown: number;
  lastAttackTick: number;
  jitterR: number;
  jitterC: number;
}

export interface SimProjectile {
  id: number;
  fromUnit: boolean;
  source: UnitType | BuildingType;
  r: number;
  c: number;
  startR: number;
  startC: number;
  toR: number;
  toC: number;
  targetBuilding: number;  // index or -1
  targetUnit: number;      // id or -1
  ticksLeft: number;
  totalTicks: number;
  damage: number;
  splash: number;
  wallMultiplier: number;
}

export type SimEvent =
  | { type: 'deploy'; unitId: number }
  | { type: 'attack'; unitId: number; buildingIndex: number }
  | { type: 'defenseShot'; buildingIndex: number; unitId: number }
  | { type: 'impact'; r: number; c: number; splash: number; source: UnitType | BuildingType }
  | { type: 'unitDied'; unitId: number; r: number; c: number }
  | { type: 'destroyed'; buildingIndex: number; loot: Resources };

export type EndReason = 'cleared' | 'timeout' | 'outOfTroops' | 'retreat';

export interface BattleSim {
  setup: BattleSetup;
  tick: number;
  maxTicks: number;
  buildings: SimBuilding[];
  units: SimUnit[];
  projectiles: SimProjectile[];
  events: SimEvent[];
  remaining: ArmyCounts;
  deployed: ArmyCounts;
  losses: ArmyCounts;
  loot: Resources;
  targetCount: number;       // buildings that count towards destruction
  destroyedCount: number;
  townCenterDestroyed: boolean;
  ended: boolean;
  endReason: EndReason | null;
  gridVersion: number;
  // internals
  rng: Rng;
  cells: Int16Array;         // building index per sim-grid cell, -1 = empty
  nextUnitId: number;
  nextProjectileId: number;
  search: PathSearch;
}

const M = BATTLE_MARGIN;
const S = GRID_SIZE + 2 * M;
const DEFENSE_PROJECTILE_SPEED = 14;
const SPLASH_FALLOFF = 0.5;

interface PathSearch {
  g: Int32Array;
  from: Int32Array;
  stamp: Int32Array;
  closed: Int32Array;
  generation: number;
  heap: number[];
  heapF: number[];
}

function cellIndex(row: number, col: number): number {
  return (row + M) * S + (col + M);
}

function inSimBounds(row: number, col: number): boolean {
  return row >= -M && col >= -M && row < GRID_SIZE + M && col < GRID_SIZE + M;
}

/** Distance from a point to the nearest edge of a building footprint (0 inside). */
export function rectDistance(r: number, c: number, b: SimBuilding): number {
  const dr = r < b.row ? b.row - r : r > b.row + b.size ? r - (b.row + b.size) : 0;
  const dc = c < b.col ? b.col - c : c > b.col + b.size ? c - (b.col + b.size) : 0;
  return Math.sqrt(dr * dr + dc * dc);
}

function splitLoot(buildings: SimBuilding[], total: Resources): void {
  const weights: Record<ResourceType, Partial<Record<BuildingType, number>>> = {
    food: { townCenter: 4, storage: 3, market: 2, farm: 1 },
    gold: { townCenter: 4, storage: 3, market: 2, goldMine: 1 },
    oil: { townCenter: 4, storage: 3, oilWell: 1 },
  };
  for (const resource of ['food', 'gold', 'oil'] as ResourceType[]) {
    const amount = Math.floor(total[resource]);
    if (amount <= 0) continue;
    const holders = buildings.filter((b) => (weights[resource][b.type] ?? 0) > 0);
    const sum = holders.reduce((s, b) => s + (weights[resource][b.type] ?? 0), 0);
    if (sum === 0) continue;
    let given = 0;
    for (const b of holders) {
      const share = Math.floor((amount * (weights[resource][b.type] ?? 0)) / sum);
      b.loot[resource] = share;
      given += share;
    }
    holders[0].loot[resource] += amount - given;
  }
}

export function createBattle(setup: BattleSetup): BattleSim {
  const def = setup.defender;
  const buildings: SimBuilding[] = [];
  const cells = new Int16Array(S * S).fill(-1);

  for (const data of def.buildings) {
    if (!isComplete(data) || !BUILDINGS[data.type]) continue;
    const spec = BUILDINGS[data.type];
    const hp = buildingMaxHp(data.type, data.level, def.age, def.hpBonus);
    const index = buildings.length;
    const d = spec.defense;
    buildings.push({
      id: data.id,
      index,
      type: data.type,
      level: data.level,
      row: data.row,
      col: data.col,
      size: spec.width,
      centerR: data.row + spec.height / 2,
      centerC: data.col + spec.width / 2,
      hp,
      maxHp: hp,
      destroyed: false,
      isWall: data.type === 'wall',
      loot: { food: 0, gold: 0, oil: 0 },
      cooldown: 0,
      defense: d
        ? {
            damage: defenseDamage(data.type, data.level, def.defenseBonus),
            range: d.range,
            cooldownTicks: Math.max(1, Math.round(BATTLE_TICK_RATE / d.attackSpeed)),
            splash: d.splash ?? 0,
          }
        : null,
    });
    for (let r = data.row; r < data.row + spec.height; r++) {
      for (let c = data.col; c < data.col + spec.width; c++) {
        if (inSimBounds(r, c)) cells[cellIndex(r, c)] = index;
      }
    }
  }

  // Town Center first so it receives any rounding remainder of the loot.
  const ordered = [...buildings].sort((a, b) => (a.type === 'townCenter' ? -1 : 0) - (b.type === 'townCenter' ? -1 : 0));
  splitLoot(ordered, def.loot);

  return {
    setup,
    tick: 0,
    maxTicks: BATTLE_MAX_DURATION * BATTLE_TICK_RATE,
    buildings,
    units: [],
    projectiles: [],
    events: [],
    remaining: { ...emptyArmy(), ...setup.attacker.army },
    deployed: emptyArmy(),
    losses: emptyArmy(),
    loot: { food: 0, gold: 0, oil: 0 },
    targetCount: buildings.filter((b) => !b.isWall).length,
    destroyedCount: 0,
    townCenterDestroyed: false,
    ended: false,
    endReason: null,
    gridVersion: 0,
    rng: new Rng(setup.seed),
    cells,
    nextUnitId: 1,
    nextProjectileId: 1,
    search: {
      g: new Int32Array(S * S),
      from: new Int32Array(S * S),
      stamp: new Int32Array(S * S),
      closed: new Int32Array(S * S),
      generation: 0,
      heap: [],
      heapF: [],
    },
  };
}

export function remainingTroops(sim: BattleSim): number {
  let n = 0;
  for (const unit of Object.keys(sim.remaining) as UnitType[]) n += sim.remaining[unit];
  return n;
}

export function aliveUnits(sim: BattleSim): number {
  let n = 0;
  for (const u of sim.units) if (u.state !== 'dead') n++;
  return n;
}

/** Why a troop cannot be dropped here, or null when it can. */
export function deployError(sim: BattleSim, unit: UnitType, row: number, col: number): string | null {
  if (sim.ended) return 'The battle is over';
  if (!UNITS[unit] || !(sim.remaining[unit] > 0)) return 'No more troops of this type';
  if (!(row >= -M && col >= -M && row < GRID_SIZE + M && col < GRID_SIZE + M)) return 'Out of the battlefield';
  for (const b of sim.buildings) {
    if (!b.destroyed && rectDistance(row, col, b) < DEPLOY_BUFFER) return 'Too close to the enemy base';
  }
  return null;
}

export function deploy(sim: BattleSim, unit: UnitType, row: number, col: number): SimUnit | null {
  if (deployError(sim, unit, row, col)) return null;
  const level = Math.max(1, sim.setup.attacker.unitLevels[unit] ?? 1);
  const hp = unitHp(unit, level);
  const u: SimUnit = {
    id: sim.nextUnitId++,
    type: unit,
    level,
    hp,
    maxHp: hp,
    r: row,
    c: col,
    prevR: row,
    prevC: col,
    faceR: 1,
    faceC: 1,
    state: 'idle',
    targetId: -1,
    path: null,
    pathIdx: 0,
    pathVersion: -1,
    cooldown: 0,
    lastAttackTick: -100,
    jitterR: (sim.rng.next() - 0.5) * 0.6,
    jitterC: (sim.rng.next() - 0.5) * 0.6,
  };
  sim.units.push(u);
  sim.remaining[unit] -= 1;
  sim.deployed[unit] += 1;
  sim.events.push({ type: 'deploy', unitId: u.id });
  return u;
}

// ------------------------------------------------------------
// Targeting and pathfinding
// ------------------------------------------------------------

function matchesPreference(b: SimBuilding, pref: string): boolean {
  if (pref === 'defensive') return !!b.defense;
  if (pref === 'resource') {
    const spec = BUILDINGS[b.type];
    return !!spec.produces || !!spec.storage || b.type === 'townCenter';
  }
  return true;
}

function pickTarget(sim: BattleSim, u: SimUnit): SimBuilding | null {
  const pref = UNITS[u.type].preferredTarget;
  let best: SimBuilding | null = null;
  let bestDist = Infinity;
  let bestPreferred = false;
  for (const b of sim.buildings) {
    if (b.destroyed || b.isWall) continue;
    const preferred = matchesPreference(b, pref);
    if (bestPreferred && !preferred) continue;
    const dist = rectDistance(u.r, u.c, b);
    if ((preferred && !bestPreferred) || dist < bestDist) {
      best = b;
      bestDist = dist;
      bestPreferred = preferred;
    }
  }
  return best;
}

function heapPush(search: PathSearch, node: number, f: number): void {
  const { heap, heapF } = search;
  let i = heap.length;
  heap.push(node);
  heapF.push(f);
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heapF[parent] <= f) break;
    heap[i] = heap[parent];
    heapF[i] = heapF[parent];
    i = parent;
  }
  heap[i] = node;
  heapF[i] = f;
}

function heapPop(search: PathSearch): number {
  const { heap, heapF } = search;
  const top = heap[0];
  const lastNode = heap.pop() as number;
  const lastF = heapF.pop() as number;
  const n = heap.length;
  if (n > 0) {
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= n) break;
      if (child + 1 < n && heapF[child + 1] < heapF[child]) child++;
      if (heapF[child] >= lastF) break;
      heap[i] = heap[child];
      heapF[i] = heapF[child];
      i = child;
    }
    heap[i] = lastNode;
    heapF[i] = lastF;
  }
  return top;
}

const NEIGHBOURS: ReadonlyArray<readonly [number, number, number]> = [
  [-1, 0, 10], [1, 0, 10], [0, -1, 10], [0, 1, 10],
  [-1, -1, 14], [-1, 1, 14], [1, -1, 14], [1, 1, 14],
];

/**
 * A* over the battlefield. Buildings block; walls can be "walked through" at a
 * high cost, which means the unit will stop and break them.
 * Returns the cells to walk (excluding the start), or null when unreachable.
 */
function findPath(sim: BattleSim, u: SimUnit, target: SimBuilding): number[] | null {
  const search = sim.search;
  const generation = ++search.generation;
  const { g, from, stamp, closed } = search;
  search.heap.length = 0;
  search.heapF.length = 0;

  const range = UNITS[u.type].range;
  const reach = Math.max(0.5, range - 0.1);
  const startRow = Math.min(GRID_SIZE + M - 1, Math.max(-M, Math.floor(u.r)));
  const startCol = Math.min(GRID_SIZE + M - 1, Math.max(-M, Math.floor(u.c)));
  const start = cellIndex(startRow, startCol);

  g[start] = 0;
  from[start] = -1;
  stamp[start] = generation;
  heapPush(search, start, 0);

  while (search.heap.length > 0) {
    const node = heapPop(search);
    if (closed[node] === generation) continue;
    closed[node] = generation;

    const row = Math.floor(node / S) - M;
    const col = (node % S) - M;
    if (rectDistance(row + 0.5, col + 0.5, target) <= reach) {
      const path: number[] = [];
      for (let n = node; n !== start && n !== -1; n = from[n]) path.push(n);
      path.reverse();
      return path;
    }

    for (const [dr, dc, stepCost] of NEIGHBOURS) {
      const nr = row + dr;
      const nc = col + dc;
      if (!inSimBounds(nr, nc)) continue;
      const next = cellIndex(nr, nc);
      if (closed[next] === generation) continue;

      const occupant = sim.cells[next];
      let cost = stepCost;
      if (occupant >= 0) {
        const b = sim.buildings[occupant];
        if (!b.isWall) continue;
        cost += WALL_PATH_COST * 10;
      }
      if (dr !== 0 && dc !== 0) {
        // No squeezing diagonally past the corner of a building or wall.
        if (sim.cells[cellIndex(row + dr, col)] >= 0 || sim.cells[cellIndex(row, col + dc)] >= 0) continue;
      }

      const tentative = g[node] + cost;
      if (stamp[next] === generation && tentative >= g[next]) continue;
      g[next] = tentative;
      from[next] = node;
      stamp[next] = generation;
      const h = Math.max(0, rectDistance(nr + 0.5, nc + 0.5, target) - reach) * 10;
      heapPush(search, next, tentative + h);
    }
  }
  return null;
}

// ------------------------------------------------------------
// Damage
// ------------------------------------------------------------

function damageBuilding(sim: BattleSim, b: SimBuilding, amount: number): void {
  if (b.destroyed || amount <= 0) return;
  b.hp -= amount;
  if (b.hp > 0) return;
  b.hp = 0;
  b.destroyed = true;
  sim.gridVersion += 1;
  for (let r = b.row; r < b.row + b.size; r++) {
    for (let c = b.col; c < b.col + b.size; c++) {
      if (inSimBounds(r, c)) sim.cells[cellIndex(r, c)] = -1;
    }
  }
  if (!b.isWall) {
    sim.destroyedCount += 1;
    if (b.type === 'townCenter') sim.townCenterDestroyed = true;
  }
  sim.loot.food += b.loot.food;
  sim.loot.gold += b.loot.gold;
  sim.loot.oil += b.loot.oil;
  sim.events.push({ type: 'destroyed', buildingIndex: b.index, loot: { ...b.loot } });
}

function damageUnit(sim: BattleSim, u: SimUnit, amount: number): void {
  if (u.state === 'dead' || amount <= 0) return;
  u.hp -= amount;
  if (u.hp > 0) return;
  u.hp = 0;
  u.state = 'dead';
  sim.losses[u.type] += 1;
  sim.events.push({ type: 'unitDied', unitId: u.id, r: u.r, c: u.c });
}

function splashBuildings(sim: BattleSim, r: number, c: number, radius: number, damage: number, wallMult: number, except: number): void {
  for (const b of sim.buildings) {
    if (b.destroyed || b.index === except) continue;
    if (rectDistance(r, c, b) <= radius) {
      damageBuilding(sim, b, damage * SPLASH_FALLOFF * (b.isWall ? wallMult : 1));
    }
  }
}

// ------------------------------------------------------------
// Tick
// ------------------------------------------------------------

function face(u: SimUnit, toR: number, toC: number): void {
  const dr = toR - u.r;
  const dc = toC - u.c;
  if (dr !== 0 || dc !== 0) {
    u.faceR = dr;
    u.faceC = dc;
  }
}

/** Move towards a point. Returns true on arrival. */
function moveTowards(u: SimUnit, toR: number, toC: number, step: number): boolean {
  const dr = toR - u.r;
  const dc = toC - u.c;
  const dist = Math.sqrt(dr * dr + dc * dc);
  face(u, toR, toC);
  if (dist <= step) {
    u.r = toR;
    u.c = toC;
    return true;
  }
  u.r += (dr / dist) * step;
  u.c += (dc / dist) * step;
  return false;
}

function strike(sim: BattleSim, u: SimUnit, b: SimBuilding): void {
  u.state = 'attacking';
  face(u, b.centerR, b.centerC);
  if (u.cooldown > 0) return;
  const spec = UNITS[u.type];
  u.cooldown = Math.max(1, Math.round(BATTLE_TICK_RATE / spec.attackSpeed));
  u.lastAttackTick = sim.tick;
  const wallMult = spec.wallDamageMultiplier ?? 1;
  const damage = unitDamage(u.type, u.level, sim.setup.attacker.damageBonus);
  sim.events.push({ type: 'attack', unitId: u.id, buildingIndex: b.index });

  if (!spec.projectileSpeed) {
    damageBuilding(sim, b, damage * (b.isWall ? wallMult : 1));
    return;
  }
  const dr = b.centerR - u.r;
  const dc = b.centerC - u.c;
  const dist = Math.sqrt(dr * dr + dc * dc);
  const ticks = Math.max(2, Math.ceil((dist / spec.projectileSpeed) * BATTLE_TICK_RATE));
  sim.projectiles.push({
    id: sim.nextProjectileId++,
    fromUnit: true,
    source: u.type,
    r: u.r, c: u.c, startR: u.r, startC: u.c,
    toR: b.centerR, toC: b.centerC,
    targetBuilding: b.index,
    targetUnit: -1,
    ticksLeft: ticks,
    totalTicks: ticks,
    damage,
    splash: spec.splash ?? 0,
    wallMultiplier: wallMult,
  });
}

function updateUnit(sim: BattleSim, u: SimUnit): void {
  u.prevR = u.r;
  u.prevC = u.c;
  if (u.cooldown > 0) u.cooldown -= 1;

  let target = u.targetId >= 0 ? sim.buildings[u.targetId] : null;
  if (!target || target.destroyed) {
    target = pickTarget(sim, u);
    u.targetId = target ? target.index : -1;
    u.path = null;
  }
  if (!target) {
    u.state = 'idle';
    return;
  }

  const spec = UNITS[u.type];
  const step = spec.moveSpeed / BATTLE_TICK_RATE;
  if (rectDistance(u.r, u.c, target) <= spec.range) {
    strike(sim, u, target);
    return;
  }

  u.state = 'moving';
  if (spec.flying) {
    moveTowards(u, target.centerR, target.centerC, step);
    return;
  }

  if (!u.path || u.pathVersion !== sim.gridVersion) {
    u.path = findPath(sim, u, target);
    u.pathIdx = 0;
    u.pathVersion = sim.gridVersion;
  }
  if (!u.path || u.pathIdx >= u.path.length) {
    // Next to the target (or boxed in): close the last gap directly.
    const nearR = Math.min(target.row + target.size, Math.max(target.row, u.r));
    const nearC = Math.min(target.col + target.size, Math.max(target.col, u.c));
    moveTowards(u, nearR, nearC, step);
    return;
  }

  const next = u.path[u.pathIdx];
  const occupant = sim.cells[next];
  if (occupant >= 0) {
    // A wall is in the way: get within reach and break it.
    const wall = sim.buildings[occupant];
    if (rectDistance(u.r, u.c, wall) <= Math.max(spec.range, 0.8)) strike(sim, u, wall);
    else moveTowards(u, wall.centerR, wall.centerC, step);
    return;
  }
  const row = Math.floor(next / S) - M;
  const col = (next % S) - M;
  if (moveTowards(u, row + 0.5 + u.jitterR, col + 0.5 + u.jitterC, step)) u.pathIdx += 1;
}

function updateDefense(sim: BattleSim, b: SimBuilding): void {
  const d = b.defense;
  if (!d || b.destroyed) return;
  if (b.cooldown > 0) {
    b.cooldown -= 1;
    return;
  }
  let best: SimUnit | null = null;
  let bestDist = d.range;
  for (const u of sim.units) {
    if (u.state === 'dead') continue;
    const dr = u.r - b.centerR;
    const dc = u.c - b.centerC;
    const dist = Math.sqrt(dr * dr + dc * dc);
    if (dist <= bestDist) {
      best = u;
      bestDist = dist;
    }
  }
  if (!best) return;
  b.cooldown = d.cooldownTicks;
  const ticks = Math.max(2, Math.ceil((bestDist / DEFENSE_PROJECTILE_SPEED) * BATTLE_TICK_RATE));
  sim.projectiles.push({
    id: sim.nextProjectileId++,
    fromUnit: false,
    source: b.type,
    r: b.centerR, c: b.centerC, startR: b.centerR, startC: b.centerC,
    toR: best.r, toC: best.c,
    targetBuilding: -1,
    targetUnit: best.id,
    ticksLeft: ticks,
    totalTicks: ticks,
    damage: d.damage,
    splash: d.splash,
    wallMultiplier: 1,
  });
  sim.events.push({ type: 'defenseShot', buildingIndex: b.index, unitId: best.id });
}

function updateProjectile(sim: BattleSim, p: SimProjectile): boolean {
  let victim: SimUnit | null = null;
  if (p.targetUnit >= 0) {
    victim = sim.units.find((u) => u.id === p.targetUnit) ?? null;
    if (victim && victim.state !== 'dead') {
      p.toR = victim.r;
      p.toC = victim.c;
    } else {
      victim = null;
    }
  }
  p.ticksLeft -= 1;
  const t = 1 - p.ticksLeft / p.totalTicks;
  p.r = p.startR + (p.toR - p.startR) * t;
  p.c = p.startC + (p.toC - p.startC) * t;
  if (p.ticksLeft > 0) return true;

  sim.events.push({ type: 'impact', r: p.toR, c: p.toC, splash: p.splash, source: p.source });
  if (p.targetBuilding >= 0) {
    const b = sim.buildings[p.targetBuilding];
    damageBuilding(sim, b, p.damage * (b.isWall ? p.wallMultiplier : 1));
    if (p.splash > 0) splashBuildings(sim, p.toR, p.toC, p.splash, p.damage, p.wallMultiplier, b.index);
  } else {
    if (victim) damageUnit(sim, victim, p.damage);
    if (p.splash > 0) {
      for (const u of sim.units) {
        if (u.state === 'dead' || u === victim) continue;
        const dr = u.r - p.toR;
        const dc = u.c - p.toC;
        if (Math.sqrt(dr * dr + dc * dc) <= p.splash) damageUnit(sim, u, p.damage * SPLASH_FALLOFF);
      }
    }
  }
  return false;
}

function finish(sim: BattleSim, reason: EndReason): void {
  if (sim.ended) return;
  sim.ended = true;
  sim.endReason = reason;
}

/** Stop the battle early (the attacker retreats). */
export function retreat(sim: BattleSim): void {
  finish(sim, 'retreat');
}

/** Advance the battle by one tick. */
export function step(sim: BattleSim): void {
  if (sim.ended) return;
  sim.events.length = 0;

  for (const u of sim.units) {
    if (u.state !== 'dead') updateUnit(sim, u);
  }
  for (const b of sim.buildings) updateDefense(sim, b);
  if (sim.projectiles.length > 0) {
    sim.projectiles = sim.projectiles.filter((p) => updateProjectile(sim, p));
  }
  sim.tick += 1;

  if (sim.targetCount > 0 && sim.destroyedCount >= sim.targetCount) finish(sim, 'cleared');
  else if (sim.tick >= sim.maxTicks) finish(sim, 'timeout');
  else if (
    aliveUnits(sim) === 0 && remainingTroops(sim) === 0 &&
    !sim.projectiles.some((p) => p.fromUnit)
  ) finish(sim, 'outOfTroops');
}

export function destructionPercent(sim: BattleSim): number {
  if (sim.targetCount === 0) return 0;
  return Math.floor((sim.destroyedCount / sim.targetCount) * 100);
}

export function starsOf(sim: BattleSim): number {
  const destruction = destructionPercent(sim);
  return (
    (destruction >= STAR_DESTRUCTION_THRESHOLD ? 1 : 0) +
    (sim.townCenterDestroyed ? 1 : 0) +
    (sim.targetCount > 0 && sim.destroyedCount >= sim.targetCount ? 1 : 0)
  );
}

/** Loot the attacker walks away with (their loot bonus applied). */
export function lootOf(sim: BattleSim): Resources {
  const mult = 1 + sim.setup.attacker.lootBonus / 100;
  return {
    food: Math.floor(sim.loot.food * mult),
    gold: Math.floor(sim.loot.gold * mult),
    oil: Math.floor(sim.loot.oil * mult),
  };
}

export function resultOf(sim: BattleSim): BattleResult {
  return {
    battleId: sim.setup.id,
    stars: starsOf(sim),
    destruction: destructionPercent(sim),
    loot: lootOf(sim),
    taken: { ...sim.loot },
    deployed: { ...sim.deployed },
    losses: { ...sim.losses },
    ticks: sim.tick,
    townCenterDestroyed: sim.townCenterDestroyed,
  };
}

/** Apply every command recorded for the current tick. Returns false on an illegal one. */
export function applyCommands(sim: BattleSim, commands: BattleCommand[], cursor: { index: number }): boolean {
  while (cursor.index < commands.length && commands[cursor.index].tick <= sim.tick) {
    const cmd = commands[cursor.index++];
    if (cmd.tick < sim.tick) return false;
    if (cmd.type === 'end') {
      retreat(sim);
    } else if (!deploy(sim, cmd.unit, cmd.row, cmd.col)) {
      return false;
    }
  }
  return true;
}

/**
 * Run a whole battle from its recording. Returns null when the recording is
 * not a legal battle (unknown troops, bad positions, commands out of order).
 */
export function simulateBattle(setup: BattleSetup, commands: BattleCommand[]): BattleResult | null {
  if (!Array.isArray(commands) || commands.length > 2000) return null;
  let last = 0;
  for (const cmd of commands) {
    if (!cmd || !Number.isInteger(cmd.tick) || cmd.tick < last) return null;
    if (cmd.type === 'deploy') {
      if (typeof cmd.row !== 'number' || typeof cmd.col !== 'number') return null;
      if (!Number.isFinite(cmd.row) || !Number.isFinite(cmd.col)) return null;
    } else if (cmd.type !== 'end') {
      return null;
    }
    last = cmd.tick;
  }

  const sim = createBattle(setup);
  const cursor = { index: 0 };
  while (!sim.ended) {
    if (!applyCommands(sim, commands, cursor)) return null;
    if (sim.ended) break;
    if (cursor.index >= commands.length && aliveUnits(sim) === 0 && !sim.projectiles.some((p) => p.fromUnit)) {
      // Nothing more can change: the attacker left troops undeployed.
      retreat(sim);
      break;
    }
    step(sim);
  }
  return resultOf(sim);
}
