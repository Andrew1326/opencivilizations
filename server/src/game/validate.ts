/**
 * Everything a client sends is untrusted. These parsers accept `unknown` and
 * return a clean, fully typed copy (only the known fields) or null.
 */

import type {
  AllianceOp, BattleCommand, BlessingId, BuildingType, GameAction, Nation, ResourceType,
  RushTarget, TechId, UnitType,
} from '@shared/types';
import {
  BATTLE_MAX_DURATION, BATTLE_TICK_RATE, BLESSINGS, BUILDINGS, GRID_SIZE,
  NATIONS, TECHS, UNITS,
} from '@shared/constants';

const MAX_ID_LENGTH = 64;
const MAX_NAME_LENGTH = 64;
/** Same ceiling as `simulateBattle`. */
export const MAX_BATTLE_COMMANDS = 2000;
const MAX_TICK = BATTLE_MAX_DURATION * BATTLE_TICK_RATE;
const GUEST_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
const RESOURCES: readonly ResourceType[] = ['food', 'gold', 'oil'];
const RUSH_TARGETS: readonly RushTarget[] = ['building', 'age', 'research', 'unitUpgrade', 'training'];

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A real key of a balance table (inherited names like "constructor" are not). */
function isKeyOf<T extends object>(table: T, value: unknown): value is keyof T & string {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(table, value);
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH;
}

function isInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

export function isGuestId(value: unknown): value is string {
  return typeof value === 'string' && GUEST_ID_PATTERN.test(value);
}

export function parseSeq(value: unknown): number | null {
  return isInt(value, 0, Number.MAX_SAFE_INTEGER) ? value : null;
}

export function parseId(value: unknown): string | null {
  return isId(value) ? value : null;
}

/** A GameAction with every field checked, or null when anything is off. */
export function parseAction(raw: unknown): GameAction | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') return null;
  const cell = (value: unknown): value is number => isInt(value, 0, GRID_SIZE - 1);

  switch (raw.type) {
    case 'setup':
      if (typeof raw.name !== 'string' || raw.name.length > MAX_NAME_LENGTH) return null;
      if (!isKeyOf(NATIONS, raw.nation)) return null;
      return { type: 'setup', name: raw.name, nation: raw.nation as Nation };

    case 'place':
      if (!isKeyOf(BUILDINGS, raw.buildingType) || !cell(raw.row) || !cell(raw.col)) return null;
      return { type: 'place', buildingType: raw.buildingType as BuildingType, row: raw.row, col: raw.col };

    case 'move':
      if (!isId(raw.buildingId) || !cell(raw.row) || !cell(raw.col)) return null;
      return { type: 'move', buildingId: raw.buildingId, row: raw.row, col: raw.col };

    case 'remove':
    case 'upgrade':
    case 'cancel':
    case 'collect':
      if (!isId(raw.buildingId)) return null;
      return { type: raw.type, buildingId: raw.buildingId };

    case 'rush': {
      if (!RUSH_TARGETS.includes(raw.target as RushTarget)) return null;
      if (raw.id !== undefined && !isId(raw.id)) return null;
      const target = raw.target as RushTarget;
      return raw.id === undefined ? { type: 'rush', target } : { type: 'rush', target, id: raw.id };
    }

    case 'collectAll':
    case 'advanceAge':
    case 'devGrant':
      return { type: raw.type };

    case 'gather':
      if (!isId(raw.nodeId)) return null;
      return { type: 'gather', nodeId: raw.nodeId };

    case 'train': {
      if (!isId(raw.buildingId) || !isKeyOf(UNITS, raw.unit)) return null;
      if (raw.count !== undefined && !isInt(raw.count, 1, 50)) return null;
      const unit = raw.unit as UnitType;
      return raw.count === undefined
        ? { type: 'train', buildingId: raw.buildingId, unit }
        : { type: 'train', buildingId: raw.buildingId, unit, count: raw.count };
    }

    case 'cancelTraining':
      if (!isId(raw.jobId)) return null;
      return { type: 'cancelTraining', jobId: raw.jobId };

    case 'research':
      if (!isKeyOf(TECHS, raw.tech)) return null;
      return { type: 'research', tech: raw.tech as TechId };

    case 'upgradeUnit':
      if (!isKeyOf(UNITS, raw.unit)) return null;
      return { type: 'upgradeUnit', unit: raw.unit as UnitType };

    case 'bless':
      if (!isKeyOf(BLESSINGS, raw.blessing)) return null;
      return { type: 'bless', blessing: raw.blessing as BlessingId };

    case 'trade':
      if (!RESOURCES.includes(raw.from as ResourceType) || !RESOURCES.includes(raw.to as ResourceType)) return null;
      if (!isInt(raw.amount, 1, 1_000_000_000)) return null;
      return { type: 'trade', from: raw.from as ResourceType, to: raw.to as ResourceType, amount: raw.amount };

    case 'claimQuest':
      if (!isId(raw.questId)) return null;
      return { type: 'claimQuest', questId: raw.questId };

    default:
      return null;
  }
}

/**
 * A battle recording with only the known fields kept (it is stored as the
 * replay and shown to the defender). Whether the battle itself is legal is
 * decided by `simulateBattle`.
 */
export function parseCommands(raw: unknown): BattleCommand[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_BATTLE_COMMANDS) return null;
  const commands: BattleCommand[] = [];
  let last = 0;
  for (const item of raw) {
    if (!isRecord(item) || !isInt(item.tick, last, MAX_TICK)) return null;
    last = item.tick;
    if (item.type === 'end') {
      commands.push({ tick: item.tick, type: 'end' });
    } else if (item.type === 'deploy') {
      if (!isKeyOf(UNITS, item.unit)) return null;
      if (typeof item.row !== 'number' || typeof item.col !== 'number') return null;
      if (!Number.isFinite(item.row) || !Number.isFinite(item.col)) return null;
      commands.push({ tick: item.tick, type: 'deploy', unit: item.unit as UnitType, row: item.row, col: item.col });
    } else {
      return null;
    }
  }
  return commands;
}

const MAX_CHAT_INPUT = 1000;

/** An alliance request with every field checked, or null. Lengths are trimmed by the rules. */
export function parseAllianceOp(raw: unknown): AllianceOp | null {
  if (!isRecord(raw) || typeof raw.op !== 'string') return null;
  const text = (value: unknown): value is string => typeof value === 'string' && value.length <= MAX_CHAT_INPUT;
  switch (raw.op) {
    case 'list':
    case 'leave':
    case 'request':
      return { op: raw.op };
    case 'create':
      if (!text(raw.name) || !text(raw.description ?? '')) return null;
      return { op: 'create', name: raw.name, description: typeof raw.description === 'string' ? raw.description : '' };
    case 'join':
      return isId(raw.allianceId) ? { op: 'join', allianceId: raw.allianceId } : null;
    case 'kick':
      return isId(raw.memberId) ? { op: 'kick', memberId: raw.memberId } : null;
    case 'say':
      return text(raw.text) ? { op: 'say', text: raw.text } : null;
    case 'donate':
      if (!isId(raw.messageId) || !isKeyOf(UNITS, raw.unit)) return null;
      return { op: 'donate', messageId: raw.messageId, unit: raw.unit as UnitType };
    default:
      return null;
  }
}
