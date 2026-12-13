import { rollDice, isHigherBid, countMatching, resolveChallenge } from '@irensuzy/arcade-core';
export const min_players = 3;
export const max_players = 6;

//every one can only see the room they are in
export function viewFor(room, playerId){
    const game = room.game;
    return{
        //type: state,reveal,gameover
        type:'state',
        //phase: 'play','over'
        phase:game.phase,
        turn:game.turn,
        bid:game.bid,
        winner:game.winner,
        //only the player can see their own dice
        dice: game.dice[playerId],
        players: room.players.map((player) => ({
            id: player.id,
            //can see others' dice count,not actual values
            dicecount:game.dice[player.id].length,
            //whether connect websocket
            connected:player.connected,
        }))
    };
}
//if someone start game, generate dice for each player
//need modify helpers from Kone
export function onGameStart(room, helpers){
    const dice = {};
    for(const player of room.players){
        //5 dice for each player
        dice[player.id] = rollDice(5, Math.random);
    }
    room.game = {
        dice,
        //first player to start
        turn: room.players[0].id,
        bid: null,
        winner: null,
        //phase{'play','over'}
        phase: 'play',
        turnCount: 0
    };
    for (const player of room.players){
        helpers.sendTo(player.id, viewFor(room, player.id));
    }
}
//when someone bid,update the game state
//bid= {quantity:number, face:number,playerId:string}
export function OnGameMessage(room,playerId,message,helpers){
    const game = room.game;
    //compare game.bid with currentBid
    if(message.type === 'bid'){
        if(game.phase !== 'play')
            return{error:'Game is over'};
        if(game.turn !== playerId)
            return{error:'Not your turn'};
        const currentBid = {quantity:message.quantity, face:message.face};
        if(!isHigherBid(currentBid, game.bid)){
            return{error:'Bid is not higher'};
        }
        
        //update bid, turn
        game.bid = {...currentBid, playerId};
        game.turn = nextPlayer(room, playerId);
        game.turnCount+=1;
        //status update to everyone
        for(const player of room.players){
            helpers.sendTo(player.id, viewFor(room, player.id));
        }
        return;
    }
    //if challege
    if(message.type === 'challenge'){
        if(game.phase !== 'play'){
            return{error:'Game is over'};
        }
        if(game.turn !== playerId)
            return{error:'Not your turn'};
        if(!game.bid){
            return{error:'no bid to challenge'};
        }
        //combine all dice
        const alldice = []
        for(const player of room.players){
            for(const d of game.dice[player.id]){
                alldice.push(d);
            }
        }
        //find the loser
        const result = resolveChallenge(game.bid, alldice);
        //{matches, bidholds:true/false}
        let loserid;
        if(result.bidHolds){
            loserid = playerId;
        }else{
            loserid = game.bid.playerId;
        }
        //boardcast result to everyone
        helpers.broadcast({
            //reveal:show everyone's dice for this round after a challenge
            type: 'reveal',
            dice: game.dice,
            bid: game.bid,
            matches: result.matches,
            bidHolds: result.bidHolds,
            loserId: loserid
        });
        //remove one dice from loser's dice
        game.dice[loserid].pop();

        const remaining=[];
        for(const player of room.players){
            if(game.dice[player.id].length > 0){
                remaining.push(player.id);
            }
        }
        //if only one player left, game over
        if(remaining.length === 1){
            game.winner = remaining[0];
            game.phase = 'over';
            game.turn = null;
            helpers.broadcast({
                type: 'gameover',
                winner: game.winner
            });
            helpers.saveFinishedGame(room,{winner:game.winner});
            return;
        }
        //otherwise, continue the game
        for(const player of remaining){
            game.dice[player] = rollDice(game.dice[player].length, Math.random);
        }
        //reset turn
        game.bid = null;
        if(game.dice[loserid].length > 0){
            game.turn = loserid;
        }else{
            game.turn = nextPlayer(room, loserid);
        }
        game.turnCount+=1;
        for(const player of room.players){
            helpers.sendTo(player.id, viewFor(room, player.id));
        }
        return;
    }
}
// current player dropped: wait 20s, then pass turn to the next online player
export function onPlayerDisconnect(room, playerId, helpers) {
    const game = room.game;
    //immediately ask whether it is unconnected player's turn
    if (game.phase !== 'play' || game.turn !== playerId) {
        return;
    }
    const turnCount = game.turnCount;
    setTimeout(() => {
        // 20s later
        if (room.game !== game) {
            return;
        }
        if (game.phase !== 'play') {
            return;
        }
        //someone else's turn now
        if (game.turnCount !== turnCount || game.turn !== playerId) {
            return;
        }
        let connected = false;
        for (const p of room.players) {
            if (p.id === playerId) {
                connected = p.connected;
            }
        }
        // player came back, continue
        if (connected) {
            return;
        }
        const nextId = nextPlayer(room, playerId);
        // nobody online with dice left
        if (!nextId) {
            return;
        }
        //otherwise, pass turn to the next online player
        game.turn = nextId;
        game.turnCount += 1;
        for (const player of room.players) {
            helpers.sendTo(player.id, viewFor(room, player.id));
        }
    }, 20000);
}

// player is back: it may connect to a new wesocket,so send the current private view 
export function onPlayerReconnect(room, playerId, helpers) {
    helpers.sendTo(playerId, viewFor(room, playerId));
}

//helper function to find the next online player
function nextPlayer(room, currentPlayerId){
    const list = room.players;
    //find the current player
    let start = 0;
    for (let i = 0; i < list.length; i++) {
        if (list[i].id === currentPlayerId) {
            start = i;
            break;
        }
    }
    //find the next online player
    for (let j = 1; j <= list.length; j++) {
        const player = list[(start + j) % list.length];
        if (room.game.dice[player.id].length > 0 && player.connected) {
            return player.id;
        }
    }
    return null;
}


    