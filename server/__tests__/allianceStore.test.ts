import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { Alliance } from '@shared/types';
import { createAlliance, joinAlliance, sayInAlliance } from '@shared/game/alliances';
import { MemoryAllianceStore, MongoAllianceStore, type AllianceStore } from '../src/store/AllianceStore';
import { T0, settled } from './helpers';

function alliance(id: string, name: string, medals = 0, extraMembers = 0): Alliance {
  const leader = settled('romans', `${id}_leader`);
  leader.resources.gold = 5000;
  leader.medals = medals;
  const made = createAlliance(leader, id, name, `About ${name}`, T0);
  if (typeof made === 'string') throw new Error(made);
  for (let i = 0; i < extraMembers; i++) joinAlliance(made, settled('romans', `${id}_m${i}`), T0);
  sayInAlliance(made, leader, 'hello', T0);
  return made;
}

function contract(make: () => Promise<AllianceStore>): void {
  let store: AllianceStore;
  beforeEach(async () => {
    store = await make();
  });

  it('returns null for an alliance it has never seen', async () => {
    expect(await store.get('a_none')).toBeNull();
    expect(await store.findByName('Nobody')).toBeNull();
    expect(await store.list(10)).toEqual([]);
  });

  it('gives back exactly what was saved, and a copy at that', async () => {
    const saved = alliance('a_1', 'Iron Wolves', 40, 2);
    await store.save(saved);
    const loaded = await store.get('a_1');
    expect(loaded).toEqual(saved);
    loaded!.name = 'Changed';
    expect((await store.get('a_1'))?.name).toBe('Iron Wolves');
  });

  it('overwrites on save and forgets on remove', async () => {
    const saved = alliance('a_1', 'Iron Wolves');
    await store.save(saved);
    saved.description = 'New words';
    await store.save(saved);
    expect((await store.get('a_1'))?.description).toBe('New words');
    await store.remove('a_1');
    expect(await store.get('a_1')).toBeNull();
    await store.remove('a_1');
  });

  it('finds by name whatever the capitals', async () => {
    await store.save(alliance('a_1', 'Iron Wolves'));
    expect((await store.findByName('iron wolves'))?.id).toBe('a_1');
    expect((await store.findByName(' IRON WOLVES '))?.id).toBe('a_1');
    expect(await store.findByName('Iron Wolf')).toBeNull();
  });

  it('lists the strongest first and respects the limit', async () => {
    await store.save(alliance('a_weak', 'Weak', 10));
    await store.save(alliance('a_strong', 'Strong', 900));
    await store.save(alliance('a_mid', 'Middle', 200, 1));
    const listed = await store.list(10);
    expect(listed.map((entry) => entry.id)).toEqual(['a_strong', 'a_mid', 'a_weak']);
    expect(listed[1]).toEqual({ id: 'a_mid', name: 'Middle', description: 'About Middle', members: 2, medals: 200, full: false });
    expect(await store.list(2)).toHaveLength(2);
    expect(await store.list(0)).toEqual([]);
  });
}

describe('MemoryAllianceStore', () => {
  contract(async () => new MemoryAllianceStore());
});

let mongod: MongoMemoryServer | null = null;
let skipReason = '';
try {
  mongod = await MongoMemoryServer.create();
} catch (error) {
  skipReason = error instanceof Error ? error.message.split('\n')[0] : String(error);
  console.warn(`MongoAllianceStore tests skipped: mongodb-memory-server could not start (${skipReason})`);
}

const describeMongo = mongod ? describe : describe.skip;

describeMongo(mongod ? 'MongoAllianceStore' : `MongoAllianceStore (skipped: ${skipReason})`, () => {
  const opened: MongoAllianceStore[] = [];
  let database = 0;

  afterAll(async () => {
    await Promise.all(opened.map((store) => store.close()));
    await mongod?.stop();
  });

  contract(async () => {
    const store = await MongoAllianceStore.connect(mongod!.getUri(`alliance_test_${++database}`));
    opened.push(store);
    return store;
  });
});
