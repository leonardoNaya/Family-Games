# VULN-05 — Divulgación de direcciones IP internas de la red (LAN) vía `/api/info`

**Estado:** Confirmado (probado empíricamente contra `localhost:3000`)
**Severidad:** Media
**CWE:** CWE-200 (Information Exposure), CWE-538 (Insertion of Sensitive Information into Externally-Accessible File/Directory)
**Archivo:** `server.js`

---

## Descripción

El endpoint `/api/info` responde con un objeto JSON que incluye `lanUrls`, una lista de direcciones IP internas de la red local del servidor (por ejemplo `26.90.127.207`, `192.168.56.1`, `192.168.0.25`, `172.27.176.1`, `172.27.80.1`). Cualquier cliente que acceda al endpoint obtiene un mapa de la red interna del servidor, lo que facilita reconocimiento y ataques posteriores contra servicios internos.

## Evidencia de código

**`server.js:2156-2181`** — el manejador de `/api/info` devuelve:

```js
lanUrls: getLanAddresses().map(ip => `http://${ip}:${PORT}`)
```

`getLanAddresses()` enumera las interfaces de red del host y devuelve todas las direcciones locales, incluidas las de interfaces virtuales y de red privada.

## Prueba de concepto (PoC)

```bash
curl -s http://localhost:3000/api/info
```

**Resultado observado:** la respuesta JSON incluye `lanUrls` con direcciones IP internas de la red.

## Impacto

- **Information leakage:** revela la topología de red interna del host que ejecuta el servidor.
- Facilita ataques de pivoting y reconocimiento contra servicios internos que no están expuestos a internet.
- Como el servidor está expuesto a internet vía cloudflared, cualquier usuario puede obtener esta información sin autenticación.

## Solución recomendada

1. **Eliminar o restringir el endpoint `/api/info`** para que no exponga direcciones IP internas.
2. Si se necesita información de configuración para el cliente, devolver solo los datos estrictamente necesarios (por ejemplo, el puerto público o el URL del túnel) sin direcciones LAN internas.
3. Si el endpoint se mantiene, autenticar el acceso o limitarlo a orígenes de confianza.

Referencia: `server.js` líneas 2156-2181 y la función `getLanAddresses`.
