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
  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function calcDefaults(count) {
    const n = Math.max(5, count);
    const impostors = n <= 6 ? 2 : n <= 9 ? 3 : n <= 12 ? 4 : Math.max(4, Math.floor(n / 3));
    let sizes;
    if (n === 5) sizes = [2, 3, 2, 3, 3];
    else if (n === 6) sizes = [2, 3, 4, 3, 4];
    else if (n === 7) sizes = [2, 3, 3, 4, 4];
    else if (n === 8 || n === 9 || n === 10) sizes = [3, 4, 4, 5, 5];
    else {
      const base = Math.max(3, Math.floor(n * 0.4));
      const maxSize = Math.min(n - 1, base + 2);
      sizes = [base, Math.min(n - 1, base + 1), Math.min(n - 1, base + 1), maxSize, maxSize];
    }
    return { impostors, missionSizes: sizes };
  }

  function loadSavedNames() {
    try {
      const raw = JSON.parse(localStorage.getItem('avalon_gm_names') || '[]');
      return Array.isArray(raw) ? raw.filter(Boolean).slice(0, 50) : [];
    } catch (_) {
      return [];
    }
  }

  function saveNames(list) {
    try {
      localStorage.setItem('avalon_gm_names', JSON.stringify(list));
    } catch (_) {}
  }

  const state = {
    phase: 'setup', // setup | role_sheet | team_pick | team_vote | mission_result_input | mission_result | game_over
    names: loadSavedNames(),
    configMode: 'auto', // auto | manual
    manualImpostors: 2,
    manualMissionSizes: [2, 3, 2, 3, 3],
    showRolesSheet: true,

    players: [], // { id, name, role: 'good' | 'evil' }
    missionSizes: [2, 3, 2, 3, 3],
    missions: ['pending', 'pending', 'pending', 'pending', 'pending'],
    missionIndex: 0,
    rejections: 0,
    leaderIndex: 0,
    selectedTeam: [],
    lastMissionOutcome: null,
    winner: null,
    winReason: null
  };

  let mountEl = null;

  function renderTracker() {
    return `
      <div class="card card-compact avalon-tracker">
        <div class="mission-track">
          ${state.missions.map((m, idx) => {
            const label = m === 'success' ? '✓' : m === 'fail' ? '✕' : (state.missionSizes[idx] || '?');
            const activeCls = idx === state.missionIndex && state.phase !== 'game_over' ? 'current' : '';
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
          <span class="badge ${state.rejections >= 4 ? 'badge-mafia' : state.rejections >= 2 ? 'badge-warn' : ''}">
            ${state.rejections} / 5
          </span>
        </div>
      </div>
    `;
  }

  function startGame() {
    const n = state.names.length;
    if (n < 5) {
      window.MafiaUI.toast('Necesitás mínimo 5 jugadores para Avalon.');
      return;
    }
    const defs = calcDefaults(n);
    const impCount = state.configMode === 'auto'
      ? defs.impostors
      : Math.max(1, Math.min(n - 1, state.manualImpostors));

    const sizes = state.configMode === 'auto'
      ? defs.missionSizes
      : state.manualMissionSizes.map((s, i) => Math.max(1, Math.min(n - 1, Number(s) || defs.missionSizes[i])));

    saveNames(state.names);
    const pool = [];
    for (let i = 0; i < impCount; i++) pool.push('evil');
    while (pool.length < n) pool.push('good');
    const shuffled = shuffle(pool);

    state.players = state.names.map((name, idx) => ({
      id: `a_${idx}_${randomId()}`,
      name,
      role: shuffled[idx]
    }));
    state.missionSizes = sizes;
    state.missions = ['pending', 'pending', 'pending', 'pending', 'pending'];
    state.missionIndex = 0;
    state.rejections = 0;
    state.leaderIndex = 0;
    state.selectedTeam = [];
    state.lastMissionOutcome = null;
    state.winner = null;
    state.winReason = null;
    state.showRolesSheet = true;
    state.phase = 'role_sheet';
    window.MafiaAudio.click();
    render();
  }

  function rotateLeader(nextMission = false) {
    if (nextMission) state.missionIndex += 1;
    state.leaderIndex = (state.leaderIndex + 1) % state.players.length;
    state.selectedTeam = [];
    state.phase = 'team_pick';
    render();
  }

  function setMissionOutcome(outcome) {
    state.missions[state.missionIndex] = outcome;
    state.lastMissionOutcome = outcome;

    const successes = state.missions.filter(m => m === 'success').length;
    const fails = state.missions.filter(m => m === 'fail').length;

    if (successes >= 3) {
      state.winner = 'good';
      state.winReason = '3_success';
      state.phase = 'game_over';
      window.MafiaAudio.win();
    } else if (fails >= 3) {
      state.winner = 'evil';
      state.winReason = '3_fail';
      state.phase = 'game_over';
      window.MafiaAudio.elim();
    } else {
      state.phase = 'mission_result';
      if (outcome === 'success') window.MafiaAudio.dawn();
      else window.MafiaAudio.elim();
    }
    render();
  }

  function render() {
    if (!mountEl) return;
    document.body.classList.remove('theme-night', 'theme-day');

    if (state.phase === 'setup') {
      const n = state.names.length;
      const defs = calcDefaults(Math.max(5, n));
      mountEl.innerHTML = `
        <div class="phase-banner avalon">
          <div>
            <h2 style="margin:0;">⚔️ Avalon — Modo Game Master</h2>
            <p class="muted small">Buenos vs Impostores. 5 misiones, gana quien logre 3. 5 rechazos seguidos = ganan Impostores.</p>
          </div>
          <span class="badge">${n} jugador${n === 1 ? '' : 'es'}</span>
        </div>

        <div class="card">
          <h3>1. Agregar jugadores (mínimo 5, en orden de la mesa)</h3>
          <form id="agm-add-form" class="input-inline">
            <input type="text" id="agm-player-input" placeholder="Nombre del jugador..." maxlength="20" autocomplete="off" />
            <button type="submit" class="btn btn-avalon">Agregar</button>
          </form>

          ${state.names.length === 0 ? `
            <p class="muted small" style="margin-top:12px;">El líder rotará siempre al siguiente jugador de esta lista.</p>
          ` : `
            <div class="player-list" style="margin-top:12px;">
              ${state.names.map((name, idx) => `
                <div class="player-item">
                  <span class="player-name">${idx + 1}. ${esc(name)}</span>
                  <button class="btn btn-ghost btn-sm" data-agm-remove="${idx}">Quitar</button>
                </div>
              `).join('')}
            </div>
            <div class="btn-row" style="margin-top:10px;">
              <button class="btn btn-danger-outline btn-sm" id="agm-clear">Limpiar lista</button>
            </div>
          `}
        </div>

        <div class="card">
          <h3>2. Configuración</h3>
          <div class="segmented">
            <button id="agm-mode-auto" class="${state.configMode === 'auto' ? 'active' : ''}">Automático</button>
            <button id="agm-mode-manual" class="${state.configMode === 'manual' ? 'active' : ''}">Manual</button>
          </div>

          ${state.configMode === 'auto' ? `
            <div class="roles-summary">
              <span class="badge badge-mafia">🗡️ ${defs.impostors} Impostores</span>
              <span class="badge badge-villager">🛡️ ${Math.max(5, n) - defs.impostors} Buenos</span>
            </div>
            <p class="muted small">Tamaño de misiones (M1 a M5): <strong>${defs.missionSizes.join(' · ')}</strong></p>
          ` : `
            <div class="counter-row">
              <span><strong>🗡️ Impostores</strong></span>
              <div class="counter-controls">
                <button class="counter-btn" id="agm-imp-dec">−</button>
                <span class="counter-val">${state.manualImpostors}</span>
                <button class="counter-btn" id="agm-imp-inc">+</button>
              </div>
            </div>
            <div class="divider"></div>
            <p class="muted small" style="margin-bottom:8px;">Cantidad de jugadores por misión:</p>
            <div class="mission-size-grid">
              ${state.manualMissionSizes.map((sz, i) => `
                <div class="field" style="margin-bottom:0;">
                  <label>M${i + 1}</label>
                  <input type="number" min="1" max="${Math.max(1, n - 1)}" value="${sz}" data-agm-msize="${i}" />
                </div>
              `).join('')}
            </div>
          `}

          <button id="agm-start" class="btn btn-primary btn-block" style="margin-top:16px;" ${n < 5 ? 'disabled' : ''}>
            Repartir roles y empezar ⚔️
          </button>
        </div>
      `;

      document.getElementById('agm-add-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const inp = document.getElementById('agm-player-input');
        const name = inp.value.trim().replace(/\s+/g, ' ').slice(0, 20);
        if (!name) return;
        if (state.names.some(x => x.toLowerCase() === name.toLowerCase())) {
          window.MafiaUI.toast('Ese nombre ya está en la lista.');
          return;
        }
        state.names.push(name);
        saveNames(state.names);
        inp.value = '';
        window.MafiaAudio.click();
        render();
        const next = document.getElementById('agm-player-input');
        if (next) next.focus();
      });

      mountEl.querySelectorAll('[data-agm-remove]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.names.splice(Number(btn.getAttribute('data-agm-remove')), 1);
          saveNames(state.names);
          render();
        });
      });

      const clearBtn = document.getElementById('agm-clear');
      if (clearBtn) clearBtn.addEventListener('click', () => {
        state.names = [];
        saveNames(state.names);
        render();
      });

      document.getElementById('agm-mode-auto').addEventListener('click', () => {
        state.configMode = 'auto';
        render();
      });
      document.getElementById('agm-mode-manual').addEventListener('click', () => {
        state.configMode = 'manual';
        state.manualImpostors = defs.impostors;
        state.manualMissionSizes = [...defs.missionSizes];
        render();
      });

      const impDec = document.getElementById('agm-imp-dec');
      const impInc = document.getElementById('agm-imp-inc');
      if (impDec) impDec.addEventListener('click', () => { state.manualImpostors = Math.max(1, state.manualImpostors - 1); render(); });
      if (impInc) impInc.addEventListener('click', () => { state.manualImpostors = Math.min(Math.max(1, n - 1), state.manualImpostors + 1); render(); });

      mountEl.querySelectorAll('[data-agm-msize]').forEach(inp => {
        inp.addEventListener('change', () => {
          const i = Number(inp.getAttribute('data-agm-msize'));
          state.manualMissionSizes[i] = Math.max(1, Number(inp.value) || 1);
        });
      });

      document.getElementById('agm-start').addEventListener('click', startGame);
      return;
    }

    if (state.phase === 'role_sheet') {
      const imps = state.players.filter(p => p.role === 'evil').map(p => p.name);
      const goods = state.players.filter(p => p.role === 'good').map(p => p.name);
      mountEl.innerHTML = `
        <div class="phase-banner avalon">
          <div>
            <h2 style="margin:0;">🃏 Roles asignados (Vista del Game Master)</h2>
            <p class="muted small">Indicá en secreto quiénes son los Impostores (se conocen entre sí).</p>
          </div>
          <button id="agm-toggle" class="btn btn-ghost btn-sm">${state.showRolesSheet ? 'Ocultar' : 'Mostrar'}</button>
        </div>

        ${state.showRolesSheet ? `
          <div class="card">
            <div class="grid-2">
              <div class="announcement danger" style="margin:0;">
                <strong>🗡️ Impostores (${imps.length})</strong><br/>
                <span class="small">${imps.map(esc).join(', ')}</span>
              </div>
              <div class="announcement safe" style="margin:0;">
                <strong>🛡️ Buenos (${goods.length})</strong><br/>
                <span class="small">${goods.map(esc).join(', ')}</span>
              </div>
            </div>
          </div>
        ` : ''}

        <div class="btn-row">
          <button id="agm-begin" class="btn btn-avalon btn-block">Comenzar Misión 1 ⚔️</button>
          <button id="agm-back" class="btn btn-ghost">Reconfigurar</button>
        </div>
      `;

      document.getElementById('agm-toggle').addEventListener('click', () => { state.showRolesSheet = !state.showRolesSheet; render(); });
      document.getElementById('agm-begin').addEventListener('click', () => { state.phase = 'team_pick'; render(); });
      document.getElementById('agm-back').addEventListener('click', () => { state.phase = 'setup'; render(); });
      return;
    }

    if (state.phase === 'team_pick') {
      const leader = state.players[state.leaderIndex];
      const req = Math.min(Math.max(1, state.players.length - 1), state.missionSizes[state.missionIndex] || 2);

      mountEl.innerHTML = `
        ${renderTracker()}
        <div class="phase-banner avalon">
          <div>
            <h2 style="margin:0;">👑 Líder: ${esc(leader.name)}</h2>
            <p class="muted small">Misión ${state.missionIndex + 1} · Debe elegir <strong>${req}</strong> jugador${req === 1 ? '' : 'es'} (no puede elegirse a sí mismo).</p>
          </div>
          <span class="badge">${state.selectedTeam.length} / ${req}</span>
        </div>

        <div class="card">
          <h3>Seleccioná el equipo propuesto por ${esc(leader.name)}</h3>
          <div class="target-grid">
            ${state.players.map(p => {
              const isLeader = p.id === leader.id;
              const sel = state.selectedTeam.includes(p.id);
              return `
                <button class="target-btn ${sel ? 'selected' : ''}" data-agm-pick="${p.id}" ${isLeader ? 'disabled' : ''}>
                  <span>${sel ? '✓ ' : ''}${esc(p.name)}</span>
                  ${isLeader ? '<span class="blocked-reason">👑 Líder (no puede ir)</span>' : ''}
                </button>
              `;
            }).join('')}
          </div>

          <button id="agm-propose" class="btn btn-avalon btn-block" style="margin-top:16px;" ${state.selectedTeam.length === req ? '' : 'disabled'}>
            Someter equipo a votación
          </button>
        </div>
      `;

      mountEl.querySelectorAll('[data-agm-pick]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-agm-pick');
          const idx = state.selectedTeam.indexOf(id);
          if (idx >= 0) state.selectedTeam.splice(idx, 1);
          else if (state.selectedTeam.length < req) state.selectedTeam.push(id);
          else window.MafiaUI.toast(`Solo podés elegir ${req} jugador(es).`);
          window.MafiaAudio.click();
          render();
        });
      });

      document.getElementById('agm-propose').addEventListener('click', () => {
        state.phase = 'team_vote';
        window.MafiaAudio.click();
        render();
      });
      return;
    }

    if (state.phase === 'team_vote') {
      const leader = state.players[state.leaderIndex];
      const teamNames = state.selectedTeam.map(id => state.players.find(p => p.id === id)?.name || '').filter(Boolean);

      mountEl.innerHTML = `
        ${renderTracker()}
        <div class="phase-banner avalon">
          <div>
            <h2 style="margin:0;">🗳️ Votación del equipo</h2>
            <p class="muted small">Propuesta de <strong>${esc(leader.name)}</strong>: ${teamNames.map(esc).join(', ')}</p>
          </div>
        </div>

        <div class="card center">
          <p class="muted" style="margin-bottom:16px;">
            Todos votan en persona si aprueban o rechazan el equipo. En caso de empate, la propuesta queda rechazada.
          </p>
          <div class="btn-row" style="justify-content:center;">
            <button id="agm-approve" class="btn btn-doctor" style="flex:1; min-width:160px;">✅ Equipo Aprobado</button>
            <button id="agm-reject" class="btn btn-primary" style="flex:1; min-width:160px;">❌ Rechazado / Empate</button>
          </div>
          <button id="agm-repick" class="btn btn-ghost btn-sm" style="margin-top:14px;">Cambiar selección</button>
        </div>
      `;

      document.getElementById('agm-approve').addEventListener('click', () => {
        state.rejections = 0;
        state.phase = 'mission_result_input';
        window.MafiaAudio.click();
        render();
      });

      document.getElementById('agm-reject').addEventListener('click', () => {
        state.rejections += 1;
        window.MafiaAudio.elim();
        if (state.rejections >= 5) {
          state.winner = 'evil';
          state.winReason = '5_rejections';
          state.phase = 'game_over';
          render();
        } else {
          rotateLeader(false);
        }
      });

      document.getElementById('agm-repick').addEventListener('click', () => {
        state.phase = 'team_pick';
        render();
      });
      return;
    }

    if (state.phase === 'mission_result_input') {
      const teamNames = state.selectedTeam.map(id => state.players.find(p => p.id === id)?.name || '').filter(Boolean);
      mountEl.innerHTML = `
        ${renderTracker()}
        <div class="phase-banner avalon">
          <h2 style="margin:0;">⚔️ Misión ${state.missionIndex + 1} en curso</h2>
        </div>

        <div class="card center">
          <p class="muted" style="margin-bottom:8px;">Equipo en misión: <strong>${teamNames.map(esc).join(', ')}</strong></p>
          <p class="muted small" style="margin-bottom:18px;">
            Recogé las decisiones en secreto. Con 1 solo sabotaje la misión fracasa. Marcá el resultado final (sin conteo):
          </p>
          <div class="btn-row" style="justify-content:center;">
            <button id="agm-m-ok" class="btn btn-doctor" style="flex:1; min-width:160px;">✅ Éxito</button>
            <button id="agm-m-fail" class="btn btn-primary" style="flex:1; min-width:160px;">💣 Saboteado</button>
          </div>
        </div>
      `;

      document.getElementById('agm-m-ok').addEventListener('click', () => setMissionOutcome('success'));
      document.getElementById('agm-m-fail').addEventListener('click', () => setMissionOutcome('fail'));
      return;
    }

    if (state.phase === 'mission_result') {
      const ok = state.lastMissionOutcome === 'success';
      mountEl.innerHTML = `
        ${renderTracker()}
        <div class="card center">
          <div class="announcement ${ok ? 'safe' : 'danger'}" style="padding:26px;">
            <div style="font-size:3rem; margin-bottom:6px;">${ok ? '✅' : '💣'}</div>
            <h2 style="font-size:1.8rem;">${ok ? 'Misión Exitosa' : 'Misión Saboteada'}</h2>
          </div>

          <button id="agm-next-m" class="btn btn-avalon btn-block" style="margin-top:16px;">
            Pasar a Misión ${state.missionIndex + 2} (rota líder) →
          </button>
        </div>
      `;

      document.getElementById('agm-next-m').addEventListener('click', () => rotateLeader(true));
      return;
    }

    if (state.phase === 'game_over') {
      const goodWon = state.winner === 'good';
      const reasonText = state.winReason === '5_rejections'
        ? 'Se rechazaron 5 misiones seguidas.'
        : goodWon
          ? 'Los Buenos completaron 3 misiones exitosas.'
          : 'Los Impostores sabotearon 3 misiones.';

      mountEl.innerHTML = `
        ${renderTracker()}
        <div class="card center">
          <div style="font-size:3.6rem; margin-bottom:8px;">${goodWon ? '🏆' : '🗡️'}</div>
          <h2 style="font-size:2rem;">${goodWon ? '¡Ganan los Buenos!' : '¡Ganan los Impostores!'}</h2>
          <p class="muted">${reasonText}</p>
          <div class="btn-row" style="justify-content:center; margin-top:18px;">
            <button id="agm-again" class="btn btn-primary">Jugar de nuevo</button>
            <button id="agm-setup" class="btn btn-ghost">Cambiar jugadores/reglas</button>
          </div>
        </div>

        <div class="card card-compact">
          <h3>Roles de la partida</h3>
          <div class="player-list">
            ${state.players.map(p => `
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

      document.getElementById('agm-again').addEventListener('click', startGame);
      document.getElementById('agm-setup').addEventListener('click', () => {
        state.phase = 'setup';
        render();
      });
    }
  }

  window.AvalonGM = {
    mount(el) {
      mountEl = el;
      render();
    },
    unmount() {
      mountEl = null;
    }
  };
})();
