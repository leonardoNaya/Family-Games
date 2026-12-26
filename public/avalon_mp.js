(function () {
  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let mountEl = null;
  let ws = null;
  let gameState = null;
  let lanUrls = [];
  let localPickedTeam = [];
  let timerInterval = null;
  let lastPhaseKey = '';
  let lastTickSecond = null;

  function setConnBadge(text, cls) {
    const el = document.getElementById('connection-badge');
    if (!el) return;
    if (!text) {
      el.classList.add('hidden');
      return;
    }
    el.className = `badge ${cls || ''}`;
    el.textContent = text;
  }

  function clearSession() {
    sessionStorage.removeItem('avalon_mp_code');
    sessionStorage.removeItem('avalon_mp_player_id');
  }

  function saveSession(code, playerId) {
    sessionStorage.setItem('avalon_mp_code', code);
    sessionStorage.setItem('avalon_mp_player_id', playerId);
  }

  function send(msg) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    } else {
      window.MafiaUI.toast('Sin conexión con el servidor.');
    }
  }

  function connect() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    if (location.protocol === 'file:') {
      setConnBadge('Sin servidor', 'badge-mafia');
      render();
      return;
    }

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws`);
    setConnBadge('Conectando...', 'badge-warn');

    ws.onopen = () => {
      setConnBadge('En línea', 'badge-ok');
      const savedCode = sessionStorage.getItem('avalon_mp_code');
      const savedPid = sessionStorage.getItem('avalon_mp_player_id');
      if (savedCode && savedPid) {
        send({ type: 'reconnect', code: savedCode, playerId: savedPid });
      }
      render();
    };

    ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch (_) {
        return;
      }

      if (msg.type === 'welcome') {
        lanUrls = msg.lanUrls || [];
        render();
      } else if (msg.type === 'joined') {
        saveSession(msg.roomCode, msg.playerId);
        gameState = msg.state;
        lanUrls = msg.state.lanUrls || lanUrls;
        handlePhaseAudio(gameState);
        render();
      } else if (msg.type === 'state') {
        const prevPhase = gameState ? gameState.phase : null;
        gameState = msg.state;
        lanUrls = msg.state.lanUrls || lanUrls;
        if (gameState.phase === 'team_pick' && prevPhase !== 'team_pick') {
          localPickedTeam = [];
        }
        handlePhaseAudio(gameState);
        render();
      } else if (msg.type === 'error') {
        window.MafiaUI.toast(msg.message || 'Error');
      } else if (msg.type === 'kicked') {
        clearSession();
        gameState = null;
        window.MafiaUI.toast('Fuiste expulsado de la sala.');
        render();
      } else if (msg.type === 'reconnect_failed') {
        clearSession();
        gameState = null;
        render();
      }
    };

    ws.onclose = () => {
      setConnBadge('Desconectado', 'badge-mafia');
      ws = null;
    };
  }

  function handlePhaseAudio(st) {
    const key = `${st.phase}_${st.missionIndex}_${st.rejections}_${st.leaderId}`;
    if (key === lastPhaseKey) return;
    lastPhaseKey = key;

    if (st.phase === 'team_vote_result') {
      if (st.teamVoteResult && st.teamVoteResult.approved) window.MafiaAudio.clue();
      else window.MafiaAudio.elim();
    } else if (st.phase === 'mission_result') {
      if (st.lastMissionResult === 'success') window.MafiaAudio.dawn();
      else window.MafiaAudio.elim();
    } else if (st.phase === 'game_over') {
      if (st.winner === 'good') window.MafiaAudio.win();
      else window.MafiaAudio.elim();
    }
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function startTimer(endsAt) {
    stopTimer();
    if (!endsAt) return;
    const update = () => {
      const el = document.getElementById('amp-timer');
      if (!el) return;
      const secs = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      const mm = Math.floor(secs / 60);
      const ss = String(secs % 60).padStart(2, '0');
      el.textContent = `${mm}:${ss}`;
      el.classList.toggle('urgent', secs <= 10 && secs > 0);
      if (secs <= 5 && secs > 0 && lastTickSecond !== secs) {
        lastTickSecond = secs;
        window.MafiaAudio.tick();
      }
    };
    update();
    timerInterval = setInterval(update, 300);
  }

  function renderTracker(st) {
    return `
      <div class="card card-compact avalon-tracker">
        <div class="mission-track">
          ${st.missions.map((m, idx) => {
            const sz = st.settings.missionSizes[idx] || '?';
            const label = m === 'success' ? '✓' : m === 'fail' ? '✕' : sz;
            const activeCls = idx === st.missionIndex && st.phase !== 'game_over' ? 'current' : '';
            return `
              <div class="mission-node ${m} ${activeCls}" title="Misión ${idx + 1}">
                <span class="mission-num">M${idx + 1}</span>
                <span class="mission-val">${label}</span>
              </div>
            `;
          }).join('')}
        </div>
        <div class="reject-bar">
          <span class="small muted">Rechazos seguidos:</span>
          <span class="badge ${st.rejections >= 4 ? 'badge-mafia' : st.rejections >= 2 ? 'badge-warn' : ''}">
            ${st.rejections} / 5
          </span>
        </div>
      </div>
    `;
  }

  function render() {
    if (!mountEl) return;
    stopTimer();
    document.body.classList.remove('theme-night', 'theme-day');

    if (location.protocol === 'file:') {
      mountEl.innerHTML = `
        <div class="card center">
          <div style="font-size:3rem; margin-bottom:8px;">🖥️</div>
          <h2>Se requiere el servidor Node.js</h2>
          <p class="muted" style="margin:10px 0;">
            Iniciá el servidor con <code>npm start</code> y entrá a <code>http://localhost:3000</code> (o la IP local que muestra la consola).
          </p>
        </div>
      `;
      return;
    }

    if (!gameState) {
      const savedName = localStorage.getItem('avalon_mp_name') || '';
      mountEl.innerHTML = `
        <div class="phase-banner avalon">
          <div>
            <h2 style="margin:0;">⚔️ Avalon — Multijugador</h2>
            <p class="muted small">Cada jugador entra desde su dispositivo con código de 4 caracteres.</p>
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <h3>Crear sala nueva</h3>
            <form id="amp-create-form">
              <div class="field">
                <label for="amp-create-name">Tu nombre</label>
                <input type="text" id="amp-create-name" value="${esc(savedName)}" placeholder="Ej: Leo" maxlength="20" required />
              </div>
              <button type="submit" class="btn btn-avalon btn-block">Crear sala</button>
            </form>
          </div>

          <div class="card">
            <h3>Unirse a una sala</h3>
            <form id="amp-join-form">
              <div class="field">
                <label for="amp-join-name">Tu nombre</label>
                <input type="text" id="amp-join-name" value="${esc(savedName)}" placeholder="Ej: Sofi" maxlength="20" required />
              </div>
              <div class="field">
                <label for="amp-join-code">Código de sala (4 caracteres)</label>
                <input type="text" id="amp-join-code" placeholder="Ej: A7K2" maxlength="4" style="text-transform:uppercase; letter-spacing:0.2em; font-weight:800;" required />
              </div>
              <button type="submit" class="btn btn-secondary btn-block">Unirse</button>
            </form>
          </div>
        </div>

        ${lanUrls.length > 0 ? `
          <div class="card card-compact center" style="margin-top:16px;">
            <p class="muted small">Para que entren desde celulares en el mismo Wi-Fi:</p>
            <div style="font-weight:800; margin-top:4px; word-break:break-all;">
              ${lanUrls.map(u => `<code>${esc(u)}</code>`).join(' · ')}
            </div>
          </div>
        ` : ''}
      `;

      document.getElementById('amp-create-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = document.getElementById('amp-create-name').value.trim();
        if (!name) return;
        localStorage.setItem('avalon_mp_name', name);
        window.MafiaAudio.click();
        send({ type: 'create_room', game: 'avalon', name });
      });

      document.getElementById('amp-join-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = document.getElementById('amp-join-name').value.trim();
        const code = document.getElementById('amp-join-code').value.trim().toUpperCase();
        if (!name || code.length !== 4) {
          window.MafiaUI.toast('Ingresá tu nombre y el código de 4 caracteres.');
          return;
        }
        localStorage.setItem('avalon_mp_name', name);
        window.MafiaAudio.click();
        send({ type: 'join_room', game: 'avalon', name, code });
      });
      return;
    }

    const st = gameState;

    // LOBBY
    if (st.phase === 'lobby') {
      const n = st.players.length;
      const s = st.settings;
      const defs = st.autoDefaults;

      mountEl.innerHTML = `
        <div class="room-code-box avalon-box">
          <div class="muted small" style="margin-bottom:4px;">CÓDIGO DE SALA — AVALON</div>
          <div class="room-code">${esc(st.code)}</div>
          ${st.lanUrls && st.lanUrls.length > 0 ? `
            <div class="muted small" style="margin-top:8px;">
              Entren a <strong>${esc(st.lanUrls[0])}</strong>
            </div>
          ` : ''}
        </div>

        <div class="card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <h3 style="margin:0;">Jugadores en sala (${n})</h3>
            <button id="amp-leave" class="btn btn-ghost btn-sm">Salir</button>
          </div>
          <div class="player-list">
            ${st.players.map((p, idx) => `
              <div class="player-item">
                <span class="player-name">
                  ${idx + 1}. ${esc(p.name)}
                  ${p.isHost ? '<span class="badge badge-detective">Host</span>' : ''}
                  ${p.id === st.meId ? '<span class="badge">Vos</span>' : ''}
                  ${!p.connected ? '<span class="badge badge-mafia">Desconectado</span>' : ''}
                </span>
                ${st.isHost && !p.isHost
                  ? `<button class="btn btn-ghost btn-sm" data-amp-kick="${p.id}">Quitar</button>`
                  : ''}
              </div>
            `).join('')}
          </div>
        </div>

        <div class="card">
          <h3>Configuración de la partida</h3>
          ${st.isHost ? `
            <div class="segmented">
              <button id="amp-mode-auto" class="${s.configMode === 'auto' ? 'active' : ''}">Automático</button>
              <button id="amp-mode-manual" class="${s.configMode === 'manual' ? 'active' : ''}">Manual</button>
            </div>
            ${s.configMode === 'auto' ? `
              <div class="roles-summary">
                <span class="badge badge-mafia">🗡️ ${defs.impostors} Impostores</span>
                <span class="badge badge-villager">🛡️ ${Math.max(5, n) - defs.impostors} Buenos</span>
              </div>
              <p class="muted small">Tamaño de misiones (M1 a M5): <strong>${defs.missionSizes.join(' · ')}</strong></p>
            ` : `
              <div class="counter-row">
                <span><strong>🗡️ Impostores</strong></span>
                <div class="counter-controls">
                  <button class="counter-btn" id="amp-imp-dec">−</button>
                  <span class="counter-val">${s.impostors}</span>
                  <button class="counter-btn" id="amp-imp-inc">+</button>
                </div>
              </div>
              <p class="muted small" style="margin:8px 0 6px;">Tamaño de misiones (M1 a M5):</p>
              <div class="mission-size-grid">
                ${s.missionSizes.map((sz, i) => `
                  <div class="field" style="margin-bottom:0;">
                    <label>M${i + 1}</label>
                    <input type="number" min="1" max="${Math.max(1, n - 1)}" value="${sz}" data-amp-msize="${i}" />
                  </div>
                `).join('')}
              </div>
            `}

            <div class="divider"></div>
            <div class="toggle-row">
              <div>
                <div class="toggle-label">Temporizador de debate (votación)</div>
              </div>
              <select id="amp-opt-timer" style="width:auto; min-width:130px;">
                <option value="0" ${s.debateSeconds === 0 ? 'selected' : ''}>Sin límite</option>
                <option value="60" ${s.debateSeconds === 60 ? 'selected' : ''}>1 minuto</option>
                <option value="120" ${s.debateSeconds === 120 ? 'selected' : ''}>2 minutos</option>
                <option value="180" ${s.debateSeconds === 180 ? 'selected' : ''}>3 minutos</option>
                <option value="300" ${s.debateSeconds === 300 ? 'selected' : ''}>5 minutos</option>
              </select>
            </div>

            <button id="amp-start" class="btn btn-primary btn-block" style="margin-top:12px;" ${n < 5 ? 'disabled' : ''}>
              ${n < 5 ? `Faltan ${5 - n} jugador(es) para empezar` : 'Iniciar partida ⚔️'}
            </button>
          ` : `
            <p class="muted small">
              • Impostores: <strong>${s.configMode === 'auto' ? defs.impostors : s.impostors}</strong><br/>
              • Misiones (M1 a M5): <strong>${(s.configMode === 'auto' ? defs.missionSizes : s.missionSizes).join(' · ')}</strong><br/>
              • Temporizador de debate: <strong>${s.debateSeconds === 0 ? 'Sin límite' : `${s.debateSeconds}s`}</strong>
            </p>
            <p class="muted small center" style="margin-top:12px;">Esperando a que el host inicie la partida...</p>
          `}
        </div>
      `;

      document.getElementById('amp-leave').addEventListener('click', () => {
        send({ type: 'leave_room' });
        clearSession();
        gameState = null;
        render();
      });

      if (st.isHost) {
        const pushSettings = (patch) => send({ type: 'update_settings', settings: { ...s, ...patch } });
        mountEl.querySelectorAll('[data-amp-kick]').forEach(btn => {
          btn.addEventListener('click', () => send({ type: 'kick_player', targetId: btn.getAttribute('data-amp-kick') }));
        });
        document.getElementById('amp-mode-auto').addEventListener('click', () => pushSettings({ configMode: 'auto' }));
        document.getElementById('amp-mode-manual').addEventListener('click', () => pushSettings({ configMode: 'manual', impostors: defs.impostors, missionSizes: defs.missionSizes }));
        const dec = document.getElementById('amp-imp-dec');
        const inc = document.getElementById('amp-imp-inc');
        if (dec) dec.addEventListener('click', () => pushSettings({ impostors: Math.max(1, s.impostors - 1) }));
        if (inc) inc.addEventListener('click', () => pushSettings({ impostors: Math.min(Math.max(1, n - 1), s.impostors + 1) }));
        mountEl.querySelectorAll('[data-amp-msize]').forEach(inp => {
          inp.addEventListener('change', () => {
            const arr = [...s.missionSizes];
            arr[Number(inp.getAttribute('data-amp-msize'))] = Math.max(1, Number(inp.value) || 1);
            pushSettings({ missionSizes: arr });
          });
        });
        document.getElementById('amp-opt-timer').addEventListener('change', (e) => pushSettings({ debateSeconds: Number(e.target.value) }));
        document.getElementById('amp-start').addEventListener('click', () => send({ type: 'start_game' }));
      }
      return;
    }

    // ROLE REVEAL
    if (st.phase === 'role_reveal') {
      const isEvil = st.myRole === 'evil';
      const me = st.players.find(p => p.id === st.meId);
      const readyCount = st.players.filter(p => p.ready).length;

      mountEl.innerHTML = `
        <div class="role-card ${isEvil ? 'mafia' : 'villager'}">
          <span class="role-emoji">${isEvil ? '🗡️' : '🛡️'}</span>
          <div class="muted small">TU ROL SECRETO ES</div>
          <div class="role-title">${isEvil ? 'Impostor' : 'Bueno'}</div>
          <p class="muted" style="margin-top:8px;">
            ${isEvil
              ? 'Podés votar Éxito o Sabotaje en las misiones. Con 1 sabotaje la misión se cae.'
              : 'En las misiones solo podés votar Éxito. Descubrí a los impostores.'}
          </p>
          ${isEvil && st.teammates.length > 0 ? `
            <div style="margin-top:16px;">
              <div class="small muted">Tus compañeros impostores:</div>
              <div class="roles-summary" style="justify-content:center;">
                ${st.teammates.map(t => `<span class="badge badge-mafia">${esc(t.name)}</span>`).join('')}
              </div>
            </div>
          ` : ''}
        </div>

        <div class="card center">
          <p class="muted small">Listos: <strong>${readyCount} / ${st.players.length}</strong></p>
          <button id="amp-ready" class="btn btn-avalon btn-block" style="margin-top:10px;" ${me && me.ready ? 'disabled' : ''}>
            ${me && me.ready ? 'Esperando a los demás...' : 'Entendido, estoy listo'}
          </button>
          ${st.isHost ? `<button id="amp-force" class="btn btn-ghost btn-sm" style="margin-top:10px;">Empezar Misión 1</button>` : ''}
        </div>
      `;

      document.getElementById('amp-ready').addEventListener('click', () => {
        window.MafiaAudio.click();
        send({ type: 'role_ready' });
      });
      const fb = document.getElementById('amp-force');
      if (fb) fb.addEventListener('click', () => send({ type: 'avalon_force_start' }));
      return;
    }

    // TEAM PICK
    if (st.phase === 'team_pick') {
      const req = st.requiredSize;
      mountEl.innerHTML = `
        ${renderTracker(st)}
        <div class="phase-banner avalon">
          <div>
            <h2 style="margin:0;">👑 Líder: ${esc(st.leaderName)} ${st.isLeader ? '(Vos)' : ''}</h2>
            <p class="muted small">Misión ${st.missionIndex + 1} · Equipo de <strong>${req}</strong> jugador${req === 1 ? '' : 'es'}.</p>
          </div>
        </div>

        <div class="card">
          ${st.isLeader ? `
            <h3>Elegí ${req} jugador${req === 1 ? '' : 'es'} (no podés elegirte a vos)</h3>
            <div class="target-grid">
              ${st.players.map(p => {
                const isSelf = p.id === st.meId;
                const sel = localPickedTeam.includes(p.id);
                return `
                  <button class="target-btn ${sel ? 'selected' : ''}" data-amp-pick="${p.id}" ${isSelf ? 'disabled' : ''}>
                    <span>${sel ? '✓ ' : ''}${esc(p.name)}</span>
                    ${isSelf ? '<span class="blocked-reason">Líder</span>' : ''}
                  </button>
                `;
              }).join('')}
            </div>
            <button id="amp-submit-team" class="btn btn-avalon btn-block" style="margin-top:16px;" ${localPickedTeam.length === req ? '' : 'disabled'}>
              Proponer equipo (${localPickedTeam.length}/${req})
            </button>
          ` : `
            <div class="announcement">
              <div style="font-size:2.4rem; margin-bottom:6px;">⏳</div>
              <p class="muted"><strong>${esc(st.leaderName)}</strong> está eligiendo al equipo para la Misión ${st.missionIndex + 1}...</p>
            </div>
          `}
        </div>
      `;

      if (st.isLeader) {
        mountEl.querySelectorAll('[data-amp-pick]').forEach(btn => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-amp-pick');
            const idx = localPickedTeam.indexOf(id);
            if (idx >= 0) localPickedTeam.splice(idx, 1);
            else if (localPickedTeam.length < req) localPickedTeam.push(id);
            else window.MafiaUI.toast(`Solo podés elegir ${req} jugador(es).`);
            window.MafiaAudio.click();
            render();
          });
        });
        document.getElementById('amp-submit-team').addEventListener('click', () => {
          send({ type: 'avalon_submit_team', teamIds: localPickedTeam });
        });
      }
      return;
    }

    // TEAM VOTE
    if (st.phase === 'team_vote') {
      const tv = st.teamVoteInfo;
      mountEl.innerHTML = `
        ${renderTracker(st)}
        <div class="phase-banner avalon">
          <div>
            <h2 style="margin:0;">🗳️ Votación del equipo</h2>
            <p class="muted small">Votaron: <strong>${tv.votedCount} / ${tv.totalVoters}</strong> · Empate = rechazado.</p>
          </div>
          ${tv.endsAt ? `<div id="amp-timer" class="timer-display">--:--</div>` : `<span class="badge">Sin límite</span>`}
        </div>

        <div class="card center">
          <p class="muted small">Equipo propuesto por <strong>${esc(st.leaderName)}</strong>:</p>
          <div class="roles-summary" style="justify-content:center; margin-bottom:18px;">
            ${st.selectedTeam.map(t => `<span class="badge badge-avalon">⚔️ ${esc(t.name)}</span>`).join('')}
          </div>

          <div class="btn-row" style="justify-content:center;">
            <button id="amp-approve" class="btn ${tv.myVote === 'approve' ? 'btn-doctor' : 'btn-ghost'}" style="flex:1; min-width:140px;">
              ✅ Aprobar
            </button>
            <button id="amp-reject" class="btn ${tv.myVote === 'reject' ? 'btn-primary' : 'btn-ghost'}" style="flex:1; min-width:140px;">
              ❌ Rechazar
            </button>
          </div>
          ${tv.myVote ? `<p class="muted small" style="margin-top:10px;">Voto registrado. Podés cambiarlo hasta que voten todos.</p>` : ''}

          ${st.isHost ? `
            <button id="amp-close-tv" class="btn btn-ghost btn-block" style="margin-top:14px;">
              Cerrar votación ahora
            </button>
          ` : ''}
        </div>
      `;

      document.getElementById('amp-approve').addEventListener('click', () => {
        window.MafiaAudio.click();
        send({ type: 'avalon_team_vote', vote: 'approve' });
      });
      document.getElementById('amp-reject').addEventListener('click', () => {
        window.MafiaAudio.click();
        send({ type: 'avalon_team_vote', vote: 'reject' });
      });
      const cb = document.getElementById('amp-close-tv');
      if (cb) cb.addEventListener('click', () => send({ type: 'avalon_close_team_vote' }));
      startTimer(tv.endsAt);
      return;
    }

    // TEAM VOTE RESULT (public: shows who approved & who rejected)
    if (st.phase === 'team_vote_result') {
      const r = st.teamVoteResult;
      mountEl.innerHTML = `
        ${renderTracker(st)}
        <div class="card">
          <div class="announcement ${r.approved ? 'safe' : 'danger'}">
            <div style="font-size:2.4rem; margin-bottom:6px;">${r.approved ? '✅' : '❌'}</div>
            <h3>${r.approved ? 'Equipo Aprobado' : 'Equipo Rechazado'}</h3>
            <p class="muted small">
              ${r.approved
                ? 'Los rechazos seguidos volvieron a 0. Comienza la misión.'
                : `Empate o mayoría en contra. Rechazos seguidos: ${st.rejections}/5.`}
            </p>
          </div>

          <h3 class="small muted" style="margin-top:12px;">Votos de cada jugador</h3>
          <div class="player-list">
            ${r.votes.map(v => `
              <div class="player-item">
                <span>${esc(v.playerName)}</span>
                <span class="badge ${v.vote === 'approve' ? 'badge-ok' : 'badge-mafia'}">
                  ${v.vote === 'approve' ? '✅ Aprobó' : '❌ Rechazó'}
                </span>
              </div>
            `).join('')}
          </div>

          ${st.isHost ? `
            <button id="amp-cont" class="btn btn-avalon btn-block" style="margin-top:16px;">
              ${r.approved ? 'Iniciar votación de la misión ⚔️' : 'Pasar al siguiente líder →'}
            </button>
          ` : `<p class="muted small center" style="margin-top:14px;">Esperando al host...</p>`}
        </div>
      `;
      const cb = document.getElementById('amp-cont');
      if (cb) cb.addEventListener('click', () => send({ type: 'avalon_continue_after_vote' }));
      return;
    }

    // MISSION VOTE (secret; good can ONLY vote success)
    if (st.phase === 'mission_vote') {
      const mv = st.missionVoteInfo;
      const isEvil = st.myRole === 'evil';
      mountEl.innerHTML = `
        ${renderTracker(st)}
        <div class="phase-banner avalon">
          <div>
            <h2 style="margin:0;">⚔️ Misión ${st.missionIndex + 1} en curso</h2>
            <p class="muted small">Votaron: <strong>${mv.votedCount} / ${mv.totalVoters}</strong> · Con 1 sabotaje la misión cae.</p>
          </div>
        </div>

        <div class="card center">
          ${mv.onMission ? `
            <h3>Decisión secreta</h3>
            <p class="muted small" style="margin-bottom:16px;">
              ${isEvil ? 'Como Impostor podés elegir Éxito o Sabotaje.' : 'Como Bueno solo podés votar Éxito.'}
            </p>
            <div class="btn-row" style="justify-content:center;">
              <button id="amp-ms-ok" class="btn btn-doctor" style="flex:1; min-width:140px;" ${mv.myVote ? 'disabled' : ''}>
                ✅ Éxito
              </button>
              ${isEvil ? `
                <button id="amp-ms-fail" class="btn btn-primary" style="flex:1; min-width:140px;" ${mv.myVote ? 'disabled' : ''}>
                  💣 Sabotaje
                </button>
              ` : ''}
            </div>
            ${mv.myVote ? `<p class="muted small" style="margin-top:12px;">Voto secreto enviado. Esperando al resto del equipo...</p>` : ''}
          ` : `
            <div class="announcement">
              <div style="font-size:2.4rem; margin-bottom:6px;">🤫</div>
              <p class="muted">El equipo (${st.selectedTeam.map(t => esc(t.name)).join(', ')}) está ejecutando la misión...</p>
            </div>
          `}
        </div>
      `;

      const okBtn = document.getElementById('amp-ms-ok');
      if (okBtn) okBtn.addEventListener('click', () => {
        window.MafiaAudio.click();
        send({ type: 'avalon_mission_vote', vote: 'success' });
      });
      const failBtn = document.getElementById('amp-ms-fail');
      if (failBtn) failBtn.addEventListener('click', () => {
        window.MafiaAudio.click();
        send({ type: 'avalon_mission_vote', vote: 'fail' });
      });
      return;
    }

    // MISSION RESULT (NO COUNTS!)
    if (st.phase === 'mission_result') {
      const ok = st.lastMissionResult === 'success';
      mountEl.innerHTML = `
        ${renderTracker(st)}
        <div class="card center">
          <div class="announcement ${ok ? 'safe' : 'danger'}" style="padding:26px;">
            <div style="font-size:3rem; margin-bottom:6px;">${ok ? '✅' : '💣'}</div>
            <h2 style="font-size:1.8rem;">${ok ? 'Misión Exitosa' : 'Misión Saboteada'}</h2>
          </div>

          ${st.isHost ? `
            <button id="amp-next-m" class="btn btn-avalon btn-block" style="margin-top:16px;">
              Pasar a Misión ${st.missionIndex + 2} (rota líder) →
            </button>
          ` : `<p class="muted small" style="margin-top:14px;">Esperando al host...</p>`}
        </div>
      `;
      const nb = document.getElementById('amp-next-m');
      if (nb) nb.addEventListener('click', () => send({ type: 'avalon_next_mission' }));
      return;
    }

    // GAME OVER
    if (st.phase === 'game_over') {
      const goodWon = st.winner === 'good';
      const reasonText = st.winReason === '5_rejections'
        ? 'Se rechazaron 5 misiones seguidas.'
        : goodWon
          ? 'Los Buenos completaron 3 misiones exitosas.'
          : 'Los Impostores sabotearon 3 misiones.';

      mountEl.innerHTML = `
        ${renderTracker(st)}
        <div class="card center">
          <div style="font-size:3.6rem; margin-bottom:8px;">${goodWon ? '🏆' : '🗡️'}</div>
          <h2 style="font-size:2rem;">${goodWon ? '¡Ganan los Buenos!' : '¡Ganan los Impostores!'}</h2>
          <p class="muted">${reasonText}</p>
          ${st.isHost ? `
            <button id="amp-back-lobby" class="btn btn-primary btn-block" style="margin-top:18px;">
              Volver a la sala para jugar otra
            </button>
          ` : `<p class="muted small" style="margin-top:14px;">Esperando a que el host reinicie la sala...</p>`}
        </div>

        <div class="card card-compact">
          <h3>Roles de la partida</h3>
          <div class="player-list">
            ${st.players.map(p => `
              <div class="player-item">
                <span class="player-name">${esc(p.name)}</span>
                <span class="badge ${p.role === 'evil' ? 'badge-mafia' : 'badge-villager'}">
                  ${p.role === 'evil' ? '🗡️ Impostor' : '🛡️ Bueno'}
                </span>
              </div>
            `).join('')}
          </div>
        </div>
      `;
      const bl = document.getElementById('amp-back-lobby');
      if (bl) bl.addEventListener('click', () => send({ type: 'back_to_lobby' }));
    }
  }

  window.AvalonMP = {
    mount(el) {
      mountEl = el;
      connect();
      render();
    },
    unmount() {
      stopTimer();
      setConnBadge('', '');
      mountEl = null;
    }
  };
})();
