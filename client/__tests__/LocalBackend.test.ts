import { describe, it, expect, beforeEach, vi } from 'vitest';
import { STORAGE_KEY, GUEST_ID_KEY } from '../../shared/constants';
import { getMission } from '../../shared/game/bases';
import type { BattleCommand, PlayerState } from '../../shared/types';

// A tiny in-memory localStorage: the backend only needs these four calls.
class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string): string | null { return this.data.has(key) ? this.data.get(key)! : null; }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
  removeItem(key: string): void { this.data.delete(key); }
  clear(): void { this.data.clear(); }
}

const storage = new MemoryStorage();
vi.stubGlobal('localStorage', storage);
vi.stubGlobal('window', { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) });

const { LocalBackend, getGuestId } = await import('../src/net/LocalBackend');

function saved(): PlayerState {
  return JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null');
}

/** A backend with a nation, a barracks and some warriors, ready to fight. */
async function readyToFight(): Promise<InstanceType<typeof LocalBackend>> {
  const backend = new LocalBackend(true);
  await backend.dispatch({ type: 'setup', name: 'Testers', nation: 'romans' });
  const state = backend.getState();
  state.age = 'bronze';
  state.buildings.push({ id: 'bk', type: 'barracks', row: 5, col: 5, level: 1 });
  state.army.warrior = 10;
  return backend;
}

beforeEach(() => {
  storage.clear();
  vi.useRealTimers();
});

describe('guest id', () => {
  it('is created once and reused', () => {
    const first = getGuestId();
    expect(first).toMatch(/^[a-zA-Z0-9_-]{8,64}$/);
    expect(getGuestId()).toBe(first);
    expect(storage.getItem(GUEST_ID_KEY)).toBe(first);
  });

  it('replaces a malformed stored id', () => {
    storage.setItem(GUEST_ID_KEY, 'x y');
    expect(getGuestId()).toMatch(/^[a-zA-Z0-9_-]{8,64}$/);
  });
});

describe('LocalBackend', () => {
  it('starts a new game when nothing is saved', () => {
    const backend = new LocalBackend();
    const state = backend.getState();
    expect(backend.online).toBe(false);
    expect(state.nation).toBeNull();
    expect(state.buildings.map((b) => b.type)).toEqual(['townCenter']);
  });

  it('applies actions and reports refusals', async () => {
    const backend = new LocalBackend();
    const ok = await backend.dispatch({ type: 'setup', name: 'Riverbend', nation: 'greeks' });
    expect(ok.ok).toBe(true);
    expect(backend.getState().name).toBe('Riverbend');

    const refused = await backend.dispatch({ type: 'place', buildingType: 'castle', row: 2, col: 2 });
    expect(refused.ok).toBe(false);
    expect(refused.error).toBeTruthy();
  });

  it('tells listeners about every change', async () => {
    const backend = new LocalBackend();
    const seen: string[] = [];
    backend.onState((state) => seen.push(state.name));
    await backend.dispatch({ type: 'setup', name: 'Riverbend', nation: 'greeks' });
    expect(seen).toEqual(['Riverbend']);
  });

  it('saves shortly after a change and loads it back', async () => {
    vi.useFakeTimers();
    const backend = new LocalBackend();
    await backend.dispatch({ type: 'setup', name: 'Riverbend', nation: 'greeks' });
    await backend.dispatch({ type: 'place', buildingType: 'farm', row: 5, col: 5 });
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
    vi.advanceTimersByTime(400);
    expect(saved().name).toBe('Riverbend');

    const again = new LocalBackend();
    expect(again.getState().name).toBe('Riverbend');
    expect(again.getState().buildings.some((b) => b.type === 'farm')).toBe(true);
  });

  it('starts fresh when the save is unreadable', () => {
    storage.setItem(STORAGE_KEY, '{not json');
    const backend = new LocalBackend();
    expect(backend.getState().buildings).toHaveLength(1);
  });

  it('finishes timers on tick', async () => {
    vi.useFakeTimers();
    const backend = new LocalBackend();
    await backend.dispatch({ type: 'setup', name: 'Riverbend', nation: 'greeks' });
    await backend.dispatch({ type: 'place', buildingType: 'farm', row: 5, col: 5 });
    expect(backend.tick()).toEqual([]);
    vi.advanceTimersByTime(60_000);
    const events = backend.tick();
    expect(events.some((event) => event.type === 'built')).toBe(true);
    expect(backend.getState().buildings.find((b) => b.type === 'farm')?.constructionEndsAt).toBeUndefined();
  });

  it('refuses a dev grant unless started in dev mode', async () => {
    expect((await new LocalBackend(false).dispatch({ type: 'devGrant' })).ok).toBe(false);
    expect((await new LocalBackend(true).dispatch({ type: 'devGrant' })).ok).toBe(true);
  });

  it('reset wipes the settlement', async () => {
    const backend = new LocalBackend();
    await backend.dispatch({ type: 'setup', name: 'Riverbend', nation: 'greeks' });
    backend.reset();
    expect(backend.getState().nation).toBeNull();
    expect(backend.getState().name).toBe('');
  });
});

describe('LocalBackend battles', () => {
  it('will not start a battle without troops', async () => {
    const backend = new LocalBackend();
    await backend.dispatch({ type: 'setup', name: 'Riverbend', nation: 'greeks' });
    await expect(backend.startMission('m1')).rejects.toThrow();
    await expect(backend.findMatch(false)).rejects.toThrow();
  });

  it('plays a mission from a recording and pays out', async () => {
    const backend = await readyToFight();
    const setup = await backend.startMission('m1');
    expect(setup.kind).toBe('campaign');
    expect(setup.defender.name).toBe(getMission('m1')?.name);

    // Drop every warrior at the edge of the field and let the fight run.
    const commands: BattleCommand[] = [];
    for (let i = 0; i < 10; i++) commands.push({ tick: 0, type: 'deploy', unit: 'warrior', row: -2, col: 10 + i });
    const outcome = await backend.battleEnd(setup.id, commands);

    expect(outcome.result.stars).toBeGreaterThan(0);
    expect(backend.getState().campaign.m1).toBe(outcome.result.stars);
    expect(backend.getState().battleLog[0].opponent).toBe(setup.defender.name);
    const lost = outcome.result.losses.warrior;
    expect(backend.getState().army.warrior).toBe(10 - lost);
  });

  it('rejects an unknown battle and an illegal recording', async () => {
    const backend = await readyToFight();
    await expect(backend.battleEnd('nope', [])).rejects.toThrow();

    const setup = await backend.startMission('m1');
    const cheat: BattleCommand[] = [];
    for (let i = 0; i < 11; i++) cheat.push({ tick: 0, type: 'deploy', unit: 'warrior', row: -2, col: 10 + i });
    await expect(backend.battleEnd(setup.id, cheat)).rejects.toThrow();
    // The battle is spent either way.
    await expect(backend.battleEnd(setup.id, [])).rejects.toThrow();
  });

  it('charges gold to scout a rival and keeps the base the same', async () => {
    const backend = await readyToFight();
    const before = backend.getState().resources.gold;
    const setup = await backend.findMatch(false);
    expect(setup.kind).toBe('raid');
    expect(setup.defender.isBot).toBe(true);
    expect(setup.defender.buildings.some((b) => b.type === 'townCenter')).toBe(true);
    expect(backend.getState().resources.gold).toBeLessThan(before);
  });

  it('cannot scout without the gold for it', async () => {
    const backend = await readyToFight();
    backend.getState().resources.gold = 0;
    await expect(backend.findMatch(false)).rejects.toThrow(/gold/i);
  });

  it('ranks the player among computer rivals offline', async () => {
    const backend = await readyToFight();
    backend.getState().medals = 100;
    const board = await backend.leaderboard();
    expect(board.filter((entry) => entry.you)).toHaveLength(1);
    for (let i = 1; i < board.length; i++) expect(board[i - 1].medals).toBeGreaterThanOrEqual(board[i].medals);
  });
});
