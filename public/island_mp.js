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
  let activeChatTargetId = null;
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
    sessionStorage.removeItem('island_mp_code');
    sessionStorage.removeItem('island_mp_player_id');
  }

  function saveSession(code, playerId) {
    sessionStorage.setItem('island_mp_code', code);
    sessionStorage.setItem('island_mp_player_id', playerId);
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
      const savedCode = sessionStorage.getItem('island_mp_code');
      const savedPid = sessionStorage.getItem('island_mp_player_id');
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
        gameState = msg.state;
        lanUrls = msg.state.lanUrls || lanUrls;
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
    const key = `${st.phase}_${st.round}_${st.dayInfo ? st.dayInfo.dayRound : ''}_${st.finalInfo ? st.finalInfo.revealedVotes.length : 0}`;
    if (key === lastPhaseKey) return;
    lastPhaseKey = key;

    if (st.phase === 'night') window.MafiaAudio.night();
    else if (st.phase === 'day') window.MafiaAudio.dawn();
    else if (st.phase === 'day_result') window.MafiaAudio.elim();
    else if (st.phase === 'verdict_reveal') {
      if (st.finalInfo && st.finalInfo.revealedVotes.length > 0) window.MafiaAudio.clue();
    } else if (st.phase === 'game_over') window.MafiaAudio.win();
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function startTimer(endsAt, elementId) {
    stopTimer();
    if (!endsAt) return;
    const update = () => {
      const el = document.getElementById(elementId);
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

  function setBodyTheme() {
    document.body.classList.remove('theme-night', 'theme-day');
    if (!gameState) return;
    if (gameState.phase === 'night') document.body.classList.add('theme-night');
    else if (['day', 'day_result', 'final_vote', 'verdict_reveal'].includes(gameState.phase)) {
      document.body.classList.add('theme-day');
    }
  }

  function render() {
    if (!mountEl) return;
    stopTimer();
    setBodyTheme();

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

    // Create / Join
    if (!gameState) {
      const savedName = localStorage.getItem('island_mp_name') || '';
      mountEl.innerHTML = `
        <div class="phase-banner island">
          <div>
            <h2 style="margin:0;">🏝️ The Island — Multijugador</h2>
            <p class="muted small">Cada jugador entra desde su dispositivo con código de 4 caracteres.</p>
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <h3>Crear sala nueva</h3>
            <form id="imp-create-form">
              <div class="field">
                <label for="imp-create-name">Tu nombre</label>
                <input type="text" id="imp-create-name" value="${esc(savedName)}" placeholder="Ej: Leo" maxlength="20" required />
              </div>
              <button type="submit" class="btn btn-island btn-block">Crear sala</button>
            </form>
          </div>

          <div class="card">
            <h3>Unirse a una sala</h3>
            <form id="imp-join-form">
              <div class="field">
                <label for="imp-join-name">Tu nombre</label>
                <input type="text" id="imp-join-name" value="${esc(savedName)}" placeholder="Ej: Sofi" maxlength="20" required />
              </div>
              <div class="field">
                <label for="imp-join-code">Código de sala (4 caracteres)</label>
                <input type="text" id="imp-join-code" placeholder="Ej: A7K2" maxlength="4" style="text-transform:uppercase; letter-spacing:0.2em; font-weight:800;" required />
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

      document.getElementById('imp-create-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = document.getElementById('imp-create-name').value.trim();
        if (!name) return;
        localStorage.setItem('island_mp_name', name);
        window.MafiaAudio.click();
        send({ type: 'create_room', game: 'island', name });
      });

      document.getElementById('imp-join-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = document.getElementById('imp-join-name').value.trim();
        const code = document.getElementById('imp-join-code').value.trim().toUpperCase();
        if (!name || code.length !== 4) {
          window.MafiaUI.toast('Ingresá tu nombre y el código de 4 caracteres.');
          return;
        }
        localStorage.setItem('island_mp_name', name);
        window.MafiaAudio.click();
        send({ type: 'join_room', game: 'island', name, code });
      });
      return;
    }

    const st = gameState;

    // LOBBY
    if (st.phase === 'lobby') {
      const n = st.players.length;
      const s = st.settings;
      mountEl.innerHTML = `
        <div class="room-code-box island-box">
          <div class="muted small" style="margin-bottom:4px;">CÓDIGO DE SALA — THE ISLAND</div>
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
            <button id="imp-leave" class="btn btn-ghost btn-sm">Salir</button>
          </div>
          <div class="player-list">
            ${st.players.map(p => `
              <div class="player-item">
                <span class="player-name">
                  ${esc(p.name)}
                  ${p.isHost ? '<span class="badge badge-detective">Host</span>' : ''}
                  ${p.id === st.meId ? '<span class="badge">Vos</span>' : ''}
                  ${!p.connected ? '<span class="badge badge-mafia">Desconectado</span>' : ''}
                </span>
                ${st.isHost && !p.isHost
                  ? `<button class="btn btn-ghost btn-sm" data-imp-kick="${p.id}">Quitar</button>`
                  : ''}
              </div>
            `).join('')}
          </div>
        </div>

        <div class="card">
          <h3>Configuración de la partida</h3>
          ${st.isHost ? `
            <div class="toggle-row">
              <div>
                <div class="toggle-label">Tiempo de susurros (Noche)</div>
              </div>
              <select id="imp-opt-night" style="width:auto; min-width:130px;">
                <option value="30" ${s.nightSeconds === 30 ? 'selected' : ''}>30 segundos</option>
                <option value="60" ${s.nightSeconds === 60 ? 'selected' : ''}>60 segundos</option>
                <option value="90" ${s.nightSeconds === 90 ? 'selected' : ''}>90 segundos</option>
                <option value="120" ${s.nightSeconds === 120 ? 'selected' : ''}>2 minutos</option>
                <option value="180" ${s.nightSeconds === 180 ? 'selected' : ''}>3 minutos</option>
                <option value="0" ${s.nightSeconds === 0 ? 'selected' : ''}>Manual (host)</option>
              </select>
            </div>

            <div class="toggle-row">
              <div>
                <div class="toggle-label">Temporizador de debate (Día)</div>
              </div>
              <select id="imp-opt-day" style="width:auto; min-width:130px;">
                <option value="0" ${s.daySeconds === 0 ? 'selected' : ''}>Sin límite</option>
                <option value="60" ${s.daySeconds === 60 ? 'selected' : ''}>1 minuto</option>
                <option value="120" ${s.daySeconds === 120 ? 'selected' : ''}>2 minutos</option>
                <option value="180" ${s.daySeconds === 180 ? 'selected' : ''}>3 minutos</option>
                <option value="300" ${s.daySeconds === 300 ? 'selected' : ''}>5 minutos</option>
              </select>
            </div>

            <div class="toggle-row">
              <div>
                <div class="toggle-label">Revelar quién votó a quién</div>
                <div class="toggle-sub">Al cerrar cada votación de día.</div>
              </div>
              <label class="switch">
                <input type="checkbox" id="imp-opt-reveal" ${s.revealDayVotes ? 'checked' : ''} />
                <span class="slider"></span>
              </label>
            </div>

            <button id="imp-start" class="btn btn-primary btn-block" style="margin-top:12px;" ${n < 3 ? 'disabled' : ''}>
              ${n < 3 ? `Faltan ${3 - n} jugador(es) para empezar` : 'Iniciar en la isla 🏝️'}
            </button>
          ` : `
            <p class="muted small">
              • Susurros de noche: <strong>${s.nightSeconds === 0 ? 'Manual' : `${s.nightSeconds}s`}</strong><br/>
              • Debate de día: <strong>${s.daySeconds === 0 ? 'Sin límite' : `${s.daySeconds}s`}</strong><br/>
              • Revelar votos de día: <strong>${s.revealDayVotes ? 'Sí' : 'No'}</strong>
            </p>
            <p class="muted small center" style="margin-top:12px;">Esperando a que el host inicie la partida...</p>
          `}
        </div>
      `;

      document.getElementById('imp-leave').addEventListener('click', () => {
        send({ type: 'leave_room' });
        clearSession();
        gameState = null;
        render();
      });

      if (st.isHost) {
        const pushSettings = (patch) => send({ type: 'update_settings', settings: { ...s, ...patch } });
        mountEl.querySelectorAll('[data-imp-kick]').forEach(btn => {
          btn.addEventListener('click', () => send({ type: 'kick_player', targetId: btn.getAttribute('data-imp-kick') }));
        });
        document.getElementById('imp-opt-night').addEventListener('change', (e) => pushSettings({ nightSeconds: Number(e.target.value) }));
        document.getElementById('imp-opt-day').addEventListener('change', (e) => pushSettings({ daySeconds: Number(e.target.value) }));
        document.getElementById('imp-opt-reveal').addEventListener('change', (e) => pushSettings({ revealDayVotes: e.target.checked }));
        document.getElementById('imp-start').addEventListener('click', () => send({ type: 'start_game' }));
      }
      return;
    }

    // NIGHT — WHISPERS
    if (st.phase === 'night') {
      if (st.meAlive) {
        const others = st.players.filter(p => p.alive && p.id !== st.meId);
        if (!activeChatTargetId || !others.some(o => o.id === activeChatTargetId)) {
          activeChatTargetId = others[0] ? others[0].id : null;
        }
        const activeOther = others.find(o => o.id === activeChatTargetId);
        const messages = activeChatTargetId ? (st.myWhispers[activeChatTargetId] || []) : [];

        mountEl.innerHTML = `
          <div class="phase-banner night">
            <div>
              <h2 style="margin:0;">🌙 Noche ${st.round} — Susurros privados (1 a 1)</h2>
              <p class="muted small">Elegí un jugador para hablar en secreto. Nadie más puede leerlo.</p>
            </div>
            ${st.nightEndsAt ? `<div id="imp-night-timer" class="timer-display">--:--</div>` : `<span class="badge">Manual</span>`}
          </div>

          <div class="card">
            <div class="whisper-tabs">
              ${others.map(o => {
                const count = (st.myWhispers[o.id] || []).length;
                return `
                  <button class="whisper-tab ${o.id === activeChatTargetId ? 'active' : ''}" data-imp-chat="${o.id}">
                    ${esc(o.name)} ${count > 0 ? `<span class="vote-pill">${count}</span>` : ''}
                  </button>
                `;
              }).join('')}
            </div>

            ${activeOther ? `
              <div class="chat-box" id="imp-chat-box">
                ${messages.length === 0 ? `
                  <p class="muted small center" style="margin:auto;">Todavía no hay susurros con ${esc(activeOther.name)}.</p>
                ` : messages.map(m => `
                  <div class="chat-msg ${m.fromId === st.meId ? 'mine' : 'theirs'}">
                    <div class="chat-author">${esc(m.fromName)}</div>
                    <div>${esc(m.text)}</div>
                  </div>
                `).join('')}
              </div>

              <form id="imp-whisper-form" class="input-inline" style="margin-top:10px;">
                <input type="text" id="imp-whisper-input" placeholder="Susurrale a ${esc(activeOther.name)}..." maxlength="240" autocomplete="off" />
                <button type="submit" class="btn btn-island">Enviar</button>
              </form>
            ` : `<p class="muted">No hay otros jugadores disponibles.</p>`}

            ${st.isHost ? `
              <button id="imp-end-night" class="btn btn-ghost btn-block" style="margin-top:14px;">
                Terminar noche y pasar al Día ☀️
              </button>
            ` : ''}
          </div>
        `;

        const box = document.getElementById('imp-chat-box');
        if (box) box.scrollTop = box.scrollHeight;

        mountEl.querySelectorAll('[data-imp-chat]').forEach(btn => {
          btn.addEventListener('click', () => {
            activeChatTargetId = btn.getAttribute('data-imp-chat');
            render();
          });
        });

        const wf = document.getElementById('imp-whisper-form');
        if (wf) {
          wf.addEventListener('submit', (e) => {
            e.preventDefault();
            const inp = document.getElementById('imp-whisper-input');
            const text = inp.value.trim();
            if (!text || !activeChatTargetId) return;
            inp.value = '';
            send({ type: 'island_whisper', targetId: activeChatTargetId, text });
          });
        }
      } else {
        // Dead player chat
        const msgs = st.myDeadChat || [];
        mountEl.innerHTML = `
          <div class="phase-banner night">
            <div>
              <h2 style="margin:0;">👻 Noche ${st.round} — Chat de eliminados</h2>
              <p class="muted small">Solo los eliminados pueden leer este chat. No ves susurros de los vivos.</p>
            </div>
            ${st.nightEndsAt ? `<div id="imp-night-timer" class="timer-display">--:--</div>` : ''}
          </div>

          <div class="card">
            <div class="chat-box" id="imp-chat-box">
              ${msgs.length === 0 ? `
                <p class="muted small center" style="margin:auto;">Nadie habló todavía en el chat de eliminados.</p>
              ` : msgs.map(m => `
                <div class="chat-msg ${m.fromId === st.meId ? 'mine' : 'theirs'}">
                  <div class="chat-author">${esc(m.fromName)}</div>
                  <div>${esc(m.text)}</div>
                </div>
              `).join('')}
            </div>

            <form id="imp-whisper-form" class="input-inline" style="margin-top:10px;">
              <input type="text" id="imp-whisper-input" placeholder="Escribir a los eliminados..." maxlength="240" autocomplete="off" />
              <button type="submit" class="btn btn-secondary">Enviar</button>
            </form>

            ${st.isHost ? `
              <button id="imp-end-night" class="btn btn-ghost btn-block" style="margin-top:14px;">
                Terminar noche y pasar al Día ☀️
              </button>
            ` : ''}
          </div>
        `;
        const box = document.getElementById('imp-chat-box');
        if (box) box.scrollTop = box.scrollHeight;
        document.getElementById('imp-whisper-form').addEventListener('submit', (e) => {
          e.preventDefault();
          const inp = document.getElementById('imp-whisper-input');
          const text = inp.value.trim();
          if (!text) return;
          inp.value = '';
          send({ type: 'island_whisper', text });
        });
      }

      const endBtn = document.getElementById('imp-end-night');
      if (endBtn) endBtn.addEventListener('click', () => send({ type: 'island_end_night' }));
      startTimer(st.nightEndsAt, 'imp-night-timer');
      return;
    }

    // DAY — MANDATORY VOTE (with 2nd round revote on tie)
    if (st.phase === 'day') {
      const di = st.dayInfo;
      const isRevote = di.dayRound === 2;
      mountEl.innerHTML = `
        <div class="phase-banner day">
          <div>
            <h2 style="margin:0;">${isRevote ? '🔄 Segunda vuelta' : `☀️ Día ${st.round}`} — Votación obligatoria</h2>
            <p class="muted small">Votaron: <strong>${di.votedCount} / ${di.totalVoters}</strong> · No se puede saltar.</p>
          </div>
          ${di.endsAt ? `<div id="imp-day-timer" class="timer-display">--:--</div>` : `<span class="badge">Sin límite</span>`}
        </div>

        ${isRevote && st.dayReport && st.dayReport.tiedNames ? `
          <div class="announcement warn">
            Hubo empate entre <strong>${st.dayReport.tiedNames.map(esc).join(', ')}</strong>. ¡Voten de nuevo! Si empatan otra vez, se decide al azar.
          </div>
        ` : ''}

        <div class="card">
          ${st.meAlive ? `
            <h3>Elegí a quién eliminar</h3>
            <div class="target-grid">
              ${di.targets.map(t => `
                <button class="target-btn ${di.myVote === t.id ? 'selected' : ''}" data-imp-dvote="${t.id}">
                  <span>${esc(t.name)} ${t.id === st.meId ? '(Vos)' : ''}</span>
                </button>
              `).join('')}
            </div>
            ${di.myVote ? `<p class="muted small center" style="margin-top:10px;">Voto registrado. Podés cambiarlo hasta que voten todos.</p>` : ''}
          ` : `
            <div class="announcement">
              <p class="muted">Estás eliminado. Esperando el resultado de la votación.</p>
            </div>
          `}

          ${st.isHost ? `
            <button id="imp-close-day" class="btn btn-ghost btn-block" style="margin-top:14px;">
              Cerrar votación ahora
            </button>
          ` : ''}
        </div>
      `;

      mountEl.querySelectorAll('[data-imp-dvote]').forEach(btn => {
        btn.addEventListener('click', () => {
          window.MafiaAudio.click();
          send({ type: 'island_day_vote', targetId: btn.getAttribute('data-imp-dvote') });
        });
      });
      const closeBtn = document.getElementById('imp-close-day');
      if (closeBtn) closeBtn.addEventListener('click', () => send({ type: 'island_close_day_votes' }));
      startTimer(di.endsAt, 'imp-day-timer');
      return;
    }

    // DAY RESULT
    if (st.phase === 'day_result') {
      const dr = st.dayReport;
      mountEl.innerHTML = `
        <div class="phase-banner day">
          <h2 style="margin:0;">⚖️ Resultado del Día ${st.round}</h2>
        </div>

        <div class="card">
          <div class="announcement danger">
            <div style="font-size:2.2rem; margin-bottom:6px;">${dr.reason === 'random' ? '🎲' : '🔨'}</div>
            <h3>${esc(dr.eliminated.name)} fue eliminado${dr.reason === 'random' ? ' al azar' : ''}</h3>
          </div>

          ${dr.tallies && dr.tallies.length > 0 ? `
            <div class="player-list" style="margin-top:12px;">
              ${dr.tallies.map(t => `
                <div class="player-item">
                  <span>${esc(t.name)}</span>
                  <span class="badge">${t.count} voto${t.count === 1 ? '' : 's'}</span>
                </div>
              `).join('')}
            </div>
          ` : ''}

          ${dr.votes && dr.votes.length > 0 ? `
            <div class="divider"></div>
            <h3 class="small muted">Quién votó a quién</h3>
            <div class="player-list">
              ${dr.votes.map(v => `
                <div class="player-item">
                  <span>${esc(v.voterName)}</span>
                  <span class="badge badge-island">→ ${esc(v.targetName)}</span>
                </div>
              `).join('')}
            </div>
          ` : ''}

          ${st.isHost ? `
            <button id="imp-next-night" class="btn btn-primary btn-block" style="margin-top:16px;">
              Comenzar Noche ${st.round + 1} 🌙
            </button>
          ` : `<p class="muted small center" style="margin-top:14px;">Esperando a que el host inicie la noche...</p>`}
        </div>
      `;
      const nn = document.getElementById('imp-next-night');
      if (nn) nn.addEventListener('click', () => send({ type: 'island_next_night' }));
      return;
    }

    // FINAL VOTE (DEAD JURY)
    if (st.phase === 'final_vote') {
      const fi = st.finalInfo;
      mountEl.innerHTML = `
        <div class="phase-banner island">
          <div>
            <h2 style="margin:0;">⚖️ Final en la Isla</h2>
            <p class="muted small">Solo quedan 2 sobrevivientes. Los eliminados votan al ganador.</p>
          </div>
          <span class="badge">${fi.votedCount} / ${fi.jurorCount} votaron</span>
        </div>

        <div class="card">
          ${fi.isJuror ? `
            <h3 class="center">Como jurado eliminado, ¿quién merece ganar?</h3>
            <div class="target-grid" style="grid-template-columns:repeat(2, 1fr);">
              ${fi.finalists.map(f => `
                <button class="target-btn ${fi.myVote === f.id ? 'selected' : ''}" data-imp-jv="${f.id}">
                  <span style="font-size:1.15rem;">👑 ${esc(f.name)}</span>
                </button>
              `).join('')}
            </div>
            ${fi.myVote ? `<p class="muted small center" style="margin-top:10px;">Voto registrado. Esperando al resto del jurado...</p>` : ''}
          ` : `
            <div class="announcement safe">
              <div style="font-size:2.4rem; margin-bottom:6px;">🔥</div>
              <h3>¡Sos finalista!</h3>
              <p class="muted">Los jugadores eliminados están decidiendo quién gana entre <strong>${fi.finalists.map(f => esc(f.name)).join(' y ')}</strong>.</p>
            </div>
          `}

          ${st.isHost ? `
            <button id="imp-close-jury" class="btn btn-ghost btn-block" style="margin-top:14px;">
              Cerrar votación del jurado y revelar
            </button>
          ` : ''}
        </div>
      `;

      mountEl.querySelectorAll('[data-imp-jv]').forEach(btn => {
        btn.addEventListener('click', () => {
          window.MafiaAudio.click();
          send({ type: 'island_jury_vote', targetId: btn.getAttribute('data-imp-jv') });
        });
      });
      const cj = document.getElementById('imp-close-jury');
      if (cj) cj.addEventListener('click', () => send({ type: 'island_close_jury_votes' }));
      return;
    }

    // VERDICT REVEAL & GAME OVER
    if (st.phase === 'verdict_reveal' || st.phase === 'game_over') {
      const fi = st.finalInfo;
      const done = fi.allRevealed || st.phase === 'game_over';

      mountEl.innerHTML = `
        <div class="phase-banner island">
          <h2 style="margin:0;">📜 Veredicto Final (${fi.revealedVotes.length} / ${fi.totalVerdictVotes})</h2>
        </div>

        <div class="card">
          ${fi.revealedVotes.length === 0 ? `
            <p class="muted center" style="padding:18px 0;">Esperando para revelar el primer voto del jurado...</p>
          ` : `
            <div class="player-list">
              ${fi.revealedVotes.map((v, i) => `
                <div class="player-item">
                  <span><strong>Voto ${i + 1}:</strong> ${esc(v.jurorName)}</span>
                  <span class="badge badge-island">Vota a ${esc(v.choiceName)}</span>
                </div>
              `).join('')}
            </div>
          `}

          ${!done ? (st.isHost ? `
            <button id="imp-reveal-next" class="btn btn-island btn-block" style="margin-top:16px;">
              Revelar siguiente voto (${fi.revealedVotes.length + 1}/${fi.totalVerdictVotes})
            </button>
          ` : `<p class="muted small center" style="margin-top:14px;">Esperando a que el host revele el siguiente voto...</p>`) : `
            <div class="announcement safe" style="margin-top:18px; padding:24px;">
              <div style="font-size:3.5rem; margin-bottom:8px;">👑</div>
              <h2 style="font-size:1.9rem;">¡Gana ${esc(st.winner.name)}!</h2>
              ${st.winner.wasTie ? `<p class="badge badge-warn" style="margin-top:6px;">🎲 Empate en el jurado — decidido al azar</p>` : ''}
              <div class="roles-summary" style="justify-content:center; margin-top:12px;">
                ${st.winner.finalCounts.map(c => `<span class="badge">${esc(c.name)}: ${c.count} voto${c.count === 1 ? '' : 's'}</span>`).join('')}
              </div>
            </div>

            ${st.isHost ? `
              <button id="imp-back-lobby" class="btn btn-primary btn-block" style="margin-top:16px;">
                Volver a la sala para jugar otra
              </button>
            ` : `<p class="muted small center" style="margin-top:14px;">Esperando a que el host reinicie la sala...</p>`}
          `}
        </div>
      `;

      const rn = document.getElementById('imp-reveal-next');
      if (rn) rn.addEventListener('click', () => send({ type: 'island_reveal_next' }));
      const bl = document.getElementById('imp-back-lobby');
      if (bl) bl.addEventListener('click', () => send({ type: 'back_to_lobby' }));
    }
  }

  window.IslandMP = {
    mount(el) {
      mountEl = el;
      connect();
      render();
    },
    unmount() {
      stopTimer();
      document.body.classList.remove('theme-night', 'theme-day');
      setConnBadge('', '');
      mountEl = null;
    }
  };
})();
