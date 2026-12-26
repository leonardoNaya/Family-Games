(function () {
  function randomId() {
    const buf = new Uint8Array(6);
    crypto.getRandomValues(buf);
    return Array.from(buf, b => b.toString(16).padStart(2, '0')).join('');
  }
  function randomInt(max) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % max;
  }
  const ROLE_META = {
    mafia:       { label: 'Mafia',       emoji: '🔪', cls: 'mafia' },
    detective:   { label: 'Detective',   emoji: '🕵️', cls: 'detective' },
    doctor:      { label: 'Doctor',      emoji: '🩺', cls: 'doctor' },
    villager:    { label: 'Villager',    emoji: '🏘️', cls: 'villager' },
    tough_guy:   { label: 'Tipo Duro',   emoji: '🛡️', cls: 'villager' },
    jester:      { label: 'Bufón',       emoji: '🤡', cls: 'detective' },
    gangster:    { label: 'Gangster',    emoji: '🕶️', cls: 'mafia' },
    corruptible: { label: 'Sobornable',  emoji: '💼', cls: 'villager' },
    brothers:    { label: 'Hermanos',    emoji: '🤝', cls: 'villager' },
    chemist:     { label: 'Químico',     emoji: '🧪', cls: 'doctor' },
    mayor:       { label: 'Alcalde',     emoji: '🎖️', cls: 'detective' },
    saboteur:    { label: 'Saboteador',  emoji: '⚡', cls: 'mafia' },
    celebrity:   { label: 'Celebridad',  emoji: '🎤', cls: 'detective' },
    diplomat:    { label: 'Diplomático', emoji: '🕊️', cls: 'villager' },
    reviver:     { label: 'Reanimador',  emoji: '🚑', cls: 'doctor' },
    assassin:    { label: 'Asesino',     emoji: '🎯', cls: 'mafia' },
    reporter:    { label: 'Reportero',   emoji: '📰', cls: 'detective' }
  };

  const OPTIONAL_ROLES = [
    { key: 'tough_guy',   desc: 'Sobrevive 1 ataque de la Mafia (escudo).' },
    { key: 'jester',      desc: 'Si muere en la partida, gana con el bando ganador.' },
    { key: 'gangster',    desc: 'Es Mafia, pero al Detective le figura como bueno.' },
    { key: 'corruptible', desc: 'Si lo ataca la Mafia, se convierte en Mafia en vez de morir.' },
    { key: 'brothers',    desc: 'Se conocen; sobreviven juntos 1 ataque de la Mafia.' },
    { key: 'chemist',     desc: '1 Antídoto (no se gasta si no hubo ataque) y 1 Veneno.' },
    { key: 'mayor',       desc: 'Puede revelarse de día y su voto vale ×2.' },
    { key: 'saboteur',    desc: 'Mafia: bloquea al Doctor 1 vez si atacan al protegido.' },
    { key: 'celebrity',   desc: 'Si muere, no se vota durante ese día.' },
    { key: 'diplomat',    desc: 'Sobrevive a 1 votación de día revelando su rol.' },
    { key: 'reviver',     desc: 'Revive a un jugador muerto 1 vez por partida.' },
    { key: 'assassin',    desc: 'Mata a cualquiera por la noche 1 vez por partida.' },
    { key: 'reporter',    desc: 'Elige a alguien de noche y revela su rol exacto al amanecer.' }
  ];

  function isMafiaTeam(role) {
    return role === 'mafia' || role === 'gangster' || role === 'saboteur';
  }

  function makeEmptyOptional() {
    const out = {};
    for (const r of OPTIONAL_ROLES) out[r.key] = 0;
    return out;
  }

  function calcAutoRoles(count) {
    const n = Math.max(4, count);
    const mafia = Math.floor((n - 3) / 4) + 1;
    const detective = n <= 10 ? 1 : Math.floor((n - 3) / 4);
    const doctor = n <= 10 ? 1 : Math.floor((n - 3) / 4);
    const villager = Math.max(0, n - mafia - detective - doctor);
    return { mafia, detective, doctor, villager };
  }

  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function loadSavedNames() {
    try {
      const raw = JSON.parse(localStorage.getItem('mafia_gm_names') || '[]');
      return Array.isArray(raw) ? raw.filter(Boolean).slice(0, 50) : [];
    } catch (_) {
      return [];
    }
  }

  function saveNames(list) {
    try {
      localStorage.setItem('mafia_gm_names', JSON.stringify(list));
    } catch (_) {}
  }

  const state = {
    phase: 'setup',
    names: loadSavedNames(),
    roleMode: 'auto',
    manualRoles: { mafia: 1, detective: 1, doctor: 1 },
    optionalRoles: makeEmptyOptional(),
    doctorNoConsecutive: true,
    doctorSelfSaveLimit: 1,
    revealRoleOnDeath: false,
    showRolesSheet: true,

    round: 0,
    players: [],
    nightStep: 'mafia',
    nightSelected: null,
    chemistSaveSelected: null,
    chemistKillSelected: null,
    nightActions: {},
    lastDoctorSavedId: null,
    brothersShieldUsed: false,
    saboteurUsed: false,
    skipNextDayVote: false,
    dawnReport: null,
    daySelected: null,
    dayReport: null,
    winner: null,
    jesterWinners: []
  };

  let mountEl = null;

  function alivePlayers() {
    return state.players.filter(p => p.alive);
  }

  function aliveByRole(role) {
    if (role === 'mafia') return state.players.filter(p => p.alive && isMafiaTeam(p.role));
    return state.players.filter(p => p.alive && p.role === role);
  }

  function getPlayer(id) {
    return state.players.find(p => p.id === id) || null;
  }

  function checkWinner() {
    const alive = alivePlayers();
    const mafias = alive.filter(p => isMafiaTeam(p.role)).length;
    const others = alive.length - mafias;
    if (mafias === 0) return 'villagers';
    if (mafias >= others) return 'mafia';
    return null;
  }

  function getJesterWinners() {
    return state.players.filter(p => p.role === 'jester' && !p.alive).map(p => p.name);
  }

  function getDoctorBlockReason(target) {
    if (state.doctorNoConsecutive && state.lastDoctorSavedId === target.id) {
      return 'Protegido la noche anterior';
    }
    if (target.role === 'doctor' && state.doctorSelfSaveLimit >= 0 && target.selfSavesUsed >= state.doctorSelfSaveLimit) {
      return state.doctorSelfSaveLimit === 0
        ? 'Auto-salvación desactivada'
        : 'Límite de auto-salvación alcanzado';
    }
    return null;
  }

  function totalOptionalCount() {
    return Object.values(state.optionalRoles).reduce((a, b) => a + b, 0);
  }

  function startGame() {
    const n = state.names.length;
    if (n < 4) {
      window.MafiaUI.toast('Necesitás mínimo 4 jugadores.');
      return;
    }

    const base = state.roleMode === 'manual'
      ? { ...state.manualRoles }
      : calcAutoRoles(n);

    const optTotal = totalOptionalCount();
    const totalEvil = base.mafia + state.optionalRoles.gangster + state.optionalRoles.saboteur;

    if (totalEvil < 1) {
      window.MafiaUI.toast('Debe haber al menos 1 miembro de la Mafia.');
      return;
    }
    if (base.mafia + base.detective + base.doctor + optTotal > n) {
      window.MafiaUI.toast('La suma de roles (incluidos opcionales) supera la cantidad de jugadores.');
      return;
    }
    if (totalEvil >= n - totalEvil) {
      window.MafiaUI.toast('El equipo Mafia debe ser minoría al empezar.');
      return;
    }

    saveNames(state.names);

    const pool = [];
    for (let i = 0; i < base.mafia; i++) pool.push('mafia');
    for (let i = 0; i < base.detective; i++) pool.push('detective');
    for (let i = 0; i < base.doctor; i++) pool.push('doctor');
    for (const r of OPTIONAL_ROLES) {
      for (let i = 0; i < state.optionalRoles[r.key]; i++) pool.push(r.key);
    }
    while (pool.length < n) pool.push('villager');

    const shuffled = shuffle(pool);
    state.players = state.names.map((name, i) => ({
      id: `p_${i}_${randomId()}`,
      name,
      role: shuffled[i],
      alive: true,
      selfSavesUsed: 0,
      toughUsed: false,
      corrupted: false,
      antidoteUsed: false,
      poisonUsed: false,
      assassinUsed: false,
      reviverUsed: false,
      reporterUsed: false,
      diplomatUsed: false,
      mayorRevealed: false,
      diplomatRevealed: false
    }));

    state.round = 0;
    state.lastDoctorSavedId = null;
    state.brothersShieldUsed = false;
    state.saboteurUsed = false;
    state.skipNextDayVote = false;
    state.dawnReport = null;
    state.dayReport = null;
    state.winner = null;
    state.jesterWinners = [];
    state.showRolesSheet = true;
    state.phase = 'role_sheet';
    window.MafiaAudio.click();
    render();
  }

  function startNight() {
    state.round += 1;
    state.phase = 'night';
    state.nightActions = {
      mafiaTarget: null,
      detectiveTarget: null,
      doctorTarget: null,
      chemistSaveTarget: null,
      chemistKillTarget: null,
      assassinTarget: null,
      reviverTarget: null,
      reporterTarget: null
    };
    state.nightSelected = null;
    state.chemistSaveSelected = null;
    state.chemistKillSelected = null;
    state.dawnReport = null;
    state.dayReport = null;
    state.skipNextDayVote = false;
    window.MafiaAudio.night();
    advanceNightStep(null);
  }

  function isStepAvailable(role) {
    const active = aliveByRole(role);
    if (active.length === 0) return false;
    if (role === 'chemist') return active.some(p => !p.antidoteUsed || !p.poisonUsed);
    if (role === 'assassin') return active.some(p => !p.assassinUsed);
    if (role === 'reviver') return active.some(p => !p.reviverUsed) && state.players.some(p => !p.alive);
    if (role === 'reporter') return active.some(p => !p.reporterUsed);
    return true;
  }

  function advanceNightStep(prevStep) {
    const order = ['mafia', 'detective', 'doctor', 'chemist', 'assassin', 'reviver', 'reporter'];
    let idx = prevStep ? order.indexOf(prevStep) + 1 : 0;
    while (idx < order.length) {
      const role = order[idx];
      if (isStepAvailable(role)) {
        state.nightStep = role;
        state.nightSelected = null;
        render();
        return;
      }
      idx++;
    }
    resolveDawn();
  }

  function confirmNightStep(skip = false) {
    const step = state.nightStep;
    if (step === 'chemist') {
      state.nightActions.chemistSaveTarget = state.chemistSaveSelected || null;
      state.nightActions.chemistKillTarget = state.chemistKillSelected || null;
      if (state.chemistKillSelected) {
        aliveByRole('chemist').forEach(c => { c.poisonUsed = true; });
      }
      window.MafiaAudio.click();
      advanceNightStep(step);
      return;
    }

    if (skip) {
      window.MafiaAudio.click();
      advanceNightStep(step);
      return;
    }

    if (!state.nightSelected) return;
    const target = getPlayer(state.nightSelected);
    if (!target) return;

    if (step === 'mafia') {
      state.nightActions.mafiaTarget = target.id;
    } else if (step === 'detective') {
      state.nightActions.detectiveTarget = target.id;
    } else if (step === 'doctor') {
      const reason = getDoctorBlockReason(target);
      if (reason) {
        window.MafiaUI.toast(reason);
        return;
      }
      state.nightActions.doctorTarget = target.id;
      if (target.role === 'doctor') target.selfSavesUsed += 1;
    } else if (step === 'assassin') {
      state.nightActions.assassinTarget = target.id;
      aliveByRole('assassin').forEach(a => { a.assassinUsed = true; });
    } else if (step === 'reviver') {
      state.nightActions.reviverTarget = target.id;
      aliveByRole('reviver').forEach(r => { r.reviverUsed = true; });
    } else if (step === 'reporter') {
      state.nightActions.reporterTarget = target.id;
      aliveByRole('reporter').forEach(r => { r.reporterUsed = true; });
    }

    window.MafiaAudio.click();
    advanceNightStep(step);
  }

  function resolveDawn() {
    const {
      mafiaTarget, detectiveTarget, doctorTarget,
      chemistSaveTarget, chemistKillTarget,
      assassinTarget, reviverTarget, reporterTarget
    } = state.nightActions;

    state.lastDoctorSavedId = doctorTarget || null;

    let doctorBlocked = false;
    if (mafiaTarget && mafiaTarget === doctorTarget && !state.saboteurUsed) {
      if (state.players.some(p => p.alive && p.role === 'saboteur')) {
        doctorBlocked = true;
        state.saboteurUsed = true;
      }
    }

    const attacked = new Set();
    if (mafiaTarget) attacked.add(mafiaTarget);
    if (assassinTarget) attacked.add(assassinTarget);

    let chemistSavedId = null;
    if (chemistSaveTarget && attacked.has(chemistSaveTarget)) {
      chemistSavedId = chemistSaveTarget;
      aliveByRole('chemist').forEach(c => { c.antidoteUsed = true; });
    }

    const killedList = [];
    let celebrityDied = false;
    const notes = [];

    function tryKill(tid, source) {
      if (!tid) return;
      const t = getPlayer(tid);
      if (!t || !t.alive) return;
      if (chemistSavedId === tid) return;
      if (source === 'mafia' && doctorTarget === tid && !doctorBlocked) return;

      if (source === 'mafia' && t.role === 'corruptible' && !t.corrupted) {
        t.role = 'mafia';
        t.corrupted = true;
        notes.push(`(GM) ${t.name} era Sobornable y ahora es MAFIA.`);
        return;
      }
      if (source === 'mafia' && t.role === 'tough_guy' && !t.toughUsed) {
        t.toughUsed = true;
        notes.push(`(GM) ${t.name} (Tipo Duro) usó su escudo.`);
        return;
      }
      if (source === 'mafia' && t.role === 'brothers' && !state.brothersShieldUsed) {
        state.brothersShieldUsed = true;
        notes.push(`(GM) ${t.name} usó el escudo de Hermanos.`);
        return;
      }

      t.alive = false;
      if (t.role === 'celebrity') celebrityDied = true;
      killedList.push({
        name: t.name,
        role: state.revealRoleOnDeath ? t.role : null
      });
    }

    tryKill(mafiaTarget, 'mafia');
    tryKill(assassinTarget, 'assassin');
    tryKill(chemistKillTarget, 'chemist');

    let revivedName = null;
    if (reviverTarget) {
      const r = getPlayer(reviverTarget);
      if (r && !r.alive) {
        r.alive = true;
        revivedName = r.name;
      }
    }

    let reporterReveal = null;
    if (reporterTarget) {
      const rp = getPlayer(reporterTarget);
      if (rp) reporterReveal = { name: rp.name, role: rp.role };
    }

    if (doctorBlocked) notes.push('(GM) Saboteador bloqueó al Doctor esta noche.');

    const detectivesAlive = aliveByRole('detective').length;
    let detectiveResult = null;
    if (detectiveTarget && detectivesAlive > 0) {
      const inv = getPlayer(detectiveTarget);
      if (inv) {
        detectiveResult = {
          name: inv.name,
          isMafia: isMafiaTeam(inv.role) && inv.role !== 'gangster'
        };
      }
    }

    state.skipNextDayVote = celebrityDied;
    state.dawnReport = {
      killed: killedList[0] || null,
      killedList,
      revivedName,
      reporterReveal,
      celebrityDied,
      detectiveResult,
      gmNotes: notes
    };

    const winner = checkWinner();
    if (winner) {
      state.winner = winner;
      state.jesterWinners = getJesterWinners();
      state.phase = 'game_over';
      window.MafiaAudio.win();
    } else {
      state.phase = 'dawn';
      if (killedList.length > 0) window.MafiaAudio.elim();
      else window.MafiaAudio.dawn();
    }
    render();
  }

  function resolveDayAction(action) {
    let eliminated = null;
    let diplomatSaved = null;
    let reason = 'voted';

    if (action === 'skip') reason = 'skip';
    else if (action === 'tie') reason = 'tie';
    else {
      const target = getPlayer(action);
      if (!target || !target.alive) return;
      if (target.role === 'diplomat' && !target.diplomatUsed) {
        target.diplomatUsed = true;
        target.diplomatRevealed = true;
        diplomatSaved = target.name;
        reason = 'diplomat';
      } else {
        target.alive = false;
        eliminated = target;
      }
    }

    state.dayReport = {
      reason,
      diplomatSaved,
      eliminated: eliminated ? {
        name: eliminated.name,
        role: state.revealRoleOnDeath ? eliminated.role : null
      } : null
    };

    const winner = checkWinner();
    if (winner) {
      state.winner = winner;
      state.jesterWinners = getJesterWinners();
      state.phase = 'game_over';
      window.MafiaAudio.win();
    } else {
      state.phase = 'day_result';
      if (eliminated) window.MafiaAudio.elim();
      else window.MafiaAudio.click();
    }
    render();
  }

  function setBodyTheme() {
    document.body.classList.remove('theme-night', 'theme-day');
    if (state.phase === 'night') document.body.classList.add('theme-night');
    else if (['dawn', 'day', 'day_result'].includes(state.phase)) document.body.classList.add('theme-day');
  }

  function renderPlayersStatusCard() {
    const alive = alivePlayers();
    const mafiasAlive = alive.filter(p => isMafiaTeam(p.role)).length;
    const othersAlive = alive.length - mafiasAlive;
    return `
      <div class="card card-compact">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
          <h3 style="margin:0;">Jugadores (${alive.length} vivos)</h3>
          <div class="roles-summary" style="margin:0;">
            <span class="badge badge-mafia">🔪 ${mafiasAlive}</span>
            <span class="badge badge-villager">👥 ${othersAlive}</span>
          </div>
        </div>
        <div class="player-list">
          ${state.players.map(p => {
            const rm = ROLE_META[p.role];
            const showRole = state.phase === 'role_sheet' || state.phase === 'game_over' || (state.showRolesSheet && p.alive) || p.mayorRevealed || p.diplomatRevealed;
            return `
              <div class="player-item ${p.alive ? '' : 'dead'}">
                <span class="player-name">${esc(p.name)}
                  ${p.alive ? '' : '<span class="badge badge-dead">Muerto</span>'}
                  ${p.mayorRevealed ? '<span class="badge badge-detective">Alcalde ×2</span>' : ''}
                </span>
                <span>
                  ${(showRole || (!p.alive && state.revealRoleOnDeath))
                    ? `<span class="badge badge-${rm.cls}">${rm.emoji} ${rm.label}</span>`
                    : ''
                  }
                </span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function render() {
    if (!mountEl) return;
    setBodyTheme();

    if (state.phase === 'setup') {
      const n = state.names.length;
      const auto = calcAutoRoles(Math.max(4, n));
      const base = state.roleMode === 'auto' ? auto : state.manualRoles;
      const optTotal = totalOptionalCount();
      const remainingVillagers = Math.max(0, n - base.mafia - base.detective - base.doctor - optTotal);

      mountEl.innerHTML = `
        <div class="phase-banner">
          <div>
            <h2 style="margin:0;">🎙️ Mafia — Modo Game Master</h2>
            <p class="muted small">Vos narrás en persona y marcás las acciones desde este dispositivo.</p>
          </div>
          <span class="badge">${n} jugador${n === 1 ? '' : 'es'}</span>
        </div>

        <div class="card">
          <h3>1. Agregar jugadores (mínimo 4, sin máximo)</h3>
          <form id="gm-add-form" class="input-inline">
            <input type="text" id="gm-player-input" placeholder="Nombre del jugador..." maxlength="20" autocomplete="off" />
            <button type="submit" class="btn btn-secondary">Agregar</button>
          </form>

          ${state.names.length === 0 ? `
            <p class="muted small" style="margin-top:12px;">Agregá al menos 4 jugadores para empezar.</p>
          ` : `
            <div class="player-list" style="margin-top:12px;">
              ${state.names.map((name, idx) => `
                <div class="player-item">
                  <span class="player-name">${idx + 1}. ${esc(name)}</span>
                  <button class="btn btn-ghost btn-sm" data-gm-remove="${idx}">Quitar</button>
                </div>
              `).join('')}
            </div>
            <div class="btn-row" style="margin-top:10px;">
              <button class="btn btn-danger-outline btn-sm" id="gm-clear-names">Limpiar lista</button>
            </div>
          `}
        </div>

        <div class="card">
          <h3>2. Roles principales</h3>
          <div class="segmented">
            <button id="gm-mode-auto" class="${state.roleMode === 'auto' ? 'active' : ''}">Automático</button>
            <button id="gm-mode-manual" class="${state.roleMode === 'manual' ? 'active' : ''}">Manual</button>
          </div>

          ${state.roleMode === 'auto' ? `
            <div class="roles-summary">
              <span class="badge badge-mafia">🔪 ${auto.mafia} Mafia</span>
              <span class="badge badge-detective">🕵️ ${auto.detective} Detective</span>
              <span class="badge badge-doctor">🩺 ${auto.doctor} Doctor</span>
              <span class="badge badge-villager">🏘️ ${remainingVillagers} Villager</span>
            </div>
          ` : `
            <div class="counter-row"><span><strong>🔪 Mafia</strong></span><div class="counter-controls"><button class="counter-btn" data-role-dec="mafia">−</button><span class="counter-val">${state.manualRoles.mafia}</span><button class="counter-btn" data-role-inc="mafia">+</button></div></div>
            <div class="counter-row"><span><strong>🕵️ Detective</strong></span><div class="counter-controls"><button class="counter-btn" data-role-dec="detective">−</button><span class="counter-val">${state.manualRoles.detective}</span><button class="counter-btn" data-role-inc="detective">+</button></div></div>
            <div class="counter-row"><span><strong>🩺 Doctor</strong></span><div class="counter-controls"><button class="counter-btn" data-role-dec="doctor">−</button><span class="counter-val">${state.manualRoles.doctor}</span><button class="counter-btn" data-role-inc="doctor">+</button></div></div>
            <p class="muted small" style="margin-top:6px;">Villagers restantes: <strong>${remainingVillagers}</strong></p>
          `}

          <details style="margin-top:14px;" ${optTotal > 0 ? 'open' : ''}>
            <summary style="cursor:pointer; font-weight:700; padding:8px 0;">
              ⚙️ Roles opcionales (${optTotal} activos — no vienen por defecto)
            </summary>
            <div style="margin-top:8px;">
              ${OPTIONAL_ROLES.map(r => {
                const rm = ROLE_META[r.key];
                return `
                  <div class="counter-row">
                    <div style="padding-right:8px;">
                      <strong>${rm.emoji} ${rm.label}</strong>
                      <div class="muted" style="font-size:0.78rem;">${r.desc}</div>
                    </div>
                    <div class="counter-controls">
                      <button class="counter-btn" data-opt-dec="${r.key}">−</button>
                      <span class="counter-val">${state.optionalRoles[r.key]}</span>
                      <button class="counter-btn" data-opt-inc="${r.key}">+</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </details>
        </div>

        <div class="card">
          <h3>3. Reglas de la partida</h3>
          <div class="toggle-row">
            <div>
              <div class="toggle-label">No salvar a la misma persona 2 noches seguidas</div>
              <div class="toggle-sub">Aplica a todos (incluido el Doctor).</div>
            </div>
            <label class="switch"><input type="checkbox" id="gm-opt-consecutive" ${state.doctorNoConsecutive ? 'checked' : ''} /><span class="slider"></span></label>
          </div>

          <div class="toggle-row">
            <div><div class="toggle-label">Límite de auto-salvación (por Doctor)</div></div>
            <select id="gm-opt-selfsave" style="width:auto; min-width:140px;">
              <option value="0" ${state.doctorSelfSaveLimit === 0 ? 'selected' : ''}>0 (No puede)</option>
              <option value="1" ${state.doctorSelfSaveLimit === 1 ? 'selected' : ''}>1 vez</option>
              <option value="2" ${state.doctorSelfSaveLimit === 2 ? 'selected' : ''}>2 veces</option>
              <option value="3" ${state.doctorSelfSaveLimit === 3 ? 'selected' : ''}>3 veces</option>
              <option value="-1" ${state.doctorSelfSaveLimit === -1 ? 'selected' : ''}>Ilimitado</option>
            </select>
          </div>

          <div class="toggle-row">
            <div><div class="toggle-label">Revelar rol al morir</div></div>
            <label class="switch"><input type="checkbox" id="gm-opt-reveal" ${state.revealRoleOnDeath ? 'checked' : ''} /><span class="slider"></span></label>
          </div>

          <button id="gm-start" class="btn btn-primary btn-block" style="margin-top:12px;" ${n < 4 ? 'disabled' : ''}>
            Repartir roles y empezar
          </button>
        </div>
      `;

      document.getElementById('gm-add-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const input = document.getElementById('gm-player-input');
        const name = input.value.trim().replace(/\s+/g, ' ').slice(0, 20);
        if (!name) return;
        if (state.names.some(x => x.toLowerCase() === name.toLowerCase())) {
          window.MafiaUI.toast('Ese nombre ya está en la lista.');
          return;
        }
        state.names.push(name);
        saveNames(state.names);
        input.value = '';
        window.MafiaAudio.click();
        render();
        const nextInput = document.getElementById('gm-player-input');
        if (nextInput) nextInput.focus();
      });

      mountEl.querySelectorAll('[data-gm-remove]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.names.splice(Number(btn.getAttribute('data-gm-remove')), 1);
          saveNames(state.names);
          render();
        });
      });

      const clearBtn = document.getElementById('gm-clear-names');
      if (clearBtn) clearBtn.addEventListener('click', () => { state.names = []; saveNames(state.names); render(); });

      document.getElementById('gm-mode-auto').addEventListener('click', () => { state.roleMode = 'auto'; render(); });
      document.getElementById('gm-mode-manual').addEventListener('click', () => { state.roleMode = 'manual'; render(); });

      mountEl.querySelectorAll('[data-role-inc]').forEach(btn => {
        btn.addEventListener('click', () => { state.manualRoles[btn.getAttribute('data-role-inc')] += 1; render(); });
      });
      mountEl.querySelectorAll('[data-role-dec]').forEach(btn => {
        btn.addEventListener('click', () => {
          const r = btn.getAttribute('data-role-dec');
          state.manualRoles[r] = Math.max(r === 'mafia' ? 1 : 0, state.manualRoles[r] - 1);
          render();
        });
      });
      mountEl.querySelectorAll('[data-opt-inc]').forEach(btn => {
        btn.addEventListener('click', () => { state.optionalRoles[btn.getAttribute('data-opt-inc')] += 1; render(); });
      });
      mountEl.querySelectorAll('[data-opt-dec]').forEach(btn => {
        btn.addEventListener('click', () => {
          const k = btn.getAttribute('data-opt-dec');
          state.optionalRoles[k] = Math.max(0, state.optionalRoles[k] - 1);
          render();
        });
      });

      document.getElementById('gm-opt-consecutive').addEventListener('change', (e) => { state.doctorNoConsecutive = e.target.checked; });
      document.getElementById('gm-opt-selfsave').addEventListener('change', (e) => { state.doctorSelfSaveLimit = Number(e.target.value); });
      document.getElementById('gm-opt-reveal').addEventListener('change', (e) => { state.revealRoleOnDeath = e.target.checked; });
      document.getElementById('gm-start').addEventListener('click', startGame);
      return;
    }

    if (state.phase === 'role_sheet') {
      mountEl.innerHTML = `
        <div class="phase-banner">
          <div>
            <h2 style="margin:0;">🃏 Roles asignados (Vista del Game Master)</h2>
            <p class="muted small">Indicá en secreto a cada jugador su rol y sus compañeros (Mafia, Detective, Doctor, Hermanos).</p>
          </div>
          <button id="gm-toggle-sheet" class="btn btn-ghost btn-sm">${state.showRolesSheet ? 'Ocultar' : 'Mostrar'}</button>
        </div>

        ${state.showRolesSheet ? renderPlayersStatusCard() : ''}

        <div class="btn-row">
          <button id="gm-begin-night" class="btn btn-primary btn-block">Comenzar Noche 1 🌙</button>
          <button id="gm-back-setup" class="btn btn-ghost">Reconfigurar</button>
        </div>
      `;

      document.getElementById('gm-toggle-sheet').addEventListener('click', () => { state.showRolesSheet = !state.showRolesSheet; render(); });
      document.getElementById('gm-begin-night').addEventListener('click', startNight);
      document.getElementById('gm-back-setup').addEventListener('click', () => { state.phase = 'setup'; render(); });
      return;
    }

    if (state.phase === 'night') {
      const step = state.nightStep;
      const rm = ROLE_META[step];
      const activeTeam = aliveByRole(step).map(p => p.name);

      if (step === 'chemist') {
        const chem = aliveByRole('chemist')[0];
        const alive = alivePlayers();
        mountEl.innerHTML = `
          <div class="phase-banner doctor">
            <div>
              <h2 style="margin:0;">🌙 Noche ${state.round} — 🧪 Turno del Químico</h2>
              <p class="muted small">Actúa: <strong>${activeTeam.map(esc).join(', ')}</strong></p>
            </div>
          </div>
          <div class="card">
            ${!chem.antidoteUsed ? `
              <h3>Antídoto (solo se gasta si esa persona fue atacada)</h3>
              <div class="target-grid">
                ${alive.map(p => `<button class="target-btn ${state.chemistSaveSelected === p.id ? 'selected role-doctor' : ''}" data-csave="${p.id}"><span>${esc(p.name)}</span></button>`).join('')}
              </div>
              <div class="divider"></div>
            ` : `<p class="muted small">Antídoto ya consumido.</p>`}
            ${!chem.poisonUsed ? `
              <h3>Veneno (mata a cualquiera, 1 uso)</h3>
              <div class="target-grid">
                ${alive.map(p => `<button class="target-btn ${state.chemistKillSelected === p.id ? 'selected role-mafia' : ''}" data-ckill="${p.id}"><span>${esc(p.name)}</span></button>`).join('')}
              </div>
            ` : `<p class="muted small">Veneno ya consumido.</p>`}
            <button id="gm-chem-done" class="btn btn-doctor btn-block" style="margin-top:16px;">Confirmar Químico y continuar</button>
          </div>
        `;
        mountEl.querySelectorAll('[data-csave]').forEach(b => b.addEventListener('click', () => {
          const id = b.getAttribute('data-csave');
          state.chemistSaveSelected = state.chemistSaveSelected === id ? null : id;
          render();
        }));
        mountEl.querySelectorAll('[data-ckill]').forEach(b => b.addEventListener('click', () => {
          const id = b.getAttribute('data-ckill');
          state.chemistKillSelected = state.chemistKillSelected === id ? null : id;
          render();
        }));
        document.getElementById('gm-chem-done').addEventListener('click', () => confirmNightStep(false));
        return;
      }

      const listSource = step === 'reviver' ? state.players.filter(p => !p.alive) : alivePlayers();
      const canSkip = ['assassin', 'reviver', 'reporter'].includes(step);
      const promptMap = {
        mafia: '¿A quién mata la Mafia esta noche?',
        detective: '¿A quién investiga el Detective esta noche?',
        doctor: '¿A quién salva el Doctor esta noche?',
        assassin: '¿A quién mata el Asesino (1 vez por partida)?',
        reviver: '¿A quién revive el Reanimador (1 vez por partida)?',
        reporter: '¿A quién revela públicamente el Reportero (1 vez)?'
      };

      mountEl.innerHTML = `
        <div class="phase-banner ${step === 'mafia' || step === 'assassin' ? 'mafia' : step === 'detective' || step === 'reporter' ? 'detective' : 'doctor'}">
          <div>
            <h2 style="margin:0;">🌙 Noche ${state.round} — ${rm.emoji} ${rm.label}</h2>
            <p class="muted small">Actúan: <strong>${activeTeam.map(esc).join(', ')}</strong></p>
          </div>
        </div>

        <div class="card">
          <h3>${promptMap[step]}</h3>
          <div class="target-grid">
            ${listSource.map(p => {
              const blockedReason = step === 'doctor' ? getDoctorBlockReason(p) : null;
              return `
                <button class="target-btn ${state.nightSelected === p.id ? `selected role-${step === 'mafia' || step === 'assassin' ? 'mafia' : step === 'detective' || step === 'reporter' ? 'detective' : 'doctor'}` : ''}"
                        data-gm-target="${p.id}"
                        ${blockedReason ? 'disabled' : ''}>
                  <span>${esc(p.name)}</span>
                  ${blockedReason ? `<span class="blocked-reason">🚫 ${esc(blockedReason)}</span>` : ''}
                </button>
              `;
            }).join('')}
          </div>

          <div class="btn-row">
            <button id="gm-confirm-night" class="btn btn-primary btn-block" ${state.nightSelected ? '' : 'disabled'}>Confirmar y continuar</button>
            ${canSkip ? `<button id="gm-skip-night" class="btn btn-ghost btn-block">No usar poder esta noche</button>` : ''}
          </div>
        </div>
      `;

      mountEl.querySelectorAll('[data-gm-target]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.nightSelected = btn.getAttribute('data-gm-target');
          window.MafiaAudio.click();
          render();
        });
      });
      document.getElementById('gm-confirm-night').addEventListener('click', () => confirmNightStep(false));
      const sk = document.getElementById('gm-skip-night');
      if (sk) sk.addEventListener('click', () => confirmNightStep(true));
      return;
    }

    if (state.phase === 'dawn') {
      const dr = state.dawnReport;
      mountEl.innerHTML = `
        <div class="phase-banner day">
          <h2 style="margin:0;">🌅 Amanecer — Día ${state.round}</h2>
        </div>

        <div class="card">
          ${dr.killedList.length > 0 ? dr.killedList.map(k => `
            <div class="announcement danger">
              <div style="font-size:2rem; margin-bottom:6px;">💀</div>
              <h3>${esc(k.name)} murió esta noche</h3>
              ${k.role ? `<p class="muted small">Rol: <strong>${ROLE_META[k.role].emoji} ${ROLE_META[k.role].label}</strong></p>` : ''}
            </div>
          `).join('') : `
            <div class="announcement safe">
              <div style="font-size:2rem; margin-bottom:6px;">✨</div>
              <h3>Nadie murió esta noche</h3>
            </div>
          `}

          ${dr.revivedName ? `
            <div class="announcement safe"><h3>🚑 ${esc(dr.revivedName)} fue revivido</h3></div>
          ` : ''}

          ${dr.reporterReveal ? `
            <div class="announcement warn">
              <h3>📰 El Reportero reveló un rol</h3>
              <p><strong>${esc(dr.reporterReveal.name)}</strong> es <strong>${ROLE_META[dr.reporterReveal.role].emoji} ${ROLE_META[dr.reporterReveal.role].label}</strong></p>
            </div>
          ` : ''}

          ${dr.detectiveResult ? `
            <div class="announcement ${dr.detectiveResult.isMafia ? 'danger' : 'warn'}">
              <h3>🕵️ Resultado del Detective</h3>
              <p><strong>${esc(dr.detectiveResult.name)}</strong> ${dr.detectiveResult.isMafia ? '<span class="badge badge-mafia">ES MAFIA</span>' : '<span class="badge badge-ok">NO ES MAFIA</span>'}</p>
            </div>
          ` : `<p class="muted small center">Sin reporte del Detective esta noche.</p>`}

          ${dr.celebrityDied ? `
            <div class="announcement warn">
              <h3>🎤 Murió la Celebridad — Hoy NO se vota</h3>
            </div>
          ` : ''}

          ${dr.gmNotes.length > 0 ? `
            <div class="divider"></div>
            <p class="muted small">${dr.gmNotes.map(esc).join('<br/>')}</p>
          ` : ''}

          ${dr.celebrityDied ? `
            <button id="gm-skip-day" class="btn btn-primary btn-block" style="margin-top:16px;">Pasar directo a Noche ${state.round + 1} 🌙</button>
          ` : `
            <button id="gm-go-day" class="btn btn-secondary btn-block" style="margin-top:16px;">Pasar al Debate y Votación ☀️</button>
          `}
        </div>
      `;

      const gd = document.getElementById('gm-go-day');
      if (gd) gd.addEventListener('click', () => { state.phase = 'day'; state.daySelected = null; render(); });
      const sd = document.getElementById('gm-skip-day');
      if (sd) sd.addEventListener('click', startNight);
      return;
    }

    if (state.phase === 'day') {
      const alive = alivePlayers();
      const hiddenMayor = alive.find(p => p.role === 'mayor' && !p.mayorRevealed);
      mountEl.innerHTML = `
        <div class="phase-banner day">
          <div>
            <h2 style="margin:0;">☀️ Debate y Votación — Día ${state.round}</h2>
            <p class="muted small">Debatan en persona (sin temporizador).</p>
          </div>
          ${hiddenMayor ? `<button id="gm-mayor-rev" class="btn btn-detective btn-sm">🎖️ Revelar Alcalde</button>` : ''}
        </div>

        <div class="card">
          <h3>¿A quién elimina el pueblo hoy?</h3>
          <div class="target-grid">
            ${alive.map(p => `
              <button class="target-btn ${state.daySelected === p.id ? 'selected' : ''}" data-gm-vote="${p.id}">
                <span>${esc(p.name)}</span>
                ${p.mayorRevealed ? '<span class="badge badge-detective">Alcalde ×2</span>' : ''}
              </button>
            `).join('')}
          </div>

          <div class="btn-row">
            <button id="gm-elim-btn" class="btn btn-primary btn-block" ${state.daySelected ? '' : 'disabled'}>Eliminar jugador seleccionado</button>
            <button id="gm-skip-btn" class="btn btn-ghost">Saltar voto</button>
            <button id="gm-tie-btn" class="btn btn-ghost">Empate (nadie muere)</button>
          </div>
        </div>
      `;

      const mr = document.getElementById('gm-mayor-rev');
      if (mr && hiddenMayor) mr.addEventListener('click', () => {
        hiddenMayor.mayorRevealed = true;
        window.MafiaAudio.clue();
        window.MafiaUI.toast(`${hiddenMayor.name} reveló que es Alcalde (su voto vale ×2).`);
        render();
      });

      mountEl.querySelectorAll('[data-gm-vote]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.daySelected = btn.getAttribute('data-gm-vote');
          window.MafiaAudio.click();
          render();
        });
      });
      document.getElementById('gm-elim-btn').addEventListener('click', () => resolveDayAction(state.daySelected));
      document.getElementById('gm-skip-btn').addEventListener('click', () => resolveDayAction('skip'));
      document.getElementById('gm-tie-btn').addEventListener('click', () => resolveDayAction('tie'));
      return;
    }

    if (state.phase === 'day_result') {
      const { reason, eliminated, diplomatSaved } = state.dayReport;
      mountEl.innerHTML = `
        <div class="phase-banner day">
          <h2 style="margin:0;">⚖️ Resultado del Día ${state.round}</h2>
        </div>

        <div class="card">
          ${diplomatSaved ? `
            <div class="announcement safe">
              <div style="font-size:2rem; margin-bottom:6px;">🕊️</div>
              <h3>${esc(diplomatSaved)} usó su inmunidad de Diplomático</h3>
              <p class="muted small">Sobrevive a esta votación y se revela su rol.</p>
            </div>
          ` : eliminated ? `
            <div class="announcement danger">
              <div style="font-size:2rem; margin-bottom:6px;">🔨</div>
              <h3>El pueblo eliminó a ${esc(eliminated.name)}</h3>
              ${eliminated.role ? `<p class="muted small">Rol: <strong>${ROLE_META[eliminated.role].emoji} ${ROLE_META[eliminated.role].label}</strong></p>` : ''}
            </div>
          ` : `
            <div class="announcement safe">
              <div style="font-size:2rem; margin-bottom:6px;">🤝</div>
              <h3>${reason === 'tie' ? 'Hubo empate — nadie murió' : 'Se saltó la votación — nadie murió'}</h3>
            </div>
          `}

          <button id="gm-next-night" class="btn btn-primary btn-block" style="margin-top:16px;">
            Comenzar Noche ${state.round + 1} 🌙
          </button>
        </div>
      `;
      document.getElementById('gm-next-night').addEventListener('click', startNight);
      return;
    }

    if (state.phase === 'game_over') {
      const mafiaWon = state.winner === 'mafia';
      mountEl.innerHTML = `
        <div class="card center">
          <div style="font-size:3.8rem; margin-bottom:8px;">${mafiaWon ? '🔪' : '🏆'}</div>
          <h2 style="font-size:2rem;">${mafiaWon ? '¡Gana la Mafia!' : '¡Gana el Pueblo!'}</h2>
          ${state.jesterWinners.length > 0 ? `
            <p class="badge badge-detective" style="margin-top:8px;">🤡 ¡También gana el Bufón: ${state.jesterWinners.map(esc).join(', ')}!</p>
          ` : ''}
          <div class="btn-row" style="justify-content:center; margin-top:20px;">
            <button id="gm-play-again" class="btn btn-primary">Jugar de nuevo</button>
            <button id="gm-edit-setup" class="btn btn-ghost">Cambiar jugadores/reglas</button>
          </div>
        </div>
        ${renderPlayersStatusCard()}
      `;

      document.getElementById('gm-play-again').addEventListener('click', startGame);
      document.getElementById('gm-edit-setup').addEventListener('click', () => { state.phase = 'setup'; render(); });
    }
  }

  window.MafiaGM = {
    mount(el) { mountEl = el; render(); },
    unmount() { document.body.classList.remove('theme-night', 'theme-day'); mountEl = null; }
  };
})();
