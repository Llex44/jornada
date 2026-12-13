// Lógica pura de cálculo de jornadas. Todo se trabaja en MINUTOS internamente.

export const DEFAULT_SETTINGS = {
  horasDiaLibre: 8, // horas de bolsa que cuesta librar un día
  saldoInicial: 0, // horas que ya tenías en la bolsa antes de usar la app
  fraccionExtraMin: 0, // 0 = exacto; 15/30/60 = solo cuentan fracciones completas
  cargaMin: 30, // día de carga: minutos que se alarga la jornada (salen como extra)
  descargaMin: 30, // día de descarga: minutos que se entra antes (se acumulan)
  descargaBonus: 20, // euros de bonus por descarga
  jefeBonus: 50, // euros de bonus por sustituir al jefe ese día
  prorratearJornadaCorta: false, // si acabas antes de lo previsto, ¿acumulas solo lo trabajado?
  plantillas: [], // jornadas especiales guardadas para reutilizarlas
  tipos: [
    { id: 'normal', nombre: 'Normal', horas: 9, comidaMin: 60, acumula: 1 },
    { id: 'exteriores', nombre: 'Exteriores', horas: 10, comidaMin: 60, acumula: 2 },
  ],
};

export function toMin(hhmm) {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function fromMin(min) {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Minutos de presencia (fin - inicio). Si fin <= inicio, se entiende que acaba al día siguiente. */
export function minutosPresencia(j) {
  const a = toMin(j.inicio);
  const b = toMin(j.fin);
  if (a == null || b == null) return 0;
  let d = b - a;
  if (d <= 0) d += 1440;
  return d;
}

export function minutosTrabajados(j) {
  return Math.max(0, minutosPresencia(j) - (Number(j.comidaMin) || 0));
}

/**
 * Calcula una jornada.
 * - previstas: horas pactadas de trabajo efectivo (sin comida), p.ej. 9 o 10.
 * - acumulada: horas que van a la bolsa (p.ej. 1 en normal, 2 en exteriores).
 * - extra: lo trabajado por encima de lo previsto (respetando la fracción mínima).
 */
export function calcularJornada(j, settings = DEFAULT_SETTINGS) {
  settings = ajustesDeJornada(j, settings);
  const trabajadas = minutosTrabajados(j);
  const previstas = Math.round((Number(j.horasPrevistas) || 0) * 60);
  const acumulaMax = Math.round((Number(j.acumula) || 0) * 60);

  let extra = Math.max(0, trabajadas - previstas);
  const f = Number(settings.fraccionExtraMin) || 0;
  if (f > 0) extra = Math.floor(extra / f) * f;
  // Si se ha escrito a mano cuántas extra se apuntaron ese día (o viene del Excel), manda eso.
  if (j.extraManual != null && j.extraManual !== '') extra = Math.max(0, Math.round(Number(j.extraManual) * 60) || 0);

  let acumulada = acumulaMax;
  if (settings.prorratearJornadaCorta) {
    const base = previstas - acumulaMax; // p.ej. 9h - 1h = 8h
    acumulada = Math.min(acumulaMax, Math.max(0, trabajadas - base));
  }

  const deficit = Math.max(0, previstas - trabajadas);
  return { trabajadas, previstas, extra, acumulada, deficit };
}

/* ---------- Jornada especial y plantillas ---------- */

/** Valores de Ajustes que una jornada especial puede cambiar solo para ese día. */
export const PARAMS_ESPECIAL = ['cargaMin', 'descargaMin', 'descargaBonus', 'jefeBonus', 'fraccionExtraMin', 'prorratearJornadaCorta'];

/** Lo que guarda una plantilla de una jornada (todo menos la fecha, el proyecto y el id). */
export const CAMPOS_PLANTILLA = [
  'tipoId', 'tipoNombre', 'inicio', 'fin', 'comidaMin', 'horasPrevistas', 'acumula', 'extraManual',
  'extraPagada', 'carga', 'descarga', 'jefe', 'bonus', 'notas',
];

/** Ajustes con los que se calcula una jornada: los generales, cambiados por los de la jornada si es especial. */
export function ajustesDeJornada(j, settings = DEFAULT_SETTINGS) {
  const e = j?.especial;
  if (!e || typeof e !== 'object') return settings;
  const s = { ...settings };
  for (const k of PARAMS_ESPECIAL) if (e[k] != null && e[k] !== '') s[k] = e[k];
  return s;
}

/** Crea una plantilla a partir de una jornada. */
export function plantillaDeJornada(j, nombre, id = nuevoId()) {
  const p = { id, nombre: String(nombre || '').trim() || 'Jornada especial' };
  for (const k of CAMPOS_PLANTILLA) if (j[k] !== undefined) p[k] = j[k];
  p.especial = { ...(j.especial || {}) };
  return p;
}

const mismoNombre = (a, b) => String(a || '').trim().toLocaleLowerCase('es') === String(b || '').trim().toLocaleLowerCase('es');

/** Añade la plantilla a la lista; si ya hay una con el mismo nombre, la sustituye (y conserva su id). */
export function guardarPlantilla(lista, p) {
  const l = Array.isArray(lista) ? lista : [];
  const i = l.findIndex((x) => mismoNombre(x.nombre, p.nombre));
  if (i < 0) return { lista: [...l, p], reemplazada: false };
  const nueva = { ...p, id: l[i].id };
  return { lista: l.map((x, n) => (n === i ? nueva : x)), reemplazada: true };
}

/** Rellena una jornada con lo que tiene la plantilla. La fecha, el proyecto y el id de `base` se quedan. */
export function aplicarPlantilla(p, base = {}) {
  const r = { ...base };
  for (const k of CAMPOS_PLANTILLA) if (p[k] !== undefined) r[k] = structuredClone(p[k]);
  r.especial = { ...(p.especial || {}) };
  r.plantilla = p.nombre;
  return r;
}

/** Estado de la bolsa de horas para librar. */
export function resumenBolsa(registros, settings = DEFAULT_SETTINGS) {
  let acumulado = 0;
  let usado = 0;
  for (const r of registros) {
    if (r.kind === 'jornada') acumulado += calcularJornada(r, settings).acumulada;
    else if (r.kind === 'libre') usado += Math.round((Number(r.horas) || 0) * 60);
    else if (r.kind === 'ajuste') {
      const h = Math.round((Number(r.horas) || 0) * 60);
      if (h >= 0) acumulado += h;
      else usado -= h;
    }
  }
  const saldo = Math.round((Number(settings.saldoInicial) || 0) * 60) + acumulado - usado;
  const dia = Math.max(1, Math.round((Number(settings.horasDiaLibre) || 8) * 60));
  const diasDisponibles = saldo > 0 ? Math.floor(saldo / dia) : 0;
  const resto = saldo > 0 ? saldo % dia : 0;
  const paraSiguiente = saldo >= 0 ? dia - resto : dia - saldo;
  return { acumulado, usado, saldo, diasDisponibles, resto, paraSiguiente, dia };
}

/** Totales de un periodo. `prefijo` es 'YYYY-MM' (mes) o 'YYYY' (año). */
export function resumenPeriodo(registros, settings, prefijo) {
  const tot = { dias: 0, trabajadas: 0, previstas: 0, extra: 0, extraPendiente: 0, extraCobrada: 0, acumulada: 0, librado: 0, diasLibres: 0, bonus: 0, cargas: 0, descargas: 0, jefes: 0 };
  const porProyecto = new Map();
  for (const r of registros) {
    if (!r.fecha || !r.fecha.startsWith(prefijo)) continue;
    if (r.kind === 'libre') {
      tot.librado += Math.round((Number(r.horas) || 0) * 60);
      tot.diasLibres += 1;
      continue;
    }
    if (r.kind === 'ajuste') {
      const h = Math.round((Number(r.horas) || 0) * 60);
      if (h >= 0) tot.acumulada += h;
      else tot.librado -= h;
      continue;
    }
    if (r.kind !== 'jornada') continue;
    const c = calcularJornada(r, settings);
    const pendiente = r.extraPagada ? 0 : c.extra;
    tot.dias += 1;
    tot.trabajadas += c.trabajadas;
    tot.previstas += c.previstas;
    tot.extra += c.extra;
    tot.extraPendiente += pendiente;
    tot.extraCobrada += c.extra - pendiente;
    tot.bonus += Number(r.bonus) || 0;
    if (r.carga) tot.cargas += 1;
    if (r.descarga) tot.descargas += 1;
    if (r.jefe) tot.jefes += 1;
    tot.acumulada += c.acumulada;
    const k = (r.proyecto || '').trim() || 'Sin proyecto';
    const p = porProyecto.get(k) || { proyecto: k, dias: 0, trabajadas: 0, extra: 0, extraPendiente: 0, acumulada: 0 };
    p.dias += 1;
    p.trabajadas += c.trabajadas;
    p.extra += c.extra;
    p.extraPendiente += pendiente;
    p.acumulada += c.acumulada;
    porProyecto.set(k, p);
  }
  const proyectos = [...porProyecto.values()].sort((a, b) => b.dias - a.dias);
  return { ...tot, proyectos };
}

/** Horas extra agrupadas por mes (del más reciente al más antiguo), con lo cobrado y lo pendiente. */
export function extrasPorMes(registros, settings) {
  const meses = new Map();
  for (const r of registros) {
    if (r.kind !== 'jornada') continue;
    const extra = calcularJornada(r, settings).extra;
    if (!extra) continue;
    const k = r.fecha.slice(0, 7);
    const m = meses.get(k) || { mes: k, pendiente: 0, cobrada: 0, dias: [] };
    if (r.extraPagada) m.cobrada += extra;
    else m.pendiente += extra;
    m.dias.push({ id: r.id, fecha: r.fecha, extra, pagada: !!r.extraPagada, notas: r.notas || '' });
    meses.set(k, m);
  }
  const lista = [...meses.values()].sort((a, b) => b.mes.localeCompare(a.mes));
  for (const m of lista) m.dias.sort((a, b) => b.fecha.localeCompare(a.fecha));
  return lista;
}

export function extraPendienteTotal(registros, settings) {
  let t = 0;
  for (const r of registros) {
    if (r.kind === 'jornada' && !r.extraPagada) t += calcularJornada(r, settings).extra;
  }
  return t;
}

/** Formato "9h 30m", "45m", "-2h". */
export function fmtMin(min) {
  const neg = min < 0;
  const a = Math.abs(Math.round(min));
  const h = Math.floor(a / 60);
  const m = a % 60;
  let s;
  if (h && m) s = `${h}h ${String(m).padStart(2, '0')}m`;
  else if (m) s = `${m}m`;
  else s = `${h}h`;
  return (neg ? '−' : '') + s;
}

/** Horas decimales con coma, para CSV/Excel en español. */
export function minADecimal(min) {
  return (Math.round((min / 60) * 100) / 100).toString().replace('.', ',');
}

export function fechaISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function mesISO(d = new Date()) {
  return fechaISO(d).slice(0, 7);
}

export function moverMes(mes, delta) {
  const [y, m] = mes.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return mesISO(d);
}

export function nuevoId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Construye un CSV (separador ;) con las jornadas de un periodo. */
export function aCSV(registros, settings, prefijo) {
  const cab = ['Fecha', 'Tipo', 'Proyecto', 'Inicio', 'Fin', 'Comida (min)', 'Trabajadas (h)', 'Previstas (h)', 'Extra (h)', 'Extra cobrada', 'Acumuladas (h)', 'Librado (h)', 'Notas', 'Carga/Descarga', 'Bonus (€)'];
  const filas = [cab];
  const tipos = new Map(settings.tipos.map((t) => [t.id, t.nombre]));
  const lista = registros.filter((r) => r.fecha?.startsWith(prefijo)).sort((a, b) => a.fecha.localeCompare(b.fecha));
  for (const r of lista) {
    if (r.kind === 'ajuste') {
      const h = (Number(r.horas) || 0) * 60;
      filas.push([r.fecha, r.titulo || 'Ajuste', '', '', '', '', '', '', '', '', h > 0 ? minADecimal(h) : '', h < 0 ? minADecimal(-h) : '', r.notas || '']);
    } else if (r.kind === 'libre') {
      filas.push([r.fecha, 'Día libre', '', '', '', '', '', '', '', '', '', minADecimal((Number(r.horas) || 0) * 60), r.notas || '']);
    } else {
      const c = calcularJornada(r, settings);
      filas.push([
        r.fecha, r.tipoNombre || tipos.get(r.tipoId) || '', r.proyecto || '', r.inicio, r.fin, r.comidaMin,
        minADecimal(c.trabajadas), minADecimal(c.previstas), minADecimal(c.extra), r.extraPagada ? 'Sí' : 'No',
        minADecimal(c.acumulada), '', r.notas || '',
        [r.carga && 'Carga', r.descarga && 'Descarga', r.jefe && 'Jefe', r.especial && `Especial${r.plantilla ? ` (${r.plantilla})` : ''}`].filter(Boolean).join(' + '), r.bonus ? String(r.bonus).replace('.', ',') : '',
      ]);
    }
  }
  const celda = (v) => {
    const s = String(v ?? '');
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + filas.map((f) => f.map(celda).join(';')).join('\r\n');
}

/* ---------- Parte semanal (la hoja de la productora) ---------- */

export function moverDia(fecha, delta) {
  const [y, m, d] = fecha.split('-').map(Number);
  return fechaISO(new Date(y, m - 1, d + delta));
}

/** Lunes de la semana a la que pertenece una fecha. */
export function lunesDe(fecha) {
  const [y, m, d] = fecha.split('-').map(Number);
  const dow = (new Date(y, m - 1, d).getDay() + 6) % 7;
  return moverDia(fecha, -dow);
}

/**
 * Los 7 días de una semana con las columnas de la plantilla, en minutos:
 * realizadas, citadas, compensadas (negativas), acumuladas y extras.
 */
export function parteSemanal(registros, settings, lunes) {
  const dias = [];
  const tot = { compensadas: 0, acumuladas: 0, extras: 0 };
  for (let i = 0; i < 7; i++) {
    const fecha = moverDia(lunes, i);
    const delDia = registros.filter((r) => r.fecha === fecha);
    const j = delDia.find((r) => r.kind === 'jornada');
    const fila = { fecha, texto: '', inicio: '', fin: '', comidaMin: null, realizadas: null, citadas: null, compensadas: 0, acumuladas: 0, extras: 0, notas: '' };
    for (const r of delDia) {
      let h = 0;
      if (r.kind === 'jornada') {
        const c = calcularJornada(r, settings);
        h = c.acumulada;
        fila.extras += c.extra;
        if (r === j) Object.assign(fila, { inicio: r.inicio, fin: r.fin, comidaMin: Number(r.comidaMin) || 0, realizadas: c.trabajadas, citadas: c.previstas });
      } else if (r.kind === 'libre') {
        h = -Math.round((Number(r.horas) || 0) * 60);
        if (!j) fila.texto = 'Libranza';
      } else if (r.kind === 'ajuste') {
        h = Math.round((Number(r.horas) || 0) * 60);
        if (!j && !fila.texto) fila.texto = r.titulo || 'Ajuste';
      } else continue;
      if (h >= 0) fila.acumuladas += h;
      else fila.compensadas += h;
      const nota = [r.carga && 'Carga', r.descarga && 'Descarga', r.jefe && 'Jefe', r.notas].filter(Boolean).join(' · ');
      if (nota) fila.notas = fila.notas ? `${fila.notas} · ${nota}` : nota;
    }
    tot.compensadas += fila.compensadas;
    tot.acumuladas += fila.acumuladas;
    tot.extras += fila.extras;
    dias.push(fila);
  }
  return { dias, ...tot, neto: tot.acumuladas + tot.compensadas };
}
