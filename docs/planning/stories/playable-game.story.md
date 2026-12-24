# Story: A fully playable game

## Goal

Turn the prototype (a grid you can place buildings on, plus an unfinished battle scene) into a game that can be played from the first minute to the last age, online and offline.

## Decisions

- **One rulebook.** All rules move into `shared/game` as pure functions. The server runs them with authority; the client runs the same code offline and for previews. No rule exists twice.
- **Full state, no schema sync.** The server sends the whole player state after each action. It is small and it removes a class of sync bugs.
- **Battles are recordings.** The client plays the battle with the deterministic simulation and sends the list of deployments; the server re-runs it. Replays come for free.
- **Offline mode.** With no server the game runs against localStorage, with computer rivals for raids.
- **Own content.** Names, missions, art, balance and interface are the project's own.

## Scope

- Economy: gold-only building costs, producers with collect bubbles, storage caps, workers from houses, resource nodes, crowns to finish timers.
- Ten ages with per-age building limits and level caps; building upgrades to level 10.
- 19 buildings, all with rendered art. 6 troop types with sprite sheets, plus villagers.
- Battle simulation: pathfinding, walls, ranged and splash damage, flying troops, defenses, loot, stars, three-minute limit.
- Campaign of 18 missions; raids against players or generated rivals; medals, shields, leaderboard, battle log with replays.
- Blacksmith troop upgrades, 8 technologies, 3 blessings, market trades, 8 nations, 33 goals.
- Interface: HUD, build menu, army, attack, goals, battle log, ranks, research, forge, temple, market, settings, first-run setup, battle HUD and result screen. Works with mouse and touch, at desktop and phone sizes.
- Synthesised sound effects.

## Acceptance

- [x] A new player can found a settlement, build, collect, advance an age, train troops and win the first mission without instructions beyond the goals list.
- [x] Every campaign mission is winnable with an army of its age (`npm run balance`).
- [x] The same play-through works offline and against the server, and the server state survives a reload.
- [x] A recording that deploys more troops than the player owns is refused.
- [x] `npm run build && npm test` pass in `client/` and `server/`.
- [x] Checked in a browser at 1360×820 and 390×800 (touch).

## Left out

Alliances and chat, troop donations, several server instances, real accounts (players are identified by a browser-held guest id), music.
