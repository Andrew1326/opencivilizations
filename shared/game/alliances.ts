/**
 * Alliances: a group of players with a shared chat who lend each other troops.
 *
 * Pure rules over an `Alliance` object and the acting player's state. Each
 * function returns an error string, or null when it went through.
 */

import type {
  Alliance, AllianceMember, AllianceMessage, AllianceSummary, ArmyCounts,
  PlayerState, UnitType,
} from '../types';
import { UNITS, emptyArmy } from '../constants';
import { ageIndex } from './formulas';

export const ALLIANCE_MAX_MEMBERS = 25;
export const ALLIANCE_CHAT_LIMIT = 60;
export const ALLIANCE_CREATE_COST = 500;          // gold
export const ALLIANCE_NAME_MIN = 3;
export const ALLIANCE_NAME_MAX = 20;
export const ALLIANCE_DESCRIPTION_MAX = 120;
export const ALLIANCE_MESSAGE_MAX = 200;
export const TROOP_REQUEST_COOLDOWN = 15 * 60;    // seconds
/** Troops one member may give to a single request. */
export const DONATIONS_PER_REQUEST = 3;

/** Trim and collapse whitespace; control characters go. */
export function cleanText(text: string, max: number): string {
  return text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Army space a request for troops can take: grows with the age. */
export function reinforcementSpace(state: PlayerState): number {
  return 4 + 2 * ageIndex(state.age);
}

function snapshot(state: PlayerState): Pick<AllianceMember, 'id' | 'name' | 'nation' | 'age' | 'medals'> {
  return { id: state.id, name: state.name || 'Unknown', nation: state.nation, age: state.age, medals: state.medals };
}

export function findMember(alliance: Alliance, playerId: string): AllianceMember | undefined {
  return alliance.members.find((m) => m.id === playerId);
}

export function leaderOf(alliance: Alliance): AllianceMember | undefined {
  return alliance.members.find((m) => m.role === 'leader');
}

function push(alliance: Alliance, message: Omit<AllianceMessage, 'id'>): AllianceMessage {
  alliance.seq += 1;
  const full: AllianceMessage = { id: `c${alliance.seq.toString(36)}`, ...message };
  alliance.chat.push(full);
  if (alliance.chat.length > ALLIANCE_CHAT_LIMIT) {
    alliance.chat.splice(0, alliance.chat.length - ALLIANCE_CHAT_LIMIT);
  }
  return full;
}

function notice(alliance: Alliance, text: string, now: number): void {
  push(alliance, { at: now, from: '', fromName: '', kind: 'notice', text });
}

/** Why this player cannot found an alliance, or null. */
export function createBlocker(state: PlayerState, name: string): string | null {
  if (!state.nation) return 'Choose your nation first';
  if (state.allianceId) return 'Leave your alliance first';
  const clean = cleanText(name, ALLIANCE_NAME_MAX + 1);
  if (clean.length < ALLIANCE_NAME_MIN) return `The name needs at least ${ALLIANCE_NAME_MIN} letters`;
  if (clean.length > ALLIANCE_NAME_MAX) return `The name can have at most ${ALLIANCE_NAME_MAX} letters`;
  if (state.resources.gold < ALLIANCE_CREATE_COST) return 'Not enough gold';
  return null;
}

/** Found an alliance with this player as its leader. Returns the error instead when refused. */
export function createAlliance(
  state: PlayerState, id: string, name: string, description: string, now: number
): Alliance | string {
  const blocker = createBlocker(state, name);
  if (blocker) return blocker;
  state.resources.gold -= ALLIANCE_CREATE_COST;
  state.allianceId = id;
  const alliance: Alliance = {
    id,
    name: cleanText(name, ALLIANCE_NAME_MAX),
    description: cleanText(description, ALLIANCE_DESCRIPTION_MAX),
    members: [{ ...snapshot(state), role: 'leader', joinedAt: now, donated: 0 }],
    chat: [],
    createdAt: now,
    seq: 0,
  };
  notice(alliance, `${state.name || 'A player'} founded the alliance`, now);
  return alliance;
}

export function joinAlliance(alliance: Alliance, state: PlayerState, now: number): string | null {
  if (!state.nation) return 'Choose your nation first';
  if (state.allianceId && state.allianceId !== alliance.id) return 'Leave your alliance first';
  if (findMember(alliance, state.id)) {
    state.allianceId = alliance.id;
    return null;
  }
  if (alliance.members.length >= ALLIANCE_MAX_MEMBERS) return 'This alliance is full';
  alliance.members.push({ ...snapshot(state), role: 'member', joinedAt: now, donated: 0 });
  state.allianceId = alliance.id;
  notice(alliance, `${state.name || 'A player'} joined`, now);
  return null;
}

function removeMember(alliance: Alliance, playerId: string): void {
  const leaving = findMember(alliance, playerId);
  alliance.members = alliance.members.filter((m) => m.id !== playerId);
  // Open requests of someone who is gone can no longer be filled.
  for (const message of alliance.chat) {
    if (message.from === playerId && message.request) message.request.space = requestUsed(message);
  }
  if (leaving?.role === 'leader' && alliance.members.length > 0) {
    const heir = [...alliance.members].sort((a, b) => a.joinedAt - b.joinedAt)[0];
    heir.role = 'leader';
  }
}

/**
 * Leave the alliance. The longest-standing member inherits a leader's place.
 * Returns true when nobody is left and the alliance should be deleted.
 */
export function leaveAlliance(alliance: Alliance, state: PlayerState, now: number): boolean {
  state.allianceId = null;
  if (!findMember(alliance, state.id)) return alliance.members.length === 0;
  removeMember(alliance, state.id);
  if (alliance.members.length === 0) return true;
  notice(alliance, `${state.name || 'A player'} left`, now);
  return false;
}

/** The leader removes a member. */
export function kickMember(alliance: Alliance, leaderId: string, memberId: string, now: number): string | null {
  if (leaderOf(alliance)?.id !== leaderId) return 'Only the leader can do that';
  if (memberId === leaderId) return 'You cannot remove yourself';
  const member = findMember(alliance, memberId);
  if (!member) return 'No such member';
  removeMember(alliance, memberId);
  notice(alliance, `${member.name} was removed`, now);
  return null;
}

export function sayInAlliance(alliance: Alliance, state: PlayerState, text: string, now: number): string | null {
  if (!findMember(alliance, state.id)) return 'You are not in this alliance';
  const clean = cleanText(text, ALLIANCE_MESSAGE_MAX);
  if (!clean) return 'Write something first';
  push(alliance, { at: now, from: state.id, fromName: state.name || 'Unknown', kind: 'text', text: clean });
  return null;
}

/** Army space already taken in a request. */
export function requestUsed(message: AllianceMessage): number {
  let used = 0;
  for (const troop of message.request?.filled ?? []) used += UNITS[troop.unit].space;
  return used;
}

export function requestRoom(message: AllianceMessage): number {
  return message.request ? Math.max(0, message.request.space - requestUsed(message)) : 0;
}

/** Seconds until this player may ask for troops again. */
export function requestCooldown(state: PlayerState, now: number): number {
  const ready = state.lastTroopRequestAt + TROOP_REQUEST_COOLDOWN * 1000;
  return Math.max(0, Math.ceil((ready - now) / 1000));
}

export function requestTroops(alliance: Alliance, state: PlayerState, now: number): string | null {
  if (!findMember(alliance, state.id)) return 'You are not in this alliance';
  if (alliance.members.length < 2) return 'Nobody else is here to help yet';
  if (requestCooldown(state, now) > 0) return 'You asked not long ago';
  // An older request of the same player is closed by the new one.
  for (const message of alliance.chat) {
    if (message.from === state.id && message.request) message.request.space = requestUsed(message);
  }
  state.lastTroopRequestAt = now;
  push(alliance, {
    at: now,
    from: state.id,
    fromName: state.name || 'Unknown',
    kind: 'request',
    text: '',
    request: { space: reinforcementSpace(state), filled: [], claimed: 0 },
  });
  return null;
}

/** Why this player cannot give this troop to that request, or null. */
export function donateBlocker(
  alliance: Alliance, donor: PlayerState, messageId: string, unit: UnitType
): string | null {
  if (!findMember(alliance, donor.id)) return 'You are not in this alliance';
  const message = alliance.chat.find((m) => m.id === messageId);
  if (!message?.request) return 'That request is gone';
  if (message.from === donor.id) return 'That is your own request';
  if (!findMember(alliance, message.from)) return 'That request is gone';
  if (!Object.prototype.hasOwnProperty.call(UNITS, unit)) return 'Unknown troop';
  if ((donor.army[unit] ?? 0) <= 0) return 'You have none of those';
  if (UNITS[unit].space > requestRoom(message)) return 'There is no room for that troop';
  const given = message.request.filled.filter((troop) => troop.from === donor.id).length;
  if (given >= DONATIONS_PER_REQUEST) return 'You have given all you can to this request';
  return null;
}

/** Move one troop from the donor's army into a request. */
export function donateTroop(
  alliance: Alliance, donor: PlayerState, messageId: string, unit: UnitType
): string | null {
  const blocker = donateBlocker(alliance, donor, messageId, unit);
  if (blocker) return blocker;
  const message = alliance.chat.find((m) => m.id === messageId)!;
  donor.army[unit] -= 1;
  message.request!.filled.push({ unit, from: donor.id });
  const member = findMember(alliance, donor.id);
  if (member) member.donated += 1;
  return null;
}

/**
 * Take home the troops others have given. They join the army even beyond its
 * usual space. Returns what arrived, or null when there was nothing new.
 */
export function claimReinforcements(alliance: Alliance, state: PlayerState): ArmyCounts | null {
  const arrived = emptyArmy();
  let any = false;
  for (const message of alliance.chat) {
    const request = message.request;
    if (!request || message.from !== state.id) continue;
    for (let i = request.claimed; i < request.filled.length; i++) {
      const unit = request.filled[i].unit;
      state.army[unit] += 1;
      arrived[unit] += 1;
      any = true;
    }
    request.claimed = request.filled.length;
  }
  return any ? arrived : null;
}

/** Keep the member list's copy of a player current. Returns true when it changed. */
export function syncMember(alliance: Alliance, state: PlayerState): boolean {
  const member = findMember(alliance, state.id);
  if (!member) return false;
  const now = snapshot(state);
  if (member.name === now.name && member.medals === now.medals && member.age === now.age && member.nation === now.nation) {
    return false;
  }
  Object.assign(member, now);
  return true;
}

export function summarize(alliance: Alliance): AllianceSummary {
  return {
    id: alliance.id,
    name: alliance.name,
    description: alliance.description,
    members: alliance.members.length,
    medals: alliance.members.reduce((sum, m) => sum + m.medals, 0),
    full: alliance.members.length >= ALLIANCE_MAX_MEMBERS,
  };
}
