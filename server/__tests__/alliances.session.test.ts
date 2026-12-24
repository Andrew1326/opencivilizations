import { afterEach, describe, expect, it } from 'vitest';
import type { PlayerState, ServerMessages } from '@shared/types';
import { ALLIANCE_CREATE_COST, TROOP_REQUEST_COOLDOWN } from '@shared/game/alliances';
import { AllianceHub } from '../src/game/AllianceHub';
import { GameSession } from '../src/game/GameSession';
import { MemoryAllianceStore } from '../src/store/AllianceStore';
import { MemoryPlayerStore } from '../src/store/MemoryPlayerStore';
import { SECOND, T0, settled } from './helpers';

type Message = { [K in keyof ServerMessages]: { type: K; payload: ServerMessages[K] } }[keyof ServerMessages];

const clock = { now: T0 };
const open: GameSession[] = [];

afterEach(async () => {
  await Promise.all(open.splice(0).map((session) => session.stop()));
  clock.now = T0;
});

interface World {
  players: MemoryPlayerStore;
  alliances: MemoryAllianceStore;
  hub: AllianceHub;
}

function world(): World {
  const alliances = new MemoryAllianceStore();
  return { players: new MemoryPlayerStore(), alliances, hub: new AllianceHub(alliances) };
}

async function seat(w: World, id: string, name: string, change: (state: PlayerState) => void = () => {}) {
  const state = settled('greeks', id);
  state.name = name;
  state.resources.gold = 2000;
  change(state);
  await w.players.save(state);
  return connect(w, id);
}

async function connect(w: World, id: string) {
  const inbox: Message[] = [];
  const session = new GameSession(
    w.players,
    id,
    (type, payload) => {
      inbox.push({ type, payload: JSON.parse(JSON.stringify(payload)) } as Message);
    },
    { dev: false, isOnline: () => false, now: () => clock.now, random: () => 0.5, alliances: w.hub, saveDelayMs: 0 }
  );
  open.push(session);
  await session.start();
  const all = <K extends keyof ServerMessages>(type: K): ServerMessages[K][] =>
    inbox.filter((m) => m.type === type).map((m) => m.payload as ServerMessages[K]);
  return {
    session,
    all,
    last: <K extends keyof ServerMessages>(type: K): ServerMessages[K] => {
      const found = all(type);
      expect(found.length, `expected a "${type}" message`).toBeGreaterThan(0);
      return found[found.length - 1];
    },
    errors: () => all('error').map((e) => e.message),
    clear: () => { inbox.length = 0; },
    alliance: () => {
      const found = all('alliance');
      return found.length ? found[found.length - 1].alliance : undefined;
    },
    state: () => session.peek()!,
  };
}

type Seat = Awaited<ReturnType<typeof connect>>;

/** Wait until everybody has processed the news that is on its way to them. */
async function settleAll(...seats: Seat[]): Promise<void> {
  for (let round = 0; round < 3; round++) {
    for (const s of seats) await s.session.handle('leaderboard', {});
  }
}

async function foundedBy(leader: Seat, name = 'Iron Wolves'): Promise<string> {
  await leader.session.handle('alliance', { op: 'create', name, description: 'We raid at dawn' });
  await settleAll(leader);
  const alliance = leader.alliance();
  expect(alliance?.name).toBe(name);
  return alliance!.id;
}

describe('alliances over the wire', () => {
  it('tells a new player they are in no alliance', async () => {
    const w = world();
    const p = await seat(w, 'p_one', 'Ona');
    expect(p.alliance()).toBeNull();
  });

  it('founds an alliance, charges for it and lists it', async () => {
    const w = world();
    const leader = await seat(w, 'p_leader', 'Lena');
    const id = await foundedBy(leader);
    expect(leader.state().allianceId).toBe(id);
    expect(leader.state().resources.gold).toBe(2000 - ALLIANCE_CREATE_COST);
    expect((await w.players.load('p_leader'))?.allianceId).toBe(id);
    expect((await w.alliances.get(id))?.members.map((m) => m.id)).toEqual(['p_leader']);

    const other = await seat(w, 'p_other', 'Otto');
    await other.session.handle('alliance', { op: 'list' });
    expect(other.last('allianceList').entries).toEqual([
      { id, name: 'Iron Wolves', description: 'We raid at dawn', members: 1, medals: 0, full: false },
    ]);
  });

  it('refuses a name that is taken, whatever the capitals', async () => {
    const w = world();
    const leader = await seat(w, 'p_leader', 'Lena');
    await foundedBy(leader);
    const other = await seat(w, 'p_other', 'Otto');
    await other.session.handle('alliance', { op: 'create', name: 'IRON wolves', description: '' });
    expect(other.errors()).toContain('That name is taken');
    expect(other.state().allianceId).toBeNull();
    expect(other.state().resources.gold).toBe(2000);
  });

  it('shows a member joining and their messages to everyone who is connected', async () => {
    const w = world();
    const leader = await seat(w, 'p_leader', 'Lena');
    const id = await foundedBy(leader);
    const member = await seat(w, 'p_member', 'Milo');
    await member.session.handle('alliance', { op: 'join', allianceId: id });
    await settleAll(leader, member);
    expect(leader.alliance()?.members.map((m) => m.name)).toEqual(['Lena', 'Milo']);
    expect(member.state().allianceId).toBe(id);

    clock.now += 5 * SECOND;
    await member.session.handle('alliance', { op: 'say', text: 'hello all' });
    await settleAll(leader, member);
    for (const viewer of [leader, member]) {
      const chat = viewer.alliance()!.chat;
      expect(chat[chat.length - 1]).toMatchObject({ kind: 'text', fromName: 'Milo', text: 'hello all' });
    }
  });

  it('slows down a player who floods the chat', async () => {
    const w = world();
    const leader = await seat(w, 'p_leader', 'Lena');
    await foundedBy(leader);
    clock.now += 5 * SECOND;
    await leader.session.handle('alliance', { op: 'say', text: 'one' });
    await leader.session.handle('alliance', { op: 'say', text: 'two' });
    expect(leader.errors()).toContain('Slow down a little');
    await settleAll(leader);
    expect(leader.alliance()!.chat.filter((m) => m.kind === 'text')).toHaveLength(1);
  });

  it('moves donated troops from one player to the other', async () => {
    const w = world();
    const leader = await seat(w, 'p_leader', 'Lena', (s) => { s.army.archer = 4; });
    const id = await foundedBy(leader);
    const member = await seat(w, 'p_member', 'Milo', (s) => { s.army.warrior = 1; });
    await member.session.handle('alliance', { op: 'join', allianceId: id });
    await member.session.handle('alliance', { op: 'request' });
    await settleAll(leader, member);
    const request = leader.alliance()!.chat.find((m) => m.kind === 'request')!;
    expect(request.fromName).toBe('Milo');

    await leader.session.handle('alliance', { op: 'donate', messageId: request.id, unit: 'archer' });
    await leader.session.handle('alliance', { op: 'donate', messageId: request.id, unit: 'archer' });
    await settleAll(leader, member);

    expect(leader.state().army.archer).toBe(2);
    expect(member.state().army).toMatchObject({ warrior: 1, archer: 2 });
    expect((await w.players.load('p_leader'))?.army.archer).toBe(2);
    const saved = (await w.alliances.get(id))!;
    expect(saved.chat.find((m) => m.id === request.id)?.request).toMatchObject({ claimed: 2 });
    expect(saved.members.find((m) => m.id === 'p_leader')?.donated).toBe(2);

    // Asking again too soon is refused.
    await member.session.handle('alliance', { op: 'request' });
    expect(member.errors()).toContain('You asked not long ago');
    clock.now += TROOP_REQUEST_COOLDOWN * SECOND;
    member.clear();
    await member.session.handle('alliance', { op: 'request' });
    expect(member.errors()).toEqual([]);
  });

  it('hands over troops given while the asker was away, at their next login', async () => {
    const w = world();
    const leader = await seat(w, 'p_leader', 'Lena', (s) => { s.army.warrior = 3; });
    const id = await foundedBy(leader);
    const member = await seat(w, 'p_member', 'Milo');
    await member.session.handle('alliance', { op: 'join', allianceId: id });
    await member.session.handle('alliance', { op: 'request' });
    await settleAll(leader, member);
    await member.session.stop();

    const request = leader.alliance()!.chat.find((m) => m.kind === 'request')!;
    await leader.session.handle('alliance', { op: 'donate', messageId: request.id, unit: 'warrior' });
    expect((await w.players.load('p_member'))?.army.warrior).toBe(0);

    const back = await connect(w, 'p_member');
    expect(back.state().army.warrior).toBe(1);
    expect(back.alliance()?.id).toBe(id);
    // Once only.
    await back.session.stop();
    expect((await connect(w, 'p_member')).state().army.warrior).toBe(1);
  });

  it('refuses a donation that is not possible and takes nothing', async () => {
    const w = world();
    const leader = await seat(w, 'p_leader', 'Lena');
    const id = await foundedBy(leader);
    const member = await seat(w, 'p_member', 'Milo');
    await member.session.handle('alliance', { op: 'join', allianceId: id });
    await member.session.handle('alliance', { op: 'request' });
    await settleAll(leader, member);
    const request = leader.alliance()!.chat.find((m) => m.kind === 'request')!;
    await leader.session.handle('alliance', { op: 'donate', messageId: request.id, unit: 'warrior' });
    expect(leader.errors()).toContain('You have none of those');
    await member.session.handle('alliance', { op: 'donate', messageId: request.id, unit: 'warrior' });
    expect(member.errors()).toContain('That is your own request');
  });

  it('lets the leader remove a member, who is told at once', async () => {
    const w = world();
    const leader = await seat(w, 'p_leader', 'Lena');
    const id = await foundedBy(leader);
    const member = await seat(w, 'p_member', 'Milo');
    await member.session.handle('alliance', { op: 'join', allianceId: id });
    await settleAll(leader, member);

    await member.session.handle('alliance', { op: 'kick', memberId: 'p_leader' });
    expect(member.errors()).toContain('Only the leader can do that');

    await leader.session.handle('alliance', { op: 'kick', memberId: 'p_member' });
    await settleAll(leader, member);
    expect(member.alliance()).toBeNull();
    expect(member.state().allianceId).toBeNull();
    expect(leader.alliance()?.members).toHaveLength(1);
  });

  it('clears the membership of someone removed while away', async () => {
    const w = world();
    const leader = await seat(w, 'p_leader', 'Lena');
    const id = await foundedBy(leader);
    const member = await seat(w, 'p_member', 'Milo');
    await member.session.handle('alliance', { op: 'join', allianceId: id });
    await member.session.stop();
    await leader.session.handle('alliance', { op: 'kick', memberId: 'p_member' });

    const back = await connect(w, 'p_member');
    expect(back.alliance()).toBeNull();
    expect(back.state().allianceId).toBeNull();
  });

  it('passes the leadership on when the leader leaves, and deletes an empty alliance', async () => {
    const w = world();
    const leader = await seat(w, 'p_leader', 'Lena');
    const id = await foundedBy(leader);
    const member = await seat(w, 'p_member', 'Milo');
    await member.session.handle('alliance', { op: 'join', allianceId: id });
    await settleAll(leader, member);

    await leader.session.handle('alliance', { op: 'leave' });
    await settleAll(leader, member);
    expect(leader.alliance()).toBeNull();
    expect(leader.state().allianceId).toBeNull();
    expect(member.alliance()?.members).toMatchObject([{ id: 'p_member', role: 'leader' }]);

    await member.session.handle('alliance', { op: 'leave' });
    expect(await w.alliances.get(id)).toBeNull();
    expect((await w.players.load('p_member'))?.allianceId).toBeNull();
  });

  it('needs a membership for everything but listing, founding and joining', async () => {
    const w = world();
    const p = await seat(w, 'p_one', 'Ona');
    for (const op of [{ op: 'say', text: 'hi' }, { op: 'request' }, { op: 'leave' }, { op: 'kick', memberId: 'p_x' }]) {
      p.clear();
      await p.session.handle('alliance', op);
      expect(p.errors()).toEqual(['You are not in an alliance']);
    }
    p.clear();
    await p.session.handle('alliance', { op: 'join', allianceId: 'a_missing' });
    expect(p.errors()).toEqual(['That alliance no longer exists']);
    await p.session.handle('alliance', { op: 'dance' });
    expect(p.last('error').code).toBe('BAD_REQUEST');
  });

  it('answers politely on a server without alliances', async () => {
    const players = new MemoryPlayerStore();
    await players.save(settled('greeks', 'p_solo'));
    const errors: string[] = [];
    const session = new GameSession(players, 'p_solo', (type, payload) => {
      if (type === 'error') errors.push((payload as ServerMessages['error']).code);
    }, { dev: false, isOnline: () => false });
    open.push(session);
    await session.start();
    await session.handle('alliance', { op: 'list' });
    expect(errors).toEqual(['ALLIANCE']);
  });
});
