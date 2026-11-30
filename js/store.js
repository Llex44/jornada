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
    },
    registros: Array.isArray(d.registros) ? d.registros : [],
  };
}

export function cargar() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return normalizar(JSON.parse(raw));
  } catch (e) {
    console.warn('No se pudieron leer los datos', e);
  }
  return normalizar();
}

export function guardar(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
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
