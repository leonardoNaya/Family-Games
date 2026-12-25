# VULN-03 — WebSocket upgrade aceptado en cualquier ruta (path)

**Estado:** Confirmado (probado empíricamente contra `localhost:3000`)
**Severidad:** Media
**CWE:** CWE-284 (Improper Access Control)
**Archivo:** `server.js`

---

## Descripción

El servidor acepta el upgrade a WebSocket en cualquier ruta del servidor, no solo en un endpoint dedicado (por ejemplo `/ws`). Se confirmó que un handshake hacia `/../server.js` también recibe `101 Switching Protocols`. Esto amplía innecesariamente la superficie de ataque: cualquier ruta del servidor puede usarse como entrada al protocolo WebSocket, evitando controles de acceso que se pudieran aplicar por ruta.

## Evidencia de código

**`server.js:176`** — `attachWebSocket(server, onConnection)` registra el upgrade globalmente sin restringir por `url.pathname`. No hay comprobación del path antes de aceptar el handshake.

**Prueba empírica:** se envió un handshake WebSocket con path `/../server.js` y el servidor respondió `101 Switching Protocols`, aceptando el upgrade en una ruta que no es un endpoint WebSocket legítimo.

## Impacto

- Superficie de ataque WebSocket expandida a todo el servidor HTTP.
- Posible confusión de rutas o bypass de controles de acceso basados en path si en el futuro se agregan middlewares de autenticación por ruta.
- Un atacante puede usar rutas inesperadas para enmascarar tráfico WebSocket malicioso en logs o filtros de red.

## Solución recomendada

1. **Restringir el upgrade WebSocket a un único path** (por ejemplo `/ws` o `/game`). En el manejador de upgrade del servidor HTTP, revisar `req.url` y responder `404` o `403` si el path no es el esperado.
2. Rechazar explícitamente rutas que contengan `..` o intentos de traversal antes del upgrade.

Referencia: `server.js` línea 176 y entorno de `attachWebSocket`.
