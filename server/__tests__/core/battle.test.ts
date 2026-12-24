import { describe, expect, it } from 'vitest';
import type { BattleCommand, BattleResult, BattleSetup, BuildingData } from '@shared/types';
import {
  BATTLE_MARGIN, BATTLE_MAX_DURATION, BATTLE_TICK_RATE, DEPLOY_BUFFER, GRID_SIZE,
} from '@shared/constants';
import {
  aliveUnits, applyCommands, createBattle, deploy, deployError, destructionPercent,
  remainingTroops, resultOf, retreat, simulateBattle, starsOf, step,
} from '@shared/game/battle';
import type { BattleSim } from '@shared/game/battle';
import { buildingMaxHp, defenseDamage } from '@shared/game/formulas';
import { CAMPAIGN, missionBase } from '@shared/game/bases';
import { building, drop, makeSetup } from '../helpers';

const MAX_TICKS = BATTLE_MAX_DURATION * BATTLE_TICK_RATE;

interface Played {
  sim: BattleSim;
  result: BattleResult;
  /** Building ids in the order they fell. */
  fallen: string[];
  fellAt: Map<string, number>;
  firstDeathTick: number | null;
}

/**
 * Run a recording tick by tick, the way simulateBattle does, but keep the sim
 * so a test can look inside. `stopWhen` freezes the battle early.
 */
function play(setup: BattleSetup, commands: BattleCommand[], stopWhen?: (sim: BattleSim) => boolean): Played {
  const sim = createBattle(setup);
  const cursor = { index: 0 };
  const fallen: string[] = [];
  const fellAt = new Map<string, number>();
  let firstDeathTick: number | null = null;
  while (!sim.ended) {
    if (!applyCommands(sim, commands, cursor)) throw new Error('The test recording is illegal');
    if (sim.ended) break;
    if (cursor.index >= commands.length && aliveUnits(sim) === 0 && !sim.projectiles.some((p) => p.fromUnit)) {
      retreat(sim);
      break;
    }
    step(sim);
    for (const event of sim.events) {
      if (event.type === 'destroyed') {
        const id = sim.buildings[event.buildingIndex].id;
        fallen.push(id);
        fellAt.set(id, sim.tick);
      }
      if (event.type === 'unitDied' && firstDeathTick === null) firstDeathTick = sim.tick;
    }
    if (stopWhen?.(sim)) break;
  }
  return { sim, result: resultOf(sim), fallen, fellAt, firstDeathTick };
}

/** The tick at which `when` first becomes true. */
function tickWhen(setup: BattleSetup, commands: BattleCommand[], when: (sim: BattleSim) => boolean): number {
  const { sim } = play(setup, commands, when);
  if (!when(sim)) throw new Error('The condition never happened');
  return sim.tick;
}

/** Walls on the outline of the rectangle of cells r0..r1 x c0..c1. */
function ring(r0: number, c0: number, r1: number, c1: number): BuildingData[] {
  const walls: BuildingData[] = [];
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (r === r0 || r === r1 || c === c0 || c === c1) walls.push(building('wall', r, c));
    }
  }
  return walls;
}

function total(counts: Record<string, number>): number {
  return Object.values(counts).reduce((a, b) => a + b, 0);
}

function illegal(commands: unknown): BattleCommand[] {
  return commands as BattleCommand[];
}

describe('determinism', () => {
  const mission = CAMPAIGN[4];
  const setup = makeSetup({
    buildings: missionBase(mission),
    age: mission.age,
    loot: mission.loot,
    army: { warrior: 14, archer: 6 },
    seed: mission.seed,
  });
  const commands: BattleCommand[] = [];
  for (let i = 0; i < 14; i++) {
    commands.push({ tick: Math.floor(i / 3) * 2, type: 'deploy', unit: 'warrior', row: 42, col: 12 + i });
  }
  for (let i = 0; i < 6; i++) {
    commands.push({ tick: 20 + i, type: 'deploy', unit: 'archer', row: 42.4, col: 15.5 + i * 1.5 });
  }

  it('gives the identical result for the same setup and commands', () => {
    const first = simulateBattle(setup, commands);
    const second = simulateBattle(setup, commands);
    expect(first).not.toBeNull();
    expect(second).toEqual(first);
    expect(total(first!.deployed)).toBe(20);
  });

  it('gives the same result when the setup went over the wire as JSON', () => {
    const copy = JSON.parse(JSON.stringify(setup)) as BattleSetup;
    const copiedCommands = JSON.parse(JSON.stringify(commands)) as BattleCommand[];
    expect(simulateBattle(copy, copiedCommands)).toEqual(simulateBattle(setup, commands));
  });

  it('matches a battle that is stepped by hand', () => {
    const { result } = play(setup, commands);
    expect(result).toEqual(simulateBattle(setup, commands));
  });

  it('does not change the setup or the recording', () => {
    const setupBefore = JSON.stringify(setup);
    const commandsBefore = JSON.stringify(commands);
    simulateBattle(setup, commands);
    expect(JSON.stringify(setup)).toBe(setupBefore);
    expect(JSON.stringify(commands)).toBe(commandsBefore);
  });

  it('reports the battle id and counts ticks from zero', () => {
    const result = simulateBattle(setup, commands)!;
    expect(result.battleId).toBe(setup.id);
    expect(result.ticks).toBeGreaterThan(0);
    expect(result.ticks).toBeLessThanOrEqual(MAX_TICKS);
  });
});

describe('walls', () => {
  // The Town Center covers cells 18..20; the ring sits right against it.
  const walled = (): BuildingData[] => [building('townCenter', 18, 18), ...ring(17, 17, 21, 21)];
  const warriors = drop('warrior', 30, 24.5, 19.5);

  it('must be broken before ground troops reach what is behind them', () => {
    const setup = makeSetup({ buildings: walled(), army: { warrior: 30 } });
    const tcId = setup.defender.buildings[0].id;
    const { fallen, fellAt, result } = play(setup, warriors);

    expect(fallen.length).toBeGreaterThanOrEqual(2);
    expect(fallen[0]).not.toBe(tcId);
    expect(fallen[fallen.length - 1]).toBe(tcId);
    const firstWall = fellAt.get(fallen[0])!;
    expect(firstWall).toBeLessThan(fellAt.get(tcId)!);
    expect(result.townCenterDestroyed).toBe(true);
  });

  it('keep melee troops off the building until one falls', () => {
    const setup = makeSetup({ buildings: walled(), army: { warrior: 30 } });
    const { sim } = play(setup, warriors, (s) => s.buildings.some((b) => b.isWall && b.destroyed));
    const tc = sim.buildings.find((b) => b.type === 'townCenter')!;
    expect(sim.buildings.some((b) => b.isWall && b.destroyed)).toBe(true);
    expect(tc.hp).toBe(tc.maxHp);
  });

  it('make the same base hold out longer', () => {
    const withWalls = simulateBattle(makeSetup({ buildings: walled(), army: { warrior: 30 } }), warriors)!;
    const open = simulateBattle(
      makeSetup({ buildings: [building('townCenter', 18, 18)], army: { warrior: 30 } }),
      warriors
    )!;
    expect(open.townCenterDestroyed).toBe(true);
    expect(withWalls.townCenterDestroyed).toBe(true);
    expect(open.ticks).toBeLessThan(withWalls.ticks);
  });

  it('do not count towards destruction', () => {
    const setup = makeSetup({ buildings: walled(), army: { warrior: 30 } });
    const sim = createBattle(setup);
    expect(sim.targetCount).toBe(1);

    // Stop the moment the first wall falls: still nothing destroyed on paper.
    const paused = play(setup, warriors, (s) => s.buildings.some((b) => b.isWall && b.destroyed));
    expect(destructionPercent(paused.sim)).toBe(0);
    expect(starsOf(paused.sim)).toBe(0);

    // The Town Center alone is the whole base, walls standing or not.
    const done = play(setup, warriors);
    expect(done.sim.endReason).toBe('cleared');
    expect(done.sim.buildings.some((b) => b.isWall && !b.destroyed)).toBe(true);
    expect(done.result.destruction).toBe(100);
    expect(done.result.stars).toBe(3);
  });
});

describe('ranged and flying troops', () => {
  // A house on cells 18..19 inside a closed ring of walls.
  const base = (): BuildingData[] => [building('house', 18, 18), ...ring(17, 17, 20, 20)];

  it('archers shoot over the walls', () => {
    const setup = makeSetup({ buildings: base(), army: { archer: 5 } });
    const { sim, result } = play(setup, drop('archer', 5, 25.5, 19));
    expect(sim.buildings.find((b) => b.type === 'house')!.destroyed).toBe(true);
    expect(sim.buildings.filter((b) => b.isWall).every((b) => !b.destroyed && b.hp === b.maxHp)).toBe(true);
    expect(result.destruction).toBe(100);
    expect(total(result.losses)).toBe(0);
  });

  it('warriors on the same base have to break in', () => {
    const setup = makeSetup({ buildings: base(), army: { warrior: 5 } });
    const { sim, fallen } = play(setup, drop('warrior', 5, 25.5, 19));
    const house = sim.buildings.find((b) => b.type === 'house')!;
    expect(house.destroyed).toBe(true);
    expect(fallen[0]).not.toBe(house.id);
    expect(sim.buildings.filter((b) => b.isWall && b.destroyed).length).toBeGreaterThan(0);
  });

  it('bombers fly over the walls', () => {
    const setup = makeSetup({ buildings: base(), army: { bomber: 1 } });
    const { sim, result } = play(setup, drop('bomber', 1, 25.5, 19));
    expect(sim.buildings.find((b) => b.type === 'house')!.destroyed).toBe(true);
    expect(sim.buildings.filter((b) => b.isWall).every((b) => !b.destroyed)).toBe(true);
    expect(result.destruction).toBe(100);
  });
});

describe('defenses', () => {
  it('a tower kills a lone warrior', () => {
    const setup = makeSetup({ buildings: [building('tower', 18, 18)], army: { warrior: 1 } });
    const { sim, result } = play(setup, drop('warrior', 1, 22, 19));
    expect(result.deployed.warrior).toBe(1);
    expect(result.losses.warrior).toBe(1);
    expect(result.stars).toBe(0);
    expect(result.destruction).toBe(0);
    expect(sim.endReason).toBe('outOfTroops');
    expect(sim.buildings[0].destroyed).toBe(false);
    expect(result.ticks).toBeLessThan(MAX_TICKS);
  });

  it('a tower leaves troops outside its range alone', () => {
    // The house is far from the tower: the warrior wrecks it unharmed.
    const setup = makeSetup({
      buildings: [building('tower', 4, 4), building('house', 30, 30)],
      army: { warrior: 1 },
    });
    const { sim } = play(setup, drop('warrior', 1, 34, 31), (s) => s.destroyedCount >= 1);
    expect(sim.buildings.find((b) => b.type === 'house')!.destroyed).toBe(true);
    expect(sim.units[0].hp).toBe(sim.units[0].maxHp);
  });

  it('hit harder and last longer with the defender bonuses', () => {
    const tower = (): BuildingData[] => [building('tower', 18, 18, 3)];
    const plain = createBattle(makeSetup({ buildings: tower(), age: 'iron' }));
    const boosted = createBattle(makeSetup({ buildings: tower(), age: 'iron', hpBonus: 40, defenseBonus: 25 }));
    expect(plain.buildings[0].maxHp).toBe(buildingMaxHp('tower', 3, 'iron', 0));
    expect(boosted.buildings[0].maxHp).toBe(buildingMaxHp('tower', 3, 'iron', 40));
    expect(boosted.buildings[0].maxHp).toBeGreaterThan(plain.buildings[0].maxHp);
    expect(plain.buildings[0].defense!.damage).toBeCloseTo(defenseDamage('tower', 3, 0));
    expect(boosted.buildings[0].defense!.damage).toBeCloseTo(defenseDamage('tower', 3, 25));

    // The same assault goes worse against the boosted tower.
    const commands = drop('warrior', 6, 22, 19);
    const easy = play(makeSetup({ buildings: tower(), age: 'iron', army: { warrior: 6 } }), commands);
    const hard = play(
      makeSetup({ buildings: tower(), age: 'iron', army: { warrior: 6 }, hpBonus: 40, defenseBonus: 100 }),
      commands
    );
    expect(hard.firstDeathTick).not.toBeNull();
    expect(easy.firstDeathTick).not.toBeNull();
    expect(hard.firstDeathTick!).toBeLessThan(easy.firstDeathTick!);
  });

  it("uses the age's Town Center hit points", () => {
    const stone = createBattle(makeSetup({ buildings: [building('townCenter', 18, 18)], age: 'stone' }));
    const iron = createBattle(makeSetup({ buildings: [building('townCenter', 18, 18, 3)], age: 'iron' }));
    expect(stone.buildings[0].maxHp).toBe(buildingMaxHp('townCenter', 1, 'stone'));
    expect(iron.buildings[0].maxHp).toBe(buildingMaxHp('townCenter', 3, 'iron'));
    expect(iron.buildings[0].maxHp).toBeGreaterThan(stone.buildings[0].maxHp);
  });
});

describe('stars', () => {
  // Town Center in one corner, three houses far outside its range.
  const spread = (): BuildingData[] => [
    building('townCenter', 4, 4),
    building('house', 30, 30),
    building('house', 30, 34),
    building('house', 34, 30),
  ];
  const atHouses = drop('warrior', 10, 28, 31);
  const atTownCenter = drop('warrior', 40, 9.5, 5.5);

  function endedWhen(setup: BattleSetup, commands: BattleCommand[], when: (sim: BattleSim) => boolean): BattleResult {
    const tick = tickWhen(setup, commands, when);
    const result = simulateBattle(setup, [...commands, { tick, type: 'end' }]);
    expect(result).not.toBeNull();
    return result!;
  }

  it('gives nothing under half the base', () => {
    const setup = makeSetup({ buildings: spread(), army: { warrior: 10 } });
    const result = endedWhen(setup, atHouses, (s) => s.destroyedCount >= 1);
    expect(result.destruction).toBe(25);
    expect(result.stars).toBe(0);
  });

  it('gives one star for half the base without the Town Center', () => {
    const setup = makeSetup({ buildings: spread(), army: { warrior: 10 } });
    const result = endedWhen(setup, atHouses, (s) => s.destroyedCount >= 2);
    expect(result.destruction).toBe(50);
    expect(result.townCenterDestroyed).toBe(false);
    expect(result.stars).toBe(1);
  });

  it('gives one star for the Town Center alone under half', () => {
    const setup = makeSetup({ buildings: spread(), army: { warrior: 40 } });
    const result = endedWhen(setup, atTownCenter, (s) => s.townCenterDestroyed);
    expect(result.destruction).toBe(25);
    expect(result.townCenterDestroyed).toBe(true);
    expect(result.stars).toBe(1);
  });

  it('gives two stars for the Town Center plus half', () => {
    const setup = makeSetup({
      buildings: [building('townCenter', 4, 4), building('house', 30, 30)],
      army: { warrior: 40 },
    });
    const result = endedWhen(setup, atTownCenter, (s) => s.townCenterDestroyed);
    expect(result.destruction).toBe(50);
    expect(result.stars).toBe(2);
  });

  it('gives three stars for everything', () => {
    const setup = makeSetup({
      buildings: [building('townCenter', 4, 4), building('house', 12, 4)],
      army: { warrior: 40 },
    });
    const { sim, result } = play(setup, atTownCenter);
    expect(sim.endReason).toBe('cleared');
    expect(result.destruction).toBe(100);
    expect(result.townCenterDestroyed).toBe(true);
    expect(result.stars).toBe(3);
  });

  it('rounds destruction down', () => {
    const setup = makeSetup({
      buildings: [building('house', 30, 30), building('house', 30, 34), building('house', 34, 30)],
      army: { warrior: 10 },
    });
    const one = endedWhen(setup, atHouses, (s) => s.destroyedCount >= 1);
    expect(one.destruction).toBe(33);
    expect(one.stars).toBe(0);
    const two = endedWhen(setup, atHouses, (s) => s.destroyedCount >= 2);
    expect(two.destruction).toBe(66);
    expect(two.stars).toBe(1);
  });
});

describe('loot', () => {
  it('is split over the holders and adds up exactly', () => {
    const loot = { food: 1000, gold: 777, oil: 333 };
    const sim = createBattle(makeSetup({
      age: 'industrial',
      loot,
      buildings: [
        building('house', 2, 2),
        building('storage', 2, 6),
        building('townCenter', 18, 18, 8),
        building('storage', 2, 10),
        building('market', 2, 14),
        building('farm', 2, 20),
        building('goldMine', 2, 24),
        building('oilWell', 2, 28),
        ...ring(30, 30, 32, 32),
      ],
    }));
    const sum = (key: 'food' | 'gold' | 'oil'): number => sim.buildings.reduce((s, b) => s + b.loot[key], 0);
    expect(sum('food')).toBe(loot.food);
    expect(sum('gold')).toBe(loot.gold);
    expect(sum('oil')).toBe(loot.oil);

    const of = (type: string): { food: number; gold: number; oil: number } =>
      sim.buildings.find((b) => b.type === type)!.loot;
    expect(of('house')).toEqual({ food: 0, gold: 0, oil: 0 });
    expect(sim.buildings.filter((b) => b.isWall).every((b) => b.loot.food + b.loot.gold + b.loot.oil === 0)).toBe(true);
    expect(of('farm').food).toBeGreaterThan(0);
    expect(of('farm').gold).toBe(0);
    expect(of('goldMine').gold).toBeGreaterThan(0);
    expect(of('goldMine').food).toBe(0);
    expect(of('oilWell').oil).toBeGreaterThan(0);
    expect(of('oilWell').food + of('oilWell').gold).toBe(0);
    expect(of('market').oil).toBe(0);
    // The Town Center is the richest target, then a storehouse, then a producer.
    for (const key of ['food', 'gold'] as const) {
      expect(of('townCenter')[key]).toBeGreaterThan(of('storage')[key]);
      expect(of('storage')[key]).toBeGreaterThan(of('market')[key]);
    }
    expect(of('storage').food).toBeGreaterThan(of('farm').food);
  });

  it('leaves the rounding remainder in the Town Center', () => {
    const sim = createBattle(makeSetup({
      loot: { food: 1, gold: 2, oil: 0 },
      buildings: [building('storage', 2, 6), building('farm', 2, 20), building('townCenter', 18, 18), building('goldMine', 2, 24)],
    }));
    const tc = sim.buildings.find((b) => b.type === 'townCenter')!;
    expect(tc.loot).toEqual({ food: 1, gold: 2, oil: 0 });
    expect(sim.buildings.filter((b) => b !== tc).every((b) => b.loot.food + b.loot.gold === 0)).toBe(true);
  });

  it('drops fractions of the offered loot', () => {
    const sim = createBattle(makeSetup({
      loot: { food: 10.9, gold: 0, oil: 0 },
      buildings: [building('townCenter', 18, 18), building('farm', 2, 20)],
    }));
    expect(sim.buildings.reduce((s, b) => s + b.loot.food, 0)).toBe(10);
  });

  it('is taken only from what was destroyed', () => {
    const setup = makeSetup({
      loot: { food: 500, gold: 400, oil: 0 },
      buildings: [building('townCenter', 4, 4), building('farm', 30, 30)],
      army: { warrior: 5 },
    });
    const commands = drop('warrior', 5, 28, 31);
    const share = createBattle(setup).buildings.find((b) => b.type === 'farm')!.loot;
    expect(share.food).toBeGreaterThan(0);
    expect(share.food).toBeLessThan(500);

    const tick = tickWhen(setup, commands, (s) => s.destroyedCount >= 1);
    const result = simulateBattle(setup, [...commands, { tick, type: 'end' }])!;
    expect(result.taken).toEqual({ food: share.food, gold: 0, oil: 0 });
    expect(result.loot).toEqual(result.taken);
  });

  it('is all taken by a full clear, and the attacker bonus is added on top', () => {
    const loot = { food: 1003, gold: 801, oil: 0 };
    const buildings = (): BuildingData[] => [
      building('townCenter', 4, 4), building('farm', 12, 4), building('storage', 12, 8),
    ];
    const commands = drop('warrior', 40, 9.5, 5.5);

    const plain = simulateBattle(makeSetup({ buildings: buildings(), loot, army: { warrior: 40 } }), commands)!;
    expect(plain.stars).toBe(3);
    expect(plain.taken).toEqual(loot);
    expect(plain.loot).toEqual(loot);

    const greedy = simulateBattle(
      makeSetup({ buildings: buildings(), loot, army: { warrior: 40 }, lootBonus: 20 }),
      commands
    )!;
    expect(greedy.taken).toEqual(loot);
    expect(greedy.loot).toEqual({ food: Math.floor(1003 * 1.2), gold: Math.floor(801 * 1.2), oil: 0 });
  });
});

describe('deploying', () => {
  // The house covers 18..20 on both axes.
  const setup = (): BattleSetup => makeSetup({
    buildings: [building('house', 18, 18), building('house', 30, 30)],
    army: { warrior: 6 },
  });

  it('is refused closer than the buffer to a standing building', () => {
    const sim = createBattle(setup());
    expect(deployError(sim, 'warrior', 20 + DEPLOY_BUFFER - 0.1, 19)).not.toBeNull();
    expect(deployError(sim, 'warrior', 19, 19)).not.toBeNull();
    expect(deploy(sim, 'warrior', 19, 19)).toBeNull();
    expect(sim.units).toHaveLength(0);
    expect(sim.remaining.warrior).toBe(6);

    expect(deployError(sim, 'warrior', 20 + DEPLOY_BUFFER, 19)).toBeNull();
    const unit = deploy(sim, 'warrior', 20 + DEPLOY_BUFFER, 19);
    expect(unit).not.toBeNull();
    expect(sim.remaining.warrior).toBe(5);
    expect(sim.deployed.warrior).toBe(1);
  });

  it('opens up where a building was destroyed', () => {
    const { sim } = play(setup(), drop('warrior', 5, 22, 19), (s) => s.destroyedCount >= 1);
    expect(sim.buildings[0].destroyed).toBe(true);
    expect(sim.ended).toBe(false);
    expect(deployError(sim, 'warrior', 19, 19)).toBeNull();
    // The other house still keeps troops away.
    expect(deployError(sim, 'warrior', 31, 31)).not.toBeNull();
    expect(deployError(sim, 'warrior', 32 + DEPLOY_BUFFER - 0.5, 31)).not.toBeNull();
  });

  it('is limited to the battlefield and its margin', () => {
    const sim = createBattle(setup());
    const min = -BATTLE_MARGIN;
    const max = GRID_SIZE + BATTLE_MARGIN;
    expect(deployError(sim, 'warrior', min, min)).toBeNull();
    expect(deployError(sim, 'warrior', max - 0.01, max - 0.01)).toBeNull();
    expect(deployError(sim, 'warrior', min - 0.01, 5)).not.toBeNull();
    expect(deployError(sim, 'warrior', 5, min - 0.01)).not.toBeNull();
    expect(deployError(sim, 'warrior', max, 5)).not.toBeNull();
    expect(deployError(sim, 'warrior', 5, max)).not.toBeNull();
    expect(deployError(sim, 'warrior', Number.NaN, 5)).not.toBeNull();
  });

  it('is limited to the troops the attacker brought', () => {
    const sim = createBattle(makeSetup({ buildings: [building('house', 18, 18)], army: { warrior: 2 } }));
    expect(deployError(sim, 'archer', 0, 0)).not.toBeNull();
    expect(deploy(sim, 'warrior', 0, 0)).not.toBeNull();
    expect(deploy(sim, 'warrior', 0, 0)).not.toBeNull();
    expect(deploy(sim, 'warrior', 0, 0)).toBeNull();
    expect(remainingTroops(sim)).toBe(0);
    expect(sim.units).toHaveLength(2);
  });

  it('is refused once the battle is over', () => {
    const sim = createBattle(setup());
    retreat(sim);
    expect(deployError(sim, 'warrior', 0, 0)).not.toBeNull();
    expect(deploy(sim, 'warrior', 0, 0)).toBeNull();
  });

  it('uses the attacker unit level', () => {
    const basic = createBattle(makeSetup({ buildings: [building('house', 18, 18)], army: { warrior: 1 } }));
    const veteran = createBattle(makeSetup({ buildings: [building('house', 18, 18)], army: { warrior: 1 }, unitLevel: 5 }));
    const a = deploy(basic, 'warrior', 0, 0)!;
    const b = deploy(veteran, 'warrior', 0, 0)!;
    expect(b.level).toBe(5);
    expect(b.maxHp).toBeGreaterThan(a.maxHp);
  });
});

describe('illegal recordings', () => {
  const setup = (): BattleSetup => makeSetup({ buildings: [building('house', 18, 18)], army: { warrior: 2, archer: 1 } });
  const ok: BattleCommand = { tick: 0, type: 'deploy', unit: 'warrior', row: 24, col: 19 };

  it('accepts the legal baseline', () => {
    expect(simulateBattle(setup(), [ok])).not.toBeNull();
  });

  it('rejects more troops than the attacker owns', () => {
    expect(simulateBattle(setup(), [ok, ok, ok])).toBeNull();
    expect(simulateBattle(setup(), [{ ...ok, unit: 'tank' }])).toBeNull();
  });

  it('rejects unknown troops', () => {
    for (const unit of ['dragon', 'constructor', '__proto__', 'toString', '', 7, null, undefined]) {
      expect(simulateBattle(setup(), illegal([{ ...ok, unit }])), String(unit)).toBeNull();
    }
  });

  it('rejects a drop inside the buffer or on a building', () => {
    expect(simulateBattle(setup(), [{ ...ok, row: 21, col: 19 }])).toBeNull();
    expect(simulateBattle(setup(), [{ ...ok, row: 19, col: 19 }])).toBeNull();
  });

  it('rejects a drop outside the battlefield', () => {
    expect(simulateBattle(setup(), [{ ...ok, row: -BATTLE_MARGIN - 1, col: 19 }])).toBeNull();
    expect(simulateBattle(setup(), [{ ...ok, row: 19, col: GRID_SIZE + BATTLE_MARGIN }])).toBeNull();
    expect(simulateBattle(setup(), [{ ...ok, row: 1e9, col: -1e9 }])).toBeNull();
  });

  it('rejects ticks that go backwards, are negative or are not whole', () => {
    expect(simulateBattle(setup(), [{ ...ok, tick: 5 }, { ...ok, tick: 3 }])).toBeNull();
    expect(simulateBattle(setup(), [{ ...ok, tick: -1 }])).toBeNull();
    expect(simulateBattle(setup(), [{ ...ok, tick: 1.5 }])).toBeNull();
    expect(simulateBattle(setup(), illegal([{ ...ok, tick: '0' }]))).toBeNull();
    expect(simulateBattle(setup(), illegal([{ ...ok, tick: Number.NaN }]))).toBeNull();
    expect(simulateBattle(setup(), illegal([{ type: 'deploy', unit: 'warrior', row: 24, col: 19 }]))).toBeNull();
  });

  it('rejects positions that are not finite numbers', () => {
    expect(simulateBattle(setup(), [{ ...ok, row: Number.NaN }])).toBeNull();
    expect(simulateBattle(setup(), [{ ...ok, col: Number.POSITIVE_INFINITY }])).toBeNull();
    expect(simulateBattle(setup(), illegal([{ ...ok, row: '24' }]))).toBeNull();
    expect(simulateBattle(setup(), illegal([{ tick: 0, type: 'deploy', unit: 'warrior' }]))).toBeNull();
  });

  it('rejects unknown command types and broken entries', () => {
    expect(simulateBattle(setup(), illegal([{ tick: 0, type: 'nuke' }]))).toBeNull();
    expect(simulateBattle(setup(), illegal([{ tick: 0 }]))).toBeNull();
    expect(simulateBattle(setup(), illegal([null]))).toBeNull();
    expect(simulateBattle(setup(), illegal([ok, 'end']))).toBeNull();
  });

  it('rejects anything that is not a list of commands', () => {
    expect(simulateBattle(setup(), illegal(null))).toBeNull();
    expect(simulateBattle(setup(), illegal(undefined))).toBeNull();
    expect(simulateBattle(setup(), illegal({ length: 0 }))).toBeNull();
    expect(simulateBattle(setup(), illegal('end'))).toBeNull();
  });

  it('rejects recordings longer than 2000 commands', () => {
    const ends = (n: number): BattleCommand[] => Array.from({ length: n }, () => ({ tick: 0, type: 'end' as const }));
    expect(simulateBattle(setup(), [ok, ...ends(1999)])).not.toBeNull();
    expect(simulateBattle(setup(), [ok, ...ends(2000)])).toBeNull();
  });

  it('rejects a legal start followed by an illegal drop', () => {
    expect(simulateBattle(setup(), [ok, { ...ok, tick: 10, row: 19, col: 19 }])).toBeNull();
  });
});

describe('how a battle ends', () => {
  it('stops at the retreat command and ignores what follows', () => {
    const setup = makeSetup({ buildings: [building('house', 18, 18)], army: { warrior: 10 } });
    const commands: BattleCommand[] = [
      ...drop('warrior', 3, 24, 19),
      { tick: 40, type: 'end' },
      ...drop('warrior', 7, 24, 19, 50),
    ];
    const result = simulateBattle(setup, commands)!;
    expect(result.ticks).toBe(40);
    expect(result.deployed.warrior).toBe(3);
    expect(total(result.losses)).toBe(0);
    expect(result.destruction).toBe(0);
    expect(result.stars).toBe(0);

    const { sim } = play(setup, commands);
    expect(sim.endReason).toBe('retreat');
  });

  it('ends at once when nothing is deployed', () => {
    const setup = makeSetup({ buildings: [building('house', 18, 18)], army: { warrior: 10 } });
    const result = simulateBattle(setup, [])!;
    expect(result.ticks).toBe(0);
    expect(result.stars).toBe(0);
    expect(total(result.deployed)).toBe(0);
    expect(total(result.losses)).toBe(0);
  });

  it('does not wait for troops that were never sent in', () => {
    // One of ten warriors walks into a tower and dies; the rest stay home.
    const setup = makeSetup({ buildings: [building('tower', 18, 18)], army: { warrior: 10 } });
    const commands = drop('warrior', 1, 22, 19);
    const { sim, result } = play(setup, commands);
    expect(sim.endReason).toBe('retreat');
    expect(remainingTroops(sim)).toBe(9);
    expect(result.deployed.warrior).toBe(1);
    expect(result.losses.warrior).toBe(1);
    expect(result.ticks).toBeLessThan(MAX_TICKS);
    expect(simulateBattle(setup, commands)).toEqual(result);
  });

  it('times out when the defender outlasts the clock', () => {
    // One archer cannot chew through a fortified storehouse in three minutes.
    const setup = makeSetup({
      buildings: [building('storage', 18, 18, 10)],
      age: 'digital',
      hpBonus: 50,
      army: { archer: 1 },
    });
    const { sim, result } = play(setup, drop('archer', 1, 23, 19));
    expect(sim.endReason).toBe('timeout');
    expect(result.ticks).toBe(MAX_TICKS);
    expect(result.stars).toBe(0);
    expect(result.destruction).toBe(0);
    expect(total(result.losses)).toBe(0);
    expect(sim.buildings[0].hp).toBeLessThan(sim.buildings[0].maxHp);
  });

  it('times out while waiting for a command that is too late', () => {
    const setup = makeSetup({ buildings: [building('tower', 18, 18)], army: { warrior: 2 } });
    const commands: BattleCommand[] = [
      ...drop('warrior', 1, 22, 19),
      ...drop('warrior', 1, 22, 19, MAX_TICKS + 1000),
    ];
    const result = simulateBattle(setup, commands)!;
    expect(result.ticks).toBe(MAX_TICKS);
    expect(result.deployed.warrior).toBe(1);
    expect(result.losses.warrior).toBe(1);
  });

  it('is cleared the moment the last building falls', () => {
    const setup = makeSetup({ buildings: [building('house', 18, 18)], army: { warrior: 10 } });
    const { sim, result, fellAt } = play(setup, drop('warrior', 10, 22, 19));
    expect(sim.endReason).toBe('cleared');
    expect(result.ticks).toBe(fellAt.get(setup.defender.buildings[0].id));
    // No Town Center in this camp, so the third star is out of reach.
    expect(result.destruction).toBe(100);
    expect(result.stars).toBe(2);
  });
});

describe('survivors and losses', () => {
  it('counts every troop as deployed, and only the dead as lost', () => {
    const setup = makeSetup({ buildings: [building('tower', 18, 18)], army: { warrior: 12, archer: 3 } });
    const { sim, result } = play(setup, drop('warrior', 8, 22, 19));
    expect(result.deployed).toMatchObject({ warrior: 8, archer: 0 });
    expect(result.destruction).toBe(100);
    expect(result.losses.warrior).toBeGreaterThan(0);
    expect(result.losses.warrior).toBeLessThan(8);
    expect(result.losses.archer).toBe(0);
    expect(aliveUnits(sim)).toBe(8 - result.losses.warrior);
    expect(remainingTroops(sim)).toBe(4 + 3);
  });

  it('never loses more than was deployed', () => {
    const setup = makeSetup({
      buildings: [building('tower', 18, 18, 4), building('tower', 18, 22, 4)],
      age: 'classical',
      army: { warrior: 6, archer: 4 },
    });
    const result = simulateBattle(setup, [...drop('warrior', 6, 23, 20), ...drop('archer', 4, 24, 20, 5)])!;
    expect(result.losses).toEqual(result.deployed);
    expect(result.deployed).toMatchObject({ warrior: 6, archer: 4 });
    expect(result.stars).toBe(0);
  });

  it('higher unit levels turn a lost fight into a won one', () => {
    const base = (): BuildingData[] => [building('tower', 18, 18)];
    const commands = drop('warrior', 4, 22, 19);
    const recruits = simulateBattle(makeSetup({ buildings: base(), army: { warrior: 4 }, unitLevel: 1 }), commands)!;
    const veterans = simulateBattle(makeSetup({ buildings: base(), army: { warrior: 4 }, unitLevel: 6 }), commands)!;
    expect(recruits.destruction).toBe(0);
    expect(recruits.losses.warrior).toBe(4);
    expect(veterans.destruction).toBe(100);
    expect(veterans.losses.warrior).toBeLessThan(4);
  });

  it('a damage bonus wins faster', () => {
    const base = (): BuildingData[] => [building('storage', 18, 18, 3)];
    const commands = drop('warrior', 5, 22, 19);
    const plain = simulateBattle(makeSetup({ buildings: base(), army: { warrior: 5 } }), commands)!;
    const boosted = simulateBattle(makeSetup({ buildings: base(), army: { warrior: 5 }, damageBonus: 50 }), commands)!;
    expect(plain.destruction).toBe(100);
    expect(boosted.destruction).toBe(100);
    expect(boosted.ticks).toBeLessThan(plain.ticks);
  });

  it('a hit point bonus makes the base hold longer', () => {
    const base = (): BuildingData[] => [building('storage', 18, 18, 3)];
    const commands = drop('warrior', 5, 22, 19);
    const plain = simulateBattle(makeSetup({ buildings: base(), army: { warrior: 5 } }), commands)!;
    const tough = simulateBattle(makeSetup({ buildings: base(), army: { warrior: 5 }, hpBonus: 50 }), commands)!;
    expect(tough.destruction).toBe(100);
    expect(tough.ticks).toBeGreaterThan(plain.ticks);
  });
});

describe('unfinished buildings', () => {
  it('are not part of the battle', () => {
    const site: BuildingData = {
      ...building('tower', 24, 24),
      constructionStartedAt: 1000,
      constructionEndsAt: 999_999_999_999_999,
    };
    const setup = makeSetup({ buildings: [building('house', 18, 18), site], army: { warrior: 5 } });
    const sim = createBattle(setup);
    expect(sim.buildings).toHaveLength(1);
    expect(sim.targetCount).toBe(1);
    // Troops can stand where the building site is, and nothing shoots them.
    expect(deployError(sim, 'warrior', 25, 25)).toBeNull();

    const { result } = play(setup, drop('warrior', 5, 25, 25));
    expect(result.destruction).toBe(100);
    expect(total(result.losses)).toBe(0);
  });

  it('a building being upgraded fights at its current level', () => {
    const upgrading: BuildingData = { ...building('tower', 18, 18, 2), upgradeStartedAt: 1000, upgradeEndsAt: 999_999_999_999_999 };
    const sim = createBattle(makeSetup({ buildings: [upgrading], age: 'iron' }));
    expect(sim.buildings).toHaveLength(1);
    expect(sim.buildings[0].level).toBe(2);
    expect(sim.buildings[0].maxHp).toBe(buildingMaxHp('tower', 2, 'iron'));
  });
});
