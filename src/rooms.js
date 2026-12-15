import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { getCurrentSession } from './auth.js';
import { max_players } from './liars-dice/game.js';

// all rooms live in memory: roomId -> room
// room.game is reserved for liars-dice/game.js, so the game name is room.gameName
// put rooms in memory instead of MongoDB for better performance
export const rooms = new Map();

export function createRoom(createdBy) {
    const room = {
        id: randomUUID(),
        gameName: 'liars-dice',
        status: 'waiting',          // waiting -> playing -> finished
        createdBy,
        players: [],                // [{ id, connected }]  (shape game.js expects)
        sockets: new Map(),         // playerId -> that player's current WebSocket
        game: null,                 // filled by onGameStart
        createdAt: new Date(),
        startedAt: null
    };
    rooms.set(room.id, room);
    return room;
}

// what the HTTP API may show about a room (no sockets, no dice)
export function publicRoom(room) {
    return {
        id: room.id,
        game: room.gameName,
        status: room.status,
        players: room.players.map((player) => ({ id: player.id, connected: player.connected }))
    };
}

export const roomRoutes = new Hono();

// POST /api/rooms  body: { game: 'liars-dice' }  ->  201 { roomId }
roomRoutes.post('/', async (context) => {
    const session = await getCurrentSession(context);
    if (!session) return context.json({ error: 'Authentication required' }, 401);

    let body;
    try {
        body = await context.req.json();
    } catch {
        return context.json({ error: 'Request body must be JSON' }, 400);
    }
    if (body?.game !== 'liars-dice') return context.json({ error: 'Unknown game' }, 400);

    const room = createRoom(session.user._id);
    return context.json({ roomId: room.id }, 201);
});

// GET /api/rooms/:id  ->  200 room | 404 not found | 409 started or full
roomRoutes.get('/:id', async (context) => {
    const session = await getCurrentSession(context);
    if (!session) return context.json({ error: 'Authentication required' }, 401);

    const room = rooms.get(context.req.param('id'));
    if (!room) return context.json({ error: 'Room not found' }, 404);

    const userId = session.user._id;
    const isMember = room.players.some((player) => player.id === userId);
    // members may always come back (reconnect); strangers only while waiting
    if (!isMember && room.status !== 'waiting') {
        return context.json({ error: 'This game has already started' }, 409);
    }
    if (!isMember && room.players.length >= max_players) {
        return context.json({ error: 'This room is full' }, 409);
    }
    return context.json(publicRoom(room), 200);
});
