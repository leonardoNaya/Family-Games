# VULN-04 — Falta de headers de seguridad HTTP

**Estado:** Confirmado (probado empíricamente contra `localhost:3000`)
**Severidad:** Alta
**CWE:** CWE-693 (Protection Mechanism Failure), CWE-1021 (Missing Security Header)
**Archivo:** `server.js`, `public/index.html`

---

## Descripción

El servidor HTTP no envía ninguno de los headers de seguridad modernos. Se verificó que `index.html` y `app.js` devuelven `200 OK` sin `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options` ni `X-Frame-Options`. Esto deja a los clientes expuestos a clickjacking, MIME sniffing, inyección de contenido mediante ejecución de scripts no autorizados y, al no haber HSTS, a downgrade de conexión (aunque el servidor mismo sea HTTP, el túnel cloudflared termina en HTTPS y los usuarios acceden por HTTPS).

## Evidencia de código

**`server.js:2194-2208`** — `fs.readFile` envía el archivo con solo `Content-Type`. No se agregan headers de seguridad en ninguna respuesta.

**`public/index.html`** — no declara `<meta http-equiv="Content-Security-Policy">` ni atributos `integrity` en los `<script src="...">` (carga 8 scripts JS sin verificación de integridad).

## Prueba de concepto (PoC)

```bash
curl -s -D - http://localhost:3000/ | grep -iE "content-security-policy|strict-transport|x-frame-options|x-content-type"
```

**Resultado observado:** ninguna de las cabeceras aparece en la respuesta.

## Impacto

- **Clickjacking:** ausencia de `X-Frame-Options` permite incrustar el juego en un iframe malicioso y capturar interacciones del usuario.
- **MIME sniffing:** ausencia de `X-Content-Type-Options: nosniff` permite que el navegador interprete archivos como tipos distintos al declarado.
- **Ejecución de scripts no autorizados:** ausencia de CSP permite que, si hay algún vector de inyección (por ejemplo `innerHTML` en `app.js` o `localStorage` sin sanitizar), se ejecute JavaScript atacante sin restricciones.
- **Downgrade / ssl-stripping:** ausencia de HSTS facilita ataques de downgrade sobre el acceso HTTPS vía cloudflared.

## Solución recomendada

1. **Agregar headers de seguridad en todas las respuestas HTTP** en `server.js`:
   - `Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' ...` (ajustar según scripts necesarios; idealmente `'strict-dynamic'` o hashes/nonces).
   - `X-Content-Type-Options: nosniff`
   - `X-Frame-Options: DENY` (o `SAMEORIGIN` si se necesita incrustación propia).
   - `Referrer-Policy: no-referrer`
   - `Permissions-Policy` restringiendo características innecesarias.
2. **Agregar `<meta http-equiv="Content-Security-Policy">`** en `public/index.html` como defensa en profundidad.
3. **Agregar atributo `integrity` (SRI)** a cada `<script src="...">` en `index.html` para verificar que los scripts no hayan sido alterados.
4. Considerar `Strict-Transport-Security` si se sirve por HTTPS de forma directa en el futuro.

Referencia: `server.js` líneas 2194-2208; `public/index.html`.
