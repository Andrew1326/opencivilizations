/**
 * Every change a player can make to their own base goes through `applyAction`.
 * The server runs it as the authority; offline play runs the very same code.
 */

import type {
  ActionResult, BuildingData, BuildingType, GameAction, GameEvent,
  PlayerState, ResourceType, TechId, UnitType, BlessingId,
} from '../types';
import {
  BUILDINGS, GRID_SIZE, NATIONS, UNITS, TECHS, BLESSINGS, BLESSING_DURATION,
  MARKET_OIL_RATE, MAX_NODES, NODE_SPAWN_INTERVAL, BUILDING_REFUND_RATE,
} from '../constants';
import { findSpacingConflict } from '../placement';
import { advance, nextId } from './state';
import {
  ageIndex, armyCapacity, armySpaceUsed, blessingCost, buildingCost, buildingLimit,
  buildingRefund, buildTime, canAfford, countBuildings, findBuilding, freeWorkers,
  grant, isBuildingUnlocked, isBusy, isComplete, marketRate, maxBuildingLevel,
  maxTechLevel, maxUnitLevel, nextAge, nodeReward, pay, producerStored,
  productionRate, researchCost, researchTime, rushCost, storageCaps, techLevel,
  trainingTime, unitUpgradeCost, unitUpgradeTime, bestLevel,
} from './formulas';
import { getQuestStatus } from './quests';
import { AGES } from '../constants';

export interface ActionOptions {
  /** Allow the developer cheat action (never in production). */
  dev?: boolean;
}

/** True for a real key of a balance table ("constructor" and friends are not). */
function known(table: object, key: unknown): boolean {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);
}

function fail(error: string, events: GameEvent[] = []): ActionResult {
  return { ok: false, error, events };
}

function footprintFree(
  state: PlayerState,
  type: BuildingType,
  row: number,
  col: number,
  ignoreId?: string
): string | null {
  const def = BUILDINGS[type];
  if (!Number.isInteger(row) || !Number.isInteger(col)) return 'Invalid position';
  if (row < 0 || col < 0 || row + def.height > GRID_SIZE || col + def.width > GRID_SIZE) {
    return 'Out of bounds';
  }
  const others = state.buildings.filter((b) => b.id !== ignoreId);
  for (const b of others) {
    const o = BUILDINGS[b.type];
    const apart =
      row + def.height <= b.row || b.row + o.height <= row ||
      col + def.width <= b.col || b.col + o.width <= col;
    if (!apart) return 'That spot is taken';
  }
  if (findSpacingConflict(type, row, col, others)) return 'Too close to another building';
  return null;
}

/** Why a building cannot be placed here, or null when it can. */
export function placementError(
  state: PlayerState,
  type: BuildingType,
  row: number,
  col: number,
  ignoreId?: string
): string | null {
  return footprintFree(state, type, row, col, ignoreId);
}

/** Why a new building of this type cannot be started at all, or null. */
export function buildBlocker(state: PlayerState, type: BuildingType): string | null {
  const def = BUILDINGS[type];
  if (!def || type === 'townCenter') return 'Cannot build that';
  if (!isBuildingUnlocked(type, state.age)) return `Unlocks in the ${AGES[def.availableFrom].name}`;
  const limit = buildingLimit(type, state.age);
  if (countBuildings(state.buildings, type) >= limit) return `Limit reached (${limit}) for this age`;
  if (state.resources.gold < buildingCost(type, 1)) return 'Not enough gold';
  if (!def.instant && freeWorkers(state) <= 0) return 'All workers are busy';
  return null;
}

/** Collect the nodes a new footprint lands on. */
function harvestUnderFootprint(state: PlayerState, type: BuildingType, row: number, col: number, events: GameEvent[]): void {
  const def = BUILDINGS[type];
  const kept = [];
  for (const node of state.nodes) {
    const inside =
      node.row >= row && node.row < row + def.height &&
      node.col >= col && node.col < col + def.width;
    if (inside) {
      const reward = nodeReward(state.age);
      const added = grant(state, node.type === 'berry' ? { food: reward } : { gold: reward });
      events.push({ type: 'gathered', row: node.row, col: node.col, resources: added });
    } else {
      kept.push(node);
    }
  }
  state.nodes = kept;
}

function collectFrom(state: PlayerState, b: BuildingData, now: number, events: GameEvent[]): number {
  const resource = BUILDINGS[b.type].produces;
  if (!resource) return 0;
  const stored = producerStored(state, b, now);
  if (stored <= 0) return 0;
  const added = grant(state, { [resource]: stored })[resource];
  if (added <= 0) return 0;
  const left = stored - added;
  const rate = productionRate(state, b, now);
  b.lastCollectedAt = left > 0 && rate > 0 ? now - (left / rate) * 3_600_000 : now;
  state.stats.resourcesCollected += added;
  events.push({ type: 'collected', buildingId: b.id, row: b.row, col: b.col, resources: { [resource]: added } });
  return added;
}

/** Re-pack a building's training queue so jobs run back to back from now. */
function repackQueue(state: PlayerState, buildingId: string, now: number): void {
  const jobs = state.training
    .filter((j) => j.buildingId === buildingId)
    .sort((a, b) => a.startsAt - b.startsAt);
  let cursor = now;
  for (const job of jobs) {
    if (job.startsAt <= now) {
      cursor = job.endsAt;
      continue;
    }
    const duration = job.endsAt - job.startsAt;
    job.startsAt = cursor;
    job.endsAt = cursor + duration;
    cursor = job.endsAt;
  }
}

function queueEnd(state: PlayerState, buildingId: string, now: number): number {
  let end = now;
  for (const job of state.training) {
    if (job.buildingId === buildingId && job.endsAt > end) end = job.endsAt;
  }
  return end;
}

export function applyAction(
  state: PlayerState,
  action: GameAction,
  now: number,
  options: ActionOptions = {}
): ActionResult {
  const events = advance(state, now);
  const done = (): ActionResult => ({ ok: true, events });

  switch (action.type) {
    case 'setup': {
      if (state.nation) return fail('Your nation is already chosen', events);
      const name = String(action.name ?? '').trim().replace(/\s+/g, ' ');
      if (name.length < 3 || name.length > 16) return fail('Name must be 3 to 16 characters', events);
      if (!/^[\p{L}\p{N} _.'-]+$/u.test(name)) return fail('Name has unsupported characters', events);
      if (!known(NATIONS, action.nation)) return fail('Unknown nation', events);
      state.name = name;
      state.nation = action.nation;
      return done();
    }

    case 'place': {
      const type = action.buildingType;
      if (!known(BUILDINGS, type)) return fail('Unknown building', events);
      const blocker = buildBlocker(state, type);
      if (blocker) return fail(blocker, events);
      const spot = footprintFree(state, type, action.row, action.col);
      if (spot) return fail(spot, events);

      const def = BUILDINGS[type];
      state.resources.gold -= buildingCost(type, 1);
      const building: BuildingData = {
        id: nextId(state, type),
        type,
        row: action.row,
        col: action.col,
        level: 1,
      };
      const seconds = def.instant ? 0 : buildTime(state, type, 1);
      if (seconds > 0) {
        building.constructionStartedAt = now;
        building.constructionEndsAt = now + seconds * 1000;
      } else {
        if (def.produces) building.lastCollectedAt = now;
        state.stats.buildingsBuilt += 1;
      }
      harvestUnderFootprint(state, type, action.row, action.col, events);
      state.buildings.push(building);
      events.push({ type: 'built', buildingId: building.id, row: building.row, col: building.col, text: 'placed' });
      return done();
    }

    case 'move': {
      const b = findBuilding(state, action.buildingId);
      if (!b) return fail('Building not found', events);
      const spot = footprintFree(state, b.type, action.row, action.col, b.id);
      if (spot) return fail(spot, events);
      harvestUnderFootprint(state, b.type, action.row, action.col, events);
      b.row = action.row;
      b.col = action.col;
      return done();
    }

    case 'remove': {
      const b = findBuilding(state, action.buildingId);
      if (!b) return fail('Building not found', events);
      if (b.type === 'townCenter') return fail('The Town Center cannot be demolished', events);
      if (isBusy(b)) return fail('Cancel the work here first', events);
      if (state.training.some((j) => j.buildingId === b.id)) return fail('Troops are still training here', events);
      if (b.type === 'blacksmith' && state.unitUpgrade) return fail('An upgrade is being forged here', events);
      if ((b.type === 'library' || b.type === 'university') && state.research) {
        return fail('Research is in progress', events);
      }
      // What this building made room for must not be in use.
      const without = { ...state, buildings: state.buildings.filter((x) => x.id !== b.id) };
      if (b.type === 'house' && freeWorkers(without) < 0) return fail('The workers living here are busy', events);
      if (BUILDINGS[b.type].armyCapacity && armySpaceUsed(without) > armyCapacity(without)) {
        return fail('Your army would no longer fit', events);
      }
      const caps = storageCaps(without);
      if (BUILDINGS[b.type].storage && (['food', 'gold', 'oil'] as const).some((key) => state.resources[key] > caps[key])) {
        return fail('Spend what is stored here first', events);
      }
      const refund = buildingRefund(b.type, b.level);
      state.buildings = without.buildings;
      const added = grant(state, { gold: refund });
      events.push({ type: 'refund', row: b.row, col: b.col, resources: added });
      return done();
    }

    case 'upgrade': {
      const b = findBuilding(state, action.buildingId);
      if (!b) return fail('Building not found', events);
      const def = BUILDINGS[b.type];
      if (def.fixedLevel) return fail('Advance to the next age instead', events);
      if (isBusy(b)) return fail('This building is busy', events);
      if (b.level >= maxBuildingLevel(b.type, state.age)) return fail('Reach the next age to upgrade further', events);
      const cost = buildingCost(b.type, b.level + 1);
      if (state.resources.gold < cost) return fail('Not enough gold', events);
      const seconds = def.instant ? 0 : buildTime(state, b.type, b.level + 1);
      if (seconds > 0 && freeWorkers(state) <= 0) return fail('All workers are busy', events);
      state.resources.gold -= cost;
      if (seconds > 0) {
        b.upgradeStartedAt = now;
        b.upgradeEndsAt = now + seconds * 1000;
      } else {
        b.level += 1;
        state.stats.upgradesDone += 1;
        events.push({ type: 'upgraded', buildingId: b.id, row: b.row, col: b.col, text: def.name });
      }
      return done();
    }

    case 'cancel': {
      const b = findBuilding(state, action.buildingId);
      if (!b) return fail('Building not found', events);
      if (b.constructionEndsAt) {
        const refund = Math.floor(buildingCost(b.type, 1) * BUILDING_REFUND_RATE);
        state.buildings = state.buildings.filter((x) => x.id !== b.id);
        events.push({ type: 'refund', row: b.row, col: b.col, resources: grant(state, { gold: refund }) });
        return done();
      }
      if (b.upgradeEndsAt) {
        const refund = Math.floor(buildingCost(b.type, b.level + 1) * BUILDING_REFUND_RATE);
        delete b.upgradeEndsAt;
        delete b.upgradeStartedAt;
        events.push({ type: 'refund', row: b.row, col: b.col, resources: grant(state, { gold: refund }) });
        return done();
      }
      return fail('Nothing to cancel', events);
    }

    case 'rush': {
      let endsAt = 0;
      let finish: () => void = () => undefined;
      if (action.target === 'building') {
        const b = action.id ? findBuilding(state, action.id) : undefined;
        if (!b) return fail('Building not found', events);
        if (b.constructionEndsAt) {
          endsAt = b.constructionEndsAt;
          finish = () => { b.constructionEndsAt = now; };
        } else if (b.upgradeEndsAt) {
          endsAt = b.upgradeEndsAt;
          finish = () => { b.upgradeEndsAt = now; };
        }
      } else if (action.target === 'age' && state.ageAdvance) {
        const job = state.ageAdvance;
        endsAt = job.endsAt;
        finish = () => { job.endsAt = now; };
      } else if (action.target === 'research' && state.research) {
        const job = state.research;
        endsAt = job.endsAt;
        finish = () => { job.endsAt = now; };
      } else if (action.target === 'unitUpgrade' && state.unitUpgrade) {
        const job = state.unitUpgrade;
        endsAt = job.endsAt;
        finish = () => { job.endsAt = now; };
      } else if (action.target === 'training' && action.id) {
        const jobs = state.training.filter((j) => j.buildingId === action.id);
        endsAt = jobs.reduce((max, j) => Math.max(max, j.endsAt), 0);
        finish = () => { for (const j of jobs) j.endsAt = now; };
      }
      if (endsAt <= now) return fail('Nothing to speed up', events);
      const crowns = rushCost(endsAt - now);
      if (state.crowns < crowns) return fail('Not enough crowns', events);
      state.crowns -= crowns;
      finish();
      events.push(...advance(state, now));
      return done();
    }

    case 'collect': {
      const b = findBuilding(state, action.buildingId);
      if (!b || !BUILDINGS[b.type].produces) return fail('Nothing to collect here', events);
      if (producerStored(state, b, now) <= 0) return fail('Nothing to collect yet', events);
      if (collectFrom(state, b, now, events) <= 0) return fail('Storage is full', events);
      return done();
    }

    case 'collectAll': {
      let waiting = 0;
      let total = 0;
      for (const b of state.buildings) {
        waiting += producerStored(state, b, now);
        total += collectFrom(state, b, now, events);
      }
      if (total > 0) return done();
      return fail(waiting > 0 ? 'Storage is full' : 'Nothing to collect yet', events);
    }

    case 'gather': {
      const node = state.nodes.find((n) => n.id === action.nodeId);
      if (!node) return fail('It is already gone', events);
      const reward = nodeReward(state.age);
      const added = grant(state, node.type === 'berry' ? { food: reward } : { gold: reward });
      if (added.food + added.gold <= 0) return fail('Storage is full', events);
      if (state.nodes.length >= MAX_NODES) state.nextNodeAt = now + NODE_SPAWN_INTERVAL * 1000;
      state.nodes = state.nodes.filter((n) => n.id !== node.id);
      state.stats.nodesGathered += 1;
      events.push({ type: 'gathered', row: node.row, col: node.col, resources: added });
      return done();
    }

    case 'advanceAge': {
      const next = nextAge(state.age);
      if (!next) return fail('You have reached the final age', events);
      if (state.ageAdvance) return fail('Already advancing', events);
      const cost = AGES[next].advanceCost;
      if (!canAfford(state.resources, cost)) return fail('Not enough resources', events);
      if (freeWorkers(state) <= 0) return fail('All workers are busy', events);
      pay(state.resources, cost);
      const seconds = Math.round(AGES[next].advanceTime);
      state.ageAdvance = { startedAt: now, endsAt: now + seconds * 1000 };
      return done();
    }

    case 'train': {
      const b = findBuilding(state, action.buildingId);
      const unit = action.unit as UnitType;
      const def = UNITS[unit];
      if (!b || !known(UNITS, unit)) return fail('Cannot train that here', events);
      if (!isComplete(b)) return fail('The building is not finished', events);
      if (!BUILDINGS[b.type].trains?.includes(unit)) return fail('Cannot train that here', events);
      if (b.level < def.requiresLevel) {
        return fail(`Needs ${BUILDINGS[b.type].name} level ${def.requiresLevel}`, events);
      }
      const count = Math.floor(action.count ?? 1);
      if (!(count >= 1 && count <= 50)) return fail('Invalid amount', events);
      if (armySpaceUsed(state) + def.space * count > armyCapacity(state)) return fail('Not enough army space', events);
      const cost = {
        food: (def.cost.food ?? 0) * count,
        gold: (def.cost.gold ?? 0) * count,
        oil: (def.cost.oil ?? 0) * count,
      };
      if (!canAfford(state.resources, cost)) return fail('Not enough resources', events);
      pay(state.resources, cost);
      let cursor = queueEnd(state, b.id, now);
      const duration = trainingTime(state, unit) * 1000;
      for (let i = 0; i < count; i++) {
        state.training.push({ id: nextId(state, 'job'), buildingId: b.id, unit, startsAt: cursor, endsAt: cursor + duration });
        cursor += duration;
      }
      return done();
    }

    case 'cancelTraining': {
      const job = state.training.find((j) => j.id === action.jobId);
      if (!job) return fail('That troop is already trained', events);
      state.training = state.training.filter((j) => j.id !== job.id);
      grant(state, UNITS[job.unit].cost);
      repackQueue(state, job.buildingId, now);
      return done();
    }

    case 'research': {
      const tech = action.tech as TechId;
      if (!known(TECHS, tech)) return fail('Unknown technology', events);
      if (bestLevel(state, 'library') === 0) return fail('Build a Library first', events);
      if (state.research) return fail('Another research is in progress', events);
      const to = techLevel(state, tech) + 1;
      if (to > maxTechLevel(state)) {
        return fail(to > 3 ? 'Needs a University and a level 3 Library' : 'Upgrade the Library to go further', events);
      }
      const cost = researchCost(to);
      if (!canAfford(state.resources, cost)) return fail('Not enough resources', events);
      pay(state.resources, cost);
      state.research = { id: tech, startedAt: now, endsAt: now + researchTime(to) * 1000 };
      return done();
    }

    case 'upgradeUnit': {
      const unit = action.unit as UnitType;
      if (!known(UNITS, unit)) return fail('Unknown unit', events);
      if (bestLevel(state, 'blacksmith') === 0) return fail('Build a Blacksmith first', events);
      if (state.unitUpgrade) return fail('The forge is busy', events);
      const to = state.unitLevels[unit] + 1;
      if (to > maxUnitLevel(state)) return fail('Upgrade the Blacksmith to go further', events);
      const cost = unitUpgradeCost(unit, to);
      if (!canAfford(state.resources, cost)) return fail('Not enough resources', events);
      pay(state.resources, cost);
      state.unitUpgrade = { id: unit, startedAt: now, endsAt: now + unitUpgradeTime(to) * 1000 };
      return done();
    }

    case 'bless': {
      const id = action.blessing as BlessingId;
      if (!known(BLESSINGS, id)) return fail('Unknown blessing', events);
      if (bestLevel(state, 'temple') === 0) return fail('Build a Temple first', events);
      const cost = blessingCost(state.age);
      if (state.resources.gold < cost) return fail('Not enough gold', events);
      state.resources.gold -= cost;
      state.blessing = { id, endsAt: now + BLESSING_DURATION * 1000 };
      return done();
    }

    case 'trade': {
      const rate = marketRate(state);
      if (rate <= 0) return fail('Build a Market first', events);
      const from = action.from as ResourceType;
      const to = action.to as ResourceType;
      const amount = Math.floor(action.amount);
      const foodGold = (from === 'food' && to === 'gold') || (from === 'gold' && to === 'food');
      const buyOil = from === 'gold' && to === 'oil' && ageIndex(state.age) >= ageIndex('industrial');
      if (!foodGold && !buyOil) return fail('That trade is not available', events);
      if (!(amount > 0)) return fail('Invalid amount', events);
      if (state.resources[from] < amount) return fail('Not enough to trade', events);
      const received = Math.floor(amount * rate * (buyOil ? MARKET_OIL_RATE : 1));
      if (received <= 0) return fail('Trade more to get anything', events);
      if (state.resources[to] + received > storageCaps(state)[to]) return fail('Not enough storage room', events);
      state.resources[from] -= amount;
      state.resources[to] += received;
      return done();
    }

    case 'claimQuest': {
      const status = getQuestStatus(state, action.questId);
      if (!status) return fail('Unknown goal', events);
      if (status.claimed) return fail('Already claimed', events);
      if (!status.done) return fail('Goal is not finished yet', events);
      state.questsClaimed.push(status.quest.id);
      state.crowns += status.quest.crowns;
      if (status.quest.reward) grant(state, status.quest.reward);
      events.push({ type: 'questClaimed', crowns: status.quest.crowns, resources: status.quest.reward, text: status.quest.title });
      return done();
    }

    case 'devGrant': {
      if (!options.dev) return fail('Not allowed', events);
      const caps = storageCaps(state);
      state.resources = { ...caps };
      state.crowns += 200;
      return done();
    }

    default:
      return fail('Unknown action', events);
  }
}
