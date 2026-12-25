# SECURITY-SUMMARY.md — Informe ejecutivo de revisión de seguridad

**Proyecto:** Familygames (Mafia / The Island / Avalon)
**Servidor:** `server.js` (Node.js, cero dependencias, puerto 3000)
**Exposición:** Internet público vía cloudflared tunnel (`start.bat`)
**Fecha del informe:** 2026-12-25
**Rama:** `configuracion-inicial`
**Repositorio:** `https://github.com/leonardoNaya/Family-Games.git`

---

## Alcance de la revisión

Se revisó exhaustivamente el servidor (`server.js`, ~68 KB) y los clientes web (`public/`): `index.html`, `app.js`, `audio.js`, `mp.js`, `gm.js`, `island_gm.js`, `avalon_gm.js`, `island_mp.js`, `avalon_mp.js`. Se realizaron pruebas reales contra el servidor local (`localhost:3000`): handshake WebSocket RFC 6455, path traversal, headers de seguridad, endpoint `/api/info`, validación de `Origin`, y suplantación de identidad vía `playerId`.

> Todas las pruebas fueron realizadas sobre una copia local autorizada por el usuario. El servidor fue levantado localmente para validar cada hallazgo empíricamente.

---

## Resumen de vulnerabilidades

| ID | Vulnerabilidad | Severidad | Estado |
|----|----------------|-----------|--------|
| VULN-01 | Suplantación de identidad vía `playerId` (secuestro de sesión WebSocket) | **Crítica** | Confirmado (código + prueba) |
| VULN-06 | Ausencia de autenticación y rate limiting | **Crítica** | Confirmado (código) |
| VULN-02 | No validación de Origen en el handshake WebSocket | **Alta** | Confirmado (prueba) |
| VULN-04 | Falta de headers de seguridad HTTP (CSP, HSTS, X-Frame-Options, etc.) | **Alta** | Confirmado (prueba) |
| VULN-03 | WebSocket upgrade aceptado en cualquier ruta | Media | Confirmado (prueba) |
| VULN-05 | Divulgación de IPs LAN vía `/api/info` | Media | Confirmado (prueba) |
| VULN-07 | HTTP en texto plano, IDs predecibles, SRI ausente, innerHTML | Media/Baja | Confirmado (código + prueba) |

---

## Hallazgo más crítico: secuestro de sesión (VULN-01 + VULN-06)

El servidor permite a **cualquier cliente reclamar la identidad de cualquier otro jugador** enviando su `playerId` en `reconnect` o `join_room`. No hay verificación de propiedad, no hay tokens de sesión ni autenticación. Un atacante puede:

1. Leer información privada de la víctima (rol secreto en Mafia/Avalon, cartas, susurros en The Island).
2. Actuar en nombre de la víctima (votar, iniciar partidas, expulsar jugadores).
3. Tomar el control total de la sesión si es el host (`start_game`, `kick_player`).

Esto es posible porque `server.js:1614-1638` (`reconnect`) y `server.js:1554-1561` (`join_room`) reasignan `existing.clientId = client.id` sin comprobar que el cliente que envía el `playerId` sea el dueño original.

---

## Soluciones recomendadas (orden de prioridad)

### Inmediato (antes de seguir exponiendo a internet)

1. **Emitir y verificar tokens de sesión del servidor** (`crypto.randomBytes`) en `create_room`, `join_room` y `reconnect`. Rechazar cualquier `reconnect`/`join_room` que no presente el token válido del jugador.
2. **Verificar propiedad de `playerId`** en `reconnect` y `join_room`: el servidor debe rechazar si el `clientId` actual no coincide con el dueño del `playerId`.
3. **Validar `Origin` en el handshake WebSocket** (`attachWebSocket`, `server.js:176`): permitir solo orígenes de confianza; rechazar `https://evil.com` y otros con `403`.
4. **Agregar headers de seguridad HTTP:** `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`.
5. **Eliminar o restringir `/api/info`** para que no exponga direcciones IP internas de la LAN.
6. **Implementar rate limiting:** conexiones WS concurrentes, mensajes por cliente, creación de salas, intentos de `join_room`.

### Corto plazo

7. **Restringir upgrade WebSocket a una ruta dedicada** (ej. `/ws`).
8. **Reemplazar `Math.random()` por `crypto.randomBytes()` / `crypto.randomInt()`** para IDs de jugador (incluyendo modo Game Master local).
9. **Sanitizar nombres de jugador** y usar `textContent` en lugar de `innerHTML` en `app.js` (`toast`).
10. **Agregar SRI (`integrity`)** a los `<script src>` en `index.html`.
11. **Escuchar solo en `127.0.0.1`** si no se necesita acceso directo LAN, o agregar TLS local.

---

## Próximos pasos

1. Revisar cada reporte individual en `security-reports/VULN-01.md` … `VULN-07.md`.
2. Aplicar los parches en `server.js` y `public/` según las soluciones recomendadas.
3. Volver a ejecutar las pruebas de validación (handshake WS con `Origin` spoofed, `playerId` ajeno, `/api/info`, headers, path traversal).
4. Commit y push a la rama `configuracion-inicial` (o a una rama de seguridad dedicada).
5. Considerar abrir un Pull Request de `configuracion-inicial` a `main` tras aplicar los fixes.

---

## Archivos del informe

- `security-reports/SECURITY-SUMMARY.md` — este resumen
- `security-reports/VULN-01-suplantacion-identidad-playerId.md`
- `security-reports/VULN-02-no-validacion-Origen-WebSocket.md`
- `security-reports/VULN-03-WS-upgrade-cualquier-path.md`
- `security-reports/VULN-04-falta-headers-seguridad.md`
- `security-reports/VULN-05-info-IPs-LAN-api-info.md`
- `security-reports/VULN-06-sin-autenticacion-rate-limiting.md`
- `security-reports/VULN-07-HTTP-texto-plano-ID-menores.md`
