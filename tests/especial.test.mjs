import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularJornada, plantillaDeJornada, guardarPlantilla, aplicarPlantilla, resumenPeriodo, aCSV, DEFAULT_SETTINGS } from '../js/logic.js';
import { normalizar } from '../js/store.js';

const S = DEFAULT_SETTINGS;
const normal = (o = {}) => ({ kind: 'jornada', fecha: '2026-12-10', tipoId: 'normal', inicio: '08:00', fin: '18:00', comidaMin: 60, horasPrevistas: 9, acumula: 1, ...o });
const especial = (o = {}) => normal({ especial: true, horasPrevistas: 10, acumula: 3, extraManual: 1.5, bonus: 120, ...o });

test('una jornada especial cuenta las horas y el bonus que se escriben', () => {
  const c = calcularJornada(especial(), S);
  assert.equal(c.previstas, 600);
  assert.equal(c.acumulada, 180);
  assert.equal(c.extra, 90, 'manda la extra escrita, no la calculada');
});

test('una jornada especial con 0 extra no calcula extra aunque se salga tarde', () => {
  assert.equal(calcularJornada(especial({ fin: '22:00', extraManual: 0 }), S).extra, 0);
});

test('las jornadas especiales suman en el resumen del mes', () => {
  const r = resumenPeriodo([normal(), especial({ fecha: '2026-12-11' })], S, '2026-12');
  assert.equal(r.acumulada, 60 + 180);
  assert.equal(r.extra, 90);
  assert.equal(r.bonus, 120);
});

test('plantilla: guarda horas, bonus, entrada y salida, pero no fecha, proyecto ni carga', () => {
  const p = plantillaDeJornada(especial({ id: 'x1', proyecto: 'Serie', inicio: '20:00', fin: '07:00', carga: true, notas: 'Noche' }), '  Noche  ', 'p1');
  assert.deepEqual(p, {
    id: 'p1', nombre: 'Noche', tipoId: 'normal', inicio: '20:00', fin: '07:00', comidaMin: 60,
    horasPrevistas: 10, acumula: 3, extraManual: 1.5, bonus: 120, notas: 'Noche',
  });
});

test('guardar una plantilla con el mismo nombre la sustituye y mantiene su id', () => {
  let { lista, reemplazada } = guardarPlantilla([], plantillaDeJornada(especial(), 'Festivo', 'a'));
  assert.equal(reemplazada, false);
  ({ lista } = guardarPlantilla(lista, plantillaDeJornada(especial(), 'Noche', 'b')));
  ({ lista, reemplazada } = guardarPlantilla(lista, plantillaDeJornada(especial({ acumula: 4 }), 'festivo', 'c')));
  assert.equal(reemplazada, true);
  assert.equal(lista.length, 2);
  assert.equal(lista[0].id, 'a');
  assert.equal(lista[0].acumula, 4);
  assert.equal(guardarPlantilla(undefined, plantillaDeJornada(especial(), 'X')).lista.length, 1);
});

test('aplicar una plantilla conserva fecha, proyecto e id, y deja la jornada como especial', () => {
  const p = plantillaDeJornada(especial({ inicio: '20:00', fin: '07:00', extraManual: null }), 'Noche', 'p1');
  const r = aplicarPlantilla(p, normal({ id: 'r9', fecha: '2026-12-24', proyecto: 'Anuncio', carga: true, jefe: true }));
  assert.equal(r.id, 'r9');
  assert.equal(r.fecha, '2026-12-24');
  assert.equal(r.proyecto, 'Anuncio');
  assert.equal(r.inicio, '20:00');
  assert.equal(r.acumula, 3);
  assert.equal(r.bonus, 120);
  assert.equal(r.extraManual, 0, 'sin extra en la plantilla = 0 extra');
  assert.equal(r.especial, true);
  assert.equal(r.carga, false);
  assert.equal(r.jefe, false);
  assert.equal(r.plantilla, 'Noche');
});

test('las plantillas viajan en la copia de seguridad', () => {
  const p = plantillaDeJornada(especial(), 'Noche', 'p1');
  const vuelta = normalizar(JSON.parse(JSON.stringify(normalizar({ settings: { plantillas: [p] } }))));
  assert.deepEqual(vuelta.settings.plantillas, [p]);
});

test('una copia antigua sin plantillas o con plantillas rotas no falla', () => {
  assert.deepEqual(normalizar({ settings: {} }).settings.plantillas, []);
  assert.deepEqual(normalizar({ settings: { plantillas: 'nada' } }).settings.plantillas, []);
  assert.deepEqual(normalizar({ settings: { plantillas: [null, 3, { nombre: 'sin id' }, { id: 'ok', nombre: 'Ok' }] } }).settings.plantillas, [{ id: 'ok', nombre: 'Ok' }]);
});

test('el CSV marca las jornadas especiales', () => {
  assert.match(aCSV([especial({ plantilla: 'Noche' })], S, '2026-12'), /Especial \(Noche\)/);
});
