// Reglas de sincronización con la nube, sin depender de Firebase (así se pueden probar).
// Cada registro se guarda en la nube como un documento con su id; los borrados dejan una "lápida".

/** Ajustes que son de cada dispositivo y no viajan a la nube. */
const SOLO_DISPOSITIVO = ['tema', 'tamanoLetra'];

export function ajustesParaNube(settings) {
  const s = limpio(settings);
  for (const k of SOLO_DISPOSITIVO) delete s[k];
  return s;
}

/** Aplica los ajustes de la nube sin tocar los que son de este dispositivo. */
export function ajustesDesdeNube(local, remotos) {
  const s = { ...local, ...remotos };
  for (const k of SOLO_DISPOSITIVO) {
    if (k in local) s[k] = local[k];
    else delete s[k];
  }
  return s;
}

/** Copia apta para Firestore: sin `undefined` (Firestore los rechaza). */
export function limpio(obj) {
  return JSON.parse(JSON.stringify(obj ?? {}));
}

/** Un id sirve como nombre de documento si no tiene barras ni es demasiado largo. */
export const idValido = (id) => typeof id === 'string' && id.length > 0 && id.length < 200 && !id.includes('/') && id !== '.' && id !== '..';

/** Qué registros han cambiado o desaparecido entre dos versiones de la lista. */
export function diferencias(antes, despues) {
  const viejos = new Map((antes || []).map((r) => [r.id, JSON.stringify(r)]));
  const cambiados = [];
  const nuevosIds = new Set();
  for (const r of despues || []) {
    nuevosIds.add(r.id);
    if (viejos.get(r.id) !== JSON.stringify(r)) cambiados.push(r.id);
  }
  const borrados = [...viejos.keys()].filter((id) => !nuevosIds.has(id));
  return { cambiados, borrados };
}

/**
 * Mete en la lista local lo que ha llegado de la nube.
 * `remotos`: [{ id, borrado, d }]. Los que tienen un cambio local sin subir (`pendientes`) no se tocan:
 * gana lo último que se ha hecho en este dispositivo y se sube después.
 */
export function aplicarRemotos(registros, remotos, pendientes = {}) {
  const porId = new Map(registros.map((r) => [r.id, r]));
  let cambiado = false;
  for (const x of remotos) {
    if (pendientes[x.id]) continue;
    if (x.borrado) {
      if (porId.delete(x.id)) cambiado = true;
    } else if (x.d) {
      const actual = porId.get(x.id);
      const nuevo = { ...x.d, id: x.id };
      if (!actual || JSON.stringify(actual) !== JSON.stringify(nuevo)) {
        porId.set(x.id, nuevo);
        cambiado = true;
      }
    }
  }
  return { registros: [...porId.values()], cambiado };
}

/** Huella de un registro sin su id, para reconocer el mismo día apuntado en dos dispositivos. */
const huella = (r) => {
  const { id, creado, extraPagada, ...resto } = r;
  return JSON.stringify(Object.keys(resto).sort().map((k) => [k, resto[k]]));
};

/**
 * Junta lo de este dispositivo con lo de la nube. Si un registro está en los dos, gana el de la nube.
 * Los que son iguales salvo el id (por ejemplo, el mismo Excel importado en el iPhone y en el ordenador) no se duplican.
 * Devuelve la lista unida y los ids que solo estaban aquí (hay que subirlos).
 */
export function juntar(locales, nube) {
  const ids = new Set(nube.map((r) => r.id));
  const huellas = new Set(nube.map(huella));
  const soloAqui = locales.filter((r) => !ids.has(r.id) && !huellas.has(huella(r)));
  return { registros: [...nube, ...soloAqui], subir: soloAqui.map((r) => r.id) };
}

/** Marca de tiempo de Firestore ({seconds, nanoseconds}) comparable. */
export const tsMayor = (a, b) => !b || a.seconds > b.seconds || (a.seconds === b.seconds && a.nanoseconds > b.nanoseconds);
