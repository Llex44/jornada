import {
  calcularJornada, resumenBolsa, resumenPeriodo, extraPendienteTotal, fmtMin, fechaISO, mesISO, moverMes,
  nuevoId, toMin, fromMin, aCSV, minutosTrabajados, parteSemanal, lunesDe, moverDia, extrasPorMes,
  PARAMS_ESPECIAL, ajustesDeJornada, plantillaDeJornada, guardarPlantilla, aplicarPlantilla,
} from './logic.js';
import { cargar, guardar, normalizar, pedirPersistencia, cargarPerfiles, guardarPerfiles, borrarDatosPerfil } from './store.js';
import * as nube from './nube.js';

/** Sube este número junto con CACHE en sw.js: se ve al final de Ajustes para saber qué versión hay instalada. */
const VERSION = 10;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const sheet = $('#sheet');

// La página de error (404.html) lee esto para saber adónde volver.
try { localStorage.setItem('controlador-jornada:base', new URL('./', location.href).pathname); } catch {}

let perfiles = cargarPerfiles();
let state = cargar(perfiles.activo);
let tab = 'inicio';
let mes = mesISO();
let semana = lunesDe(fechaISO());
let modoResumen = 'mes'; // 'semana' | 'mes' | 'año'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = () => state.settings;
const tipoIdx = (id) => S().tipos.findIndex((t) => t.id === id);
const tipoDe = (id) => S().tipos.find((t) => t.id === id);
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const perfilActivo = () => perfiles.lista.find((p) => p.id === perfiles.activo) || perfiles.lista[0];
/** Horas como en la hoja de la productora: 540 → "9,0", 810 → "13,5", −480 → "−8,0" */
const h1 = (min) => {
  const v = Math.round((Math.abs(min) / 60) * 100) / 100;
  return (min < 0 ? '−' : '') + (Number.isInteger(v * 10) ? v.toFixed(1) : v.toFixed(2)).replace('.', ',');
};
const horaCorta = (hhmm) => String(hhmm || '').replace(/^0/, '');
const euros = (n) => `${String(Math.round((Number(n) || 0) * 100) / 100).replace('.', ',')} €`;
/** 450 → "7,5" */
const dec = (min) => (Math.round((min / 60) * 10) / 10).toString().replace('.', ',');

/* ---------- Iconos ---------- */
const ICON = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  prev: '<path d="M14.5 6 8.5 12l6 6"/>',
  next: '<path d="m9.5 6 6 6-6 6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  user: '<circle cx="12" cy="8.5" r="3.75"/><path d="M4.5 20c.8-3.6 3.7-5.5 7.5-5.5s6.7 1.9 7.5 5.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  down: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14"/>',
  up: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 20h14"/>',
  sheet: '<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M4 9h16M4 14.5h16M10 9v11.5"/>',
  trash: '<path d="M4.5 7h15M10 4h4M6.5 7l1 13h9l1-13"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  cloud: '<path d="M7 19h10.5a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.6 9.2 5 5 0 0 0 7 19z"/>',
};
const ico = (n) => `<svg class="ico ico-${n}" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

/* ---------- Fechas ---------- */
function parseFecha(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fmtMes = (m) => cap(parseFecha(m + '-01').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }).replace(' de ', ' '));
const fmtHoy = () => cap(new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));

/* ---------- Apariencia ---------- */
function aplicarApariencia() {
  const root = document.documentElement;
  const tema = S().tema || 'auto';
  if (tema === 'claro') root.dataset.theme = 'light';
  else if (tema === 'oscuro') root.dataset.theme = 'dark';
  else delete root.dataset.theme;
  root.dataset.size = S().tamanoLetra || 'normal';
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  if (bg) $('meta[name="theme-color"]').setAttribute('content', bg);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', aplicarApariencia);

/* ---------- Guardado y avisos ---------- */
function persistir(msg) {
  // Releer lo guardado cuesta (son cientos de registros): solo hace falta para saber qué subir a la nube.
  const antes = nube.vinculado(perfiles.activo) ? cargar(perfiles.activo) : null;
  if (!guardar(state, perfiles.activo)) toast('No se ha podido guardar. Exporta una copia desde Ajustes.', true);
  else {
    if (antes) nube.cambiosLocales(antes, state);
    const b = resumenBolsa(state.registros, S());
    if (bolsaVista) {
      if (b.diasDisponibles > bolsaVista.dias) momento = { tipo: 'gana', desde: 0 };
      else if (b.diasDisponibles < bolsaVista.dias) momento = { tipo: 'gasta', desde: null };
      else if (b.resto > bolsaVista.resto) momento = { tipo: 'suma', desde: bolsaVista.resto / trozos().min };
    }
    const guardado = /^(Jornada|Cambios|Guardado|Día libre)/.test(msg || '');
    if (guardado && momento?.tipo === 'gana') toast('¡Corten! Has ganado un día libre.');
    else if (guardado && momento?.tipo === 'gasta') toast('Día librado. Buen descanso.');
    else if (msg) toast(msg);
  }
  render();
}

let toastTimer;
function toast(msg, error = false) {
  let t = $('#toast');
  if (!t) {
    // La hoja se ha repintado con el aviso dentro: se vuelve a crear.
    t = Object.assign(document.createElement('div'), { id: 'toast' });
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    document.body.append(t);
  }
  // Si hay una hoja abierta, el aviso va dentro para que quede por encima.
  if (sheet.open) sheet.append(t);
  else if (t.parentElement !== document.body) document.body.append(t);
  t.textContent = msg;
  t.className = 'show' + (error ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), 2800);
}

const ordenados = () => [...state.registros].sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.creado || 0) - (a.creado || 0));

/* ---------- Piezas ---------- */

function tile(r) {
  const d = parseFecha(r.fecha);
  const color = r.kind === 'ajuste' ? 'var(--fg-2)' : r.kind === 'libre' ? 'var(--t-libre)' : `var(--t${Math.max(0, tipoIdx(r.tipoId)) % 5})`;
  return `<span class="tile" style="--tile:${color}">
    <span class="tile-d">${d.getDate()}</span>
    <span class="tile-w">${d.toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '')}</span>
  </span>`;
}

function filaRegistro(r) {
  const mesCorto = parseFecha(r.fecha).toLocaleDateString('es-ES', { month: 'short' }).replace('.', '');
  if (r.kind === 'libre') {
    return `<li><button type="button" class="row" data-edit="${r.id}">
      ${tile(r)}
      <span class="row-body">
        <span class="row-title">Día libre</span>
        <span class="row-meta">${esc(r.notas || `Descontado de tus horas acumuladas · ${mesCorto}`)}</span>
        <span class="chips"><span class="chip neg">${fmtMin((Number(r.horas) || 0) * 60)} compensadas</span></span>
      </span>
      ${tira(-(Number(r.horas) || 0) * 60)}
    </button></li>`;
  }
  if (r.kind === 'ajuste') {
    const h = (Number(r.horas) || 0) * 60;
    return `<li><button type="button" class="row" data-edit="${r.id}">
      ${tile(r)}
      <span class="row-body">
        <span class="row-title">${esc(r.titulo || 'Ajuste de horas')}</span>
        ${r.notas ? `<span class="row-meta">${esc(r.notas)}</span>` : ''}
        ${h ? `<span class="chips"><span class="chip ${h > 0 ? 'good' : 'neg'}">${h > 0 ? '+' : ''}${fmtMin(h)} acumuladas</span></span>` : ''}
      </span>
      ${tira(h)}
    </button></li>`;
  }
  const c = calcularJornada(r, S());
  const nombreTipo = tipoDe(r.tipoId)?.nombre || r.tipoNombre || 'Jornada';
  return `<li><button type="button" class="row" data-edit="${r.id}">
    ${tile(r)}
    <span class="row-body">
      <span class="row-title">${esc(r.proyecto || 'Sin proyecto')}</span>
      <span class="row-meta">${esc(nombreTipo)} · ${esc(r.inicio)}–${esc(r.fin)} · ${fmtMin(c.trabajadas)}</span>
      ${r.notas ? `<span class="row-meta">${esc(r.notas)}</span>` : ''}
      <span class="chips">
        ${c.acumulada > 0 ? `<span class="chip good">+${fmtMin(c.acumulada)} acumulada${c.acumulada > 60 ? 's' : ''}</span>` : ''}
        ${c.acumulada < 0 ? `<span class="chip neg">${fmtMin(c.acumulada)} acumuladas</span>` : ''}
        ${c.extra ? (r.extraPagada
    ? `<span class="chip paid">${ico('check')}${fmtMin(c.extra)} extra cobrada${c.extra > 60 ? 's' : ''}</span>`
    : `<span class="chip extra">+${fmtMin(c.extra)} extra sin cobrar</span>`) : ''}
        ${r.carga ? '<span class="chip">Carga</span>' : ''}
        ${r.descarga ? '<span class="chip">Descarga</span>' : ''}
        ${r.jefe ? '<span class="chip">Jefe</span>' : ''}
        ${r.especial ? `<span class="chip especial">${esc(r.plantilla || 'Especial')}</span>` : ''}
        ${Number(r.bonus) ? `<span class="chip bonus">+${euros(r.bonus)}</span>` : ''}
        ${c.deficit ? `<span class="chip">${fmtMin(c.deficit)} menos</span>` : ''}
      </span>
    </span>
    ${tira(c.acumulada)}
  </button></li>`;
}

function lista(regs, vacio) {
  if (!regs.length) {
    return `<div class="empty">${ico('clock')}<p>${vacio}</p>
      <button type="button" class="btn" data-action="nueva-jornada">${ico('plus')}Añadir jornada</button></div>`;
  }
  return `<ul class="list">${regs.map(filaRegistro).join('')}</ul>`;
}

function selectorMes(label) {
  return `<div class="month">
    <button type="button" class="icon-btn" data-mes="-1" aria-label="Periodo anterior">${ico('prev')}</button>
    <strong>${esc(label)}</strong>
    <button type="button" class="icon-btn" data-mes="1" aria-label="Periodo siguiente">${ico('next')}</button>
  </div>`;
}

/* ---------- El anillo: un trozo por cada hora que falta para el día libre ---------- */

/** Cuántos trozos tiene el anillo y cuántos minutos vale cada uno (con 8h para librar: 8 trozos de 1h). */
function trozos() {
  const dia = Math.max(1, Math.round((Number(S().horasDiaLibre) || 8) * 60));
  const n = Math.max(2, Math.min(16, Math.round(dia / 60)));
  return { n, min: dia / n, dia };
}

/** Arco del trozo i de n, entero o solo una parte (0..1). El SVG ya está girado −90°: empieza arriba. */
function arcoTrozo(i, n, parte = 1) {
  const hueco = n > 12 ? 3 : 5;
  const ancho = 360 / n - hueco;
  const a0 = ((i * 360) / n + hueco / 2) * (Math.PI / 180);
  const a1 = a0 + ancho * Math.max(0.04, parte) * (Math.PI / 180);
  const p = (a) => `${(50 + 42 * Math.cos(a)).toFixed(2)} ${(50 + 42 * Math.sin(a)).toFixed(2)}`;
  return `M${p(a0)}A42 42 0 0 1 ${p(a1)}`;
}

/**
 * Dibuja el anillo. `llenos` son los trozos encendidos (puede llevar decimales), `fantasma` los que
 * sumaría la primera jornada, `desde` el trozo a partir del cual se acaban de encender, y `destello`
 * pinta encima un anillo entero para el momento de ganar o gastar un día.
 */
function anilloSVG(n, llenos, { fantasma = 0, desde = null, destello = false } = {}) {
  let s = '';
  for (let i = 0; i < n; i++) s += `<path class="ring-bg" d="${arcoTrozo(i, n)}"/>`;
  for (let i = Math.floor(llenos); i < Math.min(n, llenos + fantasma); i++) s += `<path class="ring-ghost" d="${arcoTrozo(i, n)}"/>`;
  for (let i = 0; i < Math.min(n, Math.ceil(llenos - 0.001)); i++) {
    const nuevo = desde != null && i >= Math.floor(desde + 0.001);
    s += `<path class="ring-fg${nuevo ? ' nuevo' : ''}" style="--i:${nuevo ? i - Math.floor(desde + 0.001) : 0}" d="${arcoTrozo(i, n, Math.min(1, llenos - i))}"/>`;
  }
  if (destello) for (let i = 0; i < n; i++) s += `<path class="ring-flash" style="--i:${i}" d="${arcoTrozo(i, n)}"/>`;
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${s}</svg>`;
}

/** Tira de trozos que una jornada suma (llenos) o que un día librado gasta (huecos). */
function tira(min) {
  const t = trozos();
  const c = Math.min(t.n, Math.abs(min) / t.min);
  if (c < 0.05) return '';
  if (min < 0) return `<span class="ring mini librado tira-anillo" aria-hidden="true">${anilloSVG(t.n, 0)}</span>`;
  let s = '';
  for (let i = 0; i < Math.ceil(c - 0.001); i++) s += `<i style="--f:${Math.round(Math.min(1, c - i) * 100)}%"></i>`;
  return `<span class="tira${min < 0 ? ' gasta' : ''}" aria-hidden="true">${s}</span>`;
}

/** Lo que acaba de pasar con tus horas, para que el anillo lo cuente: 'inicio' | 'suma' | 'gana' | 'gasta'. */
let momento = { tipo: 'inicio', desde: 0 };
let bolsaVista = null;

/** Lo que se ve en Inicio antes de apuntar nada: una jornada de muestra y lo que haría con tus horas. */
function ejemplo() {
  const t = S().tipos[0];
  const dia = Number(S().horasDiaLibre) || 8;
  const hoy = parseFecha(fechaISO());
  const fin = fromMin(toMin('08:00') + t.horas * 60 + t.comidaMin + 30);
  const jornadas = t.acumula > 0 ? Math.ceil(dia / t.acumula) : 0;
  return `<div class="ejemplo">
    <span class="ejemplo-tag">Ejemplo</span>
    <div class="row" aria-hidden="true">
      <span class="tile" style="--tile:var(--t0)">
        <span class="tile-d">${hoy.getDate()}</span>
        <span class="tile-w">${hoy.toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '')}</span>
      </span>
      <span class="row-body">
        <span class="row-title">Serie · ${esc(t.nombre)}</span>
        <span class="row-meta">8:00 a ${esc(horaCorta(fin))} · ${fmtMin(t.horas * 60 + 30)} trabajadas</span>
        <span class="chips"><span class="chip good">+${fmtMin(t.acumula * 60)} acumulada</span><span class="chip extra">+30m extra</span></span>
      </span>
      ${tira(t.acumula * 60)}
    </div>
    <p class="ejemplo-nota">Así se verá cada jornada que apuntes. ${jornadas ? `Con <b>${plural(jornadas, 'jornada', 'jornadas')}</b> como esta tienes <b>un día libre</b>, y la media hora de más queda apuntada como extra sin cobrar.` : ''}</p>
    <div class="result" aria-hidden="true">
      <span class="r"><small>Trabajadas</small><b>${fmtMin(t.horas * 60 + 30)}</b></span>
      <span class="r good"><small>Acumuladas</small><b>+${fmtMin(t.acumula * 60)}</b></span>
      <span class="r extra"><small>Extra</small><b>+30m</b></span>
    </div>
    <div class="avance" aria-hidden="true">
      <span class="ring mini">${anilloSVG(trozos().n, (t.acumula * 60) / trozos().min)}</span>
      <p><b>${fmtMin(t.acumula * 60)}</b> de ${fmtMin(dia * 60)}: se enciende un trozo del anillo. Con el anillo completo, día libre.</p>
    </div>
  </div>`;
}

const stat = (label, valor, cls = '') => `<div class="stat"><span class="stat-l">${label}</span><span class="stat-v ${cls}">${valor}</span></div>`;

/* ---------- Vistas ---------- */

function vInicio() {
  const b = resumenBolsa(state.registros, S());
  const tz = trozos();
  const m = momento;
  momento = null; // el anillo lo cuenta una vez
  const rm = resumenPeriodo(state.registros, S(), mesISO());
  const pend = extraPendienteTotal(state.registros, S());

  const vacia = !state.registros.length;
  const tipo0 = S().tipos[0];
  // Sin jornadas todavía: el anillo enseña en punteado lo que sumaría la primera, para que se entienda la idea.
  const pFantasma = vacia && tipo0 ? Math.min(tz.n, (tipo0.acumula * 60) / tz.min) : 0;
  const pill = b.saldo < 0 ? `<span class="pill neg">Has librado ${fmtMin(-b.saldo)} de más</span>` : '';
  const dias = b.diasDisponibles;
  // Con un día ya ganado y sin horas sueltas, el anillo se queda encendido entero: ese día está ahí, guardado.
  const completo = dias > 0 && b.resto === 0;

  return `
  <h1 class="page-title"><span class="vh">Jornada: tus horas a </span>${esc(fmtHoy())}</h1>
  <div class="cols"><div class="col">
  <section class="hero" aria-label="Horas acumuladas">
    <div class="hero-text">
      <p class="eyebrow">Horas acumuladas</p>
      <p class="hero-num ${b.saldo < 0 ? 'neg' : ''}">${fmtMin(b.saldo)}</p>
      ${pill}
      ${dias ? `<p class="hero-sub">Tienes <b class="good">${plural(dias, 'día libre guardado', 'días libres guardados')}</b>.</p>` : ''}
      <p class="hero-sub">${completo ? `El anillo está completo. Para el siguiente día libre te faltan <b>${fmtMin(b.paraSiguiente)}</b>.` : `Te ${b.paraSiguiente === 60 ? 'falta' : 'faltan'} <b>${fmtMin(b.paraSiguiente)}</b> para el siguiente día libre. Cada trozo del anillo es ${tz.min === 60 ? 'una hora' : fmtMin(tz.min)}.`}</p>
      ${pFantasma ? `<p class="hero-sub">Cada jornada «${esc(tipo0.nombre)}» suma <b>${fmtMin(tipo0.acumula * 60)}</b>.</p>` : ''}
    </div>
    <div class="ring ${dias ? 'has' : ''} ${completo ? 'completo' : ''} ${m ? esc(m.tipo) : ''}" role="img" aria-label="${plural(dias, 'día libre disponible', 'días libres disponibles')}. Llevas ${dec(b.resto)} de ${dec(b.dia)} horas para el siguiente.">
      ${anilloSVG(tz.n, completo ? tz.n : b.saldo > 0 ? b.resto / tz.min : 0, { fantasma: pFantasma, desde: m ? (m.tipo === 'suma' ? m.desde : m.tipo === 'gasta' ? null : 0) : null, destello: m?.tipo === 'gana' || m?.tipo === 'gasta' })}
      <span class="ring-c"><b>${dias}</b><small>${dias === 1 ? 'día libre' : 'días libres'}</small></span>
    </div>
  </section>

  <div class="actions">
    <button type="button" class="btn primary" data-action="nueva-jornada">${ico('plus')}Añadir jornada</button>
    <button type="button" class="btn" data-action="nuevo-libre">${ico('sun')}Librar un día</button>
  </div>
  <p class="center tight"><button type="button" class="link" data-action="nuevo-ajuste">Festivo, vacaciones o ajuste de horas</button></p>
  <section class="stats" aria-label="Este mes">
    ${stat('Jornadas este mes', rm.dias)}
    ${stat('Trabajadas este mes', fmtMin(rm.trabajadas))}
    ${stat('Extra este mes', fmtMin(rm.extra), rm.extra ? 'extra' : '')}
    ${stat('Extra sin cobrar', fmtMin(pend), pend ? 'extra' : '')}
  </section>
  ${pend ? `<div class="actions"><button type="button" class="btn" data-action="extras">${ico('check')}Apuntar horas extra cobradas</button></div>` : ''}
  </div><div class="col">
  <div class="sec-head"><h2>Últimos registros</h2>${state.registros.length ? '<button type="button" class="link" data-ir="registro">Ver todo</button>' : ''}</div>
  ${vacia ? ejemplo() : lista(ordenados().slice(0, 5), '')}
  </div></div>`;
}

function vRegistro() {
  const regs = ordenados().filter((r) => r.fecha.startsWith(mes));
  const r = resumenPeriodo(state.registros, S(), mes);
  const neto = r.acumulada - r.librado; // lo ganado en el mes menos lo que se ha librado
  return `
  <h1 class="page-title">Registro</h1>
  <div class="cols ancho-der"><div class="col fija">
  ${selectorMes(fmtMes(mes))}
  <section class="stats four" aria-label="Totales del mes">
    ${stat('Jornadas', r.dias)}
    ${stat('Trabajadas', fmtMin(r.trabajadas))}
    ${stat(r.librado ? 'Saldo del mes' : 'Acumuladas', `${neto > 0 && r.librado ? '+' : ''}${fmtMin(neto)}`, neto > 0 ? 'good' : '')}
    ${stat('Extra', fmtMin(r.extra), r.extra ? 'extra' : '')}
  </section>
  ${r.librado ? `<p class="help flush">Saldo del mes: <b class="good">+${fmtMin(r.acumulada)}</b> acumuladas menos ${fmtMin(r.librado)} libradas.</p>` : ''}
  ${regs.length ? `<p class="help flush leyenda"><span class="tira" aria-hidden="true"><i style="--f:100%"></i></span>Cada barra es una hora que suma al anillo. El anillo tachado es un día librado.</p>` : ''}
  </div><div class="col">
  ${lista(regs, `Sin citación en ${fmtMes(mes).toLowerCase()}: no hay nada apuntado este mes.`)}
  </div></div>`;
}

function fmtSemana(lunes) {
  const a = parseFecha(lunes);
  const b = parseFecha(moverDia(lunes, 6));
  const dm = (d, conMes) => d.toLocaleDateString('es-ES', conMes ? { day: 'numeric', month: 'short' } : { day: 'numeric' }).replace('.', '');
  return `${dm(a, a.getMonth() !== b.getMonth())} – ${dm(b, true)} ${b.getFullYear()}`;
}

const barraPeriodo = () => `<div class="chip-bar" role="group" aria-label="Periodo">
    ${[['semana', 'Semana'], ['mes', 'Mes'], ['año', 'Año']].map(([v, n]) => `<button type="button" class="chip-btn ${modoResumen === v ? 'on' : ''}" data-modo="${v}" aria-pressed="${modoResumen === v}">${n}</button>`).join('')}
  </div>`;

/** La semana con las mismas columnas que la hoja de la productora, para copiarla tal cual. */
function vSemana() {
  const p = parteSemanal(state.registros, S(), semana);
  const hoy = fechaISO();
  const vacio = '<td class="dim">·</td>';
  const filas = p.dias.map((d) => {
    const f = parseFecha(d.fecha);
    const dia = `<th scope="row"><span class="p-dow">${f.toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '')}</span> ${f.getDate()}/${f.getMonth() + 1}</th>`;
    const saldo = `${d.compensadas ? `<td class="neg">${h1(d.compensadas)}</td>` : vacio}${d.acumuladas ? `<td class="good">${h1(d.acumuladas)}</td>` : vacio}${d.extras ? `<td class="extra">${h1(d.extras)}</td>` : vacio}`;
    if (d.realizadas == null) {
      return `<tr class="${d.fecha === hoy ? 'hoy' : ''}">${dia}<td colspan="5" class="p-texto">${esc(d.texto)}</td>${saldo}</tr>`;
    }
    return `<tr class="${d.fecha === hoy ? 'hoy' : ''}">${dia}<td>${esc(horaCorta(d.inicio))}</td><td>${esc(horaCorta(d.fin))}</td><td>${h1(d.comidaMin)}</td><td>${h1(d.realizadas)}</td><td>${h1(d.citadas)}</td>${saldo}</tr>`;
  }).join('');
  const notas = p.dias.filter((d) => d.notas).map((d) => `<li><b>${parseFecha(d.fecha).getDate()}/${parseFecha(d.fecha).getMonth() + 1}</b> ${esc(d.notas)}</li>`).join('');
  const hay = p.dias.some((d) => d.realizadas != null || d.texto || d.compensadas || d.acumuladas);

  return `
  <h1 class="page-title">Resumen</h1>
  ${barraPeriodo()}
  ${selectorMes(fmtSemana(semana))}
  <p class="help flush">Las mismas columnas que la hoja semanal de producción, para copiarla sin hacer cuentas.</p>
  <div class="parte-wrap" tabindex="0" role="region" aria-label="Parte semanal">
    <table class="parte">
      <thead><tr><th scope="col">Fecha</th><th scope="col">Inicio</th><th scope="col">Fin</th><th scope="col">Comida</th><th scope="col">Realiz.</th><th scope="col">Citadas</th><th scope="col">Compens.</th><th scope="col">Acumul.</th><th scope="col">Extras</th></tr></thead>
      <tbody>${filas}</tbody>
    </table>
  </div>
  ${hay ? `<div class="result total">
    <span class="r ${p.neto < 0 ? 'neg' : 'good'}"><small>Total horas (acumuladas menos compensadas)</small><b>${h1(p.neto)}</b></span>
    <span class="r ${p.extras ? 'extra' : 'dim'}"><small>Horas extras</small><b>${h1(p.extras)}</b></span>
  </div>` : '<p class="empty-line">No hay nada apuntado esta semana.</p>'}
  ${notas ? `<div class="sec-head"><h2>Observaciones</h2></div><ul class="obs">${notas}</ul>` : ''}`;
}

/** El periodo en anillos: los completos son días ganados, el último va por donde vayas y los huecos son días librados. */
function filaDias(r, diaMin) {
  if (!diaMin) return '';
  const t = trozos();
  const ganados = Math.floor(r.acumulada / diaMin);
  const resto = (r.acumulada % diaMin) / t.min;
  const TOPE = 9;
  let s = '';
  for (let i = 0; i < Math.min(ganados, TOPE); i++) s += `<span class="ring mini lleno">${anilloSVG(t.n, t.n)}</span>`;
  if (ganados > TOPE) s += `<span class="dias-mas">+${ganados - TOPE}</span>`;
  if (resto > 0.01 || !ganados) s += `<span class="ring mini">${anilloSVG(t.n, resto)}</span>`;
  if (r.diasLibres) {
    s += '<span class="dias-sep"></span>';
    for (let i = 0; i < Math.min(r.diasLibres, 6); i++) s += `<span class="ring mini librado">${anilloSVG(t.n, 0)}</span>`;
    if (r.diasLibres > 6) s += `<span class="dias-mas">+${r.diasLibres - 6}</span>`;
  }
  return `<div class="dias-fila" aria-hidden="true">${s}</div>`;
}

function vResumen() {
  if (modoResumen === 'semana') return vSemana();
  const prefijo = modoResumen === 'mes' ? mes : mes.slice(0, 4);
  const label = modoResumen === 'mes' ? fmtMes(mes) : mes.slice(0, 4);
  const r = resumenPeriodo(state.registros, S(), prefijo);
  const diaMin = (Number(S().horasDiaLibre) || 0) * 60;
  const proyectos = r.proyectos.map((p) => `<li class="proj">
      <div class="proj-head"><span class="proj-name">${esc(p.proyecto)}</span><span class="proj-days">${plural(p.dias, 'jornada', 'jornadas')}</span></div>
      <div class="proj-meta">${fmtMin(p.trabajadas)} trabajadas</div>
      <div class="chips">
        ${p.acumulada ? `<span class="chip good">+${fmtMin(p.acumulada)} acumuladas</span>` : ''}
        ${p.extra ? `<span class="chip extra">+${fmtMin(p.extra)} extra</span>` : ''}
        ${p.extraPendiente ? `<span class="chip">${fmtMin(p.extraPendiente)} sin cobrar</span>` : ''}
      </div>
    </li>`).join('');

  return `
  <h1 class="page-title">Resumen</h1>
  <div class="cols"><div class="col fija">
  ${barraPeriodo()}
  ${selectorMes(label)}
  <section class="stats six con-lead" aria-label="Totales">
    <div class="stat lead">
      <span class="stat-l">Horas acumuladas</span>
      <span class="stat-v ${r.acumulada ? 'good' : ''}">${fmtMin(r.acumulada)}</span>
      ${filaDias(r, diaMin)}
      <span class="stat-n">${r.acumulada >= diaMin && diaMin ? `Dan para <b>${plural(Math.floor(r.acumulada / diaMin), 'día libre', 'días libres')}</b>${r.acumulada % diaMin ? ` y ${fmtMin(r.acumulada % diaMin)}` : ''}${r.diasLibres ? `. Has librado <b>${plural(r.diasLibres, 'día', 'días')}</b> (anillo tachado)` : ''}.` : `Cada ${fmtMin(diaMin)} acumuladas son un día libre.${r.diasLibres ? ` Has librado <b>${plural(r.diasLibres, 'día', 'días')}</b> (anillo tachado).` : ''}`}</span>
    </div>
    ${stat('Jornadas', r.dias)}
    ${stat('Horas trabajadas', fmtMin(r.trabajadas))}
    ${stat('Días librados', `${r.diasLibres}<small>${r.librado ? ` · ${fmtMin(r.librado)}` : ''}</small>`)}
    ${stat('Extra cobrada', fmtMin(r.extraCobrada), r.extraCobrada ? 'paid' : '')}
    ${stat('Extra sin cobrar', fmtMin(r.extraPendiente), r.extraPendiente ? 'extra' : '')}
    ${r.cargas || r.descargas || r.jefes || r.bonus ? stat('Cargas y descargas', `${r.cargas} y ${r.descargas}`) + stat(`Bonus${r.jefes ? ` · ${plural(r.jefes, 'día', 'días')} de jefe` : ''}`, euros(r.bonus), r.bonus ? 'good' : '') : ''}
  </section>
  ${r.extra ? `<div class="actions"><button type="button" class="btn" data-action="extras">${ico('check')}Apuntar horas extra cobradas</button></div>` : ''}
  </div><div class="col">
  <div class="sec-head"><h2>Por proyecto</h2></div>
  ${r.proyectos.length ? `<ul class="list projs">${proyectos}</ul>` : `<div class="empty">${ico('sheet')}<p>Sin rodaje en este periodo. Aquí verás las horas de cada proyecto.</p></div>`}
  <div class="actions">
    <button type="button" class="btn" data-action="csv" data-prefijo="${prefijo}">${ico('sheet')}Exportar a Excel (${esc(label)})</button>
  </div>
  </div></div>`;
}

function chipGroup(name, opciones, actual, label) {
  return `<div class="chip-bar wrap" role="radiogroup" aria-label="${label}">
    ${opciones.map(([v, n]) => `<label class="chip-btn"><input type="radio" name="${name}" value="${v}" data-set-str="${name}" ${actual === v ? 'checked' : ''}><span>${n}</span></label>`).join('')}
  </div>`;
}

function vAjustes() {
  const s = S();
  const tipos = s.tipos.map((t, i) => `
    <div class="group tipo" data-i="${i}">
      <div class="tipo-head">
        <span class="dot" style="--tile:var(--t${i % 5})"></span>
        <input class="tipo-nombre" id="tipo-${i}-nombre" data-tipo="nombre" value="${esc(t.nombre)}" aria-label="Nombre del tipo">
        ${s.tipos.length > 1 ? `<button type="button" class="link danger" data-action="borrar-tipo" data-i="${i}">Quitar</button>` : ''}
      </div>
      <div class="fields three">
        <label for="tipo-${i}-horas">Horas de trabajo<input id="tipo-${i}-horas" type="number" inputmode="decimal" step="0.25" min="0" data-tipo="horas" value="${t.horas}"></label>
        <label for="tipo-${i}-comida">Comida (min)<input id="tipo-${i}-comida" type="number" inputmode="numeric" step="5" min="0" data-tipo="comidaMin" value="${t.comidaMin}"></label>
        <label for="tipo-${i}-acum">Acumula (h)<input id="tipo-${i}-acum" type="number" inputmode="decimal" step="0.25" min="0" data-tipo="acumula" value="${t.acumula}"></label>
      </div>
    </div>`).join('');

  const listaPerfiles = perfiles.lista.map((p) => `
    <div class="perfil ${p.id === perfiles.activo ? 'on' : ''}">
      <input class="tipo-nombre" value="${esc(p.nombre)}" data-perfil-nombre="${esc(p.id)}" aria-label="Nombre del perfil">
      ${p.id === perfiles.activo ? `<span class="chip good">${ico('check')}En uso</span>` : `<button type="button" class="btn compact" data-action="usar-perfil" data-id="${esc(p.id)}">Usar</button>`}
      ${perfiles.lista.length > 1 ? `<button type="button" class="link danger" data-action="borrar-perfil" data-id="${esc(p.id)}">Borrar</button>` : ''}
    </div>`).join('');

  const listaPlantillas = s.plantillas.map((p) => `
    <div class="perfil plantilla-fila">
      <input class="tipo-nombre" value="${esc(p.nombre)}" data-plantilla-nombre="${esc(p.id)}" aria-label="Nombre de la plantilla">
      <button type="button" class="link danger" data-action="borrar-plantilla" data-id="${esc(p.id)}">Borrar</button>
    </div>
    <p class="help flush">${esc(resumenPlantilla(p))}</p>`).join('');

  return `
  <h1 class="page-title">Ajustes</h1>
  <nav class="chip-bar indice" aria-label="Ir a una sección de Ajustes">
    ${[['perfiles', 'Perfiles'], ['pantalla', 'Pantalla'], ['tipos', 'Tipos de jornada'], ['plantillas', 'Plantillas'], ['horas', 'Horas'], ['excel', 'Excel'], ['carga', 'Carga y descarga'], ['copia', 'Copia']]
      .map(([id, n]) => `<button type="button" class="chip-btn" data-sec="sec-${id}">${n}</button>`).join('')}
  </nav>
  <div class="cols"><div class="col">

  ${nube.disponible() ? `<h2>Nube</h2><div id="nube-sec">${contenidoNube()}</div>` : ''}

  <h2 id="sec-perfiles">Perfiles</h2>
  <p class="help">Cada perfil lleva sus propias jornadas y ajustes: otra persona, otro trabajo o uno de pruebas para trastear sin tocar tus datos.</p>
  <div class="group">${listaPerfiles}</div>
  <button type="button" class="btn" data-action="nuevo-perfil">${ico('plus')}Crear perfil</button>

  <h2 id="sec-pantalla">Pantalla</h2>
  <div class="group">
    <div class="setting"><span class="setting-l">Tamaño de letra</span>
      ${chipGroup('tamanoLetra', [['normal', 'Normal'], ['grande', 'Grande'], ['muy-grande', 'Muy grande']], s.tamanoLetra || 'normal', 'Tamaño de letra')}</div>
    <div class="setting"><span class="setting-l">Tema</span>
      ${chipGroup('tema', [['auto', 'Automático'], ['claro', 'Claro'], ['oscuro', 'Oscuro']], s.tema || 'auto', 'Tema')}</div>
  </div>

  <h2 id="sec-tipos">Tipos de jornada</h2>
  <p class="help">Lo que se rellena por defecto al añadir una jornada. Cambiarlo no altera las jornadas que ya has guardado.</p>
  ${tipos}
  <button type="button" class="btn" data-action="nuevo-tipo">${ico('plus')}Añadir tipo de jornada</button>

  <h2 id="sec-plantillas">Plantillas de jornada especial</h2>
  <p class="help">${s.plantillas.length
    ? 'Se aplican desde «Nueva jornada». Para cambiar una, aplícala, cambia lo que quieras y guárdala con el mismo nombre.'
    : 'Al añadir una jornada, marca «Jornada especial», cambia los valores que quieras y pulsa «Guardar plantilla». Aquí verás las que guardes.'}</p>
  ${s.plantillas.length ? `<div class="group">${listaPlantillas}</div>` : ''}

  </div><div class="col">
  <h2 id="sec-horas">Horas acumuladas y extra</h2>
  <div class="group fields">
    <label for="set-dia">Horas para librar un día<input id="set-dia" type="number" inputmode="decimal" step="0.5" min="1" data-set="horasDiaLibre" value="${s.horasDiaLibre}"></label>
    <label for="set-saldo">Horas que ya tenías acumuladas<input id="set-saldo" type="number" inputmode="decimal" step="0.25" data-set="saldoInicial" value="${s.saldoInicial}">
      <small>Las que llevabas antes de empezar a usar la app.</small></label>
    <label for="set-frac">Las horas extra cuentan por
      <select id="set-frac" data-set="fraccionExtraMin">
        ${[[0, 'minuto exacto'], [15, 'fracciones de 15 min'], [30, 'fracciones de 30 min'], [60, 'horas completas']]
          .map(([v, n]) => `<option value="${v}" ${Number(s.fraccionExtraMin) === v ? 'selected' : ''}>${n}</option>`).join('')}
      </select></label>
    <label class="check" for="set-prorr"><input id="set-prorr" type="checkbox" data-set="prorratearJornadaCorta" ${s.prorratearJornadaCorta ? 'checked' : ''}>
      <span>Si una jornada acaba antes de lo previsto, acumular solo lo que se trabajó de más</span></label>
  </div>

  <h2 id="sec-excel">Traer las horas del Excel</h2>
  <p class="help">Elige el Excel donde llevabas la jornada (una hoja por mes) y la app apunta sola todos los días. Antes de guardar nada te enseña lo que ha encontrado.</p>
  <div class="actions">
    <label class="btn" for="excel">${ico('sheet')}Importar Excel<input id="excel" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-action="excel" hidden></label>
  </div>

  <h2 id="sec-carga">Carga, descarga y jefe</h2>
  <p class="help">Lo que se aplica al marcar «Carga», «Descarga» o «Jefe» en una jornada. En la carga sales más tarde y ese rato va a horas extra; en la descarga entras antes, ese rato se acumula y te dan un bonus; si sustituyes al jefe, te dan otro bonus.</p>
  <div class="group fields two">
    <label for="set-carga">Carga: extra (min)<input id="set-carga" type="number" inputmode="numeric" step="5" min="0" data-set="cargaMin" value="${s.cargaMin}"></label>
    <label for="set-desc">Descarga: acumula (min)<input id="set-desc" type="number" inputmode="numeric" step="5" min="0" data-set="descargaMin" value="${s.descargaMin}"></label>
    <label for="set-bonus">Descarga: bonus (€)<input id="set-bonus" type="number" inputmode="decimal" step="any" min="0" data-set="descargaBonus" value="${s.descargaBonus}"></label>
    <label for="set-jefe">Jefe: bonus (€)<input id="set-jefe" type="number" inputmode="decimal" step="any" min="0" data-set="jefeBonus" value="${s.jefeBonus}"></label>
  </div>

  <h2 id="sec-copia">Copia de seguridad</h2>
  <p class="help">${nube.vinculado(perfiles.activo)
    ? 'Tus horas se guardan en este dispositivo y en la nube. Aun así, puedes exportar una copia de vez en cuando.'
    : `Tus datos se guardan solo en este dispositivo. Exporta una copia de vez en cuando${nube.disponible() ? '' : ', y úsala para pasar tus horas del iPhone al ordenador'}.`}</p>
  <div class="actions">
    <button type="button" class="btn" data-action="exportar">${ico('down')}Exportar copia</button>
    <label class="btn" for="importar">${ico('up')}Importar copia<input id="importar" type="file" accept="application/json,.json" data-action="importar" hidden></label>
  </div>
  <div class="peligro">
    <p class="help flush">Borra todas las jornadas y ajustes de este perfil. No se puede deshacer: exporta antes una copia.</p>
    <button type="button" class="btn danger" data-action="borrar-todo">${ico('trash')}Borrar todos los datos</button>
  </div>
  </div></div>
  <p class="help center">${plural(state.registros.length, 'registro guardado', 'registros guardados')}${perfiles.lista.length > 1 ? ` en «${esc(perfilActivo().nombre)}»` : ''} · Versión ${VERSION}</p>`;
}

const VISTAS = { inicio: vInicio, registro: vRegistro, resumen: vResumen, ajustes: vAjustes };

function render() {
  aplicarApariencia();
  document.body.dataset.tab = tab;
  app.innerHTML = VISTAS[tab]();
  const bp = $('#btn-perfil');
  bp.hidden = perfiles.lista.length < 2;
  bp.innerHTML = `${ico('user')}<span>${esc(perfilActivo().nombre)}</span>`;
  bp.setAttribute('aria-label', `Perfil: ${perfilActivo().nombre}. Cambiar de perfil`);
  $$('.nav button').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  moverLente();
  const bv = resumenBolsa(state.registros, S());
  bolsaVista = { dias: bv.diasDisponibles, resto: bv.resto };
}

/** Coloca la "lente" de cristal sobre la pestaña activa (se desliza gracias a la transición CSS). */
let lenteEn = null;
function moverLente(forzar) {
  const nav = $('.nav');
  const b = $('.nav button.on');
  const lente = $('.nav-lens');
  if (!b || !lente) return;
  // Medir obliga al navegador a calcular toda la página: solo se hace si la lente tiene que moverse.
  if (forzar !== true && lenteEn === b) return;
  lenteEn = b;
  lente.style.width = `${b.offsetWidth}px`;
  lente.style.height = `${b.offsetHeight}px`;
  lente.style.transform = `translate(${b.offsetLeft}px, ${b.offsetTop}px)`;
  if (!nav.classList.contains('ready')) requestAnimationFrame(() => requestAnimationFrame(() => nav.classList.add('ready')));
}
addEventListener('resize', () => moverLente(true));
document.fonts?.ready.then(() => moverLente(true));

const sinMovimiento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function irA(t) {
  const cambia = t !== tab;
  tab = t;
  render();
  window.scrollTo(0, 0);
  // La vista nueva entra subiendo un poco, para que el cambio de pestaña no sea un corte seco.
  if (cambia && !sinMovimiento()) app.animate([{ opacity: 0, transform: 'translateY(0.75rem)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
}

/* ---------- Formularios (hoja) ---------- */

function ultimaJornada() {
  return ordenados().find((r) => r.kind === 'jornada');
}

function abrirJornada(reg) {
  const nuevo = !reg;
  const ult = ultimaJornada();
  const tipo = reg ? tipoDe(reg.tipoId) : tipoDe(ult?.tipoId) || S().tipos[0];
  const inicio = reg?.inicio || ult?.inicio || '08:00';
  const r = reg || {
    fecha: fechaISO(), tipoId: tipo.id, proyecto: ult?.proyecto || '', inicio,
    fin: fromMin(toMin(inicio) + tipo.horas * 60 + tipo.comidaMin),
    comidaMin: tipo.comidaMin, horasPrevistas: tipo.horas, acumula: tipo.acumula, extraManual: null, extraPagada: false, notas: '',
    carga: false, descarga: false, jefe: false, bonus: 0, especial: null,
  };
  // Valores de carga, descarga, jefe y extra para este día: los de Ajustes o los de la jornada especial.
  const p0 = ajustesDeJornada(r, S());
  const esp = !!r.especial;
  const proyectos = [...new Set(state.registros.map((x) => x.proyecto).filter(Boolean))];

  sheet.innerHTML = `<form method="dialog" class="sheet-form" id="f-jornada">
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-head"><h3 id="sheet-title">${nuevo ? 'Nueva jornada' : 'Editar jornada'}</h3><button type="button" class="link" data-close>Cancelar</button></div>
    <div class="chip-bar wrap" role="radiogroup" aria-label="Tipo de jornada">
      ${S().tipos.map((t, i) => `<label class="chip-btn"><input type="radio" name="tipoId" value="${esc(t.id)}" ${t.id === r.tipoId ? 'checked' : ''}><span><i class="dot" style="--tile:var(--t${i % 5})"></i>${esc(t.nombre)}</span></label>`).join('')}
      ${!tipoDe(r.tipoId) ? `<label class="chip-btn"><input type="radio" name="tipoId" value="${esc(r.tipoId)}" checked><span>${esc(r.tipoNombre || 'Otro')}</span></label>` : ''}
    </div>
    <div class="chip-bar wrap fila" role="group" aria-label="Carga, descarga y jefe">
      <label class="chip-btn"><input type="checkbox" name="carga" ${r.carga ? 'checked' : ''}><span>Carga <small data-chip="carga"></small></span></label>
      <label class="chip-btn"><input type="checkbox" name="descarga" ${r.descarga ? 'checked' : ''}><span>Descarga <small data-chip="descarga"></small></span></label>
      <label class="chip-btn"><input type="checkbox" name="jefe" ${r.jefe ? 'checked' : ''}><span>Jefe <small data-chip="jefe"></small></span></label>
    </div>
    <div class="plantillas-bar" ${S().plantillas.length ? '' : 'hidden'}>
      <span class="plantillas-l" id="pl-l">Plantillas</span>
      <div class="chip-bar wrap" role="group" aria-labelledby="pl-l">${chipsPlantillas()}</div>
    </div>
    <div class="fields two duo">
      <label for="j-fecha">Fecha<input id="j-fecha" type="date" name="fecha" value="${esc(r.fecha)}" required></label>
      <label for="j-proyecto">Proyecto<input id="j-proyecto" name="proyecto" list="dl-proyectos" value="${esc(r.proyecto)}" placeholder="Serie, anuncio…" autocomplete="off"></label>
    </div>
    <datalist id="dl-proyectos">${proyectos.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
    <div class="fields three">
      <label for="j-inicio">Entrada<input id="j-inicio" type="time" name="inicio" value="${esc(r.inicio)}" required></label>
      <label for="j-fin">Salida<input id="j-fin" type="time" name="fin" value="${esc(r.fin)}" required></label>
      <label for="j-comida">Comida (min)<input id="j-comida" type="number" inputmode="numeric" name="comidaMin" step="5" min="0" value="${r.comidaMin}"></label>
    </div>
    <output class="result" id="preview" for="j-inicio j-fin j-comida"></output>
    <label class="check" for="j-especial"><input id="j-especial" type="checkbox" name="esEspecial" ${esp ? 'checked' : ''}><span>Jornada especial: cambiar los valores de este día</span></label>
    <fieldset class="especial" id="especial" ${esp ? '' : 'hidden'}>
      <legend>Horas de este día</legend>
      <div class="fields two">
        <label for="j-prev">Citadas (h)<input id="j-prev" type="number" inputmode="decimal" name="horasPrevistas" step="any" min="0" value="${r.horasPrevistas}"></label>
        <label for="j-acum">Acumula (h)<input id="j-acum" type="number" inputmode="decimal" name="acumula" step="any" value="${r.acumula}"></label>
        <label for="j-extra">Extra (h)<input id="j-extra" type="number" inputmode="decimal" name="extraManual" step="any" min="0" value="${r.extraManual ?? ''}" placeholder="Auto"></label>
        <label for="j-frac">Extra cuenta por
          <select id="j-frac" name="fraccionExtraMin">
            ${[[0, 'minuto exacto'], [15, '15 min'], [30, '30 min'], [60, 'horas completas']]
              .map(([v, n]) => `<option value="${v}" ${Number(p0.fraccionExtraMin) === v ? 'selected' : ''}>${n}</option>`).join('')}
          </select></label>
      </div>
      <p class="help flush">Citadas: las horas de citación sin la comida (de 8:00 a 18:00 son 9). Deja «Extra» vacío para que se calcule sola.</p>
      <label class="check" for="j-prorr"><input id="j-prorr" type="checkbox" name="prorratearJornadaCorta" ${p0.prorratearJornadaCorta ? 'checked' : ''}><span>Si acaba antes, acumular solo lo trabajado de más</span></label>
      <h4>Carga, descarga y bonus</h4>
      <div class="fields two">
        <label for="j-pcarga">Carga: extra (min)<input id="j-pcarga" type="number" inputmode="numeric" name="cargaMin" step="5" min="0" value="${p0.cargaMin}"></label>
        <label for="j-pdesc">Descarga: acumula (min)<input id="j-pdesc" type="number" inputmode="numeric" name="descargaMin" step="5" min="0" value="${p0.descargaMin}"></label>
        <label for="j-pdbonus">Descarga: bonus (€)<input id="j-pdbonus" type="number" inputmode="decimal" name="descargaBonus" step="any" min="0" value="${p0.descargaBonus}"></label>
        <label for="j-pjefe">Jefe: bonus (€)<input id="j-pjefe" type="number" inputmode="decimal" name="jefeBonus" step="any" min="0" value="${p0.jefeBonus}"></label>
        <label for="j-bonus">Bonus total del día (€)<input id="j-bonus" type="number" inputmode="decimal" name="bonus" step="any" min="0" value="${Number(r.bonus) || 0}"></label>
      </div>
      <h4>Guardar como plantilla</h4>
      <p class="help flush">Guarda todo lo de esta jornada (horas, entrada y salida, carga, bonus…) para usarlo otro día. La fecha y el proyecto no se guardan.</p>
      <div class="plantilla-guardar">
        <input id="j-pnombre" name="plantillaNombre" aria-label="Nombre de la plantilla" value="${esc(r.plantilla || '')}" placeholder="Nombre: Noche, Festivo…" autocomplete="off" enterkeyhint="done">
        <button type="button" class="btn" data-guardar-plantilla>${ico('down')}Guardar plantilla</button>
      </div>
    </fieldset>
    <label class="check" for="j-pagada"><input id="j-pagada" type="checkbox" name="extraPagada" ${r.extraPagada ? 'checked' : ''}><span>Ya he cobrado las horas extra de este día</span></label>
    <label for="j-notas">Notas<textarea id="j-notas" name="notas" rows="2" placeholder="Opcional">${esc(r.notas)}</textarea></label>
    <div class="sheet-actions">
      ${nuevo ? '' : `<button type="button" class="btn danger" data-borrar="${reg.id}">${ico('trash')}Eliminar</button>`}
      <button class="btn primary" value="ok">Guardar</button>
    </div>
  </form>`;

  const f = $('#f-jornada');
  let finTocado = !nuevo;
  let plantillaAplicada = r.plantilla || null;
  // Valor de cada parámetro la última vez que se aplicó, para sumar o restar solo la diferencia.
  let previos = Object.fromEntries(PARAMS_ESPECIAL.map((k) => [k, Number(p0[k]) || 0]));
  const P = (k) => (f.esEspecial.checked ? Number(f[k].value) || 0 : Number(S()[k]) || 0);
  const pintarChips = () => {
    $('[data-chip="carga"]', f).textContent = `+${fmtMin(P('cargaMin'))} extra`;
    $('[data-chip="descarga"]', f).textContent = `+${fmtMin(P('descargaMin'))} acumulada${P('descargaBonus') ? ` y ${euros(P('descargaBonus'))}` : ''}`;
    $('[data-chip="jefe"]', f).textContent = `+${euros(P('jefeBonus'))}`;
  };
  const preview = () => {
    pintarChips();
    const d = leerJornada(f);
    const c = calcularJornada(d, S());
    if (minutosTrabajados(d) === 0) {
      $('#preview', f).innerHTML = '<span class="result-warn">Revisa la hora de entrada y la de salida.</span>';
      return;
    }
    $('#preview', f).innerHTML = `
      <span class="r"><small>Trabajadas</small><b>${fmtMin(c.trabajadas)}</b></span>
      <span class="r good"><small>Acumuladas</small><b>+${fmtMin(c.acumulada)}</b></span>
      <span class="r ${c.extra ? 'extra' : 'dim'}"><small>Extra</small><b>${c.extra ? '+' + fmtMin(c.extra) : '0h'}</b></span>
      ${Number(d.bonus) ? `<span class="result-note good">Bonus de ${euros(d.bonus)}</span>` : ''}
      ${c.deficit ? `<span class="result-note">${fmtMin(c.deficit)} menos de lo citado</span>` : ''}`;
  };
  const mover = (campo, min) => {
    if (toMin(campo.value) != null) campo.value = fromMin(toMin(campo.value) + min);
  };
  const sumar = (campo, n) => (campo.value = Math.max(0, Math.round(((Number(campo.value) || 0) + n) * 100) / 100));
  /** Si cambia lo que vale la carga, la descarga o el jefe con la casilla ya marcada, se ajusta solo la diferencia. */
  const aplicarCambiosParam = () => {
    const d = (k) => P(k) - previos[k];
    if (f.carga.checked && d('cargaMin')) { mover(f.fin, d('cargaMin')); finTocado = true; }
    if (f.descarga.checked && d('descargaMin')) {
      mover(f.inicio, -d('descargaMin'));
      sumar(f.horasPrevistas, d('descargaMin') / 60);
      sumar(f.acumula, d('descargaMin') / 60);
    }
    if (f.descarga.checked && d('descargaBonus')) sumar(f.bonus, d('descargaBonus'));
    if (f.jefe.checked && d('jefeBonus')) sumar(f.bonus, d('jefeBonus'));
    for (const k of PARAMS_ESPECIAL) previos[k] = P(k);
  };
  const ponerParams = (vals) => {
    for (const k of PARAMS_ESPECIAL) {
      if (f[k].type === 'checkbox') f[k].checked = !!vals[k];
      else f[k].value = vals[k] ?? 0;
    }
  };
  f.addEventListener('click', (e) => {
    const pl = e.target.closest('[data-plantilla]');
    if (pl) {
      const p = S().plantillas.find((x) => x.id === pl.dataset.plantilla);
      if (!p) return;
      const d = aplicarPlantilla(p, leerJornada(f));
      const radio = f.querySelector(`input[name="tipoId"][value="${CSS.escape(d.tipoId)}"]`);
      if (radio) radio.checked = true;
      for (const k of ['inicio', 'fin', 'comidaMin', 'horasPrevistas', 'acumula', 'bonus', 'notas']) if (d[k] != null) f[k].value = d[k];
      f.extraManual.value = d.extraManual ?? '';
      for (const k of ['extraPagada', 'carga', 'descarga', 'jefe']) f[k].checked = !!d[k];
      f.esEspecial.checked = true;
      $('#especial', f).hidden = false;
      ponerParams(ajustesDeJornada(d, S()));
      previos = Object.fromEntries(PARAMS_ESPECIAL.map((k) => [k, P(k)]));
      f.plantillaNombre.value = p.nombre;
      plantillaAplicada = p.nombre;
      finTocado = true;
      $$('[data-plantilla]', f).forEach((b) => b.classList.toggle('on', b === pl));
      preview();
      toast(`Plantilla «${p.nombre}» aplicada`);
      return;
    }
    if (e.target.closest('[data-guardar-plantilla]')) {
      const nombre = f.plantillaNombre.value.trim();
      if (!nombre) {
        f.plantillaNombre.focus();
        return toast('Ponle un nombre a la plantilla.', true);
      }
      const d = leerJornada(f);
      const yaEsta = S().plantillas.some((x) => x.nombre.trim().toLocaleLowerCase('es') === nombre.toLocaleLowerCase('es'));
      if (yaEsta && !confirm(`Ya hay una plantilla «${nombre}». ¿Sustituirla?`)) return;
      const { lista } = guardarPlantilla(S().plantillas, plantillaDeJornada({ ...d, tipoNombre: tipoDe(d.tipoId)?.nombre }, nombre));
      S().plantillas = lista;
      plantillaAplicada = nombre;
      const bar = $('.plantillas-bar', f);
      bar.hidden = false;
      $('.chip-bar', bar).innerHTML = chipsPlantillas(nombre);
      persistir(yaEsta ? 'Plantilla actualizada' : 'Plantilla guardada');
    }
  });
  f.addEventListener('input', (e) => {
    if (e.target.name === 'fin') finTocado = true;
    if (e.target.name === 'esEspecial') {
      $('#especial', f).hidden = !e.target.checked;
      if (!e.target.checked) {
        // Deja de ser especial: carga, descarga y jefe vuelven a valer lo de Ajustes.
        for (const k of PARAMS_ESPECIAL) previos[k] = Number(f[k].value) || 0;
        ponerParams(S());
        aplicarCambiosParam();
        // Las horas y el bonus, que ahora no se ven, vuelven a lo del tipo de jornada.
        const t = tipoDe(f.querySelector('input[name="tipoId"]:checked')?.value);
        const desc = f.descarga.checked ? P('descargaMin') / 60 : 0;
        if (t) {
          f.horasPrevistas.value = t.horas + desc;
          f.acumula.value = t.acumula + desc;
        }
        f.bonus.value = (f.jefe.checked ? P('jefeBonus') : 0) + (f.descarga.checked ? P('descargaBonus') : 0);
        f.extraManual.value = '';
        plantillaAplicada = null;
        $$('[data-plantilla]', f).forEach((b) => b.classList.remove('on'));
      } else {
        previos = Object.fromEntries(PARAMS_ESPECIAL.map((k) => [k, P(k)]));
      }
    }
    if (PARAMS_ESPECIAL.includes(e.target.name)) aplicarCambiosParam();
    if (e.target.name === 'tipoId') {
      const t = tipoDe(e.target.value);
      if (t) {
        f.comidaMin.value = t.comidaMin;
        f.horasPrevistas.value = t.horas;
        f.acumula.value = t.acumula;
        if (!finTocado && toMin(f.inicio.value) != null) f.fin.value = fromMin(toMin(f.inicio.value) + t.horas * 60 + t.comidaMin);
      }
    }
    if (e.target.name === 'carga') {
      // Carga: se sale más tarde y ese rato cuenta como extra.
      mover(f.fin, (e.target.checked ? 1 : -1) * P('cargaMin'));
      finTocado = true;
    }
    if (e.target.name === 'descarga') {
      // Descarga: se entra antes, ese rato se cita y se acumula, y se cobra el bonus.
      const signo = e.target.checked ? 1 : -1;
      const min = P('descargaMin');
      mover(f.inicio, -signo * min);
      sumar(f.horasPrevistas, (signo * min) / 60);
      sumar(f.acumula, (signo * min) / 60);
      sumar(f.bonus, signo * P('descargaBonus'));
      finTocado = true;
    }
    // Jefe: ese día sustituyes al jefe y cobras su bonus. No cambia las horas.
    if (e.target.name === 'jefe') sumar(f.bonus, (e.target.checked ? 1 : -1) * P('jefeBonus'));
    if (e.target.name === 'tipoId' && (f.carga.checked || f.descarga.checked)) {
      // Al cambiar de tipo las horas parten de cero: se quitan carga y descarga para no sumar dos veces.
      f.carga.checked = f.descarga.checked = false;
      f.bonus.value = f.jefe.checked ? P('jefeBonus') : 0;
    }
    if (e.target.name === 'horasPrevistas') f.acumula.value = Math.max(0, (Number(f.horasPrevistas.value) || 0) - (Number(S().horasDiaLibre) || 8));
    if (e.target.name === 'inicio' && !finTocado && toMin(f.inicio.value) != null) {
      f.fin.value = fromMin(toMin(f.inicio.value) + Number(f.horasPrevistas.value) * 60 + Number(f.comidaMin.value));
    }
    preview();
  });
  f.addEventListener('submit', (e) => {
    if (e.submitter?.value !== 'ok') return;
    const d = leerJornada(f);
    if (!d.fecha || toMin(d.inicio) == null || toMin(d.fin) == null) {
      e.preventDefault();
      toast('Falta la fecha o alguna hora.', true);
      return;
    }
    const t = tipoDe(d.tipoId);
    const obj = { ...(reg || { id: nuevoId(), creado: Date.now() }), ...d, kind: 'jornada', tipoNombre: t?.nombre || reg?.tipoNombre };
    if (d.especial && plantillaAplicada) obj.plantilla = plantillaAplicada;
    else delete obj.plantilla;
    if (reg) state.registros = state.registros.map((x) => (x.id === reg.id ? obj : x));
    else state.registros.push(obj);
    persistir(nuevo ? 'Jornada guardada' : 'Cambios guardados');
  });
  preview();
  abrirHoja();
}

function leerJornada(f) {
  return {
    fecha: f.fecha.value,
    tipoId: f.querySelector('input[name="tipoId"]:checked')?.value || S().tipos[0].id,
    proyecto: f.proyecto.value.trim(),
    inicio: f.inicio.value,
    fin: f.fin.value,
    comidaMin: Number(f.comidaMin.value) || 0,
    horasPrevistas: Number(f.horasPrevistas.value) || 0,
    acumula: Number(f.acumula.value) || 0,
    extraManual: f.extraManual.value === '' ? null : Math.max(0, Number(f.extraManual.value) || 0),
    extraPagada: f.extraPagada.checked,
    carga: f.carga.checked,
    descarga: f.descarga.checked,
    jefe: f.jefe.checked,
    bonus: Math.max(0, Number(f.bonus.value) || 0),
    notas: f.notas.value.trim(),
    especial: f.esEspecial.checked
      ? Object.fromEntries(PARAMS_ESPECIAL.map((k) => [k, f[k].type === 'checkbox' ? f[k].checked : Math.max(0, Number(f[k].value) || 0)]))
      : null,
  };
}

function resumenPlantilla(p) {
  const e = ajustesDeJornada(p, S());
  const partes = [
    tipoDe(p.tipoId)?.nombre || p.tipoNombre,
    p.inicio && p.fin ? `${horaCorta(p.inicio)} a ${horaCorta(p.fin)}` : '',
    `citadas ${dec((Number(p.horasPrevistas) || 0) * 60)} h`,
    `acumula ${dec((Number(p.acumula) || 0) * 60)} h`,
    p.extraManual != null && p.extraManual !== '' ? `extra ${dec(Number(p.extraManual) * 60)} h` : '',
    p.carga ? `carga ${fmtMin(e.cargaMin)}` : '',
    p.descarga ? `descarga ${fmtMin(e.descargaMin)}` : '',
    p.jefe ? 'jefe' : '',
    Number(p.bonus) ? `bonus ${euros(p.bonus)}` : '',
  ];
  return partes.filter(Boolean).join(' · ');
}

function chipsPlantillas(activa) {
  return S().plantillas.map((p) => `<button type="button" class="chip-btn${activa && p.nombre === activa ? ' on' : ''}" data-plantilla="${esc(p.id)}">${esc(p.nombre)}</button>`).join('');
}

function abrirLibre(reg) {
  const nuevo = !reg;
  const b = resumenBolsa(state.registros.filter((x) => x !== reg), S());
  const r = reg || { fecha: fechaISO(), horas: S().horasDiaLibre, notas: '' };
  sheet.innerHTML = `<form method="dialog" class="sheet-form" id="f-libre">
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-head"><h3 id="sheet-title">${nuevo ? 'Librar un día' : 'Editar día libre'}</h3><button type="button" class="link" data-close>Cancelar</button></div>
    <p class="help flush">Tienes <b>${fmtMin(b.saldo)}</b> acumuladas.</p>
    <div class="fields two">
      <label for="l-fecha">Fecha<input id="l-fecha" type="date" name="fecha" value="${esc(r.fecha)}" required></label>
      <label for="l-horas">Horas que se descuentan<input id="l-horas" type="number" inputmode="decimal" name="horas" step="0.25" min="0" value="${r.horas}"></label>
    </div>
    <output class="result" id="preview" for="l-horas"></output>
    <label for="l-notas">Notas<textarea id="l-notas" name="notas" rows="2" placeholder="Opcional">${esc(r.notas)}</textarea></label>
    <div class="sheet-actions">
      ${nuevo ? '' : `<button type="button" class="btn danger" data-borrar="${reg.id}">${ico('trash')}Eliminar</button>`}
      <button class="btn primary" value="ok">Guardar</button>
    </div>
  </form>`;
  const f = $('#f-libre');
  const preview = () => {
    const queda = b.saldo - (Number(f.horas.value) || 0) * 60;
    $('#preview', f).innerHTML = `<span class="r ${queda < 0 ? 'neg' : 'good'}"><small>Te quedarán acumuladas</small><b>${fmtMin(queda)}</b></span>
      ${queda < 0 ? '<span class="result-note neg">No tienes horas suficientes. Puedes guardarlo igualmente.</span>' : ''}`;
  };
  f.addEventListener('input', preview);
  f.addEventListener('submit', (e) => {
    if (e.submitter?.value !== 'ok') return;
    const d = { fecha: f.fecha.value, horas: Number(f.horas.value) || 0, notas: f.notas.value.trim() };
    if (!d.fecha || d.horas <= 0) {
      e.preventDefault();
      toast('Indica la fecha y cuántas horas se descuentan.', true);
      return;
    }
    const obj = { ...(reg || { id: nuevoId(), creado: Date.now() }), ...d, kind: 'libre' };
    if (reg) state.registros = state.registros.map((x) => (x.id === reg.id ? obj : x));
    else state.registros.push(obj);
    persistir(nuevo ? 'Día libre guardado' : 'Cambios guardados');
  });
  preview();
  abrirHoja();
}

function abrirAjuste(reg) {
  const nuevo = !reg;
  const r = reg || { fecha: fechaISO(), titulo: 'Festivo', horas: 0, notas: '' };
  sheet.innerHTML = `<form method="dialog" class="sheet-form" id="f-ajuste">
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-head"><h3 id="sheet-title">${nuevo ? 'Festivo, vacaciones o ajuste' : 'Editar'}</h3><button type="button" class="link" data-close>Cancelar</button></div>
    <div class="fields two">
      <label for="a-fecha">Fecha<input id="a-fecha" type="date" name="fecha" value="${esc(r.fecha)}" required></label>
      <label for="a-titulo">Qué es<input id="a-titulo" name="titulo" list="dl-ajustes" value="${esc(r.titulo)}" autocomplete="off" required></label>
    </div>
    <datalist id="dl-ajustes"><option value="Festivo"><option value="Vacaciones"><option value="Baja"><option value="Ajuste de horas"></datalist>
    <label for="a-horas">Horas que suma o resta a tus acumuladas<input id="a-horas" type="number" inputmode="decimal" name="horas" step="any" value="${r.horas}">
      <small>0 si solo quieres dejar apuntado el día. Con signo menos para restar.</small></label>
    <label for="a-notas">Notas<textarea id="a-notas" name="notas" rows="2" placeholder="Opcional">${esc(r.notas)}</textarea></label>
    <div class="sheet-actions">
      ${nuevo ? '' : `<button type="button" class="btn danger" data-borrar="${reg.id}">${ico('trash')}Eliminar</button>`}
      <button class="btn primary" value="ok">Guardar</button>
    </div>
  </form>`;
  const f = $('#f-ajuste');
  f.addEventListener('submit', (e) => {
    if (e.submitter?.value !== 'ok') return;
    const d = { fecha: f.fecha.value, titulo: f.titulo.value.trim() || 'Ajuste de horas', horas: Number(f.horas.value) || 0, notas: f.notas.value.trim() };
    if (!d.fecha) {
      e.preventDefault();
      toast('Falta la fecha.', true);
      return;
    }
    const obj = { ...(reg || { id: nuevoId(), creado: Date.now() }), ...d, kind: 'ajuste' };
    if (reg) state.registros = state.registros.map((x) => (x.id === reg.id ? obj : x));
    else state.registros.push(obj);
    persistir(nuevo ? 'Guardado' : 'Cambios guardados');
  });
  abrirHoja();
}

/* ---------- Horas extra cobradas y sin cobrar ---------- */

function abrirExtras() {
  const pintar = () => {
    const meses = extrasPorMes(state.registros, S());
    const pend = meses.reduce((t, m) => t + m.pendiente, 0);
    const cob = meses.reduce((t, m) => t + m.cobrada, 0);
    const bloque = (m) => `<section class="xmes">
      <div class="xmes-head">
        <div><h4>${esc(fmtMes(m.mes))}</h4>
          <p>${m.pendiente ? `<b class="extra">${fmtMin(m.pendiente)} sin cobrar</b>` : ''}${m.pendiente && m.cobrada ? ' · ' : ''}${m.cobrada ? `<span class="paid">${fmtMin(m.cobrada)} cobradas</span>` : ''}</p></div>
        ${m.pendiente
    ? `<button type="button" class="btn compact primary" data-xmes="${m.mes}" data-pagar="1">${ico('check')}Cobradas</button>`
    : `<button type="button" class="link" data-xmes="${m.mes}" data-pagar="0">Deshacer</button>`}
      </div>
      <ul class="xdias">${m.dias.map((d) => `<li><label class="check"><input type="checkbox" data-xdia="${esc(d.id)}" ${d.pagada ? 'checked' : ''}>
        <span><b>${parseFecha(d.fecha).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' }).replace('.', '')}</b> · ${fmtMin(d.extra)}${d.notas ? ` <small>${esc(d.notas)}</small>` : ''}</span></label></li>`).join('')}</ul>
    </section>`;
    const pendientes = meses.filter((m) => m.pendiente);
    const cobrados = meses.filter((m) => !m.pendiente);
    const abierto = $('#x-cobrados')?.open;
    sheet.innerHTML = `<div class="sheet-form" id="f-extras">
      <div class="grabber" aria-hidden="true"></div>
      <div class="sheet-head"><h3 id="sheet-title">Horas extra</h3><button type="button" class="link" data-close>Cerrar</button></div>
      <div class="result">
        <span class="r ${pend ? 'extra' : 'dim'}"><small>Sin cobrar</small><b>${fmtMin(pend)}</b></span>
        <span class="r ${cob ? 'paid' : 'dim'}"><small>Cobradas</small><b>${fmtMin(cob)}</b></span>
      </div>
      <p class="help flush">Marca cada día cuando te lo paguen, o el mes entero con «Cobradas».</p>
      ${pendientes.length ? pendientes.map(bloque).join('') : `<p class="empty-line">${meses.length ? 'No te deben ninguna hora extra.' : 'Todavía no has hecho horas extra.'}</p>`}
      ${cobrados.length ? `<details id="x-cobrados" ${abierto ? 'open' : ''}><summary>Meses ya cobrados (${cobrados.length})</summary>${cobrados.map(bloque).join('')}</details>` : ''}
    </div>`;
  };
  const marcar = (filtro, pagada) => {
    state.registros = state.registros.map((r) => (r.kind === 'jornada' && filtro(r) ? { ...r, extraPagada: pagada } : r));
    const y = sheet.scrollTop;
    persistir();
    pintar();
    sheet.scrollTop = y;
  };
  sheet.onclick = (e) => {
    const b = e.target.closest('[data-xmes]');
    if (b) marcar((r) => r.fecha.startsWith(b.dataset.xmes) && calcularJornada(r, S()).extra > 0, b.dataset.pagar === '1');
  };
  sheet.onchange = (e) => {
    const id = e.target.dataset?.xdia;
    if (id) marcar((r) => r.id === id, e.target.checked);
  };
  pintar();
  abrirHoja();
}

/* ---------- Importar el Excel ---------- */

const fechaLarga = (iso) => parseFecha(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });

async function importarExcel(archivo) {
  let hojas;
  let previa;
  let interpretarLibro;
  try {
    let leerXlsx;
    ({ leerXlsx, interpretarLibro } = await import('./importar.js'));
    hojas = await leerXlsx(await archivo.arrayBuffer());
    previa = interpretarLibro(hojas, S());
  } catch (e) {
    console.warn('Excel no reconocido', e);
    toast('No he podido leer ese Excel. Tiene que ser un .xlsx con una hoja por mes.', true);
    return;
  }
  const i = previa.info;
  const mios = state.registros.filter((r) => r.origen !== 'excel');
  const fechasMias = new Set(mios.map((r) => r.fecha));
  const repetidos = previa.registros.filter((r) => fechasMias.has(r.fecha) && !r.cuadre).length;
  const yaImportados = state.registros.length - mios.length;
  const saldoInicial = Number(S().saldoInicial) || 0;
  const proyecto = ultimaJornada()?.proyecto || '';
  const mesUltimo = fmtMes(i.ultimoMes).toLowerCase();

  sheet.innerHTML = `<form method="dialog" class="sheet-form" id="f-excel">
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-head"><h3 id="sheet-title">Importar Excel</h3><button type="button" class="link" data-close>Cancelar</button></div>
    <p class="help flush">He leído ${plural(i.hojas, 'hoja', 'hojas')}, del <b>${fechaLarga(i.desde)}</b> al <b>${fechaLarga(i.hasta)}</b>.</p>
    <div class="result">
      <span class="r"><small>Jornadas</small><b>${i.jornadas}</b></span>
      <span class="r"><small>Días librados</small><b>${i.libres}</b></span>
      <span class="r"><small>Festivos y otros</small><b>${i.ajustes}</b></span>
      <span class="r good"><small>Acumuladas según el Excel</small><b>${fmtMin(i.saldoExcel * 60)}</b></span>
    </div>
    <label for="x-proyecto">Proyecto de estas jornadas<input id="x-proyecto" name="proyecto" value="${esc(proyecto)}" placeholder="Nombre de la serie" autocomplete="off"></label>
    <label class="check" for="x-pagadas"><input id="x-pagadas" type="checkbox" name="pagadas" checked><span>Dar por cobradas las horas extra anteriores a ${esc(mesUltimo)}</span></label>
    ${saldoInicial ? `<label class="check" for="x-saldo"><input id="x-saldo" type="checkbox" name="saldo" checked><span>Quitar las ${dec(saldoInicial * 60)} h que pusiste en «Horas que ya tenías acumuladas» (el Excel ya las cuenta)</span></label>` : ''}
    ${i.cuadre ? `<p class="help flush">En los primeros años el Excel no pasaba el saldo de un mes al siguiente, así que añado un ajuste de ${fmtMin(i.cuadre * 60)} el ${fechaLarga(i.fechaCuadre)} para que el total coincida con el de tu última hoja.</p>` : ''}
    ${repetidos ? `<p class="help flush">${plural(repetidos, 'día ya lo tienes apuntado', 'días ya los tienes apuntados')} en la app: ${repetidos === 1 ? 'se queda' : 'se quedan'} como ${repetidos === 1 ? 'está' : 'están'} y no se ${repetidos === 1 ? 'duplica' : 'duplican'}.</p>` : ''}
    ${yaImportados ? `<p class="help flush">Los ${yaImportados} registros que importaste antes del Excel se sustituyen por estos.</p>` : ''}
    <div class="sheet-actions"><button class="btn primary" value="ok">Importar ${previa.registros.length - repetidos} registros</button></div>
  </form>`;
  const f = $('#f-excel');
  f.addEventListener('submit', (e) => {
    if (e.submitter?.value !== 'ok') return;
    const { registros } = interpretarLibro(hojas, S(), { proyecto: f.proyecto.value.trim() });
    const corte = `${i.ultimoMes}-01`;
    const nuevos = registros.filter((r) => r.cuadre || !fechasMias.has(r.fecha));
    if (f.pagadas.checked) for (const r of nuevos) if (r.kind === 'jornada' && r.fecha < corte) r.extraPagada = true;
    if (f.saldo?.checked) S().saldoInicial = 0;
    state.registros = [...mios, ...nuevos];
    mes = i.ultimoMes;
    semana = lunesDe(i.hasta);
    tab = 'inicio';
    persistir(`Excel importado: ${nuevos.length} registros`);
    window.scrollTo(0, 0);
  });
  abrirHoja();
}

/* ---------- Perfiles ---------- */

function usarPerfil(id) {
  if (!perfiles.lista.some((p) => p.id === id)) return;
  perfiles.activo = id;
  guardarPerfiles(perfiles);
  state = cargar(id);
  mes = mesISO();
  semana = lunesDe(fechaISO());
  render();
  nube.activar(id, ganchosNube);
  toast(`Perfil «${perfilActivo().nombre}»`);
}

function nuevoPerfil() {
  const nombre = (prompt('Nombre del perfil (una persona, un trabajo, «Pruebas»…)') || '').trim();
  if (!nombre) return;
  const id = nuevoId();
  perfiles.lista.push({ id, nombre });
  // El perfil nuevo empieza vacío, con la misma apariencia que el actual.
  guardar(normalizar({ settings: { tema: S().tema, tamanoLetra: S().tamanoLetra } }), id);
  usarPerfil(id);
}

function borrarPerfil(id) {
  const p = perfiles.lista.find((x) => x.id === id);
  if (!p || perfiles.lista.length < 2) return;
  const n = cargar(id).registros.length;
  if (!confirm(`¿Borrar el perfil «${p.nombre}» con sus ${plural(n, 'registro', 'registros')}? No se puede deshacer.`)) return;
  perfiles.lista = perfiles.lista.filter((x) => x.id !== id);
  borrarDatosPerfil(id);
  nube.olvidar(id);
  if (perfiles.activo === id) return usarPerfil(perfiles.lista[0].id);
  guardarPerfiles(perfiles);
  render();
  toast('Perfil borrado');
}

function abrirHoja() {
  sheet.showModal();
  document.body.classList.add('modal');
}
sheet.addEventListener('close', () => {
  sheet.onclick = sheet.onchange = null;
  document.body.classList.remove('modal');
  const t = $('#toast');
  if (t && t.parentElement !== document.body) document.body.append(t);
});
sheet.addEventListener('click', (e) => {
  if (e.target === sheet || e.target.closest('[data-close]')) sheet.close();
  const borrar = e.target.closest('[data-borrar]');
  if (borrar && confirm('¿Eliminar este registro?')) {
    state.registros = state.registros.filter((x) => x.id !== borrar.dataset.borrar);
    sheet.close();
    persistir('Registro eliminado');
  }
});

/* ---------- Nube ---------- */

/** Lo que el módulo de la nube necesita de la app. */
const ganchosNube = {
  obtener: () => state,
  aplicar(nuevo) {
    // Cambios que llegan de otro dispositivo: se guardan sin volver a subirlos.
    state = normalizar(nuevo);
    guardar(state, perfiles.activo);
    render();
  },
  elegir: elegirNube,
  avisar: (t) => toast(t),
};

function hace(ms) {
  if (!ms) return '';
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  const d = new Date(ms);
  const hora = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return fechaISO(d) === fechaISO() ? `hoy a las ${hora}` : `${d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })} a las ${hora}`;
}

function contenidoNube() {
  const e = nube.getEstado();
  const deQuien = perfiles.lista.length > 1 ? ` Cada perfil puede tener su propia cuenta; esta es la de «${esc(perfilActivo().nombre)}».` : '';
  if (e.fase === 'fuera' || e.fase === 'off') {
    return `<p class="help">Guarda tus horas en internet para verlas en el iPhone y en el ordenador a la vez, y no perderlas si cambias de móvil. Cada cuenta solo ve sus propias horas.${deQuien}</p>
      <div class="actions"><button type="button" class="btn primary" data-action="nube-entrar">${ico('cloud')}Entrar o crear cuenta</button></div>`;
  }
  const pend = e.pendientes;
  const [cls, linea] = {
    conectando: ['', 'Conectando…'],
    sincronizando: ['', 'Sincronizando…'],
    listo: pend ? ['', `${plural(pend, 'cambio', 'cambios')} por subir`] : ['ok', `Todo guardado en la nube · ${hace(e.ultima)}`],
    sinred: ['', `Sin conexión.${pend ? ` ${plural(pend, 'cambio se subirá', 'cambios se subirán')} cuando vuelva la cobertura.` : ''}`],
    error: ['mal', e.error || 'No se ha podido sincronizar.'],
  }[e.fase] || ['', ''];
  return `<div class="group">
      <div class="nube-cuenta">
        <span class="nube-ico ${cls}">${ico('cloud')}</span>
        <span class="nube-txt"><b>${esc(e.email || 'Tu cuenta')}</b><span class="nube-estado ${cls}" role="status">${linea}</span></span>
      </div>
      <div class="actions">
        <button type="button" class="btn" data-action="nube-sync" ${['conectando', 'sincronizando'].includes(e.fase) ? 'disabled' : ''}>Sincronizar ahora</button>
        <button type="button" class="btn" data-action="nube-salir">Cerrar sesión</button>
      </div>
    </div>`;
}

function abrirCuenta() {
  sheet.innerHTML = `<form method="dialog" class="sheet-form" id="f-nube" novalidate>
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-head"><h3 id="sheet-title">Tu cuenta</h3><button type="button" class="link" data-close>Cancelar</button></div>
    <p class="help flush">Entra con la misma cuenta en el iPhone y en el ordenador y verás las mismas horas en los dos. Si es la primera vez, pulsa «Crear cuenta».</p>
    <label for="n-email">Email<input id="n-email" type="email" name="email" autocomplete="username" autocapitalize="off" spellcheck="false" inputmode="email" required></label>
    <label for="n-clave">Contraseña<input id="n-clave" type="password" name="clave" autocomplete="current-password" minlength="6" required>
      <small>Mínimo 6 caracteres.</small></label>
    <label class="check" for="n-ver"><input id="n-ver" type="checkbox"><span>Mostrar la contraseña</span></label>
    <p class="nube-error" id="n-error" role="alert"></p>
    <div class="sheet-actions">
      <button class="btn" value="crear">Crear cuenta</button>
      <button class="btn primary" value="entrar">Entrar</button>
    </div>
    <p class="center"><button type="button" class="link" id="n-olvido">He olvidado la contraseña</button></p>
  </form>`;
  const f = $('#f-nube');
  const error = (t) => ($('#n-error', f).textContent = t || '');
  $('#n-ver', f).addEventListener('change', (e) => (f.clave.type = e.target.checked ? 'text' : 'password'));
  $('#n-olvido', f).addEventListener('click', async () => {
    if (!f.email.value.trim()) return error('Escribe tu email arriba y vuelve a pulsar.');
    try {
      await nube.recordarClave(f.email.value);
      error('');
      toast('Te hemos enviado un email para cambiar la contraseña. Mira también en spam.');
    } catch (e) {
      error(nube.mensajeError(e));
    }
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const accion = e.submitter?.value;
    if (accion !== 'crear' && accion !== 'entrar') return;
    if (!f.email.value.trim()) return error('Escribe tu email.');
    if (f.clave.value.length < 6) return error('La contraseña tiene que tener al menos 6 caracteres.');
    const botones = $$('.sheet-actions .btn', f);
    botones.forEach((b) => (b.disabled = true));
    e.submitter.textContent = accion === 'crear' ? 'Creando…' : 'Entrando…';
    error('');
    try {
      await nube.entrar(f.email.value, f.clave.value, accion === 'crear');
      if (sheet.open && $('#f-nube', sheet)) sheet.close();
    } catch (err) {
      error(nube.mensajeError(err));
      botones.forEach((b) => (b.disabled = false));
      e.submitter.textContent = accion === 'crear' ? 'Crear cuenta' : 'Entrar';
    }
  });
  abrirHoja();
  f.email.focus();
}

/** Primera vez en una cuenta que ya tiene horas, desde un dispositivo que también tiene: se pregunta qué hacer. */
function elegirNube({ aqui, nube: enNube, email }) {
  return new Promise((resolver) => {
    // Si sigue abierta la hoja de entrar, primero se cierra (el evento 'close' llega después).
    if (sheet.open) {
      sheet.addEventListener('close', () => setTimeout(() => elegirNube({ aqui, nube: enNube, email }).then(resolver)), { once: true });
      sheet.close();
      return;
    }
    sheet.innerHTML = `<form method="dialog" class="sheet-form" id="f-elegir">
      <div class="grabber" aria-hidden="true"></div>
      <div class="sheet-head"><h3 id="sheet-title">Ya tienes horas en la nube</h3></div>
      <p class="help flush">La cuenta <b>${esc(email)}</b> tiene <b>${plural(enNube, 'registro', 'registros')}</b>, y este dispositivo <b>${plural(aqui, 'registro', 'registros')}</b>.</p>
      <div class="opciones">
        <button class="opcion" value="nube"><b>Usar los de la nube</b><span>Lo normal si ya usabas la app en otro dispositivo. Lo que hay aquí se sustituye por lo de la nube.</span></button>
        <button class="opcion" value="juntar"><b>Juntar los dos</b><span>Se añade a la nube lo que solo esté en este dispositivo. Los días repetidos no se duplican.</span></button>
      </div>
      <div class="sheet-actions"><button class="btn" value="cancelar">Cancelar y cerrar sesión</button></div>
    </form>`;
    let opcion = null;
    $('#f-elegir').addEventListener('submit', (e) => (opcion = ['nube', 'juntar'].includes(e.submitter?.value) ? e.submitter.value : null));
    sheet.addEventListener('close', () => resolver(opcion), { once: true });
    abrirHoja();
  });
}

async function salirNube() {
  const n = nube.getEstado().pendientes;
  const aviso = n
    ? `Hay ${plural(n, 'cambio que aún no se ha subido', 'cambios que aún no se han subido')} a la nube. Si cierras sesión, se quedarán solo en este dispositivo. ¿Cerrar sesión?`
    : '¿Cerrar sesión? Tus horas se quedan en este dispositivo, pero dejarán de copiarse a la nube.';
  if (!confirm(aviso)) return;
  try {
    await nube.salir();
    render();
    toast('Sesión cerrada');
  } catch (e) {
    toast(nube.mensajeError(e), true);
  }
}

/* ---------- Eventos ---------- */

$('.nav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (b) irA(b.dataset.tab);
});
$('#btn-add').addEventListener('click', () => abrirJornada());
$('#btn-perfil').addEventListener('click', () => irA('ajustes'));

function descargar(nombre, contenido, tipo) {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nombre });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

app.addEventListener('click', (e) => {
  const edit = e.target.closest('[data-edit]');
  if (edit) {
    const reg = state.registros.find((x) => x.id === edit.dataset.edit);
    if (reg) (reg.kind === 'libre' ? abrirLibre : reg.kind === 'ajuste' ? abrirAjuste : abrirJornada)(reg);
    return;
  }
  const sec = e.target.closest('[data-sec]');
  if (sec) return document.getElementById(sec.dataset.sec)?.scrollIntoView({ behavior: sinMovimiento() ? 'auto' : 'smooth', block: 'start' });
  const ir = e.target.closest('[data-ir]');
  if (ir) return irA(ir.dataset.ir);
  const m = e.target.closest('[data-mes]');
  if (m) {
    if (tab === 'resumen' && modoResumen === 'semana') semana = moverDia(semana, 7 * Number(m.dataset.mes));
    else mes = moverMes(mes, Number(m.dataset.mes) * (tab === 'resumen' && modoResumen === 'año' ? 12 : 1));
    return render();
  }
  const modo = e.target.closest('[data-modo]');
  if (modo) {
    modoResumen = modo.dataset.modo;
    return render();
  }
  const a = e.target.closest('[data-action]');
  if (!a) return;
  switch (a.dataset.action) {
    case 'nueva-jornada': return abrirJornada();
    case 'nuevo-libre': return abrirLibre();
    case 'nuevo-ajuste': return abrirAjuste();
    case 'extras': return abrirExtras();
    case 'nuevo-perfil': return nuevoPerfil();
    case 'nube-entrar': return abrirCuenta();
    case 'nube-sync': return nube.sincronizar().then(() => {
      const e = nube.getEstado();
      if (e.fase === 'listo') toast('Sincronizado');
      else if (e.error) toast(e.error, true);
    });
    case 'nube-salir': return salirNube();
    case 'usar-perfil': return usarPerfil(a.dataset.id);
    case 'borrar-perfil': return borrarPerfil(a.dataset.id);
    case 'borrar-plantilla': {
      const p = S().plantillas.find((x) => x.id === a.dataset.id);
      if (p && confirm(`¿Borrar la plantilla «${p.nombre}»? Las jornadas ya guardadas no cambian.`)) {
        S().plantillas = S().plantillas.filter((x) => x !== p);
        persistir('Plantilla borrada');
      }
      return;
    }
    case 'csv': return descargar(`jornadas-${a.dataset.prefijo}.csv`, aCSV(state.registros, S(), a.dataset.prefijo), 'text/csv;charset=utf-8');
    case 'exportar': return descargar(`jornada-copia-${fechaISO()}.json`, JSON.stringify(state, null, 2), 'application/json');
    case 'nuevo-tipo':
      S().tipos.push({ id: nuevoId(), nombre: 'Nuevo tipo', horas: 9, comidaMin: 60, acumula: 1 });
      return persistir('Tipo añadido');
    case 'borrar-tipo': {
      const t = S().tipos[Number(a.dataset.i)];
      if (t && confirm(`¿Quitar el tipo “${t.nombre}”? Las jornadas ya guardadas no cambian.`)) {
        S().tipos.splice(Number(a.dataset.i), 1);
        persistir('Tipo quitado');
      }
      return;
    }
    case 'borrar-todo':
      if (confirm(`Se borrarán todas las jornadas y ajustes ${perfiles.lista.length > 1 ? `del perfil «${perfilActivo().nombre}»` : 'de este dispositivo'}${nube.vinculado(perfiles.activo) ? ', también de la nube y de tus otros dispositivos' : ''}. ¿Seguro?`) && confirm('No se puede deshacer. ¿Has exportado una copia?')) {
        state = normalizar();
        persistir('Datos borrados');
      }
      return;
  }
});

app.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.action === 'importar' && el.files?.[0]) {
    el.files[0].text().then((txt) => {
      try {
        const d = normalizar(JSON.parse(txt));
        if (confirm(`La copia tiene ${plural(d.registros.length, 'registro', 'registros')}${d.settings.plantillas.length ? ` y ${plural(d.settings.plantillas.length, 'plantilla', 'plantillas')}` : ''}. ¿Reemplazar los datos de este dispositivo${nube.vinculado(perfiles.activo) ? ' y de la nube' : ''}?`)) {
          state = d;
          persistir('Copia importada');
        }
      } catch {
        toast('Ese archivo no es una copia de Jornada.', true);
      }
      el.value = '';
    });
    return;
  }
  if (el.dataset.action === 'excel' && el.files?.[0]) {
    importarExcel(el.files[0]).finally(() => (el.value = ''));
    return;
  }
  if (el.dataset.perfilNombre) {
    const p = perfiles.lista.find((x) => x.id === el.dataset.perfilNombre);
    if (p) p.nombre = el.value.trim() || p.nombre;
    guardarPerfiles(perfiles);
    render();
    return toast('Nombre guardado');
  }
  if (el.dataset.plantillaNombre) {
    const p = S().plantillas.find((x) => x.id === el.dataset.plantillaNombre);
    const nombre = el.value.trim();
    if (!p) return;
    if (!nombre || S().plantillas.some((x) => x !== p && x.nombre.trim().toLocaleLowerCase('es') === nombre.toLocaleLowerCase('es'))) {
      el.value = p.nombre;
      return toast(nombre ? 'Ya hay otra plantilla con ese nombre.' : 'La plantilla necesita un nombre.', true);
    }
    p.nombre = nombre;
    return persistir('Nombre guardado');
  }
  if (el.dataset.setStr) {
    S()[el.dataset.setStr] = el.value;
    return persistir();
  }
  if (el.dataset.set) {
    const k = el.dataset.set;
    S()[k] = el.type === 'checkbox' ? el.checked : el.tagName === 'SELECT' ? Number(el.value) : Number(el.value) || 0;
    if (k === 'horasDiaLibre' && S()[k] <= 0) S()[k] = 8;
    return persistir('Ajuste guardado');
  }
  if (el.dataset.tipo) {
    const t = S().tipos[Number(el.closest('[data-i]').dataset.i)];
    t[el.dataset.tipo] = el.dataset.tipo === 'nombre' ? el.value.trim() || t.nombre : Math.max(0, Number(el.value) || 0);
    return persistir('Ajuste guardado');
  }
});

/* ---------- Arranque ---------- */

// En el iPhone, sin esto los botones no reaccionan al dedo (:active) y la app parece que tarda en responder.
document.addEventListener('touchstart', () => {}, { passive: true });

render();
pedirPersistencia();
nube.onCambio(() => {
  const sec = $('#nube-sec');
  if (sec) sec.innerHTML = contenidoNube();
});
nube.activar(perfiles.activo, ganchosNube);
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  const sw = navigator.serviceWorker;
  const yaControlada = !!sw.controller;
  // Cuando llega una versión nueva, la app se recarga sola (salvo que haya un formulario abierto).
  let recargada = false;
  sw.addEventListener('controllerchange', () => {
    if (!yaControlada || recargada) return;
    recargada = true;
    if (sheet.open) toast('Hay una versión nueva. Se verá al cerrar y volver a abrir la app.');
    else location.reload();
  });
  sw.register('sw.js').then((reg) => {
    // En el iPhone la app no se recarga al volver a ella: cada vez que vuelve a primer plano se comprueba si hay versión nueva.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(() => {});
}
