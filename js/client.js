if (typeof io === 'undefined') throw new Error('Socket.IO no cargó.');

const socket = io();
let myId = null;
let roomId = '';
let isHost = false;
let selectedGame = null;
let mafiaConfig = null;
let myRole = null;
let pendingRoomId = '';
let pendingPlayerName = '';

let playerId = localStorage.getItem('island_playerId');
if (!playerId) {
  playerId = 'p_' + Math.random().toString(36).substring(2, 11);
  localStorage.setItem('island_playerId', playerId);
}

const $ = (id) => document.getElementById(id);
const gameSelectScreen = $('game-select-screen');
const mafiaConfigScreen = $('mafia-config-screen');
const joinScreen       = $('join-screen');
const gameScreen       = $('game-screen');
const joinError      = $('join-error');
const phaseBadge     = $('phase-badge');
const connectionBadge = $('connection-badge');
const roomLabel      = $('room-label');
const playersPanel   = $('players-panel');
const messagesEl     = $('messages');
const whisperSelect  = $('whisper-select');
const whisperSection = $('whisper-section');
const whisperInput   = $('whisper-input');
const voteList       = $('vote-list');
const juryList       = $('jury-list');
const hostControls   = $('host-controls');
const voteSection    = $('vote-section');
const jurySection    = $('jury-section');
const nightSection   = $('night-section');
const nightList      = $('night-list');
const villagerMath   = $('villager-math');
const mathQuestion   = $('math-question');
const restartGameBtn = $('restart-game-btn');

let currentMathAnswer = 0;
let hasVotedThisRound = false;

$('cfg-mode').addEventListener('change', (e) => {
  if (e.target.value === 'manual') {
    $('manual-names-container').classList.remove('hidden');
  } else {
    $('manual-names-container').classList.add('hidden');
  }
});

// ============================================================
// Conexión y Reconexión
// ============================================================
socket.on('connect', () => {
  myId = socket.id;
  setConnectionBadge(true);

  const savedRoom = localStorage.getItem('island_currentRoom');
  const savedName = localStorage.getItem('island_playerName');
  
  if (savedRoom && savedName) {
    roomId = savedRoom;
    socket.emit('reconnectRoom', { roomId: savedRoom, playerId, playerName: savedName }, (res) => {
      if (res.ok) enterGame();
      else {
        localStorage.removeItem('island_currentRoom');
        showJoinError(res.msg);
      }
    });
  }
});

socket.on('disconnect', () => setConnectionBadge(false));

function setConnectionBadge(connected) {
  connectionBadge.textContent = connected ? '🟢 Conectado' : '🔴 Reconectando...';
  connectionBadge.style.color = connected ? '#4ade80' : '#f87171';
}

// ============================================================
// Selección de Juego y Configuración
// ============================================================
document.querySelectorAll('.game-card').forEach(card => {
  card.addEventListener('click', () => {
    const game = card.dataset.game;
    if (card.classList.contains('disabled')) return alert('Próximamente.');
    
    selectedGame = game;
    $('join-title').textContent = selectedGame === 'island' ? '🏝️ The Island' : '🕵️ Mafia';
    $('enter-btn').textContent = 'Entrar';
    gameSelectScreen.classList.add('hidden');
    joinScreen.classList.remove('hidden');
  });
});

$('save-mafia-config-btn').addEventListener('click', () => {
  const mode = $('cfg-mode').value;
  const totalPlayers = parseInt($('cfg-players').value);
  let manualNames = [];

  if (mode === 'manual') {
    const namesStr = $('cfg-manual-names').value;
    manualNames = namesStr.split(',').map(n => n.trim()).filter(n => n);
    if (manualNames.length !== (totalPlayers - 1) && manualNames.length !== totalPlayers) {
      return alert(`Ingresaste ${manualNames.length} nombres. Debés ingresar ${totalPlayers - 1} (si jugás) o ${totalPlayers} (si solo narrás).`);
    }
  }

  mafiaConfig = {
    mode: mode,
    players: totalPlayers,
    mafias: parseInt($('cfg-mafias').value),
    doctors: parseInt($('cfg-doctors').value),
    detectives: parseInt($('cfg-detectives').value),
    debateTime: parseInt($('cfg-debate-time').value),
    doctorCooldown: $('cfg-doctor-cooldown').checked,
    detectiveKills: $('cfg-detective-kills').checked,
    revealRoles: $('cfg-reveal-roles').checked,
    manualNames: manualNames
  };
  
  socket.emit('createRoom', { roomId: pendingRoomId, playerName: pendingPlayerName, gameType: 'mafia', playerId, config: mafiaConfig }, (res) => {
    if (res.ok) { roomId = pendingRoomId; localStorage.setItem('island_currentRoom', roomId); enterGame(); }
    else { alert('Error al crear sala: ' + res.msg); }
  });
});

$('back-from-mafia-config').addEventListener('click', () => {
  mafiaConfigScreen.classList.add('hidden');
  gameSelectScreen.classList.remove('hidden');
  selectedGame = null;
});

$('back-to-games-btn').addEventListener('click', () => {
  joinScreen.classList.add('hidden');
  gameSelectScreen.classList.remove('hidden');
  selectedGame = null;
});

// ============================================================
// Entrar a la sala
// ============================================================
function showJoinError(msg) { joinError.textContent = msg; }

function enterGame() {
  joinScreen.classList.add('hidden');
  gameSelectScreen.classList.add('hidden');
  mafiaConfigScreen.classList.add('hidden');
  gameScreen.style.display = 'flex';
  roomLabel.textContent = `· Sala ${roomId}`;
}

function tryJoin() {
  const room = $('room-input').value.trim().toUpperCase();
  const name = $('name-input').value.trim();
  joinError.textContent = '';

  if (!room || !name) return showJoinError('Completá código y apodo.');
  if (!socket.connected) return showJoinError('Sin conexión.');

  roomId = room;
  localStorage.setItem('island_playerName', name);

  socket.emit('checkRoom', { roomId: room }, (res) => {
    if (res.exists) {
      if (res.gameType !== selectedGame) return showJoinError('Esa sala es para otro juego.');
      if (res.phase !== 'lobby') return showJoinError('La partida ya empezó.');
      if (res.full) return showJoinError('La sala está llena.');
      
      socket.emit('joinRoom', { roomId: room, playerName: name, gameType: selectedGame, playerId }, (res2) => {
        if (res2.ok) { localStorage.setItem('island_currentRoom', room); enterGame(); }
        else { showJoinError(res2.msg); }
      });
    } else {
      if (selectedGame === 'mafia') {
        pendingRoomId = room; pendingPlayerName = name;
        joinScreen.classList.add('hidden');
        mafiaConfigScreen.classList.remove('hidden');
      } else {
        socket.emit('createRoom', { roomId: room, playerName: name, gameType: selectedGame, playerId, config: null }, (res3) => {
          if (res3.ok) { localStorage.setItem('island_currentRoom', room); enterGame(); }
          else { showJoinError(res3.msg); }
        });
      }
    }
  });
}

$('enter-btn').addEventListener('click', tryJoin);
$('name-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') tryJoin(); });
$('room-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') tryJoin(); });

// ============================================================
// Estado de la sala
// ============================================================
socket.on('roomState', (state) => {
  isHost = state.hostId === playerId;
  const isManual = state.config && state.config.mode === 'manual';

  if (state.phase === 'lobby') phaseBadge.textContent = 'Lobby';
  else if (state.phase === 'debate') phaseBadge.textContent = 'Día (Debate)';
  else if (state.phase === 'vote') phaseBadge.textContent = 'Votación';
  else if (state.phase === 'night' || state.phase === 'night-manual') phaseBadge.textContent = 'Noche';
  else phaseBadge.textContent = 'Fin de la partida';

  if (state.phase === 'vote' && !hasVotedThisRound) hasVotedThisRound = false;

  playersPanel.innerHTML = state.players.map((p) => {
    const me = p.id === playerId ? ' (vos)' : '';
    const host = p.isHost ? ' 👑' : '';
    const offline = p.connected ? '' : ' (Desconectado)';
    const safeName = p.name.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return `<span class="player-chip ${p.alive ? '' : 'dead'}" style="${p.connected ? '' : 'opacity: 0.5;'}">${safeName}${me}${host}${offline}</span>`;
  }).join('');

  hostControls.style.display = isHost ? 'flex' : 'none';

  // PANELES DE NARRADOR (MODO MANUAL)
  if (isHost && isManual) {
    if (state.phase === 'night-manual' || state.phase === 'night') {
      document.getElementById('host-manual-section').style.display = 'block';
      document.getElementById('host-day-section').style.display = 'none';
      const alivePlayers = state.players.filter(p => p.alive);
      
      document.getElementById('host-mafia-list').innerHTML = alivePlayers.map(p => `<button class="night-btn manual-action-btn" data-action="mafia" data-id="${p.id}">${p.name}</button>`).join('');
      document.getElementById('host-mafia-container').style.display = 'block';
      
      if (state.aliveRoles && state.aliveRoles.doctor) {
        document.getElementById('host-doctor-list').innerHTML = alivePlayers.map(p => `<button class="night-btn manual-action-btn" data-action="doctor" data-id="${p.id}">${p.name}</button>`).join('');
        document.getElementById('host-doctor-container').style.display = 'block';
      } else {
        document.getElementById('host-doctor-container').style.display = 'none';
      }

      if (state.aliveRoles && state.aliveRoles.detective) {
        document.getElementById('host-detective-list').innerHTML = alivePlayers.map(p => `<button class="night-btn manual-action-btn" data-action="detective" data-id="${p.id}">${p.name}</button>`).join('');
        document.getElementById('host-detective-container').style.display = 'block';
      } else {
        document.getElementById('host-detective-container').style.display = 'none';
      }
    
    } else if (state.phase === 'vote') {
      document.getElementById('host-manual-section').style.display = 'none';
      document.getElementById('host-day-section').style.display = 'block';

      const alivePlayers = state.players.filter(p => p.alive);
      document.getElementById('host-day-list').innerHTML = alivePlayers.map(p =>
        `<button class="vote-btn host-lynch-btn" data-id="${p.id}">💀 Linchar a ${p.name}</button>`
      ).join('');
      
    } else {
      document.getElementById('host-manual-section').style.display = 'none';
      document.getElementById('host-day-section').style.display = 'none';
    }
  } else {
    document.getElementById('host-manual-section').style.display = 'none';
    document.getElementById('host-day-section').style.display = 'none';
  }

  $('start-game-btn').disabled = state.phase !== 'lobby';
  $('next-phase-btn').disabled = !(state.phase === 'debate' || state.phase === 'vote' || state.phase === 'night' || state.phase === 'night-manual');
  
  // Mostrar botón de reiniciar solo al host en la pantalla final
  if (isHost && state.phase === 'final') {
    restartGameBtn.style.display = 'inline-block';
  } else {
    restartGameBtn.style.display = 'none';
  }
  
  const me = state.players.find((p) => p.id === playerId);
  const iAmAlive = !!(me && me.alive);

  // --- NOCHE AUTOMÁTICA (SOLO JUGADORES) ---
  if (state.gameType === 'mafia' && state.phase === 'night' && iAmAlive && !isManual) {
    nightSection.style.display = 'block';
    whisperSection.style.display = 'none';
    voteSection.style.display = 'none';
    jurySection.style.display = 'none';

    if (currentMathAnswer === 0 && myRole === 'villager') {
      const a = Math.floor(Math.random() * 20) + 1;
      const b = Math.floor(Math.random() * 20) + 1;
      currentMathAnswer = a + b;
      mathQuestion.textContent = `${a} + ${b} = ?`;
      $('math-answer').value = '';
    }

    if (myRole === 'mafia') {
      $('night-title').textContent = '🔪 Elegir Víctima';
      $('night-desc').textContent = 'Voten a quién quieren eliminar.';
      villagerMath.style.display = 'none';
      nightList.style.display = 'flex';
      nightList.innerHTML = state.players.filter(p => p.alive && p.id !== playerId)
        .map(p => `<button class="night-btn" data-id="${p.id}" data-action="mafia">${p.name}</button>`).join('');
    } 
    else if (myRole === 'doctor') {
      $('night-title').textContent = '💉 Proteger';
      $('night-desc').textContent = 'Elige a quién salvar esta noche.';
      villagerMath.style.display = 'none';
      nightList.style.display = 'flex';
      nightList.innerHTML = state.players.filter(p => p.alive)
        .map(p => `<button class="night-btn" data-id="${p.id}" data-action="doctor">${p.name}</button>`).join('');
    } 
    else if (myRole === 'detective') {
      $('night-title').textContent = '🕵️ Investigar';
      $('night-desc').textContent = 'Elige a quién investigar.';
      villagerMath.style.display = 'none';
      nightList.style.display = 'flex';
      nightList.innerHTML = state.players.filter(p => p.alive && p.id !== playerId)
        .map(p => `<button class="night-btn" data-id="${p.id}" data-action="detective">${p.name}</button>`).join('');
    } 
    else {
      $('night-title').textContent = '🧮 Resolver';
      $('night-desc').textContent = 'Resolvé la cuenta para confirmar que estás despierto.';
      nightList.style.display = 'none';
      villagerMath.style.display = 'flex';
    }
  } else {
    nightSection.style.display = 'none';
    if (state.phase !== 'night') currentMathAnswer = 0;
  }

  // --- VOTACIÓN ---
  if (state.phase === 'vote' && iAmAlive) {
    voteSection.style.display = 'block';
    const targets = state.players.filter(p => p.alive && p.id !== playerId);
    voteList.innerHTML = targets.map(p => `
      <button class="vote-btn ${hasVotedThisRound ? 'disabled' : ''}" 
              data-id="${p.id}" 
              ${hasVotedThisRound ? 'disabled' : ''}>
        ${p.name}
      </button>
    `).join('');
  } else {
    voteSection.style.display = 'none';
    hasVotedThisRound = false;
  }

  // --- JURADO (THE ISLAND) ---
  if (state.gameType === 'island' && state.phase === 'final' && !iAmAlive) {
    jurySection.style.display = 'block';
    if (state.finalists) {
      const finalists = state.players.filter((p) => state.finalists.includes(p.id));
      juryList.innerHTML = finalists.map((p) =>
        `<button class="jury-btn" data-id="${p.id}">${p.name}</button>`
      ).join('');
    }
  } else {
    jurySection.style.display = 'none';
  }

  // --- CHAT ---
  if (state.phase === 'lobby' || state.phase === 'debate') {
    $('chat-input').placeholder = "Escribí un mensaje público...";
    $('chat-input').disabled = !iAmAlive;
    $('send-btn').disabled = !iAmAlive;
  } else if (state.phase === 'night' && myRole === 'mafia' && iAmAlive && !isManual) {
    // Si es de noche y soy mafia, habilito el chat para hablar con mis compinches
    $('chat-input').placeholder = "Chat de la Mafia (Secreto)...";
    $('chat-input').disabled = false;
    $('send-btn').disabled = false;
  } else {
    $('chat-input').placeholder = "Chat silenciado...";
    $('chat-input').disabled = true;
    $('send-btn').disabled = true;
  }
});

// ============================================================
// Mensajes y Rol
// ============================================================
socket.on('systemMessage', (text) => {
  if (text.includes('Tu rol es:')) {
    if (text.includes('MAFIA')) myRole = 'mafia';
    else if (text.includes('DOCTOR')) myRole = 'doctor';
    else if (text.includes('DETECTIVE')) myRole = 'detective';
    else myRole = 'villager';
  }
  appendMessage({ from: 'Sistema', text, system: true });
});

socket.on('chatMessage', (msg) => appendMessage({ from: msg.from, text: msg.text, private: false }));
socket.on('gameOver', (text) => appendMessage({ from: 'Sistema', text, system: true }));
socket.on('clearChat', () => {
  messagesEl.innerHTML = '';
});

function appendMessage({ from, text, private: isPrivate, system }) {
  const div = document.createElement('div');
  div.className = 'msg ' + (system ? 'system' : isPrivate ? 'private' : 'public');
  if (system) {
    div.textContent = text;
  } else {
    const metaSpan = document.createElement('span');
    metaSpan.className = 'meta';
    metaSpan.textContent = from;
    div.appendChild(metaSpan);
    div.appendChild(document.createTextNode(text));
  }
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

// Chat público
function sendChat() {
  const text = $('chat-input').value.trim();
  if (!text) return;
  socket.emit('chatMessage', text);
  $('chat-input').value = '';
}
$('send-btn').addEventListener('click', sendChat);
$('chat-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); });
restartGameBtn.addEventListener('click', () => {
  if (confirm('¿Seguro que querés reiniciar la sala para jugar otra vez?')) {
    socket.emit('restartGame');
  }
});

// Susurro
$('whisper-btn').addEventListener('click', () => {
  const toId = whisperSelect.value;
  const text = whisperInput.value.trim();
  if (!toId || !text) return;
  socket.emit('whisper', { toId, text });
  whisperInput.value = '';
});

// ============================================================
// Acciones Nocturnas
// ============================================================
// Para los jugadores automáticos
nightList.addEventListener('click', (e) => {
  const btn = e.target.closest('.night-btn');
  if (!btn || btn.disabled) return;
  document.querySelectorAll('.night-btn').forEach(b => b.classList.remove('selected'));
  btn.classList.add('selected');
  socket.emit('nightAction', { actionType: btn.dataset.action, targetId: btn.dataset.id });
  document.querySelectorAll('.night-btn').forEach(b => b.disabled = true);
  $('night-desc').textContent = 'Esperando a que los demás actúen...';
});

// Para el Narrador (Host manual)
document.getElementById('host-manual-section').addEventListener('click', (e) => {
  const btn = e.target.closest('.manual-action-btn');
  if (!btn) return;
  
  // Deshabilitar solo los botones de esta categoría para que no toque dos veces
  const action = btn.dataset.action;
  const targetId = btn.dataset.id;
  
  document.querySelectorAll(`.manual-action-btn[data-action="${action}"]`).forEach(b => {
    b.classList.remove('selected');
  });
  btn.classList.add('selected');
  
  socket.emit('nightAction', { actionType: action, targetId: targetId });
});

// Resolver cuenta aldeano
$('submit-math-btn').addEventListener('click', () => {
  const ans = parseInt($('math-answer').value);
  if (ans === currentMathAnswer) {
    socket.emit('villagerDone');
    villagerMath.style.display = 'none';
    $('night-title').textContent = '¡Correcto!';
    $('night-desc').textContent = 'Esperando a que los roles actúen...';
  } else {
    alert('Mal, intentá de nuevo.');
  }
});

voteList.addEventListener('click', (e) => {
  const btn = e.target.closest('.vote-btn');
  if (!btn || btn.disabled) return;
  document.querySelectorAll('.vote-btn').forEach((b) => {
    b.classList.remove('selected');
    b.disabled = true;
  });
  btn.classList.add('selected');
  hasVotedThisRound = true;
  socket.emit('castVote', btn.dataset.id);
});

juryList.addEventListener('click', (e) => {
  const btn = e.target.closest('.jury-btn');
  if (!btn) return;
  document.querySelectorAll('.jury-btn').forEach((b) => b.classList.remove('selected'));
  btn.classList.add('selected');
  socket.emit('juryVote', btn.dataset.id);
});

// ============================================================
// Logs y Salir
// ============================================================
$('download-log-btn').addEventListener('click', () => socket.emit('getLog'));
socket.on('logData', (logArray) => {
  const blob = new Blob([logArray.join('\n')], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const prefix = selectedGame === 'mafia' ? 'Mafia' : 'TheIsland';
  a.download = `${prefix}_${roomId}_Log.txt`;
  a.click();
  URL.revokeObjectURL(a.href);
});

$('leave-room-btn').addEventListener('click', () => {
  if (confirm('¿Seguro que querés salir de la sala?')) {
    socket.emit('leaveRoom');
    roomId = '';
    myRole = null;
    hasVotedThisRound = false;
    localStorage.removeItem('island_currentRoom');
    messagesEl.innerHTML = '';
    gameScreen.style.display = 'none';
    gameSelectScreen.classList.remove('hidden');
    selectedGame = null;
  }
});

$('start-game-btn').addEventListener('click', () => socket.emit('startGame'));
$('next-phase-btn').addEventListener('click', () => socket.emit('nextPhase'));

document.getElementById('host-day-list').addEventListener('click', (e) => {
  const btn = e.target.closest('.host-lynch-btn');
  if (!btn) return;
  if (confirm('¿Confirmás que este jugador fue linchado por el pueblo?')) {
    socket.emit('hostManualVote', { targetId: btn.dataset.id });
  }
});

document.getElementById('host-skip-vote-btn').addEventListener('click', () => {
  socket.emit('hostManualVote', { targetId: null });
});