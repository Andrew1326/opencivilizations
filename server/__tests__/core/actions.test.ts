import { describe, it, expect } from 'vitest';
import type { ActionResult, Age, BuildingData, GameAction, PlayerState } from '@shared/types';
import {
  AGES, AGE_ORDER, ALL_BUILDING_TYPES, BLESSING_DURATION, BLESSING_VALUES, BUILDINGS,
  BUILDING_REFUND_RATE, GRID_SIZE, MARKET_OIL_RATE, MAX_NODES, NODE_SPAWN_INTERVAL,
  UNITS,
} from '@shared/constants';
import { applyAction, buildBlocker, placementError } from '@shared/game/actions';
import { advance } from '@shared/game/state';
import {
  armyCapacity, blessingCost, buildingCost, buildingLimit, buildingRefund, buildTime,
  busyWorkers, freeWorkers, isBuildingUnlocked, marketRate, maxBuildingLevel,
  nodeReward, producerCapacity, producerStored, productionBonus, researchCost,
  researchTime, rushCost, storageCaps, trainingTime, unitUpgradeCost, unitUpgradeTime,
} from '@shared/game/formulas';
import { fresh, give, setAge, fillStores, T0, SECOND, MINUTE, HOUR } from '../helpers';

const NEVER = Number.MAX_SAFE_INTEGER;

/** A new player without a nation (no bonuses), no wild nodes and no node timer. */
function player(): PlayerState {
  const state = fresh();
  state.nodes = [];
  state.nextNodeAt = NEVER;
  return state;
}

/** The same player moved to a later age with full stores. */
function playerIn(age: Age): PlayerState {
  const state = player();
  setAge(state, age);
  fillStores(state);
  return state;
}

function act(state: PlayerState, action: GameAction, now = T0): ActionResult {
  return applyAction(state, action, now);
}

/** Send something a well-behaved client never would. */
function actRaw(state: PlayerState, action: Record<string, unknown>, now = T0): ActionResult {
  return applyAction(state, action as unknown as GameAction, now);
}

function expectFail(result: ActionResult, error: string | RegExp): void {
  expect(result.ok).toBe(false);
  if (typeof error === 'string') expect(result.error).toBe(error);
  else expect(result.error).toMatch(error);
}

function last(state: PlayerState): BuildingData {
  return state.buildings[state.buildings.length - 1];
}

/** Two unfinished buildings: both starting workers are busy. */
function occupyWorkers(state: PlayerState): void {
  give(state, 'farm', 30, 30).constructionEndsAt = T0 + HOUR;
  give(state, 'goldMine', 34, 34).constructionEndsAt = T0 + HOUR;
  expect(freeWorkers(state)).toBe(0);
}

// ------------------------------------------------------------
// setup
// ------------------------------------------------------------

describe('setup', () => {
  it('sets the name and the nation', () => {
    const state = player();
    const result = act(state, { type: 'setup', name: 'Caesar', nation: 'romans' });
    expect(result.ok).toBe(true);
    expect(state.name).toBe('Caesar');
    expect(state.nation).toBe('romans');
  });

  it('tidies the whitespace in the name', () => {
    const state = player();
    expect(act(state, { type: 'setup', name: '  King   Bob ', nation: 'greeks' }).ok).toBe(true);
    expect(state.name).toBe('King Bob');
  });

  it('accepts letters of any alphabet', () => {
    const state = player();
    expect(act(state, { type: 'setup', name: 'Андрій', nation: 'vikings' }).ok).toBe(true);
    expect(state.name).toBe('Андрій');
  });

  it('can only be done once', () => {
    const state = player();
    act(state, { type: 'setup', name: 'Caesar', nation: 'romans' });
    expectFail(act(state, { type: 'setup', name: 'Brutus', nation: 'greeks' }), 'Your nation is already chosen');
    expect(state.name).toBe('Caesar');
    expect(state.nation).toBe('romans');
  });

  it('rejects names that are too short or too long', () => {
    const state = player();
    expectFail(act(state, { type: 'setup', name: 'Al', nation: 'romans' }), 'Name must be 3 to 16 characters');
    expectFail(act(state, { type: 'setup', name: '   Al   ', nation: 'romans' }), 'Name must be 3 to 16 characters');
    expectFail(act(state, { type: 'setup', name: 'A'.repeat(17), nation: 'romans' }), 'Name must be 3 to 16 characters');
    expectFail(actRaw(state, { type: 'setup', nation: 'romans' }), 'Name must be 3 to 16 characters');
    expectFail(actRaw(state, { type: 'setup', name: null, nation: 'romans' }), 'Name must be 3 to 16 characters');
    expect(state.nation).toBeNull();
    expect(act(state, { type: 'setup', name: 'A'.repeat(16), nation: 'romans' }).ok).toBe(true);
  });

  it('rejects names with markup or control characters', () => {
    const state = player();
    for (const name of ['<b>Bob</b>', 'Bob;DROP', 'Bob\u0000Bob', 'a/b/c', '😀😀😀😀']) {
      expectFail(act(state, { type: 'setup', name, nation: 'romans' }), 'Name has unsupported characters');
    }
    expect(state.name).toBe('');
  });

  it('rejects unknown nations, including Object.prototype keys', () => {
    const state = player();
    for (const nation of ['atlantis', '', 'constructor', '__proto__', 'toString', 'hasOwnProperty', 'ROMANS']) {
      expectFail(actRaw(state, { type: 'setup', name: 'Caesar', nation }), 'Unknown nation');
    }
    for (const nation of [undefined, null, 7, {}, ['romans']]) {
      expectFail(actRaw(state, { type: 'setup', name: 'Caesar', nation }), 'Unknown nation');
    }
    expect(state.nation).toBeNull();
    expect(state.name).toBe('');
  });
});

// ------------------------------------------------------------
// place
// ------------------------------------------------------------

describe('place', () => {
  it('starts a construction: pays gold, takes a worker, sets the timer', () => {
    const state = player();
    const gold = state.resources.gold;
    const result = act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 });
    expect(result.ok).toBe(true);

    const farm = last(state);
    expect(farm).toMatchObject({ type: 'farm', row: 10, col: 10, level: 1 });
    expect(farm.constructionStartedAt).toBe(T0);
    expect(farm.constructionEndsAt).toBe(T0 + buildTime(state, 'farm', 1) * SECOND);
    expect(farm.lastCollectedAt).toBeUndefined();
    expect(state.resources.gold).toBe(gold - buildingCost('farm', 1));
    expect(busyWorkers(state)).toBe(1);
    expect(state.stats.buildingsBuilt).toBe(0);
    expect(result.events).toEqual([{ type: 'built', buildingId: farm.id, row: 10, col: 10, text: 'placed' }]);
  });

  it('finishes when the timer runs out and frees the worker', () => {
    const state = player();
    act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 });
    const farm = last(state);
    const doneAt = farm.constructionEndsAt as number;

    advance(state, doneAt - 1);
    expect(farm.constructionEndsAt).toBe(doneAt);

    advance(state, doneAt);
    expect(farm.constructionEndsAt).toBeUndefined();
    expect(farm.lastCollectedAt).toBe(doneAt);
    expect(busyWorkers(state)).toBe(0);
    expect(state.stats.buildingsBuilt).toBe(1);
  });

  it('builds faster for a nation with a build-speed bonus', () => {
    const plain = player();
    act(plain, { type: 'place', buildingType: 'storage', row: 10, col: 10 });
    const roman = player();
    roman.nation = 'romans';
    act(roman, { type: 'place', buildingType: 'storage', row: 10, col: 10 });
    expect(last(roman).constructionEndsAt as number).toBeLessThan(last(plain).constructionEndsAt as number);
  });

  it('gives every building its own id', () => {
    const state = player();
    act(state, { type: 'place', buildingType: 'wall', row: 2, col: 2 });
    act(state, { type: 'place', buildingType: 'wall', row: 2, col: 3 });
    act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 });
    expect(new Set(state.buildings.map((b) => b.id)).size).toBe(state.buildings.length);
  });

  it('rejects unknown building types, including Object.prototype keys', () => {
    const state = player();
    for (const buildingType of ['palace', '', 'constructor', '__proto__', 'toString', 'valueOf']) {
      expectFail(actRaw(state, { type: 'place', buildingType, row: 10, col: 10 }), 'Unknown building');
    }
    for (const buildingType of [undefined, null, 3, {}, ['farm']]) {
      expectFail(actRaw(state, { type: 'place', buildingType, row: 10, col: 10 }), 'Unknown building');
    }
    expect(state.buildings).toHaveLength(1);
  });

  it('never builds a second Town Center', () => {
    const state = player();
    expectFail(act(state, { type: 'place', buildingType: 'townCenter', row: 5, col: 5 }), 'Cannot build that');
  });

  it('rejects buildings of a later age and says when they unlock', () => {
    const state = player();
    expectFail(act(state, { type: 'place', buildingType: 'barracks', row: 10, col: 10 }), `Unlocks in the ${AGES.bronze.name}`);
    expectFail(act(state, { type: 'place', buildingType: 'castle', row: 10, col: 10 }), `Unlocks in the ${AGES.medieval.name}`);
    expect(state.resources.gold).toBe(fresh().resources.gold);
  });

  it('enforces the per-age limit and raises it in the next age', () => {
    const state = player();
    const limit = buildingLimit('farm', 'stone');
    for (let i = 0; i < limit; i++) give(state, 'farm', 2, 2 + i * 4);
    expectFail(act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 }), `Limit reached (${limit}) for this age`);

    setAge(state, 'bronze');
    expect(buildingLimit('farm', 'bronze')).toBeGreaterThan(limit);
    expect(act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 }).ok).toBe(true);
  });

  it('counts unfinished buildings towards the limit', () => {
    const state = player();
    expect(buildingLimit('goldMine', 'stone')).toBe(1);
    expect(act(state, { type: 'place', buildingType: 'goldMine', row: 10, col: 10 }).ok).toBe(true);
    expectFail(act(state, { type: 'place', buildingType: 'goldMine', row: 2, col: 2 }), /^Limit reached/);
  });

  it('holds every building type to its limit in every age', () => {
    for (const age of AGE_ORDER) {
      for (const type of ALL_BUILDING_TYPES) {
        if (type === 'townCenter') continue;
        const limit = buildingLimit(type, age);
        const make = (count: number): PlayerState => {
          const state = player();
          setAge(state, age);
          state.resources.gold = 10_000_000;
          // Parked in a far corner; `give` does not check the rules.
          for (let i = 0; i < count; i++) give(state, type, 34, 34);
          return state;
        };

        if (!isBuildingUnlocked(type, age)) {
          expect(limit, `${type} in ${age}`).toBe(0);
          expectFail(act(make(0), { type: 'place', buildingType: type, row: 1, col: 1 }), /^Unlocks in/);
          continue;
        }
        expect(act(make(limit - 1), { type: 'place', buildingType: type, row: 1, col: 1 }).ok, `${type} in ${age}`).toBe(true);
        expectFail(act(make(limit), { type: 'place', buildingType: type, row: 1, col: 1 }), `Limit reached (${limit}) for this age`);
      }
    }
  });

  it('needs the gold for it', () => {
    const state = player();
    state.resources.gold = buildingCost('farm', 1) - 1;
    expectFail(act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 }), 'Not enough gold');
    expect(state.buildings).toHaveLength(1);
    state.resources.gold = buildingCost('farm', 1);
    expect(act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 }).ok).toBe(true);
    expect(state.resources.gold).toBe(0);
  });

  it('needs a free worker, and gets one back when a job finishes', () => {
    const state = player();
    expect(act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 }).ok).toBe(true);
    expect(act(state, { type: 'place', buildingType: 'goldMine', row: 10, col: 14 }).ok).toBe(true);
    const gold = state.resources.gold;
    expectFail(act(state, { type: 'place', buildingType: 'house', row: 10, col: 24 }), 'All workers are busy');
    expect(state.resources.gold).toBe(gold);
    expect(state.buildings).toHaveLength(3);

    // Both timers are 10 s; the action itself catches the state up first.
    expect(act(state, { type: 'place', buildingType: 'house', row: 10, col: 24 }, T0 + MINUTE).ok).toBe(true);
  });

  it('gains a worker from each finished house', () => {
    const state = player();
    occupyWorkers(state);
    expectFail(act(state, { type: 'place', buildingType: 'storage', row: 10, col: 10 }), 'All workers are busy');

    const house = give(state, 'house', 26, 26);
    house.constructionEndsAt = T0 + HOUR; // an unfinished house houses nobody
    expect(freeWorkers(state)).toBe(-1);
    delete house.constructionEndsAt;
    expect(freeWorkers(state)).toBe(1);
    expect(act(state, { type: 'place', buildingType: 'storage', row: 10, col: 10 }).ok).toBe(true);
    expectFail(act(state, { type: 'place', buildingType: 'farm', row: 2, col: 2 }), 'All workers are busy');
  });

  it('rejects positions off the grid', () => {
    const state = player();
    const size = BUILDINGS.farm.width;
    for (const [row, col] of [[-1, 10], [10, -1], [GRID_SIZE - size + 1, 10], [10, GRID_SIZE - size + 1], [GRID_SIZE, GRID_SIZE], [1e9, 0]]) {
      expectFail(act(state, { type: 'place', buildingType: 'farm', row, col }), 'Out of bounds');
    }
    // The last cells that fit are fine.
    expect(act(state, { type: 'place', buildingType: 'farm', row: GRID_SIZE - size, col: GRID_SIZE - size }).ok).toBe(true);
    expect(act(state, { type: 'place', buildingType: 'wall', row: 0, col: 0 }).ok).toBe(true);
    expect(act(state, { type: 'place', buildingType: 'wall', row: GRID_SIZE - 1, col: 0 }).ok).toBe(true);
    expectFail(act(state, { type: 'place', buildingType: 'wall', row: GRID_SIZE, col: 0 }), 'Out of bounds');
  });

  it('rejects positions that are not whole cells', () => {
    const state = player();
    for (const [row, col] of [[10.5, 10], [10, 10.01], [NaN, 10], [10, Infinity], ['10', 10], [null, 10], [undefined, undefined]]) {
      expectFail(actRaw(state, { type: 'place', buildingType: 'farm', row, col }), 'Invalid position');
    }
    expect(state.buildings).toHaveLength(1);
  });

  it('rejects a spot that overlaps another building', () => {
    const state = player();
    const tc = state.buildings[0];
    expectFail(act(state, { type: 'place', buildingType: 'farm', row: tc.row, col: tc.col }), 'That spot is taken');
    expectFail(act(state, { type: 'place', buildingType: 'farm', row: tc.row - 1, col: tc.col - 1 }), 'That spot is taken');
    expectFail(act(state, { type: 'place', buildingType: 'wall', row: tc.row + 1, col: tc.col + 1 }), 'That spot is taken');
    expect(state.resources.gold).toBe(fresh().resources.gold);
  });

  it('keeps one empty cell between ordinary buildings, diagonals included', () => {
    const state = player();
    const tc = state.buildings[0];
    const size = BUILDINGS.farm.width;
    // Flush above, flush to the left, and touching corner to corner.
    expectFail(act(state, { type: 'place', buildingType: 'farm', row: tc.row - size, col: tc.col }), 'Too close to another building');
    expectFail(act(state, { type: 'place', buildingType: 'farm', row: tc.row, col: tc.col - size }), 'Too close to another building');
    expectFail(act(state, { type: 'place', buildingType: 'farm', row: tc.row - size, col: tc.col - size }), 'Too close to another building');
    expectFail(act(state, { type: 'place', buildingType: 'farm', row: tc.row + 3, col: tc.col + 3 }), 'Too close to another building');
    // One cell of air is enough.
    expect(act(state, { type: 'place', buildingType: 'farm', row: tc.row - size - 1, col: tc.col }).ok).toBe(true);
    expect(act(state, { type: 'place', buildingType: 'house', row: tc.row + 4, col: tc.col + 4 }).ok).toBe(true);
  });

  it('builds walls instantly, for gold only, flush against anything', () => {
    const state = player();
    occupyWorkers(state);
    const tc = state.buildings[0];
    const gold = state.resources.gold;

    const result = act(state, { type: 'place', buildingType: 'wall', row: tc.row - 1, col: tc.col });
    expect(result.ok).toBe(true);
    const wall = last(state);
    expect(wall.constructionEndsAt).toBeUndefined();
    expect(wall.constructionStartedAt).toBeUndefined();
    expect(state.resources.gold).toBe(gold - buildingCost('wall', 1));
    expect(state.stats.buildingsBuilt).toBe(1);

    // Wall next to wall, and an ordinary building right next to a wall.
    expect(act(state, { type: 'place', buildingType: 'wall', row: tc.row - 1, col: tc.col + 1 }).ok).toBe(true);
    give(state, 'house', 5, 5);
    expect(act(state, { type: 'place', buildingType: 'wall', row: 5, col: 7 }).ok).toBe(true);
    expect(placementError(state, 'farm', 5, 8)).toBeNull();
    expectFail(act(state, { type: 'place', buildingType: 'wall', row: 5, col: 7 }), 'That spot is taken');
  });

  it('harvests a wild node that ends up under the new building', () => {
    const state = player();
    state.nodes = [
      { id: 'n_a', type: 'berry', row: 10, col: 11 },
      { id: 'n_b', type: 'ore', row: 11, col: 10 },
      { id: 'n_c', type: 'ore', row: 12, col: 12 },
    ];
    const before = { ...state.resources };
    const result = act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 });
    expect(result.ok).toBe(true);
    expect(state.nodes.map((n) => n.id)).toEqual(['n_c']);
    const reward = nodeReward('stone');
    expect(state.resources.food).toBe(before.food + reward);
    expect(state.resources.gold).toBe(before.gold - buildingCost('farm', 1) + reward);
    expect(result.events.filter((e) => e.type === 'gathered')).toHaveLength(2);
  });

  it('reports what finished since the last look, even when the action itself fails', () => {
    const state = player();
    act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 });
    const farm = last(state);
    const result = act(state, { type: 'place', buildingType: 'castle', row: 2, col: 2 }, T0 + MINUTE);
    expect(result.ok).toBe(false);
    expect(result.events).toEqual([
      { type: 'built', buildingId: farm.id, row: 10, col: 10, text: BUILDINGS.farm.name },
    ]);
    expect(farm.constructionEndsAt).toBeUndefined();
  });
});

describe('buildBlocker / placementError', () => {
  it('explain the same refusals without changing anything', () => {
    const state = player();
    const snapshot = JSON.stringify(state);
    expect(buildBlocker(state, 'farm')).toBeNull();
    expect(buildBlocker(state, 'townCenter')).toBe('Cannot build that');
    expect(buildBlocker(state, 'tower')).toMatch(/^Unlocks in/);
    expect(placementError(state, 'farm', 10, 10)).toBeNull();
    expect(placementError(state, 'farm', -1, 10)).toBe('Out of bounds');
    expect(placementError(state, 'farm', 18, 18)).toBe('That spot is taken');
    expect(JSON.stringify(state)).toBe(snapshot);
  });

  it('lets a building be checked against everything but itself', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    expect(placementError(state, 'farm', 10, 11)).toBe('That spot is taken');
    expect(placementError(state, 'farm', 10, 11, farm.id)).toBeNull();
  });
});

// ------------------------------------------------------------
// move
// ------------------------------------------------------------

describe('move', () => {
  it('moves a building to a free spot', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    const gold = state.resources.gold;
    expect(act(state, { type: 'move', buildingId: farm.id, row: 4, col: 6 }).ok).toBe(true);
    expect(farm).toMatchObject({ row: 4, col: 6, level: 1 });
    expect(state.resources.gold).toBe(gold);
  });

  it('may overlap its own old footprint', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    expect(act(state, { type: 'move', buildingId: farm.id, row: 10, col: 11 }).ok).toBe(true);
    expect(farm.col).toBe(11);
  });

  it('moves the Town Center too', () => {
    const state = player();
    expect(act(state, { type: 'move', buildingId: 'tc', row: 2, col: 2 }).ok).toBe(true);
    expect(state.buildings[0]).toMatchObject({ row: 2, col: 2 });
  });

  it('keeps a running timer', () => {
    const state = player();
    act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 });
    const farm = last(state);
    const endsAt = farm.constructionEndsAt;
    expect(act(state, { type: 'move', buildingId: farm.id, row: 4, col: 4 }, T0 + SECOND).ok).toBe(true);
    expect(farm.constructionEndsAt).toBe(endsAt);
  });

  it('obeys the same placement rules', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    give(state, 'house', 4, 4);
    const tc = state.buildings[0];
    expectFail(act(state, { type: 'move', buildingId: farm.id, row: tc.row + 1, col: tc.col + 1 }), 'That spot is taken');
    expectFail(act(state, { type: 'move', buildingId: farm.id, row: 4, col: 6 }), 'Too close to another building');
    expectFail(act(state, { type: 'move', buildingId: farm.id, row: -2, col: 6 }), 'Out of bounds');
    expectFail(act(state, { type: 'move', buildingId: farm.id, row: GRID_SIZE - 1, col: 6 }), 'Out of bounds');
    expectFail(actRaw(state, { type: 'move', buildingId: farm.id, row: 6.5, col: 6 }), 'Invalid position');
    expect(farm).toMatchObject({ row: 10, col: 10 });
  });

  it('rejects a building that does not exist', () => {
    const state = player();
    expectFail(act(state, { type: 'move', buildingId: 'ghost', row: 4, col: 4 }), 'Building not found');
    expectFail(actRaw(state, { type: 'move', row: 4, col: 4 }), 'Building not found');
  });

  it('harvests nodes under the new footprint', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    state.nodes = [{ id: 'n_a', type: 'ore', row: 5, col: 5 }];
    const gold = state.resources.gold;
    expect(act(state, { type: 'move', buildingId: farm.id, row: 4, col: 4 }).ok).toBe(true);
    expect(state.nodes).toEqual([]);
    expect(state.resources.gold).toBe(gold + nodeReward('stone'));
  });
});

// ------------------------------------------------------------
// remove
// ------------------------------------------------------------

describe('remove', () => {
  it('demolishes a building and refunds half of what it cost', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10, 2);
    state.resources.gold = 100;
    const refund = buildingRefund('farm', 2);
    expect(refund).toBe(Math.floor((buildingCost('farm', 1) + buildingCost('farm', 2)) * BUILDING_REFUND_RATE));

    const result = act(state, { type: 'remove', buildingId: farm.id });
    expect(result.ok).toBe(true);
    expect(state.buildings.find((b) => b.id === farm.id)).toBeUndefined();
    expect(state.resources.gold).toBe(100 + refund);
    expect(result.events).toEqual([{ type: 'refund', row: 10, col: 10, resources: { food: 0, gold: refund, oil: 0 } }]);
  });

  it('never refunds more than the stores can hold', () => {
    const state = player();
    const house = give(state, 'house', 10, 10);
    const cap = storageCaps(state).gold;
    state.resources.gold = cap - 5;
    expect(act(state, { type: 'remove', buildingId: house.id }).ok).toBe(true);
    expect(state.resources.gold).toBe(cap);
  });

  it('never gives back more than was paid (build then demolish loses gold)', () => {
    const state = player();
    const gold = state.resources.gold;
    act(state, { type: 'place', buildingType: 'wall', row: 2, col: 2 });
    act(state, { type: 'remove', buildingId: last(state).id });
    expect(state.resources.gold).toBeLessThan(gold);
    expect(state.resources.gold).toBe(gold - buildingCost('wall', 1) + buildingRefund('wall', 1));
  });

  it('protects the Town Center', () => {
    const state = player();
    expectFail(act(state, { type: 'remove', buildingId: 'tc' }), 'The Town Center cannot be demolished');
    expect(state.buildings).toHaveLength(1);
  });

  it('rejects a building that does not exist', () => {
    expectFail(act(player(), { type: 'remove', buildingId: 'ghost' }), 'Building not found');
  });

  it('refuses while the building is being built or upgraded', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    farm.constructionEndsAt = T0 + MINUTE;
    expectFail(act(state, { type: 'remove', buildingId: farm.id }), 'Cancel the work here first');
    delete farm.constructionEndsAt;
    farm.upgradeEndsAt = T0 + MINUTE;
    expectFail(act(state, { type: 'remove', buildingId: farm.id }), 'Cancel the work here first');
    expect(state.buildings).toContain(farm);
  });

  it('refuses while troops train there', () => {
    const state = playerIn('bronze');
    const barracks = give(state, 'barracks', 10, 10);
    expect(act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior' }).ok).toBe(true);
    expectFail(act(state, { type: 'remove', buildingId: barracks.id }), 'Troops are still training here');
    // The trained troop still needs somewhere to live.
    expectFail(act(state, { type: 'remove', buildingId: barracks.id }, T0 + MINUTE), 'Your army would no longer fit');
    state.army.warrior = 0;
    expect(act(state, { type: 'remove', buildingId: barracks.id }, T0 + MINUTE).ok).toBe(true);
  });

  it('keeps a second barracks removable while the army fits in the first', () => {
    const state = playerIn('bronze');
    const one = give(state, 'barracks', 10, 10);
    const two = give(state, 'barracks', 10, 16);
    state.army.warrior = 2;
    expect(act(state, { type: 'remove', buildingId: two.id }).ok).toBe(true);
    expect(state.buildings).toContain(one);
  });

  it('refuses to demolish a house whose worker is busy', () => {
    const state = playerIn('bronze');
    const house = give(state, 'house', 10, 10);
    state.resources.gold = storageCaps(state).gold;
    for (const [row, col] of [[20, 4], [26, 4], [32, 4]]) {
      expect(act(state, { type: 'place', buildingType: 'farm', row, col }).ok).toBe(true);
    }
    expect(freeWorkers(state)).toBe(0);
    expectFail(act(state, { type: 'remove', buildingId: house.id }), 'The workers living here are busy');
    expect(state.buildings).toContain(house);
  });

  it('refuses to demolish a storehouse that is holding goods', () => {
    const state = playerIn('bronze');
    const store = give(state, 'storage', 10, 10);
    state.resources.food = storageCaps(state).food;
    expectFail(act(state, { type: 'remove', buildingId: store.id }), 'Spend what is stored here first');
    state.resources.food = 100;
    state.resources.gold = 100;
    expect(act(state, { type: 'remove', buildingId: store.id }).ok).toBe(true);
  });

  it('refuses to remove the Blacksmith mid-upgrade or the Library mid-research', () => {
    const state = playerIn('enlightenment');
    const smith = give(state, 'blacksmith', 2, 2);
    const library = give(state, 'library', 6, 6);
    const university = give(state, 'university', 10, 10);
    state.unitUpgrade = { id: 'warrior', startedAt: T0, endsAt: T0 + MINUTE };
    state.research = { id: 'masonry', startedAt: T0, endsAt: T0 + MINUTE };

    expectFail(act(state, { type: 'remove', buildingId: smith.id }), 'An upgrade is being forged here');
    expectFail(act(state, { type: 'remove', buildingId: library.id }), 'Research is in progress');
    expectFail(act(state, { type: 'remove', buildingId: university.id }), 'Research is in progress');

    expect(act(state, { type: 'remove', buildingId: smith.id }, T0 + MINUTE).ok).toBe(true);
    expect(act(state, { type: 'remove', buildingId: library.id }, T0 + MINUTE).ok).toBe(true);
  });
});

// ------------------------------------------------------------
// upgrade
// ------------------------------------------------------------

describe('upgrade', () => {
  it('pays, takes a worker and raises the level when the timer ends', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    const gold = state.resources.gold;
    const result = act(state, { type: 'upgrade', buildingId: farm.id });
    expect(result.ok).toBe(true);
    expect(state.resources.gold).toBe(gold - buildingCost('farm', 2));
    expect(farm.level).toBe(1);
    expect(farm.upgradeStartedAt).toBe(T0);
    expect(farm.upgradeEndsAt).toBe(T0 + buildTime(state, 'farm', 2) * SECOND);
    expect(busyWorkers(state)).toBe(1);

    const events = advance(state, farm.upgradeEndsAt as number);
    expect(events.map((e) => e.type)).toEqual(['upgraded']);
    expect(farm.level).toBe(2);
    expect(busyWorkers(state)).toBe(0);
    expect(state.stats.upgradesDone).toBe(1);
  });

  it('keeps a producer working while it is upgraded', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    farm.lastCollectedAt = T0;
    act(state, { type: 'upgrade', buildingId: farm.id });
    expect(producerStored(state, farm, T0 + 5 * SECOND)).toBeGreaterThan(0);
  });

  it('stops at the level cap of the age and continues in the next', () => {
    const state = player();
    state.resources.gold = 100_000;
    const farm = give(state, 'farm', 10, 10, maxBuildingLevel('farm', 'stone'));
    expectFail(act(state, { type: 'upgrade', buildingId: farm.id }), 'Reach the next age to upgrade further');
    expect(state.resources.gold).toBe(100_000);

    setAge(state, 'bronze');
    expect(act(state, { type: 'upgrade', buildingId: farm.id }).ok).toBe(true);
  });

  it('holds every upgradable building to the level cap of every age', () => {
    for (const age of AGE_ORDER) {
      for (const type of ALL_BUILDING_TYPES) {
        if (BUILDINGS[type].fixedLevel || !isBuildingUnlocked(type, age)) continue;
        const cap = maxBuildingLevel(type, age);
        const make = (level: number): [PlayerState, BuildingData] => {
          const state = player();
          setAge(state, age);
          state.resources.gold = 1e12;
          return [state, give(state, type, 2, 2, level)];
        };
        const [below, a] = make(cap - 1);
        expect(act(below, { type: 'upgrade', buildingId: a.id }).ok, `${type} ${cap - 1} in ${age}`).toBe(true);
        const [atCap, b] = make(cap);
        expectFail(act(atCap, { type: 'upgrade', buildingId: b.id }), 'Reach the next age to upgrade further');
        expect(b.level).toBe(cap);
      }
    }
  });

  it('never upgrades the Town Center directly', () => {
    const state = player();
    expectFail(act(state, { type: 'upgrade', buildingId: 'tc' }), 'Advance to the next age instead');
  });

  it('refuses a building that is already busy', () => {
    const state = playerIn('bronze');
    const farm = give(state, 'farm', 10, 10);
    expect(act(state, { type: 'upgrade', buildingId: farm.id }).ok).toBe(true);
    const gold = state.resources.gold;
    expectFail(act(state, { type: 'upgrade', buildingId: farm.id }), 'This building is busy');
    expect(state.resources.gold).toBe(gold);

    const mine = give(state, 'goldMine', 2, 2);
    mine.constructionEndsAt = T0 + MINUTE;
    expectFail(act(state, { type: 'upgrade', buildingId: mine.id }), 'This building is busy');
  });

  it('needs the gold for the next level', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    state.resources.gold = buildingCost('farm', 2) - 1;
    expectFail(act(state, { type: 'upgrade', buildingId: farm.id }), 'Not enough gold');
    expect(farm.upgradeEndsAt).toBeUndefined();
  });

  it('needs a free worker', () => {
    const state = player();
    const storage = give(state, 'storage', 10, 10);
    occupyWorkers(state);
    const gold = state.resources.gold;
    expectFail(act(state, { type: 'upgrade', buildingId: storage.id }), 'All workers are busy');
    expect(state.resources.gold).toBe(gold);
  });

  it('upgrades walls instantly without a worker', () => {
    const state = player();
    const wall = give(state, 'wall', 2, 2);
    occupyWorkers(state);
    const gold = state.resources.gold;
    const result = act(state, { type: 'upgrade', buildingId: wall.id });
    expect(result.ok).toBe(true);
    expect(wall.level).toBe(2);
    expect(wall.upgradeEndsAt).toBeUndefined();
    expect(state.resources.gold).toBe(gold - buildingCost('wall', 2));
    expect(state.stats.upgradesDone).toBe(1);
    expect(result.events.map((e) => e.type)).toEqual(['upgraded']);

    expect(maxBuildingLevel('wall', 'stone')).toBe(2);
    expectFail(act(state, { type: 'upgrade', buildingId: wall.id }), 'Reach the next age to upgrade further');
  });

  it('rejects a building that does not exist', () => {
    expectFail(act(player(), { type: 'upgrade', buildingId: 'ghost' }), 'Building not found');
  });
});

// ------------------------------------------------------------
// cancel
// ------------------------------------------------------------

describe('cancel', () => {
  it('cancels a construction: the building goes, half the gold comes back', () => {
    const state = player();
    const gold = state.resources.gold;
    act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 });
    const farm = last(state);
    const result = act(state, { type: 'cancel', buildingId: farm.id }, T0 + SECOND);
    expect(result.ok).toBe(true);
    const cost = buildingCost('farm', 1);
    const refund = Math.floor(cost * BUILDING_REFUND_RATE);
    expect(state.resources.gold).toBe(gold - cost + refund);
    expect(state.buildings).toHaveLength(1);
    expect(busyWorkers(state)).toBe(0);
    expect(result.events).toEqual([{ type: 'refund', row: 10, col: 10, resources: { food: 0, gold: refund, oil: 0 } }]);
    expect(state.stats.buildingsBuilt).toBe(0);
  });

  it('cancels an upgrade: the level stays, half the upgrade price comes back', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    const gold = state.resources.gold;
    act(state, { type: 'upgrade', buildingId: farm.id });
    const result = act(state, { type: 'cancel', buildingId: farm.id }, T0 + SECOND);
    expect(result.ok).toBe(true);
    const cost = buildingCost('farm', 2);
    expect(state.resources.gold).toBe(gold - cost + Math.floor(cost * BUILDING_REFUND_RATE));
    expect(farm.level).toBe(1);
    expect(farm.upgradeEndsAt).toBeUndefined();
    expect(farm.upgradeStartedAt).toBeUndefined();
    expect(busyWorkers(state)).toBe(0);
    expect(state.buildings).toContain(farm);

    // Nothing happens when the old timer would have ended.
    advance(state, T0 + HOUR);
    expect(farm.level).toBe(1);
  });

  it('cannot cancel what has already finished', () => {
    const state = player();
    act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 });
    const farm = last(state);
    expectFail(act(state, { type: 'cancel', buildingId: farm.id }, T0 + MINUTE), 'Nothing to cancel');
    expect(state.buildings).toContain(farm);
  });

  it('has nothing to cancel on an idle building, and rejects unknown ones', () => {
    const state = player();
    expectFail(act(state, { type: 'cancel', buildingId: 'tc' }), 'Nothing to cancel');
    expectFail(act(state, { type: 'cancel', buildingId: 'ghost' }), 'Building not found');
  });
});

// ------------------------------------------------------------
// rush
// ------------------------------------------------------------

describe('rush', () => {
  it('finishes a construction now for crowns', () => {
    const state = player();
    act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 });
    const farm = last(state);
    const crowns = state.crowns;
    const remaining = (farm.constructionEndsAt as number) - (T0 + 2 * SECOND);

    const result = act(state, { type: 'rush', target: 'building', id: farm.id }, T0 + 2 * SECOND);
    expect(result.ok).toBe(true);
    expect(state.crowns).toBe(crowns - rushCost(remaining));
    expect(farm.constructionEndsAt).toBeUndefined();
    expect(farm.lastCollectedAt).toBe(T0 + 2 * SECOND);
    expect(state.stats.buildingsBuilt).toBe(1);
    expect(busyWorkers(state)).toBe(0);
    expect(result.events.map((e) => e.type)).toEqual(['built']);
  });

  it('charges by the time that is left', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    farm.constructionEndsAt = T0 + 100 * SECOND;
    const crowns = state.crowns;
    expect(act(state, { type: 'rush', target: 'building', id: farm.id }, T0 + 40 * SECOND).ok).toBe(true);
    expect(state.crowns).toBe(crowns - rushCost(60 * SECOND));
    expect(rushCost(60 * SECOND)).toBe(4);
  });

  it('finishes an upgrade now', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    act(state, { type: 'upgrade', buildingId: farm.id });
    const crowns = state.crowns;
    const result = act(state, { type: 'rush', target: 'building', id: farm.id });
    expect(result.ok).toBe(true);
    expect(farm.level).toBe(2);
    expect(farm.upgradeEndsAt).toBeUndefined();
    expect(state.crowns).toBe(crowns - rushCost(buildTime(state, 'farm', 2) * SECOND));
    expect(result.events.map((e) => e.type)).toEqual(['upgraded']);
  });

  it('refuses without enough crowns and leaves the timer alone', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    farm.constructionEndsAt = T0 + HOUR;
    state.crowns = rushCost(HOUR) - 1;
    expectFail(act(state, { type: 'rush', target: 'building', id: farm.id }), 'Not enough crowns');
    expect(state.crowns).toBe(rushCost(HOUR) - 1);
    expect(farm.constructionEndsAt).toBe(T0 + HOUR);

    state.crowns = rushCost(HOUR);
    expect(act(state, { type: 'rush', target: 'building', id: farm.id }).ok).toBe(true);
    expect(state.crowns).toBe(0);
  });

  it('has nothing to speed up on an idle building', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    const crowns = state.crowns;
    expectFail(act(state, { type: 'rush', target: 'building', id: farm.id }), 'Nothing to speed up');
    expect(state.crowns).toBe(crowns);
  });

  it('rejects a building that does not exist or is not named', () => {
    const state = player();
    expectFail(act(state, { type: 'rush', target: 'building', id: 'ghost' }), 'Building not found');
    expectFail(act(state, { type: 'rush', target: 'building' }), 'Building not found');
  });

  it('has nothing to speed up when no such job is running', () => {
    const state = playerIn('bronze');
    const barracks = give(state, 'barracks', 10, 10);
    const crowns = state.crowns;
    expectFail(act(state, { type: 'rush', target: 'age' }), 'Nothing to speed up');
    expectFail(act(state, { type: 'rush', target: 'research' }), 'Nothing to speed up');
    expectFail(act(state, { type: 'rush', target: 'unitUpgrade' }), 'Nothing to speed up');
    expectFail(act(state, { type: 'rush', target: 'training', id: barracks.id }), 'Nothing to speed up');
    expectFail(act(state, { type: 'rush', target: 'training' }), 'Nothing to speed up');
    expectFail(actRaw(state, { type: 'rush', target: 'everything' }), 'Nothing to speed up');
    expectFail(actRaw(state, { type: 'rush' }), 'Nothing to speed up');
    expect(state.crowns).toBe(crowns);
  });

  it('finishes an age advance now', () => {
    const state = player();
    act(state, { type: 'advanceAge' });
    const crowns = state.crowns;
    const result = act(state, { type: 'rush', target: 'age' });
    expect(result.ok).toBe(true);
    expect(state.age).toBe('bronze');
    expect(state.ageAdvance).toBeNull();
    expect(state.crowns).toBe(crowns - rushCost(AGES.bronze.advanceTime * SECOND));
    expect(result.events).toEqual([{ type: 'ageAdvanced', text: 'bronze' }]);
  });

  it('finishes research now', () => {
    const state = playerIn('classical');
    give(state, 'library', 10, 10);
    act(state, { type: 'research', tech: 'masonry' });
    const crowns = state.crowns;
    const result = act(state, { type: 'rush', target: 'research' });
    expect(result.ok).toBe(true);
    expect(state.techs.masonry).toBe(1);
    expect(state.research).toBeNull();
    expect(state.crowns).toBe(crowns - rushCost(researchTime(1) * SECOND));
  });

  it('finishes a unit upgrade now', () => {
    const state = playerIn('iron');
    give(state, 'blacksmith', 10, 10);
    act(state, { type: 'upgradeUnit', unit: 'warrior' });
    const crowns = state.crowns;
    expect(act(state, { type: 'rush', target: 'unitUpgrade' }).ok).toBe(true);
    expect(state.unitLevels.warrior).toBe(2);
    expect(state.unitUpgrade).toBeNull();
    expect(state.crowns).toBe(crowns - rushCost(unitUpgradeTime(2) * SECOND));
  });

  it('finishes the whole training queue of one building, priced by its last troop', () => {
    const state = playerIn('medieval');
    const first = give(state, 'barracks', 2, 2);
    const second = give(state, 'barracks', 8, 8);
    act(state, { type: 'train', buildingId: first.id, unit: 'warrior', count: 3 });
    act(state, { type: 'train', buildingId: second.id, unit: 'warrior', count: 2 });
    const crowns = state.crowns;

    const result = act(state, { type: 'rush', target: 'training', id: first.id });
    expect(result.ok).toBe(true);
    expect(state.army.warrior).toBe(3);
    expect(state.crowns).toBe(crowns - rushCost(3 * trainingTime(state, 'warrior') * SECOND));
    expect(result.events.filter((e) => e.type === 'trained')).toHaveLength(3);
    // The other barracks keeps training at its own pace.
    expect(state.training).toHaveLength(2);
    expect(state.training.every((j) => j.buildingId === second.id)).toBe(true);
  });
});

// ------------------------------------------------------------
// collect / collectAll
// ------------------------------------------------------------

describe('collect', () => {
  function withFarm(): [PlayerState, BuildingData] {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    farm.lastCollectedAt = T0;
    return [state, farm];
  }

  it('moves what the producer made into the stores', () => {
    const [state, farm] = withFarm();
    const now = T0 + 6 * MINUTE;
    const waiting = producerStored(state, farm, now);
    expect(waiting).toBe(BUILDINGS.farm.productionRate! / 10);
    const food = state.resources.food;

    const result = act(state, { type: 'collect', buildingId: farm.id }, now);
    expect(result.ok).toBe(true);
    expect(state.resources.food).toBe(food + waiting);
    expect(farm.lastCollectedAt).toBe(now);
    expect(producerStored(state, farm, now)).toBe(0);
    expect(state.stats.resourcesCollected).toBe(waiting);
    expect(result.events).toEqual([
      { type: 'collected', buildingId: farm.id, row: 10, col: 10, resources: { food: waiting } },
    ]);
  });

  it('collects gold from a mine into gold', () => {
    const state = player();
    const mine = give(state, 'goldMine', 10, 10);
    mine.lastCollectedAt = T0;
    state.resources.gold = 0;
    const now = T0 + 6 * MINUTE;
    const waiting = producerStored(state, mine, now);
    expect(act(state, { type: 'collect', buildingId: mine.id }, now).ok).toBe(true);
    expect(state.resources).toMatchObject({ gold: waiting, food: fresh().resources.food });
  });

  it('has nothing to collect right after a collection', () => {
    const [state, farm] = withFarm();
    expectFail(act(state, { type: 'collect', buildingId: farm.id }), 'Nothing to collect yet');
    act(state, { type: 'collect', buildingId: farm.id }, T0 + 6 * MINUTE);
    expectFail(act(state, { type: 'collect', buildingId: farm.id }, T0 + 6 * MINUTE), 'Nothing to collect yet');
  });

  it('has nothing to collect from a building still under construction', () => {
    const state = player();
    act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 });
    expectFail(act(state, { type: 'collect', buildingId: last(state).id }, T0 + SECOND), 'Nothing to collect yet');
  });

  it('rejects buildings that produce nothing, and unknown ones', () => {
    const state = player();
    const house = give(state, 'house', 10, 10);
    expectFail(act(state, { type: 'collect', buildingId: house.id }), 'Nothing to collect here');
    expectFail(act(state, { type: 'collect', buildingId: 'tc' }), 'Nothing to collect here');
    expectFail(act(state, { type: 'collect', buildingId: 'ghost' }), 'Nothing to collect here');
  });

  it('refuses when the stores are full and keeps the harvest waiting', () => {
    const [state, farm] = withFarm();
    state.resources.food = storageCaps(state).food;
    const now = T0 + 6 * MINUTE;
    expectFail(act(state, { type: 'collect', buildingId: farm.id }, now), 'Storage is full');
    expect(farm.lastCollectedAt).toBe(T0);
    expect(producerStored(state, farm, now)).toBeGreaterThan(0);
    expect(state.stats.resourcesCollected).toBe(0);
  });

  it('takes only what fits and leaves the rest inside the producer', () => {
    const [state, farm] = withFarm();
    const cap = storageCaps(state).food;
    const now = T0 + HOUR;
    const waiting = producerStored(state, farm, now);
    expect(waiting).toBe(producerCapacity(farm));
    const room = 150;
    state.resources.food = cap - room;

    const result = act(state, { type: 'collect', buildingId: farm.id }, now);
    expect(result.ok).toBe(true);
    expect(state.resources.food).toBe(cap);
    expect(state.stats.resourcesCollected).toBe(room);
    expect(result.events[0].resources).toEqual({ food: room });

    // The remainder is still there (to within the one unit lost to rounding)...
    const left = producerStored(state, farm, now);
    expect(left).toBeGreaterThanOrEqual(waiting - room - 1);
    expect(left).toBeLessThanOrEqual(waiting - room);
    // ...and the farm keeps filling from that point, not from zero.
    expect(producerStored(state, farm, now + 6 * MINUTE)).toBeGreaterThan(left);

    // Free some room and the rest can be collected.
    state.resources.food = 0;
    expect(act(state, { type: 'collect', buildingId: farm.id }, now).ok).toBe(true);
    expect(state.resources.food).toBe(left);
  });

  it('cannot be milked: collecting twice never yields more than waiting once', () => {
    const [state, farm] = withFarm();
    state.resources.food = 0;
    const now = T0 + 9 * MINUTE;
    const expected = producerStored(state, farm, now);
    act(state, { type: 'collect', buildingId: farm.id }, T0 + 3 * MINUTE);
    act(state, { type: 'collect', buildingId: farm.id }, T0 + 5 * MINUTE);
    act(state, { type: 'collect', buildingId: farm.id }, now);
    expect(state.resources.food).toBeLessThanOrEqual(expected);
    expect(state.resources.food).toBeGreaterThanOrEqual(expected - 3);
  });
});

describe('collectAll', () => {
  it('collects from every producer at once', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    const mine = give(state, 'goldMine', 14, 14);
    farm.lastCollectedAt = T0;
    mine.lastCollectedAt = T0;
    state.resources = { food: 0, gold: 0, oil: 0 };
    const now = T0 + 6 * MINUTE;
    const food = producerStored(state, farm, now);
    const gold = producerStored(state, mine, now);

    const result = act(state, { type: 'collectAll' }, now);
    expect(result.ok).toBe(true);
    expect(state.resources).toEqual({ food, gold, oil: 0 });
    expect(state.stats.resourcesCollected).toBe(food + gold);
    expect(result.events.filter((e) => e.type === 'collected')).toHaveLength(2);
    expect(farm.lastCollectedAt).toBe(now);
    expect(mine.lastCollectedAt).toBe(now);
  });

  it('has nothing to collect without producers or right after collecting', () => {
    const state = player();
    expectFail(act(state, { type: 'collectAll' }, T0 + HOUR), 'Nothing to collect yet');
    const farm = give(state, 'farm', 10, 10);
    farm.lastCollectedAt = T0 + HOUR;
    expectFail(act(state, { type: 'collectAll' }, T0 + HOUR), 'Nothing to collect yet');
  });

  it('says the stores are full when nothing fits', () => {
    const state = player();
    give(state, 'farm', 10, 10).lastCollectedAt = T0;
    give(state, 'goldMine', 14, 14).lastCollectedAt = T0;
    fillStores(state);
    expectFail(act(state, { type: 'collectAll' }, T0 + HOUR), 'Storage is full');
  });

  it('still collects what has room when another resource is full', () => {
    const state = player();
    const farm = give(state, 'farm', 10, 10);
    const mine = give(state, 'goldMine', 14, 14);
    farm.lastCollectedAt = T0;
    mine.lastCollectedAt = T0;
    state.resources = { food: storageCaps(state).food, gold: 0, oil: 0 };
    const now = T0 + 6 * MINUTE;
    const gold = producerStored(state, mine, now);
    const result = act(state, { type: 'collectAll' }, now);
    expect(result.ok).toBe(true);
    expect(state.resources.gold).toBe(gold);
    expect(state.resources.food).toBe(storageCaps(state).food);
    expect(result.events.filter((e) => e.type === 'collected')).toHaveLength(1);
    expect(farm.lastCollectedAt).toBe(T0);
    expect(mine.lastCollectedAt).toBe(now);
  });
});

// ------------------------------------------------------------
// gather
// ------------------------------------------------------------

describe('gather', () => {
  it('turns a berry bush into food and an ore rock into gold', () => {
    const state = player();
    state.nodes = [
      { id: 'n_a', type: 'berry', row: 5, col: 5 },
      { id: 'n_b', type: 'ore', row: 8, col: 8 },
    ];
    state.resources = { food: 0, gold: 0, oil: 0 };
    const reward = nodeReward('stone');

    const berry = act(state, { type: 'gather', nodeId: 'n_a' });
    expect(berry.ok).toBe(true);
    expect(state.resources).toEqual({ food: reward, gold: 0, oil: 0 });
    expect(berry.events).toEqual([{ type: 'gathered', row: 5, col: 5, resources: { food: reward, gold: 0, oil: 0 } }]);

    expect(act(state, { type: 'gather', nodeId: 'n_b' }).ok).toBe(true);
    expect(state.resources).toEqual({ food: reward, gold: reward, oil: 0 });
    expect(state.nodes).toEqual([]);
    expect(state.stats.nodesGathered).toBe(2);
  });

  it('pays more in a later age', () => {
    const state = playerIn('iron');
    state.nodes = [{ id: 'n_a', type: 'ore', row: 5, col: 5 }];
    state.resources.gold = 0;
    act(state, { type: 'gather', nodeId: 'n_a' });
    expect(state.resources.gold).toBe(nodeReward('iron'));
    expect(nodeReward('iron')).toBeGreaterThan(nodeReward('stone'));
  });

  it('cannot gather the same node twice, or one that never existed', () => {
    const state = player();
    state.nodes = [{ id: 'n_a', type: 'berry', row: 5, col: 5 }];
    act(state, { type: 'gather', nodeId: 'n_a' });
    const food = state.resources.food;
    expectFail(act(state, { type: 'gather', nodeId: 'n_a' }), 'It is already gone');
    expectFail(act(state, { type: 'gather', nodeId: 'n_zzz' }), 'It is already gone');
    expect(state.resources.food).toBe(food);
    expect(state.stats.nodesGathered).toBe(1);
  });

  it('leaves the node in place when the stores are full', () => {
    const state = player();
    state.nodes = [{ id: 'n_a', type: 'berry', row: 5, col: 5 }];
    fillStores(state);
    expectFail(act(state, { type: 'gather', nodeId: 'n_a' }), 'Storage is full');
    expect(state.nodes).toHaveLength(1);
    expect(state.stats.nodesGathered).toBe(0);
  });

  it('restarts the spawn timer when the map was full of nodes', () => {
    const state = player();
    for (let i = 0; i < MAX_NODES; i++) state.nodes.push({ id: `n_${i}`, type: 'berry', row: 2, col: 2 + 3 * i });
    state.nextNodeAt = T0 + 5 * SECOND;
    state.resources.food = 0;
    expect(act(state, { type: 'gather', nodeId: 'n_0' }, T0 + SECOND).ok).toBe(true);
    expect(state.nodes).toHaveLength(MAX_NODES - 1);
    expect(state.nextNodeAt).toBe(T0 + SECOND + NODE_SPAWN_INTERVAL * SECOND);

    // With room left on the map the running timer is not touched.
    expect(act(state, { type: 'gather', nodeId: 'n_1' }, T0 + 2 * SECOND).ok).toBe(true);
    expect(state.nextNodeAt).toBe(T0 + SECOND + NODE_SPAWN_INTERVAL * SECOND);
  });

  it('grows back: a gathered map refills over time', () => {
    const state = fresh();
    state.resources = { food: 0, gold: 0, oil: 0 };
    for (const node of [...state.nodes]) act(state, { type: 'gather', nodeId: node.id });
    expect(state.nodes).toHaveLength(0);
    let now = T0;
    for (let i = 0; i < 20; i++) {
      now += NODE_SPAWN_INTERVAL * SECOND;
      advance(state, now);
    }
    expect(state.nodes).toHaveLength(MAX_NODES);
  });
});

// ------------------------------------------------------------
// advanceAge
// ------------------------------------------------------------

describe('advanceAge', () => {
  it('pays the price, keeps a worker busy and arrives when the timer ends', () => {
    const state = player();
    const before = { ...state.resources };
    const cost = AGES.bronze.advanceCost;
    const result = act(state, { type: 'advanceAge' });
    expect(result.ok).toBe(true);
    expect(state.resources.food).toBe(before.food - (cost.food ?? 0));
    expect(state.resources.gold).toBe(before.gold - (cost.gold ?? 0));
    expect(state.ageAdvance).toEqual({ startedAt: T0, endsAt: T0 + AGES.bronze.advanceTime * SECOND });
    expect(state.age).toBe('stone');
    expect(busyWorkers(state)).toBe(1);

    advance(state, T0 + AGES.bronze.advanceTime * SECOND);
    expect(state.age).toBe('bronze');
    expect(state.buildings[0].level).toBe(2);
    expect(busyWorkers(state)).toBe(0);
  });

  it('unlocks the new buildings, higher limits, bigger stores and higher levels', () => {
    const state = player();
    const farms = buildingLimit('farm', 'stone');
    for (let i = 0; i < farms; i++) give(state, 'farm', 2, 2 + 4 * i, maxBuildingLevel('farm', 'stone'));
    const capBefore = storageCaps(state).gold;
    expectFail(act(state, { type: 'place', buildingType: 'barracks', row: 10, col: 10 }), /^Unlocks in/);
    expectFail(act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 }), /^Limit reached/);

    act(state, { type: 'advanceAge' });
    const now = T0 + AGES.bronze.advanceTime * SECOND;
    state.resources.gold = 5000;

    expect(act(state, { type: 'place', buildingType: 'barracks', row: 10, col: 10 }, now).ok).toBe(true);
    expect(act(state, { type: 'place', buildingType: 'farm', row: 10, col: 26 }, now).ok).toBe(true);
    expect(storageCaps(state).gold).toBeGreaterThan(capBefore);
    // Both workers are now busy; a wall upgrade still shows the raised level cap.
    const wall = give(state, 'wall', 30, 30, maxBuildingLevel('wall', 'stone'));
    expect(act(state, { type: 'upgrade', buildingId: wall.id }, now).ok).toBe(true);
  });

  it('cannot be started twice', () => {
    const state = playerIn('stone');
    act(state, { type: 'advanceAge' });
    const snapshot = { ...state.resources };
    expectFail(act(state, { type: 'advanceAge' }), 'Already advancing');
    expect(state.resources).toEqual(snapshot);
  });

  it('needs every resource of the price', () => {
    const state = player();
    const cost = AGES.bronze.advanceCost;
    state.resources = { food: (cost.food ?? 0) - 1, gold: cost.gold ?? 0, oil: 0 };
    expectFail(act(state, { type: 'advanceAge' }), 'Not enough resources');
    state.resources = { food: cost.food ?? 0, gold: (cost.gold ?? 0) - 1, oil: 0 };
    expectFail(act(state, { type: 'advanceAge' }), 'Not enough resources');
    expect(state.ageAdvance).toBeNull();

    // The Modern Age also asks for oil.
    const industrial = playerIn('industrial');
    industrial.resources = { food: 1e9, gold: 1e9, oil: (AGES.modern.advanceCost.oil ?? 0) - 1 };
    expectFail(act(industrial, { type: 'advanceAge' }), 'Not enough resources');
    industrial.resources.oil += 1;
    expect(act(industrial, { type: 'advanceAge' }).ok).toBe(true);
    expect(industrial.resources.oil).toBe(0);
  });

  it('needs a free worker', () => {
    const state = player();
    occupyWorkers(state);
    const snapshot = { ...state.resources };
    expectFail(act(state, { type: 'advanceAge' }), 'All workers are busy');
    expect(state.resources).toEqual(snapshot);
  });

  it('stops at the final age', () => {
    const state = playerIn('digital');
    state.resources = { food: 1e9, gold: 1e9, oil: 1e9 };
    expectFail(act(state, { type: 'advanceAge' }), 'You have reached the final age');
  });

  it('walks through every age in order', () => {
    const state = player();
    let now = T0;
    for (let i = 1; i < AGE_ORDER.length; i++) {
      state.resources = { food: 1e9, gold: 1e9, oil: 1e9 };
      expect(act(state, { type: 'advanceAge' }, now).ok).toBe(true);
      now += AGES[AGE_ORDER[i]].advanceTime * SECOND;
      advance(state, now);
      expect(state.age).toBe(AGE_ORDER[i]);
      expect(state.buildings[0].level).toBe(i + 1);
    }
  });
});

// ------------------------------------------------------------
// train / cancelTraining
// ------------------------------------------------------------

describe('train', () => {
  function camp(level = 1): [PlayerState, BuildingData] {
    const state = playerIn('bronze');
    return [state, give(state, 'barracks', 10, 10, level)];
  }

  it('pays for a troop and delivers it when its timer ends', () => {
    const [state, barracks] = camp();
    const food = state.resources.food;
    const seconds = trainingTime(state, 'warrior');
    expect(act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior' }).ok).toBe(true);
    expect(state.resources.food).toBe(food - (UNITS.warrior.cost.food ?? 0));
    expect(state.training).toHaveLength(1);
    expect(state.training[0]).toMatchObject({ buildingId: barracks.id, unit: 'warrior', startsAt: T0, endsAt: T0 + seconds * SECOND });
    expect(state.army.warrior).toBe(0);

    advance(state, T0 + seconds * SECOND - 1);
    expect(state.army.warrior).toBe(0);
    advance(state, T0 + seconds * SECOND);
    expect(state.army.warrior).toBe(1);
    expect(state.training).toEqual([]);
    expect(state.stats.unitsTrained).toBe(1);
  });

  it('queues several troops back to back, in the order they were asked for', () => {
    const [state, barracks] = camp(2);
    const w = trainingTime(state, 'warrior') * SECOND;
    const a = trainingTime(state, 'archer') * SECOND;
    const food = state.resources.food;

    expect(act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior', count: 3 }).ok).toBe(true);
    expect(act(state, { type: 'train', buildingId: barracks.id, unit: 'archer', count: 2 }, T0 + SECOND).ok).toBe(true);

    expect(state.resources.food).toBe(food - 3 * UNITS.warrior.cost.food! - 2 * UNITS.archer.cost.food!);
    expect(state.training.map((j) => [j.unit, j.startsAt - T0, j.endsAt - T0])).toEqual([
      ['warrior', 0, w],
      ['warrior', w, 2 * w],
      ['warrior', 2 * w, 3 * w],
      ['archer', 3 * w, 3 * w + a],
      ['archer', 3 * w + a, 3 * w + 2 * a],
    ]);
    expect(new Set(state.training.map((j) => j.id)).size).toBe(5);

    advance(state, T0 + 2 * w);
    expect(state.army).toMatchObject({ warrior: 2, archer: 0 });
    advance(state, T0 + 3 * w + a);
    expect(state.army).toMatchObject({ warrior: 3, archer: 1 });
    advance(state, T0 + 3 * w + 2 * a);
    expect(state.army).toMatchObject({ warrior: 3, archer: 2 });
  });

  it('starts at once when the queue has already emptied', () => {
    const [state, barracks] = camp();
    act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior' });
    const later = T0 + HOUR;
    act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior' }, later);
    expect(state.training).toHaveLength(1);
    expect(state.training[0].startsAt).toBe(later);
    expect(state.army.warrior).toBe(1);
  });

  it('runs a separate queue in each building', () => {
    const state = playerIn('medieval');
    const first = give(state, 'barracks', 2, 2);
    const second = give(state, 'barracks', 8, 8);
    act(state, { type: 'train', buildingId: first.id, unit: 'warrior', count: 2 });
    act(state, { type: 'train', buildingId: second.id, unit: 'warrior', count: 1 });
    const own = state.training.filter((j) => j.buildingId === second.id);
    expect(own).toHaveLength(1);
    expect(own[0].startsAt).toBe(T0);
  });

  it('trains faster for a nation with a training bonus', () => {
    const [state, barracks] = camp();
    state.nation = 'japanese';
    act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior' });
    expect(state.training[0].endsAt - T0).toBe(trainingTime(state, 'warrior') * SECOND);
    expect(trainingTime(state, 'warrior')).toBeLessThan(UNITS.warrior.trainingTime);
  });

  it('rejects amounts outside 1..50', () => {
    const [state, barracks] = camp();
    state.techs.logistics = 100; // room is not the issue here
    for (const count of [0, -1, 51, 1e9, NaN, 'many', {}]) {
      expectFail(actRaw(state, { type: 'train', buildingId: barracks.id, unit: 'warrior', count }), 'Invalid amount');
    }
    expect(state.training).toEqual([]);
    expect(actRaw(state, { type: 'train', buildingId: barracks.id, unit: 'warrior', count: 2.9 }).ok).toBe(true);
    expect(state.training).toHaveLength(2);
  });

  it('stops at the army capacity, counting troops standing and in training', () => {
    const [state, barracks] = camp();
    const capacity = armyCapacity(state);
    expect(capacity).toBe(BUILDINGS.barracks.armyCapacity![0] + BUILDINGS.barracks.armyCapacity![1]);

    expectFail(act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior', count: capacity + 1 }), 'Not enough army space');
    expect(act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior', count: capacity - 4 }).ok).toBe(true);
    expectFail(act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior', count: 5 }), 'Not enough army space');

    // Finished troops keep taking the same room.
    advance(state, T0 + HOUR);
    expect(state.army.warrior).toBe(capacity - 4);
    expectFail(act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior', count: 5 }, T0 + HOUR), 'Not enough army space');
    expect(act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior', count: 4 }, T0 + HOUR).ok).toBe(true);
    expectFail(act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior' }, T0 + HOUR), 'Not enough army space');
  });

  it('counts big units by their size', () => {
    const state = playerIn('classical');
    const barracks = give(state, 'barracks', 10, 10, 4);
    const capacity = armyCapacity(state);
    const fits = Math.floor(capacity / UNITS.catapult.space);
    const before = { ...state.resources };
    expectFail(act(state, { type: 'train', buildingId: barracks.id, unit: 'catapult', count: fits + 1 }), 'Not enough army space');
    expect(act(state, { type: 'train', buildingId: barracks.id, unit: 'catapult', count: fits }).ok).toBe(true);
    expect(state.resources.food).toBe(before.food - fits * UNITS.catapult.cost.food!);
    expect(state.resources.gold).toBe(before.gold - fits * UNITS.catapult.cost.gold!);
  });

  it('needs the resources for the whole order', () => {
    const [state, barracks] = camp();
    state.resources.food = 3 * UNITS.warrior.cost.food! - 1;
    expectFail(act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior', count: 3 }), 'Not enough resources');
    expect(state.training).toEqual([]);
    expect(act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior', count: 2 }).ok).toBe(true);
  });

  it('needs the building level a unit asks for', () => {
    const [state, barracks] = camp(1);
    expectFail(
      act(state, { type: 'train', buildingId: barracks.id, unit: 'archer' }),
      `Needs ${BUILDINGS.barracks.name} level ${UNITS.archer.requiresLevel}`
    );
    barracks.level = UNITS.archer.requiresLevel;
    expect(act(state, { type: 'train', buildingId: barracks.id, unit: 'archer' }).ok).toBe(true);
    expectFail(act(state, { type: 'train', buildingId: barracks.id, unit: 'catapult' }), /^Needs Barracks level/);
  });

  it('only trains a unit in its own building', () => {
    const state = playerIn('classical');
    const barracks = give(state, 'barracks', 2, 2);
    const stable = give(state, 'stable', 8, 8);
    const farm = give(state, 'farm', 14, 14);
    expectFail(act(state, { type: 'train', buildingId: barracks.id, unit: 'cavalry' }), 'Cannot train that here');
    expectFail(act(state, { type: 'train', buildingId: stable.id, unit: 'warrior' }), 'Cannot train that here');
    expectFail(act(state, { type: 'train', buildingId: farm.id, unit: 'warrior' }), 'Cannot train that here');
    expectFail(act(state, { type: 'train', buildingId: 'tc', unit: 'warrior' }), 'Cannot train that here');
    expectFail(act(state, { type: 'train', buildingId: 'ghost', unit: 'warrior' }), 'Cannot train that here');
    expect(act(state, { type: 'train', buildingId: stable.id, unit: 'cavalry' }).ok).toBe(true);
  });

  it('rejects unknown units, including Object.prototype keys', () => {
    const [state, barracks] = camp();
    for (const unit of ['dragon', '', 'constructor', '__proto__', 'toString', undefined, null, 5, ['warrior']]) {
      expectFail(actRaw(state, { type: 'train', buildingId: barracks.id, unit }), 'Cannot train that here');
    }
    expect(state.training).toEqual([]);
  });

  it('cannot train in an unfinished building, but can during an upgrade', () => {
    const [state, barracks] = camp();
    barracks.constructionEndsAt = T0 + MINUTE;
    expectFail(act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior' }), 'The building is not finished');
    delete barracks.constructionEndsAt;
    barracks.upgradeEndsAt = T0 + MINUTE;
    expect(act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior' }).ok).toBe(true);
  });
});

describe('cancelTraining', () => {
  function queued(count: number): [PlayerState, BuildingData] {
    const state = playerIn('bronze');
    const barracks = give(state, 'barracks', 10, 10);
    state.resources.food = 500;
    act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior', count });
    return [state, barracks];
  }

  it('gives the price back and frees the army space', () => {
    const [state] = queued(3);
    const food = state.resources.food;
    const result = act(state, { type: 'cancelTraining', jobId: state.training[1].id }, T0 + SECOND);
    expect(result.ok).toBe(true);
    expect(state.resources.food).toBe(food + UNITS.warrior.cost.food!);
    expect(state.training).toHaveLength(2);
    advance(state, T0 + HOUR);
    expect(state.army.warrior).toBe(2);
  });

  it('closes the gap when a waiting troop is cancelled', () => {
    const [state] = queued(3);
    const d = trainingTime(state, 'warrior') * SECOND;
    const [first, second, third] = state.training.map((j) => j.id);
    act(state, { type: 'cancelTraining', jobId: second }, T0 + 2 * SECOND);
    expect(state.training.map((j) => [j.id, j.startsAt - T0, j.endsAt - T0])).toEqual([
      [first, 0, d],
      [third, d, 2 * d],
    ]);
  });

  it('starts the next troop right away when the one in progress is cancelled', () => {
    const [state] = queued(3);
    const d = trainingTime(state, 'warrior') * SECOND;
    const [first, second, third] = state.training.map((j) => j.id);
    const now = T0 + 2 * SECOND;
    act(state, { type: 'cancelTraining', jobId: first }, now);
    expect(state.training.map((j) => [j.id, j.startsAt, j.endsAt])).toEqual([
      [second, now, now + d],
      [third, now + d, now + 2 * d],
    ]);
  });

  it('leaves the queue of another building alone', () => {
    const state = playerIn('medieval');
    const first = give(state, 'barracks', 2, 2);
    const second = give(state, 'barracks', 8, 8);
    act(state, { type: 'train', buildingId: first.id, unit: 'warrior', count: 2 });
    act(state, { type: 'train', buildingId: second.id, unit: 'warrior', count: 2 });
    const other = state.training.filter((j) => j.buildingId === second.id).map((j) => ({ ...j }));
    act(state, { type: 'cancelTraining', jobId: state.training[0].id }, T0 + SECOND);
    expect(state.training.filter((j) => j.buildingId === second.id)).toEqual(other);
  });

  it('cannot cancel a troop that has already been trained, or an unknown job', () => {
    const [state] = queued(1);
    const jobId = state.training[0].id;
    const food = state.resources.food;
    expectFail(act(state, { type: 'cancelTraining', jobId }, T0 + HOUR), 'That troop is already trained');
    expectFail(act(state, { type: 'cancelTraining', jobId: 'job_nope' }, T0 + HOUR), 'That troop is already trained');
    expect(state.resources.food).toBe(food);
    expect(state.army.warrior).toBe(1);
  });

  it('never refunds past the storage cap', () => {
    const [state] = queued(1);
    const cap = storageCaps(state).food;
    state.resources.food = cap - 10;
    act(state, { type: 'cancelTraining', jobId: state.training[0].id });
    expect(state.resources.food).toBe(cap);
  });
});

// ------------------------------------------------------------
// research
// ------------------------------------------------------------

describe('research', () => {
  function scholar(libraryLevel: number, university = false): PlayerState {
    const state = playerIn('enlightenment');
    give(state, 'library', 2, 2, libraryLevel);
    if (university) give(state, 'university', 8, 8);
    return state;
  }

  it('pays food and gold and raises the technology when the timer ends', () => {
    const state = scholar(1);
    const before = { ...state.resources };
    const cost = researchCost(1);
    expect(act(state, { type: 'research', tech: 'irrigation' }).ok).toBe(true);
    expect(state.resources.food).toBe(before.food - cost.food!);
    expect(state.resources.gold).toBe(before.gold - cost.gold!);
    expect(state.research).toEqual({ id: 'irrigation', startedAt: T0, endsAt: T0 + researchTime(1) * SECOND });
    expect(state.techs.irrigation).toBeUndefined();

    advance(state, T0 + researchTime(1) * SECOND);
    expect(state.techs.irrigation).toBe(1);
    expect(state.research).toBeNull();
    expect(productionBonus(state, 'food', T0 + HOUR)).toBeGreaterThan(0);
  });

  it('needs a finished Library', () => {
    const state = playerIn('enlightenment');
    expectFail(act(state, { type: 'research', tech: 'masonry' }), 'Build a Library first');
    give(state, 'university', 8, 8);
    expectFail(act(state, { type: 'research', tech: 'masonry' }), 'Build a Library first');
    give(state, 'library', 2, 2).constructionEndsAt = T0 + MINUTE;
    expectFail(act(state, { type: 'research', tech: 'masonry' }), 'Build a Library first');
  });

  it('rejects unknown technologies, including Object.prototype keys', () => {
    const state = scholar(3, true);
    const before = { ...state.resources };
    for (const tech of ['alchemy', '', 'constructor', '__proto__', 'toString', undefined, null, 1]) {
      expectFail(actRaw(state, { type: 'research', tech }), 'Unknown technology');
    }
    expect(state.research).toBeNull();
    expect(state.resources).toEqual(before);
  });

  it('runs one research at a time', () => {
    const state = scholar(3);
    act(state, { type: 'research', tech: 'masonry' });
    const before = { ...state.resources };
    expectFail(act(state, { type: 'research', tech: 'tactics' }), 'Another research is in progress');
    expect(state.resources).toEqual(before);
    expect(act(state, { type: 'research', tech: 'tactics' }, T0 + HOUR).ok).toBe(true);
  });

  it('goes only as far as the Library level, up to 3', () => {
    const state = scholar(1);
    state.techs.masonry = 1;
    expectFail(act(state, { type: 'research', tech: 'masonry' }), 'Upgrade the Library to go further');
    // Another technology at level 0 is still open.
    expect(act(state, { type: 'research', tech: 'tactics' }).ok).toBe(true);

    const two = scholar(2);
    two.techs.masonry = 1;
    expect(act(two, { type: 'research', tech: 'masonry' }).ok).toBe(true);
    advance(two, T0 + HOUR);
    expect(two.techs.masonry).toBe(2);
    expectFail(act(two, { type: 'research', tech: 'masonry' }, T0 + HOUR), 'Upgrade the Library to go further');
  });

  it('needs a University for levels 4 and 5, however good the Library is', () => {
    const state = scholar(10);
    state.techs.masonry = 3;
    expectFail(act(state, { type: 'research', tech: 'masonry' }), 'Needs a University and a level 3 Library');
    expect(state.research).toBeNull();

    const withUni = scholar(3, true);
    withUni.techs.masonry = 3;
    expect(act(withUni, { type: 'research', tech: 'masonry' }).ok).toBe(true);
    expect(withUni.resources.food).toBe(storageCaps(withUni).food - researchCost(4).food!);
    advance(withUni, T0 + HOUR);
    expect(withUni.techs.masonry).toBe(4);
    expect(act(withUni, { type: 'research', tech: 'masonry' }, T0 + HOUR).ok).toBe(true);
    advance(withUni, T0 + 2 * HOUR);
    expect(withUni.techs.masonry).toBe(5);
    expectFail(act(withUni, { type: 'research', tech: 'masonry' }, T0 + 2 * HOUR), 'Needs a University and a level 3 Library');
  });

  it('gets nothing from a University while the Library is below level 3', () => {
    const state = scholar(2, true);
    state.techs.masonry = 2;
    expectFail(act(state, { type: 'research', tech: 'masonry' }), 'Upgrade the Library to go further');
  });

  it('needs the resources', () => {
    const state = scholar(1);
    const cost = researchCost(1);
    state.resources = { food: cost.food! - 1, gold: cost.gold!, oil: 0 };
    expectFail(act(state, { type: 'research', tech: 'masonry' }), 'Not enough resources');
    state.resources = { food: cost.food!, gold: cost.gold! - 1, oil: 0 };
    expectFail(act(state, { type: 'research', tech: 'masonry' }), 'Not enough resources');
    expect(state.research).toBeNull();
  });
});

// ------------------------------------------------------------
// upgradeUnit
// ------------------------------------------------------------

describe('upgradeUnit', () => {
  function forge(level: number): PlayerState {
    const state = playerIn('medieval');
    give(state, 'blacksmith', 2, 2, level);
    return state;
  }

  it('pays and raises the unit level when the timer ends', () => {
    const state = forge(1);
    const before = { ...state.resources };
    const cost = unitUpgradeCost('warrior', 2);
    expect(act(state, { type: 'upgradeUnit', unit: 'warrior' }).ok).toBe(true);
    expect(state.resources.food).toBe(before.food - cost.food!);
    expect(state.resources.gold).toBe(before.gold - cost.gold!);
    expect(state.unitUpgrade).toEqual({ id: 'warrior', startedAt: T0, endsAt: T0 + unitUpgradeTime(2) * SECOND });
    expect(state.unitLevels.warrior).toBe(1);

    advance(state, T0 + unitUpgradeTime(2) * SECOND);
    expect(state.unitLevels.warrior).toBe(2);
    expect(state.unitLevels.archer).toBe(1);
    expect(state.unitUpgrade).toBeNull();
  });

  it('needs a finished Blacksmith', () => {
    const state = playerIn('medieval');
    expectFail(act(state, { type: 'upgradeUnit', unit: 'warrior' }), 'Build a Blacksmith first');
    give(state, 'blacksmith', 2, 2).constructionEndsAt = T0 + MINUTE;
    expectFail(act(state, { type: 'upgradeUnit', unit: 'warrior' }), 'Build a Blacksmith first');
  });

  it('rejects unknown units, including Object.prototype keys', () => {
    const state = forge(5);
    for (const unit of ['dragon', '', 'constructor', '__proto__', 'toString', undefined, null, 2]) {
      expectFail(actRaw(state, { type: 'upgradeUnit', unit }), 'Unknown unit');
    }
    expect(state.unitUpgrade).toBeNull();
  });

  it('forges one upgrade at a time', () => {
    const state = forge(2);
    act(state, { type: 'upgradeUnit', unit: 'warrior' });
    const before = { ...state.resources };
    expectFail(act(state, { type: 'upgradeUnit', unit: 'archer' }), 'The forge is busy');
    expect(state.resources).toEqual(before);
  });

  it('goes one level above the Blacksmith and no further', () => {
    const state = forge(1);
    state.unitLevels.warrior = 2;
    expectFail(act(state, { type: 'upgradeUnit', unit: 'warrior' }), 'Upgrade the Blacksmith to go further');
    expect(state.unitUpgrade).toBeNull();
    // Other units below the cap can still be upgraded.
    expect(act(state, { type: 'upgradeUnit', unit: 'archer' }).ok).toBe(true);

    const better = forge(2);
    better.unitLevels.warrior = 2;
    expect(act(better, { type: 'upgradeUnit', unit: 'warrior' }).ok).toBe(true);
    advance(better, T0 + HOUR);
    expect(better.unitLevels.warrior).toBe(3);
    expectFail(act(better, { type: 'upgradeUnit', unit: 'warrior' }, T0 + HOUR), 'Upgrade the Blacksmith to go further');
  });

  it('needs the resources', () => {
    const state = forge(1);
    const cost = unitUpgradeCost('warrior', 2);
    state.resources = { food: cost.food!, gold: cost.gold! - 1, oil: 0 };
    expectFail(act(state, { type: 'upgradeUnit', unit: 'warrior' }), 'Not enough resources');
    state.resources = { food: cost.food! - 1, gold: cost.gold!, oil: 0 };
    expectFail(act(state, { type: 'upgradeUnit', unit: 'warrior' }), 'Not enough resources');
    state.resources = { food: cost.food!, gold: cost.gold!, oil: 0 };
    expect(act(state, { type: 'upgradeUnit', unit: 'warrior' }).ok).toBe(true);
    expect(state.resources).toEqual({ food: 0, gold: 0, oil: 0 });
  });
});

// ------------------------------------------------------------
// bless
// ------------------------------------------------------------

describe('bless', () => {
  function faithful(): PlayerState {
    const state = playerIn('iron');
    give(state, 'temple', 2, 2);
    return state;
  }

  it('costs gold and lasts for the blessing duration', () => {
    const state = faithful();
    const gold = state.resources.gold;
    expect(act(state, { type: 'bless', blessing: 'harvest' }).ok).toBe(true);
    expect(state.resources.gold).toBe(gold - blessingCost('iron'));
    expect(state.blessing).toEqual({ id: 'harvest', endsAt: T0 + BLESSING_DURATION * SECOND });
  });

  it('boosts production while it lasts and then runs out', () => {
    const state = faithful();
    act(state, { type: 'bless', blessing: 'harvest' });
    const end = T0 + BLESSING_DURATION * SECOND;
    expect(productionBonus(state, 'food', end - 1)).toBe(BLESSING_VALUES.harvest);
    expect(productionBonus(state, 'food', end)).toBe(0);
    advance(state, end - 1);
    expect(state.blessing).not.toBeNull();
    advance(state, end);
    expect(state.blessing).toBeNull();
  });

  it('replaces the current blessing and charges again', () => {
    const state = faithful();
    act(state, { type: 'bless', blessing: 'harvest' });
    const gold = state.resources.gold;
    expect(act(state, { type: 'bless', blessing: 'valor' }, T0 + MINUTE).ok).toBe(true);
    expect(state.blessing).toEqual({ id: 'valor', endsAt: T0 + MINUTE + BLESSING_DURATION * SECOND });
    expect(state.resources.gold).toBe(gold - blessingCost('iron'));
    expect(productionBonus(state, 'food', T0 + MINUTE)).toBe(0);
  });

  it('needs a finished Temple', () => {
    const state = playerIn('iron');
    expectFail(act(state, { type: 'bless', blessing: 'aegis' }), 'Build a Temple first');
    give(state, 'temple', 2, 2).constructionEndsAt = T0 + MINUTE;
    expectFail(act(state, { type: 'bless', blessing: 'aegis' }), 'Build a Temple first');
    expect(state.blessing).toBeNull();
  });

  it('needs the gold', () => {
    const state = faithful();
    state.resources.gold = blessingCost('iron') - 1;
    expectFail(act(state, { type: 'bless', blessing: 'aegis' }), 'Not enough gold');
    expect(state.blessing).toBeNull();
    expect(state.resources.gold).toBe(blessingCost('iron') - 1);
  });

  it('rejects unknown blessings, including Object.prototype keys, without charging', () => {
    const state = faithful();
    const gold = state.resources.gold;
    for (const blessing of ['luck', '', 'constructor', '__proto__', 'toString', undefined, null, 0]) {
      expectFail(actRaw(state, { type: 'bless', blessing }), 'Unknown blessing');
    }
    expect(state.blessing).toBeNull();
    expect(state.resources.gold).toBe(gold);
  });
});

// ------------------------------------------------------------
// trade
// ------------------------------------------------------------

describe('trade', () => {
  function merchant(age: Age = 'classical', level = 1): PlayerState {
    const state = playerIn(age);
    give(state, 'market', 2, 2, level);
    state.resources = { food: 1000, gold: 1000, oil: 0 };
    return state;
  }

  it('swaps food for gold at the market rate', () => {
    const state = merchant();
    const rate = marketRate(state);
    expect(rate).toBeGreaterThan(0);
    expect(rate).toBeLessThan(1);
    expect(act(state, { type: 'trade', from: 'food', to: 'gold', amount: 100 }).ok).toBe(true);
    expect(state.resources).toEqual({ food: 900, gold: 1000 + Math.floor(100 * rate), oil: 0 });
  });

  it('swaps gold for food at the same rate', () => {
    const state = merchant();
    const rate = marketRate(state);
    expect(act(state, { type: 'trade', from: 'gold', to: 'food', amount: 200 }).ok).toBe(true);
    expect(state.resources).toEqual({ food: 1000 + Math.floor(200 * rate), gold: 800, oil: 0 });
  });

  it('gives a better rate at a higher market level', () => {
    const low = merchant('medieval', 1);
    const high = merchant('medieval', 3);
    act(low, { type: 'trade', from: 'food', to: 'gold', amount: 1000 });
    act(high, { type: 'trade', from: 'food', to: 'gold', amount: 1000 });
    expect(high.resources.gold).toBeGreaterThan(low.resources.gold);
  });

  it('never makes resources out of nothing on a round trip', () => {
    const state = merchant('digital', 10);
    const total = state.resources.food + state.resources.gold;
    act(state, { type: 'trade', from: 'food', to: 'gold', amount: 500 });
    act(state, { type: 'trade', from: 'gold', to: 'food', amount: 500 });
    act(state, { type: 'trade', from: 'food', to: 'gold', amount: 333 });
    expect(state.resources.food + state.resources.gold).toBeLessThanOrEqual(total);
  });

  it('needs a finished Market', () => {
    const state = playerIn('classical');
    expectFail(act(state, { type: 'trade', from: 'food', to: 'gold', amount: 100 }), 'Build a Market first');
    give(state, 'market', 2, 2).constructionEndsAt = T0 + MINUTE;
    expectFail(act(state, { type: 'trade', from: 'food', to: 'gold', amount: 100 }), 'Build a Market first');
  });

  it('sells oil for gold only from the Industrial Age', () => {
    const early = merchant('enlightenment');
    expectFail(act(early, { type: 'trade', from: 'gold', to: 'oil', amount: 400 }), 'That trade is not available');

    const state = merchant('industrial');
    const rate = marketRate(state);
    expect(act(state, { type: 'trade', from: 'gold', to: 'oil', amount: 400 }).ok).toBe(true);
    expect(state.resources).toEqual({ food: 1000, gold: 600, oil: Math.floor(400 * rate * MARKET_OIL_RATE) });
  });

  it('offers no other pairs', () => {
    const state = merchant('industrial');
    state.resources.oil = 500;
    const before = { ...state.resources };
    for (const [from, to] of [['food', 'oil'], ['oil', 'gold'], ['oil', 'food'], ['food', 'food'], ['gold', 'gold'], ['gold', 'crowns'], ['crowns', 'gold'], ['constructor', 'gold']]) {
      expectFail(actRaw(state, { type: 'trade', from, to, amount: 100 }), 'That trade is not available');
    }
    expect(state.resources).toEqual(before);
  });

  it('rejects amounts that are not positive numbers', () => {
    const state = merchant();
    const before = { ...state.resources };
    for (const amount of [0, -100, 0.5, NaN, undefined, null, 'lots', {}]) {
      expectFail(actRaw(state, { type: 'trade', from: 'food', to: 'gold', amount }), 'Invalid amount');
    }
    expect(state.resources).toEqual(before);
  });

  it('never trades more than the player has', () => {
    const state = merchant();
    expectFail(act(state, { type: 'trade', from: 'food', to: 'gold', amount: 1001 }), 'Not enough to trade');
    expectFail(act(state, { type: 'trade', from: 'food', to: 'gold', amount: Infinity }), 'Not enough to trade');
    expectFail(act(state, { type: 'trade', from: 'food', to: 'gold', amount: 1e308 }), 'Not enough to trade');
    expect(state.resources).toEqual({ food: 1000, gold: 1000, oil: 0 });
  });

  it('works in whole units and refuses a trade that would yield nothing', () => {
    const state = merchant();
    const rate = marketRate(state);
    expectFail(act(state, { type: 'trade', from: 'food', to: 'gold', amount: 1 }), 'Trade more to get anything');
    expect(state.resources.food).toBe(1000);

    expect(act(state, { type: 'trade', from: 'food', to: 'gold', amount: 100.9 }).ok).toBe(true);
    expect(state.resources.food).toBe(900);
    expect(state.resources.gold).toBe(1000 + Math.floor(100 * rate));
  });

  it('needs room for what comes back', () => {
    const state = merchant();
    const cap = storageCaps(state).gold;
    state.resources.gold = cap - 10;
    expectFail(act(state, { type: 'trade', from: 'food', to: 'gold', amount: 100 }), 'Not enough storage room');
    expect(state.resources).toEqual({ food: 1000, gold: cap - 10, oil: 0 });
    // Exactly filling the stores is fine.
    const rate = marketRate(state);
    state.resources.gold = cap - Math.floor(100 * rate);
    expect(act(state, { type: 'trade', from: 'food', to: 'gold', amount: 100 }).ok).toBe(true);
    expect(state.resources.gold).toBe(cap);
  });
});

// ------------------------------------------------------------
// claimQuest / devGrant / unknown
// ------------------------------------------------------------

describe('claimQuest', () => {
  it('pays a finished goal once', () => {
    const state = player();
    give(state, 'farm', 10, 10);
    const crowns = state.crowns;
    const result = act(state, { type: 'claimQuest', questId: 'farm' });
    expect(result.ok).toBe(true);
    expect(state.crowns).toBeGreaterThan(crowns);
    expect(state.questsClaimed).toEqual(['farm']);
    expect(result.events.map((e) => e.type)).toEqual(['questClaimed']);

    const paid = state.crowns;
    expectFail(act(state, { type: 'claimQuest', questId: 'farm' }), 'Already claimed');
    expect(state.crowns).toBe(paid);
    expect(state.questsClaimed).toEqual(['farm']);
  });

  it('refuses unfinished and unknown goals', () => {
    const state = player();
    const crowns = state.crowns;
    expectFail(act(state, { type: 'claimQuest', questId: 'farm' }), 'Goal is not finished yet');
    expectFail(act(state, { type: 'claimQuest', questId: 'nope' }), 'Unknown goal');
    expectFail(actRaw(state, { type: 'claimQuest' }), 'Unknown goal');
    expectFail(actRaw(state, { type: 'claimQuest', questId: '__proto__' }), 'Unknown goal');
    expect(state.crowns).toBe(crowns);
    expect(state.questsClaimed).toEqual([]);
  });

  it('pays a goal reached through play', () => {
    const state = player();
    act(state, { type: 'place', buildingType: 'farm', row: 10, col: 10 });
    expectFail(act(state, { type: 'claimQuest', questId: 'farm' }, T0 + SECOND), 'Goal is not finished yet');
    // The claim itself catches the timer up.
    expect(act(state, { type: 'claimQuest', questId: 'farm' }, T0 + MINUTE).ok).toBe(true);
  });
});

describe('devGrant', () => {
  it('is refused unless the dev option is on', () => {
    const state = player();
    const snapshot = { ...state.resources };
    const crowns = state.crowns;
    expectFail(applyAction(state, { type: 'devGrant' }, T0), 'Not allowed');
    expectFail(applyAction(state, { type: 'devGrant' }, T0, {}), 'Not allowed');
    expectFail(applyAction(state, { type: 'devGrant' }, T0, { dev: false }), 'Not allowed');
    expect(state.resources).toEqual(snapshot);
    expect(state.crowns).toBe(crowns);
  });

  it('fills the stores and adds crowns in dev mode', () => {
    const state = playerIn('industrial');
    state.resources = { food: 1, gold: 2, oil: 3 };
    const crowns = state.crowns;
    expect(applyAction(state, { type: 'devGrant' }, T0, { dev: true }).ok).toBe(true);
    expect(state.resources).toEqual(storageCaps(state));
    expect(state.crowns).toBe(crowns + 200);
  });
});

describe('unknown actions', () => {
  it('are refused without touching the state', () => {
    const state = player();
    const snapshot = JSON.stringify(state);
    for (const type of ['hack', '', 'constructor', '__proto__', undefined, null, 1]) {
      expectFail(actRaw(state, { type }), 'Unknown action');
    }
    expect(JSON.stringify(state)).toBe(snapshot);
  });
});

describe('applyAction and time', () => {
  it('catches the state up before judging the action', () => {
    const state = playerIn('bronze');
    const barracks = give(state, 'barracks', 10, 10);
    const capacity = armyCapacity(state);
    act(state, { type: 'train', buildingId: barracks.id, unit: 'warrior', count: capacity });
    // An hour later the troops are standing, and reported with the next action.
    const result = act(state, { type: 'collectAll' }, T0 + HOUR);
    expect(result.ok).toBe(false);
    expect(result.events.filter((e) => e.type === 'trained')).toHaveLength(capacity);
    expect(state.army.warrior).toBe(capacity);
    expect(state.updatedAt).toBe(T0 + HOUR);
  });
});
