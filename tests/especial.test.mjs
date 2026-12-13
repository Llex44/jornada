import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calcularJornada, ajustesDeJornada, plantillaDeJornada, guardarPlantilla, aplicarPlantilla,
  resumenPeriodo, aCSV, DEFAULT_SETTINGS, PARAMS_ESPECIAL,
} from '../js/logic.js';
import { normalizar } from '../js/store.js';

const S = DEFAULT_SETTINGS;
const normal = (o = {}) => ({ kind: 'jornada', fecha: '2026-12-10', tipoId: 'normal', inicio: '08:00', fin: '18:00', comidaMin: 60, horasPrevistas: 9, acumula: 1, ...o });

test('una jornada sin «especial» usa los ajustes generales', () => {
  assert.equal(ajustesDeJornada(normal(), S), S);
  assert.equal(ajustesDeJornada(normal({ especial: null }), S), S);
});

test('una jornada especial cambia solo sus parámetros, no los ajustes', () => {
  const j = normal({ especial: { cargaMin: 60, jefeBonus: 80, fraccionExtraMin: 30 } });
  const s = ajustesDeJornada(j, S);
  assert.equal(s.cargaMin, 60);
  assert.equal(s.jefeBonus, 80);
  assert.equal(s.descargaMin, S.descargaMin);
  assert.equal(S.cargaMin, 30, 'los ajustes generales no se tocan');
});

test('la fracción de extra de una jornada especial manda sobre la general', () => {
  const fin = '20:20'; // 2h 20m de extra
  assert.equal(calcularJornada(normal({ fin }), S).extra, 140);
  assert.equal(calcularJornada(normal({ fin, especial: { fraccionExtraMin: 60 } }), S).extra, 120);
  // Y al revés: en Ajustes cuentan horas completas, pero ese día se cuenta al minuto.
  assert.equal(calcularJornada(normal({ fin, especial: { fraccionExtraMin: 0 } }), { ...S, fraccionExtraMin: 60 }).extra, 140);
});

test('prorratear solo en la jornada especial', () => {
  const corta = normal({ fin: '17:00' }); // 8h trabajadas de 9 citadas
  assert.equal(calcularJornada(corta, S).acumulada, 60);
  assert.equal(calcularJornada({ ...corta, especial: { prorratearJornadaCorta: true } }, S).acumulada, 0);
});

test('acumuladas, extra y bonus de una jornada especial cuentan en el resumen', () => {
  const regs = [
    normal(),
    normal({ fecha: '2026-12-11', fin: '21:00', horasPrevistas: 10, acumula: 3, extraManual: 1.5, bonus: 120, especial: { jefeBonus: 120 }, jefe: true }),
  ];
  const r = resumenPeriodo(regs, S, '2026-12');
  assert.equal(r.acumulada, 60 + 180);
  assert.equal(r.extra, 90);
  assert.equal(r.bonus, 120);
});

test('plantilla: guarda todo menos fecha, proyecto e id', () => {
  const j = normal({ id: 'x1', proyecto: 'Serie', inicio: '20:00', fin: '07:00', carga: true, bonus: 50, notas: 'Noche', especial: { cargaMin: 45 } });
  const p = plantillaDeJornada(j, '  Noche  ', 'p1');
  assert.equal(p.id, 'p1');
  assert.equal(p.nombre, 'Noche');
  assert.equal(p.inicio, '20:00');
  assert.equal(p.fin, '07:00');
  assert.equal(p.carga, true);
  assert.equal(p.bonus, 50);
  assert.deepEqual(p.especial, { cargaMin: 45 });
  assert.equal(p.fecha, undefined);
  assert.equal(p.proyecto, undefined);
  assert.equal(p.kind, undefined);
  // Cambiar la jornada después no cambia la plantilla.
  j.especial.cargaMin = 90;
  assert.equal(p.especial.cargaMin, 45);
});

test('guardar una plantilla con el mismo nombre la sustituye y mantiene su id', () => {
  let { lista, reemplazada } = guardarPlantilla([], plantillaDeJornada(normal(), 'Festivo', 'a'));
  assert.equal(reemplazada, false);
  ({ lista } = guardarPlantilla(lista, plantillaDeJornada(normal(), 'Noche', 'b')));
  ({ lista, reemplazada } = guardarPlantilla(lista, plantillaDeJornada(normal({ acumula: 4 }), 'festivo', 'c')));
  assert.equal(reemplazada, true);
  assert.equal(lista.length, 2);
  assert.equal(lista[0].id, 'a');
  assert.equal(lista[0].acumula, 4);
  assert.equal(guardarPlantilla(undefined, plantillaDeJornada(normal(), 'X')).lista.length, 1);
});

test('aplicar una plantilla conserva fecha, proyecto e id, y marca la jornada como especial', () => {
  const p = plantillaDeJornada(normal({ inicio: '20:00', fin: '07:00', acumula: 3, jefe: true, bonus: 80, especial: { jefeBonus: 80 } }), 'Noche', 'p1');
  const base = normal({ id: 'r9', fecha: '2026-12-24', proyecto: 'Anuncio', acumula: 1 });
  const r = aplicarPlantilla(p, base);
  assert.equal(r.id, 'r9');
  assert.equal(r.fecha, '2026-12-24');
  assert.equal(r.proyecto, 'Anuncio');
  assert.equal(r.inicio, '20:00');
  assert.equal(r.acumula, 3);
  assert.equal(r.bonus, 80);
  assert.equal(r.plantilla, 'Noche');
  assert.deepEqual(r.especial, { jefeBonus: 80 });
  assert.notEqual(r.especial, p.especial, 'copia, no la misma referencia');
  assert.equal(calcularJornada(r, S).acumulada, 180);
});

test('las plantillas viajan en la copia de seguridad', () => {
  const p = plantillaDeJornada(normal({ especial: Object.fromEntries(PARAMS_ESPECIAL.map((k) => [k, 1])) }), 'Noche', 'p1');
  const copia = JSON.stringify(normalizar({ settings: { plantillas: [p] }, registros: [] }));
  const vuelta = normalizar(JSON.parse(copia));
  assert.deepEqual(vuelta.settings.plantillas, [p]);
});

test('una copia antigua sin plantillas o con plantillas rotas no falla', () => {
  assert.deepEqual(normalizar({ settings: {} }).settings.plantillas, []);
  assert.deepEqual(normalizar({ settings: { plantillas: 'nada' } }).settings.plantillas, []);
  assert.deepEqual(normalizar({ settings: { plantillas: [null, 3, { nombre: 'sin id' }, { id: 'ok', nombre: 'Ok' }] } }).settings.plantillas, [{ id: 'ok', nombre: 'Ok' }]);
});

test('el CSV marca las jornadas especiales', () => {
  const csv = aCSV([normal({ especial: { cargaMin: 60 }, plantilla: 'Noche' })], S, '2026-12');
  assert.match(csv, /Especial \(Noche\)/);
});
