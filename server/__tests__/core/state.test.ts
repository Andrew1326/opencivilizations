import { describe, it, expect } from 'vitest';
import type { PlayerState, UnitType } from '@shared/types';
import {
  AGES, BUILDINGS, GRID_SIZE, MAX_NODES, NODE_SPAWN_INTERVAL, STARTING_CROWNS,
  STARTING_RESOURCES, STATE_VERSION, ALL_UNIT_TYPES,
} from '@shared/constants';
import {
  advance, cloneState, createInitialState, emptyStats, migrateState, nextId, spawnNode,
} from '@shared/game/state';
import { fresh, give, T0, SECOND, HOUR } from '../helpers';

/** No wild nodes and no node timer, so only the thing under test changes. */
function calm(state: PlayerState): PlayerState {
  state.nodes = [];
  state.nextNodeAt = Number.MAX_SAFE_INTEGER;
  return state;
}

describe('createInitialState', () => {
  it('starts a stone-age village with only a Town Center', () => {
    const state = createInitialState('alice', T0);
    expect(state.version).toBe(STATE_VERSION);
    expect(state.id).toBe('alice');
    expect(state.name).toBe('');
    expect(state.nation).toBeNull();
    expect(state.age).toBe('stone');
    expect(state.ageAdvance).toBeNull();
    expect(state.resources).toEqual(STARTING_RESOURCES);
    expect(state.crowns).toBe(STARTING_CROWNS);
    expect(state.medals).toBe(0);
    expect(state.shieldUntil).toBe(0);
    expect(state.createdAt).toBe(T0);
    expect(state.updatedAt).toBe(T0);
    expect(state.buildings).toHaveLength(1);
    expect(state.buildings[0]).toMatchObject({ id: 'tc', type: 'townCenter', level: 1 });
    expect(state.training).toEqual([]);
    expect(state.research).toBeNull();
    expect(state.unitUpgrade).toBeNull();
    expect(state.blessing).toBeNull();
    expect(state.techs).toEqual({});
    expect(state.campaign).toEqual({});
    expect(state.questsClaimed).toEqual([]);
    expect(state.battleLog).toEqual([]);
    expect(state.stats).toEqual(emptyStats());
  });

  it('puts the Town Center in the middle of the grid, fully inside it', () => {
    const tc = fresh().buildings[0];
    const size = BUILDINGS.townCenter.width;
    expect(tc.row).toBeGreaterThanOrEqual(0);
    expect(tc.row + size).toBeLessThanOrEqual(GRID_SIZE);
    // The centre of the footprint is within a tile of the centre of the map.
    expect(Math.abs(tc.row + size / 2 - GRID_SIZE / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(tc.col + size / 2 - GRID_SIZE / 2)).toBeLessThanOrEqual(1);
  });

  it('has no army and every unit at level 1', () => {
    const state = fresh();
    for (const unit of ALL_UNIT_TYPES) {
      expect(state.army[unit]).toBe(0);
      expect(state.unitLevels[unit]).toBe(1);
    }
  });

  it('does not share its resources object with the constants', () => {
    const state = fresh();
    state.resources.gold += 1000;
    expect(createInitialState('other', T0).resources).toEqual(STARTING_RESOURCES);
    expect(state.resources).not.toBe(STARTING_RESOURCES);
  });

  it('scatters four wild nodes away from the Town Center and from each other', () => {
    const state = fresh();
    expect(state.nodes).toHaveLength(4);
    expect(state.nextNodeAt).toBe(T0 + NODE_SPAWN_INTERVAL * SECOND);
    const tc = state.buildings[0];
    const size = BUILDINGS.townCenter.width;
    for (const node of state.nodes) {
      expect(['berry', 'ore']).toContain(node.type);
      expect(node.row).toBeGreaterThanOrEqual(2);
      expect(node.row).toBeLessThanOrEqual(GRID_SIZE - 3);
      expect(node.col).toBeGreaterThanOrEqual(2);
      expect(node.col).toBeLessThanOrEqual(GRID_SIZE - 3);
      const touchesTc =
        node.row >= tc.row - 1 && node.row < tc.row + size + 1 &&
        node.col >= tc.col - 1 && node.col < tc.col + size + 1;
      expect(touchesTc).toBe(false);
    }
    const ids = new Set(state.nodes.map((n) => n.id));
    expect(ids.size).toBe(4);
    for (const a of state.nodes) {
      for (const b of state.nodes) {
        if (a === b) continue;
        expect(Math.abs(a.row - b.row) >= 2 || Math.abs(a.col - b.col) >= 2).toBe(true);
      }
    }
  });

  it('is deterministic per player id', () => {
    expect(createInitialState('alice', T0)).toEqual(createInitialState('alice', T0));
    const a = createInitialState('alice', T0).nodes.map((n) => `${n.row}:${n.col}:${n.type}`);
    const b = createInitialState('bob', T0).nodes.map((n) => `${n.row}:${n.col}:${n.type}`);
    expect(a).not.toEqual(b);
  });
});

describe('nextId', () => {
  it('hands out a new id each time', () => {
    const state = fresh();
    const before = state.seq;
    const a = nextId(state, 'farm');
    const b = nextId(state, 'farm');
    expect(a).not.toBe(b);
    expect(a.startsWith('farm_')).toBe(true);
    expect(state.seq).toBe(before + 2);
  });
});

describe('spawnNode', () => {
  it('refuses once the map holds MAX_NODES', () => {
    const state = fresh();
    while (state.nodes.length < MAX_NODES) expect(spawnNode(state)).toBe(true);
    expect(spawnNode(state)).toBe(false);
    expect(state.nodes).toHaveLength(MAX_NODES);
  });
});

describe('advance', () => {
  it('finishes a construction only when its timer has run out', () => {
    const state = calm(fresh());
    const farm = give(state, 'farm', 5, 5);
    farm.constructionStartedAt = T0;
    farm.constructionEndsAt = T0 + 10 * SECOND;

    expect(advance(state, T0 + 10 * SECOND - 1)).toEqual([]);
    expect(farm.constructionEndsAt).toBe(T0 + 10 * SECOND);
    expect(state.stats.buildingsBuilt).toBe(0);

    const events = advance(state, T0 + 10 * SECOND);
    expect(events).toEqual([
      { type: 'built', buildingId: farm.id, row: 5, col: 5, text: BUILDINGS.farm.name },
    ]);
    expect(farm.constructionEndsAt).toBeUndefined();
    expect(farm.constructionStartedAt).toBeUndefined();
    expect(state.stats.buildingsBuilt).toBe(1);
  });

  it('starts a producer from the moment it was finished, not from the catch-up time', () => {
    const state = calm(fresh());
    const farm = give(state, 'farm', 5, 5);
    farm.constructionEndsAt = T0 + 10 * SECOND;
    advance(state, T0 + HOUR);
    expect(farm.lastCollectedAt).toBe(T0 + 10 * SECOND);

    // A non-producer gets no collection clock.
    const house = give(state, 'house', 9, 9);
    house.constructionEndsAt = T0 + HOUR + SECOND;
    advance(state, T0 + 2 * HOUR);
    expect(house.lastCollectedAt).toBeUndefined();
  });

  it('finishes an upgrade: one level up, timer cleared', () => {
    const state = calm(fresh());
    const farm = give(state, 'farm', 5, 5);
    farm.upgradeStartedAt = T0;
    farm.upgradeEndsAt = T0 + 15 * SECOND;

    expect(advance(state, T0 + 14 * SECOND)).toEqual([]);
    expect(farm.level).toBe(1);

    const events = advance(state, T0 + 15 * SECOND);
    expect(events.map((e) => e.type)).toEqual(['upgraded']);
    expect(events[0].buildingId).toBe(farm.id);
    expect(farm.level).toBe(2);
    expect(farm.upgradeEndsAt).toBeUndefined();
    expect(farm.upgradeStartedAt).toBeUndefined();
    expect(state.stats.upgradesDone).toBe(1);
  });

  it('enters the next age and levels the Town Center with it', () => {
    const state = calm(fresh());
    state.ageAdvance = { startedAt: T0, endsAt: T0 + AGES.bronze.advanceTime * SECOND };

    expect(advance(state, T0 + SECOND)).toEqual([]);
    expect(state.age).toBe('stone');

    const events = advance(state, T0 + AGES.bronze.advanceTime * SECOND);
    expect(events).toEqual([{ type: 'ageAdvanced', text: 'bronze' }]);
    expect(state.age).toBe('bronze');
    expect(state.ageAdvance).toBeNull();
    expect(state.buildings.find((b) => b.type === 'townCenter')?.level).toBe(2);
  });

  it('moves finished troops into the army and keeps the rest of the queue', () => {
    const state = calm(fresh());
    const jobs: Array<[string, UnitType, number, number]> = [
      ['j1', 'warrior', 0, 6],
      ['j2', 'warrior', 6, 12],
      ['j3', 'archer', 12, 20],
    ];
    state.training = jobs.map(([id, unit, from, to]) => ({
      id, buildingId: 'bx', unit, startsAt: T0 + from * SECOND, endsAt: T0 + to * SECOND,
    }));

    const events = advance(state, T0 + 12 * SECOND);
    expect(events).toEqual([
      { type: 'trained', buildingId: 'bx', text: 'warrior' },
      { type: 'trained', buildingId: 'bx', text: 'warrior' },
    ]);
    expect(state.army.warrior).toBe(2);
    expect(state.army.archer).toBe(0);
    expect(state.stats.unitsTrained).toBe(2);
    expect(state.training.map((j) => j.id)).toEqual(['j3']);

    advance(state, T0 + 20 * SECOND);
    expect(state.army.archer).toBe(1);
    expect(state.training).toEqual([]);
    expect(state.stats.unitsTrained).toBe(3);
  });

  it('completes research by raising that technology one level', () => {
    const state = calm(fresh());
    state.techs.masonry = 2;
    state.research = { id: 'masonry', startedAt: T0, endsAt: T0 + 30 * SECOND };
    expect(advance(state, T0 + 29 * SECOND)).toEqual([]);
    expect(advance(state, T0 + 30 * SECOND)).toEqual([{ type: 'researched', text: 'masonry' }]);
    expect(state.techs.masonry).toBe(3);
    expect(state.research).toBeNull();

    state.research = { id: 'tactics', startedAt: T0, endsAt: T0 + 40 * SECOND };
    advance(state, T0 + 40 * SECOND);
    expect(state.techs.tactics).toBe(1);
  });

  it('completes a unit upgrade', () => {
    const state = calm(fresh());
    state.unitUpgrade = { id: 'archer', startedAt: T0, endsAt: T0 + 30 * SECOND };
    expect(advance(state, T0 + 30 * SECOND)).toEqual([{ type: 'unitUpgraded', text: 'archer' }]);
    expect(state.unitLevels.archer).toBe(2);
    expect(state.unitLevels.warrior).toBe(1);
    expect(state.unitUpgrade).toBeNull();
  });

  it('lets a blessing run out', () => {
    const state = calm(fresh());
    state.blessing = { id: 'harvest', endsAt: T0 + 30 * SECOND };
    advance(state, T0 + 29 * SECOND);
    expect(state.blessing).not.toBeNull();
    advance(state, T0 + 30 * SECOND);
    expect(state.blessing).toBeNull();
  });

  it('spawns one wild node per interval, never more than MAX_NODES', () => {
    const state = fresh();
    expect(state.nodes).toHaveLength(4);

    advance(state, T0 + NODE_SPAWN_INTERVAL * SECOND - 1);
    expect(state.nodes).toHaveLength(4);

    let now = T0 + NODE_SPAWN_INTERVAL * SECOND;
    advance(state, now);
    expect(state.nodes).toHaveLength(5);
    expect(state.nextNodeAt).toBe(now + NODE_SPAWN_INTERVAL * SECOND);

    for (let i = 0; i < 10; i++) {
      now += NODE_SPAWN_INTERVAL * SECOND;
      advance(state, now);
      expect(state.nodes.length).toBeLessThanOrEqual(MAX_NODES);
    }
    expect(state.nodes).toHaveLength(MAX_NODES);
    expect(new Set(state.nodes.map((n) => n.id)).size).toBe(MAX_NODES);
  });

  it('fills the field after a long absence, one node per interval missed', () => {
    const away = fresh();
    advance(away, T0 + 24 * HOUR);
    expect(away.nodes).toHaveLength(MAX_NODES);
    expect(away.nextNodeAt).toBe(T0 + 24 * HOUR + NODE_SPAWN_INTERVAL * SECOND);

    const brief = fresh();
    advance(brief, T0 + NODE_SPAWN_INTERVAL * SECOND + 1);
    expect(brief.nodes).toHaveLength(5);
    expect(brief.nextNodeAt).toBe(T0 + 2 * NODE_SPAWN_INTERVAL * SECOND);
  });

  it('is idempotent: a second call at the same time changes nothing', () => {
    const state = fresh();
    const farm = give(state, 'farm', 5, 5);
    farm.constructionEndsAt = T0 + 10 * SECOND;
    state.research = { id: 'masonry', startedAt: T0, endsAt: T0 + 30 * SECOND };
    state.training = [{ id: 'j1', buildingId: 'bx', unit: 'warrior', startsAt: T0, endsAt: T0 + 6 * SECOND }];
    state.ageAdvance = { startedAt: T0, endsAt: T0 + 20 * SECOND };

    const now = T0 + HOUR;
    const first = advance(state, now);
    expect(first.map((e) => e.type).sort()).toEqual(['ageAdvanced', 'built', 'researched', 'trained']);
    const snapshot = cloneState(state);

    expect(advance(state, now)).toEqual([]);
    expect(state).toEqual(snapshot);
  });

  it('gives the same result in one jump as in many small steps', () => {
    const build = (): PlayerState => {
      const state = calm(fresh());
      state.buildings.push({ id: 'f1', type: 'farm', row: 5, col: 5, level: 1, constructionEndsAt: T0 + 10 * SECOND });
      state.buildings.push({ id: 'm1', type: 'goldMine', row: 9, col: 9, level: 1, upgradeEndsAt: T0 + 25 * SECOND });
      state.unitUpgrade = { id: 'warrior', startedAt: T0, endsAt: T0 + 30 * SECOND };
      state.training = [
        { id: 'j1', buildingId: 'bx', unit: 'warrior', startsAt: T0, endsAt: T0 + 6 * SECOND },
        { id: 'j2', buildingId: 'bx', unit: 'warrior', startsAt: T0 + 6 * SECOND, endsAt: T0 + 12 * SECOND },
      ];
      return state;
    };
    const jump = build();
    advance(jump, T0 + 60 * SECOND);
    const stepped = build();
    for (let s = 1; s <= 60; s++) advance(stepped, T0 + s * SECOND);
    expect(stepped).toEqual(jump);
  });

  it('stamps updatedAt', () => {
    const state = fresh();
    advance(state, T0 + 1234);
    expect(state.updatedAt).toBe(T0 + 1234);
  });
});

describe('cloneState', () => {
  it('makes a deep, independent copy', () => {
    const state = fresh();
    give(state, 'farm', 5, 5);
    const copy = cloneState(state);
    expect(copy).toEqual(state);
    expect(copy).not.toBe(state);

    copy.resources.gold += 500;
    copy.buildings[0].row = 0;
    copy.buildings.push({ id: 'x', type: 'house', row: 1, col: 1, level: 1 });
    copy.army.warrior = 9;
    copy.techs.masonry = 2;
    copy.nodes.pop();

    expect(state.resources.gold).toBe(STARTING_RESOURCES.gold);
    expect(state.buildings[0].row).not.toBe(0);
    expect(state.buildings).toHaveLength(2);
    expect(state.army.warrior).toBe(0);
    expect(state.techs.masonry).toBeUndefined();
    expect(state.nodes).toHaveLength(4);
  });
});

describe('migrateState', () => {
  it('rejects things that are not a save', () => {
    expect(migrateState(null, T0)).toBeNull();
    expect(migrateState(undefined, T0)).toBeNull();
    expect(migrateState('save', T0)).toBeNull();
    expect(migrateState(42, T0)).toBeNull();
    expect(migrateState({}, T0)).toBeNull();
  });

  it('rejects a save from another version', () => {
    const old = { ...fresh(), version: STATE_VERSION - 1 };
    expect(migrateState(old, T0)).toBeNull();
    const future = { ...fresh(), version: STATE_VERSION + 1 };
    expect(migrateState(future, T0)).toBeNull();
  });

  it('rejects a save without a building list', () => {
    const broken = { ...fresh(), buildings: 'none' };
    expect(migrateState(broken, T0)).toBeNull();
  });

  it('keeps a complete save exactly as it was', () => {
    const state = fresh('alice');
    give(state, 'farm', 5, 5, 2);
    state.resources.gold = 123;
    state.medals = 77;
    state.techs.masonry = 2;
    state.campaign.m1 = 3;
    const saved = JSON.parse(JSON.stringify(state));
    expect(migrateState(saved, T0 + HOUR)).toEqual(state);
  });

  it('fills in fields an older save is missing and keeps what is there', () => {
    const state = fresh('alice');
    state.army.warrior = 7;
    state.unitLevels.archer = 3;
    state.stats.battlesWon = 4;
    state.resources.gold = 55;
    const raw = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
    delete (raw.army as Record<string, unknown>).bomber;
    delete (raw.unitLevels as Record<string, unknown>).tank;
    delete (raw.stats as Record<string, unknown>).lootTaken;
    delete (raw.resources as Record<string, unknown>).oil;
    delete raw.questsClaimed;
    delete raw.battleLog;
    delete raw.campaign;
    delete raw.shieldUntil;
    delete raw.blessing;

    const migrated = migrateState(raw, T0 + HOUR);
    expect(migrated).not.toBeNull();
    const m = migrated as PlayerState;
    expect(m.id).toBe('alice');
    expect(m.army).toEqual({ ...state.army, bomber: 0 });
    expect(m.army.warrior).toBe(7);
    expect(m.unitLevels.tank).toBe(1);
    expect(m.unitLevels.archer).toBe(3);
    expect(m.stats.lootTaken).toBe(0);
    expect(m.stats.battlesWon).toBe(4);
    expect(m.resources).toEqual({ food: STARTING_RESOURCES.food, gold: 55, oil: 0 });
    expect(m.questsClaimed).toEqual([]);
    expect(m.battleLog).toEqual([]);
    expect(m.campaign).toEqual({});
    expect(m.shieldUntil).toBe(0);
    expect(m.blessing).toBeNull();
    // What the save did have is untouched.
    expect(m.buildings).toEqual(state.buildings);
    expect(m.nodes).toEqual(state.nodes);
    expect(m.createdAt).toBe(T0);
  });

  it('returns a state the game can keep running', () => {
    const raw = JSON.parse(JSON.stringify(fresh('alice'))) as Record<string, unknown>;
    delete raw.training;
    delete raw.stats;
    const migrated = migrateState(raw, T0) as PlayerState;
    expect(() => advance(migrated, T0 + HOUR)).not.toThrow();
    expect(migrated.stats).toEqual(emptyStats());
    expect(migrated.training).toEqual([]);
  });
});
