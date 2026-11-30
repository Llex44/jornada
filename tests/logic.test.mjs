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
