/**
 * OpenCivilizations - entry point.
 *
 * Connects to the game server when there is one; otherwise the same game
 * runs offline against a save in this browser.
 */

import Phaser from 'phaser';
import './ui/style.css';
import { app } from './app';
import { Boot } from './game/scenes/Boot';
import { MainMap } from './game/scenes/MainMap';
import { Battle } from './game/scenes/Battle';
import type { GameBackend } from './net/Backend';
import { LocalBackend } from './net/LocalBackend';
import { RemoteBackend } from './net/RemoteBackend';
import { setGame } from './ui/dom';
import { initHud } from './ui/hud';
import { initPanels } from './ui/panels';
import { initBattleHud } from './ui/battleHud';

/** Set once this browser has played on a server: from then on offline is a choice, not a fallback. */
const PLAYED_ONLINE_KEY = 'opencivilizations_played_online';
const RETRY_SECONDS = 5;

/**
 * The server cannot be reached, but this player's settlement lives there.
 * Keep trying; starting a separate offline game is up to them.
 */
function waitForServer(): Promise<GameBackend> {
  const note = document.getElementById('loading-note');
  const offline = document.getElementById('loading-offline');
  return new Promise((resolve) => {
    let done = false;
    const finish = (backend: GameBackend): void => {
      if (done) return;
      done = true;
      note?.classList.add('hidden');
      offline?.classList.add('hidden');
      resolve(backend);
    };
    const attempt = (): void => {
      if (done) return;
      RemoteBackend.connect().then(finish, () => {
        if (note) note.textContent = 'The game server is not answering. Trying again…';
        note?.classList.remove('hidden');
        offline?.classList.remove('hidden');
        window.setTimeout(attempt, RETRY_SECONDS * 1000);
      });
    };
    offline?.addEventListener('click', () => finish(new LocalBackend(import.meta.env.DEV)), { once: true });
    attempt();
  });
}

async function chooseBackend(): Promise<GameBackend> {
  const params = new URLSearchParams(location.search);
  const wantsOffline = params.has('offline') || import.meta.env.VITE_OFFLINE === '1';
  if (wantsOffline) return new LocalBackend(import.meta.env.DEV);
  try {
    const backend = await RemoteBackend.connect();
    localStorage.setItem(PLAYED_ONLINE_KEY, '1');
    return backend;
  } catch (error) {
    if (localStorage.getItem(PLAYED_ONLINE_KEY)) {
      const backend = await waitForServer();
      if (backend.online) localStorage.setItem(PLAYED_ONLINE_KEY, '1');
      return backend;
    }
    console.info('No game server, playing offline:', (error as Error).message);
    return new LocalBackend(import.meta.env.DEV);
  }
}

async function start(): Promise<void> {
  const backend = await chooseBackend();
  app.start(backend);

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#24462c',
    scene: [Boot, MainMap, Battle],
    scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
    render: { antialias: true, roundPixels: false },
    input: { activePointers: 3 },
    disableContextMenu: true,
  });
  setGame(game);

  // The interface needs the textures (unit portraits), so it starts with the map.
  game.events.once('map-ready', () => {
    initPanels();
    initBattleHud();
    initHud();
  });

  if (import.meta.env.DEV) {
    (window as unknown as { __game: Phaser.Game; __app: typeof app }).__game = game;
    (window as unknown as { __app: typeof app }).__app = app;
  }
}

void start();
