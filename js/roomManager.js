const path = require('path');
const fs = require('fs');

const rooms = {};
const rutaHistorial = path.join(__dirname, '..', 'historial_salas.json');

let ioInstance = null;

function setIO(io) {
  ioInstance = io;
}

function getIO() {
  return ioInstance;
}

function addLog(room, text) {
  if (!room.gameLog) room.gameLog = [];
  const time = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  room.gameLog.push(`[${time}] ${text}`);
}

function getAlivePlayers(room) {
  return Object.entries(room.players)
    .filter(([, p]) => p.alive)
    .map(([id, p]) => ({ id, ...p }));
}

function broadcastRoomState(roomId, io) {
  const room = rooms[roomId];
  if (!room) return;
  const state = {
    gameType: room.gameType,
    phase: room.phase,
    config: room.config,
    players: Object.entries(room.players).map(([id, p]) => ({
      id, name: p.name, alive: p.alive, isHost: p.isHost, connected: p.connected
    })),
    hostId: room.hostId,
    aliveRoles: {
      mafia: Object.values(room.players).some(p => p.role === 'mafia' && p.alive),
      doctor: Object.values(room.players).some(p => p.role === 'doctor' && p.alive),
      detective: Object.values(room.players).some(p => p.role === 'detective' && p.alive)
    },
    finalists: room.finalists
  };
  io.to(roomId).emit('roomState', state);
}

function cerrarSala(roomId, io) {
  const room = rooms[roomId];
  if (!room) return;

  if (room.debateTimer) clearTimeout(room.debateTimer);

  console.log(`[Limpiando] Guardando historial y eliminando sala ${roomId}`);

  const resumen = {
    fecha: new Date().toLocaleString('es-AR'),
    sala: roomId,
    juego: room.gameType,
    ganador: room.winner || 'Abandonada (Nadie ganó)',
    jugadores: room.historyPlayers || [],
    historial_completo: room.gameLog
  };

  let historialCompleto = [];
  try {
    if (fs.existsSync(rutaHistorial)) {
      const data = fs.readFileSync(rutaHistorial, 'utf8');
      historialCompleto = JSON.parse(data);
    }
  } catch (error) {}

  historialCompleto.push(resumen);
  fs.writeFileSync(rutaHistorial, JSON.stringify(historialCompleto, null, 2));
  delete rooms[roomId];
}

function createRoom(roomId, playerId, hostName, gameType, config = {}) {
  const isManual = gameType === 'mafia' && config.mode === 'manual';
  const isNarrator = isManual && config.manualNames && config.manualNames.length === config.players;

  rooms[roomId] = {
    gameType,
    config,
    hostId: playerId,
    phase: 'lobby',
    players: {},
    historyPlayers: [hostName],
    votes: {},
    chatHistory: [],
    gameLog: [],
    winner: null,
    deleteTimeout: null,
    debateTimer: null,
    nightActions: { mafia: {}, doctor: {}, detective: {} },
    actedPlayers: [],
    lastProtected: null
  };

  if (isNarrator) {
    rooms[roomId].players[playerId] = { name: hostName + ' (Narrador)', alive: false, isHost: true, connected: true, role: null };
  } else {
    rooms[roomId].players[playerId] = { name: hostName, alive: true, isHost: true, connected: true, role: null };
  }

  if (isManual && config.manualNames) {
    config.manualNames.forEach((name, index) => {
      const fakeId = 'manual_' + index;
      rooms[roomId].players[fakeId] = { name: name, alive: true, isHost: false, connected: true, role: null };
      if (!rooms[roomId].historyPlayers.includes(name)) {
        rooms[roomId].historyPlayers.push(name);
      }
    });
  }

  addLog(rooms[roomId], `Sala ${roomId} creada por ${hostName} para jugar a ${gameType}.`);
  return rooms[roomId];
}

function getRoom(roomId) {
  return rooms[roomId];
}

function deleteRoom(roomId) {
  delete rooms[roomId];
}

function getAllRooms() {
  return rooms;
}

module.exports = {
  rooms,
  rutaHistorial,
  addLog,
  getAlivePlayers,
  broadcastRoomState,
  cerrarSala,
  createRoom,
  getRoom,
  deleteRoom,
  getAllRooms,
  setIO,
  getIO
};