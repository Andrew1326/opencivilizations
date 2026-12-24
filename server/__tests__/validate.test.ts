import { describe, expect, it } from 'vitest';
import type { GameAction } from '@shared/types';
import { isGuestId, parseAction, parseAllianceOp, parseCommands, parseSeq, MAX_BATTLE_COMMANDS } from '../src/game/validate';
import { publicPlayerId } from '../src/rooms/GameRoom';

describe('parseAction', () => {
  // One of every action the client can send. If the protocol grows, this list must too.
  const valid: GameAction[] = [
    { type: 'setup', name: 'Ada Lovelace', nation: 'british' },
    { type: 'place', buildingType: 'farm', row: 0, col: 39 },
    { type: 'move', buildingId: 'farm_3', row: 12, col: 7 },
    { type: 'remove', buildingId: 'farm_3' },
    { type: 'upgrade', buildingId: 'farm_3' },
    { type: 'cancel', buildingId: 'farm_3' },
    { type: 'rush', target: 'building', id: 'farm_3' },
    { type: 'rush', target: 'age' },
    { type: 'rush', target: 'research' },
    { type: 'rush', target: 'unitUpgrade' },
    { type: 'rush', target: 'training', id: 'barracks_9' },
    { type: 'collect', buildingId: 'goldMine_4' },
    { type: 'collectAll' },
    { type: 'gather', nodeId: 'n_2' },
    { type: 'advanceAge' },
    { type: 'train', buildingId: 'barracks_9', unit: 'archer' },
    { type: 'train', buildingId: 'barracks_9', unit: 'warrior', count: 50 },
    { type: 'cancelTraining', jobId: 'job_a' },
    { type: 'research', tech: 'masonry' },
    { type: 'upgradeUnit', unit: 'cavalry' },
    { type: 'bless', blessing: 'aegis' },
    { type: 'trade', from: 'gold', to: 'oil', amount: 1000 },
    { type: 'claimQuest', questId: 'age_bronze' },
    { type: 'devGrant' },
  ];

  it.each(valid.map((action) => [JSON.stringify(action), action] as const))('accepts %s', (_text, action) => {
    expect(parseAction(action)).toEqual(action);
  });

  it('covers every action type of the protocol', () => {
    const seen = new Set(valid.map((a) => a.type));
    const all: Record<GameAction['type'], true> = {
      setup: true, place: true, move: true, remove: true, upgrade: true, cancel: true, rush: true,
      collect: true, collectAll: true, gather: true, advanceAge: true, train: true, cancelTraining: true,
      research: true, upgradeUnit: true, bless: true, trade: true, claimQuest: true, devGrant: true,
    };
    expect([...seen].sort()).toEqual(Object.keys(all).sort());
  });

  it('returns a clean copy without anything extra the client attached', () => {
    const sent = { type: 'collect', buildingId: 'farm_1', admin: true, state: { crowns: 1e9 } };
    const parsed = parseAction(sent);
    expect(parsed).toEqual({ type: 'collect', buildingId: 'farm_1' });
    expect(parsed).not.toBe(sent);
  });

  it.each([
    ['null', null],
    ['a string', 'collectAll'],
    ['an array', [{ type: 'collectAll' }]],
    ['a missing type', { buildingId: 'farm_1' }],
    ['a numeric type', { type: 7 }],
    ['an id longer than any real one', { type: 'collect', buildingId: 'x'.repeat(65) }],
    ['an empty id', { type: 'collect', buildingId: '' }],
    ['a zero training order', { type: 'train', buildingId: 'b', unit: 'warrior', count: 0 }],
    ['a fractional training order', { type: 'train', buildingId: 'b', unit: 'warrior', count: 2.5 }],
    ['a zero trade', { type: 'trade', from: 'gold', to: 'food', amount: 0 }],
    ['a fractional trade', { type: 'trade', from: 'gold', to: 'food', amount: 10.5 }],
    ['a NaN cell', { type: 'move', buildingId: 'b', row: NaN, col: 1 }],
    ['a negative cell', { type: 'move', buildingId: 'b', row: -1, col: 1 }],
    ['a rush id that is not text', { type: 'rush', target: 'building', id: 12 }],
    ['an endless name', { type: 'setup', name: 'a'.repeat(65), nation: 'romans' }],
  ])('rejects %s', (_name, raw) => {
    expect(parseAction(raw)).toBeNull();
  });
});

describe('parseCommands', () => {
  it('accepts a recording and keeps only the known fields', () => {
    const raw = [
      { tick: 0, type: 'deploy', unit: 'warrior', row: -2.5, col: 10.25, extra: 'x' },
      { tick: 0, type: 'deploy', unit: 'archer', row: 42, col: 0 },
      { tick: 90, type: 'end', unit: 'warrior' },
    ];
    expect(parseCommands(raw)).toEqual([
      { tick: 0, type: 'deploy', unit: 'warrior', row: -2.5, col: 10.25 },
      { tick: 0, type: 'deploy', unit: 'archer', row: 42, col: 0 },
      { tick: 90, type: 'end' },
    ]);
    expect(parseCommands([])).toEqual([]);
  });

  it.each([
    ['not an array', { 0: { tick: 0, type: 'end' }, length: 1 }],
    ['a null entry', [null]],
    ['ticks going backwards', [{ tick: 3, type: 'end' }, { tick: 2, type: 'end' }]],
    ['a negative tick', [{ tick: -1, type: 'end' }]],
    ['a fractional tick', [{ tick: 0.5, type: 'end' }]],
    ['a tick after the battle must be over', [{ tick: 1e9, type: 'end' }]],
    ['an unknown unit', [{ tick: 0, type: 'deploy', unit: 'dragon', row: 1, col: 1 }]],
    ['__proto__ as unit', [{ tick: 0, type: 'deploy', unit: '__proto__', row: 1, col: 1 }]],
    ['an infinite position', [{ tick: 0, type: 'deploy', unit: 'warrior', row: Infinity, col: 1 }]],
    ['a missing position', [{ tick: 0, type: 'deploy', unit: 'warrior', row: 1 }]],
    ['an unknown command', [{ tick: 0, type: 'heal' }]],
    ['too many commands', Array.from({ length: MAX_BATTLE_COMMANDS + 1 }, () => ({ tick: 0, type: 'end' }))],
  ])('rejects %s', (_name, raw) => {
    expect(parseCommands(raw)).toBeNull();
  });
});

describe('ids', () => {
  it('accepts guest ids of 8 to 64 safe characters only', () => {
    expect(isGuestId('abcd1234')).toBe(true);
    expect(isGuestId('A-Z_a-z_0-9')).toBe(true);
    expect(isGuestId('x'.repeat(64))).toBe(true);
    expect(isGuestId('short')).toBe(false);
    expect(isGuestId('x'.repeat(65))).toBe(false);
    expect(isGuestId('has space1')).toBe(false);
    expect(isGuestId('drop$table')).toBe(false);
    expect(isGuestId('abcd1234\n')).toBe(false);
    expect(isGuestId(12345678)).toBe(false);
    expect(isGuestId({ $ne: null })).toBe(false);
    expect(isGuestId(undefined)).toBe(false);
  });

  it('accepts only whole, non-negative sequence numbers', () => {
    expect(parseSeq(0)).toBe(0);
    expect(parseSeq(41)).toBe(41);
    expect(parseSeq(-1)).toBeNull();
    expect(parseSeq(1.5)).toBeNull();
    expect(parseSeq('1')).toBeNull();
    expect(parseSeq(NaN)).toBeNull();
  });

  it('turns a guest id into a public id that does not give the guest id away', () => {
    const guest = 'secret_guest_id_1234';
    const id = publicPlayerId(guest);
    expect(id).toMatch(/^p_[0-9a-f]{32}$/);
    expect(id).not.toContain(guest);
    expect(publicPlayerId(guest)).toBe(id);
    expect(publicPlayerId('secret_guest_id_1235')).not.toBe(id);
  });
});

describe('parseAllianceOp', () => {
  it('accepts every well-formed request and keeps only the known fields', () => {
    expect(parseAllianceOp({ op: 'list', extra: 1 })).toEqual({ op: 'list' });
    expect(parseAllianceOp({ op: 'leave' })).toEqual({ op: 'leave' });
    expect(parseAllianceOp({ op: 'request' })).toEqual({ op: 'request' });
    expect(parseAllianceOp({ op: 'create', name: 'Wolves', description: 'hi', gold: 9 }))
      .toEqual({ op: 'create', name: 'Wolves', description: 'hi' });
    expect(parseAllianceOp({ op: 'create', name: 'Wolves' })).toEqual({ op: 'create', name: 'Wolves', description: '' });
    expect(parseAllianceOp({ op: 'join', allianceId: 'a_1' })).toEqual({ op: 'join', allianceId: 'a_1' });
    expect(parseAllianceOp({ op: 'kick', memberId: 'p_1' })).toEqual({ op: 'kick', memberId: 'p_1' });
    expect(parseAllianceOp({ op: 'say', text: 'hello' })).toEqual({ op: 'say', text: 'hello' });
    expect(parseAllianceOp({ op: 'donate', messageId: 'c1', unit: 'archer' }))
      .toEqual({ op: 'donate', messageId: 'c1', unit: 'archer' });
  });

  it('rejects anything else', () => {
    for (const bad of [
      null, 'list', [], {}, { op: 'disband' }, { op: 7 },
      { op: 'create', name: 5 }, { op: 'create', name: 'x'.repeat(1001) }, { op: 'create', name: 'Wolves', description: 5 },
      { op: 'join' }, { op: 'join', allianceId: '' }, { op: 'join', allianceId: 'x'.repeat(65) },
      { op: 'kick', memberId: 3 }, { op: 'say' }, { op: 'say', text: 'x'.repeat(1001) },
      { op: 'donate', messageId: 'c1', unit: 'dragon' }, { op: 'donate', messageId: 'c1', unit: 'constructor' },
      { op: 'donate', unit: 'archer' },
    ]) {
      expect(parseAllianceOp(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});
