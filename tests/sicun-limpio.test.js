'use strict';
/* sicunLimpio / sicunDiario / sicunPublicar de admin.html con datos simulados. Uso: node tests/sicun-limpio.test.js */
const fs = require('fs'), vm = require('vm');
const html = fs.readFileSync('admin.html', 'utf8');
let fallos = 0;
const ok = (n, c, d) => { if (!c) fallos++; console.log((c ? '✓ ' : '✗ ') + n + (c ? '' : ': ' + JSON.stringify(d))); };
const plano = x => JSON.parse(JSON.stringify(x));
// Extrae el bloque desde sicunNum hasta el final de sicunPublicar.
const ini = html.indexOf('function sicunNum('), fin = html.indexOf('window.sicunGuardar=');
const codigo = html.slice(ini, fin);

const escrituras = []; let resumenPrevio = null;
const ctx = vm.createContext({
  CR: 'admin', SICUN: { sig: null, sigDia: null }, console: { warn() {} }, document: { getElementById: () => null },
  Intl, Date, db: {}, serverTimestamp: () => 'TS',
  doc: (db, c, id) => ({ id }),
  getDoc: async () => ({ exists: () => !!resumenPrevio, data: () => resumenPrevio }),
  writeBatch: () => { const ops = []; return { set: (r, d) => ops.push([r.id, d]), commit: async () => { escrituras.push(ops); } }; }
});
vm.runInContext(codigo, ctx);
const run = c => plano(vm.runInContext(c, ctx));

const pol = (extra) => Object.assign({ poligono: '1', leido: 'x', distrito: 'LOS OLIVOS', total: { filas: 10, rev: 4, ap: 1, na: 1, oc: 0 }, validadores: [{ nombre: 'VAL_CRC', filas: 10, rev: 4, ap: 1, na: 1, oc: 0 }], doc: 'https://docs/x' }, extra || {});
const tec = [{ nombre: 'CARLOS-ERIKA', hojas: 2, filas: 6, rev: 3 }, { nombre: 'SIN ASIGNAR', hojas: 1, filas: 4, rev: 1 }];
const act = [{ nombre: 'Fernanda', ultima: '2026-12-16T23:33:00.000Z', dias7: 2, activo: true }];

ctx.__a = [pol({ tecnicos: tec, actividad: act })];
let l = run('sicunLimpio(__a)');
ok('conserva tecnicos y actividad', JSON.stringify(l[0].tecnicos) === JSON.stringify(tec) && JSON.stringify(l[0].actividad) === JSON.stringify(act), l[0]);
ok('no deja pasar el link al Word', !('doc' in l[0]));
ctx.__a = [pol()];
l = run('sicunLimpio(__a)');
ok('resumen antiguo sin los campos nuevos: no los inventa', !('tecnicos' in l[0]) && !('actividad' in l[0]), l[0]);
ctx.__a = [pol({ tecnicos: [{ nombre: 'X'.repeat(500), hojas: -3, filas: '12', rev: 'abc' }, null, { nombre: '' }, { nombre: 'A', hojas: 1e12, filas: 1e12 }],
  actividad: [{ nombre: 'Y'.repeat(300), ultima: 'no es fecha', dias7: 99, activo: 0 }, { nombre: 'Z', ultima: '<script>', dias7: 'x' }, { nombre: 'W', ultima: '2026-12-16T18:33:00-05:00', dias7: 3 }] })];
l = run('sicunLimpio(__a)')[0];
ok('tecnicos: largos y tipos validados', l.tecnicos[0].nombre.length === 60 && l.tecnicos[0].hojas === 0 && l.tecnicos[0].filas === 12 && l.tecnicos[0].rev === 0 && l.tecnicos.length === 2 && l.tecnicos[1].filas === 10000000 && l.tecnicos[1].hojas === 1000, l.tecnicos);
ok('actividad: fecha inválida -> vacío, dias7 acotado, activo booleano', l.actividad[0].ultima === '' && l.actividad[0].dias7 === 7 && l.actividad[0].activo === true && l.actividad[1].ultima === '' && l.actividad[1].dias7 === 0 && l.actividad[2].ultima === '2026-12-16T18:33:00-05:00', l.actividad);
ctx.__a = [pol({ tecnicos: new Array(500).fill({ nombre: 'T' }), actividad: 'texto' })];
l = run('sicunLimpio(__a)')[0];
ok('máximo 60 técnicos; actividad que no es lista se omite', l.tecnicos.length === 60 && !('actividad' in l), l);
ok('entrada que no es lista -> []', run('sicunLimpio(null)').length === 0 && run('sicunLimpio({})').length === 0);

ctx.__b = run('sicunLimpio([{poligono:"1",total:{filas:5,rev:2},tecnicos:[{nombre:"A",hojas:2,filas:5,rev:2}],actividad:[{nombre:"P",ultima:"2026-12-16T10:00:00Z",dias7:1,activo:true}]}])');
const d = run('sicunDiario(__b)')[0];
ok('foto diaria: tecnicos {nombre,filas,rev} y sin actividad', JSON.stringify(d.tecnicos) === '[{"nombre":"A","filas":5,"rev":2}]' && !('actividad' in d), d);

/* publicar: cambio solo de actividad -> resumen sí, foto diaria no */
(async () => {
  const P = a => { ctx.__p = a; return vm.runInContext('sicunPublicar("g",__p)', ctx); };
  const base = pol({ tecnicos: tec, actividad: act });
  await P([base]);
  ok('primera publicación: resumen y foto diaria', escrituras.length === 1 && escrituras[0].length === 2 && /^dia_\d{4}-\d{2}-\d{2}$/.test(escrituras[0][1][0]), escrituras);
  await P([base]);
  ok('sin cambios: no escribe', escrituras.length === 1);
  await P([pol({ tecnicos: tec, actividad: [{ nombre: 'Fernanda', ultima: '2026-12-17T01:00:00.000Z', dias7: 3, activo: true }] })]);
  ok('cambio solo de actividad: actualiza el resumen y NO la foto diaria', escrituras.length === 2 && escrituras[1].length === 1 && escrituras[1][0][0] === 'resumen', escrituras[1]);
  await P([pol({ leido: 'otra hora', tecnicos: tec, actividad: act })]);
  ok('cambio solo de "leido": tampoco toca la foto diaria', escrituras.length === 3 && escrituras[2].length === 1);
  await P([pol({ total: { filas: 10, rev: 5, ap: 1, na: 1, oc: 0 }, tecnicos: [{ nombre: 'CARLOS-ERIKA', hojas: 2, filas: 6, rev: 4 }, tec[1]], actividad: act })]);
  ok('cambio de avance: resumen y foto diaria', escrituras.length === 4 && escrituras[3].length === 2 && escrituras[3][1][1].poligonos[0].tecnicos[0].rev === 4, escrituras[3]);
  // Sesión nueva con resumen ya guardado: compara contra el resumen y no reescribe lo mismo
  ctx.SICUN.sig = null; ctx.SICUN.sigDia = null; resumenPrevio = escrituras[3][0][1];
  const n = escrituras.length;
  await P(ctx.__p);
  ok('sesión nueva con el mismo resumen: no escribe', escrituras.length === n);
  console.log(fallos ? '\n' + fallos + ' fallo(s)' : '\nTodo OK');
  process.exit(fallos ? 1 : 0);
})();
