import { describe, it, expect } from 'vitest';
import type { Age, BuildingType, PlayerState } from '@shared/types';
import {
  AGES, AGE_ORDER, ALL_BUILDING_TYPES, BASE_WORKERS, BLESSING_VALUES, BUILDINGS,
  BUILDING_HP_MULTIPLIER, BUILDING_REFUND_RATE, DATA_CENTRE_BONUS,
  DEFENSE_DAMAGE_MULTIPLIER, LIBRARY_TECH_CAP, MARKET_BASE_RATE, MARKET_RATE_PER_LEVEL,
  MAX_BUILDING_LEVEL, MAX_TECH_LEVEL, MAX_UNIT_LEVEL, PRODUCER_BUFFER_HOURS,
  PRODUCTION_RATE_MULTIPLIER, SEARCH_BASE_COST, SECONDS_PER_CROWN, STORAGE_MULTIPLIER,
  STORAGE_OIL_SHARE, TECHS, UNITS, UNIT_LEVEL_MULTIPLIER, UPGRADE_COST_MULTIPLIER,
  nationBonus,
} from '@shared/constants';
import {
  ageIndex, armyCapacity, armySize, armySpaceUsed, attackDamageBonus, baseBuildTime,
  bestLevel, blessingCost, buildingCost, buildingLimit, buildingMaxHp, buildingRefund,
  buildTime, busyWorkers, canAfford, countBuildings, defenderDamageBonus, defenderHpBonus,
  defenseDamage, formatDuration, formatNumber, freeWorkers, grant, hourlyProduction,
  isBuildingUnlocked, isUnitUnlocked, lootBonus, marketRate, maxBuildingLevel,
  maxTechLevel, maxUnitLevel, nextAge, nodeReward, pay, producerCapacity,
  producerStored, productionBonus, productionRate, researchCost, researchTime,
  rushCost, searchCost, storageCaps, tidy, totalWorkers, trainingTime, unitDamage,
  unitHp, unitUpgradeCost, unitUpgradeTime,
} from '@shared/game/formulas';
import { fresh, give, setAge, T0, SECOND, MINUTE, HOUR } from '../helpers';

function inAge(age: Age): PlayerState {
  const state = fresh();
  setAge(state, age);
  return state;
}

describe('ages', () => {
  it('orders the ages and stops at the last one', () => {
    expect(ageIndex('stone')).toBe(0);
    expect(ageIndex('digital')).toBe(AGE_ORDER.length - 1);
    expect(nextAge('stone')).toBe('bronze');
    expect(nextAge('industrial')).toBe('modern');
    expect(nextAge('digital')).toBeNull();
  });
});

describe('tidy', () => {
  it('rounds small values to whole numbers', () => {
    expect(tidy(0)).toBe(0);
    expect(tidy(79.6)).toBe(80);
    expect(tidy(99.4)).toBe(99);
  });

  it('rounds hundreds to the nearest five', () => {
    expect(tidy(136)).toBe(135);
    expect(tidy(138)).toBe(140);
    expect(tidy(999)).toBe(1000);
  });

  it('keeps three significant digits above a thousand', () => {
    expect(tidy(1234)).toBe(1230);
    expect(tidy(12345)).toBe(12300);
    expect(tidy(123456)).toBe(123000);
    expect(tidy(1000)).toBe(1000);
  });
});

describe('building rules', () => {
  it('unlocks a building from its own age onwards', () => {
    expect(isBuildingUnlocked('farm', 'stone')).toBe(true);
    expect(isBuildingUnlocked('barracks', 'stone')).toBe(false);
    expect(isBuildingUnlocked('barracks', 'bronze')).toBe(true);
    expect(isBuildingUnlocked('barracks', 'digital')).toBe(true);
    expect(isBuildingUnlocked('dataCentre', 'modern')).toBe(false);
    expect(isBuildingUnlocked('dataCentre', 'digital')).toBe(true);
  });

  it('every building is listed as an unlock of the age it becomes available in', () => {
    for (const type of ALL_BUILDING_TYPES) {
      expect(AGES[BUILDINGS[type].availableFrom].unlocksBuildings).toContain(type);
    }
  });

  it('reads the per-age limit and never lets it shrink in a later age', () => {
    expect(buildingLimit('farm', 'stone')).toBe(BUILDINGS.farm.limits[0]);
    expect(buildingLimit('tower', 'stone')).toBe(0);
    expect(buildingLimit('townCenter', 'digital')).toBe(1);
    for (const type of ALL_BUILDING_TYPES) {
      let previous = 0;
      for (const age of AGE_ORDER) {
        const limit = buildingLimit(type, age);
        expect(limit).toBeGreaterThanOrEqual(previous);
        // Nothing can be built before it is unlocked, and something can be once it is.
        expect(limit > 0).toBe(isBuildingUnlocked(type, age));
        previous = limit;
      }
    }
  });

  it('counts buildings of one type', () => {
    const state = fresh();
    give(state, 'farm', 1, 1);
    give(state, 'farm', 5, 5);
    give(state, 'house', 9, 9);
    expect(countBuildings(state.buildings, 'farm')).toBe(2);
    expect(countBuildings(state.buildings, 'townCenter')).toBe(1);
    expect(countBuildings(state.buildings, 'castle')).toBe(0);
  });

  it('caps the level at 2 in the age a building appears, one more per age after', () => {
    expect(maxBuildingLevel('farm', 'stone')).toBe(2);
    expect(maxBuildingLevel('farm', 'bronze')).toBe(3);
    expect(maxBuildingLevel('barracks', 'bronze')).toBe(2);
    expect(maxBuildingLevel('barracks', 'classical')).toBe(4);
    expect(maxBuildingLevel('dataCentre', 'digital')).toBe(2);
    // Never below 1 (before the unlock) and never above the global maximum.
    expect(maxBuildingLevel('castle', 'stone')).toBe(1);
    expect(maxBuildingLevel('farm', 'digital')).toBe(MAX_BUILDING_LEVEL);
    expect(maxBuildingLevel('wall', 'digital')).toBe(MAX_BUILDING_LEVEL);
  });

  it('ties the Town Center level to the age', () => {
    AGE_ORDER.forEach((age, i) => expect(maxBuildingLevel('townCenter', age)).toBe(i + 1));
  });

  it('prices level 1 at the listed cost and each level about 1.7x the one before', () => {
    for (const type of ALL_BUILDING_TYPES) {
      expect(buildingCost(type, 1)).toBe(tidy(BUILDINGS[type].cost));
      expect(buildingCost(type)).toBe(buildingCost(type, 1));
    }
    for (const type of ['farm', 'tower', 'castle', 'wall'] as BuildingType[]) {
      for (let level = 2; level <= MAX_BUILDING_LEVEL; level++) {
        const cost = buildingCost(type, level);
        expect(cost).toBeGreaterThan(buildingCost(type, level - 1));
        const exact = BUILDINGS[type].cost * Math.pow(UPGRADE_COST_MULTIPLIER, level - 1);
        expect(Math.abs(cost - exact) / exact).toBeLessThan(0.03);
      }
    }
  });

  it('lengthens the build time with each level', () => {
    expect(baseBuildTime('farm', 1)).toBe(BUILDINGS.farm.buildTime);
    expect(baseBuildTime('wall', 5)).toBe(0);
    for (let level = 2; level <= MAX_BUILDING_LEVEL; level++) {
      expect(baseBuildTime('castle', level)).toBeGreaterThan(baseBuildTime('castle', level - 1));
    }
  });

  it('shortens the build time with the nation bonus and Engineering together', () => {
    const state = fresh();
    expect(buildTime(state, 'castle', 3)).toBe(baseBuildTime('castle', 3));

    state.nation = 'romans';
    const roman = nationBonus('romans', 'buildSpeed');
    expect(buildTime(state, 'castle', 3)).toBe(Math.round(baseBuildTime('castle', 3) / (1 + roman / 100)));

    state.techs.engineering = 2;
    const both = roman + 2 * TECHS.engineering.perLevel;
    expect(buildTime(state, 'castle', 3)).toBe(Math.round(baseBuildTime('castle', 3) / (1 + both / 100)));
    expect(buildTime(state, 'castle', 3)).toBeLessThan(baseBuildTime('castle', 3));
    expect(buildTime(state, 'wall', 1)).toBe(0);
  });

  it('refunds half of everything spent on a building', () => {
    expect(buildingRefund('farm', 1)).toBe(Math.floor(buildingCost('farm', 1) * BUILDING_REFUND_RATE));
    const spent = buildingCost('tower', 1) + buildingCost('tower', 2) + buildingCost('tower', 3);
    expect(buildingRefund('tower', 3)).toBe(Math.floor(spent * BUILDING_REFUND_RATE));
  });

  it('scales building HP by level and bonus; the Town Center follows the age', () => {
    expect(buildingMaxHp('farm', 1, 'stone')).toBe(BUILDINGS.farm.hp);
    expect(buildingMaxHp('farm', 3, 'stone')).toBe(Math.round(BUILDINGS.farm.hp * BUILDING_HP_MULTIPLIER ** 2));
    expect(buildingMaxHp('farm', 1, 'stone', 25)).toBe(Math.round(BUILDINGS.farm.hp * 1.25));
    // The Town Center ignores its level field.
    expect(buildingMaxHp('townCenter', 1, 'iron')).toBe(AGES.iron.townCenterHp);
    expect(buildingMaxHp('townCenter', 9, 'iron')).toBe(AGES.iron.townCenterHp);
    expect(buildingMaxHp('townCenter', 1, 'iron', 10)).toBe(Math.round(AGES.iron.townCenterHp * 1.1));
  });

  it('scales defense damage by level and bonus, and is zero for peaceful buildings', () => {
    expect(defenseDamage('farm', 5)).toBe(0);
    expect(defenseDamage('wall', 5)).toBe(0);
    expect(defenseDamage('tower', 1)).toBe(BUILDINGS.tower.defense!.damage);
    expect(defenseDamage('tower', 3)).toBeCloseTo(BUILDINGS.tower.defense!.damage * DEFENSE_DAMAGE_MULTIPLIER ** 2);
    expect(defenseDamage('tower', 1, 50)).toBeCloseTo(BUILDINGS.tower.defense!.damage * 1.5);
  });

  it('finds the best finished level of a type', () => {
    const state = fresh();
    expect(bestLevel(state, 'library')).toBe(0);
    give(state, 'library', 1, 1, 2);
    const better = give(state, 'library', 6, 6, 4);
    better.constructionEndsAt = T0 + MINUTE;
    expect(bestLevel(state, 'library')).toBe(2);
    delete better.constructionEndsAt;
    expect(bestLevel(state, 'library')).toBe(4);
  });
});

describe('workers', () => {
  it('starts with the base crew and gains one per finished house', () => {
    const state = fresh();
    expect(totalWorkers(state)).toBe(BASE_WORKERS);
    give(state, 'house', 1, 1);
    give(state, 'house', 5, 5, 4);
    expect(totalWorkers(state)).toBe(BASE_WORKERS + 2);
    const unfinished = give(state, 'house', 9, 9);
    unfinished.constructionEndsAt = T0 + MINUTE;
    expect(totalWorkers(state)).toBe(BASE_WORKERS + 2);
  });

  it('keeps a worker on every construction, upgrade and age advance', () => {
    const state = fresh();
    expect(busyWorkers(state)).toBe(0);
    give(state, 'farm', 1, 1).constructionEndsAt = T0 + MINUTE;
    expect(busyWorkers(state)).toBe(1);
    give(state, 'goldMine', 5, 5).upgradeEndsAt = T0 + MINUTE;
    expect(busyWorkers(state)).toBe(2);
    expect(freeWorkers(state)).toBe(BASE_WORKERS - 2);
    state.ageAdvance = { startedAt: T0, endsAt: T0 + MINUTE };
    expect(busyWorkers(state)).toBe(3);
    expect(freeWorkers(state)).toBe(BASE_WORKERS - 3);
  });

  it('never needs a worker for walls', () => {
    const state = fresh();
    give(state, 'wall', 1, 1).upgradeEndsAt = T0 + MINUTE;
    expect(busyWorkers(state)).toBe(0);
  });
});

describe('storage', () => {
  it('gives the Town Center its age capacity, with no oil before the Industrial Age', () => {
    for (const age of AGE_ORDER) {
      const caps = storageCaps(inAge(age));
      expect(caps.food).toBe(AGES[age].storageCap);
      expect(caps.gold).toBe(AGES[age].storageCap);
      expect(caps.oil).toBe(AGES[age].oilCap);
    }
    expect(storageCaps(inAge('enlightenment')).oil).toBe(0);
    expect(storageCaps(inAge('industrial')).oil).toBeGreaterThan(0);
  });

  it('adds each finished storehouse, growing 1.5x per level', () => {
    const state = fresh();
    const base = AGES.stone.storageCap;
    const one = BUILDINGS.storage.storage!;
    give(state, 'storage', 1, 1, 1);
    expect(storageCaps(state).food).toBe(base + one);
    give(state, 'storage', 5, 5, 3);
    expect(storageCaps(state).gold).toBe(Math.round(base + one + one * STORAGE_MULTIPLIER ** 2));
    const unfinished = give(state, 'storage', 9, 9, 1);
    unfinished.constructionEndsAt = T0 + MINUTE;
    expect(storageCaps(state).food).toBe(Math.round(base + one + one * STORAGE_MULTIPLIER ** 2));
    // Storehouses hold no oil until oil exists.
    expect(storageCaps(state).oil).toBe(0);
  });

  it('counts a share of the storehouses towards oil', () => {
    const state = inAge('industrial');
    give(state, 'storage', 1, 1, 2);
    const extra = BUILDINGS.storage.storage! * STORAGE_MULTIPLIER;
    expect(storageCaps(state).oil).toBe(Math.round(AGES.industrial.oilCap + extra * STORAGE_OIL_SHARE));
    expect(storageCaps(state).food).toBe(Math.round(AGES.industrial.storageCap + extra));
  });

  it('applies the nation storage bonus to everything', () => {
    const state = inAge('industrial');
    give(state, 'storage', 1, 1, 1);
    const plain = storageCaps(state);
    state.nation = 'egyptians';
    const mult = 1 + nationBonus('egyptians', 'storageCapacity') / 100;
    expect(mult).toBeGreaterThan(1);
    expect(storageCaps(state)).toEqual({
      food: Math.round(plain.food * mult),
      gold: Math.round(plain.gold * mult),
      oil: Math.round(plain.oil * mult),
    });
    state.nation = 'romans';
    expect(storageCaps(state)).toEqual(plain);
  });

  it('checks and pays a cost across all three resources', () => {
    const wallet = { food: 100, gold: 50, oil: 0 };
    expect(canAfford(wallet, {})).toBe(true);
    expect(canAfford(wallet, { food: 100, gold: 50 })).toBe(true);
    expect(canAfford(wallet, { food: 101 })).toBe(false);
    expect(canAfford(wallet, { gold: 51 })).toBe(false);
    expect(canAfford(wallet, { oil: 1 })).toBe(false);
    pay(wallet, { food: 30, gold: 50 });
    expect(wallet).toEqual({ food: 70, gold: 0, oil: 0 });
  });

  it('grants only what fits under the cap and says how much that was', () => {
    const state = fresh();
    const cap = storageCaps(state).food;
    state.resources = { food: cap - 50, gold: 0, oil: 0 };
    const added = grant(state, { food: 200, gold: 120.9, oil: 500 });
    expect(added).toEqual({ food: 50, gold: 120, oil: 0 });
    expect(state.resources).toEqual({ food: cap, gold: 120, oil: 0 });
    // Negative and zero amounts do nothing.
    expect(grant(state, { gold: -40, food: 0 })).toEqual({ food: 0, gold: 0, oil: 0 });
    expect(state.resources.gold).toBe(120);
  });

  it('never takes away what is already above the cap', () => {
    const state = fresh();
    const cap = storageCaps(state).gold;
    state.resources.gold = cap + 500;
    expect(grant(state, { gold: 100 }).gold).toBe(0);
    expect(state.resources.gold).toBe(cap + 500);
  });
});

describe('production', () => {
  it('makes the listed amount per hour at level 1 and 1.3x more per level', () => {
    const state = fresh();
    const farm = give(state, 'farm', 1, 1, 1);
    expect(productionRate(state, farm, T0)).toBe(BUILDINGS.farm.productionRate);
    farm.level = 3;
    expect(productionRate(state, farm, T0)).toBeCloseTo(BUILDINGS.farm.productionRate! * PRODUCTION_RATE_MULTIPLIER ** 2);
  });

  it('makes nothing while under construction, and nothing for non-producers', () => {
    const state = fresh();
    const farm = give(state, 'farm', 1, 1);
    farm.constructionEndsAt = T0 + MINUTE;
    expect(productionRate(state, farm, T0)).toBe(0);
    expect(productionRate(state, give(state, 'house', 5, 5), T0)).toBe(0);
    // An upgrade does not stop the work.
    const mine = give(state, 'goldMine', 9, 9);
    mine.upgradeEndsAt = T0 + MINUTE;
    expect(productionRate(state, mine, T0)).toBe(BUILDINGS.goldMine.productionRate);
  });

  it('adds the nation bonus', () => {
    const state = fresh();
    const farm = give(state, 'farm', 1, 1);
    state.nation = 'persians';
    const bonus = nationBonus('persians', 'resourceProduction');
    expect(bonus).toBeGreaterThan(0);
    expect(productionBonus(state, 'food', T0)).toBe(bonus);
    expect(productionRate(state, farm, T0)).toBeCloseTo(BUILDINGS.farm.productionRate! * (1 + bonus / 100));
    state.nation = 'romans';
    expect(productionBonus(state, 'food', T0)).toBe(0);
  });

  it('applies Irrigation to food only and Prospecting to gold only', () => {
    const state = fresh();
    state.techs.irrigation = 2;
    state.techs.prospecting = 3;
    expect(productionBonus(state, 'food', T0)).toBe(2 * TECHS.irrigation.perLevel);
    expect(productionBonus(state, 'gold', T0)).toBe(3 * TECHS.prospecting.perLevel);
    expect(productionBonus(state, 'oil', T0)).toBe(0);
  });

  it('adds the Harvest blessing only while it lasts, and only that blessing', () => {
    const state = fresh();
    state.blessing = { id: 'harvest', endsAt: T0 + 30 * MINUTE };
    expect(productionBonus(state, 'gold', T0)).toBe(BLESSING_VALUES.harvest);
    expect(productionBonus(state, 'gold', T0 + 30 * MINUTE)).toBe(0);
    state.blessing = { id: 'valor', endsAt: T0 + 30 * MINUTE };
    expect(productionBonus(state, 'gold', T0)).toBe(0);
  });

  it('adds 10% per Data Centre level to every resource', () => {
    const state = inAge('digital');
    give(state, 'dataCentre', 1, 1, 2);
    for (const resource of ['food', 'gold', 'oil'] as const) {
      expect(productionBonus(state, resource, T0)).toBe(2 * DATA_CENTRE_BONUS);
    }
  });

  it('sums all bonuses before applying them', () => {
    const state = inAge('digital');
    state.nation = 'greeks';
    state.techs.irrigation = 1;
    state.blessing = { id: 'harvest', endsAt: T0 + HOUR };
    give(state, 'dataCentre', 1, 1, 1);
    const farm = give(state, 'farm', 6, 6, 2);
    const total =
      nationBonus('greeks', 'resourceProduction') + TECHS.irrigation.perLevel +
      BLESSING_VALUES.harvest + DATA_CENTRE_BONUS;
    expect(productionBonus(state, 'food', T0)).toBe(total);
    expect(productionRate(state, farm, T0)).toBeCloseTo(
      BUILDINGS.farm.productionRate! * PRODUCTION_RATE_MULTIPLIER * (1 + total / 100)
    );
  });

  it('fills a producer over time and stops at its capacity', () => {
    const state = fresh();
    const farm = give(state, 'farm', 1, 1);
    farm.lastCollectedAt = T0;
    const rate = BUILDINGS.farm.productionRate!;
    const capacity = producerCapacity(farm);
    expect(capacity).toBe(Math.round(rate * PRODUCER_BUFFER_HOURS));

    expect(producerStored(state, farm, T0)).toBe(0);
    expect(producerStored(state, farm, T0 - HOUR)).toBe(0);
    expect(producerStored(state, farm, T0 + 6 * MINUTE)).toBe(Math.floor(rate / 10));
    expect(producerStored(state, farm, T0 + 10 * MINUTE)).toBe(Math.floor(rate / 6));
    expect(producerStored(state, farm, T0 + PRODUCER_BUFFER_HOURS * HOUR + SECOND)).toBe(capacity);
    expect(producerStored(state, farm, T0 + 5 * HOUR)).toBe(capacity);
  });

  it('holds more at a higher level, and bonuses fill it faster without enlarging it', () => {
    const state = fresh();
    const farm = give(state, 'farm', 1, 1, 2);
    farm.lastCollectedAt = T0;
    const capacity = producerCapacity(farm);
    expect(capacity).toBe(Math.round(BUILDINGS.farm.productionRate! * PRODUCTION_RATE_MULTIPLIER * PRODUCER_BUFFER_HOURS));

    const slow = producerStored(state, farm, T0 + 10 * MINUTE);
    state.nation = 'persians';
    const fast = producerStored(state, farm, T0 + 10 * MINUTE);
    expect(fast).toBeGreaterThan(slow);
    expect(producerCapacity(farm)).toBe(capacity);
    expect(producerStored(state, farm, T0 + 5 * HOUR)).toBe(capacity);
  });

  it('stores nothing in a producer that has no collection clock yet', () => {
    const state = fresh();
    const farm = give(state, 'farm', 1, 1);
    expect(producerStored(state, farm, T0 + HOUR)).toBe(0);
    expect(producerCapacity(give(state, 'house', 5, 5))).toBe(0);
  });

  it('totals the hourly production per resource', () => {
    const state = inAge('industrial');
    give(state, 'farm', 1, 1, 1);
    give(state, 'farm', 5, 5, 2);
    give(state, 'goldMine', 9, 9, 1);
    give(state, 'oilWell', 13, 1, 1);
    give(state, 'farm', 25, 25).constructionEndsAt = T0 + MINUTE;
    expect(hourlyProduction(state, T0)).toEqual({
      food: Math.round(BUILDINGS.farm.productionRate! * (1 + PRODUCTION_RATE_MULTIPLIER)),
      gold: BUILDINGS.goldMine.productionRate,
      oil: BUILDINGS.oilWell.productionRate,
    });
  });

  it('pays more for wild nodes in later ages', () => {
    let previous = 0;
    for (const age of AGE_ORDER) {
      expect(nodeReward(age)).toBeGreaterThan(previous);
      previous = nodeReward(age);
    }
  });
});

describe('timers and crowns', () => {
  it('charges one crown per started 15 seconds, at least one', () => {
    expect(rushCost(0)).toBe(0);
    expect(rushCost(-5000)).toBe(0);
    expect(rushCost(1)).toBe(1);
    expect(rushCost(SECONDS_PER_CROWN * SECOND)).toBe(1);
    expect(rushCost(SECONDS_PER_CROWN * SECOND + 1)).toBe(2);
    expect(rushCost(10 * SECONDS_PER_CROWN * SECOND)).toBe(10);
    expect(rushCost(HOUR)).toBe(Math.ceil(3600 / SECONDS_PER_CROWN));
  });
});

describe('technology', () => {
  it('needs a Library, follows its level up to 3, and a University beyond', () => {
    const state = inAge('digital');
    expect(maxTechLevel(state)).toBe(0);

    const library = give(state, 'library', 1, 1, 1);
    expect(maxTechLevel(state)).toBe(1);
    library.level = 2;
    expect(maxTechLevel(state)).toBe(2);
    library.level = 3;
    expect(maxTechLevel(state)).toBe(LIBRARY_TECH_CAP);
    library.level = 8;
    expect(maxTechLevel(state)).toBe(LIBRARY_TECH_CAP);

    give(state, 'university', 6, 6, 1);
    expect(maxTechLevel(state)).toBe(MAX_TECH_LEVEL);
    // The University does not replace Library levels.
    library.level = 2;
    expect(maxTechLevel(state)).toBe(2);
  });

  it('ignores a University without a Library, and unfinished buildings', () => {
    const state = inAge('digital');
    give(state, 'university', 6, 6, 1);
    expect(maxTechLevel(state)).toBe(0);
    const library = give(state, 'library', 1, 1, 3);
    library.constructionEndsAt = T0 + MINUTE;
    expect(maxTechLevel(state)).toBe(0);
  });

  it('doubles the research price and stretches the time with each level', () => {
    for (let level = 1; level <= MAX_TECH_LEVEL; level++) {
      const cost = researchCost(level);
      expect(cost.food).toBe(cost.gold);
      expect(cost.oil).toBeUndefined();
      if (level > 1) {
        expect(cost.food!).toBeGreaterThan(researchCost(level - 1).food!);
        expect(researchTime(level)).toBeGreaterThan(researchTime(level - 1));
      }
    }
    expect(researchCost(2).food).toBe(2 * researchCost(1).food!);
  });

  it('prices blessings higher in later ages', () => {
    let previous = 0;
    for (const age of AGE_ORDER) {
      expect(blessingCost(age)).toBeGreaterThan(previous);
      previous = blessingCost(age);
    }
  });

  it('improves the market rate per level, never past 1:1', () => {
    const state = inAge('digital');
    expect(marketRate(state)).toBe(0);
    const market = give(state, 'market', 1, 1, 1);
    expect(marketRate(state)).toBeCloseTo(MARKET_BASE_RATE + MARKET_RATE_PER_LEVEL);
    market.level = 4;
    expect(marketRate(state)).toBeCloseTo(MARKET_BASE_RATE + 4 * MARKET_RATE_PER_LEVEL);
    market.level = 10;
    expect(marketRate(state)).toBeLessThanOrEqual(1);
    market.constructionEndsAt = T0 + MINUTE;
    expect(marketRate(state)).toBe(0);
  });
});

describe('army', () => {
  it('adds up the space of every finished military building', () => {
    const state = inAge('digital');
    expect(armyCapacity(state)).toBe(0);
    const [base, perLevel] = BUILDINGS.barracks.armyCapacity!;
    give(state, 'barracks', 1, 1, 1);
    expect(armyCapacity(state)).toBe(base + perLevel);
    give(state, 'barracks', 6, 6, 3);
    expect(armyCapacity(state)).toBe(2 * base + 4 * perLevel);
    const [sBase, sPer] = BUILDINGS.stable.armyCapacity!;
    give(state, 'stable', 11, 11, 2);
    expect(armyCapacity(state)).toBe(2 * base + 4 * perLevel + sBase + 2 * sPer);
    give(state, 'castle', 20, 1, 1).constructionEndsAt = T0 + MINUTE;
    expect(armyCapacity(state)).toBe(2 * base + 4 * perLevel + sBase + 2 * sPer);
  });

  it('adds Logistics as flat space', () => {
    const state = inAge('classical');
    give(state, 'barracks', 1, 1, 1);
    const before = armyCapacity(state);
    state.techs.logistics = 3;
    expect(armyCapacity(state)).toBe(before + 3 * TECHS.logistics.perLevel);
  });

  it('counts troops by their size, including the ones still in training', () => {
    const state = fresh();
    expect(armySpaceUsed(state)).toBe(0);
    state.army.warrior = 3;
    state.army.cavalry = 2;
    state.army.tank = 1;
    const standing = 3 * UNITS.warrior.space + 2 * UNITS.cavalry.space + UNITS.tank.space;
    expect(armySpaceUsed(state)).toBe(standing);
    expect(armySize(state)).toBe(6);
    state.training.push({ id: 'j1', buildingId: 'b', unit: 'catapult', startsAt: T0, endsAt: T0 + MINUTE });
    expect(armySpaceUsed(state)).toBe(standing + UNITS.catapult.space);
    // Troops in training cannot fight yet.
    expect(armySize(state)).toBe(6);
  });

  it('unlocks a unit when its building reaches the needed level', () => {
    const state = inAge('classical');
    expect(isUnitUnlocked(state, 'warrior')).toBe(false);
    const barracks = give(state, 'barracks', 1, 1, 1);
    expect(isUnitUnlocked(state, 'warrior')).toBe(true);
    expect(isUnitUnlocked(state, 'archer')).toBe(false);
    barracks.level = UNITS.archer.requiresLevel;
    expect(isUnitUnlocked(state, 'archer')).toBe(true);
    expect(isUnitUnlocked(state, 'cavalry')).toBe(false);
    give(state, 'stable', 6, 6, 1);
    expect(isUnitUnlocked(state, 'cavalry')).toBe(true);
  });

  it('trains faster with the nation bonus, never under a second', () => {
    const state = fresh();
    expect(trainingTime(state, 'catapult')).toBe(UNITS.catapult.trainingTime);
    state.nation = 'japanese';
    const bonus = nationBonus('japanese', 'unitTraining');
    expect(trainingTime(state, 'catapult')).toBe(Math.round(UNITS.catapult.trainingTime / (1 + bonus / 100)));
    expect(trainingTime(state, 'catapult')).toBeLessThan(UNITS.catapult.trainingTime);
    expect(trainingTime(state, 'warrior')).toBeGreaterThanOrEqual(1);
  });

  it('makes units 15% stronger per level', () => {
    expect(unitHp('warrior', 1)).toBe(UNITS.warrior.hp);
    expect(unitHp('warrior', 3)).toBe(Math.round(UNITS.warrior.hp * UNIT_LEVEL_MULTIPLIER ** 2));
    expect(unitDamage('archer', 1)).toBe(UNITS.archer.damage);
    expect(unitDamage('archer', 2)).toBeCloseTo(UNITS.archer.damage * UNIT_LEVEL_MULTIPLIER);
    expect(unitDamage('archer', 2, 20)).toBeCloseTo(UNITS.archer.damage * UNIT_LEVEL_MULTIPLIER * 1.2);
  });

  it('caps unit levels one above the Blacksmith, up to the maximum', () => {
    const state = inAge('digital');
    expect(maxUnitLevel(state)).toBe(1);
    const smith = give(state, 'blacksmith', 1, 1, 1);
    expect(maxUnitLevel(state)).toBe(2);
    smith.level = 4;
    expect(maxUnitLevel(state)).toBe(5);
    smith.level = 10;
    expect(maxUnitLevel(state)).toBe(MAX_UNIT_LEVEL);
    smith.constructionEndsAt = T0 + MINUTE;
    expect(maxUnitLevel(state)).toBe(1);
  });

  it('prices unit upgrades from the unit cost, rising per level', () => {
    const first = unitUpgradeCost('warrior', 2);
    expect(first.food).toBeGreaterThan(0);
    expect(first.gold).toBeGreaterThan(0);
    expect(first.gold!).toBeLessThan(first.food!);
    expect(unitUpgradeCost('tank', 2).food!).toBeGreaterThan(first.food!);
    for (let level = 3; level <= MAX_UNIT_LEVEL; level++) {
      expect(unitUpgradeCost('warrior', level).food!).toBeGreaterThan(unitUpgradeCost('warrior', level - 1).food!);
      expect(unitUpgradeTime(level)).toBeGreaterThan(unitUpgradeTime(level - 1));
    }
  });

  it('doubles the price of a raid search every age', () => {
    expect(searchCost('stone')).toBe(SEARCH_BASE_COST);
    AGE_ORDER.forEach((age, i) => {
      expect(searchCost(age)).toBe(SEARCH_BASE_COST * 2 ** i);
    });
  });
});

describe('battle bonuses', () => {
  it('adds nation, Tactics and Valor for the attacker', () => {
    const state = fresh();
    expect(attackDamageBonus(state, T0)).toBe(0);
    state.nation = 'japanese';
    state.techs.tactics = 2;
    state.blessing = { id: 'valor', endsAt: T0 + MINUTE };
    const nation = nationBonus('japanese', 'combatDamage');
    expect(attackDamageBonus(state, T0)).toBe(nation + 2 * TECHS.tactics.perLevel + BLESSING_VALUES.valor);
    expect(attackDamageBonus(state, T0 + MINUTE)).toBe(nation + 2 * TECHS.tactics.perLevel);
  });

  it('adds nation and Plunder to loot', () => {
    const state = fresh();
    expect(lootBonus(state)).toBe(0);
    state.nation = 'vikings';
    state.techs.plunder = 3;
    expect(lootBonus(state)).toBe(nationBonus('vikings', 'lootBonus') + 3 * TECHS.plunder.perLevel);
  });

  it('adds nation, Masonry and Aegis to the defender HP; Ballistics and Aegis to its guns', () => {
    const state = fresh();
    state.nation = 'british';
    state.techs.masonry = 1;
    state.techs.ballistics = 2;
    const hp = nationBonus('british', 'buildingHp') + TECHS.masonry.perLevel;
    const guns = 2 * TECHS.ballistics.perLevel;
    expect(defenderHpBonus(state, T0)).toBe(hp);
    expect(defenderDamageBonus(state, T0)).toBe(guns);
    state.blessing = { id: 'aegis', endsAt: T0 + MINUTE };
    expect(defenderHpBonus(state, T0)).toBe(hp + BLESSING_VALUES.aegis);
    expect(defenderDamageBonus(state, T0)).toBe(guns + BLESSING_VALUES.aegis);
    expect(defenderHpBonus(state, T0 + MINUTE)).toBe(hp);
  });
});

describe('formatting', () => {
  it('formats durations', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(-3)).toBe('0s');
    expect(formatDuration(8.2)).toBe('9s');
    expect(formatDuration(75)).toBe('1m 15s');
    expect(formatDuration(3600)).toBe('1h 00m');
    expect(formatDuration(3725)).toBe('1h 02m');
  });

  it('formats numbers', () => {
    expect(formatNumber(950.9)).toBe('950');
    expect(formatNumber(9999)).toBe('9,999');
    expect(formatNumber(12345)).toBe('12.3k');
    expect(formatNumber(250000)).toBe('250k');
    expect(formatNumber(1500000)).toBe('1.50M');
  });
});
