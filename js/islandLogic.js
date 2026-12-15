const { getAlivePlayers, addLog, broadcastRoomState } = require('./roomManager');

function handleNextPhaseIsland(roomId, socket, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.hostId !== socket.playerId) return;

  if (room.phase === 'debate') {
    room.phase = 'vote';
    room.votes = {};
    addLog(room, `🗳️ Fase de votación.`);
    broadcastRoomState(socket.roomId, io);
    io.to(socket.roomId).emit('systemMessage', '🗳️ Voten en secreto.');
  } else if (room.phase === 'vote') {
    const tally = {};
    const voteDetails = [];

    Object.entries(room.votes).forEach(([voterId, targetId]) => {
      tally[targetId] = (tally[targetId] || 0) + 1;
      const voterName = room.players[voterId]?.name || 'Alguien';
      const targetName = room.players[targetId]?.name || 'Alguien';
      voteDetails.push(`${voterName} ➡️ ${targetName}`);
    });

    let maxVotes = 0, eliminatedId = null, tie = false;
    Object.entries(tally).forEach(([id, count]) => {
      if (count > maxVotes) { maxVotes = count; eliminatedId = id; tie = false; }
      else if (count === maxVotes) { tie = true; }
    });

    addLog(room, `Votos detallados: ${voteDetails.join(' | ') || 'Nadie votó'}`);
    io.to(socket.roomId).emit('systemMessage', `Finalizó la votación.`);

    if (tie) {
      io.to(socket.roomId).emit('systemMessage', '🤝 Empate. Nadie eliminado.');
    } else if (eliminatedId) {
      room.players[eliminatedId].alive = false;
      io.to(socket.roomId).emit('systemMessage', `💀 ${room.players[eliminatedId].name} fue eliminado.`);
    }

    const remaining = getAlivePlayers(room);
    if (remaining.length <= 2) {
      room.phase = 'final';
      room.finalists = remaining.map((p) => p.id);
      room.juryVotes = {};
      broadcastRoomState(socket.roomId, io);
      io.to(socket.roomId).emit('systemMessage', '🏝️ ¡Quedan 2 finalistas! Alegato final.');
    } else {
      room.phase = 'debate';
      broadcastRoomState(socket.roomId, io);
      io.to(socket.roomId).emit('systemMessage', '🌅 Nuevo día. Vuelvan al debate.');
    }
  }
}

function handleJuryVote(roomId, socket, finalistId, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.phase !== 'final') return;
  const juror = room.players[socket.playerId];
  if (!juror || juror.alive) return;

  room.juryVotes[socket.playerId] = finalistId;
  socket.emit('systemMessage', 'Voto al jurado registrado.');
  addLog(room, `⚖️ ${juror.name} votó a ${room.players[finalistId].name}`);

  const deadPlayersCount = Object.values(room.players).filter(p => !p.alive).length;
  if (Object.keys(room.juryVotes).length === deadPlayersCount) {
    setTimeout(() => resolveWinner(roomId, io), 1500);
  }
}

function resolveWinner(roomId, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.phase !== 'final') return;
  if (room.winner) return;

  const tally = {};
  Object.values(room.juryVotes || {}).forEach((id) => {
    tally[id] = (tally[id] || 0) + 1;
  });

  let winnerId = null;
  let max = 0;
  Object.entries(tally).forEach(([id, count]) => {
    if (count > max) { max = count; winnerId = id; }
  });

  if (winnerId) {
    const winnerName = room.players[winnerId].name;
    room.winner = winnerName;
    addLog(room, `🏆 ¡${winnerName} es el Ganador!`);
    io.to(roomId).emit('gameOver', `🏆 ¡${winnerName} es el Ganador!`);
  } else {
    io.to(roomId).emit('systemMessage', 'Aún no hay votos.');
  }
}

function handleDeclareWinner(roomId, socket, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.hostId !== socket.playerId || room.phase !== 'final') return;
  resolveWinner(roomId, io);
}

module.exports = {
  handleNextPhaseIsland,
  handleJuryVote,
  handleDeclareWinner,
  resolveWinner
};