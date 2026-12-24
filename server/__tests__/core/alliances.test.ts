import { describe, expect, it } from 'vitest';
import type { Alliance, PlayerState } from '@shared/types';
import {
  ALLIANCE_CHAT_LIMIT, ALLIANCE_CREATE_COST, ALLIANCE_MAX_MEMBERS, ALLIANCE_MESSAGE_MAX,
  DONATIONS_PER_REQUEST, TROOP_REQUEST_COOLDOWN, claimReinforcements, cleanText,
  createAlliance, donateBlocker, donateTroop, findMember, joinAlliance, kickMember,
  leaderOf, leaveAlliance, reinforcementSpace, requestCooldown, requestRoom,
  requestTroops, sayInAlliance, summarize, syncMember,
} from '@shared/game/alliances';
import { MINUTE, SECOND, T0, setAge, settled } from '../helpers';

function player(id: string, name = id): PlayerState {
  const state = settled('greeks', id);
  state.name = name;
  state.resources.gold = 2000;
  return state;
}

function founded(leader: PlayerState, name = 'Iron Wolves'): Alliance {
  const alliance = createAlliance(leader, 'a_1', name, 'We raid at dawn', T0);
  if (typeof alliance === 'string') throw new Error(alliance);
  return alliance;
}

/** An alliance of a leader and one member, the member having asked for troops. */
function withRequest(): { alliance: Alliance; leader: PlayerState; asker: PlayerState; messageId: string } {
  const leader = player('leader', 'Lena');
  const asker = player('asker', 'Arno');
  const alliance = founded(leader);
  expect(joinAlliance(alliance, asker, T0)).toBeNull();
  expect(requestTroops(alliance, asker, T0)).toBeNull();
  const messageId = alliance.chat[alliance.chat.length - 1].id;
  return { alliance, leader, asker, messageId };
}

describe('founding an alliance', () => {
  it('costs gold and makes the founder its leader', () => {
    const leader = player('leader', 'Lena');
    const alliance = founded(leader, '  Iron   Wolves ');
    expect(alliance.name).toBe('Iron Wolves');
    expect(alliance.description).toBe('We raid at dawn');
    expect(leader.resources.gold).toBe(2000 - ALLIANCE_CREATE_COST);
    expect(leader.allianceId).toBe('a_1');
    expect(alliance.members).toEqual([
      { id: 'leader', name: 'Lena', nation: 'greeks', age: 'stone', medals: 0, role: 'leader', joinedAt: T0, donated: 0 },
    ]);
    expect(alliance.chat).toHaveLength(1);
    expect(alliance.chat[0]).toMatchObject({ kind: 'notice', from: '' });
  });

  it('is refused without a nation, without gold, with a bad name, or from inside another alliance', () => {
    const noNation = player('p1');
    noNation.nation = null;
    expect(createAlliance(noNation, 'a', 'Wolves', '', T0)).toBe('Choose your nation first');

    const poor = player('p2');
    poor.resources.gold = ALLIANCE_CREATE_COST - 1;
    expect(createAlliance(poor, 'a', 'Wolves', '', T0)).toBe('Not enough gold');
    expect(poor.allianceId).toBeNull();

    const fine = player('p3');
    expect(typeof createAlliance(fine, 'a', 'ab', '', T0)).toBe('string');
    expect(typeof createAlliance(fine, 'a', 'x'.repeat(21), '', T0)).toBe('string');
    expect(fine.resources.gold).toBe(2000);

    fine.allianceId = 'a_other';
    expect(createAlliance(fine, 'a', 'Wolves', '', T0)).toBe('Leave your alliance first');
  });
});

describe('joining and leaving', () => {
  it('adds a member once', () => {
    const leader = player('leader');
    const alliance = founded(leader);
    const newcomer = player('newcomer', 'Nia');
    expect(joinAlliance(alliance, newcomer, T0 + SECOND)).toBeNull();
    expect(joinAlliance(alliance, newcomer, T0 + 2 * SECOND)).toBeNull();
    expect(alliance.members.map((m) => m.id)).toEqual(['leader', 'newcomer']);
    expect(findMember(alliance, 'newcomer')?.role).toBe('member');
    expect(newcomer.allianceId).toBe(alliance.id);
  });

  it('refuses when full or when the player is elsewhere', () => {
    const alliance = founded(player('leader'));
    for (let i = 1; i < ALLIANCE_MAX_MEMBERS; i++) expect(joinAlliance(alliance, player(`m${i}`), T0)).toBeNull();
    expect(summarize(alliance).full).toBe(true);
    const late = player('late');
    expect(joinAlliance(alliance, late, T0)).toBe('This alliance is full');
    expect(late.allianceId).toBeNull();

    const taken = player('taken');
    taken.allianceId = 'a_other';
    expect(joinAlliance(founded(player('l2')), taken, T0)).toBe('Leave your alliance first');
  });

  it('hands the leadership to the longest-standing member when the leader leaves', () => {
    const leader = player('leader');
    const alliance = founded(leader);
    const second = player('second');
    const third = player('third');
    joinAlliance(alliance, second, T0 + 1);
    joinAlliance(alliance, third, T0 + 2);
    expect(leaveAlliance(alliance, leader, T0 + 3)).toBe(false);
    expect(leader.allianceId).toBeNull();
    expect(leaderOf(alliance)?.id).toBe('second');
    expect(alliance.members).toHaveLength(2);
  });

  it('reports an empty alliance so it can be deleted', () => {
    const leader = player('leader');
    const alliance = founded(leader);
    expect(leaveAlliance(alliance, leader, T0)).toBe(true);
    expect(alliance.members).toHaveLength(0);
  });

  it('lets only the leader remove others', () => {
    const leader = player('leader');
    const alliance = founded(leader);
    const member = player('member', 'Milo');
    joinAlliance(alliance, member, T0);
    expect(kickMember(alliance, 'member', 'leader', T0)).toBe('Only the leader can do that');
    expect(kickMember(alliance, 'leader', 'leader', T0)).toBe('You cannot remove yourself');
    expect(kickMember(alliance, 'leader', 'nobody', T0)).toBe('No such member');
    expect(kickMember(alliance, 'leader', 'member', T0)).toBeNull();
    expect(findMember(alliance, 'member')).toBeUndefined();
    expect(alliance.chat[alliance.chat.length - 1].text).toBe('Milo was removed');
  });
});

describe('chat', () => {
  it('stores cleaned messages from members only', () => {
    const leader = player('leader', 'Lena');
    const alliance = founded(leader);
    expect(sayInAlliance(alliance, leader, '  hello\n\tthere  ', T0 + 5)).toBeNull();
    expect(alliance.chat[alliance.chat.length - 1]).toMatchObject({
      kind: 'text', from: 'leader', fromName: 'Lena', text: 'hello there', at: T0 + 5,
    });
    expect(sayInAlliance(alliance, leader, '   ', T0)).toBe('Write something first');
    expect(sayInAlliance(alliance, player('stranger'), 'hi', T0)).toBe('You are not in this alliance');
    sayInAlliance(alliance, leader, 'x'.repeat(500), T0);
    expect(alliance.chat[alliance.chat.length - 1].text).toHaveLength(ALLIANCE_MESSAGE_MAX);
  });

  it('keeps only the newest messages, each with its own id', () => {
    const leader = player('leader');
    const alliance = founded(leader);
    for (let i = 0; i < ALLIANCE_CHAT_LIMIT + 15; i++) sayInAlliance(alliance, leader, `m${i}`, T0 + i);
    expect(alliance.chat).toHaveLength(ALLIANCE_CHAT_LIMIT);
    expect(alliance.chat[alliance.chat.length - 1].text).toBe(`m${ALLIANCE_CHAT_LIMIT + 14}`);
    expect(new Set(alliance.chat.map((m) => m.id)).size).toBe(ALLIANCE_CHAT_LIMIT);
  });

  it('strips control characters', () => {
    expect(cleanText('a\u0000b\u0007 c', 50)).toBe('a b c');
  });
});

describe('asking for troops', () => {
  it('opens a request sized by the age and starts a cooldown', () => {
    const { alliance, asker, messageId } = withRequest();
    const message = alliance.chat.find((m) => m.id === messageId)!;
    expect(message.request).toEqual({ space: reinforcementSpace(asker), filled: [], claimed: 0 });
    expect(requestCooldown(asker, T0)).toBe(TROOP_REQUEST_COOLDOWN);
    expect(requestTroops(alliance, asker, T0 + MINUTE)).toBe('You asked not long ago');
    expect(requestCooldown(asker, T0 + TROOP_REQUEST_COOLDOWN * SECOND)).toBe(0);
  });

  it('grows with the age', () => {
    const state = player('p');
    const early = reinforcementSpace(state);
    setAge(state, 'medieval');
    expect(reinforcementSpace(state)).toBeGreaterThan(early);
  });

  it('needs somebody to ask', () => {
    const leader = player('leader');
    expect(requestTroops(founded(leader), leader, T0)).toBe('Nobody else is here to help yet');
    expect(leader.lastTroopRequestAt).toBe(0);
  });

  it('closes the previous request of the same player', () => {
    const { alliance, asker, leader, messageId } = withRequest();
    leader.army.warrior = 5;
    expect(donateTroop(alliance, leader, messageId, 'warrior')).toBeNull();
    expect(requestTroops(alliance, asker, T0 + TROOP_REQUEST_COOLDOWN * SECOND)).toBeNull();
    const old = alliance.chat.find((m) => m.id === messageId)!;
    expect(requestRoom(old)).toBe(0);
    expect(old.request?.filled).toHaveLength(1);
    expect(donateBlocker(alliance, leader, messageId, 'warrior')).toBe('There is no room for that troop');
  });
});

describe('giving troops', () => {
  it('moves a troop from the giver into the request, and on to the asker when claimed', () => {
    const { alliance, leader, asker, messageId } = withRequest();
    leader.army.warrior = 5;
    asker.army.warrior = 1;
    expect(donateTroop(alliance, leader, messageId, 'warrior')).toBeNull();
    expect(donateTroop(alliance, leader, messageId, 'warrior')).toBeNull();
    expect(leader.army.warrior).toBe(3);
    expect(findMember(alliance, 'leader')?.donated).toBe(2);
    expect(asker.army.warrior).toBe(1);

    expect(claimReinforcements(alliance, asker)).toMatchObject({ warrior: 2 });
    expect(asker.army.warrior).toBe(3);
    // Nothing is handed out twice.
    expect(claimReinforcements(alliance, asker)).toBeNull();
    expect(asker.army.warrior).toBe(3);
    // And nobody else can take them.
    expect(claimReinforcements(alliance, leader)).toBeNull();
  });

  it('refuses what cannot be given', () => {
    const { alliance, leader, asker, messageId } = withRequest();
    expect(donateTroop(alliance, leader, messageId, 'warrior')).toBe('You have none of those');
    asker.army.warrior = 3;
    expect(donateTroop(alliance, asker, messageId, 'warrior')).toBe('That is your own request');
    leader.army.warrior = 3;
    expect(donateTroop(alliance, leader, 'c_missing', 'warrior')).toBe('That request is gone');
    expect(donateTroop(alliance, player('stranger'), messageId, 'warrior')).toBe('You are not in this alliance');
    expect(leader.army.warrior).toBe(3);
  });

  it('limits what one member gives to one request', () => {
    const { alliance, leader, messageId } = withRequest();
    leader.army.warrior = 10;
    for (let i = 0; i < DONATIONS_PER_REQUEST; i++) expect(donateTroop(alliance, leader, messageId, 'warrior')).toBeNull();
    expect(donateTroop(alliance, leader, messageId, 'warrior')).toBe('You have given all you can to this request');
    expect(leader.army.warrior).toBe(10 - DONATIONS_PER_REQUEST);
  });

  it('respects the room left in the request', () => {
    const { alliance, leader, asker, messageId } = withRequest();
    const third = player('third');
    joinAlliance(alliance, third, T0);
    const message = alliance.chat.find((m) => m.id === messageId)!;
    message.request!.space = 2;
    leader.army.warrior = 5;
    third.army.warrior = 5;
    expect(donateTroop(alliance, leader, messageId, 'warrior')).toBeNull();
    expect(donateTroop(alliance, third, messageId, 'warrior')).toBeNull();
    expect(donateTroop(alliance, third, messageId, 'warrior')).toBe('There is no room for that troop');
    expect(claimReinforcements(alliance, asker)).toMatchObject({ warrior: 2 });
  });

  it('closes the requests of a member who leaves', () => {
    const { alliance, leader, asker, messageId } = withRequest();
    leader.army.warrior = 5;
    leaveAlliance(alliance, asker, T0);
    expect(donateTroop(alliance, leader, messageId, 'warrior')).not.toBeNull();
    expect(leader.army.warrior).toBe(5);
  });
});

describe('the member list', () => {
  it('follows the player and sums up for the list of alliances', () => {
    const leader = player('leader', 'Lena');
    const alliance = founded(leader);
    expect(syncMember(alliance, leader)).toBe(false);
    leader.medals = 120;
    leader.name = 'Lena II';
    expect(syncMember(alliance, leader)).toBe(true);
    expect(findMember(alliance, 'leader')).toMatchObject({ medals: 120, name: 'Lena II', role: 'leader' });
    const other = player('other');
    other.medals = 30;
    joinAlliance(alliance, other, T0);
    expect(summarize(alliance)).toEqual({
      id: 'a_1', name: 'Iron Wolves', description: 'We raid at dawn', members: 2, medals: 150, full: false,
    });
    expect(syncMember(alliance, player('stranger'))).toBe(false);
  });
});
