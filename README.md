# Family Games

Juegos de mesa web para jugar en persona (cada jugador con su celular) o a distancia. Sin dependencias de npm: un solo servidor Node.js con WebSockets escritos a mano.

Incluye tres juegos, cada uno con dos modos:

| Juego | Modo Game Master | Modo Multijugador |
|-------|------------------|-------------------|
| **Mafia** 🎭 | Un dispositivo narra y marca las acciones de Mafia, Detective y Doctor. | Cada jugador entra con su celular usando un código de 4 caracteres. Votación secreta. |
| **The Island** 🏝️ | Pantalla de susurros en persona, votación con 2ª vuelta y veredicto voto por voto. | Susurros privados 1 a 1, votación obligatoria y jurado final en vivo. |
| **Avalon** ⚔️ | Marcador de 5 misiones, líder rotativo, votación y resultado de misión directo. | Votación pública de equipos y sabotaje secreto en misiones. |

## Requisitos

- Node.js >= 16
- (Opcional) `cloudflared` para exponer el servidor a internet mediante túnel

## Instalación y ejecución

```bash
# Entrar a la carpeta del proyecto
cd "E:\Proyectos\Familygames - copia"

# Instalar (no hay dependencias de npm, solo se usa Node)
npm start
```

El servidor escucha en `http://localhost:3000`. Desde otro dispositivo de la misma red Wi-Fi, abre `http://<IP-de-tu-PC>:3000`.

### Exponer a internet con Cloudflare Tunnel

El archivo `start.bat` levanta el servidor Node en una ventana y, tras unos segundos, abre un túnel `cloudflared` a `localhost:3000`:

```bash
start.bat
```

Necesitas `cloudflared` instalado y con sesión iniciada (`cloudflared tunnel --url http://localhost:3000` imprime la URL pública).

## Cómo jugar

1. El host abre el servidor en su dispositivo y elige un juego (Mafia, The Island o Avalon).
2. Elige **Modo Game Master** (tú controlas todo desde un dispositivo) o **Modo Multijugador** (cada jugador entra con su celular).
3. En multijugador, se genera un **código de sala de 4 caracteres**. Los demás jugadores lo escriben en sus celulares para unirse.
4. El host ajusta los ajustes (tiempos, roles, etc.) y pulsa **Empezar partida**.
5. Los jugadores actúan desde sus pantallas: votos nocturnos, susurros, votación de día, etc.

## Estructura del proyecto

```
server.js       Servidor HTTP + WebSocket (RFC 6455, sin dependencias). Lógica de las tres salas de juego.
public/
  index.html    Punto de entrada y menú de juegos.
  app.js        Navegación entre vistas (home, modo, juego).
  audio.js      Sonidos del juego (Web Audio API).
  styles.css    Estilos.
  gm.js         Lógica cliente del modo Game Master.
  mp.js         Lógica cliente del modo Multijugador.
  *_gm.js / *_mp.js  Lógica cliente específica de cada juego y modo.
package.json    Script de inicio (npm start).
start.bat       Lanza Node + túnel cloudflared (Windows).
```

## Seguridad y alcance actual

- Los códigos de sala se generan con `crypto` de Node (4 caracteres alfanuméricos ambiguos eliminados: no se usan `0,1,I,O`).
- El servidor se expone por defecto en HTTP plano sobre la red local.
- No hay autenticación de usuarios ni rate limiting: está diseñado para partidas de confianza (familia y amigos).
- Las salas inactivas se limpian tras 15 minutos de que todos los jugadores se desconecten.

## Contribuir

Este es un proyecto de uso familiar. Si quieres proponer cambios, abre un issue o envía un pull request en el repositorio remoto.

---

Generado con Claude Code. 🤖
