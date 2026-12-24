/**
 * OpenCivilizations server: HTTP + WebSocket entry point.
 */

import 'dotenv/config';
import { existsSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { DEFAULT_SERVER_PORT } from '@shared/constants';
import { GameRoom, configureGameRooms, onlineCount, stopAllSessions } from './rooms/GameRoom';
import { AllianceHub } from './game/AllianceHub';
import { MemoryPlayerStore } from './store/MemoryPlayerStore';
import { MongoPlayerStore } from './store/MongoPlayerStore';
import type { PlayerStore } from './store/PlayerStore';
import { MemoryAllianceStore, MongoAllianceStore, type AllianceStore } from './store/AllianceStore';

const DEFAULT_MONGODB_URI = 'mongodb://localhost:27037/opencivilizations';
/** A full battle recording is far below this; Colyseus' own default (4 KB) is not. */
const MAX_MESSAGE_BYTES = 256 * 1024;

const port = Number.parseInt(process.env.PORT ?? '', 10) || DEFAULT_SERVER_PORT;
const mongoUri = process.env.MONGODB_URI || DEFAULT_MONGODB_URI;
const dev = process.env.NODE_ENV !== 'production';
/** Comma-separated origins allowed to connect; empty means any. */
const allowedOrigins = (process.env.CORS_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

async function openStore(): Promise<{ store: PlayerStore; alliances: AllianceStore; kind: 'memory' | 'mongo' }> {
  if (mongoUri === 'memory') {
    console.warn('==============================================================');
    console.warn(' MONGODB_URI=memory: players are kept in RAM only.');
    console.warn(' NOTHING IS SAVED. Every restart wipes all progress.');
    console.warn('==============================================================');
    return { store: new MemoryPlayerStore(), alliances: new MemoryAllianceStore(), kind: 'memory' };
  }
  try {
    const store = await MongoPlayerStore.connect(mongoUri);
    const alliances = await MongoAllianceStore.connect(mongoUri);
    console.log(`MongoDB connected (${mongoUri.replace(/\/\/[^@/]*@/, '//***@')})`);
    return { store, alliances, kind: 'mongo' };
  } catch (error) {
    console.error(`Could not reach MongoDB at ${mongoUri.replace(/\/\/[^@/]*@/, '//***@')}`);
    console.error('Start it with `docker compose up -d` in the repo root, or run with MONGODB_URI=memory.');
    throw error;
  }
}

/** `client/dist` if the client has been built (works from src/ and from dist/). */
function findClientDist(): string | null {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(dir, 'client', 'dist');
    if (existsSync(path.join(candidate, 'index.html'))) return candidate;
    dir = path.dirname(dir);
  }
  return null;
}

function originAllowed(origin: string | undefined): boolean {
  return allowedOrigins.length === 0 || (!!origin && allowedOrigins.includes(origin));
}

async function main(): Promise<void> {
  const { store, alliances, kind } = await openStore();
  configureGameRooms({ store, alliances: new AllianceHub(alliances), dev });

  const app = express();
  app.disable('x-powered-by');

  app.get('/health', (_req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.json({ status: 'ok', store: kind, online: onlineCount(), uptime: Math.round(process.uptime()), timestamp: Date.now() });
  });

  const clientDist = findClientDist();
  if (clientDist) {
    app.use(express.static(clientDist));
    app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
    console.log(`Serving the client from ${clientDist}`);
  }

  const httpServer = createServer(app);
  const gameServer = new Server({
    greet: false,
    transport: new WebSocketTransport({
      server: httpServer,
      maxPayload: MAX_MESSAGE_BYTES,
      verifyClient: (info: { origin?: string }) => originAllowed(info.origin),
    }),
  });

  // Colyseus answers its own matchmaking requests (POST /matchmake/...) and
  // echoes the caller's origin; narrow that down when a list is configured.
  if (allowedOrigins.length > 0) {
    const defaults = matchMaker.controller.DEFAULT_CORS_HEADERS;
    matchMaker.controller.getCorsHeaders = (req: IncomingMessage) => {
      const origin = req.headers.origin;
      return { ...defaults, 'Access-Control-Allow-Origin': originAllowed(origin) ? (origin as string) : allowedOrigins[0] };
    };
  }

  gameServer.define('game', GameRoom);

  // SIGINT/SIGTERM: Colyseus closes every room (each one saves its player),
  // then this runs.
  gameServer.onShutdown(async () => {
    await stopAllSessions();
    await store.close();
    await alliances.close();
    console.log('Players saved, server stopped');
  });

  await gameServer.listen(port);
  console.log(`OpenCivilizations server on http://localhost:${port} (${dev ? 'development' : 'production'})`);
}

main().catch((error) => {
  console.error('Failed to start the server:', error);
  process.exit(1);
});
