(function () {
  const appEl = document.getElementById('app');
  const btnHome = document.getElementById('btn-home');
  const btnSound = document.getElementById('btn-sound');
  const toastEl = document.getElementById('toast');

  let currentView = 'home'; // home | mode_select | mafia_gm | mafia_mp | island_gm | island_mp | avalon_gm | avalon_mp
  let selectedGame = null; // mafia | island | avalon
  let toastTimer = null;

  window.MafiaUI = {
    toast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.remove('hidden');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        toastEl.classList.add('hidden');
      }, 3000);
    }
  };

  function updateSoundBtn() {
    btnSound.textContent = window.MafiaAudio.isMuted() ? '🔇' : '🔊';
  }

  function unmountAll() {
    if (currentView === 'mafia_gm') window.MafiaGM.unmount();
    if (currentView === 'mafia_mp') window.MafiaMP.unmount();
    if (currentView === 'island_gm') window.IslandGM.unmount();
    if (currentView === 'island_mp') window.IslandMP.unmount();
    if (currentView === 'avalon_gm') window.AvalonGM.unmount();
    if (currentView === 'avalon_mp') window.AvalonMP.unmount();
  }

  function navigate(view) {
    unmountAll();
    currentView = view;

    if (view === 'home') renderHome();
    else if (view === 'mode_select') renderModeSelect(selectedGame);
    else if (view === 'mafia_gm') window.MafiaGM.mount(appEl);
    else if (view === 'mafia_mp') window.MafiaMP.mount(appEl);
    else if (view === 'island_gm') window.IslandGM.mount(appEl);
    else if (view === 'island_mp') window.IslandMP.mount(appEl);
    else if (view === 'avalon_gm') window.AvalonGM.mount(appEl);
    else if (view === 'avalon_mp') window.AvalonMP.mount(appEl);
  }

  function renderHome() {
    document.body.classList.remove('theme-night', 'theme-day');
    appEl.innerHTML = `
      <section class="hero">
        <h1 class="hero-title">FAMILY GAMES</h1>
        <p class="hero-sub">
          Elegí el juego para empezar la partida en persona o cada uno desde su celular.
        </p>
      </section>

      <div class="mode-grid">
        <button class="mode-card" id="pick-game-mafia">
          <span class="mode-emoji">🎭</span>
          <span class="mode-title">Mafia</span>
          <span class="mode-desc">
            Mafia, Detective, Doctor y Villagers. Deducción secreta por la noche y debate por el día. Mínimo 4 jugadores.
          </span>
        </button>

        <button class="mode-card" id="pick-game-island" style="border-color:rgba(20,184,166,0.35);">
          <span class="mode-emoji">🏝️</span>
          <span class="mode-title">The Island</span>
          <span class="mode-desc">
            Sin roles. Susurros secretos de noche, votación obligatoria de día. Al quedar 2, los eliminados deciden al ganador. Mínimo 3 jugadores.
          </span>
        </button>

        <button class="mode-card" id="pick-game-avalon" style="border-color:rgba(245,158,11,0.35);">
          <span class="mode-emoji">⚔️</span>
          <span class="mode-title">Avalon</span>
          <span class="mode-desc">
            Buenos vs Impostores. Líder rotativo arma equipos para 5 misiones. 1 sabotaje tira la misión; 5 rechazos seguidos = ganan Impostores. Mínimo 5 jugadores.
          </span>
        </button>
      </div>
    `;

    document.getElementById('pick-game-mafia').addEventListener('click', () => {
      window.MafiaAudio.click();
      selectedGame = 'mafia';
      navigate('mode_select');
    });
    document.getElementById('pick-game-island').addEventListener('click', () => {
      window.MafiaAudio.click();
      selectedGame = 'island';
      navigate('mode_select');
    });
    document.getElementById('pick-game-avalon').addEventListener('click', () => {
      window.MafiaAudio.click();
      selectedGame = 'avalon';
      navigate('mode_select');
    });
  }

  function renderModeSelect(game) {
    document.body.classList.remove('theme-night', 'theme-day');
    const meta = {
      mafia: {
        title: '🎭 Mafia',
        banner: '',
        gm: 'Vos narrás en persona desde un solo dispositivo y marcás lo que hacen la Mafia, el Detective y el Doctor. Sin temporizador de debate.',
        mp: 'Cada jugador entra con su celular usando un código de 4 caracteres. Votación secreta, consenso por rol y mini-juego matemático de espera.'
      },
      island: {
        title: '🏝️ The Island',
        banner: 'island',
        gm: 'Vos guiás la partida desde este dispositivo. Pantalla de susurros en persona, votación con 2da vuelta y veredicto voto por voto.',
        mp: 'Cada jugador entra con su celular usando un código de 4 caracteres. Susurros privados 1 a 1, votación obligatoria y jurado final en vivo.'
      },
      avalon: {
        title: '⚔️ Avalon',
        banner: 'avalon',
        gm: 'Vos controlás la partida desde este dispositivo. Marcador de 5 misiones, líder rotativo, votación y resultado de misión directo.',
        mp: 'Cada jugador entra con su celular usando un código de 4 caracteres. Votación pública de equipos y sabotaje secreto en misiones.'
      }
    }[game];

    appEl.innerHTML = `
      <div class="phase-banner ${meta.banner}">
        <div>
          <h2 style="margin:0;">${meta.title}</h2>
          <p class="muted small">Elegí cómo querés jugar esta partida.</p>
        </div>
        <button id="back-to-games" class="btn btn-ghost btn-sm">← Juegos</button>
      </div>

      <div class="mode-grid">
        <button class="mode-card" id="pick-mode-gm">
          <span class="mode-emoji">🎙️</span>
          <span class="mode-title">Modo Game Master</span>
          <span class="mode-desc">${meta.gm}</span>
        </button>

        <button class="mode-card" id="pick-mode-mp">
          <span class="mode-emoji">📱</span>
          <span class="mode-title">Modo Multijugador</span>
          <span class="mode-desc">${meta.mp}</span>
        </button>
      </div>
    `;

    document.getElementById('back-to-games').addEventListener('click', () => {
      window.MafiaAudio.click();
      navigate('home');
    });
    document.getElementById('pick-mode-gm').addEventListener('click', () => {
      window.MafiaAudio.click();
      navigate(`${game}_gm`);
    });
    document.getElementById('pick-mode-mp').addEventListener('click', () => {
      window.MafiaAudio.click();
      navigate(`${game}_mp`);
    });
  }

  btnHome.addEventListener('click', () => {
    window.MafiaAudio.click();
    navigate('home');
  });

  btnSound.addEventListener('click', () => {
    window.MafiaAudio.toggleMute();
    updateSoundBtn();
  });

  updateSoundBtn();
  navigate('home');
})();
