# VULN-06 — Ausencia de autenticación y rate limiting

**Estado:** Confirmado (análisis de código y pruebas)
**Severidad:** Crítica
**CWE:** CWE-287 (Improper Authentication), CWE-807 (Reliance on Untrusted Inputs in a Security Decision), CWE-770 (Missing Rate Limiting)
**Archivo:** `server.js`

---

## Descripción

El servidor no implementa ningún mecanismo de autenticación ni autorización. No hay nombres de usuario con contraseña, no hay tokens de sesión, no hay cookies seguras y no hay rate limiting. Cualquier cliente puede crear salas, unirse a salas ajenas, expulsar jugadores, iniciar partidas y cambiar configuración sin restricciones. Además, no hay límites de conexión ni de mensajes por cliente, lo que permite agotar los recursos del servidor (denegación de servicio) o forzar salas mediante pruebas de códigos.

## Evidencia de código

**`server.js:1520`** — `dispatchMessage` procesa acciones sensibles (`kick_player`, `start_game`, `update_settings`, `night_vote`, `day_vote`, etc.) basándose únicamente en `client.playerId` y `room.hostId`, ambos suministrados o derivados del cliente sin validación criptográfica.

**`server.js:2211-2217`** — al conectar, el servidor asigna un `client.id` interno pero no emite ningún token de sesión al cliente; el cliente provee su propio `playerId` en `reconnect`/`join_room` (ver VULN-01).

**Ausencia de rate limiting:** no se encuentra en `server.js` ningún control de frecuencia de conexiones WebSocket, de mensajes por cliente, de creación de salas ni de intentos de unión por código.

## Prueba de concepto (PoC)

- Se confirmó que un cliente puede conectar y crear salas sin autenticación (`impersonate_test.js`, `ws_test.js`).
- Se confirmó que no hay límite de velocidad: se pueden abrir múltiples conexiones WebSocket concurrentes y enviar mensajes sin recibir `429 Too Many Requests` ni cierre del servidor.
- Un atacante puede intentar unir_sala a códigos aleatorios de 4 caracteres sin restricción (forzamiento de salas).

## Impacto

- **Secuestro de salas y partidas:** cualquier jugador puede expulsar al host (`kick_player`) o iniciar partidas sin ser el host legítimo si conoce o adivina el `playerId`.
- **Denegación de servicio:** un atacante puede abrir miles de conexiones WebSocket o enviar miles de mensajes para agotar memoria y CPU del servidor (estado en memoria `Map` sin límites).
- **Forzamiento de salas:** sin rate limiting, un atacante puede probar códigos de sala hasta encontrar uno activo y unirse sin invitación.
- Al estar expuesto a internet vía cloudflared, todos estos ataques son ejecutables por cualquier usuario de internet.

## Solución recomendada

1. **Agregar autenticación mínima:** aunque sea opcional, un token de sesión emitido por el servidor tras crear/unirse a una sala, verificable en `reconnect` y acciones sensibles.
2. **Implementar rate limiting:** limitar conexiones WebSocket concurrentes por IP, mensajes por cliente por segundo, creación de salas por IP y attempts de `join_room` por código.
3. **Validar autorización en acciones sensibles:** `kick_player` y `start_game` deben verificar que `client.playerId === room.hostId` (o que el cliente tenga rol de host), no solo confiar en `playerId` enviado.
4. **Limitar el tamaño del `Map` de salas** y agregar limpieza agresiva de salas inactivas.

Referencia: `server.js` líneas 1520-1720 y 2211-2217.
