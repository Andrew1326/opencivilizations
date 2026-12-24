/**
 * Setting up battles and applying their results to both sides.
 */

import type {
  BattleAttacker, BattleCommand, BattleDefender, BattleLogEntry, BattleOutcome,
  BattleResult, BattleSetup, CampaignMission, PlayerState, Resources, ResourceType,
} from '../types';
import {
  BATTLE_LOG_LIMIT, BUILDINGS, LOOT_PERCENTAGE, MEDALS_BY_STARS, REPLAY_LIMIT,
  SHIELD_HOURS_BY_STARS,
} from '../constants';
import {
  armySize, attackDamageBonus, defenderDamageBonus, defenderHpBonus, grant,
  isComplete, lootBonus, producerStored, productionRate,
} from './formulas';
import { nextId } from './state';
import { BotProfile, getMission, isMissionUnlocked, missionBase } from './bases';

/** Share of a producer's waiting stock that a raider can carry off. */
const PRODUCER_LOOT_SHARE = 0.5;

/** Loot a mission pays once it has been won before. */
const REPLAYED_MISSION_LOOT = 0.25;

export function makeAttacker(state: PlayerState, now: number): BattleAttacker {
  return {
    id: state.id,
    name: state.name,
    nation: state.nation,
    army: { ...state.army },
    unitLevels: { ...state.unitLevels },
    damageBonus: attackDamageBonus(state, now),
    lootBonus: lootBonus(state),
  };
}

/** What a raider can take from a real player right now. */
export function lootableFrom(state: PlayerState, now: number): Resources {
  const loot: Resources = { food: 0, gold: 0, oil: 0 };
  for (const key of ['food', 'gold', 'oil'] as ResourceType[]) {
    loot[key] = Math.floor(state.resources[key] * LOOT_PERCENTAGE);
  }
  for (const b of state.buildings) {
    const produces = BUILDINGS[b.type].produces;
    if (produces) loot[produces] += Math.floor(producerStored(state, b, now) * PRODUCER_LOOT_SHARE);
  }
  return loot;
}

export function makePlayerDefender(state: PlayerState, now: number): BattleDefender {
  return {
    id: state.id,
    name: state.name || 'Unknown',
    nation: state.nation,
    age: state.age,
    medals: state.medals,
    isBot: false,
    buildings: state.buildings.filter(isComplete).map((b) => ({
      id: b.id, type: b.type, row: b.row, col: b.col, level: b.level,
    })),
    loot: lootableFrom(state, now),
    hpBonus: defenderHpBonus(state, now),
    defenseBonus: defenderDamageBonus(state, now),
  };
}

export function makeBotDefender(bot: BotProfile): BattleDefender {
  return {
    id: bot.id,
    name: bot.name,
    nation: bot.nation,
    age: bot.age,
    medals: bot.medals,
    isBot: true,
    buildings: bot.buildings,
    loot: bot.loot,
    hpBonus: 0,
    defenseBonus: 0,
  };
}

/** What a mission pays: everything the first time it is won, a share afterwards. */
export function missionLoot(m: CampaignMission, alreadyWon: boolean): Resources {
  const factor = alreadyWon ? REPLAYED_MISSION_LOOT : 1;
  return {
    food: Math.floor(m.loot.food * factor),
    gold: Math.floor(m.loot.gold * factor),
    oil: Math.floor(m.loot.oil * factor),
  };
}

export function makeMissionDefender(m: CampaignMission, alreadyWon: boolean): BattleDefender {
  return {
    id: m.id,
    name: m.name,
    nation: null,
    age: m.age,
    medals: 0,
    isBot: true,
    buildings: missionBase(m),
    loot: missionLoot(m, alreadyWon),
    hpBonus: 0,
    defenseBonus: 0,
  };
}

/** Why the player cannot go to battle, or null. */
export function battleBlocker(state: PlayerState): string | null {
  if (!state.nation) return 'Choose your nation first';
  if (armySize(state) === 0) return 'Train some troops first';
  return null;
}

export function createRaid(state: PlayerState, defender: BattleDefender, seed: number, now: number): BattleSetup {
  return {
    id: nextId(state, 'raid'),
    kind: 'raid',
    seed: seed >>> 0,
    defender,
    attacker: makeAttacker(state, now),
  };
}

/** Returns an error string when the mission cannot be started. */
export function createMissionBattle(state: PlayerState, missionId: string, now: number): BattleSetup | string {
  const m = getMission(missionId);
  if (!m) return 'Unknown mission';
  if (!isMissionUnlocked(state.campaign, missionId)) return 'Win the previous mission first';
  const blocker = battleBlocker(state);
  if (blocker) return blocker;
  return {
    id: nextId(state, 'mission'),
    kind: 'campaign',
    seed: m.seed,
    missionId: m.id,
    defender: makeMissionDefender(m, (state.campaign[m.id] ?? 0) > 0),
    attacker: makeAttacker(state, now),
  };
}

function pushLog(state: PlayerState, entry: BattleLogEntry): void {
  state.battleLog.unshift(entry);
  state.battleLog.length = Math.min(state.battleLog.length, BATTLE_LOG_LIMIT);
  state.battleLog.forEach((e, i) => {
    if (i >= REPLAY_LIMIT) delete e.replay;
  });
}

/** Apply a finished battle to the attacker. */
export function applyBattleOutcome(
  state: PlayerState,
  setup: BattleSetup,
  result: BattleResult,
  commands: BattleCommand[],
  now: number
): BattleOutcome {
  for (const unit of Object.keys(result.losses) as (keyof typeof result.losses)[]) {
    state.army[unit] = Math.max(0, state.army[unit] - result.losses[unit]);
  }
  const gained = grant(state, result.loot);
  state.stats.lootTaken += gained.food + gained.gold + gained.oil;

  const won = result.stars > 0;
  if (won) state.stats.battlesWon += 1;
  else state.stats.battlesLost += 1;
  state.stats.starsEarned += result.stars;

  let medals = 0;
  let crowns = 0;
  let firstClear = false;

  if (setup.kind === 'campaign' && setup.missionId) {
    const m = getMission(setup.missionId);
    const before = state.campaign[setup.missionId] ?? 0;
    if (result.stars > before) state.campaign[setup.missionId] = result.stars;
    firstClear = before === 0 && result.stars > 0;
    if (m && before < 3 && result.stars === 3) crowns += m.crowns;
    if (firstClear) crowns += 2;
  } else {
    medals = MEDALS_BY_STARS[result.stars] ?? 0;
    if (state.medals + medals < 0) medals = -state.medals;
    state.medals += medals;
    // Whoever goes raiding gives up their own protection.
    state.shieldUntil = 0;
  }
  state.crowns += crowns;

  pushLog(state, {
    id: setup.id,
    at: now,
    role: 'attack',
    opponent: setup.defender.name,
    stars: result.stars,
    destruction: result.destruction,
    loot: gained,
    medals,
    replay: { setup, commands },
  });

  return { result: { ...result, loot: gained }, medals, crowns, firstClear };
}

/** Apply a finished raid to the player who was attacked. */
export function applyDefenseOutcome(
  state: PlayerState,
  setup: BattleSetup,
  result: BattleResult,
  commands: BattleCommand[],
  now: number
): void {
  // Producers were offered first (half of what they hold); the stores cover the rest.
  const lost: Resources = { food: 0, gold: 0, oil: 0 };
  const owed: Resources = { ...result.taken };
  for (const b of state.buildings) {
    const produces = BUILDINGS[b.type].produces;
    if (!produces || owed[produces] <= 0) continue;
    const stored = producerStored(state, b, now);
    const take = Math.min(owed[produces], Math.floor(stored * PRODUCER_LOOT_SHARE));
    if (take <= 0) continue;
    const rate = productionRate(state, b, now);
    b.lastCollectedAt = now - ((stored - take) / rate) * 3_600_000;
    owed[produces] -= take;
    lost[produces] += take;
  }
  for (const key of ['food', 'gold', 'oil'] as ResourceType[]) {
    const fromStores = Math.min(state.resources[key], owed[key]);
    state.resources[key] -= fromStores;
    lost[key] += fromStores;
  }

  const attackerGain = MEDALS_BY_STARS[result.stars] ?? 0;
  let medals = result.stars > 0 ? -Math.round(attackerGain / 2) : 6;
  if (state.medals + medals < 0) medals = -state.medals;
  state.medals += medals;

  if (result.stars > 0) state.stats.defensesLost += 1;
  else state.stats.defensesWon += 1;

  const hours = SHIELD_HOURS_BY_STARS[result.stars] ?? 0;
  if (hours > 0) state.shieldUntil = Math.max(state.shieldUntil, now + hours * 3_600_000);

  pushLog(state, {
    id: setup.id,
    at: now,
    role: 'defense',
    opponent: setup.attacker.name || 'A rival',
    stars: result.stars,
    destruction: result.destruction,
    loot: lost,
    medals,
    replay: { setup, commands },
  });
}

/**
 * Walking out of a battle that had begun. The troops taken along do not come
 * back, and a raid also counts as a defeat.
 */
export function applyAbandonedRaid(state: PlayerState, setup: BattleSetup): void {
  for (const unit of Object.keys(setup.attacker.army) as (keyof typeof setup.attacker.army)[]) {
    state.army[unit] = Math.max(0, state.army[unit] - setup.attacker.army[unit]);
  }
  state.stats.battlesLost += 1;
  if (setup.kind !== 'raid') return;
  state.medals = Math.max(0, state.medals + MEDALS_BY_STARS[0]);
  state.shieldUntil = 0;
}
