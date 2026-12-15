import { getDatabase } from './db.js';
// Not 
// Ready
// Yet

// game.js builds flat messages: { type: 'state', phase, dice, ... }
// the protocol is { type, payload }, so every outgoing message is wrapped here
function wrap(message) {
    const { type, ...payload } = message;
    return JSON.stringify({ type, payload });
}

function sendText(room, playerId, text) {
    const socket = room.sockets.get(playerId);
    // 1 = WebSocket.OPEN; offline players are skipped and get a fresh view on reconnect
    if (socket && socket.readyState === 1) socket.send(text);
}

// one player only (private view, error, reconnect snapshot)
export function sendToPlayer(room, playerId, message) {
    sendText(room, playerId, wrap(message));
}

// a different message per player: makeMessage(playerId) -> message
export function sendToEachPlayer(room, makeMessage) {
    for (const player of room.players) {
        sendToPlayer(room, player.id, makeMessage(player.id));
    }
}

// the same message to everyone in this room (and only this room)
export function sendToRoom(room, message) {
    const text = wrap(message);
    for (const player of room.players) {
        sendText(room, player.id, text);
    }
}

// called by game.js when someone wins; game.js does not await it, so never throw
export async function saveFinishedGame(room, result) {
    room.status = 'finished';
    try {
        await getDatabase().collection('liars_dice_games').insertOne({
            roomId: room.id,
            winnerId: result.winnerId,
            playerIds: result.players.map((player) => player.id),
            startedAt: room.startedAt,
            finishedAt: result.finishedAt
        });
    } catch (error) {
        console.error('Failed to save finished game', error);
    }
}
