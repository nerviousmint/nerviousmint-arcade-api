# irensuzy-arcade-api

Project 3 Battleship backend. Node.js runs the service, Hono handles HTTP routes, MongoDB stores users, sessions, and games, and `@irensuzy/arcade-core` provides the shared game rules.

## Requirements

- Node.js 20 or newer
- MongoDB running locally or a MongoDB Atlas database

## Local setup

```bash
npm install
cp .env.example .env
```

Set `MONGODB_URI` and `MONGODB_DB` in `.env`, then start the API:

```bash
npm run dev
```

The default local address is `http://localhost:3000`. `PORT` changes the port. `npm run check` checks JavaScript syntax.

The API connects to MongoDB before it starts accepting requests. On startup, it creates a unique index for user email and a seven-day TTL index for sessions.

## Calling the API

All requests from the Svelte app should go to the SvelteKit server first. SvelteKit server-side load functions and form actions call this API. The browser should not call this API directly.

Authenticated requests use this header:

```http
Authorization: Bearer <sessionId>
```

The session ID comes from a successful login response. SvelteKit stores it in an HttpOnly cookie and forwards it when making server-side API requests.

JSON error responses use this shape:

```json
{"error":"A readable error message"}
```

## Authentication endpoints

| Method and path | Auth | Request | Success |
|---|---|---|---|
| `POST /api/auth/signup` | No | `{"email":"a@example.com","password":"password123"}` | `201` with `{ "user": { "id": "...", "email": "a@example.com" } }` |
| `POST /api/auth/login` | No | `{"email":"a@example.com","password":"password123"}` | `200` with `{ "user": { "id": "...", "email": "a@example.com" }, "sessionId": "..." }` |
| `POST /api/auth/logout` | Yes | No body | `200` with `{ "ok": true }` |
| `GET /api/auth/me` | Yes | No body | `200` with `{ "user": { "id": "...", "email": "a@example.com" } }` |

Signup and login trim whitespace and convert email to lowercase. Passwords must be at least eight characters. The database stores a bcrypt hash, never the submitted password. Registering an email that already exists returns `409`.

## Game endpoints

| Method and path | Auth | Request | Success |
|---|---|---|---|
| `GET /api/games` | Yes | No body | `200` with `{ "waiting": [...], "mine": [...] }` |
| `POST /api/games` | Yes | No body | `201` with `{ "id": "..." }` |
| `GET /api/games/:id` | Depends on game status | No body | `200` with the caller's player view, or a public finished-game view |
| `POST /api/games/:id/players` | Yes | No body | `201` with `{ "id": "..." }` |
| `POST /api/games/:id/shots` | Yes | `{"x":3,"y":5}` | `201` with `{ "result":"hit", "status":"playing", "turn":"...", "winner":null }` |

### Game list response

Each game summary contains its ID, status, and player IDs and emails. A waiting game appears under `waiting` for users who can join it. A user's own games appear under `mine`.

```json
{
  "waiting": [
    {
      "id": "game-id",
      "status": "waiting",
      "players": [{ "id": "player-id", "email": "a@example.com" }]
    }
  ],
  "mine": []
}
```

### Player game view

A participating player receives `ownBoard` with their ship names and shot results. `opponentBoard` contains only `shot` and `sunk` fields, so unexposed opponent ship locations are not sent to the caller. `ownSunkShips` and `opponentSunkShips` list fully sunk ships.

```json
{
  "id": "game-id",
  "status": "playing",
  "turn": "player-id",
  "winner": null,
  "ownBoard": [[{"ship":"carrier","shot":null}]],
  "opponentBoard": [[{"shot":null,"sunk":false}]],
  "ownSunkShips": [],
  "opponentSunkShips": []
}
```

The example shows one cell for readability. Actual boards have 10 rows and 10 columns. Coordinates use `x` for column and `y` for row, so a board cell is accessed as `board[y][x]`.

### Finished game view for visitors

A visitor without a session, or a signed-in user who is not a participant, may read the game after it is finished. This response contains the public shot history for both boards. It does not contain ship-location fields.

```json
{
  "id": "game-id",
  "status": "finished",
  "winner": "player-id",
  "players": [
    { "id": "player-1-id", "email": "a@example.com" },
    { "id": "player-2-id", "email": "b@example.com" }
  ],
  "board1": [[{"shot":"miss","sunk":false}]],
  "board2": [[{"shot":"hit","sunk":true}]],
  "sunkShips": { "player1": [], "player2": ["destroyer"] }
}
```

As above, each board contains 100 cells. Finished games are read-only. Participants continue to receive their player-specific view.

## cURL examples

Replace the placeholder session IDs and game ID with values returned by login and create-game requests. Run these commands against a local API or replace `http://localhost:3000` with the deployed API URL.

```bash
API_URL=http://localhost:3000
```

Sign up and log in as player A. The login response contains the session ID to use in `SESSION_A`.

```bash
curl -i -X POST "$API_URL/api/auth/signup" \
  -H 'Content-Type: application/json' \
  -d '{"email":"a@example.com","password":"password123"}'

curl -i -X POST "$API_URL/api/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"email":"a@example.com","password":"password123"}'

SESSION_A=<session-id-from-login>

curl -i "$API_URL/api/auth/me" \
  -H "Authorization: Bearer $SESSION_A"

curl -i "$API_URL/api/games" \
  -H "Authorization: Bearer $SESSION_A"

curl -i -X POST "$API_URL/api/games" \
  -H "Authorization: Bearer $SESSION_A"
```

Copy the returned game ID into `GAME_ID`. Then sign up and log in as player B, and copy B's session ID into `SESSION_B`.

```bash
GAME_ID=<game-id-from-create>

curl -i -X POST "$API_URL/api/auth/signup" \
  -H 'Content-Type: application/json' \
  -d '{"email":"b@example.com","password":"password123"}'

curl -i -X POST "$API_URL/api/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"email":"b@example.com","password":"password123"}'

SESSION_B=<session-id-from-login>

curl -i -X POST "$API_URL/api/games/$GAME_ID/players" \
  -H "Authorization: Bearer $SESSION_B"

curl -i "$API_URL/api/games/$GAME_ID" \
  -H "Authorization: Bearer $SESSION_B"
```

After B joins, A has the first turn. Replace the example coordinates with any unshot coordinate from 0 to 9, then use the current player's session ID.

```bash
curl -i -X POST "$API_URL/api/games/$GAME_ID/shots" \
  -H "Authorization: Bearer $SESSION_A" \
  -H 'Content-Type: application/json' \
  -d '{"x":3,"y":5}'
```

Log out after finishing requests that need A's session.

```bash
curl -i -X POST "$API_URL/api/auth/logout" \
  -H "Authorization: Bearer $SESSION_A"
```

## Validation and status codes

| Status | Meaning in this API |
|---|---|
| `200` | Successful read or action response |
| `201` | Signup, new game, join, or accepted shot |
| `400` | Invalid JSON, missing credentials, invalid email/password, or invalid shot coordinates |
| `401` | Authentication is required or the session is invalid |
| `403` | The signed-in user is not allowed to access an active game |
| `404` | Game ID does not exist |
| `409` | Email already exists, game cannot be joined, wrong turn, repeated shot, or game is finished |
| `500` | Unexpected server error |

A guest receives `401` when requesting an active game. A signed-in nonparticipant receives `403`. After the game is finished, both may read its public finished-game view. Attempts to shoot after the game ends return `409`.

## Example flow

1. Sign up and log in as player A. Keep the returned session ID on the SvelteKit server.
2. Create a game as A and keep its returned ID.
3. Sign up and log in as player B, then join the game with the game ID.
4. Load the game as either participant to receive that player's view.
5. The player whose ID matches `turn` sends a shot with integer coordinates from `0` to `9`.
6. Refresh the game view to see the latest state. The server decides the hit or miss, records the shot, and changes the turn.

## Liar’s Dice (live game)

Rules live in `@irensuzy/arcade-core`. This API file is `src/liars-dice/game.js`. Rooms and WebSockets are not in this file.

**Rules used:** 3–6 players (6 TBD). Each player starts with 5 dice. Ones are wild except when the bid is on 1s. A bid is `{ quantity, face }` and must go up in quantity, or keep quantity and raise face. A challenge holds if matching dice ≥ the bid (equal counts). The loser loses one die. Last player with dice wins. If the current player is disconnected for 20 seconds (TBD), turn passes to the next online player who still has dice.

**What the room layer should call**

| Export | When |
|--------|------|
| `onGameStart(room)` | Someone starts the game |
| `OnGameMessage(room, playerId, message)` | A player sends `bid` or `challenge` |
| `onPlayerDisconnect(room, playerId)` | A player drops |
| `onPlayerReconnect(room, playerId)` | A player comes back |
| `viewFor(room, playerId)` | Build that player’s private `state` |

`room.game` holds dice, turn, bid, phase (`play` / `over`), winner, turnCount. `room.players` is `{ id, connected }[]`.

甲 provides (see `src/send.js` until the real room layer exists):

- `sendToPlayer(room, userId, msg)` — one player (reconnect)
- `sendToEachPlayer(room, buildMessage)` — each player gets `buildMessage(playerId)` (private `state`)
- `sendToRoom(room, msg)` — whole room (`reveal`, `gameover`)
- `saveFinishedGame(room, { winnerId, players, finishedAt })`

**Messages**

Player → server: `{ type: 'bid', quantity, face }` or `{ type: 'challenge' }`.

Server → player:

- `state` — your dice only; others show dice count and connected
- `reveal` — all dice for the round that just ended
- `gameover` — `{ winner }`
- illegal moves return `{ error }` and do not change the game

