# Jornada · control de horas

App web sencilla (PWA) para llevar las jornadas de rodaje: horas acumuladas para librar y horas extra.
Funciona en iPhone y en el ordenador, sin conexión, sin cuentas y sin servidor. Los datos se quedan en cada dispositivo.

## Cómo calcula

- **Horas trabajadas** = salida − entrada − comida. Si la salida es antes que la entrada, cuenta como que acabaste al día siguiente.
- **Horas acumuladas**: cada jornada suma lo que diga su tipo (por defecto Normal 9+1 → +1h, Exteriores 10+1 → +2h).
  Con 8h acumuladas tienes un día libre. "Librar día" descuenta 8h (editable).
- **Horas extra** = lo trabajado por encima de las horas previstas del tipo (9 o 10). Se puede marcar cada día como "extra cobrada".
- Todo se configura en **Ajustes**: tipos de jornada, horas para librar, horas que ya tenías acumuladas, fracción mínima de las horas extra, tamaño de letra y tema claro/oscuro.
  Cambiar un tipo no altera las jornadas ya guardadas (cada jornada guarda sus horas previstas y acumuladas).

## Probarla en el ordenador

```bash
python3 -m http.server 8765
```

Abre <http://localhost:8765>.

Publicada en <https://llex44.github.io/jornada/>. Para actualizarla: commit y push a `main`.

## Tests

```bash
node --test tests/
```

## Copias de seguridad

Ajustes → **Exportar copia** descarga un `.json` con todo. **Importar copia** lo restaura (en otro dispositivo también).
Resumen → **Exportar CSV** genera una hoja para Excel/Numbers con las jornadas del mes o del año.

## Archivos

- `js/logic.js` — cálculos (sin interfaz, con tests en `tests/`)
- `js/store.js` — guardado en el navegador (localStorage)
- `js/app.js` — interfaz
- `sw.js`, `manifest.webmanifest`, `icons/` — instalación en la pantalla de inicio y uso sin conexión.
  Si cambias archivos, sube la versión de `CACHE` en `sw.js` para que el móvil coja la nueva.
