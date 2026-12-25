# VULN-07 — HTTP en texto plano, IDs predecibles y hallazgos menores

**Estado:** Confirmado (análisis de código y pruebas)
**Severidad:** Media (contexto) / Baja (hallazgos aislados)
**CWE:** CWE-319 (Cleartext Transmission of Sensitive Information), CWE-338 (Use of Cryptographically Weak PRNG), CWE-79 (XSS)
**Archivos:** `server.js`, `public/gm.js`, `public/index.html`, `public/app.js`, `start.bat`

---

## Descripción

El servidor expone el juego por HTTP en texto plano (puerto 3000, `0.0.0.0`). El cifrado TLS lo proporciona únicamente el túnel cloudflared (`start.bat`), lo que significa que el tráfico entre el cliente y el servidor local viaja sin cifrar si alguien accede directamente a `http://localhost:3000` o por la red LAN.

Además, se identificaron los siguientes hallazgos de menor gravedad:

- **IDs de jugador predecibles en modo Game Master local:** `gm.js`, `island_gm.js` y `avalon_gm.js` usan `Math.random()` para generar IDs de jugador, que no es un generador criptográficamente seguro.
- **Nombres de jugador almacenados en `localStorage` sin sanitización persistente:** los nombres se guardan y se renderizan sin escapado en ciertas vistas, lo que permite XSS persistente si un atacante logra que un usuario guarde un nombre con JavaScript.
- **Scripts cargados sin Subresource Integrity (SRI):** `index.html` carga 8 archivos `.js` sin atributo `integrity`, permitiendo que un comprometimiento del servidor o un MITM altere los scripts entregados.
- **`innerHTML` sin sanitización en `app.js`:** `window.MafiaUI.toast()` usa `innerHTML` para mostrar mensajes; aunque los mensajes provienen del servidor, un servidor comprometido o un MITM podría inyectar HTML malicioso.

## Evidencia de código

**`server.js`** — `server.listen(PORT, '0.0.0.0')` (línea ~2230) expone HTTP en texto plano en todas las interfaces.

**`public/gm.js`** (y `island_gm.js`, `avalon_gm.js`) — uso de `Math.random()` para generar IDs de jugador en modo local (no criptográficamente seguro; aceptable solo por ser local, pero innecesariamente predecible).

**`public/index.html`** — `<script src="audio.js">` etc. sin atributo `integrity` ni `crossorigin`.

**`public/app.js`** — `MafiaUI.toast()` usa `innerHTML` para renderizar mensajes.

**`start.bat`** — lanza `cloudflared tunnel --url http://localhost:3000`, exponiendo el servidor HTTP local a internet público.

## Prueba de concepto (PoC)

- `curl http://localhost:3000/` responde `200` por HTTP en texto plano (confirmado).
- `index.html` carga scripts sin `integrity` (confirmado por lectura del archivo).
- Los IDs en modo GM local se generan con `Math.random()` (confirmado por lectura de `gm.js`).

## Impacto

- **Intercepción de tráfico:** en la red local, un atacante con posición de MITM puede leer y modificar el tráfico HTTP (nombres de jugador, votos, estados de partida).
- **XSS persistente:** un nombre malicioso guardado en `localStorage` puede ejecutar JavaScript en el navegador de otros jugadores que vean ese nombre renderizado.
- **Entrega de scripts alterados:** sin SRI, un atacante que comprometa el servidor o la red puede servir JavaScript malicioso a todos los clientes.
- Aunque cloudflared termina TLS, la exposición directa por HTTP en `0.0.0.0` deja una vía de ataque en red local.

## Solución recomendada

1. **Forzar HTTPS o restringir a localhost:** si el juego solo se usa localmente, escuchar solo en `127.0.0.1`. Si se expone por cloudflared, asegurar que el servidor local no sea accesible directamente desde la LAN o usar un certificado autofirmado local para cifrar el tramo local.
2. **Reemplazar `Math.random()` por `crypto.randomBytes()` / `crypto.randomInt()`** para generar IDs de jugador, incluso en modo local.
3. **Sanitizar nombres de jugador** al guardar en `localStorage` y al renderizar (usar `textContent` en lugar de `innerHTML`, o escapar HTML).
4. **Agregar atributo `integrity` (SRI)** a todos los `<script src="...">` en `index.html`.
5. **Reemplazar `innerHTML` por `textContent`** en `MafiaUI.toast()` y cualquier renderizado de mensajes dinámicos.

Referencia: `server.js` (escucha en `0.0.0.0`), `public/gm.js`, `public/index.html`, `public/app.js`, `start.bat`.
