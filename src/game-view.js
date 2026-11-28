export function createPlayerGameView(game, userId) {
    let ownBoard;
    let opponentBoard;

    if (game.player1Id === userId) {
        ownBoard = game.board1;
        opponentBoard = game.board2;
    } else if (game.player2Id === userId) {
        ownBoard = game.board2;
        opponentBoard = game.board1;
    } else {
        return null;
    }

    const ownSunkShips = findSunkShips(ownBoard);
    const opponentSunkShips = findSunkShips(opponentBoard);

    return {
        id: game._id,
        status: game.status,
        turn: game.turn,
        winner: game.winner,
        ownBoard: ownBoardView(ownBoard),
        opponentBoard: visibleBoard(opponentBoard, opponentSunkShips),
        ownSunkShips,
        opponentSunkShips
    };
}

export function createSpectatorGameView(game, players) {
    const emailById = new Map(players.map((player) => [player._id, player.email]));
    const player1SunkShips = findSunkShips(game.board1);
    const player2SunkShips = findSunkShips(game.board2);

    return {
        id: game._id,
        status: game.status,
        winner: game.winner,
        players: [game.player1Id, game.player2Id].map((id) => ({
            id,
            email: emailById.get(id)
        })),
        board1: visibleBoard(game.board1, player1SunkShips),
        board2: visibleBoard(game.board2, player2SunkShips),
        sunkShips: {
            player1: player1SunkShips,
            player2: player2SunkShips
        }
    };
}

function findSunkShips(board) {
    const shipCells = new Map();

    for (const row of board) {
        for (const cell of row) {
            if (cell.ship) {
                const cells = shipCells.get(cell.ship) || [];
                cells.push(cell);
                shipCells.set(cell.ship, cells);
            }
        }
    }

    return [...shipCells.entries()]
        .filter(([, cells]) => cells.every((cell) => cell.shot === 'hit'))
        .map(([shipName]) => shipName);
}

function visibleBoard(board, sunkShips) {
    const sunkShipNames = new Set(sunkShips);

    return board.map((row) => row.map((cell) => ({
        shot: cell.shot,
        sunk: Boolean(cell.ship && sunkShipNames.has(cell.ship) && cell.shot === 'hit')
    })));
}

function ownBoardView(board) {
    return board.map((row) => row.map((cell) => ({
        ship: cell.ship,
        shot: cell.shot
    })));
}
