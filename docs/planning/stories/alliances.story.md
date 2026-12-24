# Story: Alliances

## Goal

Give players of the online game a reason to come back for each other: a group with a chat, where members lend each other troops.

## Decisions

- **Rules stay pure.** `shared/game/alliances.ts` works on an `Alliance` object and the acting player's state, like every other rule file.
- **One document per alliance**, members and the last 60 chat messages inside it. Small, and one write per change.
- **No cross-player writes.** A donated troop waits inside the request until the asker's own session collects it (at once when connected, otherwise at the next login).
- **Live updates without a second room.** The server keeps one listener per connected player and sends the whole alliance after each change.
- **Online only.** Offline there is nobody to ally with; the panel says so.

## Scope

- Found (500 gold, unique name), list, join, leave, remove a member (leader only). Leadership passes to the longest-standing member; an empty alliance is deleted.
- Chat with a short pause enforced between messages.
- Troop requests: room for 4 + 2 per age, one open request per player, 15 minutes between requests, at most 3 troops from one giver.
- Panel with Chat, Members and Top players tabs; unread badge on the dock.
- A code in Settings to continue on another device, and sensible behaviour when two devices use the same settlement.

## Acceptance

- [x] Two connected players see each other's messages and requests without reloading.
- [x] A donated troop leaves the giver's army and arrives in the asker's, exactly once, also when the asker was away.
- [x] Nothing a client sends can add troops: every donation is checked against the giver's army and the request's room.
- [x] Alliances and their chat survive a server restart (MongoDB).
- [x] `npm run build && npm test` pass in `client/` and `server/`.
- [x] Checked in a browser on desktop and phone sizes.

## Left out

Alliance wars and rankings, co-leaders, invitations, closed alliances, moderation tools.
