# OpenCivilizations

A browser strategy game in the base-building genre (inspired by games like *DomiNations*, with its own name, art, units, balance and campaign). Found a settlement in the Stone Age, grow its economy, lead it through ten ages, raise an army and raid rival bases.

It runs in any modern browser, on desktop and on phones, online against a server or offline with the save kept in the browser.

## Play it

```bash
# 1. Client only: offline game, saved in this browser
cd client
npm install
npm run dev            # http://localhost:11300
```

With no server running the game starts in offline mode by itself. `?offline` in the address forces it.

```bash
# 2. With the server: accounts, rival players, leaderboard
docker compose up -d   # MongoDB on 127.0.0.1:27037 (from the repo root)
cd server
npm install
npm run dev            # ws://localhost:2567

cd ../client
npm run dev            # connects to the server on the same host
```

No Docker? `MONGODB_URI=memory npm run dev` runs the server without a database (nothing is saved between restarts).

```bash
# 3. One port, production style
cd client && npm run build
cd ../server && npm run build && npm start   # serves the built client and the game on :2567
```

Settings live in `server/.env` (see `server/.env.example`) and, for the client, `VITE_SERVER_URL` if the server is somewhere else.

## How the game works

- **Base.** Place buildings on a 40×40 isometric field. Buildings cost gold and need a free worker; houses add workers. Walls are drawn by dragging.
- **Economy.** Farms, gold mines and (later) oil wells fill up over time; tap the bubble to collect. Storage is limited by the Town Center's age and by storehouses. Berry bushes and ore appear around the field to gather.
- **Ages.** Ten ages from Stone to Digital. Each one raises level caps and building limits and unlocks new buildings. The Town Center's look changes with the age.
- **Army.** Warriors, archers and catapults from the barracks, cavalry from the stable, tanks from the factory, bombers from the airfield. Troops that survive a battle come home.
- **Battles.** Scout a base, then drop troops around it. They pick targets and find their own way; walls must be broken or shot over. Stars: half the base, the Town Center, everything. Battles last up to three minutes.
- **Campaign.** 18 missions of growing strength, each paying loot and crowns.
- **Raids.** Scout rivals of about your strength (other players online, computer rivals otherwise), win medals, take loot. Being raided gives you a shield.
- **Growth.** Blacksmith improves troops, library and university research eight technologies, the temple gives timed blessings, the market trades resources. 33 goals guide a new player and pay crowns, which finish timers early.
- **Nations.** Eight nations with different bonuses, chosen at the start.
- **Alliances** (online). Found or join an alliance of up to 25 players, chat, ask for troops and give yours to others.
- **Another device.** Settings shows a code for your settlement; enter it on another device to carry on there.

## Layout

```text
shared/            the game itself: pure, deterministic TypeScript used by both sides
  constants.ts       every number: buildings, units, ages, nations, costs
  types.ts           state, actions, battle and network message types
  game/
    state.ts         new game, timers, migration
    actions.ts       everything a player can do, validated
    formulas.ts      costs, caps, rates, bonuses
    battle.ts        the battle simulation (fixed 20 ticks/s, seeded)
    bases.ts         campaign missions and generated rival bases
    raids.ts         battle setup and outcome
    alliances.ts     alliances, chat and troop donations
    quests.ts        goals
client/            Phaser 3 scenes + plain HTML interface
  src/game/          scenes (Boot, MainMap, Battle), sprites, camera, terrain, effects
  src/ui/            HUD, panels, battle interface, icons, styles
  src/net/           LocalBackend (offline) and RemoteBackend (server)
server/            Node + Colyseus + MongoDB
  src/game/          GameSession: one player's logic on the shared core
  src/rooms/         the Colyseus room (thin)
  src/store/         MongoDB and in-memory stores for players and alliances
blender/           scripts that model and render every sprite
docs/              architecture and planning
```

The client never decides anything. It sends actions; the server applies them with the same shared code the offline mode uses. A battle is played on the client and sent as a recording of deployments, which the server re-runs to check the result. The same recording is the replay.

## Tests

```bash
cd client && npm run build && npm test     # typecheck, bundle, unit tests
cd server && npm run build && npm test     # includes the whole shared core
cd server && npm run balance               # plays the campaign headless and prints results
```

## Art

Every building, prop and unit is modelled in code and rendered with Blender (`blender/`), then cropped into `client/public/assets`. After adding building art run `node client/scripts/gen-building-manifest.mjs`.

```bash
blender --background --python blender/render_building.py -- --age medieval --building castle --no-ground --no-shadow
blender --background --python blender/render_unit.py -- --unit warrior --anim move
python3 blender/render_props.py                      # trees, rubble, scaffolding…
python3 blender/crop_building_assets.py              # crop new building renders
```

Set `CYCLES_DEVICE=CPU` to keep the GPU free while rendering.

## Not built yet

Accounts with a password or e-mail (a settlement is tied to the code in the browser), more than one server instance, music, paid currency. See `docs/planning/backlog.md`.
