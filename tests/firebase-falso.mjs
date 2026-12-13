// Imitación de Firebase en memoria, para probar la sincronización sin conexión ni cuenta real.
export function firebaseFalso() {
  const docs = new Map(); // ruta → datos
  let reloj = 0;
  const usuarios = new Map(); // email → { uid, clave }
  let red = true;
  class Timestamp {
    constructor(seconds, nanoseconds) { Object.assign(this, { seconds, nanoseconds }); }
    valueOf() { return this.seconds * 1e9 + this.nanoseconds; }
  }
  const SRV = Symbol('srv');
  const comprobarRed = () => { if (!red) throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
  const fs = {
    Timestamp,
    getFirestore: () => ({}),
    collection: (_db, ...p) => ({ ruta: p.join('/') }),
    doc: (base, ...p) => ({ ruta: (base.ruta ? [base.ruta, ...p] : p).join('/') }),
    where: (campo, op, valor) => ({ campo, op, valor }),
    query: (col, w) => ({ ...col, w }),
    serverTimestamp: () => SRV,
    async getDocs(q) {
      comprobarRed();
      const out = [];
      for (const [ruta, datos] of docs) {
        const resto = ruta.slice(q.ruta.length + 1);
        if (!ruta.startsWith(q.ruta + '/') || resto.includes('/')) continue;
        if (q.w && !(datos.srv.valueOf() > q.w.valor.valueOf())) continue;
        out.push({ id: resto, data: () => structuredClone(datos) });
      }
      return { forEach: (fn) => out.forEach(fn), size: out.length };
    },
    async getDoc(d) {
      comprobarRed();
      const datos = docs.get(d.ruta);
      return { exists: () => !!datos, data: () => structuredClone(datos) };
    },
    writeBatch() {
      const ops = [];
      return {
        set: (d, datos, opt) => ops.push([d.ruta, datos, opt]),
        async commit() {
          comprobarRed();
          const t = new Timestamp(1000 + ++reloj, 500);
          for (const [ruta, datos, opt] of ops) {
            const v = Object.fromEntries(Object.entries(datos).map(([k, x]) => [k, x === SRV ? new Timestamp(t.seconds, t.nanoseconds) : structuredClone(x)]));
            docs.set(ruta, opt?.merge ? { ...(docs.get(ruta) || {}), ...v } : v);
          }
        },
      };
    },
  };
  const app = { getApps: () => [], initializeApp: (_c, name) => ({ name }), deleteApp: async () => {} };
  const auth = {
    indexedDBLocalPersistence: {}, browserLocalPersistence: {},
    initializeAuth: () => ({ user: null, oyentes: [] }),
    getAuth: () => ({ user: null, oyentes: [] }),
    onAuthStateChanged(a, fn) { a.oyentes.push(fn); queueMicrotask(() => fn(a.user)); return () => {}; },
    async createUserWithEmailAndPassword(a, email, clave) {
      if (usuarios.has(email)) throw Object.assign(new Error(), { code: 'auth/email-already-in-use' });
      usuarios.set(email, { uid: 'u' + usuarios.size, clave });
      return auth.signInWithEmailAndPassword(a, email, clave);
    },
    async signInWithEmailAndPassword(a, email, clave) {
      const u = usuarios.get(email);
      if (!u || u.clave !== clave) throw Object.assign(new Error(), { code: 'auth/invalid-credential' });
      a.user = { uid: u.uid, email };
      a.oyentes.forEach((fn) => fn(a.user));
    },
    async signOut(a) { a.user = null; a.oyentes.forEach((fn) => fn(null)); },
    async sendPasswordResetEmail() {},
    browserPopupRedirectResolver: {},
    GoogleAuthProvider: class { setCustomParameters() {} },
    async signInWithPopup(a) {
      if (!red) throw Object.assign(new Error(), { code: 'auth/popup-closed-by-user' });
      const email = 'google@gmail.com';
      if (!usuarios.has(email)) usuarios.set(email, { uid: 'u' + usuarios.size, clave: null });
      a.user = { uid: usuarios.get(email).uid, email };
      a.oyentes.forEach((fn) => fn(a.user));
    },
  };
  return { sdk: { app, auth, fs }, docs, setRed: (v) => (red = v) };
}
