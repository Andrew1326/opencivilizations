import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { PlayerState } from '@shared/types';
import { makeSetup, building, HOUR, T0, give, setAge, settled } from './helpers';
import { MemoryPlayerStore } from '../src/store/MemoryPlayerStore';
import { MongoPlayerStore } from '../src/store/MongoPlayerStore';
import { MIN_OPPONENT_BUILDINGS, countRaidableBuildings, opponentAges, type PlayerStore } from '../src/store/PlayerStore';

/** A settled player with a village big enough to be raided. */
function villager(id: string, medals = 0): PlayerState {
  const state = settled('greeks', id);
  state.name = `Chief ${id}`;
  state.medals = medals;
  give(state, 'farm', 12, 12);
  give(state, 'goldMine', 12, 18);
  give(state, 'house', 24, 12);
  return state;
}

const search = { excludeId: 'me', ageIndex: 0, medals: 100, now: T0, limit: 20 };

/** The behaviour every store must have, whatever is underneath. */
function contract(make: () => Promise<PlayerStore>): void {
  let store: PlayerStore;
  beforeEach(async () => {
    store = await make();
  });

  it('returns null for a player it has never seen', async () => {
    expect(await store.load('nobody')).toBeNull();
  });

  it('gives back exactly what was saved', async () => {
    const state = villager('p1', 250);
    state.techs = { irrigation: 2 };
    state.campaign = { m1: 3, m2: 1 };
    state.questsClaimed = ['farm', 'mine'];
    state.blessing = { id: 'harvest', endsAt: T0 + HOUR };
    state.training = [{ id: 'job_1', buildingId: 'b', unit: 'warrior', startsAt: T0, endsAt: T0 + 6000 }];
    state.battleLog = [{
      id: 'raid_1', at: T0, role: 'defense', opponent: 'Rival', stars: 2, destruction: 80,
      loot: { food: 10, gold: 20, oil: 0 }, medals: -10,
      replay: {
        setup: makeSetup({ buildings: [building('townCenter', 18, 18)], army: { warrior: 3 } }),
        commands: [{ tick: 0, type: 'deploy', unit: 'warrior', row: -2.5, col: 4.25 }, { tick: 40, type: 'end' }],
      },
    }];
    await store.save(state);

    expect(await store.load('p1')).toEqual(state);
  });

  it('keeps empty objects, empty lists and nulls as they are', async () => {
    const state = settled('romans', 'p_empty');
    await store.save(state);
    const loaded = await store.load('p_empty');
    expect(loaded?.techs).toEqual({});
    expect(loaded?.campaign).toEqual({});
    expect(loaded?.training).toEqual([]);
    expect(loaded?.research).toBeNull();
    expect(loaded?.ageAdvance).toBeNull();
  });

  it('overwrites the previous save of the same player', async () => {
    const state = villager('p1');
    await store.save(state);
    state.resources.gold = 5;
    state.medals = 77;
    give(state, 'storage', 24, 24);
    await store.save(state);

    const loaded = await store.load('p1');
    expect(loaded?.resources.gold).toBe(5);
    expect(loaded?.buildings).toHaveLength(state.buildings.length);
    expect((await store.top(10)).map((row) => [row.playerId, row.medals])).toEqual([['p1', 77]]);
  });

  it('hands out copies: changing a loaded state changes nothing in the store', async () => {
    const state = villager('p1');
    await store.save(state);
    state.resources.gold = 1;
    const loaded = await store.load('p1');
    expect(loaded?.resources.gold).toBe(villager('p1').resources.gold);
    if (loaded) loaded.buildings.length = 0;
    expect((await store.load('p1'))?.buildings).toHaveLength(villager('p1').buildings.length);

    const [found] = await store.findOpponents(search);
    found.name = 'Changed';
    expect((await store.load('p1'))?.name).toBe('Chief p1');
  });

  describe('findOpponents', () => {
    it('returns raidable players, nearest medal count first', async () => {
      await store.save(villager('far', 900));
      await store.save(villager('near', 110));
      await store.save(villager('below', 60));
      const exact = villager('exact', 100);
      await store.save(exact);

      const found = await store.findOpponents(search);
      expect(found.map((s) => s.id)).toEqual(['exact', 'near', 'below', 'far']);
      expect(found[0]).toEqual(exact);
    });

    it('never returns the searcher', async () => {
      await store.save(villager('me', 100));
      await store.save(villager('other', 100));
      expect((await store.findOpponents(search)).map((s) => s.id)).toEqual(['other']);
    });

    it('leaves out players who have not chosen a nation', async () => {
      const state = villager('new');
      state.nation = null;
      await store.save(state);
      expect(await store.findOpponents(search)).toEqual([]);
    });

    it('leaves out shielded players until the shield runs out', async () => {
      const state = villager('shielded');
      state.shieldUntil = T0 + HOUR;
      await store.save(state);
      expect(await store.findOpponents(search)).toEqual([]);
      expect(await store.findOpponents({ ...search, now: T0 + HOUR - 1 })).toEqual([]);
      expect((await store.findOpponents({ ...search, now: T0 + HOUR })).map((s) => s.id)).toEqual(['shielded']);
    });

    it(`leaves out bases with fewer than ${MIN_OPPONENT_BUILDINGS} finished buildings (walls do not count)`, async () => {
      const small = settled('greeks', 'small');
      give(small, 'farm', 12, 12);
      give(small, 'house', 24, 12);
      for (let col = 2; col < 12; col++) give(small, 'wall', 2, col);
      const unfinished = give(small, 'goldMine', 12, 18);
      unfinished.constructionStartedAt = T0;
      unfinished.constructionEndsAt = T0 + 10_000;
      expect(countRaidableBuildings(small)).toBe(MIN_OPPONENT_BUILDINGS - 1);
      await store.save(small);
      expect(await store.findOpponents(search)).toEqual([]);

      delete unfinished.constructionStartedAt;
      delete unfinished.constructionEndsAt;
      await store.save(small);
      expect((await store.findOpponents(search)).map((s) => s.id)).toEqual(['small']);
    });

    it('only matches ages within one of the searcher', async () => {
      const ages = ['stone', 'bronze', 'iron', 'classical', 'medieval'] as const;
      for (const age of ages) {
        const state = villager(age);
        setAge(state, age);
        await store.save(state);
      }
      const ids = async (ageIndex: number): Promise<string[]> =>
        (await store.findOpponents({ ...search, ageIndex })).map((s) => s.id).sort();

      expect(await ids(0)).toEqual(['bronze', 'stone']);
      expect(await ids(2)).toEqual(['bronze', 'classical', 'iron']);
      expect(await ids(4)).toEqual(['classical', 'medieval']);
      expect(await ids(9)).toEqual([]);
      expect(opponentAges(9)).toEqual(['modern', 'digital']);
    });

    it('respects the limit, keeping the nearest', async () => {
      for (let i = 0; i < 8; i++) await store.save(villager(`p${i}`, 100 + i * 10));
      const found = await store.findOpponents({ ...search, limit: 3 });
      expect(found.map((s) => s.id)).toEqual(['p0', 'p1', 'p2']);
      expect(await store.findOpponents({ ...search, limit: 0 })).toEqual([]);
    });
  });

  describe('top', () => {
    it('lists settled players by medals, highest first', async () => {
      await store.save(villager('bronze', 40));
      await store.save(villager('gold', 900));
      await store.save(villager('silver', 300));
      const unsettled = villager('ghost', 5000);
      unsettled.nation = null;
      await store.save(unsettled);
      // The leaderboard is for everyone, not only for bases worth raiding.
      const tiny = settled('vikings', 'tiny');
      tiny.name = 'Tiny';
      tiny.medals = 600;
      await store.save(tiny);

      const rows = await store.top(10);
      expect(rows.map((row) => row.playerId)).toEqual(['gold', 'tiny', 'silver', 'bronze']);
      expect(rows[1]).toEqual({ playerId: 'tiny', name: 'Tiny', nation: 'vikings', age: 'stone', medals: 600 });
      expect((await store.top(2)).map((row) => row.playerId)).toEqual(['gold', 'tiny']);
      expect(await store.top(0)).toEqual([]);
    });
  });
}

describe('MemoryPlayerStore', () => {
  contract(async () => new MemoryPlayerStore());
});

// MongoPlayerStore runs against a throwaway mongod. If that cannot be started
// here (no binary and no way to download one), the suite is skipped, not failed.
let mongod: MongoMemoryServer | null = null;
let skipReason = '';
try {
  mongod = await MongoMemoryServer.create();
} catch (error) {
  skipReason = error instanceof Error ? error.message.split('\n')[0] : String(error);
  console.warn(`MongoPlayerStore tests skipped: mongodb-memory-server could not start (${skipReason})`);
}

const describeMongo = mongod ? describe : describe.skip;

describeMongo(mongod ? 'MongoPlayerStore' : `MongoPlayerStore (skipped: no local mongod: ${skipReason})`, () => {
  const opened: MongoPlayerStore[] = [];
  let database = 0;

  afterAll(async () => {
    await Promise.all(opened.map((store) => store.close()));
    await mongod?.stop();
  });

  // Every test gets its own database.
  const fresh = async (): Promise<MongoPlayerStore> => {
    const store = await MongoPlayerStore.connect(mongod!.getUri(`store_test_${++database}`));
    opened.push(store);
    return store;
  };

  contract(fresh);

  it('survives a reconnect: another connection sees the same data', async () => {
    const uri = mongod!.getUri('store_test_shared');
    const first = await MongoPlayerStore.connect(uri);
    const state = villager('p1', 42);
    await first.save(state);
    await first.close();

    const second = await MongoPlayerStore.connect(uri);
    opened.push(second);
    expect(await second.load('p1')).toEqual(state);
    expect(await second.top(5)).toHaveLength(1);
  });

  it('keeps one document per player', async () => {
    const store = await fresh();
    const state = villager('p1');
    await Promise.all([store.save(state), store.save(state), store.save(state)]);
    expect(await store.top(10)).toHaveLength(1);
  });

  it('rejects quickly when MongoDB is not there', async () => {
    await expect(MongoPlayerStore.connect('mongodb://127.0.0.1:1/nothing', 300)).rejects.toThrow();
  });
});
