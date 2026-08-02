# Decididor

Raspaditas, ruleta con pesos y dado 3D para decidir al azar. HTML, CSS y JavaScript sin build ni dependencias.

## Desarrollo local

```bash
node server.js          # http://127.0.0.1:3000
PORT=8080 node server.js
```

`server.js` es solo para desarrollo: replica las cabeceras de seguridad de producción (incluida la CSP) para que lo que funciona local funcione igual en Vercel.

## Deploy en Vercel

Sitio estático, sin framework ni comando de build. `vercel.json` define:

- Cabeceras de seguridad: CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `COOP`.
- `sw.js` e `index.html` sin caché, para que las actualizaciones lleguen enseguida.

La CSP usa `script-src 'self'`: **no agregues scripts inline al HTML**, van en `app.js`.

## PWA

`manifest.json` + `sw.js` la vuelven instalable y usable sin conexión. El service worker cachea el app shell con estrategia *cache-first* y revalidación en segundo plano.

Al cambiar `index.html`, `style.css` o `app.js`, subí la constante `VERSION` en `sw.js` para invalidar la caché vieja.

## Estructura

| Archivo | Rol |
|---|---|
| `index.html` | Estructura y semántica (tabs ARIA, live regions, drawer) |
| `style.css` | Sistema de diseño "estampilla vintage" + responsive + movimiento reducido |
| `app.js` | Lógica: sonido, partículas, raspaditas, ruleta, dado, historial, atajos |
| `sw.js` | Service worker |
| `server.js` | Servidor estático de desarrollo |
| `icon.svg`, `icon-*.png` | Iconos de la PWA |

## Atajos de teclado

| Tecla | Acción |
|---|---|
| `1`–`4` | Cambiar de herramienta |
| `Espacio` | Girar / tirar / revelar |
| `R` | Reiniciar la herramienta activa |
| `H` | Historial |
| `M` | Silenciar |
| `Esc` | Cerrar el historial |

## Datos guardados

Todo vive en `localStorage` del navegador, nada sale del dispositivo:

`decididor_muted`, `decididor_motion`, `decididor_ruleta_options`, `decididor_dice_options`, `decididor_remove_winner`, `decididor_history`, `decididor_last_tab`, `decididor_pairs`.

Las lecturas pasan por `Store.get()`, que descarta el valor si está corrupto en vez de romper el arranque.

## Notas de implementación

- **La ruleta elige primero el ganador y después anima hasta él.** El ángulo final se calcula para dejar ese sector bajo el puntero, así el resultado nunca depende de dónde frenó la animación.
- **Los pesos son proporcionales**: el tamaño del sector y la probabilidad salen del mismo número.
- **El dado usa una sola transición** hasta la cara ganadora y muestra el resultado en `transitionend`, con un timeout de respaldo.
- **`Rand`** usa `crypto.getRandomValues` cuando está disponible.
- **Movimiento reducido**: respeta `prefers-reduced-motion` y permite forzarlo desde el header.
