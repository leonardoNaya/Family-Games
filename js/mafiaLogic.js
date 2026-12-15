const { getAlivePlayers, addLog, broadcastRoomState } = require('./roomManager');

function startMafiaGame(roomId, io) {
  const room = require('./roomManager').getRoom(roomId);
  const cfg = room.config;

  if (parseInt(cfg.mafias) + parseInt(cfg.doctors) + parseInt(cfg.detectives) > parseInt(cfg.players)) {
    return io.to(roomId).emit('systemMessage', 'Error: La suma de mafias, doctores y detectives supera la cantidad de jugadores.');
  }

  const currentPlayers = Object.keys(room.players).filter(id => room.players[id].alive);
  if (currentPlayers.length !== parseInt(cfg.players)) {
    return io.to(roomId).emit('systemMessage', `Error: Se necesitan exactamente ${cfg.players} jugadores. Hay ${currentPlayers.length}.`);
  }

  let deck = [];
  for (let i = 0; i < cfg.mafias; i++) deck.push('mafia');
  for (let i = 0; i < cfg.doctors; i++) deck.push('doctor');
  for (let i = 0; i < cfg.detectives; i++) deck.push('detective');
  for (let i = 0; i < (cfg.players - deck.length); i++) deck.push('villager');

  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  currentPlayers.forEach((id, index) => {
    room.players[id].role = deck[index] || 'villager';
  });

  if (cfg.mode === 'manual') {
    let msg = "🕵️ REPARTO DE ROLES (Narrador):\n";
    currentPlayers.forEach(id => {
      const roleStr = room.players[id].role === 'villager' ? 'VILLERO' : (room.players[id].role ? room.players[id].role.toUpperCase() : 'VILLERO');
      msg += `- ${room.players[id].name}: ${roleStr}\n`;
    });
    const hostSocket = Array.from(io.sockets.sockets.values()).find(s => s.playerId === room.hostId && s.roomId === roomId);
    if (hostSocket) io.to(hostSocket.id).emit('systemMessage', msg);
  }

  addLog(room, `🕵️ Comienza la partida de Mafia. Roles repartidos.`);
  io.to(roomId).emit('systemMessage', '🕵️ El juego ha comenzado. Es de noche.');

  currentPlayers.forEach((id) => {
    const p = room.players[id];
    let displayRole = p.role === 'villager' ? 'VILLERO' : p.role.toUpperCase();
    let msg = `Tu rol es: ${displayRole}`;
    if (p.role === 'mafia') {
      const allies = currentPlayers.filter(otherId => room.players[otherId].role === 'mafia' && otherId !== id).map(otherId => room.players[otherId].name);
      if(allies.length > 0) msg += `. Tus compañeros mafiosos son: ${allies.join(', ')}`;
    }

    const targetSocket = Array.from(io.sockets.sockets.values()).find(s => s.playerId === id && s.roomId === roomId);
    if (targetSocket) {
      io.to(targetSocket.id).emit('systemMessage', `🤫 ${msg}`);
    }
  });

  room.phase = cfg.mode === 'manual' ? 'night-manual' : 'night';
  room.nightActions = { mafia: {}, doctor: {}, detective: {} };
  room.actedPlayers = [];
  broadcastRoomState(roomId, io);
}

function checkWinCondition(roomId, io) {
  const room = require('./roomManager').getRoom(roomId);
  const alive = getAlivePlayers(room);
  const aliveMafias = alive.filter(p => p.role === 'mafia').length;
  const aliveTown = alive.length - aliveMafias;

  if (aliveMafias === 0) {
    room.phase = 'final';
    room.winner = 'Pueblo';
    clearDebateTimer(room);
    addLog(room, `🏆 El Pueblo ganó.`);
    io.to(roomId).emit('gameOver', '🏆 ¡El Pueblo ha ganado eliminando a todas las mafias!');
    broadcastRoomState(roomId, io);
    return true;
  } else if (aliveMafias >= aliveTown) {
    room.phase = 'final';
    room.winner = 'Mafia';
    clearDebateTimer(room);
    addLog(room, `🔪 La Mafia ganó.`);
    io.to(roomId).emit('gameOver', '🔪 ¡La Mafia ha tomado el control de la isla!');
    broadcastRoomState(roomId, io);
    return true;
  }
  return false;
}

const debateTimers = new Map();

function startDebateTimer(roomId, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.gameType !== 'mafia') return;

  if (room.debateTimer) {
    clearTimeout(room.debateTimer);
    room.debateTimer = null;
  }

  const debateMinutes = parseInt(room.config?.debateTime) || 3;
  const debateMs = debateMinutes * 60 * 1000;

  room.debateTimer = setTimeout(() => {
    const currentRoom = require('./roomManager').getRoom(roomId);
    if (!currentRoom || currentRoom.phase !== 'debate') return;

    currentRoom.phase = 'vote';
    currentRoom.votes = {};
    addLog(currentRoom, `⏰ Tiempo de debate agotado (${debateMinutes} min). Inicia votación.`);
    io.to(roomId).emit('systemMessage', `⏰ Tiempo de debate agotado. 🗳️ Voten por quién linchar.`);
    broadcastRoomState(roomId, io);
    currentRoom.debateTimer = null;
  }, debateMs);
}

function clearDebateTimer(room) {
  if (room?.debateTimer) {
    clearTimeout(room.debateTimer);
    room.debateTimer = null;
  }
}

function resolveNight(roomId, io) {
  const room = require('./roomManager').getRoom(roomId);
  const night = room.nightActions;
  const cfg = room.config;
  let deaths = [];
  let detectiveFoundMafia = false;

  let mafiaTarget = null;
  let mafiaTally = {};
  Object.values(night.mafia).forEach(tId => mafiaTally[tId] = (mafiaTally[tId] || 0) + 1);
  let maxMafiaVotes = 0;
  for (let [tId, count] of Object.entries(mafiaTally)) {
    if (count > maxMafiaVotes) { maxMafiaVotes = count; mafiaTarget = tId; }
    else if (count === maxMafiaVotes) { mafiaTarget = null; }
  }

  let doctorTarget = Object.values(night.doctor)[0] || null;
  let detectiveTarget = Object.values(night.detective)[0] || null;
  const detectivePlayer = Object.entries(room.players).find(([id, p]) => p.role === 'detective' && p.alive);
  const detectiveId = detectivePlayer ? detectivePlayer[0] : null;
  const detectiveDiedTonight = (mafiaTarget === detectiveId && mafiaTarget !== doctorTarget);

  if (mafiaTarget && mafiaTarget !== doctorTarget) {
    deaths.push(mafiaTarget);
  }

  // FIX: Solo revelar investigación si el Detective NO murió esta noche
  if (detectiveId && detectiveTarget && !detectiveDiedTonight) {
    const targetRole = room.players[detectiveTarget].role;
    const targetName = room.players[detectiveTarget].name;

    let resultMsg = targetRole === 'mafia' ? `¡ES MAFIA! 🔪` : `Es INOCENTE 🛡️`;
    let publicMsg = `🕵️ El Detective investigó a ${targetName} y descubrió que: ${resultMsg}`;

    io.to(roomId).emit('systemMessage', publicMsg);
    addLog(room, publicMsg);

    if (targetRole === 'mafia') {
      const mafiasVivas = Object.values(room.players).filter(p => p.role === 'mafia' && p.alive).length;

      if (mafiasVivas === 1) {
        detectiveFoundMafia = true;
      }

      if (cfg.detectiveKills) {
        deaths.push(detectiveTarget);
        const otherMafias = Object.entries(room.players).filter(([id, p]) => p.role === 'mafia' && p.alive && id !== detectiveTarget);
        if (otherMafias.length === 0 && mafiaTarget) {
          deaths = deaths.filter(id => id !== mafiaTarget);
          io.to(roomId).emit('systemMessage', 'El Detective eliminó a la última mafia antes de que pudiera matar.');
        }
      }
    }
  } else if (detectiveId && detectiveTarget && detectiveDiedTonight) {
    // Detective murió sin protección: su investigación se pierde
    addLog(room, `🕵️ El Detective investigó a ${room.players[detectiveTarget].name} pero murió antes de reportar.`);
    io.to(roomId).emit('systemMessage', '🕵️ El Detective fue eliminado. Su investigación se pierde en la noche.');
  }

  deaths = [...new Set(deaths)];
  let deathNames = [];
  deaths.forEach(id => {
    if (room.players[id] && room.players[id].alive) {
      room.players[id].alive = false;
      deathNames.push(room.players[id].name);
      if (cfg.revealRoles) {
        io.to(roomId).emit('systemMessage', `☠️ ${room.players[id].name} era ${room.players[id].role.toUpperCase()}.`);
      }
    }
  });

  room.lastProtected = doctorTarget;
  room.phase = 'debate';
  room.nightActions = { mafia: {}, doctor: {}, detective: {} };
  room.actedPlayers = [];

  if (deathNames.length > 0) {
    addLog(room, `💀 Murieron: ${deathNames.join(', ')}`);
    io.to(roomId).emit('systemMessage', `🌅 Amanece. Murieron: ${deathNames.join(', ')}.`);
  } else {
    addLog(room, `🌅 Nadie murió.`);
    io.to(roomId).emit('systemMessage', `🌅 Amanece. Nadie murió anoche.`);
  }

  if (detectiveFoundMafia) {
    room.phase = 'final';
    room.winner = 'Pueblo';
    addLog(room, `🏆 El Detective descubrió a la última mafia. El Pueblo ganó.`);
    io.to(roomId).emit('gameOver', '🏆 ¡El Detective descubrió a la última mafia! El Pueblo ha ganado.');
    clearDebateTimer(room);
    broadcastRoomState(roomId, io);
  } else if (!checkWinCondition(roomId, io)) {
    startDebateTimer(roomId, io);
    broadcastRoomState(roomId, io);
  }
}

function handleNightAction(roomId, socket, actionType, targetId, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room) return;

  const isAutoNight = room.phase === 'night' && room.config.mode !== 'manual';
  const isManualNight = room.phase === 'night-manual' && room.config.mode === 'manual' && socket.playerId === room.hostId;

  if (!isAutoNight && !isManualNight) return;

  const player = room.players[socket.playerId];

  if (isAutoNight) {
    if (!player || !player.alive) return;
    if (actionType === 'mafia' && player.role !== 'mafia') return;
    if (actionType === 'doctor' && player.role !== 'doctor') return;
    if (actionType === 'detective' && player.role !== 'detective') return;
  }

  if (actionType === 'doctor' && room.config.doctorCooldown && room.lastProtected === targetId) {
    return socket.emit('systemMessage', '❌ No podés proteger a la misma persona dos veces seguidas.');
  }

  room.nightActions[actionType][socket.playerId] = targetId;

  if (isAutoNight) {
    if (!room.actedPlayers.includes(socket.playerId)) room.actedPlayers.push(socket.playerId);
    socket.emit('systemMessage', '✅ Acción registrada. Esperando a los demás...');

    const aliveRoles = getAlivePlayers(room).filter(p => p.role !== 'villager');
    const allActed = aliveRoles.every(p => room.actedPlayers.includes(p.id));

    if (allActed) {
      io.to(socket.roomId).emit('systemMessage', 'Todos actuaron. Amaneciendo...');
      resolveNight(socket.roomId, io);
    }
  } else {
    const mafiaReady = Object.keys(room.nightActions.mafia).length > 0;

    const isDoctorAlive = Object.values(room.players).some(p => p.role === 'doctor' && p.alive);
    const isDetectiveAlive = Object.values(room.players).some(p => p.role === 'detective' && p.alive);

    const doctorReady = !isDoctorAlive || Object.keys(room.nightActions.doctor).length > 0;
    const detectiveReady = !isDetectiveAlive || Object.keys(room.nightActions.detective).length > 0;

    if (mafiaReady && doctorReady && detectiveReady) {
      io.to(socket.roomId).emit('systemMessage', 'Todas las acciones registradas. Amaneciendo...');
      resolveNight(socket.roomId, io);
    }
  }
}

function handleHostManualVote(roomId, socket, targetId, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.hostId !== socket.playerId || room.config.mode !== 'manual' || room.phase !== 'vote') return;

  if (targetId) {
    if (room.players[targetId] && room.players[targetId].alive) {
      room.players[targetId].alive = false;
      const deadName = room.players[targetId].name;
      io.to(socket.roomId).emit('systemMessage', `💀 El pueblo ha linchado a ${deadName}.`);
      addLog(room, `💀 ${deadName} linchado en votación manual.`);

      if (room.config.revealRoles) {
        io.to(socket.roomId).emit('systemMessage', `☠️ Era ${room.players[targetId].role.toUpperCase()}.`);
      }
    }
  } else {
    io.to(socket.roomId).emit('systemMessage', `🤷 El pueblo decidió no linchar a nadie.`);
    addLog(room, `🤷 Nadie fue linchado.`);
  }

  if (!checkWinCondition(socket.roomId, io)) {
    room.phase = 'night-manual';
    room.nightActions = { mafia: {}, doctor: {}, detective: {} };
    room.actedPlayers = [];
    broadcastRoomState(socket.roomId, io);
    io.to(socket.roomId).emit('systemMessage', '🌙 Cae la noche nuevamente.');
  }
}

function handleVillagerDone(roomId, socket, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.phase !== 'night' || room.config.mode === 'manual') return;
  const player = room.players[socket.playerId];
  if (!player || !player.alive || player.role !== 'villager') return;

  if (!room.actedPlayers.includes(socket.playerId)) room.actedPlayers.push(socket.playerId);
  socket.emit('systemMessage', '✅ Cuenta resuelta. Esperando a los roles...');

  const aliveRoles = getAlivePlayers(room).filter(p => p.role !== 'villager');
  const allActed = aliveRoles.every(p => room.actedPlayers.includes(p.id));

  if (aliveRoles.length > 0 && allActed) {
     // Se resuelve automáticamente en nightAction.
  }
}

function handleNextPhaseMafia(roomId, socket, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.hostId !== socket.playerId) return;

  if (room.phase === 'night' || room.phase === 'night-manual') {
    if (room.config.mode === 'manual') {
      room.phase = 'debate';
      broadcastRoomState(socket.roomId, io);
      io.to(socket.roomId).emit('systemMessage', '🌅 El Narrador indica que amanece.');
      startDebateTimer(socket.roomId, io);
    } else {
      io.to(socket.roomId).emit('systemMessage', 'El Host forzó el amanecer.');
      resolveNight(socket.roomId, io);
    }
  } else if (room.phase === 'debate') {
    clearDebateTimer(room);
    room.phase = 'vote';
    room.votes = {};
    broadcastRoomState(socket.roomId, io);
    io.to(socket.roomId).emit('systemMessage', '🗳️ Voten por quién linchar.');
  } else if (room.phase === 'vote') {
    const tally = {};
    Object.entries(room.votes).forEach(([voterId, targetId]) => {
      tally[targetId] = (tally[targetId] || 0) + 1;
    });

    let maxVotes = 0, eliminatedId = null, tie = false;
    Object.entries(tally).forEach(([id, count]) => {
      if (count > maxVotes) { maxVotes = count; eliminatedId = id; tie = false; }
      else if (count === maxVotes) { tie = true; }
    });

    if (tie) {
      io.to(socket.roomId).emit('systemMessage', '🤝 Empate. Nadie fue linchado.');
    } else if (eliminatedId) {
      room.players[eliminatedId].alive = false;
      const name = room.players[eliminatedId].name;
      io.to(socket.roomId).emit('systemMessage', `💀 ${name} fue linchado por el pueblo.`);
      if (room.config.revealRoles) {
        io.to(socket.roomId).emit('systemMessage', `☠️ ${name} era ${room.players[eliminatedId].role.toUpperCase()}.`);
      }
    } else {
      io.to(socket.roomId).emit('systemMessage', 'Nadie fue linchado.');
    }

    if (!checkWinCondition(socket.roomId, io)) {
      room.phase = (room.config.mode === 'manual') ? 'night-manual' : 'night';
      room.nightActions = { mafia: {}, doctor: {}, detective: {} };
      room.actedPlayers = [];
      broadcastRoomState(socket.roomId, io);
      io.to(socket.roomId).emit('systemMessage', '🌙 Cae la noche nuevamente.');
    }
  }
}

function handleRestartGame(roomId, socket, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.hostId !== socket.playerId) return;

  if (room.deleteTimeout) clearTimeout(room.deleteTimeout);
  if (room.debateTimer) clearTimeout(room.debateTimer);
  room.deleteTimeout = null;
  room.debateTimer = null;
  room.phase = 'lobby';
  room.winner = null;
  room.votes = {};
  room.nightActions = { mafia: {}, doctor: {}, detective: {} };
  room.actedPlayers = [];
  room.finalists = null;
  room.juryVotes = {};
  room.lastProtected = null;

  Object.keys(room.players).forEach(id => {
    const p = room.players[id];
    p.role = null;

    if (room.config.mode === 'manual' && p.isHost) {
      p.alive = false;
    } else {
      p.alive = true;
    }
  });

  addLog(room, `🔄 El Host reinició la sala.`);
  broadcastRoomState(socket.roomId, io);
  io.to(socket.roomId).emit('systemMessage', '🔄 La partida se ha reiniciado.');
  io.to(socket.roomId).emit('clearChat');
}

function handleCastVote(roomId, socket, targetId) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.phase !== 'vote') return;
  const voter = room.players[socket.playerId];
  if (!voter || !voter.alive || targetId === socket.playerId) return;

  room.votes[socket.playerId] = targetId;
  socket.emit('systemMessage', 'Voto registrado.');
}

module.exports = {
  startMafiaGame,
  checkWinCondition,
  resolveNight,
  handleNightAction,
  handleHostManualVote,
  handleVillagerDone,
  handleNextPhaseMafia,
  handleRestartGame,
  handleCastVote,
  startDebateTimer,
  clearDebateTimer
};