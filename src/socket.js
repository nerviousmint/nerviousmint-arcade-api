import { WebSocketServer } from 'ws';
import { verifyTicket } from './tickets.js';
import { rooms } from './rooms.js';
import { sendToRoom } from './send.js';
import {
    min_players,
    max_players,
    onGameStart,
    OnGameMessage,
    onPlayerDisconnect,
    onPlayerReconnect
} from './liars-dice/game.js';
// Not 
// Ready
// Yet

const HEARTBEAT_MS = 10_000;
// close codes we choose (4000-4999 are free for apps)
const CLOSE_REPLACED = 4000;
const CLOSE_UNAUTHORIZED = 4001;

// attach a WebSocket server to the HTTP server returned by serve()
export function attachWebSocket(server) {
    const wss = new WebSocketServer({ server, path: '/ws' });

    wss.on('connection', (socket) => {
        socket.isAlive = true;
        socket.userId = null;   // set after a valid 'auth'
        socket.room = null;     // set after a valid 'join'
        // set back to true when recieve a pong
        socket.on('pong', () => {
            socket.isAlive = true;
        });

        // never wait forever for 'auth'
        const authTimer = setTimeout(() => {
            if (!socket.userId) socket.close(CLOSE_UNAUTHORIZED, 'Authentication required');
        }, HEARTBEAT_MS);

        socket.on('message', (data) => {
            const message = parseMessage(data);
            if (!message) return sendError(socket, 'Messages must be JSON like {"type": "...", "payload": {...}}');

            // first message must be auth
            if (!socket.userId) {
                const userId = message.type === 'auth' ? verifyTicket(message.payload.ticket) : null;
                if (!userId) return socket.close(CLOSE_UNAUTHORIZED, 'Invalid or expired ticket');
                socket.userId = userId;
                clearTimeout(authTimer);
                return;
            }

            if (message.type === 'join') return handleJoin(socket, message.payload);
            if (!socket.room) return sendError(socket, 'Join a room first');
            if (message.type === 'start') return handleStart(socket);
            if (message.type === 'bid' || message.type === 'challenge') return handleMove(socket, message);
            sendError(socket, `Unknown message type: ${message.type}`);
        });

        socket.on('close', () => {
            clearTimeout(authTimer);
            handleClose(socket);
        });
    });

    // heartbeat: ping everyone every 10s; whoever missed the last pong is gone
    function checkHeartBeat() {
        for (const socket of wss.clients) {
            if (!socket.isAlive){
                socket.terminate();
                continue;
            }
            // set false and wait it change back to true
            socket.isAlive = false;
            // browser will return a pong back when recieve a ping
            socket.ping();
        }
    }

    const interval = setInterval( checkHeartBeat, HEARTBEAT_MS);
    wss.on('close', () => clearInterval(interval));

    return wss;
}

// validate every incoming message: JSON object with string type and object payload
function parseMessage(data) {
    let message;
    try {
        message = JSON.parse(data.toString());
    } catch {
        return null;
    }
    if (!message || typeof message !== 'object' || typeof message.type !== 'string') return null;
    if (message.payload === undefined) message.payload = {};
    if (!message.payload || typeof message.payload !== 'object' || Array.isArray(message.payload)) return null;
    return message;
}

function sendError(socket, text) {
    if (socket.readyState === 1) {
        socket.send(JSON.stringify({ type: 'error', payload: { message: text } }));
    }
}

function broadcastPresence(room) {
    sendToRoom(room, {
        type: 'presence',
        players: room.players.map((player) => ({ id: player.id, connected: player.connected }))
    });
}

function handleJoin(socket, payload) {
    if (socket.room) return sendError(socket, 'Already in a room');
    const room = rooms.get(payload.roomId);
    if (!room) return sendError(socket, 'Room not found');

    let player = room.players.find((p) => p.id === socket.userId);
    if (!player) {
        if (room.status !== 'waiting') return sendError(socket, 'This game has already started');
        if (room.players.length >= max_players) return sendError(socket, 'This room is full');
        player = { id: socket.userId, connected: true };
        room.players.push(player);
    }

    // same user, new tab or reconnect: the newest socket wins
    const oldSocket = room.sockets.get(socket.userId);
    room.sockets.set(socket.userId, socket);
    if (oldSocket && oldSocket !== socket) oldSocket.close(CLOSE_REPLACED, 'Opened in another tab');

    socket.room = room;
    player.connected = true;
    broadcastPresence(room);
    // game already running: send this player their private view again
    if (room.game) onPlayerReconnect(room, socket.userId);
}

function handleStart(socket) {
    const room = socket.room;
    if (room.status !== 'waiting') return sendError(socket, 'The game has already started');

    const online = room.players.filter((player) => player.connected);
    if (online.length < min_players) {
        return sendError(socket, `Need at least ${min_players} players to start`);
    }

    room.players = online;
    room.status = 'playing';
    room.startedAt = new Date();
    onGameStart(room);
}

function handleMove(socket, message) {
    const room = socket.room;
    if (room.status !== 'playing') return sendError(socket, 'The game is not running');

    if (message.type === 'bid') {
        const { quantity, face } = message.payload;
        if (!Number.isInteger(quantity) || quantity < 1 || !Number.isInteger(face) || face < 1 || face > 6) {
            return sendError(socket, 'A bid needs an integer quantity >= 1 and face 1-6');
        }
    }

    // game.js reads message.quantity / message.face at the top level, so unwrap payload
    const result = OnGameMessage(room, socket.userId, { ...message.payload, type: message.type });
    if (result?.error) sendError(socket, result.error);
}

function handleClose(socket) {
    const room = socket.room;
    // a replaced (older) socket closing must not mark the player offline
    if (!room || room.sockets.get(socket.userId) !== socket) return;
    room.sockets.delete(socket.userId);

    const player = room.players.find((p) => p.id === socket.userId);
    if (!player) return;

    if (room.status === 'waiting') {
        // left before the game started: free the seat
        room.players = room.players.filter((p) => p !== player);
    } else {
        player.connected = false;
        // game.js skips their turn after 20s
        if (room.status === 'playing') onPlayerDisconnect(room, socket.userId);
    }
    broadcastPresence(room);
}
