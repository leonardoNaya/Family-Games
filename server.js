'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

// ---------------------------------------------------------------------------
// Utility Helpers
// ---------------------------------------------------------------------------

function getLanAddresses() {
  const nets = os.networkInterfaces();
  const addrs = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        addrs.push(net.address);
      }
    }
  }
  return addrs;
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    const bytes = crypto.randomBytes(4);
    code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[bytes[i] % chars.length];
    }
  } while (rooms.has(code));
  return code;
}

function generateId(len = 12) {
  return crypto.randomBytes(Math.ceil(len / 2)).toString('hex').slice(0, len);
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function calcAutoRoles(count) {
  const n = Math.max(4, count);
  const mafia = Math.floor((n - 3) / 4) + 1;
  const detective = n <= 10 ? 1 : Math.floor((n - 3) / 4);
  const doctor = n <= 10 ? 1 : Math.floor((n - 3) / 4);
  const villager = Math.max(0, n - mafia - detective - doctor);
  return { mafia, detective, doctor, villager };
}

function sanitizeName(raw) {
  return String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 20);
}

const OPTIONAL_ROLE_KEYS = [
  'tough_guy',   // Tipo Duro
  'jester',      // Bufón
  'gangster',    // Gangster
  'corruptible', // Embrujado -> Sobornable
  'brothers',    // Hermanos
  'chemist',     // Bruja -> Químico
  'mayor',       // Alcalde
  'saboteur',    // Vampiro -> Saboteador
  'celebrity',   // Sirena -> Celebridad
  'diplomat',    // Princesa -> Diplomático
  'reviver',     // Nigromante -> Reanimador
  'assassin',    // Asesino
  'reporter'     // Town Crier -> Reportero
];

function isMafiaTeam(role) {
  return role === 'mafia' || role === 'gangster' || role === 'saboteur';
}

function sanitizeOptionalRoles(raw) {
  const out = {};
  for (const k of OPTIONAL_ROLE_KEYS) {
    out[k] = Math.max(0, Math.min(20, Math.floor(Number(raw && raw[k]) || 0)));
  }
  return out;
}

function sanitizeSettings(raw, playerCount) {
  const mode = raw && raw.roleMode === 'manual' ? 'manual' : 'auto';
  const doctorNoConsecutive = raw ? Boolean(raw.doctorNoConsecutive) : true;
  let doctorSelfSaveLimit = raw && raw.doctorSelfSaveLimit !== undefined ? Number(raw.doctorSelfSaveLimit) : 1;
  if (!Number.isFinite(doctorSelfSaveLimit) || doctorSelfSaveLimit < -1) doctorSelfSaveLimit = 1;
  doctorSelfSaveLimit = Math.floor(doctorSelfSaveLimit);
  if (doctorSelfSaveLimit > 99) doctorSelfSaveLimit = 99;

  const revealRoleOnDeath = raw ? Boolean(raw.revealRoleOnDeath) : false;

  let debateSeconds = raw && raw.debateSeconds !== undefined ? Number(raw.debateSeconds) : 120;
  if (!Number.isFinite(debateSeconds) || debateSeconds < 0) debateSeconds = 120;
  debateSeconds = Math.min(900, Math.floor(debateSeconds));

  let manualRoles = raw && raw.manualRoles ? {
    mafia: Math.max(1, Math.floor(Number(raw.manualRoles.mafia) || 1)),
    detective: Math.max(0, Math.floor(Number(raw.manualRoles.detective) || 0)),
    doctor: Math.max(0, Math.floor(Number(raw.manualRoles.doctor) || 0))
  } : calcAutoRoles(playerCount || 4);

  const optionalRoles = sanitizeOptionalRoles(raw && raw.optionalRoles);

  return {
    roleMode: mode,
    manualRoles,
    optionalRoles,
    doctorNoConsecutive,
    doctorSelfSaveLimit,
    revealRoleOnDeath,
    debateSeconds
  };
}

// ---------------------------------------------------------------------------
// Minimal RFC 6455 WebSocket Implementation (Zero Dependencies)
// ---------------------------------------------------------------------------

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function createFrame(payload, opcode = 0x1) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  const len = buf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, buf]);
}

function sendJson(socket, obj) {
  if (!socket || socket.destroyed || !socket.writable) return;
  try {
    socket.write(createFrame(JSON.stringify(obj)));
  } catch (_) {
    // Ignore broken pipe
  }
}

function attachWebSocket(server, onConnection) {
  server.on('upgrade', (req, socket, head) => {
    const key = req.headers['sec-websocket-key'];
    const upgrade = (req.headers['upgrade'] || '').toLowerCase();
    const urlPath = (req.url || '/').split('?')[0];

    // Solo permitir upgrade WebSocket en /ws
    if (urlPath !== '/ws') {
      try { socket.write('HTTP/1.1 404 Not Found\r\n\r\n'); } catch (_) {}
      socket.destroy();
      return;
    }

    if (!key || upgrade !== 'websocket') {
      socket.destroy();
      return;
    }

    // Validar Origen: rechazar orígenes que no estén en la lista blanca
    const origin = req.headers.origin;
    if (origin && origin !== 'null') {
      let allowed = ALLOWED_ORIGINS.size > 0 && ALLOWED_ORIGINS.has(origin);
      // Si no hay lista blanca configurada, aceptar el origen del propio Host
      if (!allowed && ALLOWED_ORIGINS.size === 0) {
        const host = req.headers.host || '';
        allowed = origin === `http://${host}` || origin === `https://${host}`;
      }
      if (!allowed) {
        try { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); } catch (_) {}
        socket.destroy();
        return;
      }
    }

    // Rate limiting de conexiones WS por IP
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim() || 'unknown';
    if (!rateLimitCheck(ip, 'ws')) {
      try { socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n'); } catch (_) {}
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64');

    socket.write([
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n'
    ].join('\r\n'));

    const client = {
      id: generateId(10),
      socket,
      roomCode: null,
      playerId: null,
      alive: true,
      send(obj) {
        sendJson(socket, obj);
      },
      close() {
        try {
          if (!socket.destroyed) {
            socket.write(createFrame(Buffer.alloc(0), 0x8));
            socket.end();
          }
        } catch (_) {}
      }
    };

    let buffer = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
    let fragmented = [];
    let fragmentedOpcode = 0;

    function handleData(chunk) {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 2) {
        const b0 = buffer[0];
        const b1 = buffer[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (buffer.length < 4) return;
          payloadLen = buffer.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (buffer.length < 10) return;
          const bigLen = buffer.readBigUInt64BE(2);
          if (bigLen > 1024n * 1024n) {
            socket.destroy();
            return;
          }
          payloadLen = Number(bigLen);
          offset = 10;
        }

        const maskLen = masked ? 4 : 0;
        if (buffer.length < offset + maskLen + payloadLen) return;

        let mask;
        if (masked) {
          mask = buffer.subarray(offset, offset + 4);
          offset += 4;
        }

        const payload = Buffer.from(buffer.subarray(offset, offset + payloadLen));
        buffer = buffer.subarray(offset + payloadLen);

        if (masked) {
          for (let i = 0; i < payload.length; i++) {
            payload[i] ^= mask[i % 4];
          }
        }

        if (opcode === 0x8) {
          // Close
          client.close();
          return;
        }
        if (opcode === 0x9) {
          // Ping -> Pong
          try {
            socket.write(createFrame(payload, 0xA));
          } catch (_) {}
          continue;
        }
        if (opcode === 0xA) {
          client.alive = true;
          continue;
        }

        if (opcode === 0x0) {
          fragmented.push(payload);
          if (fin) {
            const full = Buffer.concat(fragmented);
            fragmented = [];
            if (fragmentedOpcode === 0x1) {
              dispatchMessage(client, full.toString('utf8'));
            }
          }
        } else if (opcode === 0x1) {
          if (fin) {
            dispatchMessage(client, payload.toString('utf8'));
          } else {
            fragmentedOpcode = opcode;
            fragmented = [payload];
          }
        }
      }
    }

    socket.on('data', handleData);
    socket.on('close', () => handleDisconnect(client));
    socket.on('error', () => handleDisconnect(client));

    onConnection(client);
  });
}

// ---------------------------------------------------------------------------
// Game Room State & Authoritative Logic
// ---------------------------------------------------------------------------

const rooms = new Map();
const clientsById = new Map();
const sessionTokens = new Map(); // playerId -> session token (verificación de propiedad en reconnect/join_room)
const rateLimit = new Map();     // ip -> { wsConnections, messages, roomCreates, windowStart }
const ALLOWED_ORIGINS = new Set(); // orígenes permitidos para WS (vacío = solo origen nulo/localhost)

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const MAX_WS_CONNECTIONS_PER_IP = 10;
const MAX_MESSAGES_PER_WINDOW = 200;
const MAX_ROOM_CREATES_PER_WINDOW = 20;

function rateLimitCheck(ip, kind) {
  const now = Date.now();
  let entry = rateLimit.get(ip);
  if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    entry = { wsConnections: 0, messages: 0, roomCreates: 0, windowStart: now };
    rateLimit.set(ip, entry);
  }
  if (kind === 'ws') { entry.wsConnections++; return entry.wsConnections <= MAX_WS_CONNECTIONS_PER_IP; }
  if (kind === 'msg') { entry.messages++; return entry.messages <= MAX_MESSAGES_PER_WINDOW; }
  if (kind === 'room') { entry.roomCreates++; return entry.roomCreates <= MAX_ROOM_CREATES_PER_WINDOW; }
  return true;
}

function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

function sanitizeIslandSettings(raw) {
  let nightSeconds = raw && raw.nightSeconds !== undefined ? Number(raw.nightSeconds) : 60;
  if (!Number.isFinite(nightSeconds) || nightSeconds < 0) nightSeconds = 60;
  nightSeconds = Math.min(600, Math.floor(nightSeconds));

  let daySeconds = raw && raw.daySeconds !== undefined ? Number(raw.daySeconds) : 120;
  if (!Number.isFinite(daySeconds) || daySeconds < 0) daySeconds = 120;
  daySeconds = Math.min(900, Math.floor(daySeconds));

  const revealDayVotes = raw ? Boolean(raw.revealDayVotes) : false;

  return {
    nightSeconds,
    daySeconds,
    revealDayVotes
  };
}

function calcAvalonDefaults(count) {
  const n = Math.max(5, count);
  const impostors = n <= 6 ? 2 : n <= 9 ? 3 : n <= 12 ? 4 : Math.max(4, Math.floor(n / 3));
  let sizes;
  if (n === 5) sizes = [2, 3, 2, 3, 3];
  else if (n === 6) sizes = [2, 3, 4, 3, 4];
  else if (n === 7) sizes = [2, 3, 3, 4, 4];
  else if (n === 8 || n === 9 || n === 10) sizes = [3, 4, 4, 5, 5];
  else {
    const base = Math.max(3, Math.floor(n * 0.4));
    const maxSize = Math.min(n - 1, base + 2); // Leader cannot pick self, so max is n-1
    sizes = [base, Math.min(n - 1, base + 1), Math.min(n - 1, base + 1), maxSize, maxSize];
  }
  return { impostors, missionSizes: sizes };
}

function sanitizeAvalonSettings(raw, playerCount) {
  const n = Math.max(5, playerCount || 5);
  const defaults = calcAvalonDefaults(n);
  const configMode = raw && raw.configMode === 'manual' ? 'manual' : 'auto';

  let impostors = raw && raw.impostors !== undefined ? Number(raw.impostors) : defaults.impostors;
  if (!Number.isFinite(impostors) || impostors < 1) impostors = defaults.impostors;
  impostors = Math.min(Math.max(1, n - 1), Math.floor(impostors));

  let missionSizes = defaults.missionSizes;
  if (raw && Array.isArray(raw.missionSizes) && raw.missionSizes.length === 5) {
    missionSizes = raw.missionSizes.map((s, idx) => {
      const val = Math.floor(Number(s) || defaults.missionSizes[idx]);
      return Math.max(1, Math.min(n - 1, val)); // max n-1 because leader cannot pick self
    });
  }

  let debateSeconds = raw && raw.debateSeconds !== undefined ? Number(raw.debateSeconds) : 120;
  if (!Number.isFinite(debateSeconds) || debateSeconds < 0) debateSeconds = 120;
  debateSeconds = Math.min(900, Math.floor(debateSeconds));

  return {
    configMode,
    impostors: configMode === 'auto' ? defaults.impostors : impostors,
    missionSizes: configMode === 'auto' ? defaults.missionSizes : missionSizes,
    debateSeconds
  };
}

function createRoom(hostName, client, game = 'mafia') {
  const code = generateRoomCode();
  const hostId = generateId(12);
  const roomGame = game === 'island' ? 'island' : game === 'avalon' ? 'avalon' : 'mafia';
  const player = {
    id: hostId,
    name: sanitizeName(hostName) || 'Host',
    role: null,
    alive: true,
    connected: true,
    ready: false,
    selfSavesUsed: 0,
    clientId: client.id
  };

  let room;
  if (roomGame === 'island') {
    room = {
      code,
      game: 'island',
      hostId,
      players: [player],
      settings: sanitizeIslandSettings(null),
      phase: 'lobby', // lobby | night | day | day_result | final_vote | verdict_reveal | game_over
      round: 0,
      nightEndsAt: null,
      nightTimerHandle: null,
      whispers: {}, // pairKey ("id1|id2") -> [{ fromId, fromName, text, ts }]
      deadChat: [], // [{ fromId, fromName, text, ts }]
      dayVotes: {}, // voterId -> targetId
      dayEndsAt: null,
      dayRound: 1, // 1 or 2 (revote)
      revoteCandidates: null, // array of playerIds when dayRound === 2
      dayReport: null,
      finalists: [], // [id1, id2]
      juryVotes: {}, // deadPlayerId -> finalistId
      verdictOrder: [], // [{ jurorId, jurorName, choiceId, choiceName }]
      verdictRevealedCount: 0,
      winner: null, // { id, name, wasTie }
      createdAt: Date.now()
    };
  } else if (roomGame === 'avalon') {
    room = {
      code,
      game: 'avalon',
      hostId,
      players: [player],
      settings: sanitizeAvalonSettings(null, 5),
      phase: 'lobby', // lobby | role_reveal | team_pick | team_vote | team_vote_result | mission_vote | mission_result | game_over
      missionIndex: 0, // 0..4
      missions: ['pending', 'pending', 'pending', 'pending', 'pending'], // pending | success | fail
      rejections: 0, // 0..5
      leaderIndex: 0,
      selectedTeam: [], // playerIds
      teamVotes: {}, // playerId -> 'approve' | 'reject'
      teamVoteResult: null, // { approved, votes: [{ playerId, playerName, vote }] }
      debateEndsAt: null,
      missionVotes: {}, // playerId -> 'success' | 'fail'
      lastMissionResult: null, // 'success' | 'fail'
      winner: null, // 'good' | 'evil'
      winReason: null, // '3_success' | '3_fail' | '5_rejections'
      createdAt: Date.now()
    };
  } else {
    room = {
      code,
      game: 'mafia',
      hostId,
      players: [player],
      settings: sanitizeSettings(null, 4),
      phase: 'lobby', // lobby | role_reveal | night | dawn | day | day_result | game_over
      round: 0,
      nightStep: null, // mafia | detective | doctor
      nightVotes: {}, // { playerId: targetId }
      nightActions: {
        mafiaTarget: null,
        detectiveTarget: null,
        doctorTarget: null,
        chemistSaveTarget: null,
        chemistKillTarget: null,
        assassinTarget: null,
        reviverTarget: null,
        reporterTarget: null
      },
      lastDoctorSavedId: null,
      brothersShieldUsed: false,
      saboteurUsed: false,
      mayorRevealedIds: [],
      diplomatRevealedIds: [],
      skipNextDayVote: false,
      dayVotes: {}, // { voterId: targetId | 'skip' }
      dayEndsAt: null,
      dawnReport: null,
      dayReport: null,
      winner: null,
      jesterWinners: [],
      createdAt: Date.now()
    };
  }

  rooms.set(code, room);
  client.roomCode = code;
  client.playerId = hostId;
  return { room, player };
}

function getPlayer(room, playerId) {
  return room.players.find(p => p.id === playerId) || null;
}

function alivePlayers(room) {
  return room.players.filter(p => p.alive);
}

function aliveByRole(room, role) {
  if (role === 'mafia') return room.players.filter(p => p.alive && isMafiaTeam(p.role));
  return room.players.filter(p => p.alive && p.role === role);
}

function checkWinner(room) {
  const alive = alivePlayers(room);
  const mafias = alive.filter(p => isMafiaTeam(p.role)).length;
  const others = alive.length - mafias;
  if (mafias === 0) return 'villagers';
  if (mafias >= others) return 'mafia';
  return null;
}

function getJesterWinners(room) {
  return room.players.filter(p => p.role === 'jester' && !p.alive).map(p => p.name);
}

function getBlockedDoctorTargets(room, doctorPlayer) {
  const blocked = {};
  if (room.settings.doctorNoConsecutive && room.lastDoctorSavedId) {
    const prev = getPlayer(room, room.lastDoctorSavedId);
    if (prev && prev.alive) {
      blocked[prev.id] = 'Protegido la noche anterior';
    }
  }
  const limit = room.settings.doctorSelfSaveLimit;
  if (doctorPlayer && limit >= 0 && doctorPlayer.selfSavesUsed >= limit) {
    blocked[doctorPlayer.id] = limit === 0
      ? 'Auto-salvación desactivada'
      : 'Límite de auto-salvación alcanzado';
  }
  return blocked;
}

function islandPairKey(idA, idB) {
  return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
}

function clearIslandNightTimer(room) {
  if (room.nightTimerHandle) {
    clearTimeout(room.nightTimerHandle);
    room.nightTimerHandle = null;
  }
}

function startIslandNight(room) {
  clearIslandNightTimer(room);
  room.round += 1;
  room.phase = 'night';
  room.whispers = {};
  room.deadChat = [];
  room.dayVotes = {};
  room.dayReport = null;
  room.dayRound = 1;
  room.revoteCandidates = null;
  room.dayEndsAt = null;
  if (room.settings.nightSeconds > 0) {
    room.nightEndsAt = Date.now() + room.settings.nightSeconds * 1000;
    room.nightTimerHandle = setTimeout(() => {
      if (room.phase === 'night') {
        startIslandDay(room);
      }
    }, room.settings.nightSeconds * 1000 + 150);
  } else {
    room.nightEndsAt = null;
  }
  broadcastRoom(room);
}

function startIslandDay(room) {
  clearIslandNightTimer(room);
  room.phase = 'day';
  room.nightEndsAt = null;
  room.dayVotes = {};
  room.dayReport = null;
  room.dayRound = 1;
  room.revoteCandidates = null;
  room.dayEndsAt = room.settings.daySeconds > 0
    ? Date.now() + room.settings.daySeconds * 1000
    : null;
  broadcastRoom(room);
}

function resolveIslandDayVotes(room) {
  const voters = alivePlayers(room);
  const candidates = room.dayRound === 2 && room.revoteCandidates
    ? room.revoteCandidates
    : voters.map(p => p.id);

  const counts = {};
  const voteDetails = [];
  for (const v of voters) {
    const targetId = room.dayVotes[v.id];
    if (!targetId || !candidates.includes(targetId)) continue;
    counts[targetId] = (counts[targetId] || 0) + 1;
    const t = getPlayer(room, targetId);
    voteDetails.push({
      voterId: v.id,
      voterName: v.name,
      targetId,
      targetName: t ? t.name : 'Desconocido'
    });
  }

  let maxVotes = 0;
  let tied = [];
  for (const id of candidates) {
    const c = counts[id] || 0;
    if (c > maxVotes) {
      maxVotes = c;
      tied = [id];
    } else if (c === maxVotes) {
      tied.push(id);
    }
  }

  const tallies = Object.entries(counts)
    .map(([id, count]) => ({
      id,
      name: getPlayer(room, id)?.name || 'Desconocido',
      count
    }))
    .sort((a, b) => b.count - a.count);

  // Tie in round 1 -> start revote (2nd round) among tied players only!
  if (tied.length > 1 && room.dayRound === 1) {
    room.dayRound = 2;
    room.revoteCandidates = tied;
    room.dayVotes = {};
    room.dayEndsAt = room.settings.daySeconds > 0
      ? Date.now() + Math.min(90, room.settings.daySeconds) * 1000
      : null;
    room.dayReport = {
      reason: 'revote',
      tiedNames: tied.map(id => getPlayer(room, id)?.name || ''),
      tallies,
      votes: room.settings.revealDayVotes ? voteDetails : null
    };
    broadcastRoom(room);
    return;
  }

  let eliminatedId;
  let wasRandom = false;
  if (tied.length === 1) {
    eliminatedId = tied[0];
  } else {
    // Round 2 tie -> random among tied!
    eliminatedId = tied[Math.floor(Math.random() * tied.length)];
    wasRandom = true;
  }

  const eliminated = getPlayer(room, eliminatedId);
  if (eliminated) eliminated.alive = false;

  room.dayReport = {
    reason: wasRandom ? 'random' : 'voted',
    eliminated: eliminated ? { id: eliminated.id, name: eliminated.name } : null,
    tallies,
    votes: room.settings.revealDayVotes ? voteDetails : null
  };

  const remaining = alivePlayers(room);
  if (remaining.length <= 2) {
    room.finalists = remaining.map(p => p.id);
    room.juryVotes = {};
    room.verdictOrder = [];
    room.verdictRevealedCount = 0;
    room.phase = 'final_vote';
  } else {
    room.phase = 'day_result';
  }
  broadcastRoom(room);
}

function startIslandVerdictReveal(room) {
  const jurors = room.players.filter(p => !p.alive);
  const f0 = getPlayer(room, room.finalists[0]);
  const f1 = getPlayer(room, room.finalists[1]);

  const votes = [];
  const counts = {};
  if (f0) counts[f0.id] = 0;
  if (f1) counts[f1.id] = 0;

  for (const j of jurors) {
    const choiceId = room.juryVotes[j.id];
    if (!choiceId || !room.finalists.includes(choiceId)) continue;
    counts[choiceId] = (counts[choiceId] || 0) + 1;
    const ch = getPlayer(room, choiceId);
    votes.push({
      jurorId: j.id,
      jurorName: j.name,
      choiceId,
      choiceName: ch ? ch.name : ''
    });
  }

  room.verdictOrder = shuffle(votes);
  room.verdictRevealedCount = 0;

  const c0 = f0 ? (counts[f0.id] || 0) : 0;
  const c1 = f1 ? (counts[f1.id] || 0) : 0;
  let winnerPlayer = null;
  let wasTie = false;
  if (c0 > c1) {
    winnerPlayer = f0;
  } else if (c1 > c0) {
    winnerPlayer = f1;
  } else {
    wasTie = true;
    const pool = [f0, f1].filter(Boolean);
    winnerPlayer = pool[Math.floor(Math.random() * pool.length)];
  }

  room.winner = {
    id: winnerPlayer ? winnerPlayer.id : null,
    name: winnerPlayer ? winnerPlayer.name : '',
    wasTie,
    finalCounts: room.finalists.map(id => ({
      id,
      name: getPlayer(room, id)?.name || '',
      count: counts[id] || 0
    }))
  };

  room.phase = 'verdict_reveal';
  broadcastRoom(room);
}

function serializeIslandRoomForPlayer(room, playerId) {
  const me = getPlayer(room, playerId);
  const meAlive = me ? me.alive : false;

  const playersView = room.players.map(p => ({
    id: p.id,
    name: p.name,
    alive: p.alive,
    connected: p.connected,
    isHost: p.id === room.hostId
  }));

  // Only include whispers THIS player is allowed to see
  let myWhispers = {};
  let myDeadChat = [];
  if (room.phase === 'night' && me) {
    if (meAlive) {
      for (const other of alivePlayers(room)) {
        if (other.id === me.id) continue;
        const key = islandPairKey(me.id, other.id);
        myWhispers[other.id] = room.whispers[key] || [];
      }
    } else {
      myDeadChat = room.deadChat || [];
    }
  }

  // Day voting view
  let dayInfo = null;
  if (room.phase === 'day') {
    const alive = alivePlayers(room);
    const candidateIds = room.dayRound === 2 && room.revoteCandidates
      ? room.revoteCandidates
      : alive.map(p => p.id);
    let votedCount = 0;
    for (const p of alive) {
      if (room.dayVotes[p.id]) votedCount++;
    }
    dayInfo = {
      endsAt: room.dayEndsAt,
      dayRound: room.dayRound,
      myVote: me && me.alive ? (room.dayVotes[me.id] || null) : null,
      votedCount,
      totalVoters: alive.length,
      targets: candidateIds.map(id => {
        const p = getPlayer(room, id);
        return p ? { id: p.id, name: p.name } : null;
      }).filter(Boolean)
    };
  }

  // Final jury vote view
  let finalInfo = null;
  if (room.phase === 'final_vote' || room.phase === 'verdict_reveal' || room.phase === 'game_over') {
    const jurors = room.players.filter(p => !p.alive);
    const votedCount = jurors.filter(j => Boolean(room.juryVotes[j.id])).length;
    finalInfo = {
      finalists: room.finalists.map(id => {
        const p = getPlayer(room, id);
        return p ? { id: p.id, name: p.name } : null;
      }).filter(Boolean),
      jurorCount: jurors.length,
      votedCount,
      myVote: me && !me.alive ? (room.juryVotes[me.id] || null) : null,
      isJuror: Boolean(me && !me.alive),
      isFinalist: Boolean(me && room.finalists.includes(me.id)),
      revealedVotes: room.verdictOrder.slice(0, room.verdictRevealedCount),
      totalVerdictVotes: room.verdictOrder.length,
      allRevealed: room.verdictRevealedCount >= room.verdictOrder.length
    };
  }

  return {
    game: 'island',
    code: room.code,
    hostId: room.hostId,
    meId: playerId,
    meAlive,
    isHost: playerId === room.hostId,
    settings: room.settings,
    phase: room.phase,
    round: room.round,
    players: playersView,
    nightEndsAt: room.nightEndsAt,
    myWhispers,
    myDeadChat,
    dayInfo,
    dayReport: room.dayReport,
    finalInfo,
    winner: room.phase === 'game_over' || (room.phase === 'verdict_reveal' && room.verdictRevealedCount >= room.verdictOrder.length)
      ? room.winner
      : null,
    lanUrls: getLanAddresses().map(ip => `http://${ip}:${PORT}`)
  };
}

// ---------------------------------------------------------------------------
// Avalon Helpers
// ---------------------------------------------------------------------------

function startAvalonGame(room) {
  const n = room.players.length;
  const eff = sanitizeAvalonSettings(room.settings, n);
  room.settings = eff;

  const pool = [];
  for (let i = 0; i < eff.impostors; i++) pool.push('evil');
  while (pool.length < n) pool.push('good');
  const shuffled = shuffle(pool);

  room.players.forEach((p, idx) => {
    p.role = shuffled[idx];
    p.ready = false;
  });

  room.missionIndex = 0;
  room.missions = ['pending', 'pending', 'pending', 'pending', 'pending'];
  room.rejections = 0;
  room.leaderIndex = 0;
  room.selectedTeam = [];
  room.teamVotes = {};
  room.teamVoteResult = null;
  room.debateEndsAt = null;
  room.missionVotes = {};
  room.lastMissionResult = null;
  room.winner = null;
  room.winReason = null;
  room.phase = 'role_reveal';
  broadcastRoom(room);
}

function resolveAvalonTeamVote(room) {
  let approve = 0;
  let reject = 0;
  const votes = room.players.map(p => {
    const v = room.teamVotes[p.id] || 'reject';
    if (v === 'approve') approve++;
    else reject++;
    return {
      playerId: p.id,
      playerName: p.name,
      vote: v
    };
  });

  const approved = approve > reject; // Tie = rejected
  room.teamVoteResult = { approved, approve, reject, votes };

  if (approved) {
    room.rejections = 0;
  } else {
    room.rejections += 1;
  }

  if (room.rejections >= 5) {
    room.winner = 'evil';
    room.winReason = '5_rejections';
    room.phase = 'game_over';
  } else {
    room.phase = 'team_vote_result';
  }
  broadcastRoom(room);
}

function resolveAvalonMissionVote(room) {
  // 1 single sabotage fails the entire mission; NO counts revealed!
  const anyFail = room.selectedTeam.some(pid => room.missionVotes[pid] === 'fail');
  const outcome = anyFail ? 'fail' : 'success';
  room.missions[room.missionIndex] = outcome;
  room.lastMissionResult = outcome;

  const successes = room.missions.filter(m => m === 'success').length;
  const fails = room.missions.filter(m => m === 'fail').length;

  if (successes >= 3) {
    room.winner = 'good';
    room.winReason = '3_success';
    room.phase = 'game_over';
  } else if (fails >= 3) {
    room.winner = 'evil';
    room.winReason = '3_fail';
    room.phase = 'game_over';
  } else {
    room.phase = 'mission_result';
  }
  broadcastRoom(room);
}

function advanceAvalonToNextPick(room, nextMission = false) {
  if (nextMission) {
    room.missionIndex += 1;
  }
  room.leaderIndex = (room.leaderIndex + 1) % room.players.length;
  room.selectedTeam = [];
  room.teamVotes = {};
  room.teamVoteResult = null;
  room.missionVotes = {};
  room.debateEndsAt = null;
  room.phase = 'team_pick';
  broadcastRoom(room);
}

function serializeAvalonRoomForPlayer(room, playerId) {
  const me = getPlayer(room, playerId);
  const myRole = me ? me.role : null;
  const isGameOver = room.phase === 'game_over';
  const leader = room.players[room.leaderIndex] || null;
  const n = Math.max(5, room.players.length);
  const effDefaults = calcAvalonDefaults(n);
  const requiredSize = room.settings.missionSizes[room.missionIndex] || 2;

  const teammates = (me && myRole === 'evil')
    ? room.players.filter(p => p.id !== me.id && p.role === 'evil').map(p => ({ id: p.id, name: p.name }))
    : [];

  return {
    game: 'avalon',
    code: room.code,
    hostId: room.hostId,
    meId: playerId,
    myRole,
    isHost: playerId === room.hostId,
    isLeader: Boolean(leader && leader.id === playerId),
    leaderId: leader ? leader.id : null,
    leaderName: leader ? leader.name : '',
    settings: room.settings,
    autoDefaults: effDefaults,
    phase: room.phase,
    missionIndex: room.missionIndex,
    missions: room.missions,
    requiredSize: Math.min(Math.max(1, room.players.length - 1), requiredSize),
    rejections: room.rejections,
    players: room.players.map(p => ({
      id: p.id,
      name: p.name,
      connected: p.connected,
      isHost: p.id === room.hostId,
      ready: p.ready,
      role: (isGameOver || p.id === playerId) ? p.role : null
    })),
    teammates,
    selectedTeam: room.selectedTeam.map(id => ({
      id,
      name: getPlayer(room, id)?.name || ''
    })),
    teamVoteInfo: room.phase === 'team_vote' ? {
      myVote: room.teamVotes[playerId] || null,
      votedCount: Object.keys(room.teamVotes).length,
      totalVoters: room.players.length,
      endsAt: room.debateEndsAt
    } : null,
    teamVoteResult: room.teamVoteResult,
    missionVoteInfo: room.phase === 'mission_vote' ? {
      onMission: room.selectedTeam.includes(playerId),
      myVote: room.missionVotes[playerId] || null,
      votedCount: room.selectedTeam.filter(id => Boolean(room.missionVotes[id])).length,
      totalVoters: room.selectedTeam.length
    } : null,
    lastMissionResult: room.lastMissionResult,
    winner: room.winner,
    winReason: room.winReason,
    lanUrls: getLanAddresses().map(ip => `http://${ip}:${PORT}`)
  };
}

function serializeRoomForPlayer(room, playerId) {
  if (room.game === 'island') {
    return serializeIslandRoomForPlayer(room, playerId);
  }
  if (room.game === 'avalon') {
    return serializeAvalonRoomForPlayer(room, playerId);
  }
  const me = getPlayer(room, playerId);
  const myRole = me ? me.role : null;
  const isGameOver = room.phase === 'game_over';

  const playersView = room.players.map(p => ({
    id: p.id,
    name: p.name,
    alive: p.alive,
    connected: p.connected,
    isHost: p.id === room.hostId,
    ready: p.ready,
    isMayorRevealed: Boolean(room.mayorRevealedIds && room.mayorRevealedIds.includes(p.id)),
    isDiplomatRevealed: Boolean(room.diplomatRevealedIds && room.diplomatRevealedIds.includes(p.id)),
    role: (isGameOver
      || (!p.alive && room.settings.revealRoleOnDeath)
      || p.id === playerId
      || (room.mayorRevealedIds && room.mayorRevealedIds.includes(p.id))
      || (room.diplomatRevealedIds && room.diplomatRevealedIds.includes(p.id))) ? p.role : null
  }));

  // Teammates visible to mafia team, detective, doctor, brothers
  let teammates = [];
  if (me) {
    if (isMafiaTeam(myRole)) {
      teammates = room.players
        .filter(p => p.id !== me.id && isMafiaTeam(p.role))
        .map(p => ({ id: p.id, name: p.name, alive: p.alive }));
    } else if (myRole === 'detective' || myRole === 'doctor' || myRole === 'brothers') {
      teammates = room.players
        .filter(p => p.id !== me.id && p.role === myRole)
        .map(p => ({ id: p.id, name: p.name, alive: p.alive }));
    }
  }

  // Night voting view only for active role members who are alive
  let nightInfo = null;
  if (room.phase === 'night') {
    const step = room.nightStep;
    const isActiveRole = Boolean(me && me.alive && (step === 'mafia' ? isMafiaTeam(me.role) : me.role === step));
    const activeMembers = aliveByRole(room, step);

    if (isActiveRole) {
      const counts = {};
      for (const m of activeMembers) {
        const t = room.nightVotes[m.id] || null;
        if (t) counts[t] = (counts[t] || 0) + 1;
      }

      const blocked = step === 'doctor' ? getBlockedDoctorTargets(room, me) : {};
      const listSource = step === 'reviver'
        ? room.players.filter(p => !p.alive)
        : alivePlayers(room);

      const targets = listSource.map(p => ({
        id: p.id,
        name: p.name,
        isSelf: p.id === me.id,
        blockedReason: blocked[p.id] || null,
        votes: counts[p.id] || 0
      }));

      nightInfo = {
        step,
        isActiveRole: true,
        myVote: room.nightVotes[me.id] || null,
        totalVoters: activeMembers.length,
        votedCount: Object.keys(room.nightVotes).filter(id => activeMembers.some(m => m.id === id)).length,
        teamVotes: activeMembers.map(m => ({
          id: m.id,
          name: m.name,
          targetName: room.nightVotes[m.id] ? (room.nightVotes[m.id] === 'skip' ? 'Pasar' : (getPlayer(room, room.nightVotes[m.id])?.name || '')) : null,
          targetId: room.nightVotes[m.id] || null
        })),
        targets,
        chemistState: step === 'chemist' ? {
          antidoteUsed: Boolean(me.antidoteUsed),
          poisonUsed: Boolean(me.poisonUsed),
          saveTarget: room.nightActions.chemistSaveTarget,
          killTarget: room.nightActions.chemistKillTarget
        } : null,
        powerUsed: (step === 'assassin' && Boolean(me.assassinUsed))
          || (step === 'reviver' && Boolean(me.reviverUsed))
          || (step === 'reporter' && Boolean(me.reporterUsed))
      };
    } else {
      nightInfo = {
        step,
        isActiveRole: false
      };
    }
  }

  // Day voting info
  let dayInfo = null;
  if (room.phase === 'day') {
    const alive = alivePlayers(room);
    const voteCounts = {};
    let votedCount = 0;
    for (const p of alive) {
      const v = room.dayVotes[p.id];
      if (v) {
        votedCount++;
        voteCounts[v] = (voteCounts[v] || 0) + 1;
      }
    }
    dayInfo = {
      endsAt: room.dayEndsAt,
      myVote: me && me.alive ? (room.dayVotes[me.id] || null) : null,
      votedCount,
      totalVoters: alive.length,
      skipVoting: Boolean(room.skipNextDayVote),
      canMayorReveal: Boolean(me && me.alive && me.role === 'mayor' && !(room.mayorRevealedIds || []).includes(me.id)),
      targets: alive.map(p => ({ id: p.id, name: p.name }))
    };
  }

  return {
    game: 'mafia',
    code: room.code,
    hostId: room.hostId,
    meId: playerId,
    myRole,
    meAlive: me ? me.alive : false,
    isHost: playerId === room.hostId,
    settings: room.settings,
    autoRoles: calcAutoRoles(Math.max(4, room.players.length)),
    phase: room.phase,
    round: room.round,
    players: playersView,
    teammates,
    nightInfo,
    dayInfo,
    dawnReport: room.dawnReport,
    dayReport: room.dayReport,
    winner: room.winner,
    jesterWinners: room.jesterWinners || [],
    lanUrls: getLanAddresses().map(ip => `http://${ip}:${PORT}`)
  };
}

function broadcastRoom(room) {
  for (const p of room.players) {
    if (!p.clientId) continue;
    const client = clientsById.get(p.clientId);
    if (client) {
      client.send({ type: 'state', state: serializeRoomForPlayer(room, p.id) });
    }
  }
}

function assignRoles(room) {
  const n = room.players.length;
  const baseCounts = room.settings.roleMode === 'manual'
    ? {
        mafia: room.settings.manualRoles.mafia,
        detective: room.settings.manualRoles.detective,
        doctor: room.settings.manualRoles.doctor
      }
    : calcAutoRoles(n);

  const pool = [];
  for (let i = 0; i < baseCounts.mafia; i++) pool.push('mafia');
  for (let i = 0; i < baseCounts.detective; i++) pool.push('detective');
  for (let i = 0; i < baseCounts.doctor; i++) pool.push('doctor');

  // Optional roles (ONLY when manually configured > 0)
  const opts = room.settings.optionalRoles || {};
  for (const key of OPTIONAL_ROLE_KEYS) {
    const cnt = Math.max(0, Math.floor(Number(opts[key]) || 0));
    for (let i = 0; i < cnt && pool.length < n; i++) {
      pool.push(key);
    }
  }
  while (pool.length < n) pool.push('villager');

  const shuffled = shuffle(pool);
  room.players.forEach((p, idx) => {
    p.role = shuffled[idx];
    p.alive = true;
    p.ready = false;
    p.selfSavesUsed = 0;
    p.toughUsed = false;
    p.corrupted = false;
    p.antidoteUsed = false;
    p.poisonUsed = false;
    p.assassinUsed = false;
    p.reviverUsed = false;
    p.reporterUsed = false;
    p.diplomatUsed = false;
  });

  room.brothersShieldUsed = false;
  room.saboteurUsed = false;
  room.mayorRevealedIds = [];
  room.diplomatRevealedIds = [];
  room.skipNextDayVote = false;
  room.jesterWinners = [];
}

function startNight(room) {
  room.round += 1;
  room.phase = 'night';
  room.nightVotes = {};
  room.nightActions = {
    mafiaTarget: null,
    detectiveTarget: null,
    doctorTarget: null,
    chemistSaveTarget: null,
    chemistKillTarget: null,
    assassinTarget: null,
    reviverTarget: null,
    reporterTarget: null
  };
  room.dawnReport = null;
  room.dayReport = null;
  room.dayEndsAt = null;
  room.skipNextDayVote = false;
  advanceNightStep(room, null);
}

function isStepAvailable(room, role) {
  const active = aliveByRole(room, role);
  if (active.length === 0) return false;
  if (role === 'chemist') return active.some(p => !p.antidoteUsed || !p.poisonUsed);
  if (role === 'assassin') return active.some(p => !p.assassinUsed);
  if (role === 'reviver') return active.some(p => !p.reviverUsed) && room.players.some(p => !p.alive);
  if (role === 'reporter') return active.some(p => !p.reporterUsed);
  return true;
}

function advanceNightStep(room, currentStep) {
  const order = ['mafia', 'detective', 'doctor', 'chemist', 'assassin', 'reviver', 'reporter'];
  let startIdx = currentStep ? order.indexOf(currentStep) + 1 : 0;

  while (startIdx < order.length) {
    const role = order[startIdx];
    if (isStepAvailable(room, role)) {
      room.nightStep = role;
      room.nightVotes = {};
      broadcastRoom(room);
      return;
    }
    startIdx++;
  }

  resolveDawn(room);
}

function checkNightConsensus(room) {
  const step = room.nightStep;
  const active = aliveByRole(room, step);
  if (active.length === 0) {
    advanceNightStep(room, step);
    return;
  }

  const chosen = active.map(p => room.nightVotes[p.id]);
  if (chosen.some(v => !v)) return;
  const first = chosen[0];
  if (!chosen.every(v => v === first)) return;

  if (step === 'mafia') {
    room.nightActions.mafiaTarget = first;
  } else if (step === 'detective') {
    room.nightActions.detectiveTarget = first;
  } else if (step === 'doctor') {
    room.nightActions.doctorTarget = first;
    const savedPlayer = getPlayer(room, first);
    if (savedPlayer && savedPlayer.role === 'doctor') {
      savedPlayer.selfSavesUsed += 1;
    }
  } else if (step === 'assassin') {
    if (first !== 'skip') {
      room.nightActions.assassinTarget = first;
      active.forEach(a => { a.assassinUsed = true; });
    }
  } else if (step === 'reviver') {
    if (first !== 'skip') {
      room.nightActions.reviverTarget = first;
      active.forEach(a => { a.reviverUsed = true; });
    }
  } else if (step === 'reporter') {
    if (first !== 'skip') {
      room.nightActions.reporterTarget = first;
      active.forEach(a => { a.reporterUsed = true; });
    }
  }

  advanceNightStep(room, step);
}

function resolveDawn(room) {
  const {
    mafiaTarget,
    detectiveTarget,
    doctorTarget,
    chemistSaveTarget,
    chemistKillTarget,
    assassinTarget,
    reviverTarget,
    reporterTarget
  } = room.nightActions;

  room.lastDoctorSavedId = doctorTarget || null;

  const killedList = [];
  const convertedNames = [];
  let celebrityDied = false;

  // Saboteur blocks doctor once per game if Mafia attacks who Doctor protects
  let doctorBlocked = false;
  if (mafiaTarget && mafiaTarget === doctorTarget && !room.saboteurUsed) {
    const hasAliveSaboteur = room.players.some(p => p.alive && p.role === 'saboteur');
    if (hasAliveSaboteur) {
      doctorBlocked = true;
      room.saboteurUsed = true;
    }
  }

  const attackedIds = new Set();
  if (mafiaTarget) attackedIds.add(mafiaTarget);
  if (assassinTarget) attackedIds.add(assassinTarget);

  // Chemist antidote: ONLY consumed if target was actually attacked!
  let chemistSavedId = null;
  if (chemistSaveTarget) {
    if (attackedIds.has(chemistSaveTarget)) {
      chemistSavedId = chemistSaveTarget;
      aliveByRole(room, 'chemist').forEach(c => { c.antidoteUsed = true; });
    }
  }

  function tryKill(targetId, source) {
    if (!targetId) return;
    const t = getPlayer(room, targetId);
    if (!t || !t.alive) return;

    // Saved by Chemist antidote
    if (chemistSavedId === targetId) return;

    // Saved by Doctor (for Mafia attacks unless Saboteur blocked)
    if (source === 'mafia' && doctorTarget === targetId && !doctorBlocked) return;

    // Corruptible (Embrujado -> Sobornable): converts to Mafia when attacked by Mafia!
    if (source === 'mafia' && t.role === 'corruptible' && !t.corrupted) {
      t.role = 'mafia';
      t.corrupted = true;
      convertedNames.push(t.name);
      return;
    }

    // Tough guy shield (once)
    if (source === 'mafia' && t.role === 'tough_guy' && !t.toughUsed) {
      t.toughUsed = true;
      return;
    }

    // Brothers shared shield (once)
    if (source === 'mafia' && t.role === 'brothers' && !room.brothersShieldUsed) {
      room.brothersShieldUsed = true;
      return;
    }

    t.alive = false;
    if (t.role === 'celebrity') celebrityDied = true;
    killedList.push({
      id: t.id,
      name: t.name,
      role: room.settings.revealRoleOnDeath ? t.role : null
    });
  }

  tryKill(mafiaTarget, 'mafia');
  tryKill(assassinTarget, 'assassin');
  tryKill(chemistKillTarget, 'chemist');

  // Reviver brings dead player back
  let revivedName = null;
  if (reviverTarget) {
    const r = getPlayer(room, reviverTarget);
    if (r && !r.alive) {
      r.alive = true;
      revivedName = r.name;
    }
  }

  // Reporter reveals exact role publicly
  let reporterReveal = null;
  if (reporterTarget) {
    const rp = getPlayer(room, reporterTarget);
    if (rp) {
      reporterReveal = { name: rp.name, role: rp.role };
    }
  }

  // Detective report rule (Gangster appears as NOT Mafia!)
  const detectivesAlive = aliveByRole(room, 'detective').length;
  let detectiveResult = null;
  if (detectiveTarget && detectivesAlive > 0) {
    const inv = getPlayer(room, detectiveTarget);
    if (inv) {
      const appearsMafia = isMafiaTeam(inv.role) && inv.role !== 'gangster';
      detectiveResult = {
        targetId: inv.id,
        targetName: inv.name,
        isMafia: appearsMafia
      };
    }
  }

  room.skipNextDayVote = celebrityDied;

  room.dawnReport = {
    killed: killedList[0] || null,
    killedList,
    revivedName,
    reporterReveal,
    celebrityDied,
    detectiveResult
  };

  const winner = checkWinner(room);
  if (winner) {
    room.winner = winner;
    room.jesterWinners = getJesterWinners(room);
    room.phase = 'game_over';
  } else {
    room.phase = 'dawn';
  }
  broadcastRoom(room);
}

function startDay(room) {
  room.phase = 'day';
  room.dayVotes = {};
  room.dayReport = null;
  room.dayEndsAt = room.settings.debateSeconds > 0
    ? Date.now() + room.settings.debateSeconds * 1000
    : null;
  broadcastRoom(room);
}

function resolveDayVotes(room) {
  const alive = alivePlayers(room);
  const counts = {};
  for (const p of alive) {
    const v = room.dayVotes[p.id];
    if (v) {
      const weight = (room.mayorRevealedIds && room.mayorRevealedIds.includes(p.id)) ? 2 : 1;
      counts[v] = (counts[v] || 0) + weight;
    }
  }

  let maxVotes = 0;
  let winners = [];
  for (const [targetId, cnt] of Object.entries(counts)) {
    if (cnt > maxVotes) {
      maxVotes = cnt;
      winners = [targetId];
    } else if (cnt === maxVotes) {
      winners.push(targetId);
    }
  }

  let eliminated = null;
  let diplomatSaved = null;
  let reason = 'tie';
  if (winners.length === 1 && winners[0] !== 'skip') {
    const target = getPlayer(room, winners[0]);
    if (target && target.alive) {
      if (target.role === 'diplomat' && !target.diplomatUsed) {
        target.diplomatUsed = true;
        if (!room.diplomatRevealedIds.includes(target.id)) {
          room.diplomatRevealedIds.push(target.id);
        }
        diplomatSaved = { id: target.id, name: target.name };
        reason = 'diplomat';
      } else {
        target.alive = false;
        eliminated = target;
        reason = 'voted';
      }
    }
  } else if (winners.length === 1 && winners[0] === 'skip') {
    reason = 'skip';
  } else if (maxVotes === 0) {
    reason = 'skip';
  }

  const voteTallies = Object.entries(counts)
    .map(([id, count]) => ({
      id,
      name: id === 'skip' ? 'Saltar voto' : (getPlayer(room, id)?.name || 'Desconocido'),
      count
    }))
    .sort((a, b) => b.count - a.count);

  room.dayReport = {
    reason,
    diplomatSaved,
    eliminated: eliminated ? {
      id: eliminated.id,
      name: eliminated.name,
      role: room.settings.revealRoleOnDeath ? eliminated.role : null
    } : null,
    tallies: voteTallies
  };

  const winner = checkWinner(room);
  if (winner) {
    room.winner = winner;
    room.jesterWinners = getJesterWinners(room);
    room.phase = 'game_over';
  } else {
    room.phase = 'day_result';
  }
  broadcastRoom(room);
}

// ---------------------------------------------------------------------------
// Message Dispatcher
// ---------------------------------------------------------------------------

function dispatchMessage(client, rawText) {
  let msg;
  try {
    msg = JSON.parse(rawText);
  } catch (_) {
    return;
  }
  if (!msg || typeof msg.type !== 'string') return;

  switch (msg.type) {
    case 'create_room': {
      const { room, player } = createRoom(msg.name, client, msg.game || 'mafia');
      const token = generateSessionToken();
      sessionTokens.set(player.id, token);
      client.send({
        type: 'joined',
        roomCode: room.code,
        playerId: player.id,
        sessionToken: token,
        state: serializeRoomForPlayer(room, player.id)
      });
      break;
    }

    case 'join_room': {
      const code = String(msg.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        client.send({ type: 'error', message: 'Sala no encontrada. Revisá el código de 4 caracteres.' });
        return;
      }
      if (msg.game && room.game !== msg.game) {
        const label = room.game === 'island' ? 'The Island' : room.game === 'avalon' ? 'Avalon' : 'Mafia';
        client.send({ type: 'error', message: `Ese código pertenece a una sala de ${label}.` });
        return;
      }

      // Reconnect check (solo si se presenta sessionToken válido)
      if (msg.playerId && msg.sessionToken) {
        const existing = getPlayer(room, msg.playerId);
        if (existing && sessionTokens.get(existing.id) === msg.sessionToken) {
          existing.clientId = client.id;
          existing.connected = true;
          client.roomCode = room.code;
          client.playerId = existing.id;
          client.send({
            type: 'joined',
            roomCode: room.code,
            playerId: existing.id,
            sessionToken: msg.sessionToken,
            state: serializeRoomForPlayer(room, existing.id)
          });
          broadcastRoom(room);
          return;
        }
        client.send({ type: 'error', message: 'Sesión inválida o expirada.' });
        return;
      }

      if (room.phase !== 'lobby') {
        client.send({ type: 'error', message: 'La partida ya comenzó. Esperá a la siguiente ronda.' });
        return;
      }

      const name = sanitizeName(msg.name);
      if (!name) {
        client.send({ type: 'error', message: 'Ingresá tu nombre.' });
        return;
      }

      const nameExists = room.players.some(p => p.name.toLowerCase() === name.toLowerCase());
      if (nameExists) {
        client.send({ type: 'error', message: 'Ya hay un jugador con ese nombre en la sala.' });
        return;
      }

      const player = {
        id: generateId(12),
        name,
        role: null,
        alive: true,
        connected: true,
        ready: false,
        selfSavesUsed: 0,
        clientId: client.id
      };
      const token = generateSessionToken();
      sessionTokens.set(player.id, token);
      room.players.push(player);
      client.roomCode = room.code;
      client.playerId = player.id;

      client.send({
        type: 'joined',
        roomCode: room.code,
        playerId: player.id,
        sessionToken: token,
        state: serializeRoomForPlayer(room, player.id)
      });
      broadcastRoom(room);
      break;
    }

    case 'reconnect': {
      const code = String(msg.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        client.send({ type: 'reconnect_failed' });
        return;
      }
      const existing = getPlayer(room, msg.playerId);
      if (!existing || !msg.sessionToken || sessionTokens.get(existing.id) !== msg.sessionToken) {
        client.send({ type: 'reconnect_failed' });
        return;
      }
      existing.clientId = client.id;
      existing.connected = true;
      client.roomCode = room.code;
      client.playerId = existing.id;
      client.send({
        type: 'joined',
        roomCode: room.code,
        playerId: existing.id,
        sessionToken: msg.sessionToken,
        state: serializeRoomForPlayer(room, existing.id)
      });
      broadcastRoom(room);
      break;
    }

    case 'update_settings': {
      const room = rooms.get(client.roomCode);
      if (!room || client.playerId !== room.hostId || room.phase !== 'lobby') return;
      if (room.game === 'island') {
        room.settings = sanitizeIslandSettings(msg.settings);
      } else if (room.game === 'avalon') {
        room.settings = sanitizeAvalonSettings(msg.settings, room.players.length);
      } else {
        room.settings = sanitizeSettings(msg.settings, room.players.length);
      }
      broadcastRoom(room);
      break;
    }

    case 'kick_player': {
      const room = rooms.get(client.roomCode);
      if (!room || client.playerId !== room.hostId || room.phase !== 'lobby') return;
      if (msg.targetId === room.hostId) return;
      const target = getPlayer(room, msg.targetId);
      if (!target) return;
      if (target.clientId) {
        const tc = clientsById.get(target.clientId);
        if (tc) {
          tc.send({ type: 'kicked' });
          tc.roomCode = null;
          tc.playerId = null;
        }
      }
      room.players = room.players.filter(p => p.id !== msg.targetId);
      broadcastRoom(room);
      break;
    }

    case 'start_game': {
      const room = rooms.get(client.roomCode);
      if (!room || client.playerId !== room.hostId || room.phase !== 'lobby') return;
      if (room.game === 'island') {
        if (room.players.length < 3) {
          client.send({ type: 'error', message: 'Se necesitan mínimo 3 jugadores para empezar.' });
          return;
        }
        room.round = 0;
        room.winner = null;
        room.finalists = [];
        room.juryVotes = {};
        room.verdictOrder = [];
        room.verdictRevealedCount = 0;
        room.players.forEach(p => {
          p.alive = true;
          p.ready = false;
        });
        startIslandNight(room);
        return;
      }
      if (room.game === 'avalon') {
        if (room.players.length < 5) {
          client.send({ type: 'error', message: 'Se necesitan mínimo 5 jugadores para Avalon.' });
          return;
        }
        startAvalonGame(room);
        return;
      }
      if (room.players.length < 4) {
        client.send({ type: 'error', message: 'Se necesitan mínimo 4 jugadores para empezar.' });
        return;
      }

      if (room.settings.roleMode === 'manual') {
        const { mafia, detective, doctor } = room.settings.manualRoles;
        const n = room.players.length;
        if (mafia < 1) {
          client.send({ type: 'error', message: 'Debe haber al menos 1 Mafia.' });
          return;
        }
        if (mafia + detective + doctor > n) {
          client.send({ type: 'error', message: 'La suma de roles supera la cantidad de jugadores.' });
          return;
        }
        if (mafia >= n - mafia) {
          client.send({ type: 'error', message: 'Las Mafias deben ser minoría al empezar la partida.' });
          return;
        }
      }

      room.round = 0;
      room.winner = null;
      room.lastDoctorSavedId = null;
      room.dawnReport = null;
      room.dayReport = null;
      assignRoles(room);
      room.phase = 'role_reveal';
      broadcastRoom(room);
      break;
    }

    case 'role_ready': {
      const room = rooms.get(client.roomCode);
      if (!room || room.phase !== 'role_reveal') return;
      const me = getPlayer(room, client.playerId);
      if (!me) return;
      me.ready = true;
      const allReady = room.players.every(p => p.ready);
      if (allReady) {
        if (room.game === 'avalon') {
          room.phase = 'team_pick';
          broadcastRoom(room);
        } else {
          startNight(room);
        }
      } else {
        broadcastRoom(room);
      }
      break;
    }

    case 'avalon_force_start': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'avalon' || client.playerId !== room.hostId || room.phase !== 'role_reveal') return;
      room.phase = 'team_pick';
      broadcastRoom(room);
      break;
    }

    case 'avalon_submit_team': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'avalon' || room.phase !== 'team_pick') return;
      const leader = room.players[room.leaderIndex];
      if (!leader || leader.id !== client.playerId) return;

      const reqSize = Math.min(Math.max(1, room.players.length - 1), room.settings.missionSizes[room.missionIndex] || 2);
      const uniqueIds = [...new Set(Array.isArray(msg.teamIds) ? msg.teamIds : [])]
        .filter(id => id !== leader.id && getPlayer(room, id));

      if (uniqueIds.length !== reqSize) {
        client.send({ type: 'error', message: `Tenés que elegir exactamente ${reqSize} jugador(es) (no podés elegirte a vos mismo).` });
        return;
      }

      room.selectedTeam = uniqueIds;
      room.teamVotes = {};
      room.teamVoteResult = null;
      room.debateEndsAt = room.settings.debateSeconds > 0
        ? Date.now() + room.settings.debateSeconds * 1000
        : null;
      room.phase = 'team_vote';
      broadcastRoom(room);
      break;
    }

    case 'avalon_team_vote': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'avalon' || room.phase !== 'team_vote') return;
      const vote = msg.vote === 'approve' ? 'approve' : 'reject';
      room.teamVotes[client.playerId] = vote;
      if (room.players.every(p => Boolean(room.teamVotes[p.id]))) {
        resolveAvalonTeamVote(room);
      } else {
        broadcastRoom(room);
      }
      break;
    }

    case 'avalon_close_team_vote': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'avalon' || client.playerId !== room.hostId || room.phase !== 'team_vote') return;
      resolveAvalonTeamVote(room);
      break;
    }

    case 'avalon_continue_after_vote': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'avalon' || client.playerId !== room.hostId || room.phase !== 'team_vote_result') return;
      if (room.teamVoteResult && room.teamVoteResult.approved) {
        room.missionVotes = {};
        room.phase = 'mission_vote';
        broadcastRoom(room);
      } else {
        advanceAvalonToNextPick(room, false);
      }
      break;
    }

    case 'avalon_mission_vote': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'avalon' || room.phase !== 'mission_vote') return;
      if (!room.selectedTeam.includes(client.playerId)) return;
      const me = getPlayer(room, client.playerId);
      if (!me) return;
      // Good players can ONLY vote success
      const vote = (me.role === 'evil' && msg.vote === 'fail') ? 'fail' : 'success';
      room.missionVotes[me.id] = vote;
      if (room.selectedTeam.every(id => Boolean(room.missionVotes[id]))) {
        resolveAvalonMissionVote(room);
      } else {
        broadcastRoom(room);
      }
      break;
    }

    case 'avalon_next_mission': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'avalon' || client.playerId !== room.hostId || room.phase !== 'mission_result') return;
      advanceAvalonToNextPick(room, true);
      break;
    }

    case 'force_start_night': {
      const room = rooms.get(client.roomCode);
      if (!room || client.playerId !== room.hostId) return;
      if (room.phase === 'role_reveal' || room.phase === 'day_result') {
        startNight(room);
      }
      break;
    }

    case 'night_vote': {
      const room = rooms.get(client.roomCode);
      if (!room || room.phase !== 'night') return;
      const me = getPlayer(room, client.playerId);
      const isActive = me && me.alive && (room.nightStep === 'mafia' ? isMafiaTeam(me.role) : me.role === room.nightStep);
      if (!isActive) return;

      if (msg.targetId !== 'skip') {
        const target = getPlayer(room, msg.targetId);
        if (!target) return;
        if (room.nightStep === 'reviver' && target.alive) return;
        if (room.nightStep !== 'reviver' && !target.alive) return;

        if (room.nightStep === 'doctor') {
          const blocked = getBlockedDoctorTargets(room, me);
          if (blocked[target.id]) {
            client.send({ type: 'error', message: blocked[target.id] });
            return;
          }
        }
      }

      room.nightVotes[me.id] = msg.targetId;
      broadcastRoom(room);
      checkNightConsensus(room);
      break;
    }

    case 'chemist_action': {
      const room = rooms.get(client.roomCode);
      if (!room || room.phase !== 'night' || room.nightStep !== 'chemist') return;
      const me = getPlayer(room, client.playerId);
      if (!me || !me.alive || me.role !== 'chemist') return;
      if (msg.action === 'save' && !me.antidoteUsed) {
        room.nightActions.chemistSaveTarget = msg.targetId || null;
        broadcastRoom(room);
      } else if (msg.action === 'kill' && !me.poisonUsed && msg.targetId) {
        const target = getPlayer(room, msg.targetId);
        if (target && target.alive) {
          room.nightActions.chemistKillTarget = target.id;
          me.poisonUsed = true;
          broadcastRoom(room);
        }
      } else if (msg.action === 'done') {
        advanceNightStep(room, 'chemist');
      }
      break;
    }

    case 'mayor_reveal': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'mafia' || room.phase !== 'day') return;
      const me = getPlayer(room, client.playerId);
      if (!me || !me.alive || me.role !== 'mayor') return;
      if (!room.mayorRevealedIds.includes(me.id)) {
        room.mayorRevealedIds.push(me.id);
        broadcastRoom(room);
      }
      break;
    }

    case 'skip_day_to_night': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'mafia' || client.playerId !== room.hostId || room.phase !== 'dawn') return;
      if (room.skipNextDayVote) {
        startNight(room);
      }
      break;
    }

    case 'start_day': {
      const room = rooms.get(client.roomCode);
      if (!room || client.playerId !== room.hostId || room.phase !== 'dawn') return;
      startDay(room);
      break;
    }

    case 'day_vote': {
      const room = rooms.get(client.roomCode);
      if (!room || room.phase !== 'day') return;
      const me = getPlayer(room, client.playerId);
      if (!me || !me.alive) return;

      if (msg.targetId !== 'skip') {
        const target = getPlayer(room, msg.targetId);
        if (!target || !target.alive) return;
      }

      room.dayVotes[me.id] = msg.targetId;
      const alive = alivePlayers(room);
      if (alive.every(p => Boolean(room.dayVotes[p.id]))) {
        resolveDayVotes(room);
      } else {
        broadcastRoom(room);
      }
      break;
    }

    case 'close_day_votes': {
      const room = rooms.get(client.roomCode);
      if (!room || client.playerId !== room.hostId || room.phase !== 'day') return;
      resolveDayVotes(room);
      break;
    }

    case 'island_whisper': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'island' || room.phase !== 'night') return;
      const me = getPlayer(room, client.playerId);
      if (!me) return;
      const text = String(msg.text || '').trim().slice(0, 240);
      if (!text) return;

      if (me.alive) {
        const target = getPlayer(room, msg.targetId);
        if (!target || !target.alive || target.id === me.id) return;
        const key = islandPairKey(me.id, target.id);
        if (!room.whispers[key]) room.whispers[key] = [];
        room.whispers[key].push({
          fromId: me.id,
          fromName: me.name,
          text,
          ts: Date.now()
        });
        if (room.whispers[key].length > 60) room.whispers[key].shift();
        // Send updated state only to the two participants
        for (const pid of [me.id, target.id]) {
          const pl = getPlayer(room, pid);
          if (pl && pl.clientId) {
            const c = clientsById.get(pl.clientId);
            if (c) c.send({ type: 'state', state: serializeRoomForPlayer(room, pid) });
          }
        }
      } else {
        // Dead players exclusive chat
        room.deadChat.push({
          fromId: me.id,
          fromName: me.name,
          text,
          ts: Date.now()
        });
        if (room.deadChat.length > 60) room.deadChat.shift();
        for (const pl of room.players) {
          if (!pl.alive && pl.clientId) {
            const c = clientsById.get(pl.clientId);
            if (c) c.send({ type: 'state', state: serializeRoomForPlayer(room, pl.id) });
          }
        }
      }
      break;
    }

    case 'island_end_night': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'island' || client.playerId !== room.hostId || room.phase !== 'night') return;
      startIslandDay(room);
      break;
    }

    case 'island_day_vote': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'island' || room.phase !== 'day') return;
      const me = getPlayer(room, client.playerId);
      if (!me || !me.alive) return;
      const target = getPlayer(room, msg.targetId);
      if (!target || !target.alive) return;
      if (room.dayRound === 2 && room.revoteCandidates && !room.revoteCandidates.includes(target.id)) return;

      room.dayVotes[me.id] = target.id;
      const alive = alivePlayers(room);
      if (alive.every(p => Boolean(room.dayVotes[p.id]))) {
        resolveIslandDayVotes(room);
      } else {
        broadcastRoom(room);
      }
      break;
    }

    case 'island_close_day_votes': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'island' || client.playerId !== room.hostId || room.phase !== 'day') return;
      resolveIslandDayVotes(room);
      break;
    }

    case 'island_next_night': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'island' || client.playerId !== room.hostId || room.phase !== 'day_result') return;
      startIslandNight(room);
      break;
    }

    case 'island_jury_vote': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'island' || room.phase !== 'final_vote') return;
      const me = getPlayer(room, client.playerId);
      if (!me || me.alive) return; // Only dead players vote
      if (!room.finalists.includes(msg.targetId)) return;
      room.juryVotes[me.id] = msg.targetId;
      const jurors = room.players.filter(p => !p.alive);
      if (jurors.every(j => Boolean(room.juryVotes[j.id]))) {
        startIslandVerdictReveal(room);
      } else {
        broadcastRoom(room);
      }
      break;
    }

    case 'island_close_jury_votes': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'island' || client.playerId !== room.hostId || room.phase !== 'final_vote') return;
      startIslandVerdictReveal(room);
      break;
    }

    case 'island_reveal_next': {
      const room = rooms.get(client.roomCode);
      if (!room || room.game !== 'island' || client.playerId !== room.hostId || room.phase !== 'verdict_reveal') return;
      if (room.verdictRevealedCount < room.verdictOrder.length) {
        room.verdictRevealedCount += 1;
        if (room.verdictRevealedCount >= room.verdictOrder.length) {
          room.phase = 'game_over';
        }
        broadcastRoom(room);
      }
      break;
    }

    case 'back_to_lobby': {
      const room = rooms.get(client.roomCode);
      if (!room || client.playerId !== room.hostId) return;
      if (room.game === 'island') clearIslandNightTimer(room);
      room.phase = 'lobby';
      room.round = 0;
      room.winner = null;
      room.lastDoctorSavedId = null;
      room.dawnReport = null;
      room.dayReport = null;
      room.finalists = [];
      room.juryVotes = {};
      room.verdictOrder = [];
      room.verdictRevealedCount = 0;
      room.players.forEach(p => {
        p.role = null;
        p.alive = true;
        p.ready = false;
        p.selfSavesUsed = 0;
      });
      broadcastRoom(room);
      break;
    }

    case 'leave_room': {
      leaveRoom(client);
      break;
    }
  }
}

function leaveRoom(client) {
  const room = rooms.get(client.roomCode);
  if (!room) {
    client.roomCode = null;
    client.playerId = null;
    return;
  }

  const playerId = client.playerId;
  client.roomCode = null;
  client.playerId = null;

  if (room.phase === 'lobby') {
    room.players = room.players.filter(p => p.id !== playerId);
    if (room.players.length === 0) {
      rooms.delete(room.code);
      return;
    }
    if (room.hostId === playerId) {
      room.hostId = room.players[0].id;
    }
    broadcastRoom(room);
  } else {
    const p = getPlayer(room, playerId);
    if (p) {
      p.connected = false;
      p.clientId = null;
    }
    broadcastRoom(room);
  }
}

function handleDisconnect(client) {
  clientsById.delete(client.id);
  const room = rooms.get(client.roomCode);
  if (!room) return;
  const p = getPlayer(room, client.playerId);
  if (!p) return;
  if (p.clientId !== client.id) return;
  p.connected = false;
  p.clientId = null;

  // Keep player slot so they can reconnect seamlessly
  if (room.players.every(pl => !pl.connected)) {
    // Cleanup abandoned empty rooms after 15 minutes
    setTimeout(() => {
      const current = rooms.get(room.code);
      if (current && current.players.every(pl => !pl.connected)) {
        rooms.delete(room.code);
      }
    }, 15 * 60 * 1000);
  }
  broadcastRoom(room);
}

// ---------------------------------------------------------------------------
// HTTP Static Server
// ---------------------------------------------------------------------------

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none';",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer'
};

function sendWithSecurity(res, status, headers, body) {
  const h = { ...SECURITY_HEADERS, ...headers };
  res.writeHead(status, h);
  res.end(body);
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/info') {
    // Endpoint desactivado: ya no expone direcciones IP internas de la red
    sendWithSecurity(res, 410, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify({ error: 'Endpoint desactivado' }));
    return;
  }

  let filePath = path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath);
  filePath = path.normalize(filePath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendWithSecurity(res, 403, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Forbidden');
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        sendWithSecurity(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not found');
      } else {
        sendWithSecurity(res, 500, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Server error');
      }
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    sendWithSecurity(res, 200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' }, content);
  });
});

attachWebSocket(server, (client) => {
  clientsById.set(client.id, client);
  client.send({ type: 'welcome' });
});

// Keep-alive ping every 25s
setInterval(() => {
  for (const client of clientsById.values()) {
    if (!client.socket.destroyed) {
      try {
        client.socket.write(createFrame(Buffer.alloc(0), 0x9));
      } catch (_) {}
    }
  }
}, 25000);

server.listen(PORT, '127.0.0.1', () => {
  console.log('\n========================================');
  console.log('   MAFIA - Servidor Multijugador activo');
  console.log('========================================');
  console.log(`  PC local:    http://localhost:${PORT}`);
  const lans = getLanAddresses();
  if (lans.length > 0) {
    for (const ip of lans) {
      console.log(`  Red local:   http://${ip}:${PORT}`);
    }
  }
  console.log('========================================\n');
});
