import {
  calcularJornada, resumenBolsa, resumenPeriodo, extraPendienteTotal, fmtMin, fechaISO, mesISO, moverMes,
  nuevoId, toMin, fromMin, aCSV, minutosTrabajados,
} from './logic.js';
import { cargar, guardar, normalizar, pedirPersistencia } from './store.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const sheet = $('#sheet');
const titulo = $('#titulo');

let state = cargar();
let tab = 'inicio';
let mes = mesISO();
let modoResumen = 'mes'; // 'mes' | 'año'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = () => state.settings;
const tipoDe = (id) => S().tipos.find((t) => t.id === id);
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function parseFecha(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}
const fmtDia = (iso) => parseFecha(iso).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtMes = (m) => {
  const s = parseFecha(m + '-01').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

function persistir(msg) {
  if (!guardar(state)) toast('No se pudo guardar. Exporta una copia desde Ajustes.', true);
  else if (msg) toast(msg);
  render();
}

let toastTimer;
function toast(msg, error = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (error ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), 2600);
}

const ordenados = () => [...state.registros].sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.creado || 0) - (a.creado || 0));

/* ---------- Piezas ---------- */

function filaRegistro(r) {
  if (r.kind === 'libre') {
    return `<li><button class="row" data-edit="${r.id}">
      <div class="row-main"><span class="date">${esc(fmtDia(r.fecha))}</span><span class="badge libre">Día libre</span></div>
      <div class="row-sub">${esc(r.notas || 'Librado de la bolsa')}</div>
      <div class="row-nums"><span class="neg">−${fmtMin((Number(r.horas) || 0) * 60)}</span></div>
    </button></li>`;
  }
  const c = calcularJornada(r, S());
  const nombreTipo = tipoDe(r.tipoId)?.nombre || r.tipoNombre || 'Jornada';
  return `<li><button class="row" data-edit="${r.id}">
    <div class="row-main"><span class="date">${esc(fmtDia(r.fecha))}</span><span class="badge">${esc(nombreTipo)}</span></div>
    <div class="row-sub">${esc(r.proyecto || 'Sin proyecto')} · ${esc(r.inicio)}–${esc(r.fin)}</div>
    <div class="row-nums">
      <span>${fmtMin(c.trabajadas)}</span>
      ${c.acumulada ? `<span class="pos">+${fmtMin(c.acumulada)} bolsa</span>` : ''}
      ${c.extra ? `<span class="extra${r.extraPagada ? ' paid' : ''}">+${fmtMin(c.extra)} extra${r.extraPagada ? ' ✓' : ''}</span>` : ''}
      ${c.deficit ? `<span class="muted">−${fmtMin(c.deficit)}</span>` : ''}
    </div>
  </button></li>`;
}

function lista(regs, vacio) {
  if (!regs.length) return `<p class="empty">${vacio}</p>`;
  return `<ul class="list">${regs.map(filaRegistro).join('')}</ul>`;
}

function selectorMes(label) {
  return `<div class="month">
    <button class="icon" data-mes="-1" aria-label="Anterior">‹</button>
    <strong>${esc(label)}</strong>
    <button class="icon" data-mes="1" aria-label="Siguiente">›</button>
  </div>`;
}

/* ---------- Vistas ---------- */

function vInicio() {
  const b = resumenBolsa(state.registros, S());
  const pct = b.saldo > 0 ? (b.resto / b.dia) * 100 : 0;
  const rm = resumenPeriodo(state.registros, S(), mesISO());
  const pend = extraPendienteTotal(state.registros, S());
  const hoy = fechaISO();
  const hayHoy = state.registros.some((r) => r.fecha === hoy);

  return `
  <section class="card hero">
    <div class="label">Bolsa de horas</div>
    <div class="big ${b.saldo < 0 ? 'neg' : ''}">${fmtMin(b.saldo)}</div>
    <div class="days">${b.diasDisponibles > 0
      ? `<strong>${plural(b.diasDisponibles, 'día libre', 'días libres')}</strong> disponible${b.diasDisponibles === 1 ? '' : 's'}`
      : b.saldo < 0 ? 'Saldo negativo' : 'Aún no tienes un día completo'}</div>
    <div class="bar" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></div>
    <div class="small">Te faltan ${fmtMin(b.paraSiguiente)} para el siguiente día libre</div>
  </section>

  <section class="grid2">
    <div class="card stat"><div class="label">Extra este mes</div><div class="mid">${fmtMin(rm.extra)}</div></div>
    <div class="card stat"><div class="label">Extra sin cobrar</div><div class="mid ${pend ? 'accent' : ''}">${fmtMin(pend)}</div></div>
  </section>

  <div class="actions">
    <button class="btn primary" data-action="nueva-jornada">${hayHoy ? '+ Jornada' : '+ Jornada de hoy'}</button>
    <button class="btn" data-action="nuevo-libre">Librar día</button>
  </div>

  <h2>Últimos registros</h2>
  ${lista(ordenados().slice(0, 6), 'Todavía no hay jornadas. Pulsa “+ Jornada de hoy” para empezar.')}
  `;
}

function vRegistro() {
  const regs = ordenados().filter((r) => r.fecha.startsWith(mes));
  const r = resumenPeriodo(state.registros, S(), mes);
  return `
  ${selectorMes(fmtMes(mes))}
  <div class="totals">
    <div><span>${r.dias}</span>jornadas</div>
    <div><span>${fmtMin(r.trabajadas)}</span>trabajadas</div>
    <div><span>${fmtMin(r.acumulada)}</span>a bolsa</div>
    <div><span>${fmtMin(r.extra)}</span>extra</div>
  </div>
  ${lista(regs, 'No hay registros este mes.')}
  <div class="actions">
    <button class="btn primary" data-action="nueva-jornada">+ Jornada</button>
    <button class="btn" data-action="nuevo-libre">Librar día</button>
  </div>`;
}

function vResumen() {
  const prefijo = modoResumen === 'mes' ? mes : mes.slice(0, 4);
  const label = modoResumen === 'mes' ? fmtMes(mes) : mes.slice(0, 4);
  const r = resumenPeriodo(state.registros, S(), prefijo);
  const filas = r.proyectos.map((p) => `<tr>
      <td>${esc(p.proyecto)}</td><td>${p.dias}</td><td>${fmtMin(p.trabajadas)}</td>
      <td>${fmtMin(p.acumulada)}</td><td>${fmtMin(p.extra)}${p.extraPendiente && p.extraPendiente !== p.extra ? `<small>${fmtMin(p.extraPendiente)} pend.</small>` : ''}</td>
    </tr>`).join('');

  return `
  <div class="seg" role="tablist">
    <button class="${modoResumen === 'mes' ? 'on' : ''}" data-modo="mes">Mes</button>
    <button class="${modoResumen === 'año' ? 'on' : ''}" data-modo="año">Año</button>
  </div>
  ${selectorMes(label)}
  <section class="grid2">
    <div class="card stat"><div class="label">Jornadas</div><div class="mid">${r.dias}</div></div>
    <div class="card stat"><div class="label">Horas trabajadas</div><div class="mid">${fmtMin(r.trabajadas)}</div></div>
    <div class="card stat"><div class="label">Acumulado a bolsa</div><div class="mid">${fmtMin(r.acumulada)}</div></div>
    <div class="card stat"><div class="label">Librado</div><div class="mid">${fmtMin(r.librado)}</div></div>
    <div class="card stat"><div class="label">Horas extra</div><div class="mid">${fmtMin(r.extra)}</div></div>
    <div class="card stat"><div class="label">Extra sin cobrar</div><div class="mid ${r.extraPendiente ? 'accent' : ''}">${fmtMin(r.extraPendiente)}</div></div>
  </section>
  <h2>Por proyecto</h2>
  ${r.proyectos.length ? `<div class="table-wrap"><table>
    <thead><tr><th>Proyecto</th><th>Días</th><th>Trab.</th><th>Bolsa</th><th>Extra</th></tr></thead>
    <tbody>${filas}</tbody></table></div>` : '<p class="empty">Sin jornadas en este periodo.</p>'}
  <div class="actions">
    <button class="btn" data-action="csv" data-prefijo="${prefijo}">Exportar CSV (${esc(label)})</button>
  </div>`;
}

function vAjustes() {
  const s = S();
  const tipos = s.tipos.map((t, i) => `
    <fieldset class="tipo" data-i="${i}">
      <div class="tipo-head">
        <input class="tipo-nombre" data-tipo="nombre" value="${esc(t.nombre)}" aria-label="Nombre del tipo">
        ${s.tipos.length > 1 ? `<button type="button" class="link danger" data-action="borrar-tipo" data-i="${i}">Quitar</button>` : ''}
      </div>
      <div class="grid3">
        <label>Horas de trabajo<input type="number" inputmode="decimal" step="0.25" min="0" data-tipo="horas" value="${t.horas}"></label>
        <label>Comida (min)<input type="number" inputmode="numeric" step="5" min="0" data-tipo="comidaMin" value="${t.comidaMin}"></label>
        <label>Acumula (h)<input type="number" inputmode="decimal" step="0.25" min="0" data-tipo="acumula" value="${t.acumula}"></label>
      </div>
    </fieldset>`).join('');

  return `
  <h2>Tipos de jornada</h2>
  <p class="help">Lo que se aplica por defecto al registrar. Cambiarlo no altera las jornadas ya guardadas.</p>
  ${tipos}
  <button class="btn" data-action="nuevo-tipo">+ Añadir tipo</button>

  <h2>Bolsa y horas extra</h2>
  <div class="card form">
    <label>Horas para librar un día<input type="number" inputmode="decimal" step="0.5" min="1" data-set="horasDiaLibre" value="${s.horasDiaLibre}"></label>
    <label>Saldo inicial de la bolsa (h)<input type="number" inputmode="decimal" step="0.25" data-set="saldoInicial" value="${s.saldoInicial}">
      <small>Las horas que ya llevabas acumuladas antes de usar la app.</small></label>
    <label>Las horas extra cuentan por
      <select data-set="fraccionExtraMin">
        ${[[0, 'minuto exacto'], [15, 'fracciones de 15 min'], [30, 'fracciones de 30 min'], [60, 'horas completas']]
          .map(([v, n]) => `<option value="${v}" ${Number(s.fraccionExtraMin) === v ? 'selected' : ''}>${n}</option>`).join('')}
      </select></label>
    <label class="check"><input type="checkbox" data-set="prorratearJornadaCorta" ${s.prorratearJornadaCorta ? 'checked' : ''}>
      <span>Si una jornada acaba antes de lo previsto, acumular solo lo trabajado por encima de la base</span></label>
  </div>

  <h2>Copia de seguridad</h2>
  <p class="help">Los datos se guardan solo en este dispositivo. Exporta una copia de vez en cuando, o para pasar los datos del iPhone al ordenador.</p>
  <div class="actions">
    <button class="btn" data-action="exportar">Exportar copia</button>
    <label class="btn file">Importar copia<input type="file" accept="application/json,.json" data-action="importar" hidden></label>
  </div>
  <div class="actions">
    <button class="btn danger" data-action="borrar-todo">Borrar todos los datos</button>
  </div>
  <p class="help center">${plural(state.registros.length, 'registro', 'registros')} guardados</p>`;
}

const VISTAS = { inicio: [vInicio, 'Jornada'], registro: [vRegistro, 'Registro'], resumen: [vResumen, 'Resumen'], ajustes: [vAjustes, 'Ajustes'] };

function render() {
  const [fn, t] = VISTAS[tab];
  titulo.textContent = t;
  app.innerHTML = fn();
  $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
}

/* ---------- Formularios (hoja inferior) ---------- */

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
    <div class="sheet-head"><h3>${nuevo ? 'Nueva jornada' : 'Editar jornada'}</h3><button type="button" class="link" data-close>Cerrar</button></div>
    <label>Fecha<input type="date" name="fecha" value="${esc(r.fecha)}" required></label>
    <div class="seg tipos" role="radiogroup" aria-label="Tipo de jornada">
      ${S().tipos.map((t) => `<label><input type="radio" name="tipoId" value="${esc(t.id)}" ${t.id === r.tipoId ? 'checked' : ''}><span>${esc(t.nombre)}</span></label>`).join('')}
      ${!tipoDe(r.tipoId) ? `<label><input type="radio" name="tipoId" value="${esc(r.tipoId)}" checked><span>${esc(r.tipoNombre || 'Otro')}</span></label>` : ''}
    </div>
    <label>Proyecto<input name="proyecto" list="dl-proyectos" value="${esc(r.proyecto)}" placeholder="Serie, anuncio, peli…" autocomplete="off"></label>
    <datalist id="dl-proyectos">${proyectos.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
    <div class="grid3">
      <label>Entrada<input type="time" name="inicio" value="${esc(r.inicio)}" required></label>
      <label>Salida<input type="time" name="fin" value="${esc(r.fin)}" required></label>
      <label>Comida (min)<input type="number" inputmode="numeric" name="comidaMin" step="5" min="0" value="${r.comidaMin}"></label>
    </div>
    <output class="preview" id="preview"></output>
    <details>
      <summary>Horas previstas y acumuladas de este día</summary>
      <div class="grid2">
        <label>Previstas (h)<input type="number" inputmode="decimal" name="horasPrevistas" step="0.25" min="0" value="${r.horasPrevistas}"></label>
        <label>Acumula (h)<input type="number" inputmode="decimal" name="acumula" step="0.25" min="0" value="${r.acumula}"></label>
      </div>
    </details>
    <label class="check"><input type="checkbox" name="extraPagada" ${r.extraPagada ? 'checked' : ''}><span>Horas extra ya cobradas</span></label>
    <label>Notas<textarea name="notas" rows="2" placeholder="Opcional">${esc(r.notas)}</textarea></label>
    <div class="sheet-actions">
      ${nuevo ? '' : `<button type="button" class="btn danger" data-borrar="${reg.id}">Eliminar</button>`}
      <button class="btn primary" value="ok">Guardar</button>
    </div>
  </form>`;

  const f = $('#f-jornada');
  let finTocado = !nuevo;
  const preview = () => {
    const d = leerJornada(f);
    const c = calcularJornada(d, S());
    const errFin = minutosTrabajados(d) === 0;
    $('#preview', f).innerHTML = errFin ? 'Revisa las horas de entrada y salida' : `
      <span><b>${fmtMin(c.trabajadas)}</b> trabajadas</span>
      <span class="pos"><b>+${fmtMin(c.acumulada)}</b> a bolsa</span>
      <span class="${c.extra ? 'extra' : 'muted'}"><b>${c.extra ? '+' + fmtMin(c.extra) : '0h'}</b> extra</span>
      ${c.deficit ? `<span class="muted">${fmtMin(c.deficit)} menos de lo previsto</span>` : ''}`;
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
      toast('Faltan la fecha o las horas', true);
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
    <div class="sheet-head"><h3>${nuevo ? 'Librar día' : 'Editar día libre'}</h3><button type="button" class="link" data-close>Cerrar</button></div>
    <p class="help">Tienes <b>${fmtMin(b.saldo)}</b> en la bolsa.</p>
    <label>Fecha<input type="date" name="fecha" value="${esc(r.fecha)}" required></label>
    <label>Horas que se descuentan<input type="number" inputmode="decimal" name="horas" step="0.25" min="0" value="${r.horas}"></label>
    <output class="preview" id="preview"></output>
    <label>Notas<textarea name="notas" rows="2" placeholder="Opcional">${esc(r.notas)}</textarea></label>
    <div class="sheet-actions">
      ${nuevo ? '' : `<button type="button" class="btn danger" data-borrar="${reg.id}">Eliminar</button>`}
      <button class="btn primary" value="ok">Guardar</button>
    </div>
  </form>`;
  const f = $('#f-libre');
  const preview = () => {
    const queda = b.saldo - (Number(f.horas.value) || 0) * 60;
    $('#preview', f).innerHTML = `<span>Quedarán <b class="${queda < 0 ? 'neg' : ''}">${fmtMin(queda)}</b> en la bolsa</span>${queda < 0 ? '<span class="neg">No tienes horas suficientes</span>' : ''}`;
  };
  f.addEventListener('input', preview);
  f.addEventListener('submit', (e) => {
    if (e.submitter?.value !== 'ok') return;
    const d = { fecha: f.fecha.value, horas: Number(f.horas.value) || 0, notas: f.notas.value.trim() };
    if (!d.fecha || d.horas <= 0) {
      e.preventDefault();
      toast('Indica fecha y horas', true);
      return;
    }
    const obj = { ...(reg || { id: nuevoId(), creado: Date.now() }), ...d, kind: 'libre' };
    if (reg) state.registros = state.registros.map((x) => (x.id === reg.id ? obj : x));
    else state.registros.push(obj);
    persistir(nuevo ? 'Día libre registrado' : 'Cambios guardados');
  });
  preview();
  abrirHoja();
}

function abrirHoja() {
  sheet.showModal();
  document.body.classList.add('modal');
}
sheet.addEventListener('close', () => document.body.classList.remove('modal'));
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

$('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  tab = b.dataset.tab;
  render();
  window.scrollTo(0, 0);
});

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
      return persistir();
    case 'borrar-tipo': {
      const t = S().tipos[Number(a.dataset.i)];
      if (t && confirm(`¿Quitar el tipo “${t.nombre}”? Las jornadas ya guardadas no cambian.`)) {
        S().tipos.splice(Number(a.dataset.i), 1);
        persistir();
      }
      return;
    }
    case 'borrar-todo':
      if (confirm('Se borrarán todas las jornadas y ajustes de este dispositivo. ¿Seguro?') && confirm('Esto no se puede deshacer. ¿Has exportado una copia?')) {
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
        toast('El archivo no es una copia válida', true);
      }
      el.value = '';
    });
    return;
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
