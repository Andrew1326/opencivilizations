/**
 * The `game` room: one room per connected player. All game logic lives in
 * GameSession; this file only deals with connections.
 */

import { createHash } from 'node:crypto';
import { Room, ServerError, type Client } from '@colyseus/core';
import type { ServerMessages } from '@shared/types';
import type { AllianceHub } from '../game/AllianceHub';
import { GameSession, type DefenseReport } from '../game/GameSession';
import { isGuestId, isRecord } from '../game/validate';
import type { PlayerStore } from '../store/PlayerStore';

interface RoomConfig {
  store: PlayerStore;
  alliances: AllianceHub;
  /** Enables the `devGrant` cheat. */
  dev: boolean;
}

const STATE_PUSH_MS = 60_000;
/** More messages than this in one window and the connection is dropped. */
const FLOOD_WINDOW_MS = 10_000;
const FLOOD_LIMIT = 600;
/** WebSocket close codes (Colyseus itself uses 4000, 4002 and 4010). */
export const CLOSE_REPLACED = 4101;
export const CLOSE_FLOOD = 4102;

let config: RoomConfig | null = null;
/** Every player with a live connection, by public player id. */
const online = new Map<string, GameRoom>();

/** Must be called once before the first player joins. */
export function configureGameRooms(next: RoomConfig): void {
  config = next;
}

/**
 * The id a player is known by on the server and to other players.
 * The guest id itself works as a password (whoever has it can log in), so it
 * must never appear in anything another player receives, such as a battle setup.
 */
export function publicPlayerId(guestId: string): string {
  return `p_${createHash('sha256').update(guestId).digest('hex').slice(0, 32)}`;
}

export function isOnline(playerId: string): boolean {
  const session = online.get(playerId)?.session;
  return !!session && !session.stopped;
}

export function onlineCount(): number {
  return online.size;
}

/** Save everyone (server shutdown). */
export async function stopAllSessions(): Promise<void> {
  await Promise.all([...online.values()].map((room) => room.session?.stop()));
}

async function deliverDefense(playerId: string, report: DefenseReport): Promise<boolean> {
  const session = online.get(playerId)?.session;
  return session ? session.receiveDefense(report) : false;
}

export class GameRoom extends Room {
  maxClients = 1;
  session: GameSession | null = null;
  private player: Client | null = null;
  private playerId: string | null = null;
  private received = 0;

  onCreate(): void {
    this.onMessage('*', (client, type, payload) => {
      if (client !== this.player || !this.session) return;
      this.received += 1;
      if (this.received > FLOOD_LIMIT) {
        client.leave(CLOSE_FLOOD);
        return;
      }
      void this.session.handle(String(type), payload);
    });
    this.clock.setInterval(() => { this.received = 0; }, FLOOD_WINDOW_MS);
    this.clock.setInterval(() => { void this.session?.pushState(); }, STATE_PUSH_MS);
  }

  async onJoin(client: Client, options: unknown): Promise<void> {
    if (!config) throw new ServerError(503, 'The server is not ready');
    const guestId = isRecord(options) ? options.guestId : undefined;
    if (!isGuestId(guestId)) throw new ServerError(400, 'Invalid guest id');
    const playerId = publicPlayerId(guestId);
    // One player per room, for good: an emptied room is never handed to someone else.
    void this.lock();

    // A second login takes over: the first one is saved and disconnected.
    for (let previous = online.get(playerId); previous; previous = online.get(playerId)) {
      await previous.kick();
    }

    const send = <K extends keyof ServerMessages>(type: K, payload: ServerMessages[K]): void => {
      client.send(type, payload);
    };
    const session = new GameSession(config.store, playerId, send, {
      dev: config.dev,
      isOnline,
      deliverDefense,
      alliances: config.alliances,
    });
    this.session = session;
    this.player = client;
    this.playerId = playerId;
    online.set(playerId, this);

    try {
      await session.start();
    } catch (error) {
      console.error(`[game] could not load ${playerId}`, error);
      this.release();
      throw new ServerError(503, 'Could not load your game, try again');
    }
  }

  async onLeave(client: Client): Promise<void> {
    if (client !== this.player) return;
    await this.session?.stop();
    this.release();
  }

  /** Save this player and close their connection (someone logged in with the same id). */
  async kick(): Promise<void> {
    const client = this.player;
    await this.session?.stop();
    this.release();
    this.player = null;
    if (client) {
      try {
        client.send('error', { code: 'REPLACED', message: 'You signed in somewhere else' });
        client.leave(CLOSE_REPLACED);
      } catch {
        // Already gone.
      }
    }
  }

  private release(): void {
    if (this.playerId && online.get(this.playerId) === this) online.delete(this.playerId);
  }
}
