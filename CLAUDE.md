# The Island Party - CLAUDE.md

## 🎮 Descripción del Proyecto
Plataforma web para jugar juegos de mesa/roles en familia desde el celular o la computadora. **Sin base de datos**, todo se maneja en memoria con sincronización en tiempo real vía WebSockets (Socket.io).

## 🏗️ Arquitectura (Modularizada)
- **Entry Point:** `js/server.js` - Express + Socket.io + wiring de módulos
- **Módulos Backend:**
  - `js/roomManager.js` - Gestión de salas, jugadores, historial, broadcast, timers
  - `js/mafiaLogic.js` - Lógica completa Mafia (roles, fases noche/día, win conditions, timer debate)
  - `js/islandLogic.js` - Lógica The Island (votaciones, jurado, finalistas)
- **Frontend:** `public/index.html`, `js/client.js`, `public/style.css`
- **PWA:** `public/manifest.json`, `public/sw.js` (Service Worker)

## 🎮 Juegos Implementados

### 1. The Island (Funcionando ✅)
- Deducción social, votaciones secretas, eliminación, "jurado final" de eliminados
- Chat público y susurros privados
- Matemática para aldeanos en fase nocturna (anti-AFK)

### 2. Mafia (Funcionando ✅)
**Dos modos configurables:**
- **Modo Automático:** Jugadores usan celular, reciben rol en secreto, servidor maneja fases noche/día + **timer debate auto**
- **Modo Manual (Narrador):** Solo Host juega desde su dispositivo. Ingresa nombres manualmente (jugadores virtuales). Host actúa como Narrador e ingresa acciones (mafia mata, doctor cura, detective investiga, pueblo lincha) via paneles en sidebar

### 3. Avalon / The Resistance (Funcionando ✅)
**Dos modos configurables (igual que Mafia):**
- **Modo Automático:** Jugadores usan celular, reciben rol en secreto, servidor maneja fases (propuesta→voto→misión→asesino) + chat secreto para el Mal
- **Modo Manual (Narrador):** Host ingresa nombres, gestiona selección de equipo, votación, resolución de misión y fase del Asesino via paneles en sidebar

**Roles:**
- **Bien:** Merlín (ve mal menos Mordred), Percival (ve Merlín/Morgana), Leal (genérico)
- **Mal:** Asesino (mata a Merlín al final para ganar), Morgana (aparece como Merlín para Percival), Mordred (oculto para Merlín), Esbirro (mal genérico)
- **Opcional:** Dama del Lago (revela alineación de un jugador, una vez por partida)

**Mecánicas:**
- 5 misiones con tamaños y fallos requeridos según jugadores (5-10)
- Líder rota cada misión; propone equipo → votación (todos aprueban/rechazan)
- Si 5 rechazos seguidos → Mal gana
- En misión: Bien solo "Éxito", Mal puede "Fallo" (sabotear)
- 3 éxitos → Bien gana (pero Asesino puede matar Merlín)
- 3 fallos → Mal gana
- Chat secreto: jugadores del Mal se comunican siempre (no solo noche)

## ⚙️ Reglas Mafia a Respetar
- **Roles:** Mafias, Doctor, Detective, Aldeanos
- **Detective:** Investiga. Si descubre última mafia viva → Pueblo gana auto. Si mafia mata detective y doctor NO protege → **reporte se pierde** (fix aplicado)
- **Doctor:** Cooldown configurable. No puede proteger misma persona 2 noches seguidas
- **Empates:** Nadie muere (o se salta acción)
- **Roles muertos:** Paneles desaparecen del Host en modo manual; servidor no exige esas acciones para avanzar noche
- **Victoria:** Pueblo gana si elimina todas mafias. Mafia gana si iguala/supera ciudadanos
- **Timer Debate:** Configurable (`config.debateTime`, default 3 min) → auto-avanza a votación

## 🔄 Sistema de Salas y Reconexión
- Salas por código corto (ej: SALA1)
- Reconexión 30s via `localStorage` (playerId)
- Sala vacía 30s → borra y guarda historial en `historial_salas.json`

## 🛠️ Stack Técnico
- Node.js + Express + Socket.io
- Vanilla JS (sin frameworks frontend)
- CSS custom properties, responsive (mobile-first)
- Persistencia simple: JSON file (`historial_salas.json`)
- **PWA:** manifest.json + Service Worker (cache estático, offline básico)
- **Accesibilidad:** WCAG 2.1 AA (ARIA, focus-visible, sr-only, touch targets 44px, high contrast, reduced motion)

## 📁 Archivos Clave
| Archivo | Descripción |
|---------|-------------|
| `js/server.js` | Entry point: Express, Socket.io, wiring módulos, conexión/disconexión |
| `js/roomManager.js` | Salas CRUD, jugadores, historial JSON, broadcast, timers, limpieza |
| `js/mafiaLogic.js` | Lógica Mafia: roles, noche, votación, win conditions, timer debate |
| `js/islandLogic.js` | Lógica The Island: votación, jurado, finalistas, gameOver |
| `js/avalonLogic.js` | Lógica Avalon: roles, misiones, propuestas, votación, asesino, Dama del Lago |
| `js/client.js` | Cliente: UI state, socket events, renderizado, acciones usuario |
| `public/index.html` | 3 pantallas + sidebar dinámico + PWA + a11y (ARIA, semantic HTML) |
| `public/style.css` | Dark theme, responsive, a11y (focus-visible, sr-only, media queries) |
| `public/manifest.json` | PWA manifest (installable, shortcuts) |
| `public/sw.js` | Service Worker (cache first static, network first HTML) |
| `package.json` | Dependencias: express, socket.io |
| `start.bat` | Lanza server + cloudflared tunnel (Windows) |

## 🚀 Comandos
```bash
npm start          # Inicia servidor en puerto 3000
start.bat          # Lanza server + tunnel Cloudflare (Windows)
```

## 🔌 Eventos Socket Principales

### Cliente → Servidor
- `createRoom` - Crear sala (con config Mafia/Avalon opcional)
- `joinRoom` - Unirse a sala existente
- `reconnectRoom` - Reconexión con playerId guardado
- `startGame` - Host inicia partida
- `nightAction` - Acción nocturna (mafia/doctor/detective)
- `hostManualVote` - Host manual lincha/salta votación
- `villagerDone` - Aldeano resolvió matemática (auto mode)
- `nextPhase` - Host avanza fase (debate→vote→night / team-proposal→team-vote→mission→assassin)
- `castVote` - Voto público en fase vote (Mafia/Island)
- `juryVote` - Voto jurado (The Island final)
- `restartGame` - Host reinicia sala
- `chatMessage` / `whisper` - Chat público/privado
- `getLog` - Descargar log partida
- `leaveRoom` - Salir de sala
- `avalonProposeTeam` - Líder propone equipo (array targetIds)
- `avalonTeamVote` - Votar equipo: 'approve' | 'reject'
- `avalonMissionVote` - Votar misión: 'success' | 'fail' (solo Mal puede 'fail')
- `avalonAssassinKill` - Asesino elige objetivo (targetId)
- `avalonLadyOfTheLake` - Portador usa Dama del Lago (targetId)

### Servidor → Cliente
- `roomState` - Estado completo sala (players, phase, config, roles vivos, currentLeader, teamProposal, missionHistory, currentMission, rejectedProposals, ladyOfTheLake)
- `systemMessage` - Mensajes sistema (rol, muertes, votos, errores, info fases Avalon)
- `chatMessage` / `whisper` - Chat
- `gameOver` - Fin de partida
- `clearChat` - Limpiar chat al reiniciar
- `logData` - Array de log para descarga

## ⚠️ Reglas Estrictas para Cambios
1. **Cambios quirúrgicos:** Solo líneas necesarias, no reescribir archivos completos
2. **Formato:** Mostrar bloque original → bloque corregido con explicación breve
3. **Estilo actual:** Funciones puras, `io.to()`, `socket.emit()`, validaciones servidor
4. **UI changes:** Indicar ID/clase CSS a modificar
5. **Seguridad:** Validar todo en servidor (anti-cheat)
6. **Modularidad:** Lógica de juego en `js/*Logic.js`, gestión salas en `roomManager.js`

## 🐛 Issues Conocidos / Deuda Técnica
- Ver sección "Estado del Backlog" en README.md
- Validación de config Mafia: suma roles ≤ jugadores (parcial en UI)
- Modo manual: Host ve roles al inicio (intencional para Narrador)
- Reconexión: playerId en localStorage (sin autenticación real/expiración)
- `mathQuestion` aldeanos: UX confusa, evaluar quitar o hacer opcional

## 📝 Convenciones
- Nomenclatura: camelCase JS, kebab-case CSS/HTML IDs
- Comentarios en español
- Logs con timestamp `es-AR`
- Estados fase: `lobby` | `debate` | `vote` | `night` | `night-manual` | `team-proposal` | `team-vote` | `mission` | `assassin` | `final`
- Touch targets mínimos: 44×44px
- Focus visible solo en navegación teclado (`:focus-visible`)