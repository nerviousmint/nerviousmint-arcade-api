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

Set `MONGODB_URI`, `MONGODB_DB`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `TICKET_SECRET` in `.env`, then start the API. The two GitHub values come from the development OAuth App (see [GitHub OAuth login](#github-oauth-login)). `TICKET_SECRET` signs WebSocket tickets (see [Realtime (WebSocket)](#realtime-websocket)); any long random string works, for example the output of `openssl rand -hex 32`. Use a different value in production.

```bash
npm run dev
```

The default local address is `http://localhost:3000`. `PORT` changes the port. `npm run check` checks JavaScript syntax.

The API connects to MongoDB before it starts accepting requests. On startup, it creates a unique index for user email and a seven-day TTL index for sessions.

## Calling the API

All requests from the Svelte app should go to the SvelteKit server first. SvelteKit server-side load functions and form actions call this API. The browser should not call the HTTP API directly. The one exception is the WebSocket at `/ws`, which the browser opens directly (see [Realtime (WebSocket)](#realtime-websocket)).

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

## GitHub OAuth login

Players can log in with GitHub instead of a password. The login uses GitHub's OAuth web flow and is built by hand; there is no hosted auth product such as Auth0 or Clerk. The SvelteKit app handles the redirects and checks `state` (see the frontend README). This API does the part that needs the client secret.

| Method and path | Auth | Request | Success |
|---|---|---|---|
| `POST /api/auth/github` | No | `{"code":"<code GitHub sent to the callback>"}` | `200` with `{ "user": { "id": "...", "email": "..." }, "sessionId": "..." }` |

What the API does with the code (`src/oauth.js`):

1. **Exchanges the code for an access token.** It calls `https://github.com/login/oauth/access_token` with `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. Only this server ever sees the client secret and the token; the browser never does.
2. **Reads the user's email addresses.** It calls `GET https://api.github.com/user/emails` with the token. The app asks only for the `user:email` scope, and it uses the token only for this one request. The token is not stored.
3. **Picks the email that is both primary and verified.** Other addresses are ignored, because GitHub lets anyone add an address they do not own as an unverified secondary email. The email is lowercased, as at signup.
4. **Finds the existing user with that email** and creates a normal session with the same `createSession` as password login. From here a GitHub user is exactly like any other user: the same `arcade_session` cookie, the same Bearer session, the same socket tickets.

| Status | When |
|---|---|
| `400` | Body is not JSON, or `code` is missing |
| `401` | GitHub rejected the code (bad, expired or already used), the email request failed, or the GitHub account has no verified primary email |
| `404` | No account in this app uses that email |
| `200` | Logged in |

### Same email as a password account

**GitHub login only signs in to accounts that already exist. It never creates an account.**

- If a user registered `a@example.com` with a password, and `a@example.com` is the verified primary email on their GitHub account, then "Log in with GitHub" signs them in to **that same account**. Their games and wins are the same, and their password keeps working too. One email means one user.
- If no account has that email, the API returns `404`. The frontend sends the user to the register page with the message "No arcade account uses your GitHub email yet". After they register with that email, GitHub login works for them.

We chose this because each user is identified by their email, and requiring a verified GitHub email proves the person controls it. Auto-creating accounts would give GitHub users accounts without a password and add a second kind of user that the rest of the app would have to handle. Linking by verified email keeps a single kind of user.

### Setup: separate OAuth apps for development and production

Create two OAuth Apps under GitHub → Settings → Developer settings → OAuth Apps. Each app allows only one callback URL, so local and deployed logins need different apps:

| | Development app | Production app |
|---|---|---|
| Homepage URL | `http://localhost:5173` | `https://nerviousmint-arcade.onrender.com` |
| Authorization callback URL | `http://localhost:5173/login/github/callback` | `https://nerviousmint-arcade.onrender.com/login/github/callback` |
| API env vars | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` in `.env` | same names, set in Render's Environment tab |

The client secret belongs only in this API's environment. It is never committed, and it is never given to the frontend.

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

## Realtime (WebSocket)

Liar's Dice is played over a WebSocket. The browser loads pages through SvelteKit as usual, but for live play it connects **directly** to this API at `/ws`. That socket shares the HTTP port: `ws://localhost:3000/ws` locally, `wss://<api-host>/ws` on Render. It uses the [`ws`](https://www.npmjs.com/package/ws) package.

| File | Job |
|------|-----|
| `src/tickets.js` | `POST /api/tickets`; signs and verifies tickets |
| `src/rooms.js` | In-memory room store; `POST /api/rooms`, `GET /api/rooms/:id` |
| `src/socket.js` | The `/ws` server: auth, join, start, moves, presence, heartbeat, disconnect and reconnect |
| `src/send.js` | Sends messages to players and saves finished games (used by `src/liars-dice/game.js`) |

### Tickets: how a socket knows its user

A browser WebSocket cannot send an `Authorization` header. The `arcade_session` cookie is also httpOnly, and it belongs to the frontend's domain, not the API's. So the socket proves who it is with a short-lived ticket:

1. The browser requests `GET /socket-ticket` from SvelteKit. SvelteKit reads the session cookie and calls `POST /api/tickets` with `Authorization: Bearer <sessionId>`. It returns `401` if there is no valid session.
2. The API answers `{ "ticket": "<userId>.<expiresAt>.<signature>" }`. The signature is an HMAC-SHA256 of `<userId>.<expiresAt>` keyed with `TICKET_SECRET`. The ticket expires **30 seconds** after it is issued.
3. The browser opens the socket and sends the ticket as its **first** message: `{ "type": "auth", "payload": { "ticket": "…" } }`.
4. The API recomputes the signature and checks the expiry. Only this API knows `TICKET_SECRET`, so a changed or forged ticket is rejected. If the ticket is valid, the socket is bound to that `userId` for the rest of the connection.

The socket is closed with code `4001` if the first message is not a valid `auth`, or if no `auth` arrives within 10 seconds. A ticket is not single-use; it can be used until it expires. The client fetches a fresh ticket every time it connects, so expiry never affects a connected player.

### Rooms (HTTP)

| Method and path | Body | Result |
|-----------------|------|--------|
| `POST /api/rooms` | `{ "game": "liars-dice" }` | `201 { "roomId" }`. `400` for any other game, `401` without a session. |
| `GET /api/rooms/:id` | — | `200 { id, game, status, players: [{ id, connected }] }`. `404` if the room does not exist. `409` if the game has started, or if the room is full (6 players), **unless the caller is already a player in it**. Players can always load their own room again, which is what makes reconnecting possible. |

Creating a room does not seat anyone; every player, including the creator, takes a seat by sending `join` over the socket. Rooms are kept in memory, in a `Map` keyed by room id, so each room's players and messages are isolated from every other room. Restarting the API drops rooms that are still waiting or playing. Finished games are saved to MongoDB (see below).

### Message format

Every message in both directions is JSON of the form `{ "type": string, "payload": object }`. A missing `payload` is treated as `{}`. A message that is not valid JSON, has no string `type`, or has a non-object `payload` gets an `error` reply, and the connection stays open.

**Browser → server**

| `type` | `payload` | Notes |
|--------|-----------|-------|
| `auth` | `{ ticket }` | Must be the first message |
| `join` | `{ roomId }` | Takes a seat, or returns to your old seat. Errors: room not found, game already started, room full, already in a room. |
| `start` | `{}` | Any seated player may start. Needs at least 3 connected players. Players who are offline at that moment lose their seat. |
| `bid` | `{ quantity, face }` | `quantity` must be an integer ≥ 1 and `face` an integer from 1 to 6; then the game rules apply (your turn, higher than the current bid) |
| `challenge` | `{}` | Only on your turn, and only when there is a bid |

**Server → browser**

| `type` | `payload` | Sent to |
|--------|-----------|---------|
| `presence` | `{ players: [{ id, connected }] }` | Everyone in the room, whenever someone joins, leaves or drops |
| `state` | `{ phase, turn, bid, winner, dice, players: [{ id, dicecount, connected }] }` | Each player separately. `dice` holds **only that player's own dice**; for other players only the count is sent. |
| `reveal` | `{ dice, bid, matches, bidHolds, loserId }` | Everyone, after a challenge. All dice from the round that just ended. |
| `gameover` | `{ winner }` | Everyone |
| `error` | `{ message }` | Only the player whose message was rejected; the game does not change |

`src/liars-dice/game.js` reads moves as flat objects (`message.quantity`) and builds flat messages (`{ type: 'state', phase, … }`). The room layer adapts between the two shapes. `socket.js` spreads the incoming `payload` into a flat object before calling `OnGameMessage`. `send.js` moves every field except `type` into `payload` before sending.

### Room lifecycle

`waiting` → `playing` → `finished`

- **waiting:** players join. A player who disconnects now gives up their seat.
- **playing:** set by `start`. New users can no longer join: HTTP returns `409`, and the socket replies with an `error`. Players who are already seated can always come back.
- **finished:** set when someone wins and the result is saved.

### Heartbeat, disconnects and reconnects

- **Heartbeat:** every 10 seconds the server pings every socket. A socket that has not answered the previous ping with a pong is terminated, so a dead connection is noticed within about 10–20 seconds.
- **Disconnect during a game:** the player stays in their seat with `connected: false`, and everyone gets a new `presence`. If it was that player's turn, the turn passes to the next connected player who still has dice after **20 seconds**, unless they have come back by then. When the turn moves on later, disconnected players are skipped. The game never waits forever for someone who has left.
- **Reconnect:** the client reconnects whenever its socket closes. It fetches a new ticket and sends `auth` again, then `join` with the same `roomId`. The server recognises the `userId`, puts the new socket in the player's existing seat, and sends everyone a new `presence`. It then sends that player their current private `state`: their own dice, whose turn it is and the current bid.
- **Same user, second connection:** the newest connection wins. The older socket is closed with code `4000`.

### Close codes

| Code | Meaning |
|------|---------|
| `4000` | This user connected to the room again from somewhere else (for example a second tab); this older connection was replaced |
| `4001` | Missing, invalid or expired ticket, or no `auth` message within 10 seconds |

### Saved games

When a game ends, `saveFinishedGame` inserts one document into the `liars_dice_games` collection:

```json
{ "roomId": "…", "winnerId": "…", "playerIds": ["…"], "startedAt": "…", "finishedAt": "…" }
```

A failed save is logged and is not retried.

### Known limitations

- Rooms that are waiting or in progress live only in memory and are lost when the API restarts.
- The client reconnects immediately after every close, with no backoff, and also after `4000`. If the same account opens the same room in two tabs, the tabs keep replacing each other. Use one tab per account.
