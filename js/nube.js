// Sincronización con la nube (Firebase: inicio de sesión + base de datos Firestore).
// La app sigue guardando todo en el dispositivo como siempre; esto copia los cambios a la nube
// y trae los de otros dispositivos. Firebase solo se descarga si se usa.
//
// En la nube:  usuarios/{uid}                → { ajustes, ajustesSrv }
//              usuarios/{uid}/registros/{id} → { d: registro, srv }  ó  { borrado: true, srv }
// `srv` es la hora del servidor; cada sincronización solo pide lo que ha cambiado desde la última.

import { firebaseConfig } from './nube-config.js';
import { diferencias, aplicarRemotos, ajustesParaNube, ajustesDesdeNube, juntar, limpio, idValido, tsMayor } from './sincro.js';

const VERSION_SDK = '12.3.0';
const sdkUrl = (m) => `https://www.gstatic.com/firebasejs/${VERSION_SDK}/firebase-${m}.js`;
const CADA = 5 * 60 * 1000; // con la app abierta, mira si hay cambios cada 5 minutos

let config = firebaseConfig;
export const disponible = () => !!config?.apiKey;

/* ---------- Estado que ve la pantalla ---------- */
let estado = { fase: 'off' };
const oyentes = new Set();
export const onCambio = (fn) => oyentes.add(fn);
export const getEstado = () => ({ ...estado, pendientes: ctx ? pendientes(ctx.perfil) : 0 });
function poner(e) {
  estado = { ...estado, ...e };
  oyentes.forEach((fn) => fn(getEstado()));
}

/* ---------- Lo que se recuerda en el dispositivo, por perfil ---------- */
const claveMeta = (p) => `controlador-jornada:nube:${p}`;
function leerMeta(p) {
  try {
    const m = JSON.parse(localStorage.getItem(claveMeta(p)) || '{}');
    return { pend: {}, ...m };
  } catch {
    return { pend: {} };
  }
}
function guardarMeta(p, m) {
  try {
    localStorage.setItem(claveMeta(p), JSON.stringify(m));
  } catch {}
}
const pendientes = (p) => {
  const m = leerMeta(p);
  return Object.keys(m.pend).length + (m.ajustesPend ? 1 : 0);
};
/** ¿Este perfil está unido a una cuenta? (sin cargar Firebase) */
export const vinculado = (p) => !!leerMeta(p).uid;

/* ---------- Firebase, cargado bajo demanda ---------- */
let sdk = null;
function cargarSdk() {
  sdk ||= Promise.all([import(sdkUrl('app')), import(sdkUrl('auth')), import(sdkUrl('firestore-lite'))])
    .then(([app, auth, fs]) => ({ app, auth, fs }))
    .catch((e) => {
      sdk = null;
      throw Object.assign(e, { code: 'sin-red' });
    });
  return sdk;
}

/** Solo para las pruebas: sustituye Firebase por una imitación en memoria. */
export function _usarSdk(falso) {
  sdk = Promise.resolve(falso);
  config = { apiKey: 'prueba' };
}

/**
 * ctx = conexión del perfil activo: { perfil, auth, db, A (módulo auth), fs (módulo firestore), user }.
 * Cada perfil usa su propia "app" de Firebase, así cada uno puede tener su propia cuenta.
 */
let ctx = null;
let h = null; // funciones de la app: obtener(), aplicar(estado), elegir(info), avisar(texto)
let quitarOyente = null;

export async function activar(perfil, hooks) {
  h = hooks;
  desactivar();
  if (!disponible()) return poner({ fase: 'off' });
  ctx = { perfil };
  const m = leerMeta(perfil);
  if (!m.uid) return poner({ fase: 'fuera', email: null, error: null });
  poner({ fase: 'conectando', email: m.email, ultima: m.ultimaSync || null, error: null });
  try {
    await conectar(ctx);
  } catch (e) {
    poner({ fase: 'error', error: mensajeError(e) });
  }
}

function desactivar() {
  quitarOyente?.();
  quitarOyente = null;
  clearTimeout(temporizador);
  ctx = null;
}

async function conectar(c) {
  if (c.auth) return;
  const { app, auth: A, fs } = await cargarSdk();
  if (ctx !== c) return;
  const nombre = `jornada-${c.perfil}`;
  const fa = app.getApps().find((x) => x.name === nombre) || app.initializeApp(config, nombre);
  let auth;
  try {
    auth = A.initializeAuth(fa, {
      persistence: [A.indexedDBLocalPersistence, A.browserLocalPersistence],
      popupRedirectResolver: A.browserPopupRedirectResolver, // hace falta para «Continuar con Google»
    });
  } catch {
    auth = A.getAuth(fa); // ya estaba creada (se ha vuelto a este perfil)
  }
  auth.languageCode = 'es';
  Object.assign(c, { auth, A, fs, db: fs.getFirestore(fa) });
  await new Promise((listo) => {
    quitarOyente = A.onAuthStateChanged(auth, (user) => {
      if (ctx !== c) return;
      c.user = user;
      if (user) sincronizar();
      else poner({ fase: 'fuera', email: null });
      listo();
    });
  });
}

/* ---------- Cuenta ---------- */

export async function entrar(email, clave, crear = false) {
  if (!ctx) throw new Error('sin perfil');
  await conectar(ctx);
  const fn = crear ? ctx.A.createUserWithEmailAndPassword : ctx.A.signInWithEmailAndPassword;
  await fn(ctx.auth, email.trim(), clave);
}

/** Entra con una cuenta de Google en una ventana aparte. Si es la primera vez, la cuenta se crea sola. */
export async function entrarConGoogle() {
  if (!ctx) throw new Error('sin perfil');
  await conectar(ctx);
  const proveedor = new ctx.A.GoogleAuthProvider();
  proveedor.setCustomParameters({ prompt: 'select_account' });
  await ctx.A.signInWithPopup(ctx.auth, proveedor);
}

/** La persona ha cerrado la ventana de Google sin elegir cuenta: no es un error que haya que enseñar. */
export const cancelado = (e) => ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'].includes(e?.code);

export async function recordarClave(email) {
  await conectar(ctx);
  await ctx.A.sendPasswordResetEmail(ctx.auth, email.trim());
}

/** Cierra la sesión. Los datos se quedan en este dispositivo, pero dejan de copiarse. */
export async function salir() {
  if (!ctx) return;
  await conectar(ctx);
  await ctx.A.signOut(ctx.auth);
  guardarMeta(ctx.perfil, { pend: {} });
  poner({ fase: 'fuera', email: null, ultima: null, error: null });
}

/** Al borrar un perfil: olvida su cuenta en este dispositivo (lo de la nube no se toca). */
export async function olvidar(perfil) {
  try {
    localStorage.removeItem(claveMeta(perfil));
  } catch {}
  if (!sdk) return;
  try {
    const { app, auth: A } = await sdk;
    const fa = app.getApps().find((x) => x.name === `jornada-${perfil}`);
    if (fa) {
      await A.signOut(A.getAuth(fa));
      await app.deleteApp(fa);
    }
  } catch {}
}

/* ---------- Cambios hechos en este dispositivo ---------- */

let temporizador;
function programar(ms = 1500) {
  clearTimeout(temporizador);
  temporizador = setTimeout(() => sincronizar(), ms);
}

/** La app llama a esto cada vez que guarda: apunta qué hay que subir. */
export function cambiosLocales(antes, despues) {
  if (!ctx) return;
  const m = leerMeta(ctx.perfil);
  if (!m.uid) return;
  const n = Date.now();
  const { cambiados, borrados } = diferencias(antes.registros, despues.registros);
  for (const id of [...cambiados, ...borrados]) if (idValido(id)) m.pend[id] = n;
  if (JSON.stringify(ajustesParaNube(antes.settings)) !== JSON.stringify(ajustesParaNube(despues.settings))) m.ajustesPend = n;
  guardarMeta(ctx.perfil, m);
  poner({});
  programar();
}

/* ---------- Sincronizar ---------- */

let enCurso = null;
let otraVez = false;

export function sincronizar() {
  const c = ctx;
  if (!c?.user) return Promise.resolve();
  if (enCurso) {
    otraVez = true;
    return enCurso;
  }
  enCurso = (async () => {
    poner({ fase: 'sincronizando', email: c.user.email, error: null });
    try {
      if (leerMeta(c.perfil).uid !== c.user.uid) {
        const seguir = await vincular(c);
        if (!seguir) return;
      }
      do {
        otraVez = false;
        await subir(c);
        await bajar(c);
      } while (otraVez && ctx === c);
      const m = leerMeta(c.perfil);
      m.ultimaSync = Date.now();
      guardarMeta(c.perfil, m);
      if (ctx === c) poner({ fase: 'listo', ultima: m.ultimaSync, error: null });
    } catch (e) {
      console.warn('Sincronización', e);
      if (ctx === c) poner({ fase: esSinRed(e) ? 'sinred' : 'error', error: mensajeError(e) });
    } finally {
      enCurso = null;
    }
  })();
  return enCurso;
}

const colRegistros = (c) => c.fs.collection(c.db, 'usuarios', c.user.uid, 'registros');
const docUsuario = (c) => c.fs.doc(c.db, 'usuarios', c.user.uid);
const ts = (t) => (t ? { seconds: t.seconds, nanoseconds: t.nanoseconds } : null);

async function subir(c) {
  const { fs } = c;
  const m = leerMeta(c.perfil);
  const ids = Object.keys(m.pend);
  if (!ids.length && !m.ajustesPend) return;
  const st = h.obtener();
  const porId = new Map(st.registros.map((r) => [r.id, r]));
  const col = colRegistros(c);
  // Firestore admite 500 escrituras por lote.
  for (let i = 0; i === 0 || i < ids.length; i += 400) {
    const trozo = ids.slice(i, i + 400);
    const conAjustes = i === 0 && !!m.ajustesPend;
    const lote = fs.writeBatch(c.db);
    for (const id of trozo) {
      const r = porId.get(id);
      lote.set(fs.doc(col, id), r ? { d: limpio(r), srv: fs.serverTimestamp() } : { borrado: true, srv: fs.serverTimestamp() });
    }
    if (conAjustes) lote.set(docUsuario(c), { ajustes: ajustesParaNube(st.settings), ajustesSrv: fs.serverTimestamp() }, { merge: true });
    await lote.commit();
    // Solo se dan por subidos los que no se han vuelto a cambiar mientras tanto.
    const m2 = leerMeta(c.perfil);
    for (const id of trozo) if (m2.pend[id] === m.pend[id]) delete m2.pend[id];
    if (conAjustes && m2.ajustesPend === m.ajustesPend) delete m2.ajustesPend;
    guardarMeta(c.perfil, m2);
  }
}

async function bajar(c) {
  const { fs } = c;
  const m = leerMeta(c.perfil);
  const col = colRegistros(c);
  const q = m.ultimo ? fs.query(col, fs.where('srv', '>', new fs.Timestamp(m.ultimo.seconds, m.ultimo.nanoseconds))) : col;
  const [snap, usu] = await Promise.all([fs.getDocs(q), fs.getDoc(docUsuario(c))]);
  if (ctx !== c) return;

  let ultimo = m.ultimo || null;
  const remotos = [];
  snap.forEach((d) => {
    const x = d.data();
    remotos.push({ id: d.id, borrado: !!x.borrado, d: x.d });
    if (x.srv && tsMayor(x.srv, ultimo)) ultimo = ts(x.srv);
  });

  const m2 = leerMeta(c.perfil); // los pendientes pueden haber cambiado durante la descarga
  let st = h.obtener();
  let cambiado = false;
  if (remotos.length) {
    const r = aplicarRemotos(st.registros, remotos, m2.pend);
    if (r.cambiado) {
      st = { ...st, registros: r.registros };
      cambiado = true;
    }
  }
  const u = usu.exists() ? usu.data() : null;
  if (u?.ajustes && u.ajustesSrv && tsMayor(u.ajustesSrv, m2.ajustesVisto) && !m2.ajustesPend) {
    const s = ajustesDesdeNube(st.settings, u.ajustes);
    if (JSON.stringify(s) !== JSON.stringify(st.settings)) {
      st = { ...st, settings: s };
      cambiado = true;
    }
    m2.ajustesVisto = ts(u.ajustesSrv);
  }
  m2.ultimo = ultimo;
  guardarMeta(c.perfil, m2);
  if (cambiado) h.aplicar(st);
}

/**
 * Primera vez que este perfil entra en una cuenta: decide cómo juntar lo que hay aquí con lo de la nube.
 * Devuelve false si la persona ha cancelado.
 */
async function vincular(c) {
  const { fs, user } = c;
  const [snap, usu] = await Promise.all([fs.getDocs(colRegistros(c)), fs.getDoc(docUsuario(c))]);
  if (ctx !== c) return false;
  let ultimo = null;
  const nube = [];
  snap.forEach((d) => {
    const x = d.data();
    if (x.srv && tsMayor(x.srv, ultimo)) ultimo = ts(x.srv);
    if (!x.borrado && x.d) nube.push({ ...x.d, id: d.id });
  });
  const u = usu.exists() ? usu.data() : null;
  const m = { uid: user.uid, email: user.email, pend: {}, ultimo, ajustesVisto: ts(u?.ajustesSrv) };
  const n = Date.now();
  const conAjustesNube = (st) => (u?.ajustes ? ajustesDesdeNube(st.settings, u.ajustes) : st.settings);
  let st = h.obtener();
  let nuevo = null;

  if (!nube.length && !u?.ajustes) {
    // Cuenta nueva: se sube todo lo de este dispositivo.
    for (const r of st.registros) if (idValido(r.id)) m.pend[r.id] = n;
    m.ajustesPend = n;
  } else if (!st.registros.length) {
    // Dispositivo vacío: se trae todo de la nube.
    nuevo = { ...st, registros: nube, settings: conAjustesNube(st) };
  } else {
    const opcion = await h.elegir({ aqui: st.registros.length, nube: nube.length, email: user.email });
    if (ctx !== c) return false;
    if (!opcion) {
      await c.A.signOut(c.auth);
      return false;
    }
    st = h.obtener();
    if (opcion === 'nube') {
      nuevo = { ...st, registros: nube, settings: conAjustesNube(st) };
    } else {
      const j = juntar(st.registros, nube);
      for (const id of j.subir) if (idValido(id)) m.pend[id] = n;
      nuevo = { ...st, registros: j.registros, settings: conAjustesNube(st) };
      if (!u?.ajustes) m.ajustesPend = n;
    }
  }
  guardarMeta(c.perfil, m);
  if (nuevo) h.aplicar(nuevo);
  h.avisar?.(`Conectado a la nube como ${user.email}`);
  return true;
}

/* ---------- Cuándo sincronizar ---------- */
if (typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sincronizar();
  });
  addEventListener('online', () => sincronizar());
  setInterval(() => {
    if (document.visibilityState === 'visible') sincronizar();
  }, CADA);
}

/* ---------- Mensajes de error en cristiano ---------- */
const esSinRed = (e) => ['sin-red', 'unavailable', 'auth/network-request-failed', 'deadline-exceeded'].includes(e?.code) || navigator.onLine === false;

export function mensajeError(e) {
  const c = e?.code || '';
  if (esSinRed(e)) return 'Sin conexión. Los cambios se subirán cuando vuelva la cobertura.';
  return ({
    'auth/invalid-credential': 'El email o la contraseña no son correctos.',
    'auth/wrong-password': 'La contraseña no es correcta.',
    'auth/user-not-found': 'No hay ninguna cuenta con ese email.',
    'auth/invalid-email': 'Ese email no parece válido.',
    'auth/missing-password': 'Escribe la contraseña.',
    'auth/email-already-in-use': 'Ya hay una cuenta con ese email. Pulsa «Entrar».',
    'auth/weak-password': 'La contraseña tiene que tener al menos 6 caracteres.',
    'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos y vuelve a probar.',
    'auth/user-disabled': 'Esta cuenta está desactivada.',
    'auth/operation-not-allowed': 'El inicio de sesión con email no está activado en Firebase.',
    'auth/popup-blocked': 'El navegador no ha dejado abrir la ventana de Google. Vuelve a pulsar el botón.',
    'auth/unauthorized-domain': 'Esta dirección de la app no está autorizada en Firebase para entrar con Google.',
    'auth/account-exists-with-different-credential': 'Ese email ya tiene cuenta con contraseña. Entra con el email y la contraseña.',
    'auth/web-storage-unsupported': 'Este navegador no deja entrar con Google (modo privado o cookies bloqueadas). Usa el email y la contraseña.',
    'permission-denied': 'La nube no deja guardar: revisa las reglas de Firestore.',
    'resource-exhausted': 'Se ha llegado al límite gratuito de hoy. Mañana volverá a sincronizar.',
    'not-found': 'No se encuentra la base de datos en Firebase.',
  })[c] || 'No se ha podido sincronizar. Se volverá a intentar.';
}
