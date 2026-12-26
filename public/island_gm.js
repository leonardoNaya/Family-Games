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

  function loadSavedNames() {
    try {
      const raw = JSON.parse(localStorage.getItem('island_gm_names') || '[]');
      return Array.isArray(raw) ? raw.filter(Boolean).slice(0, 50) : [];
    } catch (_) {
      return [];
    }
  }

  function saveNames(list) {
    try {
      localStorage.setItem('island_gm_names', JSON.stringify(list));
    } catch (_) {}
  }

  const state = {
    phase: 'setup', // setup | night | day | revote_pick | revote | day_result | final_vote | verdict_reveal | game_over
    names: loadSavedNames(),
    round: 0,
    players: [], // { id, name, alive }
    daySelected: null,
    revoteCandidates: [], // ids tied in round 1
    revoteSelected: null,
    dayReport: null,
    finalists: [], // [p0, p1]
    juryVotes: {}, // jurorId -> finalistId
    verdictOrder: [], // [{ jurorName, choiceId, choiceName }]
    verdictRevealedCount: 0,
    winner: null // { name, wasTie, counts }
  };

  let mountEl = null;

  function alivePlayers() {
    return state.players.filter(p => p.alive);
  }

  function deadPlayers() {
    return state.players.filter(p => !p.alive);
  }

  function getPlayer(id) {
    return state.players.find(p => p.id === id) || null;
  }

  function startGame() {
    if (state.names.length < 3) {
      window.MafiaUI.toast('Necesitás mínimo 3 jugadores para The Island.');
      return;
    }
    saveNames(state.names);
    state.players = state.names.map((name, idx) => ({
      id: `i_${idx}_${randomId()}`,
      name,
      alive: true
    }));
    state.round = 0;
    state.dayReport = null;
    state.finalists = [];
    state.juryVotes = {};
    state.verdictOrder = [];
    state.verdictRevealedCount = 0;
    state.winner = null;
    startNight();
  }

  function startNight() {
    state.round += 1;
    state.phase = 'night';
    state.daySelected = null;
    state.revoteCandidates = [];
    state.revoteSelected = null;
    window.MafiaAudio.night();
    render();
  }

  function startDay() {
    state.phase = 'day';
    state.daySelected = null;
    state.revoteCandidates = [];
    state.revoteSelected = null;
    window.MafiaAudio.dawn();
    render();
  }

  function eliminatePlayer(id, wasRandom = false) {
    const target = getPlayer(id);
    if (!target || !target.alive) return;
    target.alive = false;
    state.dayReport = {
      eliminatedName: target.name,
      wasRandom
    };
    window.MafiaAudio.elim();

    const rem = alivePlayers();
    if (rem.length <= 2) {
      state.finalists = rem;
      state.juryVotes = {};
      state.verdictOrder = [];
      state.verdictRevealedCount = 0;
      state.phase = 'final_vote';
    } else {
      state.phase = 'day_result';
    }
    render();
  }

  function prepareVerdictReveal() {
    const jurors = deadPlayers();
    const f0 = state.finalists[0];
    const f1 = state.finalists[1];
    const counts = { [f0.id]: 0, [f1.id]: 0 };

    const list = jurors.map(j => {
      const cid = state.juryVotes[j.id];
      const ch = getPlayer(cid);
      counts[cid] = (counts[cid] || 0) + 1;
      return {
        jurorName: j.name,
        choiceId: cid,
        choiceName: ch ? ch.name : ''
      };
    });

    state.verdictOrder = shuffle(list);
    state.verdictRevealedCount = 0;

    let winnerObj;
    let wasTie = false;
    if (counts[f0.id] > counts[f1.id]) {
      winnerObj = f0;
    } else if (counts[f1.id] > counts[f0.id]) {
      winnerObj = f1;
    } else {
      wasTie = true;
      winnerObj = state.finalists[randomInt(2)];
    }

    state.winner = {
      name: winnerObj.name,
      wasTie,
      counts: state.finalists.map(f => ({ name: f.name, count: counts[f.id] || 0 }))
    };

    state.phase = 'verdict_reveal';
    window.MafiaAudio.click();
    render();
  }

  function setBodyTheme() {
    document.body.classList.remove('theme-night', 'theme-day');
    if (state.phase === 'night') document.body.classList.add('theme-night');
    else if (['day', 'revote_pick', 'revote', 'day_result', 'final_vote', 'verdict_reveal'].includes(state.phase)) {
      document.body.classList.add('theme-day');
    }
  }

  function render() {
    if (!mountEl) return;
    setBodyTheme();

    if (state.phase === 'setup') {
      const n = state.names.length;
      mountEl.innerHTML = `
        <div class="phase-banner island">
          <div>
            <h2 style="margin:0;">🏝️ The Island — Modo Game Master</h2>
            <p class="muted small">Sin roles. Susurros de noche, votación obligatoria de día y jurado final.</p>
          </div>
          <span class="badge">${n} jugador${n === 1 ? '' : 'es'}</span>
        </div>

        <div class="card">
          <h3>Agregar jugadores (mínimo 3, sin máximo)</h3>
          <form id="igm-add-form" class="input-inline">
            <input type="text" id="igm-player-input" placeholder="Nombre del jugador..." maxlength="20" autocomplete="off" />
            <button type="submit" class="btn btn-island">Agregar</button>
          </form>

          ${state.names.length === 0 ? `
            <p class="muted small" style="margin-top:12px;">Agregá al menos 3 jugadores para empezar en la isla.</p>
          ` : `
            <div class="player-list" style="margin-top:12px;">
              ${state.names.map((name, idx) => `
                <div class="player-item">
                  <span class="player-name">${idx + 1}. ${esc(name)}</span>
                  <button class="btn btn-ghost btn-sm" data-igm-remove="${idx}">Quitar</button>
                </div>
              `).join('')}
            </div>
            <div class="btn-row" style="margin-top:10px;">
              <button class="btn btn-danger-outline btn-sm" id="igm-clear">Limpiar lista</button>
            </div>
          `}

          <button id="igm-start" class="btn btn-primary btn-block" style="margin-top:16px;" ${n < 3 ? 'disabled' : ''}>
            Comenzar en la isla 🏝️
          </button>
        </div>
      `;

      document.getElementById('igm-add-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const input = document.getElementById('igm-player-input');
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
        const next = document.getElementById('igm-player-input');
        if (next) next.focus();
      });

      mountEl.querySelectorAll('[data-igm-remove]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.names.splice(Number(btn.getAttribute('data-igm-remove')), 1);
          saveNames(state.names);
          window.MafiaAudio.click();
          render();
        });
      });

      const clearBtn = document.getElementById('igm-clear');
      if (clearBtn) clearBtn.addEventListener('click', () => {
        state.names = [];
        saveNames(state.names);
        render();
      });

      document.getElementById('igm-start').addEventListener('click', startGame);
      return;
    }

    if (state.phase === 'night') {
      const alive = alivePlayers();
      mountEl.innerHTML = `
        <div class="phase-banner night">
          <div>
            <h2 style="margin:0;">🌙 Noche ${state.round} — Momento de susurros</h2>
            <p class="muted small">Los jugadores arreglan en persona cómo susurrarse y armar sus planes.</p>
          </div>
          <span class="badge">${alive.length} en la isla</span>
        </div>

        <div class="card center" style="padding:36px 22px;">
          <div style="font-size:4rem; margin-bottom:10px;">🤫</div>
          <h2>Susurros en secreto</h2>
          <p class="muted" style="max-width:440px; margin:8px auto 20px;">
            Tómense el tiempo que necesiten para hacer alianzas. Cuando terminen de susurrar, pasen al Día para debatir y votar.
          </p>
          <button id="igm-go-day" class="btn btn-island btn-block">
            Pasar al Día ${state.round} ☀️
          </button>
        </div>

        <div class="card card-compact">
          <h3>Sobrevivientes (${alive.length})</h3>
          <div class="roles-summary">
            ${alive.map(p => `<span class="badge badge-island">🏝️ ${esc(p.name)}</span>`).join('')}
          </div>
        </div>
      `;

      document.getElementById('igm-go-day').addEventListener('click', startDay);
      return;
    }

    if (state.phase === 'day') {
      const alive = alivePlayers();
      mountEl.innerHTML = `
        <div class="phase-banner day">
          <div>
            <h2 style="margin:0;">☀️ Día ${state.round} — Votación obligatoria</h2>
            <p class="muted small">No se permite saltar voto. Si hay empate se va a 2da vuelta y si repite, al azar.</p>
          </div>
          <span class="badge">${alive.length} vivos</span>
        </div>

        <div class="card">
          <h3>¿A quién votó la isla para eliminar?</h3>
          <div class="target-grid">
            ${alive.map(p => `
              <button class="target-btn ${state.daySelected === p.id ? 'selected' : ''}" data-igm-vote="${p.id}">
                <span>${esc(p.name)}</span>
              </button>
            `).join('')}
          </div>

          <div class="btn-row">
            <button id="igm-elim" class="btn btn-primary btn-block" ${state.daySelected ? '' : 'disabled'}>
              Eliminar jugador seleccionado
            </button>
            <button id="igm-tie" class="btn btn-ghost btn-block">
              Hubo empate (hacer 2da vuelta)
            </button>
          </div>
        </div>
      `;

      mountEl.querySelectorAll('[data-igm-vote]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.daySelected = btn.getAttribute('data-igm-vote');
          window.MafiaAudio.click();
          render();
        });
      });

      document.getElementById('igm-elim').addEventListener('click', () => eliminatePlayer(state.daySelected, false));
      document.getElementById('igm-tie').addEventListener('click', () => {
        state.revoteCandidates = [];
        state.phase = 'revote_pick';
        window.MafiaAudio.click();
        render();
      });
      return;
    }

    if (state.phase === 'revote_pick') {
      const alive = alivePlayers();
      mountEl.innerHTML = `
        <div class="phase-banner day">
          <h2 style="margin:0;">🔄 Seleccionar empatados (2da vuelta)</h2>
        </div>

        <div class="card">
          <p class="muted small">Marcá al menos 2 jugadores que empataron en la primera votación:</p>
          <div class="target-grid">
            ${alive.map(p => {
              const sel = state.revoteCandidates.includes(p.id);
              return `
                <button class="target-btn ${sel ? 'selected' : ''}" data-igm-tie="${p.id}">
                  <span>${sel ? '✓ ' : ''}${esc(p.name)}</span>
                </button>
              `;
            }).join('')}
          </div>

          <div class="btn-row">
            <button id="igm-start-revote" class="btn btn-secondary btn-block" ${state.revoteCandidates.length < 2 ? 'disabled' : ''}>
              Ir a segunda vuelta (${state.revoteCandidates.length})
            </button>
            <button id="igm-cancel-tie" class="btn btn-ghost">Volver</button>
          </div>
        </div>
      `;

      mountEl.querySelectorAll('[data-igm-tie]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-igm-tie');
          const idx = state.revoteCandidates.indexOf(id);
          if (idx >= 0) state.revoteCandidates.splice(idx, 1);
          else state.revoteCandidates.push(id);
          window.MafiaAudio.click();
          render();
        });
      });

      document.getElementById('igm-start-revote').addEventListener('click', () => {
        state.revoteSelected = null;
        state.phase = 'revote';
        render();
      });
      document.getElementById('igm-cancel-tie').addEventListener('click', () => {
        state.phase = 'day';
        render();
      });
      return;
    }

    if (state.phase === 'revote') {
      const candidates = state.revoteCandidates.map(getPlayer).filter(Boolean);
      mountEl.innerHTML = `
        <div class="phase-banner day">
          <div>
            <h2 style="margin:0;">🔄 Segunda vuelta — Día ${state.round}</h2>
            <p class="muted small">Si vuelven a empatar, se elimina uno al azar entre ellos.</p>
          </div>
        </div>

        <div class="card">
          <h3>¿Quién quedó eliminado en la 2da vuelta?</h3>
          <div class="target-grid">
            ${candidates.map(p => `
              <button class="target-btn ${state.revoteSelected === p.id ? 'selected' : ''}" data-igm-rvote="${p.id}">
                <span>${esc(p.name)}</span>
              </button>
            `).join('')}
          </div>

          <div class="btn-row">
            <button id="igm-rv-elim" class="btn btn-primary btn-block" ${state.revoteSelected ? '' : 'disabled'}>
              Eliminar seleccionado
            </button>
            <button id="igm-rv-random" class="btn btn-island btn-block">
              🎲 Empataron de nuevo — elegir al azar
            </button>
          </div>
        </div>
      `;

      mountEl.querySelectorAll('[data-igm-rvote]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.revoteSelected = btn.getAttribute('data-igm-rvote');
          window.MafiaAudio.click();
          render();
        });
      });

      document.getElementById('igm-rv-elim').addEventListener('click', () => eliminatePlayer(state.revoteSelected, false));
      document.getElementById('igm-rv-random').addEventListener('click', () => {
        const pick = candidates[randomInt(candidates.length)];
        if (pick) eliminatePlayer(pick.id, true);
      });
      return;
    }

    if (state.phase === 'day_result') {
      const { eliminatedName, wasRandom } = state.dayReport;
      const alive = alivePlayers();
      mountEl.innerHTML = `
        <div class="phase-banner day">
          <h2 style="margin:0;">⚖️ Fin del Día ${state.round}</h2>
        </div>

        <div class="card center">
          <div class="announcement danger">
            <div style="font-size:2.2rem; margin-bottom:6px;">${wasRandom ? '🎲' : '🔨'}</div>
            <h3>${esc(eliminatedName)} fue eliminado${wasRandom ? ' al azar' : ''} de la isla</h3>
            <p class="muted small">Quedan ${alive.length} jugadores en pie.</p>
          </div>

          <button id="igm-next-night" class="btn btn-primary btn-block" style="margin-top:16px;">
            Comenzar Noche ${state.round + 1} 🌙
          </button>
        </div>
      `;
      document.getElementById('igm-next-night').addEventListener('click', startNight);
      return;
    }

    if (state.phase === 'final_vote') {
      const jurors = deadPlayers();
      const [f0, f1] = state.finalists;
      const allVoted = jurors.every(j => Boolean(state.juryVotes[j.id]));

      mountEl.innerHTML = `
        <div class="phase-banner island">
          <div>
            <h2 style="margin:0;">⚖️ Final en la Isla — Veredicto de los eliminados</h2>
            <p class="muted small">Finalistas: <strong>${esc(f0.name)}</strong> vs <strong>${esc(f1.name)}</strong></p>
          </div>
          <span class="badge">${jurors.length} jurado${jurors.length === 1 ? '' : 's'}</span>
        </div>

        ${state.dayReport ? `
          <div class="announcement danger">
            <strong>${esc(state.dayReport.eliminatedName)}</strong> fue el último eliminado${state.dayReport.wasRandom ? ' (al azar)' : ''}. ¡Solo quedan 2!
          </div>
        ` : ''}

        <div class="card">
          <h3>Ingresá el voto de cada jugador eliminado</h3>
          <div class="player-list">
            ${jurors.map(j => {
              const v = state.juryVotes[j.id];
              return `
                <div class="player-item" style="flex-wrap:wrap;">
                  <span class="player-name">👻 ${esc(j.name)}</span>
                  <div style="display:flex; gap:8px;">
                    <button class="btn btn-sm ${v === f0.id ? 'btn-island' : 'btn-ghost'}" data-igm-jv="${j.id}|${f0.id}">
                      ${esc(f0.name)}
                    </button>
                    <button class="btn btn-sm ${v === f1.id ? 'btn-island' : 'btn-ghost'}" data-igm-jv="${j.id}|${f1.id}">
                      ${esc(f1.name)}
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>

          <button id="igm-reveal-start" class="btn btn-primary btn-block" style="margin-top:16px;" ${allVoted ? '' : 'disabled'}>
            Revelar veredicto voto por voto 🏆
          </button>
        </div>
      `;

      mountEl.querySelectorAll('[data-igm-jv]').forEach(btn => {
        btn.addEventListener('click', () => {
          const [jid, fid] = btn.getAttribute('data-igm-jv').split('|');
          state.juryVotes[jid] = fid;
          window.MafiaAudio.click();
          render();
        });
      });

      document.getElementById('igm-reveal-start').addEventListener('click', prepareVerdictReveal);
      return;
    }

    if (state.phase === 'verdict_reveal' || state.phase === 'game_over') {
      const revealed = state.verdictOrder.slice(0, state.verdictRevealedCount);
      const total = state.verdictOrder.length;
      const done = state.verdictRevealedCount >= total;

      mountEl.innerHTML = `
        <div class="phase-banner island">
          <h2 style="margin:0;">📜 Veredicto Final (${state.verdictRevealedCount} / ${total})</h2>
        </div>

        <div class="card">
          ${revealed.length === 0 ? `
            <p class="muted center" style="padding:18px 0;">Presioná el botón para revelar el primer voto del jurado...</p>
          ` : `
            <div class="player-list">
              ${revealed.map((v, i) => `
                <div class="player-item">
                  <span><strong>Voto ${i + 1}:</strong> ${esc(v.jurorName)}</span>
                  <span class="badge badge-island">Vota a ${esc(v.choiceName)}</span>
                </div>
              `).join('')}
            </div>
          `}

          ${!done ? `
            <button id="igm-reveal-next" class="btn btn-island btn-block" style="margin-top:16px;">
              Revelar siguiente voto (${state.verdictRevealedCount + 1}/${total})
            </button>
          ` : `
            <div class="announcement safe" style="margin-top:18px; padding:24px;">
              <div style="font-size:3.5rem; margin-bottom:8px;">👑</div>
              <h2 style="font-size:1.9rem;">¡Gana ${esc(state.winner.name)}!</h2>
              ${state.winner.wasTie ? `<p class="badge badge-warn" style="margin-top:6px;">🎲 Empate en el jurado — decidido al azar</p>` : ''}
              <div class="roles-summary" style="justify-content:center; margin-top:12px;">
                ${state.winner.counts.map(c => `<span class="badge">${esc(c.name)}: ${c.count} voto${c.count === 1 ? '' : 's'}</span>`).join('')}
              </div>
            </div>

            <div class="btn-row" style="justify-content:center;">
              <button id="igm-again" class="btn btn-primary">Jugar de nuevo</button>
              <button id="igm-setup" class="btn btn-ghost">Cambiar jugadores</button>
            </div>
          `}
        </div>
      `;

      const rn = document.getElementById('igm-reveal-next');
      if (rn) {
        rn.addEventListener('click', () => {
          state.verdictRevealedCount += 1;
          if (state.verdictRevealedCount >= total) {
            state.phase = 'game_over';
            window.MafiaAudio.win();
          } else {
            window.MafiaAudio.clue();
          }
          render();
        });
      }
      const again = document.getElementById('igm-again');
      if (again) again.addEventListener('click', startGame);
      const setupBtn = document.getElementById('igm-setup');
      if (setupBtn) setupBtn.addEventListener('click', () => {
        state.phase = 'setup';
        render();
      });
    }
  }

  window.IslandGM = {
    mount(el) {
      mountEl = el;
      render();
    },
    unmount() {
      document.body.classList.remove('theme-night', 'theme-day');
      mountEl = null;
    }
  };
})();
