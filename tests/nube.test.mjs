// Prueba la sincronización entre dos "dispositivos" con una imitación de Firebase en memoria.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firebaseFalso } from './firebase-falso.mjs';
import { diferencias, aplicarRemotos, juntar, ajustesParaNube, ajustesDesdeNube } from '../js/sincro.js';

test('diferencias detecta cambios y borrados', () => {
  const a = [{ id: '1', x: 1 }, { id: '2', x: 2 }];
  const b = [{ id: '1', x: 9 }, { id: '3', x: 3 }];
  assert.deepEqual(diferencias(a, b), { cambiados: ['1', '3'], borrados: ['2'] });
});

test('lo que llega de la nube no pisa un cambio local sin subir', () => {
  const locales = [{ id: '1', v: 'local' }, { id: '2', v: 'b' }];
  const r = aplicarRemotos(locales, [{ id: '1', d: { v: 'nube' } }, { id: '2', borrado: true }, { id: '3', d: { v: 'nuevo' } }], { 1: 123 });
  assert.deepEqual(r.registros, [{ id: '1', v: 'local' }, { id: '3', v: 'nuevo' }]);
  assert.equal(r.cambiado, true);
});

test('juntar no duplica el mismo día importado en dos dispositivos', () => {
  const nube = [{ id: 'a', kind: 'jornada', fecha: '2026-11-02', inicio: '08:00', fin: '18:00', creado: 0, origen: 'excel' }];
  const aqui = [
    { id: 'b', kind: 'jornada', fecha: '2026-11-02', inicio: '08:00', fin: '18:00', creado: 0, origen: 'excel' },
    { id: 'c', kind: 'libre', fecha: '2026-11-03', horas: 8 },
  ];
  const j = juntar(aqui, nube);
  assert.deepEqual(j.registros.map((r) => r.id), ['a', 'c']);
  assert.deepEqual(j.subir, ['c']);
});

test('el tema y el tamaño de letra no viajan a la nube', () => {
  assert.deepEqual(ajustesParaNube({ tema: 'oscuro', tamanoLetra: 'grande', horasDiaLibre: 8, x: undefined }), { horasDiaLibre: 8 });
  assert.deepEqual(ajustesDesdeNube({ tema: 'claro', horasDiaLibre: 8 }, { horasDiaLibre: 7, tema: 'oscuro' }), { tema: 'claro', horasDiaLibre: 7 });
});

// Entorno mínimo de navegador para nube.js.
function localStorageFalso() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
globalThis.document = { visibilityState: 'hidden', addEventListener() {} };
globalThis.addEventListener = () => {};
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

/** Un dispositivo = su propio almacenamiento y su propia copia del módulo de la nube. */
async function dispositivo(fb, n, registros = []) {
  const ls = localStorageFalso();
  globalThis.localStorage = ls;
  const nube = await import(`../js/nube.js?d=${n}`);
  nube._usarSdk(fb.sdk);
  const d = {
    ls, nube,
    state: { settings: { horasDiaLibre: 8, tema: 'auto', tipos: [] }, registros },
    eleccion: 'nube',
    usar() { globalThis.localStorage = ls; },
    guardar(nuevo) {
      this.usar();
      const antes = structuredClone(this.state);
      this.state = nuevo;
      nube.cambiosLocales(antes, nuevo);
    },
    async sync() { this.usar(); await nube.sincronizar(); },
  };
  const hooks = { obtener: () => d.state, aplicar: (s) => (d.state = s), elegir: async () => d.eleccion, avisar() {} };
  return { d, hooks };
}

test('dos dispositivos con la misma cuenta acaban con las mismas horas', async () => {
  const fb = firebaseFalso();
  const espera = () => new Promise((r) => setTimeout(r, 5));

  const { d: iphone, hooks: hi } = await dispositivo(fb, 1, [{ id: 'j1', kind: 'jornada', fecha: '2026-11-02', inicio: '08:00', fin: '18:00' }]);
  iphone.usar();
  await iphone.nube.activar('principal', hi);
  await iphone.nube.entrar('a@b.es', 'secreta', true);
  await espera();
  await iphone.sync();
  assert.ok(fb.docs.has('usuarios/u0/registros/j1'), 'la jornada del iPhone sube a la nube');

  const { d: mac, hooks: hm } = await dispositivo(fb, 2);
  mac.usar();
  await mac.nube.activar('principal', hm);
  await mac.nube.entrar('a@b.es', 'secreta');
  await espera();
  await mac.sync();
  assert.deepEqual(mac.state.registros.map((r) => r.id), ['j1'], 'el ordenador recibe la jornada');

  // Cambio en el ordenador → llega al iPhone. Borrado en el iPhone → desaparece del ordenador.
  mac.guardar({ ...mac.state, registros: [...mac.state.registros, { id: 'l1', kind: 'libre', fecha: '2026-11-05', horas: 8 }] });
  await mac.sync();
  await iphone.sync();
  assert.deepEqual(iphone.state.registros.map((r) => r.id).sort(), ['j1', 'l1']);

  iphone.guardar({ ...iphone.state, registros: iphone.state.registros.filter((r) => r.id !== 'j1') });
  await iphone.sync();
  await mac.sync();
  assert.deepEqual(mac.state.registros.map((r) => r.id), ['l1']);

  // Sin cobertura el cambio se queda pendiente y se sube después.
  fb.setRed(false);
  mac.guardar({ ...mac.state, settings: { ...mac.state.settings, horasDiaLibre: 7, tema: 'oscuro' } });
  await mac.sync();
  mac.usar();
  assert.equal(mac.nube.getEstado().fase, 'sinred');
  assert.equal(mac.nube.getEstado().pendientes, 1);
  fb.setRed(true);
  await mac.sync();
  await iphone.sync();
  assert.equal(iphone.state.settings.horasDiaLibre, 7, 'el ajuste llega al otro dispositivo');
  assert.equal(iphone.state.settings.tema, 'auto', 'pero el tema es de cada dispositivo');
});

test('entrar con Google crea la cuenta y sube lo que hay en el dispositivo', async () => {
  const fb = firebaseFalso();
  const { d, hooks } = await dispositivo(fb, 'g1', [{ id: 'j9', kind: 'jornada', fecha: '2026-12-01', inicio: '08:00', fin: '18:00' }]);
  d.usar();
  await d.nube.activar('principal', hooks);
  await d.nube.entrarConGoogle();
  await new Promise((r) => setTimeout(r, 5));
  await d.sync();
  assert.ok(fb.docs.has('usuarios/u0/registros/j9'));
  assert.equal(d.nube.getEstado().email, 'google@gmail.com');
});

test('cerrar la ventana de Google no se trata como un error', () => {
  return import('../js/nube.js?d=g2').then((nube) => {
    assert.equal(nube.cancelado({ code: 'auth/popup-closed-by-user' }), true);
    assert.equal(nube.cancelado({ code: 'auth/popup-blocked' }), false);
  });
});
