# VULN-02 — No validación de Origen en el handshake WebSocket (Cross-Origin WebSocket hijacking)

**Estado:** Confirmado (probado empíricamente contra `localhost:3000`)
**Severidad:** Alta
**CWE:** CWE-346 (Origin Validation Error), CWE-942 (Overly Permissive Cross-domain Whitelist)
**Archivo:** `server.js`

---

## Descripción

El servidor acepta el handshake WebSocket (responde `101 Switching Protocols`) independientemente del encabezado `Origin` que envíe el cliente. Un atacante puede montar una página maliciosa en `https://evil.com` que abra una WebSocket hacia `http://<servidor-víctima>:3000/` y, desde el navegador de un visitante, ejecutar acciones en las salas de juego como si fuera ese visitante. Dado que no hay autenticación ni tokens CSRF, el navegador envía la conexión sin restricciones y el servidor la trata como legítima.

## Evidencia de código

**`server.js:176`** — `attachWebSocket` no inspecciona el encabezado `Origin` de la solicitud de upgrade. Se acepta cualquier `Origin`, incluyendo `https://evil.com`.

**`server.js:2211-2217`** — al aceptar la conexión, el servidor envía inmediatamente un mensaje `welcome` con `lanUrls` (direcciones IP internas de la red), entregando información interna al origen atacante sin validar quién lo solicita.

## Prueba de concepto (PoC)

Se escribió un cliente WebSocket en Node.js (`ws_test.js`) que realiza el handshake RFC 6455 enviando:

```
Sec-WebSocket-Key: <base64 aleatorio>
Origin: https://evil.com
```

**Resultado observado:** el servidor responde `101 Switching Protocols` y completa el handshake. No hay rechazo basado en `Origin`.

En un escenario real con navegador, una página en `https://evil.com` con el siguiente JavaScript lograría conectar:

```js
const ws = new WebSocket('ws://<servidor-víctima>:3000/');
// desde el navegador, el navegador envía Origin: https://evil.com automáticamente
ws.onopen = () => ws.send(JSON.stringify({ type: 'create_room', game: 'mafia', name: 'Atacante' }));
```

## Impacto

- **Cross-Origin WebSocket hijacking:** un sitio malicioso puede crear salas, unirse a salas existentes, enviar votos, iniciar partidas y expulsar jugadores en nombre de víctimas que visiten la página atacante mientras tengan la pestaña del juego abierta o incluso sin ella (si el servidor no valida origen).
- **Divulgación de red interna:** el mensaje `welcome` incluye `lanUrls` con las direcciones IP internas del servidor, facilitando reconocimiento de red interna.
- Al estar expuesto a internet vía cloudflared, cualquier sitio en internet puede lanzar este ataque contra los visitantes del juego.

## Solución recomendada

1. **Validar `Origin` en el handshake WebSocket:** en `attachWebSocket`, leer el encabezado `Origin` de la solicitud HTTP y permitir únicamente orígenes de confianza (por ejemplo, el mismo host del juego o dominios explícitamente autorizados). Rechazar con `403 Forbidden` cualquier otro.
2. **Validar `Host`** para evitar ataques de host-header injection.
3. **No enviar `lanUrls` automáticamente** en el `welcome`; o al menos no exponer direcciones IP internas sin validar el origen.
4. Considerar un token CSRF por sesión para operaciones sensibles (start_game, kick_player, etc.).

Referencia: `server.js` líneas 176 y 2211-2217.
