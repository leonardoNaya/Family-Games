# 🏝️ The Island Party

Plataforma web para jugar juegos de mesa/roles en familia desde el celular o la computadora. **Sin base de datos**, todo en memoria con sincronización en tiempo real vía WebSockets.

![Node.js](https://img.shields.io/badge/Node.js-18%2B-green)
![Socket.io](https://img.shields.io/badge/Socket.io-4.7-black)
![License](https://img.shields.io/badge/License-MIT-blue)
![PWA](https://img.shields.io/badge/PWA-ready-purple)
![Accessibility](https://img.shields.io/badge/a11y-WCAG%202.1-blueviolet)

---

## 🎮 Juegos Disponibles

| Juego | Estado | Descripción |
|-------|--------|-------------|
| **The Island** | ✅ Funcionando | Supervivencia y deducción social. Votaciones secretas, eliminación, jurado final de eliminados. Chat público + susurros privados. |
| **Mafia** | ✅ Funcionando | Clásico de roles ocultos. **Dos modos:** Automático (server gestiona todo) y Manual (Host = Narrador). |
| **Avalon** | ✅ Funcionando | Resistencia / Avalon (The Resistance: Avalon). **Dos modos igual que Mafia:** Automático y Manual. Misiones, sabotaje, Asesino, Merlín, Dama del Lago. |

---

## ⚡ Inicio Rápido

### Requisitos
- Node.js 18+
- npm

### Instalación
```bash
cd A:/Servers/Web
npm install
```

### Desarrollo
```bash
npm start
# Sirve en http://localhost:3000
```

### Producción (Windows + Cloudflare Tunnel)
```bash
# Ejecuta start.bat - Lanza server + tunnel público
start.bat
```

---

## 🏗️ Arquitectura

```
A:/Servers/Web/
├── js/
│   ├── server.js         # Entry point: Express + Socket.io + wiring
│   ├── roomManager.js    # Gestión de salas, jugadores, historial, broadcast
│   ├── mafiaLogic.js     # Lógica completa Mafia (roles, fases, win conditions)
│   ├── islandLogic.js    # Lógica The Island (votaciones, jurado, finalistas)
│   ├── avalonLogic.js    # Lógica Avalon (roles, misiones, propuestas, Asesino)
│   └── client.js         # Frontend: Vanilla JS + Socket.io client
├── public/
│   ├── index.html        # 3 pantallas + sidebar dinámico + PWA + a11y
│   ├── style.css         # Dark theme, responsive, mobile-first, a11y
│   ├── manifest.json     # PWA manifest
│   └── sw.js             # Service Worker (offline cache)
├── historial_salas.json  # Persistencia simple de partidas
├── package.json
└── start.bat             # Launcher Windows (server + cloudflared)
```

### Flujo de Datos
1. **Cliente** emite eventos (`createRoom`, `nightAction`, `castVote`, etc.)
2. **Servidor** valida, actualiza estado en memoria (`rooms` object)
3. **Servidor** emite `roomState` a todos en la sala
4. **Cliente** renderiza UI reactiva según `roomState.phase`

---

## 🎯 Reglas de Mafia (Implementadas)

### Roles
- **Mafia** 🔪: Mata de noche (voto mayoritario entre mafiosos)
- **Doctor** 💉: Protege 1 jugador/noche (cooldown opcional: no 2 noches seguidas mismo jugador)
- **Detective** 🕵️: Investiga 1 jugador/noche → revela si es Mafia o Inocente
- **Aldeano** 🧑: Sin acción nocturna (en modo auto: resuelve matemática anti-AFK)

### Condiciones de Victoria
| Ganador | Condición |
|---------|-----------|
| **Pueblo** | Elimina todas las mafias |
| **Pueblo (auto)** | Detective descubre **última mafia viva** |
| **Mafia** | Mafia ≥ Ciudadanos vivos |

### Reglas Especiales
- **Empates** → Nadie muere / se salta acción
- **Detective muere sin protección** → Su investigación **no se revela** ✅ *Fix aplicado*
- **Doctor/Detective muertos** → Paneles desaparecen del Narrador (modo manual)
- **Revelar rol al morir** → Configurable (`revealRoles`)

---

## ⚔️ Reglas de Avalon (Implementadas)

### Roles

| Equipo | Rol | Habilidad |
|--------|-----|-----------|
| **Bien** 🛡️ | **Merlín** | Ve a todos los Mal (excepto Mordred) |
| **Bien** | **Percival** | Ve a Merlín y Morgana (no sabe quién es quién) |
| **Bien** | **Leal** | Sin habilidad especial |
| **Mal** ⚔️ | **Asesino** | Si Bien gana 3 misiones, puede matar a Merlín para ganar |
| **Mal** | **Morgana** | Aparece como Merlín para Percival |
| **Mal** | **Mordred** | Oculto para Merlín (no lo ve) |
| **Mal** | **Esbirro** | Mal genérico, sin habilidad |

### Configuración Opcional (Checkboxes en UI)
- **Percival** (default: on)
- **Morgana** (default: on)
- **Mordred** (default: off)
- **Dama del Lago** (default: on) — Revela alineación de 1 jugador, 1 vez por partida

### Mecánicas de Juego

1. **Reparto de roles** — Server asigna según configuración y #jugadores (5-10)
2. **Fase: Propuesta de Equipo** — Líder rota cada misión, elige N jugadores (tamaño según tabla abajo)
3. **Fase: Votación de Equipo** — Todos votan Aprobar/Rechazar. Mayoría simple aprueba
4. **Si 5 rechazos seguidos** → **Mal gana** (caos)
5. **Fase: Misión** — Jugadores en equipo votan Éxito/Fallo
   - **Bien** solo puede votar **Éxito**
   - **Mal** puede votar **Éxito** o **Fallo** (sabotear)
   - Fallos requeridos según tabla abajo (misión 4 a veces necesita 2)
6. **Victoria Bien** — 3 misiones exitosas → **Pero** Asesino puede matar a Merlín
7. **Victoria Mal** — 3 misiones fallidas O Asesino mata a Merlín O 5 rechazos

### Tabla Misiones (Jugadores → [M1, M2, M3, M4, M5])

| Jugadores | Tamaño Equipo | Fallos Requeridos |
|-----------|---------------|-------------------|
| 5 | [2, 3, 2, 3, 3] | [1, 1, 1, 1, 1] |
| 6 | [2, 3, 4, 3, 4] | [1, 1, 1, 1, 1] |
| 7 | [2, 3, 3, 4, 4] | [1, 1, 1, 2, 1] |
| 8 | [3, 4, 4, 5, 5] | [1, 1, 1, 2, 1] |
| 9 | [3, 4, 4, 5, 5] | [1, 1, 1, 2, 1] |
| 10 | [3, 4, 4, 5, 5] | [1, 1, 1, 2, 1] |

### Chat Secreto
- Jugadores del **Mal** tienen chat secreto **siempre** (no solo de noche)
- Se identifica con badge `🤫 (Mal)`

---

## 🎮 Modos de Juego Mafia

### 🤖 Modo Automático (Recomendado para grupos)
- Cada jugador usa su celular
- Recibe rol **en secreto** via mensaje sistema
- Server avanza fases automáticamente cuando todos actúan
- Aldeanos resuelven `a + b = ?` para confirmar presencia
- **Timer de debate configurable** → Auto-avanza a votación ✅ *Implementado*

### 🎭 Modo Manual (Narrador / Host)
- **Solo el Host** tiene dispositivo
- Host ingresa nombres de jugadores (se crean "jugadores virtuales")
- Host ve **todos los roles al inicio** (pantalla Narrador)
- Sidebar muestra paneles: 🔪 Víctima Mafia | 💉 Protegido Doctor | 🕵️ Investigado Detective
- Host dicta acciones → Server resuelve noche → Host gestiona votación día
- Ideal para mesa física + 1 celular

---

## 🔄 Sistema de Salas

| Característica | Detalle |
|----------------|---------|
| **Código sala** | Corto (ej: `SALA1`, `MIJUEGO`) |
| **Reconexión** | 30 segundos via `localStorage` (`playerId`) |
| **Limpieza auto** | Sala vacía 30s → borra memoria + guarda en `historial_salas.json` |
| **Historial** | JSON con fecha, jugadores, ganador, log completo |

---

## 🎨 UI / UX

- **Tema oscuro** (`#0f172a` base) con acentos **celeste** (`#38bdf8`) y **rojo** (`#f87171`)
- **Responsive:** Mobile-first, sidebar colapsa en < 700px
- **Estados visuales:** Badges de fase, chips de jugadores (vivos/muertos/desconectados)
- **Feedback inmediato:** Botones `selected`/`disabled`, toasts via `systemMessage`

### Pantallas
1. **Selección de Juego** - Cards con hover/touch feedback
2. **Configuración Mafia** - Grid responsive, validación roles ≤ jugadores
3. **Unirse / Crear Sala** - Input room code + nickname
4. **Pantalla de Juego** - Header (fase, conexión, jugadores) + Chat principal + Sidebar dinámica

### ♿ Accesibilidad (WCAG 2.1 AA)
- **ARIA labels/roles** en todos los elementos interactivos
- **`aria-live`** en chat, fase, conexión, mensajes de sistema
- **Focus visible** (`:focus-visible`) solo en navegación teclado
- **Screen reader only** (`.sr-only`) para labels ocultos
- **Touch targets** mínimos 44×44px
- **High contrast** y **Reduced motion** media queries
- **Semantic HTML** (`<header>`, `<main>`, `<nav>`, `<region>`, `<form>`, `<label>`)

### 📱 PWA (Progressive Web App)
- **`manifest.json`** → Instalable en móvil/desktop
- **Service Worker** (`sw.js`) → Cache estático, offline básico
- **Shortcuts** → Acceso directo a crear sala Mafia/Island
- **Auto-update** → Revisa updates cada hora, recarga si hay SW nuevo

---

## 🔌 API Socket (Referencia Rápida)

### Eventos Cliente → Servidor
```js
// Sala
socket.emit('createRoom', { roomId, playerName, gameType, playerId, config })
socket.emit('joinRoom', { roomId, playerName, gameType, playerId })
socket.emit('reconnectRoom', { roomId, playerId, playerName })
socket.emit('leaveRoom')

// Juego
socket.emit('startGame')
socket.emit('nightAction', { actionType: 'mafia'|'doctor'|'detective', targetId })
socket.emit('hostManualVote', { targetId })  // null = saltar
socket.emit('villagerDone')                  // Modo auto: aldeano resolvió math
socket.emit('nextPhase')                     // Host: debate→vote→night / team-proposal→team-vote→mission→assassin
socket.emit('castVote', targetId)
socket.emit('juryVote', finalistId)          // The Island final
socket.emit('restartGame')                   // Host

// Avalon
socket.emit('avalonProposeTeam', targetIds[])      // Líder propone equipo
socket.emit('avalonTeamVote', 'approve'|'reject')  // Votar equipo
socket.emit('avalonMissionVote', 'success'|'fail') // Votar misión (solo Mal puede 'fail')
socket.emit('avalonAssassinKill', targetId)        // Asesino mata
socket.emit('avalonLadyOfTheLake', targetId)       // Dama del Lago

// Chat
socket.emit('chatMessage', text)
socket.emit('whisper', { toId, text })

// Utilidad
socket.emit('getLog')        // Descargar log
socket.emit('checkRoom', { roomId })  // Validar antes de entrar
```

### Eventos Servidor → Cliente
```js
socket.on('roomState', (state) => { /* UI completa reactiva */ })
socket.on('systemMessage', (text) => { /* Toast/log */ })
socket.on('chatMessage', (msg) => { /* Chat público */ })
socket.on('whisper', (msg) => { /* Susurro privado */ })
socket.on('gameOver', (text) => { /* Modal fin */ })
socket.on('clearChat', () => { /* Limpiar chat */ })
socket.on('logData', (logArray) => { /* Descarga .txt */ })
```

### Estructura `roomState`
```js
{
  gameType: 'island' | 'mafia' | 'avalon',
  phase: 'lobby' | 'debate' | 'vote' | 'night' | 'night-manual' | 
         'team-proposal' | 'team-vote' | 'mission' | 'assassin' | 'final',
  config: { mode, players, mafias, doctors, detectives, 
            percival, morgana, mordred, lady, ... },
  players: [{ id, name, alive, isHost, connected, role, team }],
  hostId: string,
  aliveRoles: { mafia: bool, doctor: bool, detective: bool },
  // Avalon-specific:
  currentLeader: string,
  currentMission: number,
  missionHistory: [{ mission, team, success, fails, requiredFails }],
  teamProposal: string[],
  teamVotes: { [playerId]: 'approve'|'reject' },
  missionVotes: { [playerId]: 'success'|'fail' },
  rejectedProposals: number,
  ladyOfTheLake: { used: bool, target: string, holder: string },
  finalists: string[] | null
}
```

---

## 🛠️ Desarrollo

### Estilo de Código
- **Vanilla JS** - Sin build step, sin frameworks
- **Funciones puras** donde posible (`getAlivePlayers`, `addLog`, `checkWinCondition`)
- **Validación servidor** - Nunca confiar en cliente (anti-cheat)
- **Comentarios en español** - Código auto-documentado
- **Modularidad** - Separación de responsabilidades por archivo

### Agregar un Juego Nuevo
1. Añadir card en `index.html` (`data-game="nuevo"`)
2. Crear `js/nuevoLogic.js` con lógica del juego
3. En `server.js`: importar y wirear en `startGame` / `nextPhase`
4. En `client.js`: manejar `roomState.gameType === 'nuevo'` en UI
5. Añadir pantalla config si necesita (`nuevo-config-screen`)
6. Actualizar `roomState` structure en `roomManager.js` broadcast

### Testing Manual
```bash
# Terminal 1
npm start

# Terminal 2 (otra pestaña/ventana/celular)
# Abrir http://localhost:3000
# Crear sala → Unirse desde 2+ dispositivos
```

---

## 📋 Estado del Backlog

### ✅ **Completados (esta sesión)**
| # | Mejora | Archivo(s) |
|---|--------|------------|
| 1 | **Fix: Detective muerto → investigación se pierde** | `js/mafiaLogic.js:302-333` |
| 2 | **Timer de debate configurable** (`config.debateTime`) | `js/mafiaLogic.js` + `js/roomManager.js` |
| 3 | **Modularizar `server.js`** | `js/roomManager.js`, `js/mafiaLogic.js`, `js/islandLogic.js` |
| 4 | **PWA** (`manifest.json` + `sw.js`) | `public/manifest.json`, `public/sw.js` |
| 5 | **Accesibilidad** (ARIA, focus-visible, sr-only, touch targets) | `public/index.html`, `public/style.css` |
| 6 | **Avalon completo** (roles, misiones, sabotaje, Asesino, Dama del Lago, modos Auto/Manual) | `js/avalonLogic.js`, `js/client.js`, `public/index.html`, `public/style.css` |

### 🟡 **Pendientes - Mejoras de Calidad**
| # | Mejora | Descripción |
|---|--------|-------------|
| 6 | **Sonidos/notificaciones** | Audio cues para fase noche, tu turno, game over |
| 7 | **Tests unitarios** | Jest para `checkWinCondition`, `resolveNight`, `startMafiaGame` |
| 8 | **TypeScript** | Migrar `server.js` / `client.js` a TS para type safety |

### 🟢 **Features Deseables**
| # | Feature | Detalle |
|---|---------|---------|
| 9 | **Modo Espectador** | Unirse sin jugar, ver todo (roles, chat mafia) |
| 10 | **Historial web** | Página `/historial` leyendo `historial_salas.json` |
| 11 | **Configuración persistente** | Guardar prefs Mafia en localStorage |
| 12 | **Chat Mafias persistente** | Ver historial chat mafia al reconectar |
| 13 | **Animaciones CSS** | Transiciones fase, entrada/salida jugadores |
| 14 | **Internacionalización** | i18n (es/en) para textos UI |

### 🔵 **Refactors Técnicos Futuros**
| # | Refactor | Beneficio |
|---|----------|-----------|
| 15 | **Event-driven architecture** | `EventEmitter` para fases, desacoplar lógica |
| 16 | **State machine explícita** | `PhaseManager` con transiciones válidas |
| 17 | **Client state management** | Pequeño store (Redux-lite) en vez de variables sueltas |

### 🗑️ **Quitar / Simplificar (Low Priority)**
| Elemento | Razín | Acción |
|----------|-------|--------|
| `mathQuestion` para aldeanos (auto) | UX confusa, no previene AFK real | Opcional via config o quitar |
| `declare-winner-btn` (Host) | Solo para debugging, `gameOver` es auto | Mover a panel admin oculto o quitar |
| `historial_salas.json` plano | No escalable, sin índices | SQLite / better-sqlite3 si crece |
| `start.bat` hardcoded Cloudflare | Solo funciona en Windows del dueño | Documentar `cloudflared tunnel` manual |

---

## 📄 Licencia
MIT - Libre para uso personal, familiar y educativo.

---

## 🤝 Contribuir
1. Fork → Rama `feature/nueva-cosa`
2. Cambios quirúrgicos (ver `CLAUDE.md` reglas)
3. PR con descripción clara + screenshots si UI

---

> **Nota para IAs:** Leer `CLAUDE.md` para contexto completo de desarrollo, convenciones y reglas estrictas de edición.