(function () {
  const ROLE_META = {
    mafia:       { label: 'Mafia',       emoji: '🔪', cls: 'mafia',     desc: 'De noche elegís en equipo a quién eliminar.' },
    detective:   { label: 'Detective',   emoji: '🕵️', cls: 'detective', desc: 'De noche investigás a alguien para saber si es Mafia o no.' },
    doctor:      { label: 'Doctor',      emoji: '🩺', cls: 'doctor',    desc: 'De noche protegés a una persona para salvarla.' },
    villager:    { label: 'Villager',    emoji: '🏘️', cls: 'villager',  desc: 'Debatís de día para descubrir y eliminar a la Mafia.' },
    tough_guy:   { label: 'Tipo Duro',   emoji: '🛡️', cls: 'villager',  desc: 'Sobrevivís 1 noche si te ataca la Mafia (escudo).' },
    jester:      { label: 'Bufón',       emoji: '🤡', cls: 'detective', desc: 'Si morís durante la partida, ganás con el bando ganador.' },
    gangster:    { label: 'Gangster',    emoji: '🕶️', cls: 'mafia',     desc: 'Sos Mafia, pero al Detective le figurás como bueno.' },
    corruptible: { label: 'Sobornable',  emoji: '💼', cls: 'villager',  desc: 'Si te ataca la Mafia, pasás a ser Mafia en vez de morir.' },
    brothers:    { label: 'Hermanos',    emoji: '🤝', cls: 'villager',  desc: 'Conocés a tu hermano; sobreviven juntos 1 ataque de la Mafia.' },
    chemist:     { label: 'Químico',     emoji: '🧪', cls: 'doctor',    desc: 'Tenés 1 Antídoto (no se gasta si no atacaron) y 1 Veneno.' },
    mayor:       { label: 'Alcalde',     emoji: '🎖️', cls: 'detective', desc: 'Podés revelar tu rol de día y tu voto vale ×2.' },
    saboteur:    { label: 'Saboteador',  emoji: '⚡', cls: 'mafia',     desc: 'Sos Mafia: 1 vez por partida anulás la protección del Doctor.' },
    celebrity:   { label: 'Celebridad',  emoji: '🎤', cls: 'detective', desc: 'Si morís, no se realiza votación durante ese día.' },
    diplomat:    { label: 'Diplomático', emoji: '🕊️', cls: 'villager',  desc: 'Sobrevivís a 1 votación de día revelando tu rol.' },
    reviver:     { label: 'Reanimador',  emoji: '🚑', cls: 'doctor',    desc: 'Revivís a un jugador muerto 1 vez por partida.' },
    assassin:    { label: 'Asesino',     emoji: '🎯', cls: 'mafia',     desc: 'Podés matar a cualquiera de noche 1 vez por partida.' },
    reporter:    { label: 'Reportero',   emoji: '📰', cls: 'detective', desc: 'Elegís a alguien de noche y revelás su rol exacto al amanecer.' }
  };

  const OPTIONAL_ROLES = [
    { key: 'tough_guy',   desc: 'Escudo de 1 uso contra la Mafia.' },
    { key: 'jester',      desc: 'Si muere, gana con el ganador.' },
    { key: 'gangster',    desc: 'Mafia invisible para el Detective.' },
    { key: 'corruptible', desc: 'Atacado por Mafia → se vuelve Mafia.' },
    { key: 'brothers',    desc: 'Se conocen; escudo compartido de 1 uso.' },
    { key: 'chemist',     desc: '1 Antídoto + 1 Veneno.' },
    { key: 'mayor',       desc: 'Se revela de día → voto ×2.' },
    { key: 'saboteur',    desc: 'Mafia: bloquea al Doctor 1 vez.' },
    { key: 'celebrity',   desc: 'Si muere, no se vota ese día.' },
    { key: 'diplomat',    desc: 'Sobrevive 1 votación revelando rol.' },
    { key: 'reviver',     desc: 'Revive a 1 muerto (1 uso).' },
    { key: 'assassin',    desc: 'Mata a 1 jugador de noche (1 uso).' },
    { key: 'reporter',    desc: 'Revela un rol exacto (1 uso).' }
  ];

  function esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  let mountEl = null;
  let ws = null;
  let gameState = null;
  let lanUrls = [];
  let timerInterval = null;
  let lastPhaseKey = '';
  let lastTickSecond = null;

  const math = { q: null, answer: 0, score: 0, streak: 0, feedback: '', feedbackOk: true };
  function genMathQuestion() {
    const ops = ['+', '-', '×'];
    const op = ops[Math.floor(Math.random() * ops.length)];
    let a, b, ans;
    if (op === '+') { a = Math.floor(Math.random() * 40) + 5; b = Math.floor(Math.random() * 40) + 5; ans = a + b; }
    else if (op === '-') { a = Math.floor(Math.random() * 40) + 15; b = Math.floor(Math.random() * (a - 1)) + 1; ans = a - b; }
    else { a = Math.floor(Math.random() * 11) + 2; b = Math.floor(Math.random() * 11) + 2; ans = a * b; }
    math.q = `${a} ${op} ${b} = ?`; math.answer = ans;
  }
  genMathQuestion();

  function setConnBadge(text, cls) {
    const el = document.getElementById('connection-badge');
    if (!el) return;
    if (!text) { el.classList.add('hidden'); return; }
    el.className = `badge ${cls || ''}`;
    el.textContent = text;
  }
  function clearSession() { sessionStorage.removeItem('mafia_mp_code'); sessionStorage.removeItem('mafia_mp_player_id'); }
  function saveSession(code, pid) { sessionStorage.setItem('mafia_mp_code', code); sessionStorage.setItem('mafia_mp_player_id', pid); }
  function send(msg) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    else window.MafiaUI.toast('Sin conexión con el servidor.');
  }

  function connect() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    if (location.protocol === 'file:') { setConnBadge('Sin servidor', 'badge-mafia'); render(); return; }
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws`);
    setConnBadge('Conectando...', 'badge-warn');

    ws.onopen = () => {
      setConnBadge('En línea', 'badge-ok');
      const sc = sessionStorage.getItem('mafia_mp_code');
      const sp = sessionStorage.getItem('mafia_mp_player_id');
      if (sc && sp) send({ type: 'reconnect', code: sc, playerId: sp });
      render();
    };
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch (_) { return; }
      if (msg.type === 'welcome') { lanUrls = msg.lanUrls || []; render(); }
      else if (msg.type === 'joined') { saveSession(msg.roomCode, msg.playerId); gameState = msg.state; lanUrls = msg.state.lanUrls || lanUrls; handlePhaseAudio(gameState); render(); }
      else if (msg.type === 'state') { gameState = msg.state; lanUrls = msg.state.lanUrls || lanUrls; handlePhaseAudio(gameState); render(); }
      else if (msg.type === 'error') window.MafiaUI.toast(msg.message || 'Error');
      else if (msg.type === 'kicked') { clearSession(); gameState = null; window.MafiaUI.toast('Fuiste expulsado de la sala.'); render(); }
      else if (msg.type === 'reconnect_failed') { clearSession(); gameState = null; render(); }
    };
    ws.onclose = () => { setConnBadge('Desconectado', 'badge-mafia'); ws = null; };
  }

  function handlePhaseAudio(st) {
    const key = `${st.phase}_${st.round}_${st.nightInfo ? st.nightInfo.step : ''}`;
    if (key === lastPhaseKey) return;
    lastPhaseKey = key;
    if (st.phase === 'night') window.MafiaAudio.night();
    else if (st.phase === 'dawn') { if (st.dawnReport && st.dawnReport.killed) window.MafiaAudio.elim(); else window.MafiaAudio.dawn(); }
    else if (st.phase === 'day_result') { if (st.dayReport && st.dayReport.eliminated) window.MafiaAudio.elim(); else window.MafiaAudio.click(); }
    else if (st.phase === 'game_over') window.MafiaAudio.win();
  }

  function stopTimer() { if (timerInterval) { clearInterval(timerInterval); timerInterval = null; } }
  function startTimerIfNeeded() {
    stopTimer();
    if (!gameState || gameState.phase !== 'day' || !gameState.dayInfo || !gameState.dayInfo.endsAt) return;
    const update = () => {
      const el = document.getElementById('mp-timer');
      if (!el || !gameState || !gameState.dayInfo || !gameState.dayInfo.endsAt) return;
      const secs = Math.max(0, Math.ceil((gameState.dayInfo.endsAt - Date.now()) / 1000));
      el.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      el.classList.toggle('urgent', secs <= 10 && secs > 0);
      if (secs <= 5 && secs > 0 && lastTickSecond !== secs) { lastTickSecond = secs; window.MafiaAudio.tick(); }
    };
    update();
    timerInterval = setInterval(update, 300);
  }

  function setBodyTheme() {
    document.body.classList.remove('theme-night', 'theme-day');
    if (!gameState) return;
    if (gameState.phase === 'night') document.body.classList.add('theme-night');
    else if (['dawn', 'day', 'day_result'].includes(gameState.phase)) document.body.classList.add('theme-day');
  }

  function renderMathWidget() {
    return `
      <div class="math-box">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
          <span class="badge">🧮 Mini-juego de espera</span>
          <span class="badge badge-ok">Aciertos: ${math.score} · Racha: ${math.streak}</span>
        </div>
        <div class="math-question">${esc(math.q)}</div>
        <form id="mp-math-form" class="input-inline" style="max-width:280px; margin:0 auto;">
          <input type="number" id="mp-math-input" placeholder="Resultado" inputmode="numeric" autocomplete="off" />
          <button type="submit" class="btn btn-secondary">OK</button>
        </form>
        <div class="math-feedback ${math.feedback ? (math.feedbackOk ? 'ok' : 'err') : ''}">${esc(math.feedback)}</div>
      </div>
    `;
  }

  function bindMathWidget() {
    const form = document.getElementById('mp-math-form');
    if (!form) return;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('mp-math-input');
      if (input.value.trim() === '') return;
      if (Number(input.value) === math.answer) {
        math.score += 1; math.streak += 1; math.feedback = '¡Correcto!'; math.feedbackOk = true; window.MafiaAudio.correct();
      } else {
        math.streak = 0; math.feedback = `Era ${math.answer}. Probá con la siguiente.`; math.feedbackOk = false; window.MafiaAudio.wrong();
      }
      genMathQuestion(); render();
      const next = document.getElementById('mp-math-input'); if (next) next.focus();
    });
  }

  function render() {
    if (!mountEl) return;
    stopTimer();
    setBodyTheme();

    if (location.protocol === 'file:') {
      mountEl.innerHTML = `<div class="card center"><h2>Se requiere Node.js</h2><p class="muted">Ejecutá <code>npm start</code> y entrá a <code>http://localhost:3000</code>.</p></div>`;
      return;
    }

    if (!gameState) {
      const savedName = localStorage.getItem('mafia_mp_name') || '';
      mountEl.innerHTML = `
        <div class="phase-banner"><div><h2 style="margin:0;">📱 Mafia — Multijugador</h2><p class="muted small">Código de 4 caracteres.</p></div></div>
        <div class="grid-2">
          <div class="card"><h3>Crear una sala nueva</h3><form id="mp-create-form"><div class="field"><label for="mp-create-name">Tu nombre</label><input type="text" id="mp-create-name" value="${esc(savedName)}" maxlength="20" required /></div><button type="submit" class="btn btn-primary btn-block">Crear sala</button></form></div>
          <div class="card"><h3>Unirse a una sala</h3><form id="mp-join-form"><div class="field"><label for="mp-join-name">Tu nombre</label><input type="text" id="mp-join-name" value="${esc(savedName)}" maxlength="20" required /></div><div class="field"><label for="mp-join-code">Código</label><input type="text" id="mp-join-code" maxlength="4" style="text-transform:uppercase; letter-spacing:0.2em; font-weight:800;" required /></div><button type="submit" class="btn btn-secondary btn-block">Unirse</button></form></div>
        </div>
        ${lanUrls.length > 0 ? `<div class="card card-compact center" style="margin-top:16px;"><div style="font-weight:800;">${lanUrls.map(u => `<code>${esc(u)}</code>`).join(' · ')}</div></div>` : ''}
      `;
      document.getElementById('mp-create-form').addEventListener('submit', (e) => {
        e.preventDefault(); const name = document.getElementById('mp-create-name').value.trim(); if (!name) return;
        localStorage.setItem('mafia_mp_name', name); send({ type: 'create_room', game: 'mafia', name });
      });
      document.getElementById('mp-join-form').addEventListener('submit', (e) => {
        e.preventDefault(); const name = document.getElementById('mp-join-name').value.trim(); const code = document.getElementById('mp-join-code').value.trim().toUpperCase();
        if (!name || code.length !== 4) { window.MafiaUI.toast('Ingresá nombre y código de 4 caracteres.'); return; }
        localStorage.setItem('mafia_mp_name', name); send({ type: 'join_room', game: 'mafia', name, code });
      });
      return;
    }

    const st = gameState;
    const myMeta = st.myRole ? (ROLE_META[st.myRole] || ROLE_META.villager) : null;

    if (st.phase === 'lobby') {
      const n = st.players.length;
      const auto = st.autoRoles;
      const s = st.settings;
      const opts = s.optionalRoles || {};
      const optTotal = Object.values(opts).reduce((a, b) => a + (Number(b) || 0), 0);
      const base = s.roleMode === 'auto' ? auto : s.manualRoles;
      const remV = Math.max(0, n - base.mafia - base.detective - base.doctor - optTotal);

      mountEl.innerHTML = `
        <div class="room-code-box">
          <div class="muted small">CÓDIGO DE SALA</div>
          <div class="room-code">${esc(st.code)}</div>
          ${st.lanUrls && st.lanUrls.length > 0 ? `<div class="muted small" style="margin-top:6px;">Entren a <strong>${esc(st.lanUrls[0])}</strong></div>` : ''}
        </div>

        <div class="card">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <h3 style="margin:0;">Jugadores (${n})</h3>
            <button id="mp-leave-btn" class="btn btn-ghost btn-sm">Salir</button>
          </div>
          <div class="player-list">
            ${st.players.map(p => `
              <div class="player-item">
                <span class="player-name">${esc(p.name)} ${p.isHost ? '<span class="badge badge-detective">Host</span>' : ''} ${p.id === st.meId ? '<span class="badge">Vos</span>' : ''} ${!p.connected ? '<span class="badge badge-mafia">Desconectado</span>' : ''}</span>
                ${st.isHost && !p.isHost ? `<button class="btn btn-ghost btn-sm" data-mp-kick="${p.id}">Quitar</button>` : ''}
              </div>
            `).join('')}
          </div>
        </div>

        <div class="card">
          <h3>Configuración</h3>
          ${st.isHost ? `
            <div class="segmented">
              <button id="mp-mode-auto" class="${s.roleMode === 'auto' ? 'active' : ''}">Automático</button>
              <button id="mp-mode-manual" class="${s.roleMode === 'manual' ? 'active' : ''}">Manual</button>
            </div>
            ${s.roleMode === 'auto' ? `
              <div class="roles-summary">
                <span class="badge badge-mafia">🔪 ${auto.mafia} Mafia</span>
                <span class="badge badge-detective">🕵️ ${auto.detective} Detective</span>
                <span class="badge badge-doctor">🩺 ${auto.doctor} Doctor</span>
                <span class="badge badge-villager">🏘️ ${remV} Villager</span>
              </div>
            ` : `
              <div class="counter-row"><span><strong>🔪 Mafia</strong></span><div class="counter-controls"><button class="counter-btn" data-mp-dec="mafia">−</button><span class="counter-val">${s.manualRoles.mafia}</span><button class="counter-btn" data-mp-inc="mafia">+</button></div></div>
              <div class="counter-row"><span><strong>🕵️ Detective</strong></span><div class="counter-controls"><button class="counter-btn" data-mp-dec="detective">−</button><span class="counter-val">${s.manualRoles.detective}</span><button class="counter-btn" data-mp-inc="detective">+</button></div></div>
              <div class="counter-row"><span><strong>🩺 Doctor</strong></span><div class="counter-controls"><button class="counter-btn" data-mp-dec="doctor">−</button><span class="counter-val">${s.manualRoles.doctor}</span><button class="counter-btn" data-mp-inc="doctor">+</button></div></div>
              <p class="muted small">Villagers restantes: <strong>${remV}</strong></p>
            `}

            <details style="margin:12px 0;" ${optTotal > 0 ? 'open' : ''}>
              <summary style="cursor:pointer; font-weight:700; padding:6px 0;">⚙️ Roles opcionales (${optTotal} activos)</summary>
              <div style="margin-top:8px;">
                ${OPTIONAL_ROLES.map(r => {
                  const rm = ROLE_META[r.key];
                  return `
                    <div class="counter-row">
                      <div style="padding-right:8px;"><strong>${rm.emoji} ${rm.label}</strong><div class="muted" style="font-size:0.76rem;">${r.desc}</div></div>
                      <div class="counter-controls">
                        <button class="counter-btn" data-mpo-dec="${r.key}">−</button>
                        <span class="counter-val">${opts[r.key] || 0}</span>
                        <button class="counter-btn" data-mpo-inc="${r.key}">+</button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </details>

            <div class="divider"></div>
            <div class="toggle-row"><div><div class="toggle-label">No salvar 2 noches seguidas</div></div><label class="switch"><input type="checkbox" id="mp-opt-consecutive" ${s.doctorNoConsecutive ? 'checked' : ''} /><span class="slider"></span></label></div>
            <div class="toggle-row"><div><div class="toggle-label">Auto-salvación (por Doctor)</div></div><select id="mp-opt-selfsave" style="width:auto; min-width:120px;"><option value="0" ${s.doctorSelfSaveLimit === 0 ? 'selected' : ''}>0</option><option value="1" ${s.doctorSelfSaveLimit === 1 ? 'selected' : ''}>1 vez</option><option value="2" ${s.doctorSelfSaveLimit === 2 ? 'selected' : ''}>2 veces</option><option value="3" ${s.doctorSelfSaveLimit === 3 ? 'selected' : ''}>3 veces</option><option value="-1" ${s.doctorSelfSaveLimit === -1 ? 'selected' : ''}>Ilimitado</option></select></div>
            <div class="toggle-row"><div><div class="toggle-label">Revelar rol al morir</div></div><label class="switch"><input type="checkbox" id="mp-opt-reveal" ${s.revealRoleOnDeath ? 'checked' : ''} /><span class="slider"></span></label></div>
            <div class="toggle-row"><div><div class="toggle-label">Temporizador de debate (Día)</div></div><select id="mp-opt-timer" style="width:auto; min-width:120px;"><option value="0" ${s.debateSeconds === 0 ? 'selected' : ''}>Sin límite</option><option value="60" ${s.debateSeconds === 60 ? 'selected' : ''}>1 min</option><option value="120" ${s.debateSeconds === 120 ? 'selected' : ''}>2 min</option><option value="180" ${s.debateSeconds === 180 ? 'selected' : ''}>3 min</option><option value="300" ${s.debateSeconds === 300 ? 'selected' : ''}>5 min</option></select></div>

            <button id="mp-start-btn" class="btn btn-primary btn-block" style="margin-top:12px;" ${n < 4 ? 'disabled' : ''}>${n < 4 ? `Faltan ${4 - n} jugador(es)` : 'Iniciar partida'}</button>
          ` : `
            <p class="muted small">Roles opcionales activos: <strong>${optTotal}</strong><br/>Esperando a que el host inicie...</p>
          `}
        </div>
      `;

      document.getElementById('mp-leave-btn').addEventListener('click', () => { send({ type: 'leave_room' }); clearSession(); gameState = null; render(); });
      if (st.isHost) {
        const pushSettings = (patch) => send({ type: 'update_settings', settings: { ...s, ...patch } });
        mountEl.querySelectorAll('[data-mp-kick]').forEach(btn => btn.addEventListener('click', () => send({ type: 'kick_player', targetId: btn.getAttribute('data-mp-kick') })));
        document.getElementById('mp-mode-auto').addEventListener('click', () => pushSettings({ roleMode: 'auto' }));
        document.getElementById('mp-mode-manual').addEventListener('click', () => pushSettings({ roleMode: 'manual' }));
        mountEl.querySelectorAll('[data-mp-inc]').forEach(b => b.addEventListener('click', () => { const r = b.getAttribute('data-mp-inc'); pushSettings({ manualRoles: { ...s.manualRoles, [r]: s.manualRoles[r] + 1 } }); }));
        mountEl.querySelectorAll('[data-mp-dec]').forEach(b => b.addEventListener('click', () => { const r = b.getAttribute('data-mp-dec'); pushSettings({ manualRoles: { ...s.manualRoles, [r]: Math.max(r === 'mafia' ? 1 : 0, s.manualRoles[r] - 1) } }); }));
        mountEl.querySelectorAll('[data-mpo-inc]').forEach(b => b.addEventListener('click', () => { const k = b.getAttribute('data-mpo-inc'); pushSettings({ optionalRoles: { ...opts, [k]: (opts[k] || 0) + 1 } }); }));
        mountEl.querySelectorAll('[data-mpo-dec]').forEach(b => b.addEventListener('click', () => { const k = b.getAttribute('data-mpo-dec'); pushSettings({ optionalRoles: { ...opts, [k]: Math.max(0, (opts[k] || 0) - 1) } }); }));
        document.getElementById('mp-opt-consecutive').addEventListener('change', (e) => pushSettings({ doctorNoConsecutive: e.target.checked }));
        document.getElementById('mp-opt-selfsave').addEventListener('change', (e) => pushSettings({ doctorSelfSaveLimit: Number(e.target.value) }));
        document.getElementById('mp-opt-reveal').addEventListener('change', (e) => pushSettings({ revealRoleOnDeath: e.target.checked }));
        document.getElementById('mp-opt-timer').addEventListener('change', (e) => pushSettings({ debateSeconds: Number(e.target.value) }));
        document.getElementById('mp-start-btn').addEventListener('click', () => send({ type: 'start_game' }));
      }
      return;
    }

    if (st.phase === 'role_reveal') {
      const me = st.players.find(p => p.id === st.meId);
      const readyCount = st.players.filter(p => p.ready).length;
      mountEl.innerHTML = `
        <div class="role-card ${myMeta.cls}">
          <span class="role-emoji">${myMeta.emoji}</span>
          <div class="muted small">TU ROL SECRETO ES</div>
          <div class="role-title">${myMeta.label}</div>
          <p class="muted" style="margin-top:8px;">${myMeta.desc}</p>
          ${st.teammates && st.teammates.length > 0 ? `
            <div style="margin-top:16px;"><div class="small muted">Tus compañeros:</div><div class="roles-summary" style="justify-content:center;">${st.teammates.map(t => `<span class="badge badge-${myMeta.cls}">${esc(t.name)}</span>`).join('')}</div></div>
          ` : ''}
        </div>
        <div class="card center">
          <p class="muted small">Listos: <strong>${readyCount} / ${st.players.length}</strong></p>
          <button id="mp-role-ready" class="btn btn-primary btn-block" style="margin-top:10px;" ${me && me.ready ? 'disabled' : ''}>${me && me.ready ? 'Esperando a los demás...' : 'Entendido, estoy listo'}</button>
          ${st.isHost ? `<button id="mp-force-night" class="btn btn-ghost btn-sm" style="margin-top:10px;">Iniciar Noche 1</button>` : ''}
        </div>
      `;
      document.getElementById('mp-role-ready').addEventListener('click', () => { window.MafiaAudio.click(); send({ type: 'role_ready' }); });
      const fn = document.getElementById('mp-force-night'); if (fn) fn.addEventListener('click', () => send({ type: 'force_start_night' }));
      return;
    }

    if (st.phase === 'night') {
      const ni = st.nightInfo;
      if (ni && ni.isActiveRole) {
        const rm = ROLE_META[ni.step];
        if (ni.step === 'chemist' && ni.chemistState) {
          const cs = ni.chemistState;
          mountEl.innerHTML = `
            <div class="phase-banner doctor"><div><h2 style="margin:0;">🌙 Noche ${st.round} — 🧪 Químico</h2></div></div>
            <div class="card">
              ${!cs.antidoteUsed ? `
                <h3>Antídoto (solo se gasta si fue atacado)</h3>
                <div class="target-grid">${ni.targets.map(t => `<button class="target-btn ${cs.saveTarget === t.id ? 'selected role-doctor' : ''}" data-mpc-save="${t.id}"><span>${esc(t.name)}</span></button>`).join('')}</div>
                <div class="divider"></div>
              ` : `<p class="muted small">Antídoto ya gastado.</p>`}
              ${!cs.poisonUsed ? `
                <h3>Veneno (mata a 1 jugador, 1 uso)</h3>
                <div class="target-grid">${ni.targets.map(t => `<button class="target-btn ${cs.killTarget === t.id ? 'selected role-mafia' : ''}" data-mpc-kill="${t.id}"><span>${esc(t.name)}</span></button>`).join('')}</div>
              ` : `<p class="muted small">Veneno ya gastado.</p>`}
              <button id="mpc-done" class="btn btn-doctor btn-block" style="margin-top:16px;">Listo — terminar turno</button>
            </div>
          `;
          mountEl.querySelectorAll('[data-mpc-save]').forEach(b => b.addEventListener('click', () => send({ type: 'chemist_action', action: 'save', targetId: b.getAttribute('data-mpc-save') })));
          mountEl.querySelectorAll('[data-mpc-kill]').forEach(b => b.addEventListener('click', () => send({ type: 'chemist_action', action: 'kill', targetId: b.getAttribute('data-mpc-kill') })));
          document.getElementById('mpc-done').addEventListener('click', () => send({ type: 'chemist_action', action: 'done' }));
          return;
        }

        const canSkip = ['assassin', 'reviver', 'reporter'].includes(ni.step);
        mountEl.innerHTML = `
          <div class="phase-banner ${ni.step === 'mafia' || ni.step === 'assassin' ? 'mafia' : ni.step === 'detective' || ni.step === 'reporter' ? 'detective' : 'doctor'}">
            <div><h2 style="margin:0;">🌙 Noche ${st.round} — ${rm.emoji} ${rm.label}</h2></div>
            <span class="badge">${ni.votedCount}/${ni.totalVoters}</span>
          </div>
          <div class="card">
            <div class="target-grid">
              ${ni.targets.map(t => `
                <button class="target-btn ${ni.myVote === t.id ? 'selected' : ''}" data-mp-ntarget="${t.id}" ${t.blockedReason ? 'disabled' : ''}>
                  <span>${esc(t.name)} ${t.isSelf ? '(Vos)' : ''}</span>
                  ${t.votes > 0 ? `<span class="vote-pill">${t.votes}</span>` : ''}
                  ${t.blockedReason ? `<span class="blocked-reason">🚫 ${esc(t.blockedReason)}</span>` : ''}
                </button>
              `).join('')}
            </div>
            ${canSkip ? `<button id="mp-nskip" class="btn btn-ghost btn-block" style="margin-top:12px;">No usar poder esta noche</button>` : ''}
            ${ni.totalVoters > 1 ? `
              <div class="divider"></div>
              <div class="player-list">${ni.teamVotes.map(tv => `<div class="player-item"><span>${esc(tv.name)}</span><span class="badge">${tv.targetName ? esc(tv.targetName) : 'Pensando...'}</span></div>`).join('')}</div>
            ` : ''}
          </div>
        `;
        mountEl.querySelectorAll('[data-mp-ntarget]').forEach(btn => btn.addEventListener('click', () => { window.MafiaAudio.click(); send({ type: 'night_vote', targetId: btn.getAttribute('data-mp-ntarget') }); }));
        const nsk = document.getElementById('mp-nskip'); if (nsk) nsk.addEventListener('click', () => send({ type: 'night_vote', targetId: 'skip' }));
      } else {
        mountEl.innerHTML = `
          <div class="phase-banner night"><div><h2 style="margin:0;">🌙 Noche ${st.round} — La ciudad duerme...</h2><p class="muted small">${st.meAlive ? `Tu rol: <strong>${myMeta.emoji} ${myMeta.label}</strong>` : 'Fuiste eliminado.'}</p></div></div>
          <div class="card">${renderMathWidget()}</div>
        `;
        bindMathWidget();
      }
      return;
    }

    if (st.phase === 'dawn') {
      const dr = st.dawnReport;
      const list = dr.killedList || (dr.killed ? [dr.killed] : []);
      mountEl.innerHTML = `
        <div class="phase-banner day"><h2 style="margin:0;">🌅 Amanecer — Día ${st.round}</h2></div>
        <div class="card">
          ${list.length > 0 ? list.map(k => `<div class="announcement danger"><div style="font-size:2rem;">💀</div><h3>${esc(k.name)} murió esta noche</h3>${k.role ? `<p class="muted small">Rol: <strong>${ROLE_META[k.role].emoji} ${ROLE_META[k.role].label}</strong></p>` : ''}</div>`).join('') : `<div class="announcement safe"><div style="font-size:2rem;">✨</div><h3>Nadie murió esta noche</h3></div>`}
          ${dr.revivedName ? `<div class="announcement safe"><h3>🚑 ${esc(dr.revivedName)} fue revivido</h3></div>` : ''}
          ${dr.reporterReveal ? `<div class="announcement warn"><h3>📰 El Reportero reveló</h3><p><strong>${esc(dr.reporterReveal.name)}</strong> es <strong>${ROLE_META[dr.reporterReveal.role].emoji} ${ROLE_META[dr.reporterReveal.role].label}</strong></p></div>` : ''}
          ${dr.detectiveResult ? `<div class="announcement ${dr.detectiveResult.isMafia ? 'danger' : 'warn'}"><h3>🕵️ Detective</h3><p><strong>${esc(dr.detectiveResult.targetName)}</strong> ${dr.detectiveResult.isMafia ? '<span class="badge badge-mafia">ES MAFIA</span>' : '<span class="badge badge-ok">NO ES MAFIA</span>'}</p></div>` : `<p class="muted small center">Sin reporte del Detective.</p>`}
          ${dr.celebrityDied ? `<div class="announcement warn"><h3>🎤 Murió la Celebridad — Hoy NO se vota</h3></div>` : ''}

          ${st.isHost ? (dr.celebrityDied
            ? `<button id="mp-skip-day" class="btn btn-primary btn-block" style="margin-top:16px;">Pasar a Noche ${st.round + 1} 🌙</button>`
            : `<button id="mp-start-day" class="btn btn-secondary btn-block" style="margin-top:16px;">Iniciar debate y votación ☀️</button>`)
            : `<p class="muted small center" style="margin-top:14px;">Esperando al host...</p>`}
        </div>
      `;
      const btn = document.getElementById('mp-start-day'); if (btn) btn.addEventListener('click', () => send({ type: 'start_day' }));
      const sd = document.getElementById('mp-skip-day'); if (sd) sd.addEventListener('click', () => send({ type: 'skip_day_to_night' }));
      return;
    }

    if (st.phase === 'day') {
      const di = st.dayInfo;
      mountEl.innerHTML = `
        <div class="phase-banner day">
          <div><h2 style="margin:0;">☀️ Debate y Votación — Día ${st.round}</h2><p class="muted small">Votaron: <strong>${di.votedCount} / ${di.totalVoters}</strong></p></div>
          ${di.endsAt ? `<div id="mp-timer" class="timer-display">--:--</div>` : `<span class="badge">Sin límite</span>`}
        </div>
        <div class="card">
          ${di.canMayorReveal ? `<button id="mp-mayor-rev" class="btn btn-detective btn-block" style="margin-bottom:14px;">🎖️ Revelar mi rol de Alcalde (mi voto vale ×2)</button>` : ''}
          ${st.meAlive ? `
            <h3>Votá en secreto</h3>
            <div class="target-grid">
              ${di.targets.map(t => `<button class="target-btn ${di.myVote === t.id ? 'selected' : ''}" data-mp-dvote="${t.id}"><span>${esc(t.name)} ${t.id === st.meId ? '(Vos)' : ''}</span></button>`).join('')}
              <button class="target-btn ${di.myVote === 'skip' ? 'selected' : ''}" data-mp-dvote="skip"><span>⏭️ Saltar voto</span></button>
            </div>
          ` : `<div class="announcement"><p class="muted">Estás eliminado.</p></div>`}
          ${st.isHost ? `<button id="mp-close-votes" class="btn btn-ghost btn-block" style="margin-top:14px;">Cerrar votación ahora</button>` : ''}
        </div>
      `;
      const mr = document.getElementById('mp-mayor-rev'); if (mr) mr.addEventListener('click', () => send({ type: 'mayor_reveal' }));
      mountEl.querySelectorAll('[data-mp-dvote]').forEach(btn => btn.addEventListener('click', () => { window.MafiaAudio.click(); send({ type: 'day_vote', targetId: btn.getAttribute('data-mp-dvote') }); }));
      const cb = document.getElementById('mp-close-votes'); if (cb) cb.addEventListener('click', () => send({ type: 'close_day_votes' }));
      startTimerIfNeeded();
      return;
    }

    if (st.phase === 'day_result') {
      const { reason, eliminated, diplomatSaved, tallies } = st.dayReport;
      mountEl.innerHTML = `
        <div class="phase-banner day"><h2 style="margin:0;">⚖️ Resultado del Día ${st.round}</h2></div>
        <div class="card">
          ${diplomatSaved ? `<div class="announcement safe"><div style="font-size:2rem;">🕊️</div><h3>${esc(diplomatSaved.name)} usó su inmunidad de Diplomático</h3></div>`
            : eliminated ? `<div class="announcement danger"><div style="font-size:2rem;">🔨</div><h3>El pueblo eliminó a ${esc(eliminated.name)}</h3>${eliminated.role ? `<p class="muted small">Rol: <strong>${ROLE_META[eliminated.role].emoji} ${ROLE_META[eliminated.role].label}</strong></p>` : ''}</div>`
            : `<div class="announcement safe"><div style="font-size:2rem;">🤝</div><h3>${reason === 'tie' ? 'Hubo empate — nadie murió' : 'Se saltó la votación'}</h3></div>`}
          ${tallies && tallies.length > 0 ? `<div class="player-list" style="margin-top:12px;">${tallies.map(t => `<div class="player-item"><span>${esc(t.name)}</span><span class="badge">${t.count}</span></div>`).join('')}</div>` : ''}
          ${st.isHost ? `<button id="mp-next-night" class="btn btn-primary btn-block" style="margin-top:16px;">Comenzar Noche ${st.round + 1} 🌙</button>` : `<p class="muted small center" style="margin-top:14px;">Esperando al host...</p>`}
        </div>
      `;
      const nn = document.getElementById('mp-next-night'); if (nn) nn.addEventListener('click', () => send({ type: 'force_start_night' }));
      return;
    }

    if (st.phase === 'game_over') {
      const mafiaWon = st.winner === 'mafia';
      mountEl.innerHTML = `
        <div class="card center">
          <div style="font-size:3.8rem;">${mafiaWon ? '🔪' : '🏆'}</div>
          <h2 style="font-size:2rem;">${mafiaWon ? '¡Gana la Mafia!' : '¡Gana el Pueblo!'}</h2>
          ${st.jesterWinners && st.jesterWinners.length > 0 ? `<p class="badge badge-detective" style="margin-top:8px;">🤡 ¡También gana el Bufón: ${st.jesterWinners.map(esc).join(', ')}!</p>` : ''}
          ${st.isHost ? `<button id="mp-back-lobby" class="btn btn-primary btn-block" style="margin-top:18px;">Volver a la sala</button>` : `<p class="muted small" style="margin-top:14px;">Esperando al host...</p>`}
        </div>
        <div class="card card-compact">
          <h3>Roles de la partida</h3>
          <div class="player-list">${st.players.map(p => { const rm = p.role ? (ROLE_META[p.role] || ROLE_META.villager) : null; return `<div class="player-item ${p.alive ? '' : 'dead'}"><span class="player-name">${esc(p.name)}</span>${rm ? `<span class="badge badge-${rm.cls}">${rm.emoji} ${rm.label}</span>` : ''}</div>`; }).join('')}</div>
        </div>
      `;
      const bl = document.getElementById('mp-back-lobby'); if (bl) bl.addEventListener('click', () => send({ type: 'back_to_lobby' }));
    }
  }

  window.MafiaMP = {
    mount(el) { mountEl = el; connect(); render(); },
    unmount() { stopTimer(); document.body.classList.remove('theme-night', 'theme-day'); setConnBadge('', ''); mountEl = null; }
  };
})();
