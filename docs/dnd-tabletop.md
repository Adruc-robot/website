# Tabletop (/dnd) — initial playable version

This module is mounted in the existing Express 5 application. It uses the same
registered users, session, MariaDB pool and migration mechanism. It introduces no
npm dependencies or separate process. Nothing is required in the capture/recipe
modules.

## Local installation

In a **development** checkout with the website's existing database configuration:

```sh
git switch feature/dnd-tabletop
npm ci
npm run migrate
npm run test:dnd
node app.js
```

Sign in using an existing website account, then visit `/dnd` or select
Projects → Tabletop. The app does not add account registration; accounts must
already exist. Back up the production database and test its migration on a
development copy before deploying. Migration 018 adds three InnoDB tables
without modifying existing tables.

## First play-through

1. Create a campaign. Its creator becomes the campaign DM regardless of their
   website role. Other existing users can join by entering the invitation code.
2. Create a map with square or hex cells. Try the optional sample layout, or use
   a blank map. Feet per cell and square diagonal policy are configurable.
3. In Design, drag an asset from the palette or tap the asset and a cell.
   Select an existing asset to reposition or erase it. Terrain can be replaced.
   Stock symbols are drawn programmatically; no downloaded art is necessary.
4. Select a token and set its name, controller, speed (feet), and initiative
   score. A token without an assigned controller is DM-only. After someone
   joins, return to the campaign page and reopen the map to refresh the roster.
5. Use Hide/Reveal cell or Hide/Reveal All to control fog. The DM sees a
   translucent overlay; players receive only revealed assets (plus their own
   token). Hidden enemies are excluded from their initiative list.
6. Switch to Game. The map becomes visible to campaign members. Select a token
   and tap its destination, or drag it. Movement is validated server-side.
7. Start initiative to enforce each token's turn and movement budget. Initiative
   uses manually entered scores, highest first. The DM or controlling player
   can advance the current turn. The DM can explicitly override distance and
   turn restrictions, but not move onto an occupied/blocked cell.
8. Open Shared Display from a DM window in Game phase. It is a read-only
   player-safe map for a second monitor or TV; the DM controls the main window.
   On mobile, tap-to-place/move replaces desktop dragging and Pan scrolls the board.

Every successful operation is stored immediately, and other clients refresh
roughly every 1.5 seconds. Revision checking prevents stale edits from silently
overwriting concurrent changes.

## Rules and scope

- Square movement: orthogonal-only, equal diagonal cost, or alternating
  1×/2× diagonal cost (5/10 ft at the default scale). Alternation persists over
  separate moves within a turn. Hex movement has six neighbors, all equal cost.
- Walls, closed doors, trees, boulders, containers, water, and other tokens are
  impassable. The pathfinder avoids blocked cells and diagonal corner-cutting.
  Rubble and thickets cost double. Player paths cannot enter hidden cells.
- During initiative, a token can spend up to its configured speed each turn.
  Outside initiative, exploration is unrestricted by a turn budget but still
  obeys blocking terrain. Movement finds the cheapest legal route to a selected
  destination, rather than tracking a custom waypoint path.
- This is a tabletop movement abstraction, not a comprehensive D&D rules engine.
  All tokens currently occupy one cell. Dash, flying, swimming, climbing,
  squeezing, allied pass-through, opportunity attacks, and special effects are
  not automated. Dice, HP, character sheets and combat automation are excluded.
- Manual fog is shared by all players, not per-character sight. There is no
  dynamic lighting. Player-facing API responses omit concealed assets.
- Initial scope does not include map/campaign deletion, undo/redo, custom
  asset uploads, campaign member removal or multiple DM roles. Invite reset
  invalidates the old join code, but does not remove existing members.
- Current website uses express-session's default in-memory session store.
  Use HTTPS, secure session cookies and a production-ready session store before
  exposing accounts/tabletop to the public internet; this module does not
  change the website's authentication configuration.

## Verification

`npm run test:dnd` runs the pure rules engine and route-handler tests with a
mock database. Run the following smoke test against your development MariaDB
instance and actual website session:

- Sign in to two existing accounts in different browsers. Create a campaign,
  join with its code, create and edit a sample map, reload, verify persistence.
- Assign a token to the second user. Verify they cannot see the map in Design
  or create/edit maps, then switch to Game.
- Apply fog, move the player token, and confirm both browsers update.
  Start initiative and verify speed, wrong-turn and blocked-cell rejection.
- Test an uninvited third account and Shared Display.
- Verify drag/drop and touch placement/movement on real desktop/phone browsers,
  including a hex map and zoom/pan.
- Verify existing recipe and time-lapse pages are unaffected.
