import { describe, expect, it } from 'vitest';
import type { Age, BuildingData, BuildingType, CampaignMission } from '@shared/types';
import { AGE_ORDER, ALL_BUILDING_TYPES, BUILDINGS, GRID_SIZE, NATIONS } from '@shared/constants';
import {
  CAMPAIGN, baseLoot, generateBase, generateBot, getMission, isMissionUnlocked, missionBase,
} from '@shared/game/bases';
import { createBattle, deployError } from '@shared/game/battle';
import { ageIndex, buildingLimit, isBuildingUnlocked, maxBuildingLevel } from '@shared/game/formulas';
import { withinSpacing } from '@shared/placement';
import { makeSetup } from '../helpers';

function count(buildings: BuildingData[], type: BuildingType): number {
  return buildings.filter((b) => b.type === type).length;
}

/** Everything a generated base must satisfy to be a base a player could have built. */
function expectLegalBase(buildings: BuildingData[], age: Age, label: string): void {
  const taken = new Set<number>();
  const ids = new Set<string>();

  for (const b of buildings) {
    const def = BUILDINGS[b.type];
    expect(def, `${label}: unknown type ${b.type}`).toBeDefined();
    expect(ids.has(b.id), `${label}: duplicate id ${b.id}`).toBe(false);
    ids.add(b.id);

    expect(Number.isInteger(b.row) && Number.isInteger(b.col), `${label}: ${b.id} off the grid lines`).toBe(true);
    expect(b.row >= 0 && b.col >= 0, `${label}: ${b.id} out of the grid`).toBe(true);
    expect(b.row + def.height <= GRID_SIZE && b.col + def.width <= GRID_SIZE, `${label}: ${b.id} out of the grid`).toBe(true);

    for (let r = b.row; r < b.row + def.height; r++) {
      for (let c = b.col; c < b.col + def.width; c++) {
        const cell = r * GRID_SIZE + c;
        expect(taken.has(cell), `${label}: ${b.id} overlaps at ${r},${c}`).toBe(false);
        taken.add(cell);
      }
    }

    expect(isBuildingUnlocked(b.type, age), `${label}: ${b.type} is not unlocked in ${age}`).toBe(true);
    expect(Number.isInteger(b.level), `${label}: ${b.id} level`).toBe(true);
    expect(b.level, `${label}: ${b.id} level`).toBeGreaterThanOrEqual(1);
    expect(b.level, `${label}: ${b.id} level`).toBeLessThanOrEqual(maxBuildingLevel(b.type, age));
    expect(b.constructionEndsAt, `${label}: ${b.id} is unfinished`).toBeUndefined();
    expect(b.upgradeEndsAt, `${label}: ${b.id} is upgrading`).toBeUndefined();
  }

  for (const type of ALL_BUILDING_TYPES) {
    expect(count(buildings, type), `${label}: too many ${type}`).toBeLessThanOrEqual(buildingLimit(type, age));
  }
  expect(count(buildings, 'townCenter'), `${label}: Town Centers`).toBe(1);
  const tc = buildings.find((b) => b.type === 'townCenter')!;
  expect(tc.level, `${label}: Town Center level`).toBe(ageIndex(age) + 1);

  const solid = buildings.filter((b) => b.type !== 'wall');
  for (let i = 0; i < solid.length; i++) {
    for (let j = 0; j < solid.length; j++) {
      if (i === j) continue;
      const a = solid[i];
      expect(withinSpacing(a.type, a.row, a.col, solid[j]), `${label}: ${a.id} touches ${solid[j].id}`).toBe(false);
    }
  }
}

/** 50 rivals spread over every age and a range of medals. */
function botCases(): Array<{ seed: number; age: Age; medals: number }> {
  const cases = [];
  for (let i = 0; i < 50; i++) {
    cases.push({
      seed: (i * 2654435761 + 97) >>> 0,
      age: AGE_ORDER[i % AGE_ORDER.length],
      medals: i * 37,
    });
  }
  return cases;
}

describe('campaign bases', () => {
  it.each(CAMPAIGN.map((m) => [m.id, m] as [string, CampaignMission]))('%s is a legal base', (_id, mission) => {
    expectLegalBase(missionBase(mission), mission.age, `${mission.id} ${mission.name}`);
  });

  it.each(CAMPAIGN.map((m) => [m.id, m] as [string, CampaignMission]))('%s can be attacked', (_id, mission) => {
    const setup = makeSetup({
      buildings: missionBase(mission),
      age: mission.age,
      loot: mission.loot,
      army: { warrior: 1 },
      kind: 'campaign',
    });
    const sim = createBattle(setup);
    expect(sim.targetCount).toBeGreaterThan(0);
    expect(sim.buildings).toHaveLength(setup.defender.buildings.length);
    expect(sim.buildings.filter((b) => b.type === 'townCenter')).toHaveLength(1);
    // There is always room to land troops at the edge of the map.
    expect(deployError(sim, 'warrior', GRID_SIZE + 2, GRID_SIZE / 2)).toBeNull();
    expect(deployError(sim, 'warrior', -2, -2)).toBeNull();
    // Every bit of the promised loot sits in some building.
    for (const key of ['food', 'gold', 'oil'] as const) {
      expect(sim.buildings.reduce((sum, b) => sum + b.loot[key], 0)).toBe(mission.loot[key]);
    }
  });

  it('is the same base every time', () => {
    for (const mission of CAMPAIGN) {
      expect(missionBase(mission)).toEqual(missionBase(mission));
    }
  });

  it('gives every mission its own layout', () => {
    const layouts = new Set(CAMPAIGN.map((m) => JSON.stringify(missionBase(m))));
    expect(layouts.size).toBe(CAMPAIGN.length);
  });

  it('gets harder: later missions are never from an earlier age', () => {
    for (let i = 1; i < CAMPAIGN.length; i++) {
      expect(ageIndex(CAMPAIGN[i].age)).toBeGreaterThanOrEqual(ageIndex(CAMPAIGN[i - 1].age));
    }
    expect(CAMPAIGN[0].age).toBe('stone');
    expect(CAMPAIGN[CAMPAIGN.length - 1].age).toBe(AGE_ORDER[AGE_ORDER.length - 1]);
  });

  it('describes every mission', () => {
    const ids = new Set(CAMPAIGN.map((m) => m.id));
    const seeds = new Set(CAMPAIGN.map((m) => m.seed));
    expect(ids.size).toBe(CAMPAIGN.length);
    expect(seeds.size).toBe(CAMPAIGN.length);
    for (const m of CAMPAIGN) {
      expect(m.name.length).toBeGreaterThan(0);
      expect(m.blurb.length).toBeGreaterThan(0);
      expect(m.crowns).toBeGreaterThan(0);
      expect(m.strength).toBeGreaterThanOrEqual(0);
      expect(m.strength).toBeLessThanOrEqual(1);
      expect(m.loot.food).toBeGreaterThan(0);
      expect(m.loot.gold).toBeGreaterThan(0);
      expect(m.loot.oil > 0).toBe(ageIndex(m.age) >= ageIndex('industrial'));
      expect(getMission(m.id)).toBe(m);
    }
    expect(getMission('m0')).toBeUndefined();
    expect(getMission('constructor')).toBeUndefined();
  });

  it('unlocks missions one after another', () => {
    const progress: Record<string, number> = {};
    expect(isMissionUnlocked(progress, CAMPAIGN[0].id)).toBe(true);
    for (let i = 1; i < CAMPAIGN.length; i++) {
      expect(isMissionUnlocked(progress, CAMPAIGN[i].id), `${CAMPAIGN[i].id} before`).toBe(false);
      // A failed attempt on the previous mission is not enough.
      progress[CAMPAIGN[i - 1].id] = 0;
      expect(isMissionUnlocked(progress, CAMPAIGN[i].id), `${CAMPAIGN[i].id} after a loss`).toBe(false);
      progress[CAMPAIGN[i - 1].id] = 1;
      expect(isMissionUnlocked(progress, CAMPAIGN[i].id), `${CAMPAIGN[i].id} after a win`).toBe(true);
      if (i + 1 < CAMPAIGN.length) {
        expect(isMissionUnlocked(progress, CAMPAIGN[i + 1].id), `${CAMPAIGN[i + 1].id} too early`).toBe(false);
      }
    }
    expect(isMissionUnlocked(progress, 'nope')).toBe(false);
  });

  it('does not let a later win open an earlier gap', () => {
    // Stars on m3 without m1 do not unlock m2.
    expect(isMissionUnlocked({ [CAMPAIGN[2].id]: 3 }, CAMPAIGN[1].id)).toBe(false);
  });
});

describe('rival bots', () => {
  const cases = botCases();

  it('covers every age', () => {
    expect(cases).toHaveLength(50);
    expect(new Set(cases.map((c) => c.age)).size).toBe(AGE_ORDER.length);
  });

  it.each(cases.map((c) => [`${c.age} #${c.seed}`, c] as [string, (typeof cases)[number]]))(
    '%s has a legal base',
    (_label, { seed, age, medals }) => {
      const bot = generateBot(seed, age, medals);
      expectLegalBase(bot.buildings, bot.age, `bot ${seed} (${bot.age})`);
    }
  );

  it('are close to the player in age and medals', () => {
    for (const { seed, age, medals } of cases) {
      const bot = generateBot(seed, age, medals);
      expect(Math.abs(ageIndex(bot.age) - ageIndex(age)), `bot ${seed} age`).toBeLessThanOrEqual(1);
      expect(AGE_ORDER).toContain(bot.age);
      expect(bot.medals).toBeGreaterThanOrEqual(0);
      expect(Number.isInteger(bot.medals)).toBe(true);
      expect(Math.abs(bot.medals - medals), `bot ${seed} medals`).toBeLessThanOrEqual(40);
    }
  });

  it('have a name, a nation, an id and something to take', () => {
    for (const { seed, age, medals } of cases) {
      const bot = generateBot(seed, age, medals);
      expect(bot.id).toBe(`bot_${seed.toString(36)}`);
      expect(bot.name.trim().split(' ').length).toBeGreaterThanOrEqual(2);
      expect(Object.keys(NATIONS)).toContain(bot.nation);
      expect(bot.loot.food).toBeGreaterThan(0);
      expect(bot.loot.gold).toBeGreaterThan(0);
      expect(bot.loot.oil > 0).toBe(ageIndex(bot.age) >= ageIndex('industrial'));
      for (const value of Object.values(bot.loot)) expect(Number.isInteger(value)).toBe(true);
    }
  });

  it('are the same for the same seed', () => {
    for (const { seed, age, medals } of cases.slice(0, 12)) {
      expect(generateBot(seed, age, medals)).toEqual(generateBot(seed, age, medals));
    }
  });

  it('differ from seed to seed', () => {
    const layouts = new Set<string>();
    const names = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const bot = generateBot(seed, 'classical', 200);
      layouts.add(JSON.stringify(bot.buildings));
      names.add(bot.name);
    }
    expect(layouts.size).toBe(40);
    expect(names.size).toBeGreaterThan(20);
  });

  it('never go below the first age or above the last', () => {
    for (let seed = 1; seed <= 60; seed++) {
      expect(ageIndex(generateBot(seed, 'stone', 0).age)).toBeLessThanOrEqual(1);
      expect(ageIndex(generateBot(seed, 'digital', 0).age)).toBeGreaterThanOrEqual(AGE_ORDER.length - 2);
    }
  });

  it('never have negative medals next to a new player', () => {
    for (let seed = 1; seed <= 60; seed++) {
      expect(generateBot(seed, 'stone', 0).medals).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('generateBase', () => {
  it('is deterministic for a seed and changes with it', () => {
    const a = generateBase({ age: 'medieval', strength: 0.7, seed: 4242 });
    const b = generateBase({ age: 'medieval', strength: 0.7, seed: 4242 });
    const c = generateBase({ age: 'medieval', strength: 0.7, seed: 4243 });
    expect(a).toEqual(b);
    expect(JSON.stringify(c)).not.toBe(JSON.stringify(a));
  });

  it.each(AGE_ORDER.map((age) => [age] as [Age]))('is legal at every strength in the %s age', (age) => {
    for (const strength of [0, 0.2, 0.5, 0.8, 1]) {
      expectLegalBase(generateBase({ age, strength, seed: 1000 + ageIndex(age) }), age, `${age} @${strength}`);
    }
  });

  it('gives the weakest camp something to raid but no walls', () => {
    for (const age of AGE_ORDER) {
      const base = generateBase({ age, strength: 0, seed: 5 });
      expect(count(base, 'townCenter')).toBe(1);
      expect(count(base, 'farm')).toBeGreaterThanOrEqual(1);
      expect(count(base, 'house')).toBeGreaterThanOrEqual(1);
      expect(count(base, 'wall')).toBe(0);
      expect(base.filter((b) => b.type !== 'townCenter').every((b) => b.level === 1)).toBe(true);
    }
  });

  it('builds more, and higher, as strength grows', () => {
    for (const age of ['bronze', 'classical', 'industrial', 'digital'] as Age[]) {
      const weak = generateBase({ age, strength: 0.1, seed: 77 });
      const strong = generateBase({ age, strength: 1, seed: 77 });
      const levels = (base: BuildingData[]): number => base.reduce((sum, b) => sum + b.level, 0);
      expect(strong.length).toBeGreaterThan(weak.length);
      expect(levels(strong)).toBeGreaterThan(levels(weak));
      expect(count(strong, 'wall')).toBeGreaterThan(0);
      expect(count(strong, 'tower')).toBeGreaterThan(count(weak, 'tower'));
    }
  });

  it('puts a full-strength base at the top level its age allows', () => {
    const base = generateBase({ age: 'iron', strength: 1, seed: 9 });
    const towers = base.filter((b) => b.type === 'tower');
    expect(towers.length).toBeGreaterThan(0);
    for (const tower of towers) {
      expect(tower.level).toBeGreaterThan(1);
      expect(tower.level).toBeLessThanOrEqual(maxBuildingLevel('tower', 'iron'));
    }
    expect(Math.max(...towers.map((t) => t.level))).toBe(maxBuildingLevel('tower', 'iron'));
  });

  it('treats strength outside 0..1 as the nearest limit', () => {
    expect(generateBase({ age: 'iron', strength: 7, seed: 3 })).toEqual(generateBase({ age: 'iron', strength: 1, seed: 3 }));
    expect(generateBase({ age: 'iron', strength: -2, seed: 3 })).toEqual(generateBase({ age: 'iron', strength: 0, seed: 3 }));
  });

  it('keeps the Town Center in the middle of the map', () => {
    const tc = generateBase({ age: 'stone', strength: 0.5, seed: 1 }).find((b) => b.type === 'townCenter')!;
    const mid = GRID_SIZE / 2;
    expect(Math.abs(tc.row + BUILDINGS.townCenter.height / 2 - mid)).toBeLessThanOrEqual(2);
    expect(Math.abs(tc.col + BUILDINGS.townCenter.width / 2 - mid)).toBeLessThanOrEqual(2);
  });

  it('never uses a building its age has not unlocked', () => {
    const stone = generateBase({ age: 'stone', strength: 1, seed: 11 });
    expect(count(stone, 'tower')).toBe(0);
    expect(count(stone, 'barracks')).toBe(0);
    const medieval = generateBase({ age: 'medieval', strength: 1, seed: 11 });
    expect(count(medieval, 'castle')).toBe(1);
    expect(count(medieval, 'oilWell')).toBe(0);
    expect(count(medieval, 'university')).toBe(0);
  });
});

describe('baseLoot', () => {
  it('has oil only from the industrial age', () => {
    for (const age of AGE_ORDER) {
      const loot = baseLoot(age);
      expect(loot.oil > 0, age).toBe(ageIndex(age) >= ageIndex('industrial'));
      expect(loot.food).toBe(loot.gold);
      expect(loot.food).toBeGreaterThan(0);
    }
  });

  it('grows with every age and with the factor', () => {
    for (let i = 1; i < AGE_ORDER.length; i++) {
      expect(baseLoot(AGE_ORDER[i]).food).toBeGreaterThan(baseLoot(AGE_ORDER[i - 1]).food);
    }
    expect(baseLoot('iron', 2).food).toBeGreaterThan(baseLoot('iron', 1).food);
    expect(baseLoot('modern', 2).oil).toBeGreaterThan(baseLoot('modern', 1).oil);
    expect(baseLoot('iron', 0)).toEqual({ food: 0, gold: 0, oil: 0 });
  });
});
