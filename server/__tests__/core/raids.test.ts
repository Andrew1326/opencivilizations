import { describe, expect, it } from 'vitest';
import type { BattleResult, BattleSetup, PlayerState, Resources } from '@shared/types';
import {
  BATTLE_LOG_LIMIT, BLESSING_VALUES, LOOT_PERCENTAGE, MEDALS_BY_STARS, REPLAY_LIMIT,
  SHIELD_HOURS_BY_STARS, TECHS, emptyArmy, nationBonus,
} from '@shared/constants';
import { CAMPAIGN, generateBot, getMission, missionBase } from '@shared/game/bases';
import { simulateBattle } from '@shared/game/battle';
import { producerStored, storageCaps } from '@shared/game/formulas';
import {
  applyAbandonedRaid, applyBattleOutcome, applyDefenseOutcome, battleBlocker,
  createMissionBattle, createRaid, lootableFrom, makeAttacker, makeBotDefender,
  makePlayerDefender,
} from '@shared/game/raids';
import { cloneState } from '@shared/game/state';
import { HOUR, MINUTE, T0, drop, fresh, give, settled } from '../helpers';

const NOTHING: Resources = { food: 0, gold: 0, oil: 0 };

function resultWith(partial: Partial<BattleResult> = {}): BattleResult {
  return {
    battleId: 'battle',
    stars: 0,
    destruction: 0,
    loot: { ...NOTHING },
    taken: { ...NOTHING },
    deployed: emptyArmy(),
    losses: emptyArmy(),
    ticks: 200,
    townCenterDestroyed: false,
    ...partial,
  };
}

/** A player ready to fight: named, with a few warriors. */
function fighter(id = 'attacker'): PlayerState {
  const state = settled('persians', id);
  state.army.warrior = 10;
  return state;
}

function botRaid(state: PlayerState, seed = 5): BattleSetup {
  return createRaid(state, makeBotDefender(generateBot(seed, state.age, state.medals)), seed, T0);
}

function mission(state: PlayerState, id: string): BattleSetup {
  const setup = createMissionBattle(state, id, T0);
  if (typeof setup === 'string') throw new Error(setup);
  return setup;
}

describe('battleBlocker', () => {
  it('asks for a nation first', () => {
    const state = fresh();
    state.army.warrior = 5;
    expect(battleBlocker(state)).toMatch(/nation/i);
  });

  it('asks for troops', () => {
    const state = settled();
    expect(battleBlocker(state)).toMatch(/troops/i);
  });

  it('does not count troops that are still training', () => {
    const state = settled();
    state.training.push({ id: 'job_1', buildingId: 'x', unit: 'warrior', startsAt: T0, endsAt: T0 + 6000 });
    expect(battleBlocker(state)).not.toBeNull();
  });

  it('lets a named player with an army through', () => {
    expect(battleBlocker(fighter())).toBeNull();
    const state = settled();
    state.army.archer = 1;
    expect(battleBlocker(state)).toBeNull();
  });
});

describe('makeAttacker', () => {
  it('takes a copy of the army and unit levels', () => {
    const state = fighter();
    state.unitLevels.warrior = 3;
    const attacker = makeAttacker(state, T0);
    expect(attacker).toMatchObject({ id: state.id, name: state.name, nation: state.nation });
    expect(attacker.army).toEqual(state.army);
    expect(attacker.unitLevels).toEqual(state.unitLevels);

    state.army.warrior = 0;
    state.unitLevels.warrior = 8;
    expect(attacker.army.warrior).toBe(10);
    expect(attacker.unitLevels.warrior).toBe(3);
  });

  it('adds up nation, technology and blessing bonuses', () => {
    const state = settled('japanese');
    state.techs = { tactics: 2, plunder: 3 };
    state.blessing = { id: 'valor', endsAt: T0 + MINUTE };
    const attacker = makeAttacker(state, T0);
    expect(attacker.damageBonus).toBe(
      nationBonus('japanese', 'combatDamage') + 2 * TECHS.tactics.perLevel + BLESSING_VALUES.valor
    );
    expect(attacker.lootBonus).toBe(3 * TECHS.plunder.perLevel);

    const viking = settled('vikings');
    expect(makeAttacker(viking, T0).lootBonus).toBe(nationBonus('vikings', 'lootBonus'));
    expect(makeAttacker(viking, T0).lootBonus).toBeGreaterThan(0);
  });

  it('ignores a blessing that has run out or is of another kind', () => {
    const state = settled('persians');
    state.blessing = { id: 'valor', endsAt: T0 };
    expect(makeAttacker(state, T0).damageBonus).toBe(0);
    state.blessing = { id: 'harvest', endsAt: T0 + HOUR };
    expect(makeAttacker(state, T0).damageBonus).toBe(0);
  });
});

describe('lootableFrom', () => {
  it('is a fifth of what is stored', () => {
    const state = settled();
    state.resources = { food: 501, gold: 799, oil: 44 };
    expect(lootableFrom(state, T0)).toEqual({
      food: Math.floor(501 * LOOT_PERCENTAGE),
      gold: Math.floor(799 * LOOT_PERCENTAGE),
      oil: Math.floor(44 * LOOT_PERCENTAGE),
    });
    // Looking does not take anything.
    expect(state.resources).toEqual({ food: 501, gold: 799, oil: 44 });
  });

  it('adds half of what waits uncollected in farms and mines', () => {
    const state = settled();
    state.resources = { food: 500, gold: 700, oil: 0 };
    const farm = give(state, 'farm', 2, 2);
    farm.lastCollectedAt = T0 - 10 * MINUTE;
    const mine = give(state, 'goldMine', 2, 6, 2);
    mine.lastCollectedAt = T0 - 5 * MINUTE;
    const waitingFood = producerStored(state, farm, T0);
    const waitingGold = producerStored(state, mine, T0);
    expect(waitingFood).toBeGreaterThan(0);
    expect(waitingGold).toBeGreaterThan(0);

    expect(lootableFrom(state, T0)).toEqual({
      food: Math.floor(500 * LOOT_PERCENTAGE) + Math.floor(waitingFood * 0.5),
      gold: Math.floor(700 * LOOT_PERCENTAGE) + Math.floor(waitingGold * 0.5),
      oil: 0,
    });
  });

  it('adds nothing for a farm that is still being built', () => {
    const state = settled();
    state.resources = { food: 500, gold: 700, oil: 0 };
    const farm = give(state, 'farm', 2, 2);
    farm.lastCollectedAt = T0 - 10 * MINUTE;
    farm.constructionEndsAt = T0 + MINUTE;
    expect(lootableFrom(state, T0).food).toBe(Math.floor(500 * LOOT_PERCENTAGE));
  });
});

describe('makePlayerDefender', () => {
  it('describes the player and leaves out unfinished buildings', () => {
    const state = settled('romans', 'victim');
    state.medals = 77;
    const farm = give(state, 'farm', 2, 2, 2);
    farm.lastCollectedAt = T0;
    const site = give(state, 'house', 2, 6);
    site.constructionStartedAt = T0 - 1000;
    site.constructionEndsAt = T0 + 5000;
    const upgrading = give(state, 'storage', 2, 10, 3);
    upgrading.upgradeStartedAt = T0 - 1000;
    upgrading.upgradeEndsAt = T0 + 5000;

    const defender = makePlayerDefender(state, T0);
    expect(defender).toMatchObject({
      id: 'victim', name: state.name, nation: 'romans', age: state.age, medals: 77, isBot: false,
    });
    expect(defender.buildings.map((b) => b.id).sort()).toEqual(['tc', farm.id, upgrading.id].sort());
    // Only what the battle needs, and the upgrade in progress does not count yet.
    for (const b of defender.buildings) {
      expect(Object.keys(b).sort()).toEqual(['col', 'id', 'level', 'row', 'type']);
    }
    expect(defender.buildings.find((b) => b.id === upgrading.id)!.level).toBe(3);
    expect(defender.loot).toEqual(lootableFrom(state, T0));
  });

  it('copies the buildings, so the battle cannot touch the base', () => {
    const state = settled();
    const defender = makePlayerDefender(state, T0);
    defender.buildings[0].row = 0;
    defender.buildings[0].level = 9;
    expect(state.buildings[0].row).not.toBe(0);
    expect(state.buildings[0].level).toBe(1);
  });

  it('carries the nation, technology and blessing bonuses', () => {
    const state = settled('british');
    state.techs = { masonry: 2, ballistics: 1 };
    state.blessing = { id: 'aegis', endsAt: T0 + MINUTE };
    const blessed = makePlayerDefender(state, T0);
    expect(blessed.hpBonus).toBe(
      nationBonus('british', 'buildingHp') + 2 * TECHS.masonry.perLevel + BLESSING_VALUES.aegis
    );
    expect(blessed.defenseBonus).toBe(TECHS.ballistics.perLevel + BLESSING_VALUES.aegis);

    // Once the blessing has run out only the permanent bonuses stay.
    const later = makePlayerDefender(state, T0 + 2 * MINUTE);
    expect(later.hpBonus).toBe(nationBonus('british', 'buildingHp') + 2 * TECHS.masonry.perLevel);
    expect(later.defenseBonus).toBe(TECHS.ballistics.perLevel);

    expect(makePlayerDefender(settled('persians'), T0)).toMatchObject({ hpBonus: 0, defenseBonus: 0 });
  });

  it('gives a nameless player a stand-in name', () => {
    const state = fresh();
    expect(makePlayerDefender(state, T0).name.length).toBeGreaterThan(0);
  });
});

describe('makeBotDefender', () => {
  it('is the bot with no bonuses', () => {
    const bot = generateBot(42, 'bronze', 100);
    const defender = makeBotDefender(bot);
    expect(defender).toMatchObject({
      id: bot.id, name: bot.name, nation: bot.nation, age: bot.age, medals: bot.medals,
      isBot: true, hpBonus: 0, defenseBonus: 0,
    });
    expect(defender.buildings).toEqual(bot.buildings);
    expect(defender.loot).toEqual(bot.loot);
  });
});

describe('createRaid', () => {
  it('snapshots the attacker and gives every raid its own id', () => {
    const state = fighter();
    const first = botRaid(state, 5);
    const second = botRaid(state, 6);
    expect(first.kind).toBe('raid');
    expect(first.missionId).toBeUndefined();
    expect(first.id).not.toBe(second.id);
    expect(first.attacker).toEqual(makeAttacker(state, T0));
    expect(first.defender.isBot).toBe(true);
  });

  it('keeps the seed an unsigned 32-bit number', () => {
    const state = fighter();
    const defender = makeBotDefender(generateBot(1, 'stone', 0));
    expect(createRaid(state, defender, -1, T0).seed).toBe(4294967295);
    expect(createRaid(state, defender, 123, T0).seed).toBe(123);
    expect(createRaid(state, defender, 2 ** 32 + 7, T0).seed).toBe(7);
  });
});

describe('createMissionBattle', () => {
  const first = CAMPAIGN[0];
  const second = CAMPAIGN[1];

  it('refuses an unknown mission', () => {
    const state = fighter();
    const before = cloneState(state);
    expect(typeof createMissionBattle(state, 'm999', T0)).toBe('string');
    expect(typeof createMissionBattle(state, 'constructor', T0)).toBe('string');
    expect(state).toEqual(before);
  });

  it('refuses a mission that is still locked', () => {
    const state = fighter();
    expect(typeof createMissionBattle(state, second.id, T0)).toBe('string');
    state.campaign[first.id] = 1;
    expect(typeof createMissionBattle(state, second.id, T0)).toBe('object');
  });

  it('refuses a player who cannot fight yet', () => {
    const noArmy = settled();
    expect(createMissionBattle(noArmy, first.id, T0)).toBe(battleBlocker(noArmy));
    const noNation = fresh();
    noNation.army.warrior = 5;
    expect(createMissionBattle(noNation, first.id, T0)).toBe(battleBlocker(noNation));
  });

  it('sets up the mission base with its full loot', () => {
    const state = fighter();
    const setup = mission(state, first.id);
    expect(setup).toMatchObject({ kind: 'campaign', missionId: first.id, seed: first.seed });
    expect(setup.defender).toMatchObject({
      id: first.id, name: first.name, age: first.age, isBot: true, hpBonus: 0, defenseBonus: 0,
    });
    expect(setup.defender.buildings).toEqual(missionBase(first));
    expect(setup.defender.loot).toEqual(first.loot);
    expect(setup.attacker).toEqual(makeAttacker(state, T0));
    expect(mission(state, first.id).id).not.toBe(setup.id);
  });

  it('pays the full loot until the mission is won, then a quarter', () => {
    const state = fighter();
    expect(mission(state, first.id).defender.loot).toEqual(first.loot);
    state.campaign[first.id] = 1;
    expect(mission(state, first.id).defender.loot).toEqual({
      food: Math.floor(first.loot.food * 0.25),
      gold: Math.floor(first.loot.gold * 0.25),
      oil: Math.floor(first.loot.oil * 0.25),
    });
  });
});

describe('applyBattleOutcome', () => {
  it('removes only the troops that died', () => {
    const state = fighter();
    state.army.archer = 4;
    const setup = botRaid(state);
    applyBattleOutcome(
      state, setup,
      resultWith({ deployed: { ...emptyArmy(), warrior: 8, archer: 4 }, losses: { ...emptyArmy(), warrior: 3 } }),
      [], T0
    );
    expect(state.army.warrior).toBe(7);
    expect(state.army.archer).toBe(4);
  });

  it('never leaves a negative army', () => {
    const state = fighter();
    applyBattleOutcome(state, botRaid(state), resultWith({ losses: { ...emptyArmy(), warrior: 25, tank: 2 } }), [], T0);
    expect(state.army.warrior).toBe(0);
    expect(state.army.tank).toBe(0);
  });

  it('adds the loot and counts it', () => {
    const state = fighter();
    state.resources = { food: 100, gold: 200, oil: 0 };
    const result = resultWith({ stars: 1, loot: { food: 150, gold: 50, oil: 0 }, taken: { food: 150, gold: 50, oil: 0 } });
    const outcome = applyBattleOutcome(state, botRaid(state), result, [], T0);
    expect(state.resources).toEqual({ food: 250, gold: 250, oil: 0 });
    expect(outcome.result.loot).toEqual({ food: 150, gold: 50, oil: 0 });
    expect(state.stats.lootTaken).toBe(200);
  });

  it('caps the loot at the storage room and reports what fitted', () => {
    const state = fighter();
    const caps = storageCaps(state);
    state.resources = { food: caps.food - 100, gold: caps.gold, oil: 0 };
    const result = resultWith({ stars: 2, loot: { food: 500, gold: 300, oil: 40 } });
    const outcome = applyBattleOutcome(state, botRaid(state), result, [], T0);

    // No oil storage in the Stone Age, the gold store was full already.
    expect(state.resources).toEqual({ food: caps.food, gold: caps.gold, oil: caps.oil });
    expect(outcome.result.loot).toEqual({ food: 100, gold: 0, oil: 0 });
    expect(state.stats.lootTaken).toBe(100);
    expect(state.battleLog[0].loot).toEqual({ food: 100, gold: 0, oil: 0 });
    // The simulation result itself is left as it was.
    expect(result.loot).toEqual({ food: 500, gold: 300, oil: 40 });
    expect(outcome.result.stars).toBe(2);
  });

  it.each([0, 1, 2, 3])('pays medals for a %i-star raid', (stars) => {
    const state = fighter();
    state.medals = 100;
    const outcome = applyBattleOutcome(state, botRaid(state), resultWith({ stars }), [], T0);
    expect(outcome.medals).toBe(MEDALS_BY_STARS[stars]);
    expect(state.medals).toBe(100 + MEDALS_BY_STARS[stars]);
    expect(outcome.crowns).toBe(0);
    expect(outcome.firstClear).toBe(false);
    expect(state.stats.starsEarned).toBe(stars);
    expect(state.stats.battlesWon).toBe(stars > 0 ? 1 : 0);
    expect(state.stats.battlesLost).toBe(stars > 0 ? 0 : 1);
  });

  it('never takes medals below zero', () => {
    const state = fighter();
    state.medals = 5;
    const outcome = applyBattleOutcome(state, botRaid(state), resultWith({ stars: 0 }), [], T0);
    expect(state.medals).toBe(0);
    expect(outcome.medals).toBe(-5);
    expect(state.battleLog[0].medals).toBe(-5);
  });

  it('gives no medals for campaign battles', () => {
    const state = fighter();
    state.medals = 50;
    const outcome = applyBattleOutcome(state, mission(state, 'm1'), resultWith({ stars: 3 }), [], T0);
    expect(outcome.medals).toBe(0);
    expect(state.medals).toBe(50);
    const lost = applyBattleOutcome(state, mission(state, 'm1'), resultWith({ stars: 0 }), [], T0);
    expect(lost.medals).toBe(0);
    expect(state.medals).toBe(50);
  });

  it('keeps the best stars of a mission', () => {
    const state = fighter();
    applyBattleOutcome(state, mission(state, 'm1'), resultWith({ stars: 2 }), [], T0);
    expect(state.campaign.m1).toBe(2);
    applyBattleOutcome(state, mission(state, 'm1'), resultWith({ stars: 1 }), [], T0);
    expect(state.campaign.m1).toBe(2);
    applyBattleOutcome(state, mission(state, 'm1'), resultWith({ stars: 0 }), [], T0);
    expect(state.campaign.m1).toBe(2);
    applyBattleOutcome(state, mission(state, 'm1'), resultWith({ stars: 3 }), [], T0);
    expect(state.campaign.m1).toBe(3);
  });

  it('does not open the next mission after a defeat', () => {
    const state = fighter();
    const outcome = applyBattleOutcome(state, mission(state, 'm1'), resultWith({ stars: 0 }), [], T0);
    expect(outcome.firstClear).toBe(false);
    expect(outcome.crowns).toBe(0);
    expect(state.campaign.m1 ?? 0).toBe(0);
    expect(typeof createMissionBattle(state, 'm2', T0)).toBe('string');
    expect(state.stats.battlesLost).toBe(1);
  });

  it('pays crowns for the first clear and once for the first three stars', () => {
    const state = fighter();
    const reward = getMission('m1')!.crowns;
    const start = state.crowns;

    const first = applyBattleOutcome(state, mission(state, 'm1'), resultWith({ stars: 1 }), [], T0);
    expect(first.firstClear).toBe(true);
    expect(first.crowns).toBe(2);
    expect(state.crowns).toBe(start + 2);

    const again = applyBattleOutcome(state, mission(state, 'm1'), resultWith({ stars: 2 }), [], T0);
    expect(again.firstClear).toBe(false);
    expect(again.crowns).toBe(0);

    const perfect = applyBattleOutcome(state, mission(state, 'm1'), resultWith({ stars: 3 }), [], T0);
    expect(perfect.firstClear).toBe(false);
    expect(perfect.crowns).toBe(reward);
    expect(state.crowns).toBe(start + 2 + reward);

    const replay = applyBattleOutcome(state, mission(state, 'm1'), resultWith({ stars: 3 }), [], T0);
    expect(replay.crowns).toBe(0);
    const worse = applyBattleOutcome(state, mission(state, 'm1'), resultWith({ stars: 1 }), [], T0);
    expect(worse.crowns).toBe(0);
    expect(state.crowns).toBe(start + 2 + reward);
  });

  it('pays both rewards for three stars at the first try', () => {
    const state = fighter();
    const start = state.crowns;
    const outcome = applyBattleOutcome(state, mission(state, 'm1'), resultWith({ stars: 3 }), [], T0);
    expect(outcome.firstClear).toBe(true);
    expect(outcome.crowns).toBe(getMission('m1')!.crowns + 2);
    expect(state.crowns).toBe(start + outcome.crowns);
  });

  it('writes the battle to the log with its replay', () => {
    const state = fighter();
    const setup = botRaid(state);
    const commands = drop('warrior', 2, 41, 20);
    applyBattleOutcome(state, setup, resultWith({ stars: 2, destruction: 71 }), commands, T0 + 5000);
    expect(state.battleLog).toHaveLength(1);
    expect(state.battleLog[0]).toMatchObject({
      id: setup.id,
      at: T0 + 5000,
      role: 'attack',
      opponent: setup.defender.name,
      stars: 2,
      destruction: 71,
      medals: MEDALS_BY_STARS[2],
    });
    expect(state.battleLog[0].replay).toEqual({ setup, commands });
  });

  it('keeps the log short and replays only for the newest battles', () => {
    const state = fighter();
    const ids: string[] = [];
    for (let i = 0; i < BATTLE_LOG_LIMIT + 3; i++) {
      const setup = botRaid(state, 100 + i);
      ids.push(setup.id);
      applyBattleOutcome(state, setup, resultWith({ stars: 1 }), [], T0 + i * 1000);
    }
    expect(state.battleLog).toHaveLength(BATTLE_LOG_LIMIT);
    expect(state.battleLog.map((e) => e.id)).toEqual(ids.reverse().slice(0, BATTLE_LOG_LIMIT));
    state.battleLog.forEach((entry, index) => {
      expect(entry.replay !== undefined, `entry ${index}`).toBe(index < REPLAY_LIMIT);
    });
  });
});

describe('applyDefenseOutcome', () => {
  function attackOn(victim: PlayerState, attackerName = 'Raider'): BattleSetup {
    const attacker = fighter('raider');
    attacker.name = attackerName;
    return createRaid(attacker, makePlayerDefender(victim, T0), 7, T0);
  }

  it('takes what the raid carried off', () => {
    const victim = settled('romans', 'victim');
    victim.resources = { food: 500, gold: 700, oil: 0 };
    const result = resultWith({
      stars: 2,
      taken: { food: 80, gold: 120, oil: 0 },
      // The attacker bonus is paid by the game, not by the victim.
      loot: { food: 96, gold: 144, oil: 0 },
    });
    applyDefenseOutcome(victim, attackOn(victim), result, [], T0);
    expect(victim.resources).toEqual({ food: 420, gold: 580, oil: 0 });
    expect(victim.battleLog[0].loot).toEqual({ food: 80, gold: 120, oil: 0 });
  });

  it('cannot take more than is there', () => {
    const victim = settled('romans', 'victim');
    victim.resources = { food: 30, gold: 700, oil: 0 };
    applyDefenseOutcome(victim, attackOn(victim), resultWith({ stars: 3, taken: { food: 500, gold: 100, oil: 60 } }), [], T0);
    expect(victim.resources).toEqual({ food: 0, gold: 600, oil: 0 });
    expect(victim.battleLog[0].loot).toEqual({ food: 30, gold: 100, oil: 0 });
  });

  it.each([1, 2, 3])('costs half the medals the attacker won with %i stars', (stars) => {
    const victim = settled('romans', 'victim');
    victim.medals = 200;
    applyDefenseOutcome(victim, attackOn(victim), resultWith({ stars }), [], T0);
    const expected = -Math.round(MEDALS_BY_STARS[stars] / 2);
    expect(victim.medals).toBe(200 + expected);
    expect(victim.battleLog[0].medals).toBe(expected);
    expect(victim.stats.defensesLost).toBe(1);
    expect(victim.stats.defensesWon).toBe(0);
  });

  it('never takes medals below zero', () => {
    const victim = settled('romans', 'victim');
    victim.medals = 4;
    applyDefenseOutcome(victim, attackOn(victim), resultWith({ stars: 3 }), [], T0);
    expect(victim.medals).toBe(0);
    expect(victim.battleLog[0].medals).toBe(-4);
  });

  it('rewards a defence that held', () => {
    const victim = settled('romans', 'victim');
    victim.medals = 10;
    applyDefenseOutcome(victim, attackOn(victim), resultWith({ stars: 0 }), [], T0);
    expect(victim.medals).toBeGreaterThan(10);
    expect(victim.battleLog[0].medals).toBe(victim.medals - 10);
    expect(victim.stats.defensesWon).toBe(1);
    expect(victim.stats.defensesLost).toBe(0);
    expect(victim.shieldUntil).toBe(0);
  });

  it.each([1, 2, 3])('raises a shield after a %i-star defeat', (stars) => {
    const victim = settled('romans', 'victim');
    const now = T0 + 3 * MINUTE;
    applyDefenseOutcome(victim, attackOn(victim), resultWith({ stars }), [], now);
    expect(SHIELD_HOURS_BY_STARS[stars]).toBeGreaterThan(0);
    expect(victim.shieldUntil).toBe(now + SHIELD_HOURS_BY_STARS[stars] * HOUR);
  });

  it('never shortens a longer shield', () => {
    const victim = settled('romans', 'victim');
    victim.shieldUntil = T0 + 100 * HOUR;
    applyDefenseOutcome(victim, attackOn(victim), resultWith({ stars: 1 }), [], T0);
    expect(victim.shieldUntil).toBe(T0 + 100 * HOUR);
  });

  it('writes the raid to the log with its replay', () => {
    const victim = settled('romans', 'victim');
    const setup = attackOn(victim, 'Ragnar');
    const commands = drop('warrior', 3, 41, 20);
    applyDefenseOutcome(victim, setup, resultWith({ stars: 1, destruction: 55 }), commands, T0 + 9000);
    expect(victim.battleLog[0]).toMatchObject({
      id: setup.id, at: T0 + 9000, role: 'defense', opponent: 'Ragnar', stars: 1, destruction: 55,
    });
    expect(victim.battleLog[0].replay).toEqual({ setup, commands });
  });

  it('names an anonymous attacker somehow', () => {
    const victim = settled('romans', 'victim');
    applyDefenseOutcome(victim, attackOn(victim, ''), resultWith({ stars: 1 }), [], T0);
    expect(victim.battleLog[0].opponent.length).toBeGreaterThan(0);
  });

  it('leaves the army and campaign alone', () => {
    const victim = settled('romans', 'victim');
    victim.army.warrior = 9;
    victim.campaign.m1 = 2;
    applyDefenseOutcome(victim, attackOn(victim), resultWith({ stars: 3, losses: { ...emptyArmy(), warrior: 5 } }), [], T0);
    expect(victim.army.warrior).toBe(9);
    expect(victim.campaign).toEqual({ m1: 2 });
    expect(victim.stats.battlesLost).toBe(0);
  });
});

describe('applyAbandonedRaid', () => {
  it('counts a raid that was walked out of as a defeat and keeps the troops', () => {
    const state = fighter();
    state.medals = 40;
    state.shieldUntil = T0 + HOUR;
    const setup = botRaid(state);
    state.army.warrior += 3; // trained after the army left
    applyAbandonedRaid(state, setup);
    expect(state.medals).toBe(40 + MEDALS_BY_STARS[0]);
    expect(MEDALS_BY_STARS[0]).toBeLessThan(0);
    expect(state.stats.battlesLost).toBe(1);
    expect(state.army.warrior).toBe(3);
    expect(state.shieldUntil).toBe(0);
  });

  it('never takes medals below zero', () => {
    const state = fighter();
    state.medals = 3;
    applyAbandonedRaid(state, botRaid(state));
    expect(state.medals).toBe(0);
  });

  it('costs the troops but no medals or shield in a campaign mission', () => {
    const state = fighter();
    state.medals = 40;
    state.shieldUntil = T0 + HOUR;
    applyAbandonedRaid(state, mission(state, 'm1'));
    expect(state.medals).toBe(40);
    expect(state.shieldUntil).toBe(T0 + HOUR);
    expect(state.army.warrior).toBe(0);
    expect(state.stats.battlesLost).toBe(1);
  });
});

describe('going on a raid', () => {
  it('drops the attacker\'s own shield, win or lose', () => {
    for (const stars of [0, 2]) {
      const state = fighter();
      state.shieldUntil = T0 + 5 * HOUR;
      applyBattleOutcome(state, botRaid(state), resultWith({ stars }), [], T0);
      expect(state.shieldUntil).toBe(0);
    }
  });

  it('leaves the shield alone on a campaign mission', () => {
    const state = fighter();
    state.shieldUntil = T0 + 5 * HOUR;
    applyBattleOutcome(state, mission(state, 'm1'), resultWith({ stars: 3 }), [], T0);
    expect(state.shieldUntil).toBe(T0 + 5 * HOUR);
  });
});

describe('loot taken from producers', () => {
  it('comes out of the producers first, and only the rest out of the stores', () => {
    const now = T0 + 2 * HOUR;
    const victim = settled('romans', 'victim');
    const farm = give(victim, 'farm', 12, 12);
    farm.lastCollectedAt = T0;
    victim.resources = { food: 1000, gold: 1000, oil: 0 };
    const waiting = producerStored(victim, farm, now);
    expect(waiting).toBeGreaterThan(10);
    const share = Math.floor(waiting * 0.5);

    const attacker = fighter('raider');
    const setup = createRaid(attacker, makePlayerDefender(victim, now), 7, now);
    expect(setup.defender.loot.food).toBe(Math.floor(1000 * LOOT_PERCENTAGE) + share);

    const taken = { food: share + 40, gold: 30, oil: 0 };
    applyDefenseOutcome(victim, setup, resultWith({ stars: 1, taken }), [], now);
    expect(producerStored(victim, farm, now)).toBe(waiting - share);
    expect(victim.resources).toEqual({ food: 960, gold: 970, oil: 0 });
    expect(victim.battleLog[0].loot).toEqual(taken);
  });

  it('never takes more than half of what a producer holds', () => {
    const now = T0 + 2 * HOUR;
    const victim = settled('romans', 'victim');
    const mine = give(victim, 'goldMine', 12, 12);
    mine.lastCollectedAt = T0;
    victim.resources = { food: 0, gold: 0, oil: 0 };
    const waiting = producerStored(victim, mine, now);
    applyDefenseOutcome(victim, attackOn(victim), resultWith({ stars: 1, taken: { food: 0, gold: 99999, oil: 0 } }), [], now);
    expect(producerStored(victim, mine, now)).toBe(waiting - Math.floor(waiting * 0.5));
    expect(victim.resources.gold).toBe(0);
  });

  function attackOn(victim: PlayerState): BattleSetup {
    return createRaid(fighter('raider'), makePlayerDefender(victim, T0), 7, T0);
  }
});

describe('a whole raid between two players', () => {
  it('moves the loot from the defender to the attacker', () => {
    const now = T0 + 5 * MINUTE;
    const attacker = settled('persians', 'attacker');
    attacker.army.warrior = 30;
    attacker.medals = 50;
    const victim = settled('romans', 'victim');
    victim.name = 'Victim';
    victim.medals = 50;
    give(victim, 'farm', 12, 18);

    const setup = createRaid(attacker, makePlayerDefender(victim, now), 2024, now);
    const offered = { ...setup.defender.loot };
    expect(offered).toEqual({
      food: Math.floor(victim.resources.food * LOOT_PERCENTAGE),
      gold: Math.floor(victim.resources.gold * LOOT_PERCENTAGE),
      oil: 0,
    });

    const commands = drop('warrior', 30, 23.5, 19.5);
    const result = simulateBattle(setup, commands);
    expect(result).not.toBeNull();
    expect(result!.stars).toBe(3);
    expect(result!.taken).toEqual(offered);

    const attackerBefore = { ...attacker.resources };
    const victimBefore = { ...victim.resources };
    const outcome = applyBattleOutcome(attacker, setup, result!, commands, now);
    applyDefenseOutcome(victim, setup, result!, commands, now);

    // What one side lost is exactly what the other gained.
    expect(outcome.result.loot).toEqual(offered);
    expect(attacker.resources.food - attackerBefore.food).toBe(offered.food);
    expect(attacker.resources.gold - attackerBefore.gold).toBe(offered.gold);
    expect(victimBefore.food - victim.resources.food).toBe(offered.food);
    expect(victimBefore.gold - victim.resources.gold).toBe(offered.gold);

    expect(attacker.medals).toBe(50 + MEDALS_BY_STARS[3]);
    expect(victim.medals).toBe(50 - Math.round(MEDALS_BY_STARS[3] / 2));
    expect(victim.shieldUntil).toBe(now + SHIELD_HOURS_BY_STARS[3] * HOUR);
    expect(attacker.shieldUntil).toBe(0);
    expect(attacker.army.warrior).toBe(30 - result!.losses.warrior);

    expect(attacker.battleLog[0]).toMatchObject({ id: setup.id, role: 'attack', opponent: 'Victim', stars: 3 });
    expect(victim.battleLog[0]).toMatchObject({ id: setup.id, role: 'defense', opponent: attacker.name, stars: 3 });
    expect(victim.battleLog[0].replay).toEqual(attacker.battleLog[0].replay);
    // The stored recording replays to the same result.
    const replay = victim.battleLog[0].replay!;
    expect(simulateBattle(replay.setup, replay.commands)).toEqual(result);
  });
});
