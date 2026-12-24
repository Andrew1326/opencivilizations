import { describe, it, expect } from 'vitest';
import type { PlayerState, QuestStatus } from '@shared/types';
import { AGE_ORDER } from '@shared/constants';
import { applyAction } from '@shared/game/actions';
import { storageCaps } from '@shared/game/formulas';
import { QUEST_COUNT, getActiveQuests, getQuestStatus, getQuests } from '@shared/game/quests';
import { fresh, give, setAge, T0, MINUTE } from '../helpers';

function player(): PlayerState {
  const state = fresh();
  state.nodes = [];
  state.nextNodeAt = Number.MAX_SAFE_INTEGER;
  return state;
}

function quest(state: PlayerState, id: string): QuestStatus {
  const status = getQuestStatus(state, id);
  if (!status) throw new Error(`no quest ${id}`);
  return status;
}

describe('quest list', () => {
  it('lists every goal once, in a fixed order', () => {
    const quests = getQuests(player());
    expect(quests).toHaveLength(QUEST_COUNT);
    const ids = quests.map((q) => q.quest.id);
    expect(new Set(ids).size).toBe(QUEST_COUNT);
    expect(getQuests(player()).map((q) => q.quest.id)).toEqual(ids);
    expect(ids[0]).toBe('farm');
  });

  it('gives every goal a title, a hint, a positive goal and a crown reward', () => {
    for (const q of getQuests(player())) {
      expect(q.quest.title.length).toBeGreaterThan(0);
      expect(q.quest.hint.length).toBeGreaterThan(0);
      expect(q.goal).toBeGreaterThan(0);
      expect(q.quest.crowns).toBeGreaterThan(0);
    }
  });

  it('has a goal for reaching each age after the first', () => {
    const ids = getQuests(player()).map((q) => q.quest.id);
    for (const age of AGE_ORDER.slice(1)) expect(ids).toContain(`age_${age}`);
    expect(ids).not.toContain(`age_${AGE_ORDER[0]}`);
  });

  it('starts a new player with nothing done and nothing claimed', () => {
    for (const q of getQuests(player())) {
      expect(q.progress).toBe(0);
      expect(q.done).toBe(false);
      expect(q.claimed).toBe(false);
    }
  });

  it('exposes only plain data (no progress function leaks out)', () => {
    const status = quest(player(), 'collect');
    expect(Object.keys(status.quest).sort()).toEqual(['crowns', 'hint', 'id', 'reward', 'title']);
    expect(JSON.parse(JSON.stringify(status))).toEqual(status);
  });

  it('returns null for an unknown goal', () => {
    expect(getQuestStatus(player(), 'nope')).toBeNull();
    expect(getQuestStatus(player(), 'constructor')).toBeNull();
  });
});

describe('quest progress', () => {
  it('counts a building only once it is finished', () => {
    const state = player();
    const farm = give(state, 'farm', 5, 5);
    farm.constructionEndsAt = T0 + MINUTE;
    expect(quest(state, 'farm').done).toBe(false);
    delete farm.constructionEndsAt;
    expect(quest(state, 'farm')).toMatchObject({ progress: 1, goal: 1, done: true });
    // Other building goals are unaffected.
    expect(quest(state, 'mine').done).toBe(false);
  });

  it('counts walls towards the eight needed', () => {
    const state = player();
    for (let i = 0; i < 5; i++) give(state, 'wall', 2, 2 + i);
    expect(quest(state, 'walls')).toMatchObject({ progress: 5, goal: 8, done: false });
    for (let i = 0; i < 3; i++) give(state, 'wall', 3, 2 + i);
    expect(quest(state, 'walls')).toMatchObject({ progress: 8, done: true });
  });

  it('never reports more progress than the goal', () => {
    const state = player();
    state.stats.resourcesCollected = 5000;
    expect(quest(state, 'collect')).toMatchObject({ progress: 200, goal: 200, done: true });
    state.stats.nodesGathered = 2;
    expect(quest(state, 'gather')).toMatchObject({ progress: 2, goal: 3, done: false });
  });

  it('follows the stats counters', () => {
    const state = player();
    state.stats.unitsTrained = 5;
    state.stats.battlesWon = 1;
    state.stats.upgradesDone = 2;
    expect(quest(state, 'train5').done).toBe(true);
    expect(quest(state, 'win1').done).toBe(true);
    expect(quest(state, 'win5')).toMatchObject({ progress: 1, goal: 5, done: false });
    expect(quest(state, 'upgrade3')).toMatchObject({ progress: 2, goal: 3, done: false });
  });

  it('marks an age goal done in that age and every later one', () => {
    const state = player();
    expect(quest(state, 'age_bronze').done).toBe(false);
    setAge(state, 'bronze');
    expect(quest(state, 'age_bronze').done).toBe(true);
    expect(quest(state, 'age_iron').done).toBe(false);
    setAge(state, 'medieval');
    expect(quest(state, 'age_bronze').done).toBe(true);
    expect(quest(state, 'age_iron').done).toBe(true);
    expect(quest(state, 'age_medieval').done).toBe(true);
    expect(quest(state, 'age_gunpowder').done).toBe(false);
  });

  it('adds up campaign stars across missions', () => {
    const state = player();
    state.campaign = { m1: 3, m2: 2 };
    expect(quest(state, 'stars6')).toMatchObject({ progress: 5, goal: 6, done: false });
    state.campaign.m3 = 1;
    expect(quest(state, 'stars6').done).toBe(true);
    expect(quest(state, 'stars24')).toMatchObject({ progress: 6, goal: 24 });
  });

  it('tracks troop upgrades, research, the standing army and medals', () => {
    const state = player();
    expect(quest(state, 'blacksmith').progress).toBe(0);
    state.unitLevels.archer = 2;
    expect(quest(state, 'blacksmith').done).toBe(true);

    state.techs = { masonry: 1 };
    expect(quest(state, 'research').done).toBe(true);

    state.army.cavalry = 2;
    expect(quest(state, 'cavalry')).toMatchObject({ progress: 2, goal: 3, done: false });
    state.army.cavalry = 3;
    expect(quest(state, 'cavalry').done).toBe(true);

    state.medals = 99;
    expect(quest(state, 'medals100').done).toBe(false);
    state.medals = 100;
    expect(quest(state, 'medals100').done).toBe(true);
  });

  it('reports a goal as claimed once its id is recorded', () => {
    const state = player();
    give(state, 'farm', 5, 5);
    expect(quest(state, 'farm').claimed).toBe(false);
    state.questsClaimed.push('farm');
    expect(quest(state, 'farm')).toMatchObject({ done: true, claimed: true });
  });
});

describe('getActiveQuests', () => {
  it('shows the next three open goals in story order', () => {
    const state = player();
    const all = getQuests(state).map((q) => q.quest.id);
    expect(getActiveQuests(state).map((q) => q.quest.id)).toEqual(all.slice(0, 3));
    expect(getActiveQuests(state, 5).map((q) => q.quest.id)).toEqual(all.slice(0, 5));
  });

  it('puts finished-but-unclaimed goals first', () => {
    const state = player();
    give(state, 'house', 5, 5);
    const active = getActiveQuests(state);
    expect(active).toHaveLength(3);
    expect(active[0].quest.id).toBe('house');
    expect(active[0].done).toBe(true);
    expect(active.slice(1).map((q) => q.quest.id)).toEqual(['farm', 'mine']);
  });

  it('drops claimed goals and moves on to the next ones', () => {
    const state = player();
    state.questsClaimed = ['farm', 'mine'];
    const ids = getActiveQuests(state).map((q) => q.quest.id);
    expect(ids).not.toContain('farm');
    expect(ids).not.toContain('mine');
    expect(ids).toEqual(['collect', 'house', 'gather']);
  });

  it('shows every goal that is ready to claim, even past the limit', () => {
    const state = player();
    give(state, 'farm', 1, 1);
    give(state, 'goldMine', 5, 5);
    give(state, 'house', 9, 9);
    give(state, 'storage', 13, 13);
    state.stats.nodesGathered = 3;
    const active = getActiveQuests(state, 3);
    expect(active).toHaveLength(5);
    expect(active.every((q) => q.done && !q.claimed)).toBe(true);
  });

  it('is empty when everything has been claimed', () => {
    const state = player();
    state.questsClaimed = getQuests(state).map((q) => q.quest.id);
    expect(getActiveQuests(state)).toEqual([]);
  });
});

describe('claiming a goal', () => {
  it('pays the crowns and records the claim', () => {
    const state = player();
    give(state, 'farm', 5, 5);
    const crowns = state.crowns;
    const reward = quest(state, 'farm').quest.crowns;

    const result = applyAction(state, { type: 'claimQuest', questId: 'farm' }, T0);
    expect(result.ok).toBe(true);
    expect(state.crowns).toBe(crowns + reward);
    expect(state.questsClaimed).toEqual(['farm']);
    expect(result.events).toEqual([
      { type: 'questClaimed', crowns: reward, resources: undefined, text: 'Build a Farm' },
    ]);
  });

  it('pays only once', () => {
    const state = player();
    give(state, 'farm', 5, 5);
    applyAction(state, { type: 'claimQuest', questId: 'farm' }, T0);
    const crowns = state.crowns;
    const again = applyAction(state, { type: 'claimQuest', questId: 'farm' }, T0);
    expect(again).toMatchObject({ ok: false, error: 'Already claimed' });
    expect(state.crowns).toBe(crowns);
    expect(state.questsClaimed).toEqual(['farm']);
  });

  it('refuses a goal that is not finished', () => {
    const state = player();
    const crowns = state.crowns;
    const result = applyAction(state, { type: 'claimQuest', questId: 'farm' }, T0);
    expect(result).toMatchObject({ ok: false, error: 'Goal is not finished yet' });
    expect(state.crowns).toBe(crowns);
    expect(state.questsClaimed).toEqual([]);
  });

  it('refuses an unknown goal', () => {
    const state = player();
    expect(applyAction(state, { type: 'claimQuest', questId: 'free_crowns' }, T0)).toMatchObject({
      ok: false, error: 'Unknown goal',
    });
    expect(applyAction(state, { type: 'claimQuest', questId: 'toString' }, T0).ok).toBe(false);
  });

  it('grants the resource reward on top of the crowns', () => {
    const state = player();
    state.stats.resourcesCollected = 200;
    const food = state.resources.food;
    const status = quest(state, 'collect');
    expect(status.quest.reward).toEqual({ food: 100 });

    const result = applyAction(state, { type: 'claimQuest', questId: 'collect' }, T0);
    expect(result.ok).toBe(true);
    expect(state.resources.food).toBe(food + 100);
    expect(result.events[0]).toMatchObject({ type: 'questClaimed', crowns: status.quest.crowns, resources: { food: 100 } });
  });

  it('caps the resource reward at the storage limit but still pays the crowns', () => {
    const state = player();
    state.stats.battlesWon = 1;
    const cap = storageCaps(state).gold;
    state.resources.gold = cap - 50;
    const crowns = state.crowns;

    const result = applyAction(state, { type: 'claimQuest', questId: 'win1' }, T0);
    expect(result.ok).toBe(true);
    expect(state.resources.gold).toBe(cap);
    expect(state.crowns).toBe(crowns + quest(state, 'win1').quest.crowns);
  });

  it('keeps a claim even if the progress later drops', () => {
    const state = player();
    state.army.cavalry = 3;
    expect(applyAction(state, { type: 'claimQuest', questId: 'cavalry' }, T0).ok).toBe(true);
    state.army.cavalry = 0;
    expect(quest(state, 'cavalry')).toMatchObject({ done: false, claimed: true });
    expect(applyAction(state, { type: 'claimQuest', questId: 'cavalry' }, T0).error).toBe('Already claimed');
  });
});
