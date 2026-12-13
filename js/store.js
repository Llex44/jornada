import { DEFAULT_SETTINGS } from './logic.js';

const KEY = 'controlador-jornada:v1';

export function normalizar(d = {}) {
  const s = d.settings || {};
  return {
    version: 1,
    settings: {
      ...structuredClone(DEFAULT_SETTINGS),
      ...s,
      tipos: Array.isArray(s.tipos) && s.tipos.length ? s.tipos : structuredClone(DEFAULT_SETTINGS.tipos),
      plantillas: Array.isArray(s.plantillas) ? s.plantillas.filter((p) => p && typeof p === 'object' && p.id) : [],
    },
    registros: Array.isArray(d.registros) ? d.registros : [],
  };
}

/* ---------- Perfiles ----------
 * Cada perfil guarda sus jornadas y ajustes por separado. El perfil "principal" usa la clave
 * de siempre (KEY), así los datos de antes de que existieran los perfiles siguen donde estaban.
 */
const KEY_PERFILES = 'controlador-jornada:perfiles';
const claveDe = (id) => (id === 'principal' ? KEY : `${KEY}:${id}`);

export function cargarPerfiles() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY_PERFILES) || 'null');
    if (p && Array.isArray(p.lista) && p.lista.length) {
      if (!p.lista.some((x) => x.id === p.activo)) p.activo = p.lista[0].id;
      return p;
    }
  } catch {}
  return { activo: 'principal', lista: [{ id: 'principal', nombre: 'Principal' }] };
}

export function guardarPerfiles(p) {
  try {
    localStorage.setItem(KEY_PERFILES, JSON.stringify(p));
    return true;
  } catch {
    return false;
  }
}

export function borrarDatosPerfil(id) {
  try {
    localStorage.removeItem(claveDe(id));
  } catch {}
}

export function cargar(perfil = cargarPerfiles().activo) {
  try {
    const raw = localStorage.getItem(claveDe(perfil));
    if (raw) return normalizar(JSON.parse(raw));
  } catch (e) {
    console.warn('No se pudieron leer los datos', e);
  }
  return normalizar();
}

export function guardar(state, perfil = cargarPerfiles().activo) {
  try {
    localStorage.setItem(claveDe(perfil), JSON.stringify(state));
    return true;
  } catch (e) {
    console.warn('No se pudieron guardar los datos', e);
    return false;
  }
}

/** Pide al navegador que no borre los datos aunque falte espacio (Safari los purga si no). */
export async function pedirPersistencia() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {}
}
