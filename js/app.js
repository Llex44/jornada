import {
  calcularJornada, resumenBolsa, resumenPeriodo, extraPendienteTotal, fmtMin, fechaISO, mesISO, moverMes,
  nuevoId, toMin, fromMin, aCSV, minutosTrabajados,
} from './logic.js';
import { cargar, guardar, normalizar, pedirPersistencia } from './store.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const sheet = $('#sheet');

let state = cargar();
let tab = 'inicio';
let mes = mesISO();
let modoResumen = 'mes'; // 'mes' | 'año'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = () => state.settings;
const tipoIdx = (id) => S().tipos.findIndex((t) => t.id === id);
const tipoDe = (id) => S().tipos.find((t) => t.id === id);
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
/** 450 → "7,5" */
const dec = (min) => (Math.round((min / 60) * 10) / 10).toString().replace('.', ',');

/* ---------- Iconos ---------- */
const ICON = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  prev: '<path d="M14.5 6 8.5 12l6 6"/>',
  next: '<path d="m9.5 6 6 6-6 6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  down: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14"/>',
  up: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 20h14"/>',
  sheet: '<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M4 9h16M4 14.5h16M10 9v11.5"/>',
  trash: '<path d="M4.5 7h15M10 4h4M6.5 7l1 13h9l1-13"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
};
const ico = (n) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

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
  if (!guardar(state)) toast('No se ha podido guardar. Exporta una copia desde Ajustes.', true);
  else if (msg) toast(msg);
  render();
}

let toastTimer;
function toast(msg, error = false) {
  const t = $('#toast');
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
  const color = r.kind === 'libre' ? 'var(--t-libre)' : `var(--t${Math.max(0, tipoIdx(r.tipoId)) % 5})`;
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
        <span class="chips"><span class="chip neg">−${fmtMin((Number(r.horas) || 0) * 60)} acumuladas</span></span>
      </span>
    </button></li>`;
  }
  const c = calcularJornada(r, S());
  const nombreTipo = tipoDe(r.tipoId)?.nombre || r.tipoNombre || 'Jornada';
  return `<li><button type="button" class="row" data-edit="${r.id}">
    ${tile(r)}
    <span class="row-body">
      <span class="row-title">${esc(r.proyecto || 'Sin proyecto')}</span>
      <span class="row-meta">${esc(nombreTipo)} · ${esc(r.inicio)}–${esc(r.fin)} · ${fmtMin(c.trabajadas)}</span>
      <span class="chips">
        ${c.acumulada ? `<span class="chip good">+${fmtMin(c.acumulada)} acumulada${c.acumulada > 60 ? 's' : ''}</span>` : ''}
        ${c.extra ? `<span class="chip extra">+${fmtMin(c.extra)} extra${r.extraPagada ? ` ${ico('check')}` : ''}</span>` : ''}
        ${c.deficit ? `<span class="chip">${fmtMin(c.deficit)} menos</span>` : ''}
      </span>
    </span>
  </button></li>`;
}

function lista(regs, vacio) {
  if (!regs.length) {
    return `<div class="empty">${ico('clock')}<p>${vacio}</p>
      <button type="button" class="btn primary" data-action="nueva-jornada">${ico('plus')}Añadir jornada</button></div>`;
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

const stat = (label, valor, cls = '') => `<div class="stat"><span class="stat-l">${label}</span><span class="stat-v ${cls}">${valor}</span></div>`;

/* ---------- Vistas ---------- */

function vInicio() {
  const b = resumenBolsa(state.registros, S());
  const p = b.saldo > 0 ? b.resto / b.dia : 0;
  const C = 2 * Math.PI * 42;
  const rm = resumenPeriodo(state.registros, S(), mesISO());
  const pend = extraPendienteTotal(state.registros, S());

  const pill = b.saldo < 0 ? `<span class="pill neg">Has librado ${fmtMin(-b.saldo)} de más</span>` : '';
  const dias = b.diasDisponibles;

  return `
  <h1 class="page-title">${esc(fmtHoy())}</h1>
  <section class="hero" aria-label="Horas acumuladas">
    <div class="hero-text">
      <p class="eyebrow">Horas acumuladas</p>
      <p class="hero-num ${b.saldo < 0 ? 'neg' : ''}">${fmtMin(b.saldo)}</p>
      ${pill}
      <p class="hero-sub">Te ${b.paraSiguiente === 60 ? 'falta' : 'faltan'} <b>${fmtMin(b.paraSiguiente)}</b> para el siguiente día libre.</p>
    </div>
    <div class="ring ${dias ? 'has' : ''}" role="img" aria-label="${plural(dias, 'día libre disponible', 'días libres disponibles')}. Llevas ${dec(b.resto)} de ${dec(b.dia)} horas para el siguiente.">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle class="ring-bg" cx="50" cy="50" r="42"/>
        <circle class="ring-fg" cx="50" cy="50" r="42" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - p)).toFixed(1)}"/>
      </svg>
      <span class="ring-c"><b>${dias}</b><small>${dias === 1 ? 'día libre' : 'días libres'}</small></span>
    </div>
  </section>

  <div class="actions">
    <button type="button" class="btn primary" data-action="nueva-jornada">${ico('plus')}Añadir jornada</button>
    <button type="button" class="btn" data-action="nuevo-libre">${ico('sun')}Librar un día</button>
  </div>

  <section class="stats" aria-label="Este mes">
    ${stat('Jornadas este mes', rm.dias)}
    ${stat('Trabajadas este mes', fmtMin(rm.trabajadas))}
    ${stat('Extra este mes', fmtMin(rm.extra), rm.extra ? 'extra' : '')}
    ${stat('Extra sin cobrar', fmtMin(pend), pend ? 'extra' : '')}
  </section>

  <div class="sec-head"><h2>Últimos registros</h2>${state.registros.length ? '<button type="button" class="link" data-ir="registro">Ver todo</button>' : ''}</div>
  ${lista(ordenados().slice(0, 5), 'Todavía no hay jornadas. Añade la de hoy para empezar.')}
  `;
}

function vRegistro() {
  const regs = ordenados().filter((r) => r.fecha.startsWith(mes));
  const r = resumenPeriodo(state.registros, S(), mes);
  return `
  <h1 class="page-title">Registro</h1>
  ${selectorMes(fmtMes(mes))}
  <section class="stats four" aria-label="Totales del mes">
    ${stat('Jornadas', r.dias)}
    ${stat('Trabajadas', fmtMin(r.trabajadas))}
    ${stat('Acumuladas', fmtMin(r.acumulada), r.acumulada ? 'good' : '')}
    ${stat('Extra', fmtMin(r.extra), r.extra ? 'extra' : '')}
  </section>
  ${lista(regs, `No hay registros en ${fmtMes(mes).toLowerCase()}.`)}`;
}

function vResumen() {
  const prefijo = modoResumen === 'mes' ? mes : mes.slice(0, 4);
  const label = modoResumen === 'mes' ? fmtMes(mes) : mes.slice(0, 4);
  const r = resumenPeriodo(state.registros, S(), prefijo);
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
  <div class="chip-bar" role="group" aria-label="Periodo">
    <button type="button" class="chip-btn ${modoResumen === 'mes' ? 'on' : ''}" data-modo="mes" aria-pressed="${modoResumen === 'mes'}">Por mes</button>
    <button type="button" class="chip-btn ${modoResumen === 'año' ? 'on' : ''}" data-modo="año" aria-pressed="${modoResumen === 'año'}">Por año</button>
  </div>
  ${selectorMes(label)}
  <section class="stats six" aria-label="Totales">
    ${stat('Jornadas', r.dias)}
    ${stat('Horas trabajadas', fmtMin(r.trabajadas))}
    ${stat('Horas acumuladas', fmtMin(r.acumulada), r.acumulada ? 'good' : '')}
    ${stat('Días librados', `${r.diasLibres}<small>${r.librado ? ` · ${fmtMin(r.librado)}` : ''}</small>`)}
    ${stat('Horas extra', fmtMin(r.extra), r.extra ? 'extra' : '')}
    ${stat('Extra sin cobrar', fmtMin(r.extraPendiente), r.extraPendiente ? 'extra' : '')}
  </section>
  <div class="sec-head"><h2>Por proyecto</h2></div>
  ${r.proyectos.length ? `<ul class="list projs">${proyectos}</ul>` : '<p class="empty-line">Sin jornadas en este periodo.</p>'}
  <div class="actions">
    <button type="button" class="btn" data-action="csv" data-prefijo="${prefijo}">${ico('sheet')}Exportar a Excel (${esc(label)})</button>
  </div>`;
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

  return `
  <h1 class="page-title">Ajustes</h1>

  <h2>Pantalla</h2>
  <div class="group">
    <div class="setting"><span class="setting-l">Tamaño de letra</span>
      ${chipGroup('tamanoLetra', [['normal', 'Normal'], ['grande', 'Grande'], ['muy-grande', 'Muy grande']], s.tamanoLetra || 'normal', 'Tamaño de letra')}</div>
    <div class="setting"><span class="setting-l">Tema</span>
      ${chipGroup('tema', [['auto', 'Automático'], ['claro', 'Claro'], ['oscuro', 'Oscuro']], s.tema || 'auto', 'Tema')}</div>
  </div>

  <h2>Tipos de jornada</h2>
  <p class="help">Lo que se rellena por defecto al añadir una jornada. Cambiarlo no altera las jornadas que ya has guardado.</p>
  ${tipos}
  <button type="button" class="btn" data-action="nuevo-tipo">${ico('plus')}Añadir tipo de jornada</button>

  <h2>Horas acumuladas y extra</h2>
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

  <h2>Copia de seguridad</h2>
  <p class="help">Tus datos se guardan solo en este dispositivo. Exporta una copia de vez en cuando, y úsala para pasar tus horas del iPhone al ordenador.</p>
  <div class="actions">
    <button type="button" class="btn" data-action="exportar">${ico('down')}Exportar copia</button>
    <label class="btn" for="importar">${ico('up')}Importar copia<input id="importar" type="file" accept="application/json,.json" data-action="importar" hidden></label>
  </div>
  <div class="actions">
    <button type="button" class="btn danger" data-action="borrar-todo">${ico('trash')}Borrar todos los datos</button>
  </div>
  <p class="help center">${plural(state.registros.length, 'registro guardado', 'registros guardados')}</p>`;
}

const VISTAS = { inicio: vInicio, registro: vRegistro, resumen: vResumen, ajustes: vAjustes };

function render() {
  aplicarApariencia();
  app.innerHTML = VISTAS[tab]();
  $$('.nav button').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
}

function irA(t) {
  tab = t;
  render();
  window.scrollTo(0, 0);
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
    comidaMin: tipo.comidaMin, horasPrevistas: tipo.horas, acumula: tipo.acumula, extraPagada: false, notas: '',
  };
  const proyectos = [...new Set(state.registros.map((x) => x.proyecto).filter(Boolean))];

  sheet.innerHTML = `<form method="dialog" class="sheet-form" id="f-jornada">
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-head"><h3 id="sheet-title">${nuevo ? 'Nueva jornada' : 'Editar jornada'}</h3><button type="button" class="link" data-close>Cancelar</button></div>
    <div class="chip-bar wrap" role="radiogroup" aria-label="Tipo de jornada">
      ${S().tipos.map((t, i) => `<label class="chip-btn"><input type="radio" name="tipoId" value="${esc(t.id)}" ${t.id === r.tipoId ? 'checked' : ''}><span><i class="dot" style="--tile:var(--t${i % 5})"></i>${esc(t.nombre)}</span></label>`).join('')}
      ${!tipoDe(r.tipoId) ? `<label class="chip-btn"><input type="radio" name="tipoId" value="${esc(r.tipoId)}" checked><span>${esc(r.tipoNombre || 'Otro')}</span></label>` : ''}
    </div>
    <div class="fields two">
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
    <details>
      <summary>Horas previstas y acumuladas de este día</summary>
      <div class="fields two">
        <label for="j-prev">Previstas (h)<input id="j-prev" type="number" inputmode="decimal" name="horasPrevistas" step="0.25" min="0" value="${r.horasPrevistas}"></label>
        <label for="j-acum">Acumula (h)<input id="j-acum" type="number" inputmode="decimal" name="acumula" step="0.25" min="0" value="${r.acumula}"></label>
      </div>
    </details>
    <label class="check" for="j-pagada"><input id="j-pagada" type="checkbox" name="extraPagada" ${r.extraPagada ? 'checked' : ''}><span>Ya he cobrado las horas extra de este día</span></label>
    <label for="j-notas">Notas<textarea id="j-notas" name="notas" rows="2" placeholder="Opcional">${esc(r.notas)}</textarea></label>
    <div class="sheet-actions">
      ${nuevo ? '' : `<button type="button" class="btn danger" data-borrar="${reg.id}">${ico('trash')}Eliminar</button>`}
      <button class="btn primary" value="ok">Guardar</button>
    </div>
  </form>`;

  const f = $('#f-jornada');
  let finTocado = !nuevo;
  const preview = () => {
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
      ${c.deficit ? `<span class="result-note">${fmtMin(c.deficit)} menos de lo previsto</span>` : ''}`;
  };
  f.addEventListener('input', (e) => {
    if (e.target.name === 'fin') finTocado = true;
    if (e.target.name === 'tipoId') {
      const t = tipoDe(e.target.value);
      if (t) {
        f.comidaMin.value = t.comidaMin;
        f.horasPrevistas.value = t.horas;
        f.acumula.value = t.acumula;
        if (!finTocado && toMin(f.inicio.value) != null) f.fin.value = fromMin(toMin(f.inicio.value) + t.horas * 60 + t.comidaMin);
      }
    }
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
    extraPagada: f.extraPagada.checked,
    notas: f.notas.value.trim(),
  };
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

function abrirHoja() {
  sheet.showModal();
  document.body.classList.add('modal');
}
sheet.addEventListener('close', () => {
  document.body.classList.remove('modal');
  const t = $('#toast');
  if (t.parentElement !== document.body) document.body.append(t);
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

/* ---------- Eventos ---------- */

$('.nav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (b) irA(b.dataset.tab);
});
$('#btn-add').addEventListener('click', () => abrirJornada());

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
    if (reg) (reg.kind === 'libre' ? abrirLibre : abrirJornada)(reg);
    return;
  }
  const ir = e.target.closest('[data-ir]');
  if (ir) return irA(ir.dataset.ir);
  const m = e.target.closest('[data-mes]');
  if (m) {
    mes = moverMes(mes, Number(m.dataset.mes) * (tab === 'resumen' && modoResumen === 'año' ? 12 : 1));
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
      if (confirm('Se borrarán todas las jornadas y ajustes de este dispositivo. ¿Seguro?') && confirm('No se puede deshacer. ¿Has exportado una copia?')) {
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
        if (confirm(`La copia tiene ${plural(d.registros.length, 'registro', 'registros')}. ¿Reemplazar los datos de este dispositivo?`)) {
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

render();
pedirPersistencia();
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
