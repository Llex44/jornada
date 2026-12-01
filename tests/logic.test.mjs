import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularJornada, resumenBolsa, resumenPeriodo, fmtMin, DEFAULT_SETTINGS, aCSV, moverMes } from '../js/logic.js';

const S = DEFAULT_SETTINGS;
const normal = (o = {}) => ({ kind: 'jornada', fecha: '2026-11-02', tipoId: 'normal', inicio: '08:00', fin: '18:00', comidaMin: 60, horasPrevistas: 9, acumula: 1, ...o });
const ext = (o = {}) => normal({ tipoId: 'exteriores', fin: '19:00', horasPrevistas: 10, acumula: 2, ...o });

test('jornada normal 9+1 acumula 1h sin extra', () => {
  assert.deepEqual(calcularJornada(normal(), S), { trabajadas: 540, previstas: 540, extra: 0, acumulada: 60, deficit: 0 });
});

test('jornada de exteriores 10+1 acumula 2h', () => {
  const c = calcularJornada(ext(), S);
  assert.equal(c.trabajadas, 600);
  assert.equal(c.acumulada, 120);
  assert.equal(c.extra, 0);
});

test('horas extra por encima de lo previsto', () => {
  const c = calcularJornada(normal({ fin: '20:20' }), S);
  assert.equal(c.extra, 140);
  assert.equal(c.acumulada, 60);
});

test('fracción mínima de horas extra (solo bloques completos)', () => {
  const c = calcularJornada(normal({ fin: '20:20' }), { ...S, fraccionExtraMin: 30 });
  assert.equal(c.extra, 120);
});

test('jornada que acaba pasada la medianoche', () => {
  const c = calcularJornada(normal({ inicio: '16:00', fin: '03:00' }), S);
  assert.equal(c.trabajadas, 600);
  assert.equal(c.extra, 60);
});

test('jornada corta: acumula completo salvo que se prorratee', () => {
  const corta = normal({ fin: '17:30' }); // 8h30 trabajadas
  assert.equal(calcularJornada(corta, S).acumulada, 60);
  assert.equal(calcularJornada(corta, { ...S, prorratearJornadaCorta: true }).acumulada, 30);
  assert.equal(calcularJornada(corta, S).deficit, 30);
});

test('bolsa: 4 normales + 2 exteriores = 8h = 1 día; librar lo descuenta', () => {
  const regs = [normal(), normal(), normal(), normal(), ext(), ext()];
  let b = resumenBolsa(regs, S);
  assert.equal(b.saldo, 480);
  assert.equal(b.diasDisponibles, 1);
  assert.equal(b.paraSiguiente, 480);
  regs.push({ kind: 'libre', fecha: '2026-11-20', horas: 8 });
  b = resumenBolsa(regs, S);
  assert.equal(b.saldo, 0);
  assert.equal(b.diasDisponibles, 0);
});

test('bolsa con saldo inicial y saldo negativo', () => {
  assert.equal(resumenBolsa([normal()], { ...S, saldoInicial: 5 }).saldo, 360);
  const b = resumenBolsa([{ kind: 'libre', fecha: '2026-11-20', horas: 8 }], S);
  assert.equal(b.saldo, -480);
  assert.equal(b.diasDisponibles, 0);
  assert.equal(b.paraSiguiente, 960);
});

test('resumen de periodo agrupa por proyecto y separa extra cobrada', () => {
  const regs = [
    normal({ proyecto: 'Serie A', fin: '19:00' }),
    normal({ proyecto: 'Serie A', fin: '19:00', extraPagada: true }),
    ext({ proyecto: 'Anuncio B', fecha: '2026-12-01' }),
  ];
  const r = resumenPeriodo(regs, S, '2026-11');
  assert.equal(r.dias, 2);
  assert.equal(r.extra, 120);
  assert.equal(r.extraPendiente, 60);
  assert.equal(r.proyectos.length, 1);
  assert.equal(resumenPeriodo(regs, S, '2026').proyectos.length, 2);
});

test('formato de horas y meses', () => {
  assert.equal(fmtMin(570), '9h 30m');
  assert.equal(fmtMin(45), '45m');
  assert.equal(fmtMin(-120), '−2h');
  assert.equal(moverMes('2026-01', -1), '2025-12');
  assert.equal(moverMes('2026-12', 1), '2027-01');
});

test('CSV usa ; y comas decimales', () => {
  const csv = aCSV([normal({ proyecto: 'Serie; A', fin: '18:30' })], S, '2026-11');
  assert.match(csv, /"Serie; A"/);
  assert.match(csv, /9,5;9;0,5;No;1/);
});

/* ---------- Ajustes, extra manual, parte semanal e importación ---------- */
import { parteSemanal, lunesDe } from '../js/logic.js';
import { horaAMin, interpretarLibro } from '../js/importar.js';

test('la extra escrita a mano manda sobre la calculada', () => {
  assert.equal(calcularJornada(normal({ fin: '20:20', extraManual: 0.5 }), S).extra, 30);
  assert.equal(calcularJornada(normal({ fin: '20:20', extraManual: null }), S).extra, 140);
});

test('los ajustes suman o restan a la bolsa', () => {
  const b = resumenBolsa([normal(), { kind: 'ajuste', fecha: '2026-11-03', horas: 2 }, { kind: 'ajuste', fecha: '2026-11-04', horas: -1.5 }], S);
  assert.equal(b.saldo, 90);
});

test('parte semanal como la hoja de producción (semana del 16 de noviembre de 2026)', () => {
  const regs = [
    normal({ fecha: '2026-11-16' }),
    ext({ fecha: '2026-11-17', inicio: '07:30', fin: '22:00' }),
    { kind: 'libre', fecha: '2026-11-18', horas: 8 },
    normal({ fecha: '2026-11-19' }),
    normal({ fecha: '2026-11-20' }),
  ];
  assert.equal(lunesDe('2026-11-22'), '2026-11-16');
  const p = parteSemanal(regs, S, '2026-11-16');
  assert.deepEqual([p.dias[1].realizadas, p.dias[1].citadas, p.dias[1].acumuladas, p.dias[1].extras], [810, 600, 120, 210]);
  assert.equal(p.dias[2].compensadas, -480);
  assert.equal(p.dias[2].texto, 'Libranza');
  assert.equal(p.neto, -180);
  assert.equal(p.extras, 210);
});

test('horas escritas como 19.3 o 7.30 en el Excel', () => {
  assert.equal(horaAMin(19.3), 19 * 60 + 30);
  assert.equal(horaAMin(18.07), 18 * 60 + 7);
  assert.equal(horaAMin('7.30'), 450);
  assert.equal(horaAMin(8), 480);
});

test('importar hojas mensuales: semanas partidas, libranzas y saldo final', () => {
  const cab = { n: 12, c: { B: 'FECHA', C: 'INICIO DE\nJORNADA', D: 'FIN DE \nJORNADA', E: 'HORARIO\nCOMIDA', F: 'TOTAL HORAS DE TRABAJO\nEFECTIVAS', G: 'HORAS \nORDINARIAS', H: 'HORAS\nCOMPENSADAS', I: 'HORAS\nACUMULADAS', J: 'HORAS \nEXTRAS', K: 'OBSERVACIONES', L: 'FIRMA' } };
  const hoja = (nombre, mes, anio, filas) => ({ nombre, filas: [{ n: 8, c: { B: 'MES', E: mes } }, { n: 10, c: { B: 'AÑO', E: anio } }, cab, ...filas.map((c, i) => ({ n: 13 + i, c }))] });
  const oct = hoja('OCT 2026', 'OCTUBRE', 2026, [
    { I: 5 },
    { B: 29, C: 8, D: 18, E: 1, F: 9, G: 9, I: 1, K: 'Plato A' },
    { B: 30, C: 'LIBRANZA', H: -8 },
    { B: 31 },
    { H: -8, I: 6 },
  ]);
  const nov = hoja('NOV 2026', 'NOVIEMBRE', 2026, [
    { I: -2 },
    { B: 30 },
    { B: 31 },
    { B: 1 },
    { B: 2, C: 'FESTIVO', F: 8, G: 8 },
    { B: 3, C: '7.30', D: 22, E: 1, F: 13.5, G: 10, I: 2, J: 3.5, K: 'Rodaje' },
  ]);
  const { registros, info } = interpretarLibro([nov, oct], S);
  assert.deepEqual(registros.map((r) => [r.fecha, r.kind]), [
    ['2026-10-28', 'ajuste'], ['2026-10-29', 'jornada'], ['2026-10-30', 'libre'], ['2026-11-02', 'ajuste'], ['2026-11-03', 'jornada'],
  ]);
  assert.equal(info.saldoExcel, 0);
  assert.equal(info.cuadre, 5);
  const rodaje = registros.at(-1);
  assert.deepEqual([rodaje.inicio, rodaje.fin, rodaje.horasPrevistas, rodaje.acumula, rodaje.extraManual], ['07:30', '22:00', 10, 2, 3.5]);
  assert.equal(calcularJornada(rodaje, S).extra, 210);
});

import { extrasPorMes } from '../js/logic.js';
test('extra cobrada y sin cobrar por separado, y bonus de descarga', () => {
  const regs = [
    normal({ id: 'a', fecha: '2026-11-03', fin: '18:30', carga: true }),
    normal({ id: 'b', fecha: '2026-11-04', fin: '19:00', extraPagada: true }),
    normal({ id: 'c', fecha: '2026-11-05', inicio: '07:30', horasPrevistas: 9.5, acumula: 1.5, descarga: true, bonus: 20 }),
  ];
  const r = resumenPeriodo(regs, S, '2026-11');
  assert.deepEqual([r.extra, r.extraPendiente, r.extraCobrada, r.bonus, r.cargas, r.descargas, r.acumulada], [90, 30, 60, 20, 1, 1, 210]);
  const [m] = extrasPorMes(regs, S);
  assert.deepEqual([m.mes, m.pendiente, m.cobrada, m.dias.length], ['2026-11', 30, 60, 2]);
});
