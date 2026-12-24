/**
 * Goals: a guided chain of objectives that doubles as the tutorial.
 */

import type { Age, BuildingType, PlayerState, QuestDefinition, QuestStatus } from '../types';
import { AGES } from '../constants';
import { ageIndex, isComplete } from './formulas';

interface QuestSpec extends QuestDefinition {
  goal: number;
  progress: (state: PlayerState) => number;
}

function built(type: BuildingType): (s: PlayerState) => number {
  return (s) => s.buildings.filter((b) => b.type === type && isComplete(b)).length;
}

function reached(age: Age): (s: PlayerState) => number {
  return (s) => (ageIndex(s.age) >= ageIndex(age) ? 1 : 0);
}

function campaignStars(s: PlayerState): number {
  return Object.values(s.campaign).reduce((sum, stars) => sum + stars, 0);
}

function ageQuest(age: Age, crowns: number): QuestSpec {
  return {
    id: `age_${age}`,
    title: `Reach the ${AGES[age].name}`,
    hint: 'Select your Town Center and advance to the next age.',
    crowns,
    goal: 1,
    progress: reached(age),
  };
}

const QUESTS: QuestSpec[] = [
  { id: 'farm', title: 'Build a Farm', hint: 'Open Build and place a Farm near your Town Center.', crowns: 5, goal: 1, progress: built('farm') },
  { id: 'mine', title: 'Build a Gold Mine', hint: 'Gold pays for every building.', crowns: 5, goal: 1, progress: built('goldMine') },
  { id: 'collect', title: 'Collect 200 resources', hint: 'Tap the bubble above a farm or mine.', crowns: 5, reward: { food: 100 }, goal: 200, progress: (s) => s.stats.resourcesCollected },
  { id: 'house', title: 'Build a House', hint: 'Every house adds a worker.', crowns: 5, goal: 1, progress: built('house') },
  { id: 'gather', title: 'Gather 3 wild resources', hint: 'Tap berry bushes and gold rocks on the map.', crowns: 5, goal: 3, progress: (s) => s.stats.nodesGathered },
  { id: 'storage', title: 'Build a Storehouse', hint: 'It raises how much you can keep.', crowns: 5, goal: 1, progress: built('storage') },
  { id: 'walls', title: 'Build 8 walls', hint: 'Pick Wall, then drag across the ground.', crowns: 5, goal: 8, progress: built('wall') },
  ageQuest('bronze', 10),
  { id: 'barracks', title: 'Build a Barracks', hint: 'You need one to train an army.', crowns: 5, goal: 1, progress: built('barracks') },
  { id: 'train5', title: 'Train 5 troops', hint: 'Select the Barracks and train Warriors.', crowns: 5, reward: { food: 200 }, goal: 5, progress: (s) => s.stats.unitsTrained },
  { id: 'win1', title: 'Win a battle', hint: 'Press Attack and try the first campaign mission.', crowns: 10, reward: { gold: 300 }, goal: 1, progress: (s) => s.stats.battlesWon },
  { id: 'tower', title: 'Build a Watch Tower', hint: 'Towers shoot anyone who raids you.', crowns: 5, goal: 1, progress: built('tower') },
  { id: 'upgrade3', title: 'Upgrade buildings 3 times', hint: 'Select a building and press Upgrade.', crowns: 10, goal: 3, progress: (s) => s.stats.upgradesDone },
  { id: 'stars6', title: 'Earn 6 campaign stars', hint: 'Destroy everything for three stars.', crowns: 10, goal: 6, progress: campaignStars },
  ageQuest('iron', 15),
  { id: 'blacksmith', title: 'Upgrade a troop type', hint: 'Build a Blacksmith and forge better weapons.', crowns: 10, goal: 1, progress: (s) => Math.max(0, ...Object.values(s.unitLevels)) - 1 },
  { id: 'temple', title: 'Build a Temple', hint: 'Blessings boost you for half an hour.', crowns: 10, goal: 1, progress: built('temple') },
  { id: 'win5', title: 'Win 5 battles', hint: 'Raid other players or continue the campaign.', crowns: 15, goal: 5, progress: (s) => s.stats.battlesWon },
  ageQuest('classical', 20),
  { id: 'research', title: 'Research a technology', hint: 'Build a Library and start a research.', crowns: 10, goal: 1, progress: (s) => Object.values(s.techs).reduce((a, b) => a + (b ?? 0), 0) },
  { id: 'cavalry', title: 'Have 3 Cavalry', hint: 'Build a Stable and train riders.', crowns: 10, goal: 3, progress: (s) => s.army.cavalry },
  { id: 'medals100', title: 'Reach 100 medals', hint: 'Win raids against other players.', crowns: 20, goal: 100, progress: (s) => s.medals },
  ageQuest('medieval', 25),
  { id: 'castle', title: 'Build a Castle', hint: 'The strongest defense of its time.', crowns: 15, goal: 1, progress: built('castle') },
  { id: 'loot', title: 'Loot 50,000 resources', hint: 'Storehouses and Town Centers hold the most.', crowns: 20, goal: 50000, progress: (s) => s.stats.lootTaken },
  { id: 'stars24', title: 'Earn 24 campaign stars', hint: 'Replay missions to improve your score.', crowns: 25, goal: 24, progress: campaignStars },
  ageQuest('gunpowder', 30),
  ageQuest('enlightenment', 35),
  ageQuest('industrial', 40),
  { id: 'tank', title: 'Have 2 Tanks', hint: 'Build a Factory and an Oil Well.', crowns: 20, goal: 2, progress: (s) => s.army.tank },
  ageQuest('modern', 50),
  { id: 'bomber', title: 'Have 2 Bombers', hint: 'Build an Airfield.', crowns: 20, goal: 2, progress: (s) => s.army.bomber },
  ageQuest('digital', 60),
];

function specById(id: string): QuestSpec | undefined {
  return QUESTS.find((q) => q.id === id);
}

function status(state: PlayerState, spec: QuestSpec): QuestStatus {
  const progress = Math.min(spec.goal, Math.max(0, spec.progress(state)));
  const { goal, progress: _fn, ...quest } = spec;
  return {
    quest,
    progress,
    goal,
    done: progress >= goal,
    claimed: state.questsClaimed.includes(spec.id),
  };
}

/** All goals with their current progress, in story order. */
export function getQuests(state: PlayerState): QuestStatus[] {
  return QUESTS.map((spec) => status(state, spec));
}

/** The goals worth showing now: finished-but-unclaimed first, then the next few. */
export function getActiveQuests(state: PlayerState, limit = 3): QuestStatus[] {
  const open = getQuests(state).filter((q) => !q.claimed);
  const ready = open.filter((q) => q.done);
  const next = open.filter((q) => !q.done);
  return [...ready, ...next].slice(0, Math.max(limit, ready.length));
}

export function getQuestStatus(state: PlayerState, id: string): QuestStatus | null {
  const spec = specById(id);
  return spec ? status(state, spec) : null;
}

export const QUEST_COUNT = QUESTS.length;
