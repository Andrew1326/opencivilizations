/**
 * Player state: creation and the passage of time.
 *
 * Everything timed (construction, training, research...) is stored as an end
 * timestamp, so `advance` can be called at any moment, any number of times.
 */

import type { BuildingData, GameEvent, PlayerState, PlayerStats } from '../types';
import {
  AGE_ORDER, BUILDINGS, GRID_SIZE, MAX_NODES, NODE_SPAWN_INTERVAL,
  STARTING_CROWNS, STARTING_RESOURCES, STATE_VERSION, emptyArmy,
} from '../constants';
import { Rng, hashString, mixSeed } from '../rng';

export function emptyStats(): PlayerStats {
  return {
    battlesWon: 0, battlesLost: 0, starsEarned: 0, defensesWon: 0, defensesLost: 0,
    unitsTrained: 0, nodesGathered: 0, resourcesCollected: 0, lootTaken: 0,
    buildingsBuilt: 0, upgradesDone: 0,
  };
}

export function nextId(state: PlayerState, prefix: string): string {
  state.seq += 1;
  return `${prefix}_${state.seq.toString(36)}`;
}

export function createInitialState(id: string, now: number): PlayerState {
  const centre = Math.floor(GRID_SIZE / 2) - 2;
  const army = emptyArmy();
  const unitLevels = emptyArmy();
  for (const key of Object.keys(unitLevels) as (keyof typeof unitLevels)[]) unitLevels[key] = 1;

  const state: PlayerState = {
    version: STATE_VERSION,
    id,
    name: '',
    nation: null,
    age: AGE_ORDER[0],
    ageAdvance: null,
    resources: { ...STARTING_RESOURCES },
    crowns: STARTING_CROWNS,
    medals: 0,
    buildings: [{ id: 'tc', type: 'townCenter', row: centre, col: centre, level: 1 }],
    nodes: [],
    nextNodeAt: now,
    army,
    training: [],
    unitLevels,
    unitUpgrade: null,
    techs: {},
    research: null,
    blessing: null,
    campaign: {},
    questsClaimed: [],
    stats: emptyStats(),
    shieldUntil: 0,
    allianceId: null,
    lastTroopRequestAt: 0,
    battleLog: [],
    seq: 0,
    createdAt: now,
    updatedAt: now,
  };

  for (let i = 0; i < 4; i++) spawnNode(state);
  state.nextNodeAt = now + NODE_SPAWN_INTERVAL * 1000;
  return state;
}

/** True when the cell is inside (or right next to) a building. */
function nearBuilding(buildings: BuildingData[], row: number, col: number, gap: number): boolean {
  for (const b of buildings) {
    const def = BUILDINGS[b.type];
    if (
      row >= b.row - gap && row < b.row + def.height + gap &&
      col >= b.col - gap && col < b.col + def.width + gap
    ) return true;
  }
  return false;
}

/** Drop a berry bush or an ore rock on a free tile. */
export function spawnNode(state: PlayerState): boolean {
  if (state.nodes.length >= MAX_NODES) return false;
  state.seq += 1;
  const rng = new Rng(mixSeed(hashString(state.id), state.seq));
  for (let attempt = 0; attempt < 40; attempt++) {
    const row = rng.int(2, GRID_SIZE - 3);
    const col = rng.int(2, GRID_SIZE - 3);
    if (nearBuilding(state.buildings, row, col, 1)) continue;
    if (state.nodes.some((n) => Math.abs(n.row - row) < 2 && Math.abs(n.col - col) < 2)) continue;
    state.nodes.push({
      id: `n_${state.seq.toString(36)}`,
      type: rng.next() < 0.5 ? 'berry' : 'ore',
      row,
      col,
    });
    return true;
  }
  return false;
}

/**
 * Bring the state up to `now`: finish every timer that has run out.
 * Returns what happened so the client can celebrate it.
 */
export function advance(state: PlayerState, now: number): GameEvent[] {
  const events: GameEvent[] = [];

  for (const b of state.buildings) {
    if (b.constructionEndsAt && b.constructionEndsAt <= now) {
      const doneAt = b.constructionEndsAt;
      delete b.constructionEndsAt;
      delete b.constructionStartedAt;
      if (BUILDINGS[b.type].produces) b.lastCollectedAt = doneAt;
      state.stats.buildingsBuilt += 1;
      events.push({ type: 'built', buildingId: b.id, row: b.row, col: b.col, text: BUILDINGS[b.type].name });
    }
    if (b.upgradeEndsAt && b.upgradeEndsAt <= now) {
      delete b.upgradeEndsAt;
      delete b.upgradeStartedAt;
      b.level += 1;
      state.stats.upgradesDone += 1;
      events.push({ type: 'upgraded', buildingId: b.id, row: b.row, col: b.col, text: BUILDINGS[b.type].name });
    }
  }

  if (state.ageAdvance && state.ageAdvance.endsAt <= now) {
    const next = AGE_ORDER[AGE_ORDER.indexOf(state.age) + 1];
    state.ageAdvance = null;
    if (next) {
      state.age = next;
      const tc = state.buildings.find((b) => b.type === 'townCenter');
      if (tc) tc.level = AGE_ORDER.indexOf(next) + 1;
      events.push({ type: 'ageAdvanced', text: next });
    }
  }

  if (state.training.length > 0) {
    const remaining = [];
    for (const job of state.training) {
      if (job.endsAt <= now) {
        state.army[job.unit] += 1;
        state.stats.unitsTrained += 1;
        events.push({ type: 'trained', buildingId: job.buildingId, text: job.unit });
      } else {
        remaining.push(job);
      }
    }
    state.training = remaining;
  }

  if (state.research && state.research.endsAt <= now) {
    const tech = state.research.id;
    state.techs[tech] = (state.techs[tech] ?? 0) + 1;
    state.research = null;
    events.push({ type: 'researched', text: tech });
  }

  if (state.unitUpgrade && state.unitUpgrade.endsAt <= now) {
    const unit = state.unitUpgrade.id;
    state.unitLevels[unit] += 1;
    state.unitUpgrade = null;
    events.push({ type: 'unitUpgraded', text: unit });
  }

  if (state.blessing && state.blessing.endsAt <= now) state.blessing = null;

  // One node per interval, so a long absence is met by a field full of them.
  for (let i = 0; i < MAX_NODES && now >= state.nextNodeAt; i++) {
    if (state.nodes.length >= MAX_NODES || !spawnNode(state)) break;
    state.nextNodeAt += NODE_SPAWN_INTERVAL * 1000;
  }
  if (now >= state.nextNodeAt) state.nextNodeAt = now + NODE_SPAWN_INTERVAL * 1000;

  state.updatedAt = now;
  return events;
}

/** Deep copy (states are plain JSON). */
export function cloneState(state: PlayerState): PlayerState {
  return JSON.parse(JSON.stringify(state)) as PlayerState;
}

/** Fill in fields that older saves may be missing. Returns null if unusable. */
export function migrateState(raw: unknown, now: number): PlayerState | null {
  if (!raw || typeof raw !== 'object') return null;
  const state = raw as PlayerState;
  if (state.version !== STATE_VERSION || !Array.isArray(state.buildings)) return null;
  const fresh = createInitialState(state.id || 'local', now);
  const merged = { ...fresh, ...state } as PlayerState;
  merged.army = { ...fresh.army, ...state.army };
  merged.unitLevels = { ...fresh.unitLevels, ...state.unitLevels };
  merged.stats = { ...fresh.stats, ...state.stats };
  merged.resources = { ...fresh.resources, ...state.resources };
  return merged;
}
