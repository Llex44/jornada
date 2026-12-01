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

## Parte semanal, Excel y perfiles

- **Resumen → Semana** muestra la semana con las columnas de la hoja de producción (inicio, fin, comida, realizadas, citadas, compensadas, acumuladas, extras) y el total, para copiarla tal cual.
- **Ajustes → Importar Excel** lee el `.xlsx` de control de jornada (una hoja por mes) y apunta todos los días: jornadas, libranzas, festivos y vacaciones. Entiende las horas escritas como `19.3` (= 19:30), no duplica las semanas que caen entre dos meses y deja las horas acumuladas igual que la última hoja. Volver a importar sustituye lo importado antes y respeta lo apuntado a mano.
- **Ajustes → Perfiles**: cada perfil (otra persona, otro trabajo, uno de pruebas) tiene sus propias jornadas y ajustes.
- Además de jornadas y días librados se pueden apuntar **festivos, vacaciones o ajustes de horas**, y en cada jornada se puede escribir a mano la extra que se apuntó ese día.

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
- `js/store.js` — guardado en el navegador (localStorage) y perfiles
- `js/importar.js` — lector del Excel (sin librerías)
- `js/app.js` — interfaz
- `sw.js`, `manifest.webmanifest`, `icons/` — instalación en la pantalla de inicio y uso sin conexión.
  Si cambias archivos, sube la versión de `CACHE` en `sw.js` para que el móvil coja la nueva.
