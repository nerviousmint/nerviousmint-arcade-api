import { randomUUID } from 'node:crypto';
import { createRandomBoard, isValidShot, updateBoard, isGameComplete } from '@irensuzy/arcade-core';
import { Hono } from 'hono';
import { getCurrentSession } from './auth.js';
import { createPlayerGameView, createSpectatorGameView } from './game-view.js';
import { getDatabase } from './db.js';

export const gameRoutes = new Hono();

//GET /api/games
gameRoutes.get('/', async (context) => {
    const authentication = await requireSession(context);
    if (authentication.error) return authentication.error;
    //get userid who has logged in
    const database = getDatabase();
    const userId = authentication.session.user._id;
    const [waitingGames, myGames] = await Promise.all([
        //find waiting games that are not created by the user who has logged in
        database.collection('games').find({
            status: 'waiting',
            player2Id: null,
            player1Id: { $ne: userId }
        }).sort({ createdAt: -1 }).toArray(),
        //find games that the user who has logged in is involved in
        database.collection('games').find({
            $or: [{ player1Id: userId }, { player2Id: userId }]
        }).sort({ createdAt: -1 }).toArray()
    ]);
    //convert to JSON, waiting games & my games are separated
    return context.json({
        waiting: await Promise.all(waitingGames.map((game) => gameSummary(database, game))),
        mine: await Promise.all(myGames.map((game) => gameSummary(database, game)))
    }, 200);
});

//POST /api/games
gameRoutes.post('/', async (context) => {
    const authentication = await requireSession(context);
    if (authentication.error) return authentication.error;

    const userId = authentication.session.user._id;
    //create a new game & default values
    const game = {
        _id: randomUUID(),
        player1Id: userId,
        player2Id: null,
        board1: createRandomBoard(),
        board2: createRandomBoard(),
        status: 'waiting',
        turn: null,
        winner: null,
        createdAt: new Date()
    };
    //insert the game into the database
    await getDatabase().collection('games').insertOne(game);
    return context.json({ id: game._id }, 201);
});

//POST /api/games/:id/players
//my game: player2Id is null
gameRoutes.post('/:id/players', async (context) => {
    const authentication = await requireSession(context);
    if (authentication.error) return authentication.error;

    const database = getDatabase();
    const gameId = context.req.param('id');
    const userId = authentication.session.user._id;
    const game = await database.collection('games').findOne({ _id: gameId });
    if (!game) {
        return context.json({ error: 'Game not found' }, 404);
    }
    //whether the game allows joining
    if (game.status !== 'waiting' || game.player2Id !== null || game.player1Id === userId) {
        return context.json({ error: 'Game is no longer available to join' }, 409);
    }
    //update current game's player2Id to the user who has logged in
    const result = await database.collection('games').updateOne(
        {
            _id: gameId,
            status: 'waiting',
            player2Id: null,
            player1Id: game.player1Id
        },
        {
            $set: {
                player2Id: userId,
                status: 'playing',
                //set the first turn to the player who created the game
                turn: game.player1Id
            }
        }
    );
    //join successfully
    if (result.modifiedCount === 1) {
        return context.json({ id: gameId }, 201);
    }
    //game not found
    const gameExists = await database.collection('games').findOne({ _id: gameId }, { projection: { _id: 1 } });
    if (!gameExists) {
        return context.json({ error: 'Game not found' }, 404);
    }

    return context.json({ error: 'Game is no longer available to join' }, 409);
});

//POST /api/games/:id/shots
gameRoutes.post('/:id/shots', async (context) => {
    const authentication = await requireSession(context);
    if (authentication.error) return authentication.error;

    const database = getDatabase();
    const gameId = context.req.param('id');
    const userId = authentication.session.user._id;
    const game = await database.collection('games').findOne({ _id: gameId });
    if (!game) {
        return context.json({ error: 'Game not found' }, 404);
    }

    let playerBoardField;
    let opponentBoardField;
    let opponentId;
    //determine which board to update
    if (game.player1Id === userId) {
        playerBoardField = 'board1';
        opponentBoardField = 'board2';
        opponentId = game.player2Id;
    } else if (game.player2Id === userId) {
        playerBoardField = 'board2';
        opponentBoardField = 'board1';
        opponentId = game.player1Id;
    } else {
        return context.json({ error: 'You are not a player in this game' }, 403);
    }

    //whether the game is accepting shots
    if (game.status !== 'playing') {
        return context.json({ error: 'Game is not accepting shots' }, 409);
    }

    if (game.turn !== userId) {
        return context.json({ error: 'It is not your turn' }, 409);
    }

    let body;
    try {
        body = await context.req.json();
    } catch {
        return context.json({ error: 'Request body must be valid JSON' }, 400);
    }
    //body must be a JSON object
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return context.json({ error: 'Request body must be a JSON object' }, 400);
    }
    //bounds check
    const { x, y } = body;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > 9 || y < 0 || y > 9) {
        return context.json({ error: 'x and y must be integers from 0 to 9' }, 400);
    }
    //check if the shot is valid
    const opponentBoard = game[opponentBoardField];
    if (!isValidShot(opponentBoard, x, y)) {
        return context.json({ error: 'This square has already been shot' }, 409);
    }
    //update the board
    const nextBoard = updateBoard(opponentBoard, x, y);
    const winner = isGameComplete(nextBoard) ? userId : null;
    //if finished, the status is finished, otherwise it is playing
    const nextStatus = winner ? 'finished' : 'playing';
    //if not finished, the next turn is the opponent
    const nextTurn = winner ? null : opponentId;
    //the result of the shot
    const result = nextBoard[y][x].shot;
    //update the game in the database
    const update = await database.collection('games').updateOne(
        { _id: gameId, status: 'playing', turn: userId },
        {
            $set: {
                [opponentBoardField]: nextBoard,
                status: nextStatus,
                turn: nextTurn,
                winner
            }
        }
    );

    if (update.modifiedCount !== 1) {
        return context.json({ error: 'Game state changed; reload and try again' }, 409);
    }

    return context.json({ result, status: nextStatus, turn: nextTurn, winner }, 201);
});

//GET /api/games/:id
//get other's game: player2Id is not null
gameRoutes.get('/:id', async (context) => {
    const database = getDatabase();
    const game = await database.collection('games').findOne({ _id: context.req.param('id') });
    if (!game) {
        return context.json({ error: 'Game not found' }, 404);
    }

    const session = await getCurrentSession(context);
    if (session) {
        const playerView = createPlayerGameView(game, session.user._id);
        if (playerView) {
            return context.json(playerView, 200);
        }
    }

    if (game.status === 'finished') {
        const playerIds = [game.player1Id, game.player2Id];
        const players = await database.collection('users')
            .find({ _id: { $in: playerIds } }, { projection: { email: 1 } })
            .toArray();
        return context.json(createSpectatorGameView(game, players), 200);
    }

    if (!session) {
        return context.json({ error: 'Authentication required' }, 401);
    }

    return context.json({ error: 'You are not a player in this game' }, 403);
});

//helper function to require a session
async function requireSession(context) {
    const session = await getCurrentSession(context);
    if (!session) {
        return { error: context.json({ error: 'Authentication required' }, 401) };
    }

    return { session };
}
//helper function: players info converted to JSON
async function gameSummary(database, game) {
    //only show player ids that are not null
    //for waiting games, player2Id is null
    const playerIds = [game.player1Id, game.player2Id].filter(Boolean);
    //get players info from database, {id:xxx, email:xxx}
    const players = await database.collection('users')
        .find({ _id: { $in: playerIds } }, { projection: { email: 1 } })
        .toArray();
    //map player ids to their emails, convert to [id, email] pairs
    const emailById = new Map(players.map((player) => [player._id, player.email]));
    //return ids & emails in order
    return {
        id: game._id,
        status: game.status,
        players: playerIds.map((id) => ({ id, email: emailById.get(id) }))
    };
}
