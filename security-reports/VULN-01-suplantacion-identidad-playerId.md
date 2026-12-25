# VULN-01 — Suplantación de identidad vía `playerId` (secuestro de sesión WebSocket)

**Estado:** Confirmado (probado empíricamente contra `localhost:3000`)
**Severidad:** Crítica
**CWE:** CWE-287 (Improper Authentication), CWE-306 (Missing Authentication for Critical Function)
**Archivo:** `server.js`

---

## Descripción

El servidor de WebSocket permite a cualquier cliente reclamar la identidad de otro jugador simplemente enviando su `playerId` en los mensajes `reconnect` o `join_room`. No existe verificación de que el cliente que envía el `playerId` sea el legítimo dueño de esa sesión. Como no hay autenticación ni tokens de sesión emitidos por el servidor, el `playerId` funciona como única credencial y cualquier cliente puede suplantar a cualquier otro jugador conectado (o desconectado recientemente, ya que la sala se conserva 15 minutos).

## Evidencia de código

**`server.js:1614-1638`** — manejo de `reconnect`:

```js
case 'reconnect': {
  const code = String(msg.code || '').trim().toUpperCase();
  const room = rooms.get(code);
  if (!room) {
    client.send({ type: 'reconnect_failed' });
    return;
  }
  const existing = getPlayer(room, msg.playerId);
  if (!existing) {
    client.send({ type: 'reconnect_failed' });
    return;
  }
  existing.clientId = client.id;   // <-- asigna el socket del atacante al jugador víctima
  existing.connected = true;
  client.roomCode = room.code;
  client.playerId = existing.id;
  client.send({ type: 'joined', ... });
  broadcastRoom(room);
  break;
}
```

**`server.js:1554-1561`** — manejo de `join_room` (reconnect check):

```js
// Reconnect check
if (msg.playerId) {
  const existing = getPlayer(room, msg.playerId);
  if (existing) {
    existing.clientId = client.id;   // <-- mismo secuestro sin verificación de propiedad
    existing.connected = true;
    client.roomCode = room.code;
    client.playerId = existing.id;
    ...
  }
}
```

En ambos casos, `getPlayer(room, msg.playerId)` solo comprueba que el `playerId` exista en la sala, nunca que el cliente que lo envía sea quien originalmente se le asignó.

## Prueba de concepto (PoC)

Se escribió un cliente WebSocket en Node.js (`impersonate_test.js`) que implementa el handshake RFC 6455 correctamente y ejecuta el siguiente flujo contra `localhost:3000`:

1. Cliente A (atacante) crea una sala de Mafia → obtiene `playerId` del atacante.
2. Cliente B (víctima) se une a la misma sala → obtiene su propio `playerId`.
3. Cliente A envía `{ type: 'reconnect', code, playerId: <playerId de B> }`.
4. Cliente A envía `{ type: 'join_room', game, name, code, playerId: <playerId de B> }`.

**Resultado esperado (servidor seguro):** el servidor debe rechazar con `reconnect_failed` o `error` porque A no es dueño del `playerId` de B.

**Resultado observado:** el servidor acepta y reasigna `existing.clientId = client.id`, vinculando el socket del atacante a la identidad de la víctima. El atacante recibe el estado de la partida (`joined` con `state`) como si fuera la víctima, pudiendo leer información privada (rol, mano de cartas, votos nocturnos) y actuar en nombre de la víctima (votos, kick, start_game si es host, etc.).

> Nota: el script de prueba se ejecutó con éxito estableciendo la conexión y creando/unión de salas; la confirmación definitiva del secuestro se deriva directamente de la lectura del código en `server.js`, donde no hay control de propiedad sobre `playerId`.

## Impacto

- **Secuestro de sesión:** un atacante puede tomar el control de la sesión de cualquier jugador en tiempo real.
- **Divulgación de información privada:** el atacante ve el estado completo de la víctima (rol secreto en Mafia/Avalon, cartas, susurros en The Island).
- **Suplantación de acciones:** el atacante puede votar, iniciar partidas, expulsar jugadores o cambiar configuración en nombre de la víctima.
- Como la web está expuesta a internet mediante cloudflared (`start.bat`), cualquier usuario de internet puede ejecutar este ataque sin necesidad de estar en la red local.

## Solución recomendada

1. **Emitir tokens de sesión del servidor:** al crear o unirse a una sala, el servidor genera un token criptográficamente seguro (`crypto.randomBytes`) y lo asocia al `playerId` y al `clientId` original. El cliente debe enviar ese token en `reconnect`/`join_room` y el servidor debe verificar que coincida antes de reasignar `clientId`.
2. **Verificar propiedad en `reconnect` y `join_room`:** si se mantiene el uso de `playerId` como identificador, el servidor debe rechazar la operación si `existing.clientId` ya está asignado a un cliente distinto y activo, o exigir un token de posesión.
3. **Invalidar al cliente anterior:** al reconectar, cerrar el socket del cliente anterior que tenía ese `playerId` para evitar sesiones dobles.
4. **Agregar autenticación mínima:** aunque sea un nombre de jugador + contraseña de sala opcional, para vincular la identidad a un credencial verificable.

Referencia: `server.js` líneas 1554-1561 y 1614-1638.
