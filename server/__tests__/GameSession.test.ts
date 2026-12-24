import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  BattleCommand, BattleSetup, PlayerState, ServerMessages, UnitType,
} from '@shared/types';
import {
  BATTLE_TICK_RATE, BUILDINGS, LOOT_PERCENTAGE, MEDALS_BY_STARS, SHIELD_HOURS_BY_STARS,
} from '@shared/constants';
import { CAMPAIGN } from '@shared/game/bases';
import { simulateBattle } from '@shared/game/battle';
import { buildingCost, buildTime, searchCost } from '@shared/game/formulas';
import {
  BATTLE_TIME_SLACK_SECONDS, GameSession, LEADERBOARD_SIZE, SCOUT_LIMIT_MS, clearRaidHolds,
  type DefenseReport, type SessionOptions,
} from '../src/game/GameSession';
import { MemoryPlayerStore } from '../src/store/MemoryPlayerStore';
import type { PlayerStore } from '../src/store/PlayerStore';
import { HOUR, MINUTE, SECOND, T0, give, settled } from './helpers';

type Message = { [K in keyof ServerMessages]: { type: K; payload: ServerMessages[K] } }[keyof ServerMessages];

const clock = { now: T0 };
const open: GameSession[] = [];

afterEach(async () => {
  await Promise.all(open.splice(0).map((session) => session.stop()));
  clearRaidHolds();
  clock.now = T0;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A session whose outgoing messages are recorded (as copies, the way the wire would carry them). */
function connect(store: PlayerStore, playerId: string, options: Partial<SessionOptions> = {}) {
  const inbox: Message[] = [];
  const session = new GameSession(
    store,
    playerId,
    (type, payload) => {
      inbox.push({ type, payload: JSON.parse(JSON.stringify(payload)) } as Message);
    },
    { dev: false, isOnline: () => false, now: () => clock.now, random: () => 0.5, ...options }
  );
  open.push(session);

  function all<K extends keyof ServerMessages>(type: K): ServerMessages[K][] {
    return inbox.filter((m) => m.type === type).map((m) => m.payload as ServerMessages[K]);
  }
  function last<K extends keyof ServerMessages>(type: K): ServerMessages[K] {
    const found = all(type);
    expect(found.length, `expected a "${type}" message`).toBeGreaterThan(0);
    return found[found.length - 1];
  }
  return {
    session,
    inbox,
    all,
    last,
    types: () => inbox.map((m) => m.type),
    clear: () => { inbox.length = 0; },
    state: () => last('state').state,
  };
}

/** Someone ready to fight: nation chosen, an army, a little gold, room in the stores. */
function attackerState(id = 'p_attacker', warriors = 30): PlayerState {
  const state = settled('persians', id);
  state.name = 'Attacker';
  state.army.warrior = warriors;
  state.resources = { food: 0, gold: 100, oil: 0 };
  return state;
}

/** An offline player with a small, undefended village worth raiding. */
function victimState(id = 'p_victim'): PlayerState {
  const state = settled('persians', id);
  state.name = 'Victim';
  state.resources = { food: 700, gold: 500, oil: 0 };
  give(state, 'farm', 12, 12);
  give(state, 'goldMine', 12, 18);
  give(state, 'storage', 12, 24);
  give(state, 'house', 24, 12);
  return state;
}

/** Drop the whole army in a row just below the base (as scripts/balance.ts does). */
function assault(setup: BattleSetup): BattleCommand[] {
  let maxRow = 0;
  let minCol = 99;
  let maxCol = 0;
  for (const b of setup.defender.buildings) {
    const size = BUILDINGS[b.type].width;
    maxRow = Math.max(maxRow, b.row + size);
    minCol = Math.min(minCol, b.col);
    maxCol = Math.max(maxCol, b.col + size);
  }
  const row = Math.min(42.5, maxRow + 2.5);
  const mid = (minCol + maxCol) / 2;
  const commands: BattleCommand[] = [];
  for (const unit of Object.keys(setup.attacker.army) as UnitType[]) {
    for (let i = 0; i < setup.attacker.army[unit]; i++) {
      commands.push({ tick: 0, type: 'deploy', unit, row, col: mid + ((i % 9) - 4) * 0.9 });
    }
  }
  return commands;
}

/** Begin the pending battle, let the real time it needs go by, and report it. */
async function fight(player: ReturnType<typeof connect>, setup: BattleSetup, commands = assault(setup)) {
  const expected = simulateBattle(setup, commands);
  if (!expected) throw new Error('the test recording is not a legal battle');
  await player.session.handle('battleBegin', { battleId: setup.id });
  clock.now += Math.ceil(expected.ticks / BATTLE_TICK_RATE) * SECOND;
  await player.session.handle('battleEnd', { battleId: setup.id, commands });
  return expected;
}

describe('a new player', () => {
  it('gets a fresh state on connect and keeps it across sessions', async () => {
    const store = new MemoryPlayerStore();
    const first = connect(store, 'p_new');
    await first.session.start();

    expect(first.types()).toEqual(['state']);
    const hello = first.last('state');
    expect(hello.now).toBe(T0);
    expect(hello.state.id).toBe('p_new');
    expect(hello.state.nation).toBeNull();
    expect(hello.state.buildings.map((b) => b.type)).toEqual(['townCenter']);
    // A visitor who never does anything leaves no record behind.
    expect(await store.load('p_new')).toBeNull();

    await first.session.handle('action', { seq: 1, action: { type: 'setup', name: '  Ada  ', nation: 'greeks' } });
    expect(first.last('actionResult')).toEqual({ seq: 1, result: { ok: true, events: [] } });
    expect(first.state().name).toBe('Ada');
    await first.session.stop();

    const saved = await store.load('p_new');
    expect(saved?.name).toBe('Ada');
    expect(saved?.nation).toBe('greeks');

    const second = connect(store, 'p_new');
    await second.session.start();
    expect(second.state().name).toBe('Ada');
    expect(second.state().createdAt).toBe(T0);
  });

  it('finishes timers that ran out while the player was away', async () => {
    const store = new MemoryPlayerStore();
    const first = connect(store, 'p_builder');
    await first.session.start();
    await first.session.handle('action', { seq: 1, action: { type: 'setup', name: 'Builder', nation: 'persians' } });
    await first.session.handle('action', { seq: 2, action: { type: 'place', buildingType: 'farm', row: 5, col: 5 } });
    const farm = first.state().buildings.find((b) => b.type === 'farm');
    expect(farm?.constructionEndsAt).toBe(T0 + buildTime(first.state(), 'farm', 1) * SECOND);
    await first.session.stop();

    clock.now = T0 + HOUR;
    const second = connect(store, 'p_builder');
    await second.session.start();
    const built = second.state().buildings.find((b) => b.type === 'farm');
    expect(built?.constructionEndsAt).toBeUndefined();
    expect(second.state().stats.buildingsBuilt).toBe(1);
  });

  it('starts over (and says so) when the saved state cannot be used', async () => {
    const store = new MemoryPlayerStore();
    const broken = { ...settled('romans', 'p_old'), version: 1 };
    await store.save(broken);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const player = connect(store, 'p_old');
    await player.session.start();
    expect(player.state().nation).toBeNull();
    expect(warn).toHaveBeenCalled();
  });

  it('refuses to start when the store is down', async () => {
    const store = new MemoryPlayerStore();
    vi.spyOn(store, 'load').mockRejectedValue(new Error('database is down'));
    const player = connect(store, 'p_unlucky');
    await expect(player.session.start()).rejects.toThrow('database is down');

    await player.session.handle('leaderboard', {});
    expect(player.last('error').code).toBe('NOT_READY');
  });
});

describe('action', () => {
  it('answers with actionResult and then the new state', async () => {
    const store = new MemoryPlayerStore();
    await store.save(settled('persians', 'p_one'));
    const player = connect(store, 'p_one');
    await player.session.start();
    player.clear();

    clock.now = T0 + 5 * SECOND;
    await player.session.handle('action', { seq: 7, action: { type: 'place', buildingType: 'house', row: 4, col: 4 } });

    expect(player.types()).toEqual(['actionResult', 'state']);
    const { seq, result } = player.last('actionResult');
    expect(seq).toBe(7);
    expect(result.ok).toBe(true);
    const pushed = player.last('state');
    expect(pushed.now).toBe(T0 + 5 * SECOND);
    expect(pushed.state.buildings.some((b) => b.type === 'house' && b.row === 4 && b.col === 4)).toBe(true);
    expect(pushed.state.resources.gold).toBe(settled().resources.gold - buildingCost('house', 1));
  });

  it('reports a refused action without changing anything', async () => {
    const store = new MemoryPlayerStore();
    await store.save(settled('persians', 'p_one'));
    const player = connect(store, 'p_one');
    await player.session.start();
    const before = player.state();
    player.clear();

    // Barracks belong to the Bronze Age.
    await player.session.handle('action', { seq: 1, action: { type: 'place', buildingType: 'barracks', row: 4, col: 4 } });
    const { result } = player.last('actionResult');
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Bronze Age/);
    expect(player.state().buildings).toEqual(before.buildings);
    expect(player.state().resources).toEqual(before.resources);
  });

  it('allows devGrant only on a dev server', async () => {
    const store = new MemoryPlayerStore();
    await store.save(settled('persians', 'p_live'));
    await store.save(settled('persians', 'p_dev'));

    const live = connect(store, 'p_live', { dev: false });
    await live.session.start();
    await live.session.handle('action', { seq: 1, action: { type: 'devGrant' } });
    expect(live.last('actionResult').result).toMatchObject({ ok: false, error: 'Not allowed' });
    expect(live.state().crowns).toBe(settled().crowns);

    const dev = connect(store, 'p_dev', { dev: true });
    await dev.session.start();
    await dev.session.handle('action', { seq: 1, action: { type: 'devGrant' } });
    expect(dev.last('actionResult').result.ok).toBe(true);
    expect(dev.state().crowns).toBe(settled().crowns + 200);
  });

  it('saves about a second after a change, and at once on stop', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const store = new MemoryPlayerStore();
    const save = vi.spyOn(store, 'save');
    const player = connect(store, 'p_saver');
    await player.session.start();

    await player.session.handle('action', { seq: 1, action: { type: 'setup', name: 'Saver', nation: 'romans' } });
    await player.session.handle('action', { seq: 2, action: { type: 'place', buildingType: 'farm', row: 5, col: 5 } });
    // A refused action is not worth a write.
    await player.session.handle('action', { seq: 3, action: { type: 'place', buildingType: 'farm', row: 5, col: 5 } });
    expect(save).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(999);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect((await store.load('p_saver'))?.buildings).toHaveLength(2);

    await player.session.handle('action', { seq: 4, action: { type: 'place', buildingType: 'house', row: 9, col: 9 } });
    await player.session.stop();
    expect(save).toHaveBeenCalledTimes(2);
    expect((await store.load('p_saver'))?.buildings).toHaveLength(3);

    // Nothing more is written once the session is over.
    await player.session.handle('action', { seq: 5, action: { type: 'collectAll' } });
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('keeps answering when a save fails and retries later', async () => {
    const store = new MemoryPlayerStore();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const save = vi.spyOn(store, 'save').mockRejectedValueOnce(new Error('disk full'));
    const player = connect(store, 'p_retry', { saveDelayMs: 0 });
    await player.session.start();

    await player.session.handle('action', { seq: 1, action: { type: 'setup', name: 'Retry', nation: 'romans' } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(save).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalled();
    expect(await store.load('p_retry')).toBeNull();

    await player.session.handle('leaderboard', {});
    expect((await store.load('p_retry'))?.name).toBe('Retry');
  });
});

describe('untrusted input', () => {
  const malformed: Array<[string, unknown, unknown]> = [
    ['action without a payload', 'action', undefined],
    ['action that is a string', 'action', 'place a farm'],
    ['action without seq', 'action', { action: { type: 'collectAll' } }],
    ['action with a negative seq', 'action', { seq: -1, action: { type: 'collectAll' } }],
    ['action with a fractional seq', 'action', { seq: 1.5, action: { type: 'collectAll' } }],
    ['findMatch that is a string', 'findMatch', 'now'],
    ['findMatch with a non-boolean skip', 'findMatch', { skip: 'yes' }],
    ['startMission without an id', 'startMission', {}],
    ['startMission with a numeric id', 'startMission', { missionId: 3 }],
    ['startMission with an endless id', 'startMission', { missionId: 'm'.repeat(500) }],
    ['battleBegin without an id', 'battleBegin', {}],
    ['battleBegin for a battle that does not exist', 'battleBegin', { battleId: 'raid_zz' }],
    ['battleEnd without a payload', 'battleEnd', null],
    ['battleEnd for a battle that does not exist', 'battleEnd', { battleId: 'raid_zz', commands: [] }],
    ['battleEnd with an array as id', 'battleEnd', { battleId: ['raid_1'], commands: [] }],
    ['an unknown message', 'selfDestruct', { now: true }],
    ['a message with no type', undefined, {}],
    ['a numeric message type', 42, {}],
  ];

  it.each(malformed)('%s gets an error, not a crash', async (_name, type, payload) => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState('p_one'));
    const player = connect(store, 'p_one');
    await player.session.start();
    const before = player.state();
    player.clear();

    await expect(player.session.handle(type, payload)).resolves.toBeUndefined();

    expect(player.types()).toEqual(['error']);
    expect(player.last('error').code).toMatch(/^[A-Z_]+$/);
    expect(player.last('error').message.length).toBeGreaterThan(0);
    await player.session.pushState();
    expect(player.state()).toEqual(before);
  });

  const badActions: Array<[string, unknown]> = [
    ['no action at all', undefined],
    ['an unknown type', { type: 'becomeEmperor' }],
    ['an inherited name as building type', { type: 'place', buildingType: 'constructor', row: 3, col: 3 }],
    ['__proto__ as building type', { type: 'place', buildingType: '__proto__', row: 3, col: 3 }],
    ['a fractional cell', { type: 'place', buildingType: 'farm', row: 3.5, col: 3 }],
    ['a cell off the map', { type: 'place', buildingType: 'farm', row: 3, col: 4000 }],
    ['a string for a cell', { type: 'place', buildingType: 'farm', row: '3', col: 3 }],
    ['an inherited name as nation', { type: 'setup', name: 'Mallory', nation: 'toString' }],
    ['a name that is not text', { type: 'setup', name: { length: 5 }, nation: 'romans' }],
    ['an object as building id', { type: 'upgrade', buildingId: { $ne: null } }],
    ['a huge training order', { type: 'train', buildingId: 'b1', unit: 'warrior', count: 1e9 }],
    ['a negative training order', { type: 'train', buildingId: 'b1', unit: 'warrior', count: -3 }],
    ['an unknown unit', { type: 'train', buildingId: 'b1', unit: 'dragon' }],
    ['a negative trade', { type: 'trade', from: 'gold', to: 'food', amount: -500 }],
    ['an infinite trade', { type: 'trade', from: 'gold', to: 'food', amount: Infinity }],
    ['a trade in crowns', { type: 'trade', from: 'crowns', to: 'gold', amount: 5 }],
    ['an unknown rush target', { type: 'rush', target: 'everything' }],
    ['an unknown technology', { type: 'research', tech: 'constructor' }],
    ['an unknown blessing', { type: 'bless', blessing: 'hasOwnProperty' }],
    ['an unknown unit upgrade', { type: 'upgradeUnit', unit: 'valueOf' }],
  ];

  it.each(badActions)('an action with %s is refused through actionResult', async (_name, action) => {
    const store = new MemoryPlayerStore();
    const saved = attackerState('p_one');
    saved.nation = null;
    await store.save(saved);
    const player = connect(store, 'p_one');
    await player.session.start();
    const before = player.state();
    player.clear();

    await player.session.handle('action', { seq: 3, action });

    // The client is waiting on this seq: it must get its answer, not a bare error.
    expect(player.types()).toEqual(['actionResult', 'state']);
    expect(player.last('actionResult')).toEqual({ seq: 3, result: { ok: false, error: 'Invalid action', events: [] } });
    expect(player.state()).toEqual(before);
  });

  it('survives a rule that throws', async () => {
    const store = new MemoryPlayerStore();
    const corrupt = attackerState('p_one');
    // A nation the balance tables do not know makes the formulas throw.
    (corrupt as { nation: string }).nation = 'atlantis';
    await store.save(corrupt);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const player = connect(store, 'p_one');
    await player.session.start();
    player.clear();

    await player.session.handle('action', { seq: 1, action: { type: 'place', buildingType: 'farm', row: 5, col: 5 } });
    expect(player.last('actionResult').result.ok).toBe(false);
    await player.session.handle('findMatch', {});
    expect(player.last('error').code).toBe('INTERNAL');
  });

  it('handles requests strictly in the order they arrive', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState('p_one'));
    const realSearch = store.findOpponents.bind(store);
    vi.spyOn(store, 'findOpponents').mockImplementation(async (query) => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return realSearch(query);
    });
    const player = connect(store, 'p_one');
    await player.session.start();
    player.clear();

    // Fired together: the search is slow, the action must still wait its turn.
    await Promise.all([
      player.session.handle('findMatch', {}),
      player.session.handle('action', { seq: 1, action: { type: 'place', buildingType: 'house', row: 4, col: 4 } }),
      player.session.handle('findMatch', {}),
    ]);

    expect(player.types()).toEqual(['battleSetup', 'state', 'actionResult', 'state', 'battleSetup', 'state']);
    const gold = attackerState().resources.gold - 2 * searchCost('stone') - buildingCost('house', 1);
    expect(player.state().resources.gold).toBe(gold);
  });
});

describe('findMatch', () => {
  it('is refused before a nation is chosen or an army is trained', async () => {
    const store = new MemoryPlayerStore();
    const noNation = attackerState('p_nobody');
    noNation.nation = null;
    await store.save(noNation);
    await store.save(attackerState('p_pacifist', 0));

    const nobody = connect(store, 'p_nobody');
    await nobody.session.start();
    await nobody.session.handle('findMatch', {});
    expect(nobody.last('error')).toEqual({ code: 'BATTLE_BLOCKED', message: 'Choose your nation first' });

    const pacifist = connect(store, 'p_pacifist');
    await pacifist.session.start();
    await pacifist.session.handle('findMatch', {});
    expect(pacifist.last('error')).toEqual({ code: 'BATTLE_BLOCKED', message: 'Train some troops first' });
    expect(pacifist.all('battleSetup')).toHaveLength(0);
    expect(pacifist.state().resources.gold).toBe(attackerState().resources.gold);
  });

  it('costs gold and is refused with NO_GOLD when the player is short', async () => {
    const store = new MemoryPlayerStore();
    const poor = attackerState('p_poor');
    poor.resources.gold = searchCost('stone') - 1;
    await store.save(poor);
    const player = connect(store, 'p_poor');
    await player.session.start();

    await player.session.handle('findMatch', {});
    expect(player.last('error').code).toBe('NO_GOLD');
    expect(player.all('battleSetup')).toHaveLength(0);
    expect(player.state().resources.gold).toBe(searchCost('stone') - 1);
  });

  it('falls back to a computer rival when nobody can be raided', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState());
    const player = connect(store, 'p_attacker');
    await player.session.start();
    player.clear();

    await player.session.handle('findMatch', {});

    expect(player.types()).toEqual(['battleSetup', 'state']);
    const { setup } = player.last('battleSetup');
    expect(setup.kind).toBe('raid');
    expect(setup.defender.isBot).toBe(true);
    expect(setup.defender.id).toMatch(/^bot_/);
    expect(setup.defender.buildings.filter((b) => b.type === 'townCenter')).toHaveLength(1);
    expect(setup.attacker.id).toBe('p_attacker');
    expect(setup.attacker.army.warrior).toBe(30);
    expect(player.state().resources.gold).toBe(attackerState().resources.gold - searchCost('stone'));
  });

  it('a bot raid pays out and touches nobody else', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState());
    const player = connect(store, 'p_attacker');
    await player.session.start();
    await player.session.handle('findMatch', {});
    const { setup } = player.last('battleSetup');

    const expected = await fight(player, setup);

    const { outcome } = player.last('battleOutcome');
    expect(outcome.result.stars).toBe(expected.stars);
    expect(outcome.medals).toBe(MEDALS_BY_STARS[expected.stars]);
    expect(player.state().medals).toBe(Math.max(0, MEDALS_BY_STARS[expected.stars]));
    expect(player.state().army.warrior).toBe(30 - expected.losses.warrior);
    expect(store.size).toBe(1);
    expect((await store.load('p_attacker'))?.battleLog[0].id).toBe(setup.id);
  });

  it('a new search replaces a battle that has not begun, at no penalty', async () => {
    const store = new MemoryPlayerStore();
    const saved = attackerState();
    saved.medals = 100;
    await store.save(saved);
    let roll = 0.1;
    const player = connect(store, 'p_attacker', { random: () => (roll += 0.07) % 1 });
    await player.session.start();

    await player.session.handle('findMatch', {});
    const first = player.last('battleSetup').setup;
    await player.session.handle('findMatch', { skip: true });
    const second = player.last('battleSetup').setup;

    expect(second.id).not.toBe(first.id);
    expect(second.defender.id).not.toBe(first.defender.id);
    expect(player.state().medals).toBe(100);
    expect(player.state().stats.battlesLost).toBe(0);
    expect(player.state().resources.gold).toBe(saved.resources.gold - 2 * searchCost('stone'));

    // The first battle is gone: it can no longer be begun or reported.
    player.clear();
    await player.session.handle('battleBegin', { battleId: first.id });
    await player.session.handle('battleEnd', { battleId: first.id, commands: [] });
    expect(player.all('error').map((e) => e.code)).toEqual(['NO_BATTLE', 'NO_BATTLE']);
    await player.session.pushState();
    expect(player.state().medals).toBe(100);
  });

  it('walking out of a battle that has begun to search again counts as a defeat', async () => {
    const store = new MemoryPlayerStore();
    const saved = attackerState();
    saved.medals = 100;
    await store.save(saved);
    const player = connect(store, 'p_attacker');
    await player.session.start();

    await player.session.handle('findMatch', {});
    await player.session.handle('battleBegin', { battleId: player.last('battleSetup').setup.id });
    await player.session.handle('findMatch', {});

    expect(player.all('battleSetup')).toHaveLength(2);
    expect(player.state().medals).toBe(100 + MEDALS_BY_STARS[0]);
    expect(player.state().stats.battlesLost).toBe(1);
  });

  it('uses a bot when the opponent search itself fails', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState());
    await store.save(victimState());
    vi.spyOn(store, 'findOpponents').mockRejectedValue(new Error('query timed out'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const player = connect(store, 'p_attacker');
    await player.session.start();

    await player.session.handle('findMatch', {});
    expect(player.last('battleSetup').setup.defender.isBot).toBe(true);
  });
});

describe('raiding a real player', () => {
  it('moves the loot, shields the victim and writes both battle logs', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState());
    const victim = victimState();
    await store.save(victim);
    const player = connect(store, 'p_attacker');
    await player.session.start();

    await player.session.handle('findMatch', {});
    const { setup } = player.last('battleSetup');
    expect(setup.defender.isBot).toBe(false);
    expect(setup.defender.id).toBe('p_victim');
    expect(setup.defender.name).toBe('Victim');
    expect(setup.defender.buildings).toHaveLength(victim.buildings.length);
    expect(setup.defender.loot).toEqual({
      food: Math.floor(victim.resources.food * LOOT_PERCENTAGE),
      gold: Math.floor(victim.resources.gold * LOOT_PERCENTAGE),
      oil: 0,
    });

    const goldBefore = player.state().resources.gold;
    const expected = await fight(player, setup);
    expect(expected.stars).toBe(3);

    // Attacker: the outcome first, then the state it produced.
    expect(player.types().slice(-2)).toEqual(['battleOutcome', 'state']);
    const { outcome } = player.last('battleOutcome');
    expect(outcome.result.stars).toBe(3);
    expect(outcome.result.loot).toEqual(setup.defender.loot);
    expect(outcome.medals).toBe(MEDALS_BY_STARS[3]);
    const mine = player.state();
    expect(mine.resources.food).toBe(setup.defender.loot.food);
    expect(mine.resources.gold).toBe(goldBefore + setup.defender.loot.gold);
    expect(mine.medals).toBe(MEDALS_BY_STARS[3]);
    expect(mine.stats.battlesWon).toBe(1);
    expect(mine.army.warrior).toBe(30 - expected.losses.warrior);
    expect(mine.battleLog[0]).toMatchObject({ id: setup.id, role: 'attack', opponent: 'Victim', stars: 3 });
    expect((await store.load('p_attacker'))?.medals).toBe(MEDALS_BY_STARS[3]);

    // Victim: exactly what the attacker gained is gone, and a shield is up.
    const theirs = await store.load('p_victim');
    expect(theirs?.resources.food).toBe(victim.resources.food - setup.defender.loot.food);
    expect(theirs?.resources.gold).toBe(victim.resources.gold - setup.defender.loot.gold);
    expect(theirs?.shieldUntil).toBe(clock.now + SHIELD_HOURS_BY_STARS[3] * HOUR);
    expect(theirs?.stats.defensesLost).toBe(1);
    expect(theirs?.battleLog[0]).toMatchObject({
      id: setup.id, role: 'defense', opponent: 'Attacker', stars: 3, loot: setup.defender.loot,
    });
    expect(theirs?.battleLog[0].replay?.commands).toHaveLength(30);

    // Shielded now: the next search does not find them again.
    await player.session.handle('findMatch', {});
    expect(player.last('battleSetup').setup.defender.isBot).toBe(true);
  });

  it('a failed raid costs the attacker medals and rewards the defender', async () => {
    const store = new MemoryPlayerStore();
    const saved = attackerState('p_attacker', 1);
    saved.medals = 40;
    await store.save(saved);
    const victim = victimState();
    victim.medals = 40;
    await store.save(victim);
    const player = connect(store, 'p_attacker');
    await player.session.start();

    await player.session.handle('findMatch', {});
    const { setup } = player.last('battleSetup');
    // One warrior dropped and called back at once: nothing is destroyed.
    const commands: BattleCommand[] = [...assault(setup), { tick: 1, type: 'end' }];
    await fight(player, setup, commands);

    expect(player.last('battleOutcome').outcome).toMatchObject({ medals: MEDALS_BY_STARS[0], result: { stars: 0 } });
    expect(player.state().medals).toBe(40 + MEDALS_BY_STARS[0]);
    const theirs = await store.load('p_victim');
    expect(theirs?.resources).toEqual(victim.resources);
    expect(theirs?.medals).toBeGreaterThan(40);
    expect(theirs?.stats.defensesWon).toBe(1);
    expect(theirs?.shieldUntil).toBe(0);
  });

  it('never offers players who are online, shielded, unsettled or the searcher', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState());
    await store.save(victimState('p_online'));
    const shielded = victimState('p_shielded');
    shielded.shieldUntil = T0 + HOUR;
    await store.save(shielded);
    const unsettled = victimState('p_unsettled');
    unsettled.nation = null;
    await store.save(unsettled);
    const tiny = settled('persians', 'p_tiny');
    await store.save(tiny);

    const player = connect(store, 'p_attacker', { isOnline: (id) => id === 'p_online' });
    await player.session.start();
    for (let i = 0; i < 4; i++) {
      await player.session.handle('findMatch', {});
      expect(player.last('battleSetup').setup.defender.isBot).toBe(true);
    }

    // The same search with that player offline finds them.
    const other = connect(store, 'p_attacker2');
    await store.save(attackerState('p_attacker2'));
    await other.session.start();
    await other.session.handle('findMatch', {});
    expect(other.last('battleSetup').setup.defender.id).toBe('p_online');
  });

  it('does not offer the same player again right after a skip', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState());
    await store.save(victimState());
    const player = connect(store, 'p_attacker');
    await player.session.start();

    await player.session.handle('findMatch', {});
    expect(player.last('battleSetup').setup.defender.id).toBe('p_victim');
    await player.session.handle('findMatch', { skip: true });
    expect(player.last('battleSetup').setup.defender.isBot).toBe(true);
  });

  it('shows the defender as they are now, not as they were saved', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState());
    const victim = victimState();
    const tower = give(victim, 'house', 24, 24);
    tower.constructionStartedAt = T0;
    tower.constructionEndsAt = T0 + 10 * SECOND;
    await store.save(victim);

    clock.now = T0 + MINUTE;
    const player = connect(store, 'p_attacker');
    await player.session.start();
    await player.session.handle('findMatch', {});

    // The house finished while its owner was away, so it is part of the base.
    expect(player.last('battleSetup').setup.defender.buildings.map((b) => b.id)).toContain(tower.id);
    // Looking does not change the saved copy.
    expect((await store.load('p_victim'))?.buildings.find((b) => b.id === tower.id)?.constructionEndsAt).toBe(T0 + 10 * SECOND);
  });

  it('leaves a defender who came online alone unless the result can be handed to them', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState());
    const victim = victimState();
    await store.save(victim);
    let victimOnline = false;
    const player = connect(store, 'p_attacker', { isOnline: () => victimOnline });
    await player.session.start();
    await player.session.handle('findMatch', {});
    const { setup } = player.last('battleSetup');

    victimOnline = true;
    await fight(player, setup);

    expect(player.last('battleOutcome').outcome.result.stars).toBe(3);
    expect(await store.load('p_victim')).toEqual(victim);
  });

  it('hands the result to the live session of a defender who came online', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState());
    const victim = victimState();
    await store.save(victim);

    let defender: ReturnType<typeof connect> | null = null;
    const player = connect(store, 'p_attacker', {
      isOnline: (id) => id === 'p_victim' && defender !== null,
      deliverDefense: async (id: string, report: DefenseReport) =>
        id === 'p_victim' && defender ? defender.session.receiveDefense(report) : false,
    });
    await player.session.start();
    await player.session.handle('findMatch', {});
    const { setup } = player.last('battleSetup');

    // The victim logs in while the raid is being fought.
    defender = connect(store, 'p_victim');
    await defender.session.start();
    defender.clear();
    await fight(player, setup);

    expect(defender.types()).toEqual(['state']);
    const theirs = defender.state();
    expect(theirs.resources.food).toBe(victim.resources.food - setup.defender.loot.food);
    expect(theirs.battleLog[0]).toMatchObject({ role: 'defense', stars: 3 });
    expect(theirs.shieldUntil).toBe(clock.now + SHIELD_HOURS_BY_STARS[3] * HOUR);

    await defender.session.stop();
    expect((await store.load('p_victim'))?.resources.food).toBe(theirs.resources.food);
    // A session that is over no longer takes deliveries.
    expect(await defender.session.receiveDefense({ setup, result: simulateBattle(setup, assault(setup))!, commands: [] })).toBe(false);
  });

  it('a raid must begin within the scouting limit', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState());
    const victim = victimState();
    await store.save(victim);
    const player = connect(store, 'p_attacker');
    await player.session.start();
    await player.session.handle('findMatch', {});
    const { setup } = player.last('battleSetup');

    clock.now += SCOUT_LIMIT_MS + SECOND;
    await player.session.handle('battleBegin', { battleId: setup.id });
    expect(player.last('error').code).toBe('BATTLE_EXPIRED');
    await player.session.handle('battleEnd', { battleId: setup.id, commands: assault(setup) });
    expect(player.last('error').code).toBe('NO_BATTLE');
    expect(player.all('battleOutcome')).toHaveLength(0);
    expect(player.state().stats.battlesLost).toBe(0);
    expect(await store.load('p_victim')).toEqual(victim);
  });
});

describe('a recording that cannot be trusted', () => {
  async function scouted() {
    const store = new MemoryPlayerStore();
    const saved = attackerState();
    saved.medals = 50;
    await store.save(saved);
    const victim = victimState();
    await store.save(victim);
    const player = connect(store, 'p_attacker');
    await player.session.start();
    await player.session.handle('findMatch', {});
    const { setup } = player.last('battleSetup');
    const before = player.state();
    player.clear();
    return { store, victim, player, setup, before };
  }

  async function expectRejected(ctx: Awaited<ReturnType<typeof scouted>>): Promise<void> {
    const { store, victim, player, setup, before } = ctx;
    expect(player.types()).toEqual(['error', 'state']);
    expect(player.last('error').code).toBe('INVALID_BATTLE');
    const after = player.state();
    expect(after.medals).toBe(50 + MEDALS_BY_STARS[0]);
    expect(after.stats.battlesLost).toBe(1);
    expect(after.resources).toEqual(before.resources);
    expect(after.battleLog).toHaveLength(0);
    expect((await store.load('p_attacker'))?.medals).toBe(50 + MEDALS_BY_STARS[0]);
    expect(await store.load('p_victim')).toEqual(victim);

    // The battle is gone: a second, honest report is not accepted either.
    await player.session.handle('battleEnd', { battleId: setup.id, commands: assault(setup) });
    expect(player.last('error').code).toBe('NO_BATTLE');
    expect(player.all('battleOutcome')).toHaveLength(0);
  }

  it('more troops than the army holds', async () => {
    const ctx = await scouted();
    const commands = assault(ctx.setup);
    commands.push({ ...commands[0] });
    await ctx.player.session.handle('battleBegin', { battleId: ctx.setup.id });
    clock.now += 3 * MINUTE;
    await ctx.player.session.handle('battleEnd', { battleId: ctx.setup.id, commands });
    await expectRejected(ctx);
  });

  it('a troop type the army does not have', async () => {
    const ctx = await scouted();
    const commands = assault(ctx.setup).map((c) => (c.type === 'deploy' ? { ...c, unit: 'tank' as const } : c));
    await ctx.player.session.handle('battleBegin', { battleId: ctx.setup.id });
    clock.now += 3 * MINUTE;
    await ctx.player.session.handle('battleEnd', { battleId: ctx.setup.id, commands });
    await expectRejected(ctx);
  });

  it('troops dropped on top of the Town Center', async () => {
    const ctx = await scouted();
    const commands = assault(ctx.setup).map((c) => ({ ...c, row: 19, col: 19 }));
    await ctx.player.session.handle('battleBegin', { battleId: ctx.setup.id });
    clock.now += 3 * MINUTE;
    await ctx.player.session.handle('battleEnd', { battleId: ctx.setup.id, commands });
    await expectRejected(ctx);
  });

  it.each([
    ['not a list', 'deploy everything'],
    ['commands out of order', [{ tick: 5, type: 'end' }, { tick: 2, type: 'end' }]],
    ['an unknown command', [{ tick: 0, type: 'nuke' }]],
    ['a position that is not a number', [{ tick: 0, type: 'deploy', unit: 'warrior', row: '40', col: 20 }]],
    ['an inherited name as unit', [{ tick: 0, type: 'deploy', unit: 'constructor', row: 41, col: 20 }]],
    ['far too many commands', Array.from({ length: 2001 }, () => ({ tick: 0, type: 'end' }))],
  ])('a recording with %s', async (_name, commands) => {
    const ctx = await scouted();
    await ctx.player.session.handle('battleBegin', { battleId: ctx.setup.id });
    clock.now += 3 * MINUTE;
    await ctx.player.session.handle('battleEnd', { battleId: ctx.setup.id, commands });
    await expectRejected(ctx);
  });

  it('a battle that claims more time than has really passed', async () => {
    const ctx = await scouted();
    const commands = assault(ctx.setup);
    const seconds = simulateBattle(ctx.setup, commands)!.ticks / BATTLE_TICK_RATE;
    expect(seconds).toBeGreaterThan(BATTLE_TIME_SLACK_SECONDS + 2);

    await ctx.player.session.handle('battleBegin', { battleId: ctx.setup.id });
    // One second less than the recording needs, even with the slack.
    clock.now += Math.floor(seconds - BATTLE_TIME_SLACK_SECONDS - 1) * SECOND;
    await ctx.player.session.handle('battleEnd', { battleId: ctx.setup.id, commands });
    await expectRejected(ctx);
  });

  it('a battle that was never begun', async () => {
    const ctx = await scouted();
    clock.now += 3 * MINUTE;
    await ctx.player.session.handle('battleEnd', { battleId: ctx.setup.id, commands: assault(ctx.setup) });
    await expectRejected(ctx);
  });

  it('accepts the same recording once enough time has passed (slack included)', async () => {
    const { player, setup } = await scouted();
    const commands = assault(setup);
    const seconds = simulateBattle(setup, commands)!.ticks / BATTLE_TICK_RATE;
    await player.session.handle('battleBegin', { battleId: setup.id });
    // A second battleBegin must not restart the clock.
    clock.now += Math.ceil(seconds - BATTLE_TIME_SLACK_SECONDS) * SECOND;
    await player.session.handle('battleBegin', { battleId: setup.id });
    await player.session.handle('battleEnd', { battleId: setup.id, commands });
    expect(player.last('battleOutcome').outcome.result.stars).toBe(3);
  });

  it('keeps only the known fields of each command in the replay', async () => {
    const { store, player, setup } = await scouted();
    const clean = assault(setup);
    const commands = clean.map((c) => ({ ...c, note: 'x'.repeat(50), __proto__: { admin: true } }));
    await fight(player, setup, commands as BattleCommand[]);

    const replay = (await store.load('p_victim'))?.battleLog[0].replay;
    expect(replay?.commands).toEqual(clean);
    expect(Object.keys(replay!.commands[0]).sort()).toEqual(['col', 'row', 'tick', 'type', 'unit']);
  });
});

describe('campaign', () => {
  const [m1, m2, m3] = CAMPAIGN;

  it('records stars, pays crowns once and unlocks the next mission', async () => {
    const store = new MemoryPlayerStore();
    const saved = attackerState('p_attacker', 18);
    await store.save(saved);
    const player = connect(store, 'p_attacker');
    await player.session.start();
    player.clear();

    // Missions open one after another.
    await player.session.handle('startMission', { missionId: m2.id });
    expect(player.last('error')).toEqual({ code: 'MISSION_UNAVAILABLE', message: 'Win the previous mission first' });
    await player.session.handle('startMission', { missionId: 'm999' });
    expect(player.last('error')).toEqual({ code: 'MISSION_UNAVAILABLE', message: 'Unknown mission' });
    player.clear();

    await player.session.handle('startMission', { missionId: m1.id });
    expect(player.types()).toEqual(['battleSetup']);
    const first = player.last('battleSetup').setup;
    expect(first).toMatchObject({ kind: 'campaign', missionId: m1.id, defender: { id: m1.id, name: m1.name, isBot: true } });
    expect(first.defender.loot).toEqual(m1.loot);

    const expected = await fight(player, first);
    expect(expected.stars).toBe(3);
    const won = player.last('battleOutcome').outcome;
    expect(won).toMatchObject({ firstClear: true, crowns: m1.crowns + 2, medals: 0 });
    let state = player.state();
    expect(state.campaign).toEqual({ [m1.id]: 3 });
    expect(state.crowns).toBe(saved.crowns + m1.crowns + 2);
    expect(state.medals).toBe(0);
    expect(state.resources.food).toBe(Math.min(m1.loot.food, expected.loot.food));
    expect((await store.load('p_attacker'))?.campaign).toEqual({ [m1.id]: 3 });

    // Playing it again: no more crowns and only a share of the loot.
    await player.session.handle('startMission', { missionId: m1.id });
    const again = player.last('battleSetup').setup;
    expect(again.id).not.toBe(first.id);
    expect(again.defender.loot.food).toBeLessThan(m1.loot.food);
    await fight(player, again);
    expect(player.last('battleOutcome').outcome).toMatchObject({ firstClear: false, crowns: 0 });
    state = player.state();
    expect(state.crowns).toBe(saved.crowns + m1.crowns + 2);
    expect(state.campaign[m1.id]).toBe(3);

    // The second mission is open now, the third still is not.
    await player.session.handle('startMission', { missionId: m3.id });
    expect(player.last('error').code).toBe('MISSION_UNAVAILABLE');
    await player.session.handle('startMission', { missionId: m2.id });
    expect(player.last('battleSetup').setup.missionId).toBe(m2.id);
  });

  it('needs an army', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState('p_attacker', 0));
    const player = connect(store, 'p_attacker');
    await player.session.start();
    await player.session.handle('startMission', { missionId: m1.id });
    expect(player.last('error')).toEqual({ code: 'MISSION_UNAVAILABLE', message: 'Train some troops first' });
  });

  it('a tampered mission recording earns nothing and costs no medals', async () => {
    const store = new MemoryPlayerStore();
    const saved = attackerState('p_attacker', 18);
    saved.medals = 50;
    await store.save(saved);
    const player = connect(store, 'p_attacker');
    await player.session.start();
    await player.session.handle('startMission', { missionId: m1.id });
    const { setup } = player.last('battleSetup');

    await player.session.handle('battleBegin', { battleId: setup.id });
    clock.now += 3 * MINUTE;
    const commands = assault(setup).map((c) => ({ ...c, unit: 'bomber' }));
    await player.session.handle('battleEnd', { battleId: setup.id, commands });

    expect(player.last('error').code).toBe('INVALID_BATTLE');
    expect(player.state().campaign).toEqual({});
    expect(player.state().crowns).toBe(saved.crowns);
    expect(player.state().medals).toBe(50);
  });
});

describe('leaving', () => {
  it('in the middle of a raid counts as a defeat', async () => {
    const store = new MemoryPlayerStore();
    const saved = attackerState();
    saved.medals = 50;
    await store.save(saved);
    const victim = victimState();
    await store.save(victim);
    const player = connect(store, 'p_attacker');
    await player.session.start();
    await player.session.handle('findMatch', {});
    await player.session.handle('battleBegin', { battleId: player.last('battleSetup').setup.id });

    await player.session.stop();

    const after = await store.load('p_attacker');
    expect(after?.medals).toBe(50 + MEDALS_BY_STARS[0]);
    expect(after?.stats.battlesLost).toBe(1);
    // The troops that marched out do not come back.
    expect(after?.army.warrior).toBe(0);
    expect(await store.load('p_victim')).toEqual(victim);
    expect(player.session.stopped).toBe(true);
  });

  it('frees the base that was being scouted for other attackers', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState('p_one'));
    await store.save(attackerState('p_two'));
    await store.save(victimState());
    // Neither attacker has a village worth offering, so the victim is the only real base.
    const one = connect(store, 'p_one', { isOnline: (id) => id !== 'p_victim' });
    const two = connect(store, 'p_two', { isOnline: (id) => id !== 'p_victim' });
    await one.session.start();
    await two.session.start();

    await one.session.handle('findMatch', {});
    expect(one.last('battleSetup').setup.defender.id).toBe('p_victim');
    // While the first attacker holds the base, the second gets a computer rival.
    await two.session.handle('findMatch', {});
    expect(two.last('battleSetup').setup.defender.isBot).toBe(true);

    await one.session.stop();
    await two.session.handle('findMatch', {});
    expect(two.last('battleSetup').setup.defender.id).toBe('p_victim');
  });

  it('offers a raided base again only after the raid is settled', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState('p_one'));
    await store.save(attackerState('p_two'));
    await store.save(victimState());
    const one = connect(store, 'p_one', { isOnline: (id) => id !== 'p_victim' });
    const two = connect(store, 'p_two', { isOnline: (id) => id !== 'p_victim' });
    await one.session.start();
    await two.session.start();

    await one.session.handle('findMatch', {});
    const setup = one.last('battleSetup').setup;
    await fight(one, setup);
    // The victim is shielded now, so the second attacker still gets a rival of the computer.
    await two.session.handle('findMatch', {});
    expect(two.last('battleSetup').setup.defender.isBot).toBe(true);
    const victim = await store.load('p_victim');
    expect(victim?.battleLog).toHaveLength(1);
  });

  it('before the raid has begun costs nothing but the search', async () => {
    const store = new MemoryPlayerStore();
    const saved = attackerState();
    saved.medals = 50;
    await store.save(saved);
    const player = connect(store, 'p_attacker');
    await player.session.start();
    await player.session.handle('findMatch', {});

    await player.session.stop();
    await player.session.stop();

    const after = await store.load('p_attacker');
    expect(after?.medals).toBe(50);
    expect(after?.stats.battlesLost).toBe(0);
    expect(after?.resources.gold).toBe(saved.resources.gold - searchCost('stone'));
  });

  it('ignores whatever arrives afterwards', async () => {
    const store = new MemoryPlayerStore();
    await store.save(attackerState());
    const player = connect(store, 'p_attacker');
    await player.session.start();
    await player.session.stop();
    player.clear();

    await player.session.handle('findMatch', {});
    await player.session.handle('action', { seq: 1, action: { type: 'collectAll' } });
    await player.session.pushState();
    expect(player.inbox).toHaveLength(0);
  });
});

describe('pushState', () => {
  it('sends the state with every finished timer applied', async () => {
    const store = new MemoryPlayerStore();
    await store.save(settled('persians', 'p_one'));
    const player = connect(store, 'p_one');
    await player.session.start();
    await player.session.handle('action', { seq: 1, action: { type: 'place', buildingType: 'farm', row: 5, col: 5 } });
    expect(player.state().buildings.find((b) => b.type === 'farm')?.constructionEndsAt).toBeDefined();
    player.clear();

    clock.now += MINUTE;
    await player.session.pushState();

    expect(player.types()).toEqual(['state']);
    expect(player.last('state').now).toBe(T0 + MINUTE);
    expect(player.state().buildings.find((b) => b.type === 'farm')?.constructionEndsAt).toBeUndefined();
  });
});

describe('leaderboard', () => {
  it('lists settled players by medals and marks the caller', async () => {
    const store = new MemoryPlayerStore();
    const add = async (id: string, name: string, medals: number, nation = true): Promise<void> => {
      const state = settled('greeks', id);
      state.name = name;
      state.medals = medals;
      if (!nation) state.nation = null;
      await store.save(state);
    };
    await add('p_a', 'Low', 50);
    await add('p_b', 'High', 300);
    await add('p_c', 'Mid', 120);
    await add('p_d', 'Ghost', 9999, false);
    await add('p_me', 'Me', 0);

    const player = connect(store, 'p_me');
    await player.session.start();
    // Medals won this session count even though the save is still waiting.
    const live = player.session.peek();
    if (!live) throw new Error('no state');
    live.medals = 200;
    await player.session.handle('action', { seq: 1, action: { type: 'place', buildingType: 'farm', row: 5, col: 5 } });
    expect((await store.load('p_me'))?.medals).toBe(0);
    player.clear();

    await player.session.handle('leaderboard', {});

    expect(player.types()).toEqual(['leaderboard']);
    const { entries } = player.last('leaderboard');
    expect(entries.map((e) => [e.name, e.medals])).toEqual([['High', 300], ['Me', 200], ['Mid', 120], ['Low', 50]]);
    expect(entries.filter((e) => e.you).map((e) => e.name)).toEqual(['Me']);
    expect(entries[0]).toEqual({ name: 'High', nation: 'greeks', age: 'stone', medals: 300 });
    // Player ids stay on the server.
    expect(JSON.stringify(entries)).not.toContain('p_');
  });

  it('shows at most the top twenty', async () => {
    const store = new MemoryPlayerStore();
    for (let i = 0; i < LEADERBOARD_SIZE + 5; i++) {
      const state = settled('romans', `p_${i}`);
      state.medals = i * 10;
      await store.save(state);
    }
    const player = connect(store, 'p_0');
    await player.session.start();
    await player.session.handle('leaderboard', {});

    const { entries } = player.last('leaderboard');
    expect(entries).toHaveLength(LEADERBOARD_SIZE);
    expect(entries[0].medals).toBe((LEADERBOARD_SIZE + 4) * 10);
    expect(entries.some((e) => e.you)).toBe(false);
  });
});
