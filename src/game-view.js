//view the game on player's own board 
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
//view the game after finished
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
//helper function: each ship's cell need all hit, marked as sunk
function findSunkShips(board) {
    const shipCells = new Map();
    //find all cells for each ship
    for (const row of board) {
        for (const cell of row) {
            if (cell.ship) {
                //all cells for the same ship stored in cells; if not exist, create a new array
                const cells = shipCells.get(cell.ship) || [];
                cells.push(cell);
                shipCells.set(cell.ship, cells);
            }
        }
    }

    //each ship: [shipName, cells]
    const shipEntries = [...shipCells.entries()];
    //filter: every cell are hit
    const sunkShipEntries = shipEntries.filter(([, cells]) =>
        cells.every((cell) => cell.shot === 'hit')
    );
    //get the ship name(sunk)
    const sunkShipNames = sunkShipEntries.map(([shipName]) => shipName);
    return sunkShipNames;
}
//helper function: each cell's shot status is visible, but sunk ships are marked as sunk
function visibleBoard(board, sunkShips) {
    const sunkShipNames = new Set(sunkShips);
    const rows = [];

    //build visible board row by row
    for (const row of board) {
        const visibleRow = [];
        for (const cell of row) {
            //all cells of the same ship are hit, marked as sunk
            const isSunkHit =
                Boolean(cell.ship && sunkShipNames.has(cell.ship) && cell.shot === 'hit');
            visibleRow.push({ shot: cell.shot, sunk: isSunkHit });
        }
        rows.push(visibleRow);
    }

    return rows;
}
//helper function: each cell's ship status is visible for own board
function ownBoardView(board) {
    const rows = [];

    //build own board row by row
    for (const row of board) {
        const ownRow = [];
        for (const cell of row) {
            ownRow.push({ ship: cell.ship, shot: cell.shot });
        }
        rows.push(ownRow);
    }

    return rows;
}
