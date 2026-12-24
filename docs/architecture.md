# OpenCivilizations Architecture

A browser strategy game: build a base, advance through ages, train an army, raid other bases.

## The shape of it

```
                 shared/  (pure TypeScript, no I/O)
        constants · types · game/{state, actions, formulas,
                  battle, bases, raids, quests}
                 ▲                              ▲
                 │ same code                    │ same code
┌────────────────┴───────────┐    ┌─────────────┴──────────────┐
│ client/                    │    │ server/                    │
│  Phaser 3 scenes           │    │  GameRoom (Colyseus)       │
│  HTML interface            │ ws │  GameSession (per player)  │
│  net/RemoteBackend ────────┼────┼─►                          │
│  net/LocalBackend          │    │  PlayerStore: Mongo|memory │
│   (offline, localStorage)  │    └────────────────────────────┘
└────────────────────────────┘
```

All rules live in `shared/`. The server runs them for real; the client runs the same code only to play offline, to preview what is allowed (so a button can be greyed out before the server refuses) and to play out battles.

## Core principle: the server decides

The client sends what the player wants, never a result.

```typescript
// The whole client -> server vocabulary
room.send('action', { seq, action: { type: 'collect', buildingId } });
room.send('findMatch', { skip });
room.send('startMission', { missionId });
room.send('battleBegin', { battleId });
room.send('battleEnd', { battleId, commands });
room.send('leaderboard', {});
room.send('alliance', { op: 'say', text });   // list, create, join, leave, kick, say, request, donate
```

The server validates every payload (`server/src/game/validate.ts`), applies it with `applyAction` under a per-player lock, saves, and sends back the full `state`. There is no schema sync: state is small and changes only on actions.

## State and time

`PlayerState` (see `shared/types.ts`) is one plain JSON object: resources, buildings, nodes, army, training queue, research, campaign progress, goals, battle log.

Nothing ticks on the server. Timers are stored as timestamps and `advance(state, now)` finishes whatever is due; every action calls it first. Producers store "last collected at" and their contents are computed from the time elapsed, capped by their internal buffer. A player who was away for a day is brought up to date by the first call after login.

The client keeps a clock offset from the server's `now` and calls the same `advance` locally, only so countdowns end on screen at the right moment.

## Actions

`applyAction(state, action, now)` in `shared/game/actions.ts` is the single entry point for everything a player does at home: setup, place, move, remove, upgrade, cancel, rush, collect, gather, advanceAge, train, cancelTraining, research, upgradeUnit, bless, trade, claimQuest. It returns `{ ok, error, events }`; events drive on-screen feedback (floating numbers, sounds).

Formulas (costs, caps, rates, bonuses from nation, research and blessings) are in `shared/game/formulas.ts`; every number they use is in `shared/constants.ts`.

## Battles

A battle is a deterministic simulation: `createBattle(setup)` then `step(sim)` 20 times a second for at most 180 seconds. It uses only `+ - * /` and `sqrt` and a seeded generator, so every machine gets the same result.

1. The server builds a `BattleSetup` (defender's buildings, attacker's army and bonuses, seed) and sends it.
2. The client plays it. Each troop the player drops is recorded as `{ tick, type: 'deploy', unit, row, col }`.
3. At the end the client sends the recording. The server runs `simulateBattle(setup, commands)` and applies that result, whatever the client claims. An impossible recording is refused.
4. The recording is stored in the battle log: replays are the same simulation run again.

The server also checks that a battle did not finish faster than its length in real time.

Inside the simulation: troops choose targets by preference (any / defenses), walk with A* on a 46×46 grid (the field plus a margin), treat walls as passable-at-a-cost and break through when that is the shorter way, ranged troops shoot over walls, bombers fly over everything. Towers, castles and the Town Center shoot the nearest troop in range. Stars: 50% of buildings, the Town Center, 100%.

Opponents are other players (their current base, when they are not shielded or online), computer rivals generated from a seed (`generateBot`), or the 18 campaign missions (`CAMPAIGN`).

Walking out of a battle that has begun (closing the tab, starting another one) is a defeat: the troops taken along are lost, and a raid costs medals. Going on a raid drops the attacker's own shield. While one attacker is scouting or fighting a player's base, nobody else is offered it, so the same loot is never paid twice.

What the design does not prevent: the client sees the whole base before the first troop is dropped, so a patient cheat could work out a good attack offline. The five-minute scouting limit bounds that.

## Alliances

Rules are in `shared/game/alliances.ts`, like everything else: founding (costs gold), joining, leaving (the longest-standing member inherits the leadership, an empty alliance is deleted), removing a member, chat (the newest 60 messages are kept), and requests for troops.

A request is a chat message with room for a few troops, more in later ages. Giving a troop takes it out of the giver's army and puts it in the request. The asker's own session moves it into their army: at once when they are connected, at their next login otherwise. So no session ever writes into another player's state.

On the server an alliance is one document. `AllianceHub` makes changes to it one at a time and sends the new version to every member who is connected, which is all the "real time" the chat needs.

## Client

- `src/app.ts` — one object holding the backend and a small event bus between the scenes and the interface.
- `src/net/` — `GameBackend` interface with two implementations. `main.ts` tries the server and falls back to offline.
- `src/game/scenes/MainMap.ts` — draws the state: buildings, construction, collect bubbles, nodes, villagers; turns taps into actions; placement ghost; wall painting.
- `src/game/scenes/Battle.ts` — steps the shared simulation with a fixed timestep and interpolates between ticks; draws troops, shots, damage, rubble.
- `src/ui/` — the interface is plain HTML over the canvas. Panels are functions from state to HTML and are redrawn only when their HTML changes; countdowns update in place.

Isometric projection (`src/game/iso.ts`): grid (row, col) → world `x = (col − row)·32`, `y = (col + row)·16`. Draw order is `(row + col)`.

Art that is missing is not an error: buildings fall back to a coloured footprint, units to a small figure.

## Server

- `rooms/GameRoom.ts` — one room per connection. The guest id from the browser acts as the password (it is 128 random bits, and Settings shows it as the code for another device); the public player id is a hash of it. Logging in a second time closes the first connection, which is told so and does not reconnect by itself.
- `game/GameSession.ts` — everything a connected player can do, with no Colyseus in it, so it is tested directly.
- `game/AllianceHub.ts` — serialised changes to alliances and news of them for connected members.
- `store/` — players and alliances, each with a MongoDB and an in-memory implementation behind one interface.
- `index.ts` — Express + Colyseus, `/health`, serves `client/dist` when it exists, saves everyone on shutdown.

One server instance only: the locks, the list of who is online, the holds on bases under attack and the alliance news are all in process memory.

A browser that has played online does not fall back to an offline game when the server is down: it waits and retries, with a button to play offline instead.

## Testing

The shared core is tested through the server's test suite (`server/__tests__/core`). `GameSession`, the stores and payload validation have their own tests. Client tests cover projection, wall tiling, the building catalog and the offline backend. `npm run balance` in `server/` plays every campaign mission with typical armies and prints the outcome, which is how difficulty is tuned.
