// Lee el Excel de control de jornada (una hoja por mes, con las columnas de la plantilla
// de la productora) y lo convierte en registros de la app. Sin dependencias: funciona sin conexión.

/* ---------- Lectura del .xlsx (zip + XML) ---------- */

async function inflar(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Devuelve una función `leer(nombre)` que da el texto de un archivo dentro del zip (o null). */
function abrirZip(buffer) {
  const u8 = new Uint8Array(buffer);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let fin = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  }
  if (fin < 0) throw new Error('no-zip');
  const total = dv.getUint16(fin + 10, true);
  let p = dv.getUint32(fin + 16, true);
  const entradas = new Map();
  const txt = new TextDecoder();
  for (let n = 0; n < total && dv.getUint32(p, true) === 0x02014b50; n++) {
    const metodo = dv.getUint16(p + 10, true);
    const tam = dv.getUint32(p + 20, true);
    const lNombre = dv.getUint16(p + 28, true);
    const lExtra = dv.getUint16(p + 30, true);
    const lComent = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    entradas.set(txt.decode(u8.subarray(p + 46, p + 46 + lNombre)), { metodo, tam, local });
    p += 46 + lNombre + lExtra + lComent;
  }
  return async (nombre) => {
    const e = entradas.get(nombre);
    if (!e) return null;
    const ini = e.local + 30 + dv.getUint16(e.local + 26, true) + dv.getUint16(e.local + 28, true);
    const datos = u8.subarray(ini, ini + e.tam);
    if (e.metodo === 0) return txt.decode(datos);
    if (e.metodo === 8) return txt.decode(await inflar(datos));
    throw new Error('compresion');
  };
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const xml = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ENT[e] ?? m;
});
const attr = (tag, nombre) => new RegExp(`\\s${nombre}="([^"]*)"`).exec(tag)?.[1];
const textoDe = (frag) => [...frag.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => xml(m[1])).join('');

/** Lee un .xlsx y devuelve [{ nombre, filas: [{ n, c: { A: valor, B: valor… } }] }]. Los valores son número o texto. */
export async function leerXlsx(buffer) {
  const leer = abrirZip(buffer);
  const libro = await leer('xl/workbook.xml');
  const rels = await leer('xl/_rels/workbook.xml.rels');
  if (!libro || !rels) throw new Error('no-xlsx');
  const cadenas = [...((await leer('xl/sharedStrings.xml')) || '').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => textoDe(m[1] || ''));
  const destino = new Map([...rels.matchAll(/<Relationship\s[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target')]));

  const hojas = [];
  for (const m of libro.matchAll(/<sheet\s[^>]*>/g)) {
    const t = destino.get(attr(m[0], 'r:id')) || '';
    const x = await leer(t.startsWith('/') ? t.slice(1) : 'xl/' + t);
    if (!x) continue;
    const filas = [];
    for (const f of x.matchAll(/<row\s([^>]*)>([\s\S]*?)<\/row>/g)) {
      const c = {};
      for (const cel of f[2].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const cab = ' ' + cel[1];
        const col = /^[A-Z]+/.exec(attr(cab, 'r') || '')?.[0];
        const tipo = attr(cab, 't');
        const cuerpo = cel[2] || '';
        const v = /<v>([^<]*)<\/v>/.exec(cuerpo)?.[1];
        let val;
        if (tipo === 'inlineStr') val = textoDe(cuerpo);
        else if (v == null) continue;
        else if (tipo === 's') val = cadenas[Number(v)] ?? '';
        else if (tipo === 'str' || tipo === 'e' || tipo === 'b') val = xml(v);
        else val = Number(v);
        if (col && val !== '' && !(typeof val === 'number' && Number.isNaN(val))) c[col] = val;
      }
      if (Object.keys(c).length) filas.push({ n: Number(attr(' ' + f[1], 'r')) || filas.length + 1, c });
    }
    hojas.push({ nombre: xml(attr(m[0], 'name') || ''), filas });
  }
  return hojas;
}

/* ---------- Interpretación ---------- */

const MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
const num = (v) => (typeof v === 'number' ? v : Number.isFinite(Number(String(v ?? '').replace(',', '.'))) && String(v ?? '').trim() !== '' ? Number(String(v).replace(',', '.')) : null);
const r2 = (n) => Math.round(n * 100) / 100;
function diaAntes(fecha) {
  const d = new Date(Number(fecha.slice(0, 4)), Number(fecha.slice(5, 7)) - 1, Number(fecha.slice(8)) - 1);
  return iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
}
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

function numMes(texto) {
  const t = norm(texto).replace('APR', 'ABR').replace('AUG', 'AGO').replace('JAN', 'ENE').replace('DEC', 'DIC');
  const i = MESES.findIndex((m) => t.startsWith(m));
  return i < 0 ? null : i + 1;
}

/** Hora escrita como 8 / 19.3 (= 19:30) / 18.07 / "7:30" / fracción de día de Excel → minutos. */
export function horaAMin(v) {
  if (typeof v === 'string') {
    const m = /^(\d{1,2})[:.,h](\d{1,2})?/.exec(v.trim());
    if (!m) return num(v) == null ? null : horaAMin(num(v));
    const mm = m[2] == null ? 0 : m[2].length === 1 ? Number(m[2]) * 10 : Number(m[2]);
    return Number(m[1]) * 60 + mm;
  }
  if (typeof v !== 'number' || v < 0) return null;
  if (v > 0 && v < 1) return Math.round(v * 1440); // hora real de Excel
  if (v >= 24) return null;
  const h = Math.floor(v);
  const dec = Math.round((v - h) * 100);
  return h * 60 + (dec < 60 ? dec : Math.round((v - h) * 60));
}

const esHora = (v) => typeof v === 'number' || (typeof v === 'string' && /^\d{1,2}([.:,]\d{1,2})?$/.test(v.trim()));
const hhmm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Comida en horas (1, 0,5) o como 0.30 → minutos. */
function comidaAMin(v) {
  const n = num(v);
  if (n == null || n <= 0) return 0;
  if (n > 3) return Math.round(n); // ya venía en minutos
  if (r2(n) === 0.3 || r2(n) === 0.15 || r2(n) === 0.45) return Math.round(n * 100);
  return Math.round(n * 60);
}

const COLS = [
  ['inicio', /INICIO/], ['fin', /^FIN/], ['comida', /COMIDA|CENA/], ['realizadas', /EFECTIVAS|REALIZADAS/],
  ['citadas', /ORDINARIAS|CITADAS/], ['compensadas', /COMPENSADAS/], ['acumuladas', /ACUMULADAS/],
  ['extras', /EXTRA/], ['obs', /OBSERV|NOTAS/], ['firma', /FIRMA/],
];
const POR_DEFECTO = { fecha: 'B', inicio: 'C', fin: 'D', comida: 'E', realizadas: 'F', citadas: 'G', compensadas: 'H', acumuladas: 'I', extras: 'J', obs: 'K', firma: 'L' };
const letras = (c) => [...c].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);

function interpretarHoja(hoja) {
  const cabIdx = hoja.filas.findIndex((f) => Object.values(f.c).some((v) => norm(v) === 'FECHA'));
  if (cabIdx < 0) return null;
  const cab = hoja.filas[cabIdx];
  const col = { ...POR_DEFECTO };
  for (const [letra, v] of Object.entries(cab.c)) {
    const t = norm(v);
    if (t === 'FECHA') col.fecha = letra;
    else for (const [k, re] of COLS) if (re.test(t)) { col[k] = letra; break; }
  }

  // Mes y año: celdas "MES" / "AÑO" de la cabecera, o el nombre de la hoja.
  let mes = null;
  let anio = null;
  for (const f of hoja.filas.slice(0, cabIdx)) {
    const ordenadas = Object.keys(f.c).sort((a, b) => letras(a) - letras(b));
    ordenadas.forEach((l, i) => {
      const t = norm(f.c[l]);
      const sig = f.c[ordenadas[i + 1]];
      if (t === 'MES' && sig != null) mes = numMes(sig) ?? mes;
      if (t === 'ANO' && sig != null) anio = num(sig) ?? anio;
    });
  }
  mes ??= numMes(hoja.nombre);
  anio ??= Number(/(20\d\d)/.exec(hoja.nombre)?.[1]) || null;
  if (!mes || !anio) return null;

  const cuerpo = hoja.filas.slice(cabIdx + 1);
  const dias = cuerpo.map((f) => f.c[col.fecha]).filter((v) => typeof v === 'number' && v >= 1 && v <= 31);
  // Si la hoja empieza con días altos (29, 30, 31…) y luego baja al 1, esos son del mes anterior.
  let desfase = dias.length > 1 && dias[0] >= 20 && dias.some((d, i) => i > 0 && d < dias[i - 1]) && dias.indexOf(1) > 0 && dias.indexOf(1) < 8 ? -1 : 0;
  let previo = null;
  let arrastre = 0;
  let hayArrastre = false;
  let fechada = false;
  const filas = [];

  for (const f of cuerpo) {
    const c = f.c;
    const comp = num(c[col.compensadas]);
    const acum = num(c[col.acumuladas]);
    // Formato antiguo: la misma cifra en las dos columnas. Formato nuevo: acumuladas (+) y compensadas (−).
    const delta = comp != null && acum != null && comp === acum ? acum : (comp || 0) + (acum || 0);
    const dia = c[col.fecha];
    const esDia = typeof dia === 'number' && Number.isInteger(dia) && dia >= 1 && dia <= 31;

    if (!esDia) {
      // Antes del primer día: fila de saldo que viene del mes anterior. Después: totales (se ignoran).
      if (!fechada && (comp != null || acum != null) && !Object.values(c).some((v) => /TOTAL/.test(norm(v)))) {
        arrastre += delta;
        hayArrastre = true;
      }
      continue;
    }
    fechada = true;
    if (previo != null && dia < previo) desfase += 1;
    previo = dia;
    const d = new Date(anio, mes - 1 + desfase, 1);
    const fecha = iso(d.getFullYear(), d.getMonth() + 1, dia);
    if (new Date(d.getFullYear(), d.getMonth(), dia).getMonth() !== d.getMonth()) continue; // 31 de un mes de 30

    const ini = c[col.inicio];
    const fin = c[col.fin];
    const mi = esHora(ini) ? horaAMin(ini) : null;
    const mf = esHora(fin) ? horaAMin(fin) : null;
    const extra = num(c[col.extras]) || 0;
    const notas = [c[col.obs], c[col.firma]].filter((v) => v != null && String(v).trim()).map((v) => String(v).trim()).join(' · ');
    const base = { fecha, hoja: hoja.nombre, propia: desfase === 0, notas };

    if (mi != null && mf != null) {
      const comidaMin = comidaAMin(c[col.comida]);
      let dur = mf - mi;
      if (dur <= 0) dur += 1440;
      const trabajadas = r2(Math.max(0, dur - comidaMin) / 60);
      const citadas = num(c[col.citadas]) ?? num(c[col.realizadas]) ?? r2(trabajadas - extra);
      filas.push({ ...base, kind: 'jornada', inicio: hhmm(mi), fin: hhmm(mf), comidaMin, citadas, delta, extra, peso: 3 });
    } else {
      const texto = [ini, fin].find((v) => typeof v === 'string' && v.trim() && !esHora(v));
      const t = norm(texto);
      if (/LIBR/.test(t) && delta <= 0) filas.push({ ...base, kind: 'libre', delta, extra, peso: 2 });
      else if (texto || delta || extra) filas.push({ ...base, kind: 'ajuste', titulo: tituloDe(t), delta, extra, peso: texto ? 2 : 1 });
    }
  }
  const total = hoja.filas.slice(cabIdx + 1).reduce((t, f) => {
    const ks = Object.keys(f.c).sort((a, b) => letras(a) - letras(b));
    const i = ks.findIndex((l) => /^TOTAL +HORAS$/.test(norm(f.c[l])));
    return i >= 0 && typeof f.c[ks[i + 1]] === 'number' ? f.c[ks[i + 1]] : t;
  }, null);
  return { nombre: hoja.nombre, mes: iso(anio, mes, 1).slice(0, 7), filas, arrastre: hayArrastre ? arrastre : null, suma: r2(filas.reduce((t, f) => t + f.delta, 0)), total };
}

function tituloDe(t) {
  if (!t) return 'Ajuste de horas';
  if (/FIEST|FESTIV/.test(t)) return 'Festivo';
  if (/VACAC/.test(t)) return 'Vacaciones';
  if (/BAJA/.test(t)) return 'Baja';
  if (/LIBR/.test(t)) return 'Libranza';
  return t.charAt(0) + t.slice(1).toLowerCase();
}

/**
 * Convierte las hojas en registros de la app.
 * Devuelve { registros, info } — los registros llevan `origen: 'excel'`.
 */
export function interpretarLibro(hojas, settings, { proyecto = '' } = {}) {
  const meses = hojas.map(interpretarHoja).filter(Boolean).sort((a, b) => a.mes.localeCompare(b.mes));
  if (!meses.length) throw new Error('sin-hojas');

  // Las semanas a caballo entre dos meses aparecen en las dos hojas: nos quedamos con la fila más completa.
  const porFecha = new Map();
  for (const m of meses) {
    for (const f of m.filas) {
      const a = porFecha.get(f.fecha);
      if (!a || f.peso > a.peso || (f.peso === a.peso && f.propia && !a.propia)) porFecha.set(f.fecha, f);
    }
  }
  const filas = [...porFecha.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
  // Libranza sin horas apuntadas en el Excel: cuenta como un día libre normal (el ajuste final lo compensa si hace falta).
  const sinHoras = filas.filter((f) => f.kind === 'libre' && !f.delta);
  for (const f of sinHoras) f.deltaApp = -(Number(settings.horasDiaLibre) || 8);
  const conDatos = meses.filter((m) => m.filas.length);
  const ultimo = conDatos.at(-1);
  if (!ultimo) throw new Error('sin-datos');

  // Saldo según el Excel: el de la última hoja con datos (lo que arrastra + lo de sus filas).
  const saldoExcel = r2((ultimo.arrastre ?? 0) + ultimo.filas.reduce((t, f) => t + f.delta, 0));
  const suma = r2(filas.reduce((t, f) => t + (f.deltaApp ?? f.delta), 0));
  const cuadre = ultimo.arrastre == null && conDatos.length > 1 ? 0 : r2(saldoExcel - suma);

  // El ajuste se coloca justo antes del primer mes a partir del cual el Excel arrastra el saldo sin saltos.
  let iCadena = conDatos.length - 1;
  while (iCadena > 0 && conDatos[iCadena].arrastre != null && conDatos[iCadena - 1].arrastre != null
    && r2(conDatos[iCadena - 1].arrastre + conDatos[iCadena - 1].suma) === r2(conDatos[iCadena].arrastre)) iCadena--;
  const fechaCuadre = cuadre ? diaAntes(conDatos[iCadena].filas.find((f) => f.propia)?.fecha || conDatos[iCadena].filas[0].fecha) : null;

  const tipos = settings.tipos || [];
  const tipoExt = tipos.find((t) => /exter/i.test(t.nombre));
  let n = 0;
  const id = () => `xl${Date.now().toString(36)}${(n++).toString(36)}`;
  const registros = [];
  const cuenta = { jornadas: 0, libres: 0, ajustes: 0 };
  for (const f of filas) {
    const comun = { id: id(), creado: 0, origen: 'excel', fecha: f.fecha, notas: f.notas };
    if (f.kind === 'jornada') {
      const tipo = /\bEXT/.test(norm(f.notas)) && tipoExt ? tipoExt : tipos.find((t) => t !== tipoExt && Number(t.horas) === f.citadas);
      registros.push({
        ...comun, kind: 'jornada', tipoId: tipo?.id || 'excel', tipoNombre: tipo?.nombre || `Jornada de ${String(f.citadas).replace('.', ',')} h`, proyecto,
        inicio: f.inicio, fin: f.fin, comidaMin: f.comidaMin, horasPrevistas: f.citadas, acumula: f.delta, extraManual: f.extra, extraPagada: false,
        carga: /(^|[^S])CARGA/.test(norm(f.notas)), descarga: /\bDESC/.test(norm(f.notas)), bonus: 0,
      });
      cuenta.jornadas++;
    } else if (f.kind === 'libre') {
      registros.push({ ...comun, kind: 'libre', horas: -(f.deltaApp ?? f.delta) });
      cuenta.libres++;
    } else {
      registros.push({ ...comun, kind: 'ajuste', titulo: f.titulo, horas: f.delta });
      cuenta.ajustes++;
    }
  }
  if (cuadre) {
    registros.push({
      id: id(), creado: 0, origen: 'excel', cuadre: true, kind: 'ajuste', titulo: 'Ajuste de saldo del Excel', horas: cuadre, fecha: fechaCuadre,
      notas: 'En los meses anteriores el Excel no arrastraba el saldo de un mes al siguiente. Este ajuste hace que tus horas acumuladas coincidan con las de la última hoja.',
    });
    registros.sort((x, y) => x.fecha.localeCompare(y.fecha));
  }
  return {
    registros,
    info: { ...cuenta, desde: filas[0].fecha, hasta: filas.at(-1).fecha, hojas: conDatos.length, saldoExcel, cuadre, fechaCuadre, libranzasSinHoras: sinHoras.map((f) => f.fecha), ultimoMes: filas.at(-1).fecha.slice(0, 7), meses },
  };
}
