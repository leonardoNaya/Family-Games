const { getAlivePlayers, addLog, broadcastRoomState } = require('./roomManager');

const AVALON_ROLES = {
  // Good roles
  merlin: { team: 'good', name: 'Merlín', description: 'Ve a todos los malos (excepto Mordred)' },
  percival: { team: 'good', name: 'Percival', description: 'Ve a Merlín y Morgana (no sabe quién es quién)' },
  loyal: { team: 'good', name: 'Leal', description: 'Sirviente leal de Arturo' },
  // Evil roles
  assassin: { team: 'evil', name: 'Asesino', description: 'Si el bien gana, puede matar a Merlín para ganar' },
  morgana: { team: 'evil', name: 'Morgana', description: 'Aparece como Merlín para Percival' },
  mordred: { team: 'evil', name: 'Mordred', description: 'Oculto para Merlín' },
  minion: { team: 'evil', name: 'Esbirro', description: 'Malvado genérico' },
};

const MISSION_SIZES = {
  5: [2, 3, 2, 3, 3],
  6: [2, 3, 4, 3, 4],
  7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5],
  9: [3, 4, 4, 5, 5],
  10: [3, 4, 4, 5, 5],
};

const FAILS_REQUIRED = {
  5: [1, 1, 1, 1, 1],
  6: [1, 1, 1, 1, 1],
  7: [1, 1, 1, 2, 1],
  8: [1, 1, 1, 2, 1],
  9: [1, 1, 1, 2, 1],
  10: [1, 1, 1, 2, 1],
};

function buildRoleDeck(config) {
  const deck = [];
  const total = parseInt(config.players);

  // Always include Merlin and Assassin for 5+ players
  if (total >= 5) {
    deck.push('merlin');
    deck.push('assassin');
  }

  // Add optional roles based on config
  if (config.percival) deck.push('percival');
  if (config.morgana) deck.push('morgana');
  if (config.mordred) deck.push('mordred');

  // Fill remaining with generic roles
  const evilCount = deck.filter(r => AVALON_ROLES[r].team === 'evil').length;
  const goodCount = deck.filter(r => AVALON_ROLES[r].team === 'good').length;
  const remaining = total - deck.length;

  // Balance: evil should be roughly 1/3
  const targetEvil = Math.floor(total / 3);
  const needEvil = targetEvil - evilCount;

  for (let i = 0; i < remaining; i++) {
    if (i < needEvil) {
      deck.push('minion');
    } else {
      deck.push('loyal');
    }
  }

  // Shuffle
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  return deck;
}

function startAvalonGame(roomId, io) {
  const room = require('./roomManager').getRoom(roomId);
  const cfg = room.config;
  const totalPlayers = parseInt(cfg.players);

  if (totalPlayers < 5 || totalPlayers > 10) {
    return io.to(roomId).emit('systemMessage', 'Error: Avalon requiere 5-10 jugadores.');
  }

  const currentPlayers = Object.keys(room.players).filter(id => room.players[id].alive);
  if (currentPlayers.length !== totalPlayers) {
    return io.to(roomId).emit('systemMessage', `Error: Se necesitan exactamente ${totalPlayers} jugadores. Hay ${currentPlayers.length}.`);
  }

  const deck = buildRoleDeck(cfg);

  currentPlayers.forEach((id, index) => {
    room.players[id].role = deck[index] || 'loyal';
    room.players[id].team = AVALON_ROLES[deck[index]].team;
  });

  // Initialize game state
  room.phase = 'team-proposal';
  room.missionHistory = [];
  room.currentMission = 0;
  room.teamProposal = [];
  room.teamVotes = {};
  room.missionVotes = {};
  room.leaderIndex = 0;
  room.rejectedProposals = 0;
  room.ladyOfTheLake = { used: false, target: null, holder: null };

  // Determine first leader (host or random)
  room.currentLeader = currentPlayers[0];

  if (cfg.mode === 'manual') {
    let msg = "⚔️ REPARTO DE ROLES (Narrador):\n";
    currentPlayers.forEach(id => {
      const role = room.players[id].role;
      const roleInfo = AVALON_ROLES[role];
      msg += `- ${room.players[id].name}: ${roleInfo.name} (${roleInfo.team === 'good' ? 'Bien' : 'Mal'})\n`;
    });
    const hostSocket = Array.from(io.sockets.sockets.values()).find(s => s.playerId === room.hostId && s.roomId === roomId);
    if (hostSocket) io.to(hostSocket.id).emit('systemMessage', msg);
  }

  addLog(room, `⚔️ Comienza la partida de Avalon. Roles repartidos.`);
  io.to(roomId).emit('systemMessage', '⚔️ El juego ha comenzado. Fase: Propuesta de Equipo.');

  // Send role info to each player
  currentPlayers.forEach((id) => {
    const p = room.players[id];
    const roleInfo = AVALON_ROLES[p.role];
    let msg = `Tu rol es: ${roleInfo.name} (${p.team === 'good' ? 'Bien 🛡️' : 'Mal ⚔️'})\n${roleInfo.description}`;

    // Special info for Merlin
    if (p.role === 'merlin') {
      const evilPlayers = currentPlayers.filter(otherId => {
        const otherRole = room.players[otherId].role;
        return AVALON_ROLES[otherRole].team === 'evil' && otherRole !== 'mordred';
      }).map(otherId => room.players[otherId].name);
      if (evilPlayers.length > 0) {
        msg += `\nLos malvados son: ${evilPlayers.join(', ')}`;
      } else {
        msg += '\nNo hay malvados visibles (Mordred oculto).';
      }
    }

    // Special info for Percival
    if (p.role === 'percival') {
      const merlinMorgana = currentPlayers.filter(otherId => {
        const otherRole = room.players[otherId].role;
        return otherRole === 'merlin' || otherRole === 'morgana';
      }).map(otherId => `${room.players[otherId].name} (¿Merlín o Morgana?)`);
      if (merlinMorgana.length > 0) {
        msg += `\nMerlín/Morgana: ${merlinMorgana.join(', ')}`;
      }
    }

    // Evil players see each other
    if (p.team === 'evil') {
      const allies = currentPlayers.filter(otherId => {
        return room.players[otherId].team === 'evil' && otherId !== id;
      }).map(otherId => `${room.players[otherId].name} (${AVALON_ROLES[room.players[otherId].role].name})`);
      if (allies.length > 0) {
        msg += `\nTus compañeros: ${allies.join(', ')}`;
      }
    }

    const targetSocket = Array.from(io.sockets.sockets.values()).find(s => s.playerId === id && s.roomId === roomId);
    if (targetSocket) {
      io.to(targetSocket.id).emit('systemMessage', `🤫 ${msg}`);
    }
  });

  broadcastRoomState(roomId, io);
}

function checkAvalonWinCondition(roomId, io) {
  const room = require('./roomManager').getRoom(roomId);
  const successCount = room.missionHistory.filter(m => m.success).length;
  const failCount = room.missionHistory.filter(m => !m.success).length;

  if (successCount >= 3) {
    // Good wins missions, but Assassin can kill Merlin
    room.phase = 'assassin';
    room.currentLeader = null;
    addLog(room, `🛡️ El Bien ha ganado 3 misiones. El Asesino puede intentar matar a Merlín.`);
    io.to(roomId).emit('systemMessage', '🛡️ ¡El Bien ha completado 3 misiones! El Asesino tiene una oportunidad para matar a Merlín.');
    broadcastRoomState(roomId, io);
    return true;
  } else if (failCount >= 3) {
    room.phase = 'final';
    room.winner = 'Mal';
    addLog(room, `⚔️ El Mal ha ganado 3 misiones.`);
    io.to(roomId).emit('gameOver', '⚔️ ¡El Mal ha saboteado 3 misiones y gana la partida!');
    broadcastRoomState(roomId, io);
    return true;
  }
  return false;
}

function resolveTeamVote(roomId, io) {
  const room = require('./roomManager').getRoom(roomId);
  const alivePlayers = getAlivePlayers(room);

  const approve = Object.values(room.teamVotes).filter(v => v === 'approve').length;
  const reject = Object.values(room.teamVotes).filter(v => v === 'reject').length;

  const teamNames = room.teamProposal.map(id => room.players[id].name).join(', ');
  addLog(room, `Votación equipo [${teamNames}]: ${approve} Aprobar / ${reject} Rechazar`);
  io.to(roomId).emit('systemMessage', `📊 Votación: ${approve} Aprobar / ${reject} Rechazar`);

  if (approve > reject) {
    // Team approved -> mission phase
    room.phase = 'mission';
    room.missionVotes = {};
    io.to(roomId).emit('systemMessage', '✅ Equipo aprobado. Inicia la misión.');

    // Notify mission participants
    room.teamProposal.forEach(id => {
      const socket = Array.from(io.sockets.sockets.values()).find(s => s.playerId === id && s.roomId === roomId);
      if (socket) {
        const p = room.players[id];
        const canSabotage = p.team === 'evil';
        socket.emit('systemMessage', `🎯 Estás en la misión. ${canSabotage ? 'Puedes SABOTEAR (Fallo) o hacer ÉXITO.' : 'Solo puedes hacer ÉXITO.'}`);
      }
    });
  } else {
    // Team rejected
    room.rejectedProposals++;
    room.teamProposal = [];
    room.teamVotes = {};

    if (room.rejectedProposals >= 5) {
      room.phase = 'final';
      room.winner = 'Mal';
      addLog(room, `⚔️ 5 propuestas rechazadas. El Mal gana.`);
      io.to(roomId).emit('gameOver', '⚔️ 5 propuestas de equipo rechazadas. ¡El Mal gana!');
      broadcastRoomState(roomId, io);
      return;
    }

    // Next leader
    room.leaderIndex = (room.leaderIndex + 1) % alivePlayers.length;
    room.currentLeader = alivePlayers[room.leaderIndex].id;
    room.phase = 'team-proposal';
    io.to(roomId).emit('systemMessage', `❌ Equipo rechazado (${room.rejectedProposals}/5). Nuevo líder: ${room.players[room.currentLeader].name}`);
  }

  broadcastRoomState(roomId, io);
}

function resolveMission(roomId, io) {
  const room = require('./roomManager').getRoom(roomId);
  const missionIndex = room.currentMission;
  const requiredFails = FAILS_REQUIRED[parseInt(room.config.players)][missionIndex];

  const failVotes = Object.values(room.missionVotes).filter(v => v === 'fail').length;
  const successVotes = Object.values(room.missionVotes).filter(v => v === 'success').length;
  const totalVotes = failVotes + successVotes;
  const expectedVotes = room.teamProposal.length;

  const success = failVotes < requiredFails;

  room.missionHistory.push({
    mission: missionIndex + 1,
    team: [...room.teamProposal],
    success,
    fails: failVotes,
    requiredFails
  });

  const teamNames = room.teamProposal.map(id => room.players[id].name).join(', ');
  addLog(room, `Misión ${missionIndex + 1} [${teamNames}]: ${success ? 'ÉXITO' : 'FALLO'} (${failVotes}/${requiredFails} fallos)`);
  io.to(roomId).emit('systemMessage', `🎯 Misión ${missionIndex + 1}: ${success ? '✅ ÉXITO' : '❌ FALLO'} (${failVotes}/${requiredFails} sabotajes)`);

  // Reset for next mission
  room.currentMission++;
  room.rejectedProposals = 0;
  room.teamProposal = [];
  room.teamVotes = {};
  room.missionVotes = {};
  room.leaderIndex = (room.leaderIndex + 1) % getAlivePlayers(room).length;
  room.currentLeader = getAlivePlayers(room)[room.leaderIndex].id;

  if (!checkAvalonWinCondition(roomId, io)) {
    room.phase = 'team-proposal';
    io.to(roomId).emit('systemMessage', `⚔️ Siguiente misión. Líder: ${room.players[room.currentLeader].name}`);
    broadcastRoomState(roomId, io);
  }
}

function handleAvalonTeamProposal(roomId, socket, targetIds, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.phase !== 'team-proposal' || socket.playerId !== room.currentLeader) return;

  const missionIndex = room.currentMission;
  const requiredSize = MISSION_SIZES[parseInt(room.config.players)][missionIndex];

  if (targetIds.length !== requiredSize) {
    return socket.emit('systemMessage', `❌ El equipo debe tener exactamente ${requiredSize} jugadores.`);
  }

  // Validate all targets are alive
  const allAlive = targetIds.every(id => room.players[id] && room.players[id].alive);
  if (!allAlive) {
    return socket.emit('systemMessage', '❌ Solo puedes elegir jugadores vivos.');
  }

  room.teamProposal = targetIds;
  room.teamVotes = {};
  room.phase = 'team-vote';

  const names = targetIds.map(id => room.players[id].name).join(', ');
  addLog(room, `Líder ${room.players[socket.playerId].name} propone equipo: ${names}`);
  io.to(roomId).emit('systemMessage', `👑 ${room.players[socket.playerId].name} propone equipo: ${names}. Votad Aprobar/Rechazar.`);
  broadcastRoomState(roomId, io);
}

function handleAvalonTeamVote(roomId, socket, vote, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.phase !== 'team-vote') return;
  if (!room.players[socket.playerId] || !room.players[socket.playerId].alive) return;

  room.teamVotes[socket.playerId] = vote;
  socket.emit('systemMessage', `✅ Voto registrado: ${vote === 'approve' ? 'Aprobar' : 'Rechazar'}.`);

  const aliveCount = getAlivePlayers(room).length;
  if (Object.keys(room.teamVotes).length >= aliveCount) {
    resolveTeamVote(roomId, io);
  }
}

function handleAvalonMissionVote(roomId, socket, vote, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.phase !== 'mission') return;
  if (!room.teamProposal.includes(socket.playerId)) return;
  if (!room.players[socket.playerId] || !room.players[socket.playerId].alive) return;

  const p = room.players[socket.playerId];
  if (vote === 'fail' && p.team !== 'evil') {
    return socket.emit('systemMessage', '❌ Solo los jugadores del Mal pueden sabotear.');
  }

  room.missionVotes[socket.playerId] = vote;
  socket.emit('systemMessage', `✅ Voto de misión registrado: ${vote === 'success' ? 'Éxito' : 'Fallo'}.`);

  if (Object.keys(room.missionVotes).length >= room.teamProposal.length) {
    resolveMission(roomId, io);
  }
}

function handleAvalonAssassinKill(roomId, socket, targetId, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.phase !== 'assassin') return;
  if (socket.playerId !== room.hostId && room.config.mode === 'manual') return;

  // In auto mode, only the Assassin can do this
  if (room.config.mode !== 'manual') {
    const assassin = Object.entries(room.players).find(([id, p]) => p.role === 'assassin' && p.alive);
    if (!assassin || assassin[0] !== socket.playerId) return;
  }

  const target = room.players[targetId];
  if (!target || target.role !== 'merlin') {
    // Assassin failed
    room.phase = 'final';
    room.winner = 'Bien';
    addLog(room, `🛡️ El Asesino falló. Merlín vive. El Bien gana.`);
    io.to(roomId).emit('gameOver', '🛡️ ¡El Asesino no mató a Merlín! ¡El Bien gana!');
    broadcastRoomState(roomId, io);
    return;
  }

  // Assassin killed Merlin
  room.phase = 'final';
  room.winner = 'Mal';
  addLog(room, `⚔️ El Asesino mató a Merlín. El Mal gana.`);
  io.to(roomId).emit('gameOver', '⚔️ ¡El Asesino asesinó a Merlín! ¡El Mal gana!');
  broadcastRoomState(roomId, io);
}

function handleAvalonLadyOfTheLake(roomId, socket, targetId, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.ladyOfTheLake.used) return;
  if (socket.playerId !== room.ladyOfTheLake.holder) return;

  const target = room.players[targetId];
  if (!target || !target.alive || targetId === socket.playerId) return;

  room.ladyOfTheLake.used = true;
  room.ladyOfTheLake.target = targetId;

  const alignment = target.team === 'good' ? 'Bien 🛡️' : 'Mal ⚔️';
  socket.emit('systemMessage', `🔮 Dama del Lago: ${target.name} es del ${alignment}.`);
  addLog(room, `🔮 Dama del Lago usada por ${room.players[socket.playerId].name} sobre ${target.name}: ${alignment}`);

  // Pass Lady to target for next mission (optional rule)
  broadcastRoomState(roomId, io);
}

function handleNextPhaseAvalon(roomId, socket, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.hostId !== socket.playerId) return;

  // Manual mode: host advances phases
  if (room.config.mode === 'manual') {
    if (room.phase === 'team-proposal') {
      // Host manually sets team, then advances to vote
      room.phase = 'team-vote';
      io.to(roomId).emit('systemMessage', '🗳️ Votación del equipo propuesta por el Narrador.');
    } else if (room.phase === 'team-vote') {
      resolveTeamVote(roomId, io);
    } else if (room.phase === 'mission') {
      resolveMission(roomId, io);
    } else if (room.phase === 'assassin') {
      io.to(socket.roomId).emit('systemMessage', 'El Narrador debe usar assassinKill con targetId.');
    }
    broadcastRoomState(roomId, io);
  }
}

function handleRestartAvalon(roomId, socket, io) {
  const room = require('./roomManager').getRoom(roomId);
  if (!room || room.hostId !== socket.playerId) return;

  room.phase = 'lobby';
  room.winner = null;
  room.missionHistory = [];
  room.currentMission = 0;
  room.teamProposal = [];
  room.teamVotes = {};
  room.missionVotes = {};
  room.leaderIndex = 0;
  room.rejectedProposals = 0;
  room.currentLeader = null;
  room.ladyOfTheLake = { used: false, target: null, holder: null };

  Object.keys(room.players).forEach(id => {
    const p = room.players[id];
    p.role = null;
    p.team = null;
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

module.exports = {
  startAvalonGame,
  checkAvalonWinCondition,
  resolveTeamVote,
  resolveMission,
  handleAvalonTeamProposal,
  handleAvalonTeamVote,
  handleAvalonMissionVote,
  handleAvalonAssassinKill,
  handleAvalonLadyOfTheLake,
  handleNextPhaseAvalon,
  handleRestartAvalon,
  AVALON_ROLES,
  MISSION_SIZES,
  FAILS_REQUIRED
};