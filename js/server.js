const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/js', express.static(__dirname));

// Módulos
const roomManager = require('./roomManager');
const mafiaLogic = require('./mafiaLogic');
const islandLogic = require('./islandLogic');
const avalonLogic = require('./avalonLogic');

// Pasar io a roomManager para que pueda emitir eventos
roomManager.setIO(io);

io.on('connection', (socket) => {
  // --- Sala ---
  socket.on('checkRoom', ({ roomId }, callback) => {
    const room = roomManager.getRoom(roomId);
    if (room) callback({
      exists: true,
      gameType: room.gameType,
      phase: room.phase,
      full: ((room.gameType === 'mafia' || room.gameType === 'avalon') && Object.keys(room.players).length >= room.config.players)
    });
    else callback({ exists: false });
  });

  socket.on('createRoom', ({ roomId, playerName, gameType, playerId, config }, callback) => {
    if (roomManager.getRoom(roomId)) return callback({ ok: false, msg: 'Esa sala ya existe.' });
    socket.playerId = playerId;
    socket.roomId = roomId;
    roomManager.createRoom(roomId, playerId, playerName, gameType, config);
    socket.join(roomId);
    callback({ ok: true });
    roomManager.broadcastRoomState(roomId, io);
  });

  socket.on('joinRoom', ({ roomId, playerName, gameType, playerId }, callback) => {
    const room = roomManager.getRoom(roomId);
    if (!room) return callback({ ok: false, msg: 'Sala no encontrada.' });
    if (room.phase !== 'lobby') return callback({ ok: false, msg: 'La partida ya empezó.' });
    if (room.gameType !== gameType) return callback({ ok: false, msg: 'Esa sala es para otro juego.' });
    if ((room.gameType === 'mafia' || room.gameType === 'avalon') && Object.keys(room.players).length >= room.config.players) {
      return callback({ ok: false, msg: 'La sala está llena.' });
    }
    if (room.deleteTimeout) { clearTimeout(room.deleteTimeout); room.deleteTimeout = null; }
    if (playerName.length > 20) return callback({ ok: false, msg: 'El apodo es muy largo.' });

    socket.playerId = playerId;
    socket.roomId = roomId;

    if (!room.historyPlayers.includes(playerName)) room.historyPlayers.push(playerName);
    room.players[playerId] = { name: playerName, alive: true, isHost: false, connected: true, role: null };

    socket.join(roomId);
    callback({ ok: true });
    roomManager.addLog(room, `${playerName} se unió a la sala.`);
    roomManager.broadcastRoomState(roomId, io);
    io.to(roomId).emit('systemMessage', `${playerName} se unió.`);
  });

  socket.on('reconnectRoom', ({ roomId, playerId, playerName }, callback) => {
    const room = roomManager.getRoom(roomId);
    if (!room) return callback({ ok: false, msg: 'Sala no encontrada o cerrada.' });
    socket.playerId = playerId;
    socket.roomId = roomId;
    socket.join(roomId);
    if (room.deleteTimeout) { clearTimeout(room.deleteTimeout); room.deleteTimeout = null; }
    if (room.players[playerId]) {
      room.players[playerId].connected = true;
      roomManager.addLog(room, `🔄 ${playerName} se reconectó.`);
      io.to(roomId).emit('systemMessage', `🔄 ${playerName} se reconectó.`);
      if ((room.gameType === 'mafia' || room.gameType === 'avalon') && room.phase !== 'lobby' && room.players[playerId].role) {
        const p = room.players[playerId];
        let displayRole, msg;
        if (room.gameType === 'mafia') {
          displayRole = p.role === 'villager' ? 'VILLERO' : p.role.toUpperCase();
          msg = `Tu rol es: ${displayRole}`;
          if (p.role === 'mafia') {
            const allies = Object.entries(room.players).filter(([id, other]) => other.role === 'mafia' && id !== playerId).map(([, other]) => other.name);
            if(allies.length > 0) msg += `. Tus compañeros mafiosos son: ${allies.join(', ')}`;
          }
        } else if (room.gameType === 'avalon') {
          const roleInfo = avalonLogic.AVALON_ROLES[p.role];
          displayRole = roleInfo.name;
          msg = `Tu rol es: ${displayRole} (${p.team === 'good' ? 'Bien 🛡️' : 'Mal ⚔️'})\n${roleInfo.description}`;
          if (p.role === 'merlin') {
            const evilPlayers = Object.entries(room.players).filter(([id, other]) => {
              const otherRoleInfo = avalonLogic.AVALON_ROLES[other.role];
              return otherRoleInfo && otherRoleInfo.team === 'evil' && other.role !== 'mordred';
            }).map(([, other]) => other.name);
            if (evilPlayers.length > 0) msg += `\nLos malvados son: ${evilPlayers.join(', ')}`;
          }
          if (p.role === 'percival') {
            const merlinMorgana = Object.entries(room.players).filter(([id, other]) => other.role === 'merlin' || other.role === 'morgana')
              .map(([, other]) => `${other.name} (¿Merlín o Morgana?)`);
            if (merlinMorgana.length > 0) msg += `\nMerlín/Morgana: ${merlinMorgana.join(', ')}`;
          }
          if (p.team === 'evil') {
            const allies = Object.entries(room.players).filter(([id, other]) => other.team === 'evil' && id !== playerId)
              .map(([, other]) => `${other.name} (${avalonLogic.AVALON_ROLES[other.role].name})`);
            if (allies.length > 0) msg += `\nTus compañeros: ${allies.join(', ')}`;
          }
        }
        socket.emit('systemMessage', `🤫 ${msg}`);
      }
    } else {
      room.players[playerId] = { name: playerName, alive: true, isHost: false, connected: true, role: null, team: null };
    }
    callback({ ok: true });
    roomManager.broadcastRoomState(roomId, io);
  });

  // --- Inicio de partida ---
  socket.on('startGame', () => {
    const room = roomManager.getRoom(socket.roomId);
    if (!room || room.hostId !== socket.playerId) return;
    if (room.gameType === 'island') {
      if (roomManager.getAlivePlayers(room).length < 3) return socket.emit('systemMessage', 'Mínimo 3 jugadores para empezar.');
      room.phase = 'debate';
      roomManager.addLog(room, `🔥 Comienza el Día 1.`);
      roomManager.broadcastRoomState(socket.roomId, io);
      io.to(socket.roomId).emit('systemMessage', '🔥 Comienza el debate.');
    } else if (room.gameType === 'mafia') {
      mafiaLogic.startMafiaGame(socket.roomId, io);
    } else if (room.gameType === 'avalon') {
      avalonLogic.startAvalonGame(socket.roomId, io);
    }
  });

  // --- Acciones nocturnas (Mafia) ---
  socket.on('nightAction', ({ actionType, targetId }) => {
    mafiaLogic.handleNightAction(socket.roomId, socket, actionType, targetId, io);
  });

  // --- Votación manual (Narrador) ---
  socket.on('hostManualVote', ({ targetId }) => {
    mafiaLogic.handleHostManualVote(socket.roomId, socket, targetId, io);
  });

  // --- Aldeano resolvió matemática (modo auto) ---
  socket.on('villagerDone', () => {
    mafiaLogic.handleVillagerDone(socket.roomId, socket, io);
  });

  // --- Avanzar fase ---
  socket.on('nextPhase', () => {
    const room = roomManager.getRoom(socket.roomId);
    if (!room || room.hostId !== socket.playerId) return;

    if (room.gameType === 'mafia') {
      mafiaLogic.handleNextPhaseMafia(socket.roomId, socket, io);
    } else if (room.gameType === 'island') {
      islandLogic.handleNextPhaseIsland(socket.roomId, socket, io);
    } else if (room.gameType === 'avalon') {
      avalonLogic.handleNextPhaseAvalon(socket.roomId, socket, io);
    }
  });

  // --- Avalon: Propuesta de equipo ---
  socket.on('avalonProposeTeam', (targetIds) => {
    avalonLogic.handleAvalonTeamProposal(socket.roomId, socket, targetIds, io);
  });

  // --- Avalon: Votación de equipo ---
  socket.on('avalonTeamVote', (vote) => {
    avalonLogic.handleAvalonTeamVote(socket.roomId, socket, vote, io);
  });

  // --- Avalon: Votación de misión ---
  socket.on('avalonMissionVote', (vote) => {
    avalonLogic.handleAvalonMissionVote(socket.roomId, socket, vote, io);
  });

  // --- Avalon: Asesino mata a Merlín ---
  socket.on('avalonAssassinKill', (targetId) => {
    avalonLogic.handleAvalonAssassinKill(socket.roomId, socket, targetId, io);
  });

  // --- Avalon: Dama del Lago ---
  socket.on('avalonLadyOfTheLake', (targetId) => {
    avalonLogic.handleAvalonLadyOfTheLake(socket.roomId, socket, targetId, io);
  });

  // --- Chat ---
  socket.on('chatMessage', (text) => {
    const room = roomManager.getRoom(socket.roomId);
    if (!room) return;
    const player = room.players[socket.playerId];
    if (!player || (!player.alive && room.phase !== 'final')) return;

    // Chat privado para mafia (noche) y evil de Avalon (siempre)
    const isMafiaNight = room.phase === 'night' && player.role === 'mafia';
    const isAvalonEvil = room.gameType === 'avalon' && player.team === 'evil';

    if (isMafiaNight || isAvalonEvil) {
      const msg = { from: player.name, text, private: true };
      const label = isMafiaNight ? 'Mafia' : 'Mal';
      roomManager.addLog(room, `🤫 (${label}) ${player.name}: ${text}`);

      // Enviamos el mensaje solo a los malvados vivos
      Object.entries(room.players).forEach(([id, p]) => {
        const isEvil = (room.gameType === 'mafia' && p.role === 'mafia') || (room.gameType === 'avalon' && p.team === 'evil');
        if (isEvil && p.alive) {
          const evilSocket = Array.from(io.sockets.sockets.values()).find(s => s.playerId === id && s.roomId === socket.roomId);
          if (evilSocket) io.to(evilSocket.id).emit('chatMessage', msg);
        }
      });
      return;
    }

    // Si es de día o fase final, el chat es público para todos
    const msg = { from: player.name, text, private: false };
    roomManager.addLog(room, `💬 ${player.name}: ${text}`);
    io.to(socket.roomId).emit('chatMessage', msg);
  });

  socket.on('whisper', ({ toId, text }) => {
    const room = roomManager.getRoom(socket.roomId);
    if (!room) return;
    const fromPlayer = room.players[socket.playerId];
    const toPlayer = room.players[toId];
    if (!fromPlayer || !fromPlayer.alive || !toPlayer || !toPlayer.alive) return;

    const msg = { from: fromPlayer.name, text, private: true };
    roomManager.addLog(room, `🤫 ${fromPlayer.name} a ${toPlayer.name}: ${text}`);

    const toSocket = Array.from(io.sockets.sockets.values()).find(s => s.playerId === toId && s.roomId === socket.roomId);
    if (toSocket) io.to(toSocket.id).emit('whisper', { ...msg, to: toPlayer.name });
    socket.emit('whisper', { ...msg, to: toPlayer.name, fromSelf: true });
  });

  // --- Reiniciar sala ---
  socket.on('restartGame', () => {
    const room = roomManager.getRoom(socket.roomId);
    if (!room || room.hostId !== socket.playerId) return;

    if (room.gameType === 'mafia') {
      mafiaLogic.handleRestartGame(socket.roomId, socket, io);
    } else if (room.gameType === 'avalon') {
      avalonLogic.handleRestartAvalon(socket.roomId, socket, io);
    } else {
      // Island restart logic inline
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
        p.team = null;
        if (room.config.mode === 'manual' && p.isHost) {
          p.alive = false;
        } else {
          p.alive = true;
        }
      });

      roomManager.addLog(room, `🔄 El Host reinició la sala.`);
      roomManager.broadcastRoomState(socket.roomId, io);
      io.to(socket.roomId).emit('systemMessage', '🔄 La partida se ha reiniciado.');
      io.to(socket.roomId).emit('clearChat');
    }
  });

  // --- Votación pública ---
  socket.on('castVote', (targetId) => {
    mafiaLogic.handleCastVote(socket.roomId, socket, targetId);
  });

  // --- Jurado (The Island) ---
  socket.on('juryVote', (finalistId) => {
    islandLogic.handleJuryVote(socket.roomId, socket, finalistId, io);
  });

  // --- Declarar ganador (The Island) ---
  socket.on('declareWinner', () => {
    islandLogic.handleDeclareWinner(socket.roomId, socket, io);
  });

  // --- Logs ---
  socket.on('getLog', () => {
    const room = roomManager.getRoom(socket.roomId);
    if (room) socket.emit('logData', room.gameLog);
  });

  // --- Salir / Desconexión ---
  socket.on('leaveRoom', () => {
    const roomId = socket.roomId;
    if (!roomId || !roomManager.getRoom(roomId)) return;
    const room = roomManager.getRoom(roomId);
    const player = room.players[socket.playerId];

    if (player) {
      roomManager.addLog(room, `🚪 ${player.name} salió.`);
      delete room.players[socket.playerId];
      socket.leave(roomId);
      socket.roomId = null;

      if (room.hostId === socket.playerId) {
        const remainingIds = Object.keys(room.players);
        if (remainingIds.length > 0) {
          room.hostId = remainingIds[0];
          room.players[room.hostId].isHost = true;
          io.to(roomId).emit('systemMessage', `👑 ${room.players[room.hostId].name} es el nuevo anfitrión.`);
        }
      }

      io.to(roomId).emit('systemMessage', `🚪 ${player.name} abandonó.`);
      roomManager.broadcastRoomState(roomId, io);

      const clientes = io.sockets.adapter.rooms.get(roomId);
      if (!clientes || clientes.size === 0) {
        if (room.deleteTimeout) clearTimeout(room.deleteTimeout);
        room.deleteTimeout = setTimeout(() => {
          roomManager.cerrarSala(roomId, io);
        }, 30000);
      }
    }
  });

  socket.on('disconnect', () => {
    const roomId = socket.roomId;
    if (!roomId || !roomManager.getRoom(roomId) || !socket.playerId) return;

    const room = roomManager.getRoom(roomId);
    const player = room.players[socket.playerId];

    if (player) {
      player.connected = false;
      roomManager.addLog(room, `🔌 ${player.name} se desconectó.`);
      io.to(roomId).emit('systemMessage', `${player.name} perdió conexión.`);
      roomManager.broadcastRoomState(roomId, io);
    }

    const clientes = io.sockets.adapter.rooms.get(roomId);
    if (!clientes || clientes.size === 0) {
      if (room.deleteTimeout) clearTimeout(room.deleteTimeout);
      room.deleteTimeout = setTimeout(() => {
        const clientesAhora = io.sockets.adapter.rooms.get(roomId);
        if (!clientesAhora || clientesAhora.size === 0) roomManager.cerrarSala(roomId, io);
      }, 30000);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Servidor en http://localhost:${PORT}`));