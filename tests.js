/* ---------------------------------------------------------------------------
   Pruebas de regresión — Mi Asistente Contable

   Congela los casos reales que se corrigieron a mano, para que un cambio futuro
   no vuelva a romperlos. Cada caso lleva el hallazgo que lo originó.

   Correr:   node tests.js
   Requiere: npm i xlsx   (y los archivos de datos, si se quieren las pruebas E2E)
--------------------------------------------------------------------------- */
const fs = require("fs");
const path = require("path");

/* --- carga del script de la app en un entorno mínimo de navegador --- */
const XLSX = require("xlsx");
global.XLSX = XLSX;
global.alert = () => {};
global.navigator = { clipboard: { writeText: () => Promise.resolve() } };
const LS = {};
global.localStorage = { getItem: k => (LS[k] === undefined ? null : LS[k]), setItem: (k, v) => { LS[k] = String(v); } };
const store = {};
function mkEl(id) {
  return { _html: "", id, set innerHTML(v) { this._html = v; }, get innerHTML() { return this._html; },
    set onclick(v) {}, get onclick() { return null; }, appendChild() {}, style: {},
    classList: { add() {}, remove() {} }, addEventListener() {}, querySelectorAll: () => [],
    textContent: "", value: "", getAttribute() { return null; } };
}
global.document = { getElementById: id => (store[id] = store[id] || mkEl(id)), querySelectorAll: () => [],
  createElement: () => mkEl(), body: { appendChild() {} } };
global.app = mkEl("app");
global.window = global;

const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/)[1].replace(/render\(\);\s*$/, "");
eval.call(global, script);

/* --- mini framework --- */
let ok = 0, fail = 0;
const fails = [];
function test(nombre, fn) {
  try { fn(); ok++; console.log("  \u2713 " + nombre); }
  catch (e) { fail++; fails.push(nombre + " → " + e.message); console.log("  \u2717 " + nombre + "\n      " + e.message); }
}
function eq(a, b, msg) {
  const A = typeof a === "number" ? Math.round(a * 100) / 100 : a;
  const B = typeof b === "number" ? Math.round(b * 100) / 100 : b;
  if (A !== B) throw new Error((msg ? msg + ": " : "") + "esperaba " + B + ", obtuvo " + A);
}
function cerca(a, b, msg, tol) {
  if (Math.abs(a - b) > (tol || 0.02)) throw new Error((msg ? msg + ": " : "") + "esperaba ~" + b + ", obtuvo " + a);
}
function grupo(n) { console.log("\n" + n); }
// Pruebas con promesas: se encadenan y el resumen espera a que terminen todas.
let asincronas = Promise.resolve();
function testAsync(nombre, fn) {
  asincronas = asincronas.then(fn).then(
    () => { ok++; console.log("  \u2713 " + nombre); },
    e => { fail++; fails.push(nombre + " → " + e.message); console.log("  \u2717 " + nombre + "\n      " + e.message); });
}

/* =========================================================================
   1. PARSEO DE MONTOS Y LÍNEAS
   ========================================================================= */
grupo("Parseo de montos y líneas de detalle");

// Hallazgo: money("20,00") devolvía 2000 — la coma decimal se tomaba como separador de miles.
test('money: coma decimal "20,00" = 20.00', () => eq(money("20,00"), 20));
test('money: coma decimal "1,00" = 1.00', () => eq(money("1,00"), 1));
test('money: coma de miles "1,234.56" se conserva', () => eq(money("1,234.56"), 1234.56));
test('money: "1,234" sigue siendo mil doscientos treinta y cuatro', () => eq(money("1,234"), 1234));
test('money: paréntesis = negativo', () => eq(money("(150.00)"), -150));
test('money: prefijo B/', () => eq(money("B/ 1,000.00"), 1000));

// Hallazgo: "YENIFER MUÑOZ :20.00" devolvía monto 0 (la regex exigía espacio antes del número).
test('partirLineaRet: ":" pegado al monto', () => eq(partirLineaRet("YENIFER MUÑOZ :20.00").monto, 20));
test('partirLineaRet: ":" con espacio', () => eq(partirLineaRet("ANA FUENTES: 10.00").monto, 10));
test('partirLineaRet: el ":" no queda en el nombre', () => eq(partirLineaRet("ANA FUENTES: 10.00").texto, "ANA FUENTES"));
test('partirLineaRet: monto en el medio + acreedor al final', () => {
  const p = partirLineaRet("AMABELIS ATENCIO 7.00 CASA FUNERALES VIDA PANAMA");
  eq(p.monto, 7); eq(p.texto, "AMABELIS ATENCIO");
});
// Hallazgo: el guion es digitación, NO un negativo; el signo lo da la columna Débito/Crédito.
test("partirLineaRet: el guion no es signo negativo", () => eq(partirLineaRet("Esther Villarreal -12.50").monto, 12.5));

/* =========================================================================
   2. NOMBRES DE EMPLEADO
   ========================================================================= */
grupo("Nombres de empleado");

test("empleadoRet: limpia puntuación de borde", () => eq(empleadoRet("ARACELYS GAITAN: 85.67"), "ARACELYS GAITAN"));
test("empleadoRet: quita el concepto líder", () => eq(empleadoRet("DESC DE SON IMPORT AMABELIS: 10.00"), "AMABELIS"));
// Regla de negocio confirmada por Diba: es la misma persona (nombre compuesto).
test("alias: Omaira Villarreal = Esther Villarreal", () => eq(empleadoRet("OMAIRA VILLARREAL 12.50"), "ESTHER VILLARREAL"));
test("typos de 1 letra se fusionan solos", () => eq(mismoNombreRet("HAYLEEN FUENTES", "HAYLLEEN FUENTES"), true));
test("nombres de pila distintos NO se fusionan solos", () => eq(mismoNombreRet("ESTHER VILLARREAL", "OMAIRA VILLARREAL"), false));

/* =========================================================================
   3. CLASIFICACIÓN POR DESTINO
   ========================================================================= */
grupo("Clasificación por destino");

// Regla de negocio: la razón social cambió pero es el mismo acreedor.
["Refresquería", "Shopping Market", "Shopping Refresquería", "Maryan Safi", "Mayi"].forEach(n =>
  test('destinoRet("' + n + '") = Refresquería', () => eq(destinoRet(n), "Refresquería")));
test("destinoRet: St. Georges es banco", () => eq(destinoRet("ST. GEORGES BANK"), "Banco / Préstamo"));
test("destinoRet: ahorro navideño es cooperativa", () => eq(destinoRet("AHORRO NAVIDEÑO ECASESO"), "Cooperativa / Ahorro"));

/* =========================================================================
   4. FORMATO DE CIFRAS Y ESCAPE
   ========================================================================= */
grupo("Formato y seguridad");

test("fmt: separador de miles", () => eq(fmt(1000), "1,000.00"));
test("fmt: millones", () => eq(fmt(1234567.891), "1,234,567.89"));
test("fmt: negativo", () => eq(fmt(-153.2), "-153.20"));
test("fmt: cero", () => eq(fmt(0), "0.00"));
// Hallazgo: el acreedor del Excel se inyectaba como HTML vivo.
test("esc: neutraliza etiquetas HTML", () => eq(esc('<svg onload=alert(1)>'), "&lt;svg onload=alert(1)&gt;"));
test("esc: comillas", () => eq(esc('a"b'), "a&quot;b"));

/* =========================================================================
   5. NETEO — casos sintéticos
   ========================================================================= */
grupo("Neteo (casos sintéticos)");

function mov(o) {
  return Object.assign({ fecha: "2026-01-01", ref: "", fuente: "MAN-ENTRY", desc: "", acr: "", deb: 0, cred: 0, subs: [] }, o);
}

test("invariante: pendiente = descontado + saldo inicial − pagado", () => {
  const movs = [
    mov({ fecha: "2026-01-11", ref: "ME-1", desc: "DESCUENTO DE BANCO", cred: 100, subs: ["JUAN PEREZ 60.00", "MARIA LOPEZ 40.00"] }),
    mov({ fecha: "2026-02-05", ref: "PAY-1", fuente: "AP-PAY", desc: "BANCO NACIONAL - Pago: PAY-1 - PAGO JUAN PEREZ", acr: "BANCO NACIONAL", deb: 60 })
  ];
  const net = netearRetenciones(movs, [{ fecha: "", concepto: "Banco", monto: 25 }]);
  const d = net.porDestino["Banco / Préstamo"];
  cerca(d.desc + d.saldoIni - d.pago, 65, "pendiente del destino");
  const det = net.detalle["Banco / Préstamo"];
  const pend = det.pendientes.reduce((a, b) => a + b.monto, 0);
  const sin = det.pagosSinDesc.reduce((a, b) => a + b.monto, 0);
  cerca(pend - sin, 65, "detalle vs cabecera");
});

test("transacciones anuladas (ABORTED) se excluyen junto con su contrapartida", () => {
  const rows = [
    ["Balance Inicial (2026-01-01):", "B/ 0.00"],
    ["Account", "Fecha", "Referencia", "Ref. Sec", "Fuente", "Descripción", "Guardado Por", "Centro de Costos", "", "", "", "Acreedor", "", "Débito", "Crédito"],
    ["[2.3.1.4] X", "2026-01-10", "PAY-9", 1, "AP-PAY", "PROVEEDOR - Pago: PAY-9 - ALGO", "", "", "", "", "", "", "", "B/ 0.00", "B/ 50.00"],
    ["[2.3.1.4] X", "2026-01-10", "PAY-9", 1, "AP-PAY", "ABORTED PROVEEDOR - Pago: PAY-9 - ALGO", "", "", "", "", "", "", "", "B/ 50.00", "B/ 0.00"]
  ];
  const p = parseRetenciones(rows);
  eq(p.movs.length, 0, "movimientos vivos");
  eq(p.anuladas.n, 2, "filas anuladas contadas");
  cerca(p.anuladas.cred, 50, "crédito anulado");
});

test("saldo inicial del Paso 0 se netea como apertura", () => {
  const movs = [mov({ fecha: "2026-02-05", ref: "PAY-1", fuente: "AP-PAY", desc: "SON IMPORT - Pago", acr: "SON IMPORT,S.A.", deb: 30 })];
  const net = netearRetenciones(movs, [{ fecha: "", concepto: "Son Import", monto: 100 }]);
  const d = net.porDestino["Son Import"];
  cerca(d.saldoIni, 100, "apertura registrada");
  cerca(d.desc + d.saldoIni - d.pago, 70, "queda debiendo 70");
});

test("cuadre: detecta una fila perdida", () => {
  const parsed = { saldoInicial: 0, movs: [mov({ cred: 100 })], anuladas: { n: 0, deb: 0, cred: 0 },
    declarado: { debitos: 0, creditos: 150, balanceFinal: 150 } };
  const net = netearRetenciones(parsed.movs, []);
  const c = cuadreRetenciones(parsed, net);
  eq(c.ok, false, "debe fallar");
});

test("cuadre: detecta comprobantes duplicados", () => {
  const m1 = mov({ ref: "PAY-1", fuente: "AP-PAY", desc: "X - Pago", acr: "SON IMPORT,S.A.", deb: 50 });
  const parsed = { saldoInicial: 0, movs: [m1, Object.assign({}, m1)], anuladas: { n: 0, deb: 0, cred: 0 }, declarado: {} };
  const c = cuadreRetenciones(parsed, netearRetenciones(parsed.movs, []));
  eq(c.duplicados.length, 1, "duplicados detectados");
  eq(c.ok, false, "no debe cuadrar");
});

test("archivo sin movimientos no rompe", () => {
  const net = netearRetenciones([], []);
  eq(Object.keys(net.porDestino).length, 0);
});

/* =========================================================================
   5b. MÓDULO 1 — efectivo del día consolidado por el banco
   ========================================================================= */
grupo("Módulo 1 — conciliación banco vs diario");

test("esDepositoEfectivo distingue efectivo de tarjeta/ACH", () => {
  eq(esDepositoEfectivo("DEPOSITO BRINKS DEL 09/6/2026"), true);
  eq(esDepositoEfectivo("DEPOSITO DEL 09/6/2026"), true);
  eq(esDepositoEfectivo("DEPOSITO POR TARJETA CLAVE STG DEL 09/6/2026"), false);
  eq(esDepositoEfectivo("DEPOSITO POR TARJETA VISA STG DEL 09/06/2026"), false);
  eq(esDepositoEfectivo("DEPOSITO ACH"), false);
  eq(esDepositoEfectivo("AJUSTE DE RETENCION MAYO 0.20"), false);
});

// Hallazgo: el banco acreditó 398.35 el 12-jun por el Brinks (395.00) + la ventanilla (3.35) del 09-jun,
// que el diario registra separados. El emparejamiento por monto los cruzaba y dejaba el 3.35 huérfano.
test("Brinks + ventanilla del mismo día se emparejan con un solo crédito consolidado", () => {
  const diario = [
    { fecha: "2026-06-09", debito: 395.00, credito: 0, descripcion: "DEPOSITO BRINKS DEL 09/6/2026", fila: 1 },
    { fecha: "2026-06-09", debito: 3.35,   credito: 0, descripcion: "DEPOSITO DEL 09/6/2026",        fila: 2 }
  ];
  const estado = [{ fecha: "2026-06-12", debito: 0, credito: 398.35, descripcion: "Descripción", fila: 138 }];
  const c = conciliarBancoEstado(diario, estado, 3, 0.01, null);
  eq(c.faltanEnBanco.length, 0, "partidas del diario sin emparejar");
  eq(c.faltanEnDiario.length, 0, "créditos del estado sin emparejar");
});

/* ---- Un asiento ya emparejado no se cobra dos veces ----
   Agosto de 2026: el Brinks de 90.00 del 5-ago ya habia cuadrado en la pasada 0 contra su ACH de 90.00
   del 7 (retiro 06/08, el ciclo del camion). La pasada 1 era la UNICA sin el guard `if(d.usado) return`,
   asi que lo volvia a mirar y "cuadraba" otra vez contra tres lineas sin descripcion del 12 que suman
   89.99 — a un centavo del objetivo, justo dentro de la tolerancia. Con eso se robaba las piezas del
   "DEP DE FALTANTES" de 46.10 del 11-ago, que el banco acredito partido en 6.11 + 20.01 + 19.98 el 12.
   Resultado: el asiento de 46.10 salia "pendiente por compensar" teniendo su plata en el banco Y el 6.11
   salia como credito no registrado en el diario. La misma plata, dos relatos falsos. */
test("un asiento que ya cuadro en la pasada 0 no vuelve a emparejarse en la pasada 1", () => {
  const diario = [
    { fecha: "2026-08-05", debito: 90.00, credito: 0, descripcion: "DEPOSITO BRINKS DEL 05/8/2026", referencia: "ME-00000002017", fila: 1 },
    { fecha: "2026-08-11", debito: 46.10, credito: 0, descripcion: "DEP DE FALTANTES",              referencia: "ME-00000002022", fila: 2 }
  ];
  // El 50.00 es lo que hace posible el falso positivo: 20.01 + 19.98 + 50.00 = 89.99, a un centavo de
  // 90.00 y justo dentro de la tolerancia. En el mes real tiene su propio asiento (RCP00266, un prestamo);
  // aca se deja suelto para que la unica lectura posible de las tres chicas sea el DEP DE FALTANTES.
  const estado = [
    { fecha: "2026-08-07", debito: 0, credito: 90.00, descripcion: "Ach De Brink S Panama S.A. - D08563bsafe 060826 David", fila: 10 },
    { fecha: "2026-08-12", debito: 0, credito: 6.11,  descripcion: "Descripción", fila: 11 },
    { fecha: "2026-08-12", debito: 0, credito: 20.01, descripcion: "Descripción", fila: 12 },
    { fecha: "2026-08-12", debito: 0, credito: 19.98, descripcion: "Descripción", fila: 13 },
    { fecha: "2026-08-12", debito: 0, credito: 50.00, descripcion: "Descripción", fila: 14 }
  ];
  const c = conciliarBancoEstado(diario, estado, 7, 0.01, null);
  // Sin el guard salian las DOS rojas falsas de agosto: el 46.10 como "pendiente por compensar" y el
  // 6.11 como "no aparece registrado en el diario" — la misma plata contada dos veces mal.
  eq(c.faltanEnBanco.length, 0, "el DEP DE FALTANTES de 46.10 tiene su plata en el banco");
  eq(c.faltanEnDiario.length, 1, "lo único suelto es el 50.00, que no es de este asiento");
  cerca(c.faltanEnDiario[0].monto, 50.00);
});

/* ---- El ajuste lo hace el banco; el asiento llega al cierre del mes ----
   El "Ajuste De Ret. Itbms Julio" de 0.42 lo acredito St. Georges el 10-ago-2026 y su asiento
   ME-00000002041 es del 31: la pasada 2 lo descartaba por sentido ("atras" descarta asientos posteriores
   al credito) y la 2b solo salva los RCP. La misma plata salia DOS veces: el asiento como pendiente que
   viaja al mes siguiente y el credito como no registrado en el diario. */
/* ---- La reversa de un cargo que el banco duplico y corrigio solo ----
   24-ago-2026: St. Georges cobro "Retencion Clave 22-08" DOS veces (13.02 + 13.02) y acredito
   "Rev. Retencion Clave 22-08" por 13.02. El neto es un solo cargo, que es lo que el diario registra, asi
   que la reversa no tiene asiento ni le corresponde tenerlo: no es una diferencia, es ruido del banco.
   Lo que la convierte en reversa no es el texto solo, sino que el DUPLICADO exista. */
test("la reversa de un cargo duplicado por el banco es informativo, no diferencia", () => {
  // El estado CORTA la descripcion a ~30 caracteres y el "Rev." se come cinco, asi que los textos NO son
  // iguales: el credito dice "...22-08 160" y el debito "...22-08 16005605". Se comparan por prefijo.
  const est = [
    { fecha: "2026-08-24", debito: 0,     credito: 13.02, descripcion: "Rev. Retencion Clave 22-08 160", fila: 63 },
    { fecha: "2026-08-24", debito: 13.02, credito: 0,     descripcion: "Retencion Clave 22-08 16005605", fila: 64 },
    { fecha: "2026-08-24", debito: 13.02, credito: 0,     descripcion: "Retencion Clave 22-08 16005605", fila: 66 }
  ];
  const dup = cargoDuplicadoDelEstado(est, est[0]);
  eq(dup ? dup.length : 0, 2, "reconoce los dos cargos del mismo día y el mismo importe");

  // Con UN solo cargo no hay nada duplicado: la reversa es plata que vuelve y SÍ es una diferencia.
  eq(cargoDuplicadoDelEstado([est[0], est[1]], est[0]), null, "con un solo cargo no es reversa de un duplicado");

  // El texto por sí solo no alcanza: tiene que hablar de un cargo del banco.
  const otro = [
    { fecha: "2026-08-24", debito: 0,     credito: 13.02, descripcion: "Rev. Deposito De Cliente 22-08", fila: 63 },
    { fecha: "2026-08-24", debito: 13.02, credito: 0,     descripcion: "Deposito De Cliente 22-08 1600", fila: 64 },
    { fecha: "2026-08-24", debito: 13.02, credito: 0,     descripcion: "Deposito De Cliente 22-08 1600", fila: 66 }
  ];
  eq(cargoDuplicadoDelEstado(otro, otro[0]), null, "una reversa que no es de un cargo del banco no entra");

  // Y el importe tiene que ser el mismo: una reversa parcial no se explica con el duplicado.
  const dist = [est[0], Object.assign({}, est[1], {debito: 20.00}), Object.assign({}, est[2], {debito: 20.00})];
  eq(cargoDuplicadoDelEstado(dist, est[0]), null, "con otro importe no hay par");

  // Funciona con el objeto del POOL del Paso 3, que lleva .monto y no .credito: mirar solo .credito hacía
  // que la regla no disparara nunca desde el paso (el 13.02 de agosto seguía saliendo rojo).
  const delPool = { fecha: "2026-08-24", monto: 13.02, descripcion: "Rev. Retencion Clave 22-08 160", fila: 63 };
  const dup2 = cargoDuplicadoDelEstado(est, delPool);
  eq(dup2 ? dup2.length : 0, 2, "también desde el objeto del pool del Paso 3");
});

/* ---- La devolucion que se mando mal dos veces y una volvio ----
   Un deposito de SHOPPING MARKET llego por error a la cuenta de Petty el 12-ago-2026 (184.26, linea sin
   descripcion) y Petty lo registro con el ME-00000002022. La devolucion salio DOS veces —el 4 y el 5 de
   septiembre— y la que fue a "Graphic" rebotó el mismo 5. El neto es UNA devolucion, que es lo que el
   diario registra con el PAY0004549, asi que el credito del rebote no tiene asiento ni le corresponde.
   Misma forma que la reversa duplicada pero otro caso: otro redactado, otra direccion, otros nombres y
   los debitos NO son del mismo dia, asi que es una regla aparte. */
test("el rebote de una devolución mandada dos veces es informativo, no diferencia", () => {
  // El estado CORTA la descripcion a ~30 caracteres: el debito del 4-sep queda en "Mal Env" y el del
  // 5-sep alcanza a decir "Mal Enviado". Por eso esDevolucionEstado busca "MAL ENV", no la frase entera
  // — con la frase entera quedaba UN solo gemelo y el guard de "dos o mas" no disparaba.
  eq(esDevolucionEstado("Dev Petty A Market Ref Dep Mal Env"), true, "reconoce la descripción cortada");
  const est = [
    { fecha: "2026-09-05", debito: 0,      credito: 184.26, descripcion: "Dec De Ah Mal Enviado Graphic A Pett", fila: 123 },
    { fecha: "2026-09-05", debito: 184.26, credito: 0,      descripcion: "Petty A Mark Ref Dep Mal Enviado",     fila: 124 },
    { fecha: "2026-09-04", debito: 184.26, credito: 0,      descripcion: "Dev Petty A Market Ref Dep Mal Env",   fila: 127 }
  ];
  const r = devolucionReenviadaDelEstado(est, est[0], 0.01);
  eq(r ? r.length : 0, 2, "reconoce las dos salidas por el mismo importe");

  // Con UNA sola salida el credito es plata que vuelve de verdad: esa SI es una diferencia y tiene que
  // salir. Es el caso del 11.70 del 27-may-2026, que sigue rojo.
  eq(devolucionReenviadaDelEstado([est[0], est[1]], est[0], 0.01), null, "con una sola salida no se silencia");

  // El texto tiene que declarar el deposito mal enviado; un credito cualquiera no entra.
  const otro = [
    { fecha: "2026-09-05", debito: 0,      credito: 184.26, descripcion: "Deposito De Cliente", fila: 123 },
    { fecha: "2026-09-05", debito: 184.26, credito: 0,      descripcion: "Pago A Proveedor",    fila: 124 },
    { fecha: "2026-09-04", debito: 184.26, credito: 0,      descripcion: "Pago A Proveedor",    fila: 127 }
  ];
  eq(devolucionReenviadaDelEstado(otro, otro[0], 0.01), null, "sin la señal de mal enviado no entra");

  // Y el importe tiene que ser el mismo: un rebote parcial no se explica con el duplicado.
  const dist = [est[0], Object.assign({}, est[1], {debito: 90.00}), Object.assign({}, est[2], {debito: 90.00})];
  eq(devolucionReenviadaDelEstado(dist, est[0], 0.01), null, "con otro importe no hay par");

  // Desde el objeto del POOL del Paso 3, que lleva .monto y no .credito (el descuido que ya costó una
  // iteración en cargoDuplicadoDelEstado).
  const delPool = { fecha: "2026-09-05", monto: 184.26, descripcion: "Dec De Ah Mal Enviado Graphic A Pett", fila: 123 };
  const r2 = devolucionReenviadaDelEstado(est, delPool, 0.01);
  eq(r2 ? r2.length : 0, 2, "también desde el objeto del pool del Paso 3");

  // Y el Paso 3 completo: el crédito no sale como no registrado en el diario.
  const diario = [{ fecha: "2026-09-05", debito: 0, credito: 184.26, descripcion: "SHOPPING MARKET S.A. - Pago:PAY0004549", referencia: "PAY0004549", fila: 41 }];
  const c = conciliarBancoEstado(diario, est, 7, 0.01, null);
  eq(c.faltanEnDiario.filter(x => Math.abs(x.monto - 184.26) < 0.01 && x.fila === 123).length, 1,
     "el crédito queda huérfano en el cotejo (las salidas no se cotean)");
  eq(!!devolucionReenviadaDelEstado(est, c.faltanEnDiario.filter(x => x.fila === 123)[0], 0.01), true,
     "y el paso lo reconoce desde ahí");
});

/* ---- El navegador declara el desglose DEBAJO del movimiento ----
   Caja General agrupa en una linea lo que el diario del banco trae separado, y el rotulo de esa linea es el
   de la PRIMERA parte, no el del total: el 30-sep-2026, "DEPOSITO POR TARJETA CLAVE BANISTMO" por 676.70
   son CLAVE 258.25 + VISA 418.45, y el corte esta en las sub-lineas. Sin leerlas, yaCubiertoEnTransito solo
   podia descontar la parte CLAVE del Paso 3 y la VISA de 418.45 entraba al resumen: contada dos veces. */
test("el desglose de las sub-líneas del navegador arma las partes del movimiento", () => {
  const mov = { descripcion:"DEPOSITO POR TARJETA CLAVE BANISTMO DEL 30/9/2026", debito:0, credito:676.70,
                _sub:[258.25, "DEPOSITO POR TARJETA VISA BANISTMO DEL 30/9/2026", 418.45] };
  const p = partesDeSubLineas(mov);
  eq(p ? p.length : 0, 2, "dos partes");
  eq(p[0].metodo, "CLAVE", "la primera hereda el rótulo del encabezado");
  eq(p[0].monto, 258.25, "y su importe");
  eq(p[1].metodo, "VISA", "la sub-línea de texto re-rotula la que viene después");
  eq(p[1].monto, 418.45, "y su importe");

  // Sin suma exacta no se toca: lo que hay debajo no es su desglose y adivinar movería plata de lugar.
  eq(partesDeSubLineas({ descripcion:"X", debito:0, credito:676.70, _sub:[258.25, 400.00] }), null,
     "con la suma distinta al total no hay desglose");
  // Una sola parte no agrega nada sobre lo que ya se deduce del encabezado.
  eq(partesDeSubLineas({ descripcion:"X", debito:0, credito:11, _sub:[11] }), null, "una sola parte no cuenta");
  // El efectivo del mismo comprobante trae el patrón igual: BRINKS 152.04 = 150.00 + ventanilla 2.04.
  const ef = partesDeSubLineas({ descripcion:"DEPOSITO BRINKS DEL 30/9/2026", debito:0, credito:152.04,
                                 _sub:[150, "DEPOSITO DEL 30/9/2026", 2.04] });
  eq(ef ? ef.length : 0, 2, "el efectivo también declara sus partes");
  eq(ef[1].monto, 2.04, "la ventanilla es la segunda");
});

/* ---- El espejo de achDelCamionConResto: el redondeo entro y el camion no ----
   El redondeo se deposita el dia del RETIRO y el ACH se acredita dos o tres dias despues, asi que a fin de
   mes el redondeo entra y el ACH se va al mes siguiente. El 29-sep-2026: 338.12 = 335.00 + 3.12, el 3.12
   entro el 30-sep y el ACH de 335.00 el 1-oct. La partida viajaba por los 338.12 completos. */
test("el redondeo que ya entró se descuenta y viaja solo el camión", () => {
  const d = { fecha:"2026-09-29", monto:338.12, descripcion:"DEPOSITO BRINKS DEL 29/9/2026", usado:false,
              src:{ referencia:"ME-00000002069",
                    partesSub:[{metodo:"", monto:335.00}, {metodo:"", monto:3.12}] } };
  const pool = [{ fecha:"2026-09-30", monto:3.12, descripcion:"Descripción", usado:false }];
  const r = redondeoDelCamionSinACH(pool, d, 10, 0.01);
  eq(r ? r.resto : 0, 335, "arrastra el camión, no el total");
  eq(r ? r.redondeo : 0, 3.12, "y nombra el redondeo que ya entró");

  // Con DOS líneas sin descripción del mismo importe no se adivina cuál: con céntimos de cualquier fecha
  // se arma cualquier importe (el falso positivo del 5.85 de enero).
  const dos = pool.concat([{ fecha:"2026-09-30", monto:3.12, descripcion:"Descripción", usado:false }]);
  eq(redondeoDelCamionSinACH(dos, d, 10, 0.01), null, "con dos candidatas no se toca");
  // Sin el desglose declarado no hay corte que seguir.
  const sinDesg = { fecha:d.fecha, monto:d.monto, descripcion:d.descripcion, usado:false, src:{ referencia:"X" } };
  eq(redondeoDelCamionSinACH(pool, sinDesg, 10, 0.01), null, "sin desglose no se parte nada");
  // Dos partes chicas no son camión + ventanilla.
  const chicas = { fecha:d.fecha, monto:6.24, descripcion:d.descripcion, usado:false,
                   src:{ referencia:"X", partesSub:[{metodo:"",monto:3.12},{metodo:"",monto:3.12}] } };
  eq(redondeoDelCamionSinACH(pool, chicas, 10, 0.01), null, "dos redondeos no son camión más ventanilla");
  // La línea tiene que ser posterior o del mismo día que el asiento.
  const antes = [{ fecha:"2026-09-28", monto:3.12, descripcion:"Descripción", usado:false }];
  eq(redondeoDelCamionSinACH(antes, d, 10, 0.01), null, "el banco no acredita antes del depósito");
});

/* ---- La VISA se acredita NETA, y puede compensar en el MISMO mes ----
   El 30-jun-2026 el consolidado reingresado de 280.21 es VISA 91.26 + CLAVE 188.95. El informe declara
   bruto 91.26 - retenciones 4.47 = neto 86.79, y el estado trae "Remision V/Mc" por 86.79 el MISMO 30-jun;
   la CLAVE de 188.95 entra el 1-jul. Como los reingresados no se comparaban contra el estado ("el banco lo
   acredita el mes siguiente"), el 280.21 viajaba entero, en julio se descargaba la CLAVE y los 91.26
   quedaban pendientes para siempre: su credito vivia en el estado de JUNIO. */
test("la VISA de un reingresado compensa por su NETO en el mismo mes", () => {
  const prev = STATE.retVisaDetalle;
  STATE.retVisaDetalle = [{ fecha:"2026-06-30", bruto:91.26, retenciones:-4.47, neto:86.79 }];
  const pool = [
    { fecha:"2026-06-30", monto:86.79, desc:"Remisión V/Mc 016005605 Liq. No. 3914827", usado:false },
    { fecha:"2026-06-30", monto:188.95, desc:"Remision Clave 016005605", usado:false }
  ];
  const r = parteReingresoCompensada({ metodo:"VISA", monto:91.26 }, "2026-06-30", pool, 0.01);
  eq(r ? r.objetivo : 0, 86.79, "busca el NETO, no el bruto");
  eq(r ? r.linea.monto : 0, 86.79, "y encuentra la remisión V/Mc");

  // La CLAVE no lleva retención en el informe: se busca por su importe y en SU pool.
  const c = parteReingresoCompensada({ metodo:"CLAVE", monto:188.95 }, "2026-06-30", pool, 0.01);
  eq(c ? c.linea.monto : 0, 188.95, "la CLAVE va contra la remisión Clave");

  // Con dos remisiones del mismo importe no se elige.
  const dos = pool.concat([{ fecha:"2026-06-30", monto:86.79, desc:"Remisión V/Mc 016005605 Liq. No. 9", usado:false }]);
  eq(parteReingresoCompensada({ metodo:"VISA", monto:91.26 }, "2026-06-30", dos, 0.01), null, "candidata única");
  // Sin informe que declare ese bruto se busca por el bruto, que no está: queda pendiente.
  STATE.retVisaDetalle = [];
  eq(parteReingresoCompensada({ metodo:"VISA", monto:91.26 }, "2026-06-30", pool, 0.01), null, "sin informe no se inventa el neto");
  // El banco no acredita antes del depósito.
  STATE.retVisaDetalle = [{ fecha:"2026-06-30", bruto:91.26, retenciones:-4.47, neto:86.79 }];
  const antesV = [{ fecha:"2026-06-29", monto:86.79, desc:"Remisión V/Mc 016005605", usado:false }];
  eq(parteReingresoCompensada({ metodo:"VISA", monto:91.26 }, "2026-06-30", antesV, 0.01), null, "la línea no puede ser anterior");
  STATE.retVisaDetalle = prev;
});

/* ---- El desglose de UNA sola parte tambien se lee ----
   Cuando del consolidado ya compenso una parte, lo que viaja es el RESTO y su metodo puede no ser el del
   concepto: el 280.21 se llama "DEPOSITO POR TARJETA VISA STG" y lo que queda es la CLAVE de 188.95.
   desgloseTexto lo escribe y leerDesglose lo lee, para que poolDe() la busque entre las remisiones Clave
   y no entre las de la VISA, donde no iba a aparecer nunca. */
test("el desglose de una sola parte viaja y decide el pool", () => {
  eq(desgloseTexto([{ metodo:"CLAVE", monto:188.95 }]), "CLAVE 188.95", "se escribe aunque sea una sola");
  eq(desgloseTexto([{ metodo:"", monto:188.95 }]), "", "sin método no dice nada");
  const leido = leerDesglose("CLAVE 188.95", 188.95);
  eq(leido ? leido.length : 0, 1, "y se vuelve a leer");
  eq(leido ? leido[0].metodo : "", "CLAVE", "con su método");
  // La suma exacta sigue siendo el guard.
  eq(leerDesglose("CLAVE 188.95", 200.00), null, "si no suma el total, no es su desglose");
});

/* ---- El acumulado del mes lo acredita el banco dia por dia, y los DOS pasos tienen que contar igual ----
   Enero de 2026 de BOUTI: el ME-00000001877 por 27,648.46 ("DEPOSITOS POR YAPPY DEL 1 AL 31 DE ENERO DEL
   2026") esta en el diario de Banco General como UN debito y el banco lo acredito en 169 depositos
   diarios. El Paso 2 ya lo daba por completo, pero su decision no cruzaba al Paso 3, que cotea el diario
   del BANCO contra el estado: sacaba 160 huerfanos por 25,997.96 MAS el asiento como pendiente. La misma
   plata, dos relatos, por los dos lados. */
test("el acumulado acreditado día por día lo reconocen los dos pasos", () => {
  const estado = [
    { fecha:"2026-01-05", debito:0, credito:100, descripcion:"DEPOSITO YAPPY - CLUB", fila:10 },
    { fecha:"2026-01-12", debito:0, credito:250, descripcion:"DEPOSITO YAPPY - CLUB", fila:11 },
    { fecha:"2026-01-20", debito:0, credito:150, descripcion:"DEPOSITO YAPPY - CLUB", fila:12 }
  ];
  const r = lineasDelAcumuladoEnRango(estado, "DEPOSITOS POR YAPPY DEL 1 AL 31 DE ENERO DEL 2026", "2026-01-31", 500, 0.01);
  eq(r ? r.lineas.length : 0, 3, "junta los tres depósitos del rango");
  eq(r ? r.suma : 0, 500, "y suman exacto el acumulado");

  // Suma EXACTA: si hubiera otro asiento del mismo método adentro, el total ya no daría y no se toca.
  eq(lineasDelAcumuladoEnRango(estado, "DEPOSITOS POR YAPPY DEL 1 AL 31 DE ENERO DEL 2026", "2026-01-31", 480, 0.01),
     null, "sin suma exacta no se reconoce");
  // Con UNA sola línea el matching normal ya la encuentra: esta regla no hace falta.
  eq(lineasDelAcumuladoEnRango([estado[0]], "DEPOSITOS POR YAPPY DEL 1 AL 31 DE ENERO DEL 2026", "2026-01-31", 100, 0.01),
     null, "con una sola línea no entra");
  // Y el asiento tiene que declarar un rango y un método.
  eq(lineasDelAcumuladoEnRango(estado, "DEPOSITO POR YAPPY DEL 05/01/2026", "2026-01-05", 500, 0.01),
     null, "sin rango declarado no se reconoce");

  // El Paso 3 completo: el asiento del diario del banco no sale como pendiente ni sus líneas como huérfanas.
  const diario = [{ fecha:"2026-01-31", debito:500, credito:0, descripcion:"DEPOSITOS POR YAPPY DEL 1 AL 31 DE ENERO DEL 2026", referencia:"ME-00000001877", fila:1 }];
  const c = conciliarBancoEstado(diario, estado, 7, 0.01, null);
  eq(c.faltanEnBanco.length, 1, "el cotejo normal no llega a tres líneas: el asiento queda pendiente");
  eq(c.faltanEnDiario.length, 3, "y las tres líneas quedan huérfanas");
  eq(!!lineasDelAcumuladoEnRango(estado, diario[0].descripcion, diario[0].fecha, diario[0].debito, 0.01), true,
     "pero la regla las explica, y el paso las reporta como informativo");
});

test("el ajuste de retención del banco cuadra con su asiento del cierre de mes", () => {
  const diario = [{ fecha: "2026-08-31", debito: 0.42, credito: 0, descripcion: "AJUSTE DE RET ITBMS JULIO 0.42", referencia: "ME-00000002041", fila: 1 }];
  const estado = [{ fecha: "2026-08-10", debito: 0, credito: 0.42, descripcion: "Ajuste De Ret. Itbms Julio 202", fila: 10 }];
  const c = conciliarBancoEstado(diario, estado, 7, 0.01, null);
  eq(c.faltanEnBanco.length, 0, "el asiento no queda pendiente");
  eq(c.faltanEnDiario.length, 0, "y el crédito no sale como no registrado");

  // Los DOS lados tienen que hablar del mismo tipo de ajuste: un deposito normal no entra por esta puerta.
  const d2 = [{ fecha: "2026-08-31", debito: 0.42, credito: 0, descripcion: "DEPOSITO DEL 31/8/2026", referencia: "ME-00000002041", fila: 1 }];
  const c2 = conciliarBancoEstado(d2, [{ fecha: "2026-08-10", debito: 0, credito: 0.42, descripcion: "Ajuste De Ret. Itbms Julio 202", fila: 10 }], 7, 0.01, null);
  eq(c2.faltanEnDiario.length, 1, "un depósito con fecha posterior no se cuela como ajuste");

  // Y candidato UNICO: con dos asientos de ajuste del mismo importe no se adivina cual.
  const d3 = [
    { fecha: "2026-08-31", debito: 0.42, credito: 0, descripcion: "AJUSTE DE RET ITBMS JULIO 0.42",  referencia: "ME-00000002041", fila: 1 },
    { fecha: "2026-08-31", debito: 0.42, credito: 0, descripcion: "AJUSTE DE RET ITBMS AGOSTO 0.42", referencia: "ME-00000002042", fila: 2 }
  ];
  const c3 = conciliarBancoEstado(d3, [{ fecha: "2026-08-10", debito: 0, credito: 0.42, descripcion: "Ajuste De Ret. Itbms Julio 202", fila: 10 }], 7, 0.01, null);
  eq(c3.faltanEnDiario.length, 1, "con dos candidatos del mismo importe se deja como diferencia");

  // La reversa de un cargo que el banco duplico y corrigio solo no tiene asiento: sigue siendo diferencia.
  const c4 = conciliarBancoEstado([], [{ fecha: "2026-08-24", debito: 0, credito: 13.02, descripcion: "Rev. Retencion Clave 22-08 160", fila: 10 }], 7, 0.01, null);
  eq(c4.faltanEnDiario.length, 1, "sin asiento del otro lado no hay nada que emparejar");
});

test("si el banco los acredita por separado, también cuadra", () => {
  const diario = [
    { fecha: "2026-06-08", debito: 400.00, credito: 0, descripcion: "DEPOSITO BRINKS DEL 08/6/2026", fila: 1 },
    { fecha: "2026-06-08", debito: 1.30,   credito: 0, descripcion: "DEPOSITO DEL 08/6/2026",        fila: 2 }
  ];
  const estado = [
    { fecha: "2026-06-10", debito: 0, credito: 400.00, descripcion: "Ach De Brink S Panama S.A.", fila: 10 },
    { fecha: "2026-06-10", debito: 0, credito: 1.30,   descripcion: "Descripción",                fila: 11 }
  ];
  const c = conciliarBancoEstado(diario, estado, 3, 0.01, null);
  eq(c.faltanEnBanco.length, 0, "partidas del diario sin emparejar");
  eq(c.faltanEnDiario.length, 0, "créditos del estado sin emparejar");
});

// Regla de negocio: el banco SIEMPRE compensa la VISA por el neto (bruto − retención del día).
test("VISA: se empareja por el neto, no por el bruto", () => {
  const diario = [{ fecha: "2026-06-08", debito: 503.17, credito: 0, descripcion: "DEPOSITO POR TARJETA VISA STG DEL 08/6/2026", fila: 1 }];
  const estado = [{ fecha: "2026-06-08", debito: 0, credito: 478.60, descripcion: "Remisión V/Mc 016005605", fila: 10 }];
  const c = conciliarBancoEstado(diario, estado, 3, 0.01, { "2026-06-08": 24.57 });
  eq(c.faltanEnBanco.length, 0, "VISA sin emparejar");
  eq(c.faltanEnDiario.length, 0, "remisión sin emparejar");
});

test("VISA: con la retención conocida NO se empareja por el bruto", () => {
  // Un crédito que coincide con el BRUTO no debe capturar la línea VISA: su compensación es el neto.
  const diario = [{ fecha: "2026-06-08", debito: 503.17, credito: 0, descripcion: "DEPOSITO POR TARJETA VISA STG DEL 08/6/2026", fila: 1 }];
  const estado = [{ fecha: "2026-06-08", debito: 0, credito: 503.17, descripcion: "Otro deposito cualquiera", fila: 10 }];
  const c = conciliarBancoEstado(diario, estado, 3, 0.01, { "2026-06-08": 24.57 });
  eq(c.faltanEnBanco.length, 1, "la VISA queda pendiente (su neto no llegó)");
  eq(c.faltanEnDiario.length, 1, "el otro crédito queda sin par");
});

// Hallazgo: el navegador registró 1,127.27 como "DEPOSITO POR TARJETA VISA BANISTMO", pero el informe de
// caja de ese día lo desglosa en VISA 733.55 + CLAVE 393.72, que es como el banco los acredita.
// El informe es la fuente de referencia cuando el detalle del navegador viene incompleto.
const REPORTE_02ENE = [
  { fecha: "2026-01-02", cajera: "ANA", banco: "Banistmo", metodo: "VISA",  monto: 733.55, fila: 7 },
  { fecha: "2026-01-02", cajera: "ANA", banco: "Banistmo", metodo: "CLAVE", monto: 393.72, fila: 7 }
];
const DIARIO_02ENE = [{ fecha: "2026-01-02", debito: 0, credito: 1127.27,
  descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 02/01/2026", referencia: "ME-00000001827", fila: 6 }];

test("desgloseDelInforme encuentra las partidas del día", () => {
  const d = desgloseDelInforme(REPORTE_02ENE, "2026-01-02", "Banistmo", 1127.27, 0.01);
  if (!d) throw new Error("no encontró el desglose");
  eq(d.length, 2);
  cerca(d.reduce((a, p) => a + p.monto, 0), 1127.27, "suma de las partidas");
});

test("desgloseDelInforme no inventa: si no suma el monto, devuelve null", () => {
  eq(desgloseDelInforme(REPORTE_02ENE, "2026-01-02", "Banistmo", 999.99, 0.01), null);
  eq(desgloseDelInforme(REPORTE_02ENE, "2026-01-03", "Banistmo", 1127.27, 0.01), null);
});

// "No importa si el comprobante no define si es visa o clave: si cuadra la tarjeta, concílialo."
test("el desglose ignora el método: toma el subconjunto que cuadra", () => {
  const rep = REPORTE_02ENE.concat([
    { fecha: "2026-01-02", cajera: "ANA", banco: "Banistmo", metodo: "EFECTIVO", monto: 500.00, fila: 8 }
  ]);
  // El asiento consolida solo las dos tarjetas; el efectivo del día va por otro lado.
  const d = desgloseDelInforme(rep, "2026-01-02", "Banistmo", 1127.27, 0.01);
  if (!d) throw new Error("debería encontrar el subconjunto VISA+CLAVE");
  eq(d.length, 2);
  cerca(d.reduce((a, p) => a + p.monto, 0), 1127.27);
});

test("consolidado del navegador que el banco acredita separado: coteja, no es hallazgo", () => {
  const estado = [
    { fecha: "2026-01-02", debito: 0, credito: 733.55, descripcion: "DEPOSITO", fila: 2 },
    { fecha: "2026-01-05", debito: 0, credito: 393.72, descripcion: "DEPOSITO", fila: 3 }
  ];
  const h = paso2(DIARIO_02ENE, estado, [], null, null, null, 3, 0.01, REPORTE_02ENE);
  eq(h.filter(x => Math.abs(x.monto - 1127.27) < 0.01).length, 0, "no debe reportarse");
});

test("si falta una partida en el banco, sí se reporta y se explica el desglose", () => {
  const estado = [{ fecha: "2026-01-02", debito: 0, credito: 733.55, descripcion: "DEPOSITO", fila: 2 }];
  const h = paso2(DIARIO_02ENE, estado, [], null, null, null, 3, 0.01, REPORTE_02ENE);
  const c = h.filter(x => Math.abs(x.monto - 1127.27) < 0.01);
  eq(c.length, 1, "debe reportarse");
  if (!/VISA B\/ 733\.55 \+ CLAVE B\/ 393\.72/.test(c[0].texto))
    throw new Error("el hallazgo debe explicar el desglose del informe");
});

// Hallazgo: algunos meses el diario registra la VISA de TODO el mes en un asiento del último día
// ("DEL 1 AL 31 DE ENERO") mientras el banco la acreditó en remisiones diarias. El monto del diario es el
// bruto del período; el banco pagó el neto repartido. Sin esto aparecía como "en tránsito" B/ 5,823.79.
test("depósito acumulado del mes se coteja contra las remisiones diarias (neto)", () => {
  const diario = [{ fecha: "2026-01-31", debito: 0, credito: 5823.79,
    descripcion: "DEPOSITOS POR TARJETA VISA STG DEL 1 AL 31 DE ENERO 2026.", referencia: "ME-9", fila: 1 }];
  // El banco lo pagó en 3 remisiones que suman el neto (bruto 5823.79 − retenciones 280.62).
  const estado = [
    { fecha: "2026-01-10", debito: 0, credito: 2000.00, descripcion: "Remisión V/Mc", fila: 2 },
    { fecha: "2026-01-20", debito: 0, credito: 2000.00, descripcion: "Remisión V/Mc", fila: 3 },
    { fecha: "2026-01-30", debito: 0, credito: 1543.17, descripcion: "Remisión V/Mc", fila: 4 }
  ];
  const ret = { "2026-01-10": 100.00, "2026-01-20": 100.00, "2026-01-30": 80.62 };
  const h = paso2(diario, [], estado, null, ret, null, 3, 0.01, null);
  eq(h.filter(x => Math.abs(x.monto - 5823.79) < 0.01).length, 0, "no debe quedar en tránsito");
});

test("rangoDeposito reconoce el rango del mes", () => {
  const r = rangoDeposito("DEPOSITOS POR TARJETA VISA STG DEL 1 AL 31 DE ENERO 2026.");
  if (!r) throw new Error("no reconoció el rango");
  eq(r.ym, "2026-01"); eq(r.diaIni, 1); eq(r.diaFin, 31);
  eq(rangoDeposito("DEPOSITO POR TARJETA VISA STG DEL 09/6/2026"), null, "un solo día no es rango");
});

// Hallazgo: "BANISTMO ENERO 2026.xlsx" se llama enero, su encabezado dice "ESTADO DE CUENTA PETTY ENERO",
// pero sus 14 filas son del 17 al 24 de julio. Produjo 28 hallazgos falsos por B/ 15,137.79.
function movsDe(ym, n) {
  const a = [];
  for (let i = 1; i <= n; i++) a.push({ fecha: ym + "-" + String(i).padStart(2, "0"), debito: 0, credito: 10, descripcion: "X", fila: i });
  return a;
}

test("detecta un archivo de otro período", () => {
  const v = validarPeriodos([
    { nombre: "Diario Caja General", archivo: "caja.xlsx", datos: movsDe("2026-01", 20) },
    { nombre: "Informe de caja", archivo: "informe.xlsx", datos: movsDe("2026-01", 15) },
    { nombre: "Estado Banistmo", archivo: "BANISTMO ENERO 2026.xlsx", datos: movsDe("2026-07", 14) }
  ]);
  eq(v.mesTrabajo, "2026-01");
  eq(v.alertas.length, 1, "debe alertar");
  eq(v.alertas[0].clase, "ajeno", "sin registros del mes de trabajo");
});

// El mes se decide por mayoría, no tomando un archivo como referencia: el equivocado podría ser ese.
test("el mes de trabajo se decide por mayoría, aunque el diario sea el equivocado", () => {
  const v = validarPeriodos([
    { nombre: "Diario Caja General", archivo: "caja.xlsx", datos: movsDe("2026-07", 5) },
    { nombre: "Estado STG", archivo: "stg.xlsx", datos: movsDe("2026-01", 20) },
    { nombre: "Informe de caja", archivo: "informe.xlsx", datos: movsDe("2026-01", 15) },
    { nombre: "Estado Banistmo", archivo: "bani.xlsx", datos: movsDe("2026-01", 10) }
  ]);
  eq(v.mesTrabajo, "2026-01", "manda la mayoría");
  eq(v.alertas.length, 1);
  eq(v.alertas[0].nombre, "Diario Caja General", "el señalado es el que se desvía");
});

test("avisa cuando el nombre del archivo dice un mes y los registros dicen otro", () => {
  const v = validarPeriodos([
    { nombre: "Diario", archivo: "d.xlsx", datos: movsDe("2026-01", 10) },
    { nombre: "Estado STG", archivo: "STG JULIO 2026.xlsx", datos: movsDe("2026-01", 10) }
  ]);
  eq(v.alertas.length, 1);
  eq(v.alertas[0].clase, "nombre", "el período está bien, el nombre engaña");
  eq(v.alertas[0].nombreEnganoso, true);
});

test("una sola alerta por archivo aunque tenga varias razones", () => {
  const v = validarPeriodos([
    { nombre: "Diario", archivo: "d.xlsx", datos: movsDe("2026-01", 20) },
    { nombre: "Informe", archivo: "i.xlsx", datos: movsDe("2026-01", 15) },
    { nombre: "Estado Banistmo", archivo: "BANISTMO ENERO 2026.xlsx", datos: movsDe("2026-07", 14) }
  ]);
  eq(v.alertas.length, 1, "no debe duplicarse");
  eq(v.alertas[0].clase, "ajeno");
  eq(v.alertas[0].nombreEnganoso, true, "y además señala el nombre engañoso");
});

test("detecta un archivo que mezcla dos meses", () => {
  const v = validarPeriodos([
    { nombre: "Diario", archivo: "d.xlsx", datos: movsDe("2026-01", 20) },
    { nombre: "Estado STG", archivo: "stg.xlsx", datos: movsDe("2026-01", 10).concat(movsDe("2026-02", 3)) }
  ]);
  eq(v.alertas.length, 1);
  eq(v.alertas[0].clase, "mezclado");
});

test("no alerta cuando todos los archivos son del mismo mes", () => {
  const v = validarPeriodos([
    { nombre: "A", archivo: "a.xlsx", datos: movsDe("2026-01", 10) },
    { nombre: "B", archivo: "b.xlsx", datos: movsDe("2026-01", 8) }
  ]);
  eq(v.alertas.length, 0, "no debe alertar");
});

test("mesDominanteDeRegistros y mesEnNombre", () => {
  eq(mesDominanteDeRegistros(movsDe("2026-01", 10).concat(movsDe("2026-02", 3))), "2026-01");
  eq(mesEnNombre("BANISTMO ENERO 2026.xlsx"), "01");
  eq(mesEnNombre("estado de cta stg petty.xlsx"), null);
});

// Regresión: mesDominante(fechas) opera sobre strings y la usan ultimoDiaMes/primerDiaMes. Al agregar la
// validación de períodos se definió otra mesDominante(registros) que la pisaba, y ultimoDiaMes empezó a
// devolver null → los depósitos del último día dejaron de marcarse "en tránsito" y salían como diferencia.
test("ultimoDiaMes / primerDiaMes siguen funcionando (no los pisa otra función)", () => {
  const fechas = ["2026-01-02", "2026-01-15", "2026-01-31"];
  eq(ultimoDiaMes(fechas), "2026-01-31");
  eq(primerDiaMes(fechas), "2026-01-01");
  eq(mesDominante(fechas), "2026-01", "opera sobre strings de fecha");
});

// Hallazgo: el depósito del 08-ene compensó en el banco el 12-ene (4 días), fuera de la ventana de 3.
test("el desglose del informe tolera el rezago del banco", () => {
  const diario = [{ fecha: "2026-01-08", debito: 0, credito: 471.52,
    descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 08/01/2026", referencia: "ME-00000001832", fila: 1 }];
  const reporte = [
    { fecha: "2026-01-08", cajera: "ANA", banco: "Banistmo", metodo: "VISA",  monto: 241.58, fila: 2 },
    { fecha: "2026-01-08", cajera: "ANA", banco: "Banistmo", metodo: "CLAVE", monto: 229.94, fila: 2 }
  ];
  const estado = [
    { fecha: "2026-01-12", debito: 0, credito: 241.58, descripcion: "CR REMISION - V/MC", fila: 3 },
    { fecha: "2026-01-12", debito: 0, credito: 229.94, descripcion: "CR REMISION - CLAVE", fila: 4 }
  ];
  const h = paso2(diario, estado, [], null, null, null, 3, 0.01, reporte);
  eq(h.filter(x => Math.abs(x.monto - 471.52) < 0.01).length, 0, "debe conciliar pese al rezago");
});

test("periodoDe y seSolapan", () => {
  const p = periodoDe([{ fecha: "2026-01-31" }, { fecha: "2026-01-02" }, { fecha: null }]);
  eq(p.desde, "2026-01-02"); eq(p.hasta, "2026-01-31");
  eq(seSolapan({ desde: "2026-01-01", hasta: "2026-01-31" }, { desde: "2026-01-15", hasta: "2026-02-15" }), true);
  eq(seSolapan({ desde: "2026-01-01", hasta: "2026-01-31" }, { desde: "2026-07-01", hasta: "2026-07-31" }), false);
  eq(periodoDe([]), null);
});

// Bug introducido al formatear las cifras: un <input type="number"> con value="2,517.82" se ve VACÍO.
test("numInput: valores de input sin separador de miles", () => {
  eq(numInput(2517.82), "2517.82");
  eq(numInput(-15), "-15");
  eq(numInput(0), "0");
  eq(numInput(null), "0");
  if (/,/.test(numInput(1234567.89))) throw new Error("numInput no debe llevar coma de miles");
});

test("no consolida efectivo con depósitos de tarjeta del mismo día", () => {
  const diario = [
    { fecha: "2026-06-09", debito: 395.00, credito: 0, descripcion: "DEPOSITO BRINKS DEL 09/6/2026", fila: 1 },
    { fecha: "2026-06-09", debito: 3.35,   credito: 0, descripcion: "DEPOSITO DEL 09/6/2026",        fila: 2 },
    { fecha: "2026-06-09", debito: 153.25, credito: 0, descripcion: "DEPOSITO POR TARJETA CLAVE STG DEL 09/6/2026", fila: 3 }
  ];
  // Solo hay crédito por el efectivo: la tarjeta debe quedar como pendiente, no arrastrada en la suma.
  const estado = [{ fecha: "2026-06-12", debito: 0, credito: 398.35, descripcion: "Descripción", fila: 138 }];
  const c = conciliarBancoEstado(diario, estado, 3, 0.01, null);
  eq(c.faltanEnBanco.length, 1, "queda solo la tarjeta");
  cerca(c.faltanEnBanco[0].monto, 153.25, "monto de la tarjeta");
});

/* ---- Partidas en tránsito del mes anterior (Paso 0) que compensan este mes ----
   La VISA del 31-dic quedó registrada en el diario de diciembre (ME-00000001826) y el banco la acreditó
   el 02-ene. La línea del estado NO tiene asiento de enero porque el asiento es de diciembre: si el Paso 3
   no la aparta, sale como "no aparece registrado en el diario contable" — una diferencia falsa. */
const P0_VISA = [
  { fecha: "2025-12-31", banco: "Banistmo", monto: 1341.20, concepto: "visa en transito",  comprobante: "ME-00000001826", sentido: "credito" },
  { fecha: "2025-12-31", banco: "Banistmo", monto: 1285.05, concepto: "clave en transito", comprobante: "ME-00000001826", sentido: "credito" }
];
const EST_VISA = () => [
  { fecha: "2026-01-02", debito: 0, credito: 1341.20, descripcion: "CR REMISION - V/MC PAGO DE FACTURACION//01866314", fila: 5 },
  { fecha: "2026-01-02", debito: 0, credito: 1285.05, descripcion: "CR REMISION - CLAVE PAGO DE FACTURACION//01866314", fila: 9 }
];

test("la VISA en tránsito del mes anterior compensa contra la Remisión V/Mc", () => {
  const r = consumirTransitoPrevio(P0_VISA, { Banistmo: EST_VISA() }, 0.01);
  eq(r.pendientes.length, 0, "ambas deben compensar");
  eq(r.compensadas.length, 2);
  eq(r.fechasRaras.length, 0, "fechas correctas: sin aviso");
});

test("el Paso 3 no reporta como diferencia lo que compensó del mes anterior", () => {
  const h = paso3([], [], EST_VISA(), [], null, null, 3, 0.01, null, P0_VISA);
  eq(h.filter(x => (x.clase || "diff") === "diff").length, 0, "el 1,341.20 y el 1,285.05 ya tienen asiento en diciembre");
});

test("sin el Paso 0, las remisiones del arranque quedan a confirmar, no como rojas", () => {
  // Antes salian como diferencia. Pero una remision de tarjeta en los primeros dias habiles del mes es
  // casi siempre la compensacion de ventas del mes anterior (su asiento vive en el diario del mes
  // pasado): se clasifica "a confirmar" con la indicacion de cargar el Paso 0, que es quien la valida.
  const h = paso3([], [], EST_VISA(), [], null, null, 3, 0.01, null, null);
  eq(h.filter(x => (x.clase || "diff") === "diff").length, 0, "no son rojas");
  const conf = h.filter(x => /mes anterior/i.test(x.motivo || ""));
  eq(conf.length, 2, "quedan a confirmar como compensacion del mes anterior");
});

// El resumen del Paso 0 traía "31/12/2026" por "31/12/2025": el matching es hacia adelante, así que una
// fecha futura hace que la partida nunca compense. Se concilia igual y se levanta un aviso (no una diferencia).
test("una fecha imposible en el Paso 0 concilia igual y levanta aviso", () => {
  const malFechado = P0_VISA.map(p => ({ ...p, fecha: "2026-12-31" }));
  const r = consumirTransitoPrevio(malFechado, { Banistmo: EST_VISA() }, 0.01);
  eq(r.pendientes.length, 0, "debe conciliar pese al año mal tecleado");
  eq(r.fechasRaras.length, 2, "y avisar de las dos");
  const h = paso0(malFechado, EST_VISA(), [], null, 3, 0.01);
  eq(h.filter(x => x.clase === "aviso").length, 2);
  eq(h.filter(x => !esNoRojo(x)).length, 0, "un aviso no es una diferencia roja");
});

/* ---- La VISA de St. Georges no es un deposito que falte ----
   ventasSinDeposito ya descuenta la VISA de STG con visaDia, que sale del informe de retenciones. Pero el
   informe fecha la venta el dia en que VISA la PROCESA, que puede ser el siguiente: la venta del
   10-mar-2026 (ME-00000001885) aparece bajo "03/11/2026" con bruto 210.15 exacto, asi que
   visaDia["2026-03-10"] venia vacio y los 210.12 salian como "la venta entro a Caja General y no salio por
   ningun deposito". La partida viajo de marzo a agosto y le restaba 210.12 al cuadre de apertura de cada
   mes (en agosto, de 324.12 a 114.00 al sacarla).
   Las fechas se leen BIEN -el informe usa MM/DD y la app lo lee como 2026-03-11-, asi que no es un bug de
   formato: es que el credito de la VISA de STG llega en el acumulado de fin de mes, con informe o sin el. */
test("el pendiente que el reporte identifica como VISA de STG no es un depósito que falte", () => {
  STATE.transitoPrevio = null; STATE.chequesDetalle = null; STATE.retVisaDetalle = null; STATE.estados = null;
  STATE.results = { paso0: [], paso1: [], paso2: [], paso3: [] };
  STATE.diarioCaja = [
    { fecha: "2026-03-10", referencia: "ME-00000001885", debito: 1234.47, credito: 0, descripcion: "REPORTE DE VENTA DEL 10/03/2026" },
    { fecha: "2026-03-10", referencia: "ME-00000001885", debito: 0, credito: 1024.35, descripcion: "DEPOSITO BRINKS DEL 10/03/2026" }
  ];
  // El informe de retenciones NO trae el 10-mar (su bloque es del 11), así que visaDia queda vacío.
  const rep = [
    { fecha: "2026-03-10", banco: "STG", metodo: "VISA", monto: 210.15 },
    { fecha: "2026-03-10", banco: "Banistmo", metodo: "VISA", monto: 365.27 },
    { fecha: "2026-03-10", banco: "STG", metodo: "CLAVE", monto: 108.51 }
  ];
  STATE.reporteCajas = rep;
  eq(metodoDelPendiente(rep, "2026-03-10", 210.12, 0.15).banco, "STG", "el método se identifica igual");
  eq(ventasSinDeposito().length, 0, "la VISA de STG no se denuncia como depósito faltante");

  // Si el método que falta es de OTRO banco, sí es un depósito que falta: la excusa es solo de la VISA STG,
  // que es la que se acredita en un asiento acumulado a fin de mes.
  const repBts = [{ fecha: "2026-03-10", banco: "Banistmo", metodo: "VISA", monto: 210.15 }];
  STATE.reporteCajas = repBts;
  eq(ventasSinDeposito().length, 1, "la VISA de Banistmo sí queda pendiente");

  // Y con CLAVE de STG también: el acumulado de fin de mes es de la VISA.
  const repClave = [{ fecha: "2026-03-10", banco: "STG", metodo: "CLAVE", monto: 210.15 }];
  STATE.reporteCajas = repClave;
  eq(ventasSinDeposito().length, 1, "la CLAVE de STG sí queda pendiente");
  STATE.diarioCaja = null; STATE.reporteCajas = null;
});

/* ---- Donde esta el efectivo que la cajera reporto ----
   El banco del efectivo se deduce por VOTOS (los ACH de Brinks del mes), asi que vota al banco del
   CAMION. Pero la ventanilla puede ir a otro banco: el 28-mar-2026 la cajera reporto 189.31 de
   ventanilla, Caja General acredito 31.40 y los 157.91 que quedaban entraron en BANCO GENERAL el mismo
   dia como "DEPOSITO 157.94" (los 0.03 son el FALTANTE del dia, su credito esta en el mismo comprobante).
   El hallazgo decia solo "queda en transito y viaja al resumen del proximo mes", sin decir que la plata YA
   estaba en el banco ni en cual: viajaba mes tras mes y lo unico que la cierra es el asiento.
   El BANCO de la partida NO se cambia, y eso se midio: puesta en Banco General, en el Paso 0 de julio se
   comia tres creditos de Yappy de ese banco que sumaban 157.91 exacto (8.16 + 114.75 + 35.00) y les
   tocaban a los depositos del 3, 20 y 22 de julio. Suma exacta y contablemente falsa. */
test("el efectivo de fin de mes dice en qué banco ya entró y qué asiento falta", () => {
  const rep = [];
  rep.efectivo = [{ fecha: "2026-03-28", cajera: "DARY", tipo: "VENTANILLA", monto: 189.31, fila: 34 }];
  const caja = [
    { fecha: "2026-03-28", referencia: "ME-00000001885", debito: 0, credito: 31.40, descripcion: "DEPOSITO DEL 28/03/2026", fila: 245 },
    { fecha: "2026-03-28", referencia: "ME-00000001885", debito: 2002.43, credito: 0, descripcion: "REPORTE DE VENTA DEL 28/03/2026", fila: 253 }
  ];
  const estados = {
    "STG": [{ fecha: "2026-03-30", debito: 0, credito: 999.99, descripcion: "DEPOSITO", fila: 10 }],
    "Banco General": [{ fecha: "2026-03-28", debito: 0, credito: 157.94, descripcion: "DEPOSITO", fila: 17 }]
  };
  eq(depositoDelEfectivo(estados, "2026-03-28", 157.91, 10).banco, "Banco General",
     "lo identifica por importe, con el margen de los centavos del día");

  const h = paso1(rep, caja, null, 0.01, null, null, null, estados);
  const ef = h.filter(x => x.concepto === "Efectivo de fin de mes reportado por la cajera");
  eq(ef.length, 1);
  eq(ef[0].motivo, "ya está en el banco — falta el crédito a Caja General");
  eq(ef[0].texto.indexOf("YA ENTRÓ en Banco General") >= 0, true, "nombra el banco donde está la plata");
  eq(ef[0].texto.indexOf("Débito Banco General / Crédito Caja General") >= 0, true, "y el asiento que falta");
  eq(ef[0].texto.indexOf("centavos del faltante/sobrante") >= 0, true, "explica los 0.03");
  eq(ef[0].clase, "en_transito", "sigue en tránsito: Caja General no la acreditó, la plata sigue dentro");

  // Candidato ÚNICO: con el mismo importe en dos bancos no se adivina dónde está.
  const dos = { "STG": [{ fecha: "2026-03-28", debito: 0, credito: 157.94, descripcion: "DEPOSITO", fila: 9 }],
                "Banco General": [{ fecha: "2026-03-28", debito: 0, credito: 157.94, descripcion: "DEPOSITO", fila: 17 }] };
  eq(depositoDelEfectivo(dos, "2026-03-28", 157.91, 10), null, "con dos candidatos no se decide");

  // Y tiene que ser un DEPOSITO: una línea sin descripción no identifica el banco del efectivo.
  const mudo = { "Banco General": [{ fecha: "2026-03-28", debito: 0, credito: 157.94, descripcion: "Descripción", fila: 17 }] };
  eq(depositoDelEfectivo(mudo, "2026-03-28", 157.91, 10), null, "una línea sin descripción no alcanza");

  // Sin estados de cuenta el Paso 1 se comporta como antes.
  const h2 = paso1(rep, caja, null, 0.01, null, null, null, null);
  const ef2 = h2.filter(x => x.concepto === "Efectivo de fin de mes reportado por la cajera");
  eq(ef2[0].motivo, "efectivo de fin de mes sin crédito en Caja General", "sin estados, el motivo de siempre");
});

/* ---- Un cheque clarea con rezago, y el Paso 2 lo buscaba con la ventana GENERAL ----
   Tres pasos tenian tres ventanas para lo mismo: el Paso 0 90 dias (ventanaTransito), el Paso 3 366
   (conciliarChequesPaso3) y el Paso 2 los 7 de la ventana general. Julio de 2026: el cheque de 112.13 del
   1-jul entro el 22 (14 dias habiles) y el de 558.08 del 4-jul entro como 336.59 + 44.69 el 17 mas 176.80
   el 22. Los dos quedaban "pendiente por cambiar" en el Paso 2 y el Paso 3 -con su ventana larga- los
   cuadraba: 670.21 viajaban al resumen teniendo su plata completa en el banco. */
test("el Paso 2 reconoce el cheque que clareó con rezago", () => {
  const diario = [
    { fecha: "2026-07-01", debito: 0, credito: 112.13, descripcion: "DEPOSITO POR CK BANISTMO DEL 01/7/2026", referencia: "ME-00000001987", fila: 2 },
    { fecha: "2026-07-04", debito: 0, credito: 558.08, descripcion: "DEPOSITO POR CK BANISTMO DEL 04/7/2026", referencia: "ME-00000001990", fila: 3 }
  ];
  const est = [
    { fecha: "2026-07-17", debito: 0, credito: 336.59, descripcion: "DEPOSITO", fila: 27 },
    { fecha: "2026-07-17", debito: 0, credito: 44.69,  descripcion: "DEPOSITO", fila: 28 },
    { fecha: "2026-07-22", debito: 0, credito: 176.80, descripcion: "DEPOSITO", fila: 30 },
    { fecha: "2026-07-22", debito: 0, credito: 112.13, descripcion: "DEPOSITO", fila: 31 }
  ];
  const h = paso2(diario, est, [], null, null, null, 7, 0.01, null);
  eq(h.filter(x => x.motivo === "cheque pendiente por cambiar").length, 0, "ninguno queda pendiente");
  const rez = h.filter(x => x.motivo === "el cheque clareó con rezago");
  eq(rez.length, 2, "los dos se reconocen");
  eq(rez.every(x => x.clase === "informativo"), true, "no son diferencias ni tránsito");
  eq(rez.filter(x => Math.abs(x.monto - 558.08) < 0.005)[0].texto.indexOf("3 depósitos") >= 0, true,
     "el de 558.08 nombra los tres depósitos");
  eq(contarRojas(h), 0);

  // Solución ÚNICA: con dos formas de armar el importe se deja pendiente, que es lo que protege la
  // ventana larga. 112.13 podría salir del depósito propio o de 100.00 + 12.13.
  const amb = est.concat([{ fecha: "2026-07-23", debito: 0, credito: 100.00, descripcion: "DEPOSITO", fila: 32 },
                          { fecha: "2026-07-23", debito: 0, credito: 12.13,  descripcion: "DEPOSITO", fila: 33 }]);
  const h2 = paso2([diario[0]], amb, [], null, null, null, 7, 0.01, null);
  eq(h2.filter(x => x.motivo === "cheque pendiente por cambiar").length, 1, "con dos combinaciones se deja pendiente");

  // Y solo líneas que el estado llama DEPOSITO: una línea sin descripción no clarea un cheque acá.
  const mudo = [{ fecha: "2026-07-22", debito: 0, credito: 112.13, descripcion: "Descripción", fila: 31 }];
  const h3 = paso2([diario[0]], mudo, [], null, null, null, 7, 0.01, null);
  eq(h3.filter(x => x.motivo === "cheque pendiente por cambiar").length, 1, "una línea sin descripción no alcanza");
});

/* ---- Un lote de cheques se acredita cheque por cheque, en dias distintos ----
   Los cheques del dia se depositan JUNTOS en un solo asiento y el banco los acredita UNO POR UNO. El
   "DEPOSITO POR CK BANISTMO DEL 31/7/2026" de 506.99 (ME-00000002012) entro como 247.66 el 3-ago y
   259.33 el 11-ago: seis dias habiles entre las dos piezas. comboMismoDia no las junta (exige mismo dia)
   y comboAchConRedondeo solo corre para el efectivo, asi que la partida viajaba mes tras mes inflando el
   resumen en 506.99 con su plata completa en el banco. El Paso A2 ya sabe de cheques repartidos en varios
   depositos, pero exige el DESGLOSE declarado, y esta partida es toda cheque: no hay desglose que declarar. */
test("un lote de cheques compensa con depósitos de días distintos", () => {
  const chq = () => [{ fecha: "2026-07-31", banco: "Banistmo", monto: 506.99, concepto: "DEPOSITO POR CK BANISTMO DEL 31/7/2026", comprobante: "ME-00000002012", sentido: "credito" }];
  // El estado real de agosto: cuatro depósitos libres, y 247.66 + 259.33 es la ÚNICA forma de armar 506.99.
  const est = () => [
    { fecha: "2026-08-03", debito: 0, credito: 247.66, descripcion: "DEPOSITO", fila: 5 },
    { fecha: "2026-08-11", debito: 0, credito: 179.62, descripcion: "DEPOSITO", fila: 19 },
    { fecha: "2026-08-11", debito: 0, credito: 259.33, descripcion: "DEPOSITO", fila: 21 },
    { fecha: "2026-08-31", debito: 0, credito: 139.59, descripcion: "DEPOSITO", fila: 60 }
  ];
  const e = est();
  const r = consumirTransitoPrevio(chq(), { Banistmo: e }, 0.01);
  eq(r.pendientes.length, 0, "el lote compensa");
  eq(r.compensadas.length, 1);
  eq(e.filter(x => x._transitoUsado).length, 2, "consume exactamente las dos líneas que le tocan");
  eq(e.filter(x => x._transitoUsado).map(x => x.credito).sort().join("+"), "247.66+259.33");

  // Solución ÚNICA: con dos formas de llegar al total, elegir sería adivinar.
  const amb = est().concat([{ fecha: "2026-08-20", debito: 0, credito: 506.99 - 139.59, descripcion: "DEPOSITO", fila: 70 }]);
  eq(consumirTransitoPrevio(chq(), { Banistmo: amb }, 0.01).pendientes.length, 1,
     "con dos combinaciones posibles se deja pendiente");

  // Solo líneas que el estado llama DEPOSITO: los redondeos y las líneas sin descripción quedan afuera,
  // que son justamente los céntimos con los que se armó el falso positivo del 5.85 de enero.
  const mudas = [
    { fecha: "2026-08-03", debito: 0, credito: 247.66, descripcion: "Descripción", fila: 5 },
    { fecha: "2026-08-11", debito: 0, credito: 259.33, descripcion: "Descripción", fila: 21 }
  ];
  eq(consumirTransitoPrevio(chq(), { Banistmo: mudas }, 0.01).pendientes.length, 1,
     "líneas sin descripción no arman un lote de cheques");

  // Y solo para partidas de CHEQUES: un depósito de tarjeta no se arma juntando días distintos.
  const tarjeta = [{ fecha: "2026-07-31", banco: "Banistmo", monto: 506.99, concepto: "DEPOSITO POR TARJETA VISA DEL 31/7/2026", comprobante: "", sentido: "credito" }];
  eq(consumirTransitoPrevio(tarjeta, { Banistmo: est() }, 0.01).pendientes.length, 1,
     "la excepción es del lote de cheques, no de cualquier partida");
});

/* ---- El reembolso de un cheque que quedo en circulacion ----
   19-mar-2026: queda en circulacion un cheque de 500.00. El 6-ago Banistmo acredita
   "CR TRANSFERENCIA ENTRE CUENTAS PROPIAS//PRP BOUTI A PETTY": el cheque nunca se cambio y quien lo giro
   devolvio la plata por transferencia, 140 dias despues.
   Dos cosas lo bloqueaban, y la ventana era la MENOS importante: poolDe() manda un cheque pendiente a
   poolDep, que son solo los creditos cuyo texto dice "DEPOSITO", asi que la linea no estaba en el pool y
   subir la ventana a 250 tampoco lo resolvia. */
test("el reembolso por transferencia descarga un cheque en circulación", () => {
  const chq = () => [{ fecha: "2026-03-19", banco: "Banistmo", monto: 500.00, concepto: "Cheque (detalle individual)", comprobante: "", sentido: "credito" }];
  const estReemb = () => [{ fecha: "2026-08-06", debito: 0, credito: 500.00, descripcion: "CR TRANSFERENCIA ENTRE CUENTAS PROPIAS//PRP BOUTI A PETTY DE BOUTI, SOCIEDAD ANO", fila: 7 }];
  eq(esReembolsoEstado("CR TRANSFERENCIA ENTRE CUENTAS PROPIAS//PRP BOUTI A PETTY"), true);
  eq(esDepositoEstado("CR TRANSFERENCIA ENTRE CUENTAS PROPIAS//PRP BOUTI A PETTY"), false,
     "por esto el crédito no estaba en el pool del cheque");

  const r = consumirTransitoPrevio(chq(), { Banistmo: estReemb() }, 0.01);
  eq(r.pendientes.length, 0, "el cheque se descarga");
  eq(r.compensadas.length, 1);
  eq(!!r.compensadas[0].reembolso, true, "y queda marcado como reembolso, no como depósito cobrado");

  // Candidato UNICO del lado del BANCO: con dos transferencias de 500.00 no se adivina cuál.
  const est2 = estReemb().concat([{ fecha: "2026-08-20", debito: 0, credito: 500.00, descripcion: "CR TRANSFERENCIA ENTRE CUENTAS PROPIAS//OTRA", fila: 30 }]);
  eq(consumirTransitoPrevio(chq(), { Banistmo: est2 }, 0.01).pendientes.length, 1, "con dos créditos iguales se deja pendiente");

  // Candidato UNICO del lado del RESUMEN: con dos cheques pendientes de 500.00 tampoco.
  const dos = chq().concat([{ fecha: "2026-04-10", banco: "Banistmo", monto: 500.00, concepto: "Cheque (detalle individual)", comprobante: "", sentido: "credito" }]);
  eq(consumirTransitoPrevio(dos, { Banistmo: estReemb() }, 0.01).pendientes.length, 2, "con dos cheques iguales se dejan los dos");

  // El texto del crédito tiene que decir que NO es un depósito normal.
  const estDep = () => [{ fecha: "2026-08-06", debito: 0, credito: 500.00, descripcion: "ACH De Un Tercero Cualquiera", fila: 7 }];
  eq(consumirTransitoPrevio(chq(), { Banistmo: estDep() }, 0.01).pendientes.length, 1,
     "un crédito que no se declara reembolso no descarga el cheque");

  // Y el importe EXACTO: nunca una combinación.
  const estParcial = () => [{ fecha: "2026-08-06", debito: 0, credito: 400.00, descripcion: "CR TRANSFERENCIA ENTRE CUENTAS PROPIAS//PRP BOUTI", fila: 7 },
                            { fecha: "2026-08-06", debito: 0, credito: 100.00, descripcion: "CR TRANSFERENCIA ENTRE CUENTAS PROPIAS//PRP BOUTI", fila: 8 }];
  eq(consumirTransitoPrevio(chq(), { Banistmo: estParcial() }, 0.01).pendientes.length, 1,
     "400 + 100 no arman el reembolso: se exige 1:1");
});

test("una partida del Paso 0 no puede consumir dos líneas del estado", () => {
  // 315.00 aparece dos veces en el estado y solo una vez en tránsito: solo una línea queda consumida.
  const est = [
    { fecha: "2026-01-05", debito: 0, credito: 315.00, descripcion: "DEPOSITO", fila: 36 },
    { fecha: "2026-01-06", debito: 0, credito: 315.00, descripcion: "DEPOSITO", fila: 40 }
  ];
  consumirTransitoPrevio([{ fecha: "2025-12-31", banco: "Banistmo", monto: 315.00, concepto: "cheque en transito", comprobante: "", sentido: "credito" }],
    { Banistmo: est }, 0.01);
  eq(est.filter(x => x._transitoUsado).length, 1, "solo una línea del estado se marca como usada");
});

/* ---- El asiento que acumula toda la tarjeta del mes ----
   El diario STG registra la VISA de enero completo en un solo asiento del 31 (5,543.17) mientras el banco
   la fue acreditando en 15 remisiones diarias. Sin esta pasada, las 15 salían como diferencia. */
const REMISIONES = [
  ["2026-01-06", 925.59], ["2026-01-10", 70.76], ["2026-01-12", 6.09], ["2026-01-14", 367.11],
  ["2026-01-16", 484.63], ["2026-01-17", 544.64], ["2026-01-19", 155.35], ["2026-01-20", 148.05],
  ["2026-01-21", 381.31], ["2026-01-22", 571.44], ["2026-01-23", 350.91], ["2026-01-26", 279.46],
  ["2026-01-28", 81.85],  ["2026-01-29", 445.22], ["2026-01-31", 730.76]
];
const estRemisiones = () => REMISIONES.map(([f, m], i) => (
  { fecha: f, debito: 0, credito: m, descripcion: "Remisión V/Mc 016005605 Liq. No. " + (3744856 + i), fila: 10 + i }));
const ACUM_NETO = 5543.17;

test("el asiento que acumula la VISA del mes cuadra contra sus remisiones diarias", () => {
  const diario = [{ fecha: "2026-01-31", debito: ACUM_NETO, credito: 0,
    descripcion: "DEPOSITOS POR TARJETA VISA STG DEL 1 AL 31 DE ENERO 2026.", referencia: "ME-00000001854", fila: 90 }];
  const c = conciliarBancoEstado(diario, estRemisiones(), 3, 0.01, { "2026-01-31": 35.84 });
  eq(c.faltanEnBanco.length, 0, "el acumulado queda cuadrado");
  eq(c.faltanEnDiario.length, 0, "y consume las 15 remisiones");
});

test("el acumulado también cuadra si el diario trae el BRUTO del período", () => {
  // Caja General registra el bruto (5,823.79 = 5,543.17 + 280.62 de retenciones del mes).
  const retDia = {};
  REMISIONES.forEach(([f], i) => { retDia[f] = [47.5, 3.64, 0.32, 18.62, 24.88, 27.79, 7.96, 6.76, 19.57, 29.32, 17.3, 14.32, 4.1, 22.7, 35.84][i]; });
  const diario = [{ fecha: "2026-01-31", debito: 5823.79, credito: 0,
    descripcion: "DEPOSITOS POR TARJETA VISA STG DEL 1 AL 31 DE ENERO 2026.", referencia: "ME-00000001854", fila: 90 }];
  const c = conciliarBancoEstado(diario, estRemisiones(), 3, 0.01, retDia);
  eq(c.faltanEnBanco.length, 0, "resta las retenciones del RANGO, no las de un día");
});

// El efectivo del día se enganchaba con cualquier crédito que coincidiera en importe — incluida una
// remisión de tarjeta. Se comió la Remisión V/Mc de 350.91 y dejó huérfano el acumulado del mes.
test("el efectivo del día no puede consumir una remisión de tarjeta", () => {
  const diario = [
    { fecha: "2026-01-23", debito: 300.91, credito: 0, descripcion: "DEPOSITO BRINKS DEL 23/01/2026", fila: 1 },
    { fecha: "2026-01-23", debito: 50.00,  credito: 0, descripcion: "DEPOSITO DEL 23/01/2026",        fila: 2 }
  ];
  // El único crédito que suma 350.91 es una remisión VISA: el efectivo NO debe tomarla.
  const estado = [{ fecha: "2026-01-23", debito: 0, credito: 350.91, descripcion: "Remisión V/Mc 016005605", fila: 20 }];
  const c = conciliarBancoEstado(diario, estado, 3, 0.01, null);
  eq(c.faltanEnBanco.length, 2, "el efectivo queda pendiente, no se cuadra contra la remisión");
  eq(c.faltanEnDiario.length, 1, "y la remisión sigue libre para su propio asiento");
});

// Un día sin ventas VISA (fila en cero en el informe) no tiene nada que compensar en el banco.
test("un día VISA en cero no genera hallazgo", () => {
  eq(paso4([{ fecha: "2026-01-30", bruto: 0, retenciones: 0, neto: 0 }], [], 3, 0.01).length, 0);
  eq(paso4([{ fecha: "2026-01-30", bruto: 100, retenciones: -5, neto: 95 }], [], 3, 0.01).length, 1);
});

// El banco parte un depósito en tránsito en varios créditos: 92.97 del 29-dic entró como 60.41 + 32.56.
/* ---- La combinación tiene que ser del MISMO día ----
   Permitir que una partida se arme con líneas de fechas distintas convierte cualquier importe chico en
   "compensado" a fuerza de sumar céntimos sueltos. El depósito de 5.85 del 06-dic se daba por cuadrado
   con 1.63 del 28-ene + 0.72 del 26-ene + 3.50 del 19-ene, y encima dejaba huérfanos esos tres. */
test("una partida no se arma sumando céntimos de días distintos", () => {
  const est = [
    { fecha: "2026-01-19", debito: 0, credito: 3.50, descripcion: "Descripción", fila: 20 },
    { fecha: "2026-01-26", debito: 0, credito: 0.72, descripcion: "Descripción", fila: 30 },
    { fecha: "2026-01-28", debito: 0, credito: 1.63, descripcion: "Descripción", fila: 40 }
  ];
  const r = consumirTransitoPrevio(
    [{ fecha: "2025-12-06", banco: "STG", monto: 5.85, concepto: "deposito en transito", comprobante: "ME-00000001799", sentido: "credito" }],
    { STG: est }, 0.01);
  eq(r.pendientes.length, 1, "sigue pendiente: 5.85 no está en el banco");
  eq(est.filter(x => x._transitoUsado).length, 0, "y no se come los depósitos de enero");
});

test("comboMismoDia solo acepta líneas de la misma fecha", () => {
  const pool = [
    { fecha: "2026-01-02", monto: 60.41, usado: false },
    { fecha: "2026-01-02", monto: 32.56, usado: false },
    { fecha: "2026-01-05", monto: 40.00, usado: false }
  ];
  const c = comboMismoDia(pool, "2025-12-29", 92.97, 366, 0.01, 3);
  eq(c.length, 2);
  eq(pool[c[0]].fecha, "2026-01-02");
  eq(pool[c[1]].fecha, "2026-01-02");
  // 100.41 = 60.41 + 40.00 existe, pero son días distintos: no se acepta.
  eq(comboMismoDia(pool, "2025-12-29", 100.41, 366, 0.01, 3), null);
});

test("una partida del Paso 0 puede compensar en varias líneas del estado", () => {
  const est = [
    { fecha: "2026-01-02", debito: 0, credito: 60.41, descripcion: "Descripción", fila: 3 },
    { fecha: "2026-01-02", debito: 0, credito: 32.56, descripcion: "Descripción", fila: 5 }
  ];
  const r = consumirTransitoPrevio(
    [{ fecha: "2025-12-29", banco: "STG", monto: 92.97, concepto: "deposito en transito", comprobante: "ME-00000001824", sentido: "credito" }],
    { STG: est }, 0.01);
  eq(r.pendientes.length, 0, "compensó partido en dos");
  eq(est.filter(x => x._transitoUsado).length, 2, "las dos líneas quedan consumidas");
});

/* ---- El total del Paso 0 tiene que ser el saldo inicial de Caja General ----
   Caja General es la cuenta puente: su saldo al arrancar el mes ES lo que quedó en tránsito del anterior. */
const P0_MIXTO = [
  { fecha: "2026-05-30", banco: "STG", monto: 470.00, concepto: "deposito en transito", comprobante: "", sentido: "credito" },
  { fecha: "2026-05-30", banco: "STG", monto: 1352.68, concepto: "deposito en transito", comprobante: "", sentido: "credito" },
  { fecha: "2026-05-27", banco: "Banistmo", monto: 282.72, concepto: "Cheque en circulacion", comprobante: "", sentido: "credito" }
];

test("el cuadre del Paso 0 deja fuera los cheques en circulación", () => {
  const c = cuadreSaldoInicialPaso0(P0_MIXTO, { inicial: 1822.68, fechaInicial: "2026-06-01" });
  cerca(c.total, 1822.68, "solo lo que pasa por Caja General");
  cerca(c.totalFuera, 282.72, "el cheque emitido no suma");
  eq(c.nFuera, 1);
  eq(c.ok, true, "cuadra");
});

test("el cuadre detecta que al resumen le faltan partidas", () => {
  const c = cuadreSaldoInicialPaso0(P0_MIXTO, { inicial: 2517.82, fechaInicial: "2026-06-01" });
  eq(c.ok, false);
  cerca(c.dif, -695.14, "negativo = al resumen le falta");
  if (!/faltan/.test(cuadreSaldoIniHtml(c))) throw new Error("el panel debe decir que faltan partidas");
});

test("el cuadre detecta que el resumen trae partidas de más", () => {
  const c = cuadreSaldoInicialPaso0(P0_MIXTO, { inicial: 1000, fechaInicial: "2026-06-01" });
  cerca(c.dif, 822.68, "positivo = sobra");
  if (!/de más/.test(cuadreSaldoIniHtml(c))) throw new Error("el panel debe decir que sobra");
});

test("un cheque emitido por referencia PAY tampoco suma", () => {
  const c = cuadreSaldoInicialPaso0(
    [{ fecha: "2026-05-30", banco: "Banistmo", monto: 500, concepto: "cheque", comprobante: "PAY0004133", sentido: "debito" }],
    { inicial: 0, fechaInicial: "2026-06-01" });
  cerca(c.total, 0); eq(c.ok, true);
});

test("sin saldo de Caja General no se puede cuadrar (no se inventa una alerta)", () => {
  eq(cuadreSaldoInicialPaso0(P0_MIXTO, null), null);
  eq(cuadreSaldoInicialPaso0(P0_MIXTO, { inicial: null }), null);
  eq(cuadreSaldoInicialPaso0([], { inicial: 100 }), null);
  eq(cuadreSaldoIniHtml(null), "");
});

// Un saldo acreedor en una cuenta puente de depósitos en tránsito es señal de otro problema.
test("el panel avisa aparte si el saldo inicial es negativo", () => {
  const h = cuadreSaldoIniHtml(cuadreSaldoInicialPaso0(P0_MIXTO, { inicial: -2469.06, fechaInicial: "2026-01-01" }));
  if (!/negativo/.test(h)) throw new Error("debe advertir del saldo negativo");
});

/* ---- Asiento de ajuste al saldo de apertura de Caja General ----
   Un saldo inicial NEGATIVO está en la columna crédito, y ahí no tiene sentido: todo lo que viene en
   tránsito es dinero ya registrado como depositado, o sea débito. Se corrige con un asiento fechado en el
   mes anterior (dentro del mes cambiaría el saldo final y dejaría el de apertura igual de mal). */
test("saldo inicial negativo → ajuste al DÉBITO por la diferencia completa", () => {
  const c = cuadreSaldoInicialPaso0(P0_MIXTO, { inicial: -2469.06, fechaInicial: "2026-01-01" });
  const a = ajusteCajaGeneral(c);
  eq(a.columna, "Débito");
  cerca(a.monto, 4291.74, "1,822.68 − (−2,469.06)");
  // El ejercicio anterior ya está declarado y no se toca: el ajuste entra en el período abierto.
  eq(a.fecha, "2026-01-01", "primer día del período que se revisa");
});

test("si el saldo se pasa, el ajuste va al CRÉDITO", () => {
  const a = ajusteCajaGeneral(cuadreSaldoInicialPaso0(P0_MIXTO, { inicial: 2517.82, fechaInicial: "2026-06-01" }));
  eq(a.columna, "Crédito");
  cerca(a.monto, 695.14);
  eq(a.fecha, "2026-06-01");
});

/* ---- El ajuste de apertura ya asentado ----
   Caso real: ME-00000002023, débito de 18,123.07 fechado el 01-ene. El navegador sigue mostrando el
   Balance Inicial viejo (lo calcula al corte), así que hay que sumarle los ajustes de apertura. */
test("un ajuste fechado el primer día del período corrige la apertura", () => {
  const diario = [
    { fecha: "2026-01-01", debito: 18123.07, credito: 0, descripcion: "ajusta saldo errado de la caja general al cierre 2025.", referencia: "ME-00000002023", fila: 2 },
    { fecha: "2026-01-02", debito: 0, credito: 56.49, descripcion: "ajuste en caja general movido de diciembre 2025", referencia: "ME-00000001827", fila: 12 }
  ];
  const p0 = [{ fecha: "2025-12-31", banco: "STG", monto: 15654.01, concepto: "deposito en transito", comprobante: "", sentido: "credito" }];
  const c = cuadreSaldoInicialPaso0(p0, { inicial: -2469.06, fechaInicial: "2026-01-01" }, diario);
  eq(c.ajustes.length, 1, "solo el del 01-ene; el del 02-ene es movimiento del mes");
  cerca(c.totalAjustes, 18123.07);
  cerca(c.apertura, 15654.01, "−2,469.06 + 18,123.07");
  eq(c.ok, true, "con el ajuste, cuadra");
  eq(ajusteCajaGeneral(c), null, "y ya no se propone otro");
});

test("un ajuste al crédito en la apertura resta", () => {
  const diario = [{ fecha: "2026-06-01", debito: 0, credito: 529.18, descripcion: "ajuste de apertura", referencia: "ME-1", fila: 2 }];
  const c = cuadreSaldoInicialPaso0(P0_MIXTO, { inicial: 2351.86, fechaInicial: "2026-06-01" }, diario);
  cerca(c.totalAjustes, -529.18);
  cerca(c.apertura, 1822.68);
  eq(c.ok, true);
});

test("sin diario, el cuadre usa el Balance Inicial tal cual", () => {
  const c = cuadreSaldoInicialPaso0(P0_MIXTO, { inicial: 1822.68, fechaInicial: "2026-06-01" });
  eq(c.ajustes.length, 0);
  cerca(c.apertura, 1822.68);
  eq(c.ok, true);
});

test("si el Paso 0 cuadra no se propone ningún ajuste", () => {
  eq(ajusteCajaGeneral(cuadreSaldoInicialPaso0(P0_MIXTO, { inicial: 1822.68, fechaInicial: "2026-06-01" })), null);
  eq(ajusteCajaGeneral(null), null);
  eq(ajusteHtml(null, []), "");
});

test("los asientos que ya dicen 'ajuste' se listan para no duplicarlos", () => {
  const diario = [
    { fecha: "2026-01-02", debito: 0, credito: 56.49, descripcion: "ajuste en caja general movido de diciembre 2025", referencia: "ME-00000001827", fila: 4 },
    { fecha: "2026-01-05", debito: 100, credito: 0, descripcion: "DEPOSITO BRINKS", referencia: "ME-00000001829", fila: 9 }
  ];
  const y = ajustesEnCajaGeneral(diario);
  eq(y.length, 1, "solo el que dice ajuste");
  eq(y[0].columna, "Crédito");
  cerca(y[0].monto, 56.49);
  const c = cuadreSaldoInicialPaso0(P0_MIXTO, { inicial: -2469.06, fechaInicial: "2026-01-01" });
  if (!/56\.49/.test(ajusteHtml(c, y))) throw new Error("el panel debe mostrar el ajuste ya registrado");
});

/* ---- Archivo equivocado en la casilla ----
   Se identifica por el CONTENIDO, no por el nombre. Un archivo en la casilla que no le toca no siempre
   revienta: a veces el parser devuelve vacío y el paso sale "sin diferencias" con media información menos. */
const NAV = (cuenta) => [
  [null, "Account", "Fecha", "Referencia", "Ref. Sec", "Fuente", "Descripción", "Guardado Por"],
  [null, cuenta, "2026-01-02", "ME-1", null, "MAN-ENTRY", "DEPOSITO", "IRIS"]
];
const EST_BANISTMO = [["Cuenta", "Fecha", "Hora", "Cheque", "Descripción", "Débito", "Crédito", "Saldo", "Signo"],
                      ["011", "2026-01-02", "03:15", "0", "DB COMISION", "1.5", "0", "12180.32", "D"]];
const EST_STG = [["Fecha", "Descripción", "Débitos(-)", "Créditos(+)", "Balance"],
                 ["2026-01-02", "Remisión V/Mc", "0", "155.35", "1000.00"]];
const EST_BG = [["Fecha", "Referencia", "Transacción", "Descripción", "Débito", "Crédito", "Saldo total"],
                ["2026-01-31", "305", "50", "COMISION MENSUAL", 5.35, 0, 983.95]];

test("identifica cada archivo por su contenido", () => {
  eq(identificarArchivo(NAV("[1.1.8] Caja General")), "diarioCaja");
  eq(identificarArchivo(NAV("[1.1.1.10] St. Georges Bank")), "diarioStg");
  eq(identificarArchivo(NAV("[1.1.1.5] Banistmo")), "diarioBanistmo");
  eq(identificarArchivo(NAV("[2.3.1.4] Retencion a empleados por pagar")), "retenciones");
  eq(identificarArchivo([["FECHA", "BANCO", "MONTO", "CONCEPTO", "COMPROBANTE"]]), "transitoPrevio");
  eq(identificarArchivo(EST_STG), "estado");
  eq(identificarArchivo([["hola"], ["mundo"]]), null);
});

test("cada estado de cuenta se reconoce por su encabezado", () => {
  eq(bancoDeEstado(EST_BANISTMO), "banistmo");
  eq(bancoDeEstado(EST_STG), "stg");
  eq(bancoDeEstado(EST_BG), "bancogeneral", "Saldo total, antes que Saldo a secas");
});

test("el archivo correcto en su casilla pasa", () => {
  eq(validarArchivoParaCasilla("diarioCaja", NAV("[1.1.8] Caja General")), null);
  eq(validarArchivoParaCasilla("estStg", EST_STG), null);
  eq(validarArchivoParaCasilla("estBanistmo", EST_BANISTMO), null);
});

test("el archivo equivocado se rechaza diciendo qué es", () => {
  const e = validarArchivoParaCasilla("diarioCaja", NAV("[1.1.1.5] Banistmo"));
  if (!/^Archivo equivocado/.test(e)) throw new Error("debe arrancar con 'Archivo equivocado'");
  if (!/navegador de Banistmo/.test(e)) throw new Error("debe decir qué se subió");
  if (!/va el navegador de Caja General/.test(e)) throw new Error("y qué iba ahí");
});

// El parser de Banistmo es tolerante ("Débitos" contiene "Débito"), así que sin mirar el encabezado
// completo el estado de STG pasaba en la casilla de Banistmo sin chistar.
test("un estado de cuenta no pasa por el de otro banco", () => {
  if (!validarArchivoParaCasilla("estBanistmo", EST_STG)) throw new Error("STG no va en Banistmo");
  if (!validarArchivoParaCasilla("estStg", EST_BANISTMO)) throw new Error("Banistmo no va en STG");
  if (!validarArchivoParaCasilla("estBanistmo", EST_BG)) throw new Error("Banco General no va en Banistmo");
});

test("un archivo irreconocible se rechaza", () => {
  const e = validarArchivoParaCasilla("reporte", [["cualquier", "cosa"], [1, 2]]);
  if (!/no se reconoce el formato/.test(e)) throw new Error("debe decir que no lo reconoce");
});

test("una casilla sin firma conocida no se valida", () => {
  eq(validarArchivoParaCasilla("otraCosa", [["x"]]), null);
});

/* ---- El Paso 0 necesita los estados de cuenta ----
   Sin ellos no hay contra qué cotejar y TODAS las partidas salen como pendientes. Ese resultado se
   arrastra al resumen del mes siguiente: enero devolvía 22 partidas por 17,225.11 en vez de 10 por
   4,221.14, con las 12 que ya habían compensado adentro. Pasaba al ejecutar el Paso 1 antes de subir los
   estados: el Paso 0 quedaba calculado sin ellos y no se recalculaba nunca más. */
test("sin estados de cuenta, el Paso 0 avisa que no pudo cotejar nada", () => {
  const p0 = [
    { fecha: "2025-12-31", banco: "Banistmo", monto: 1341.20, concepto: "visa en transito", comprobante: "ME-1", sentido: "credito" },
    { fecha: "2025-12-30", banco: "Banistmo", monto: 80.00, concepto: "cheque en transito", comprobante: "ME-2", sentido: "credito" }
  ];
  const h = paso0(p0, [], [], null, 3, 0.01);
  const avisos = h.filter(x => x.clase === "aviso");
  eq(avisos.length, 1, "tiene que avisar");
  if (!/sin estados de cuenta/i.test(avisos[0].texto)) throw new Error("y decir por qué");
  eq(h.filter(x => esEnTransito(x) && /aún NO compensó/.test(x.texto)).length, 2, "las dos quedan pendientes");
});

test("con estados de cuenta no avisa y las partidas compensan", () => {
  const p0 = [{ fecha: "2025-12-31", banco: "Banistmo", monto: 1341.20, concepto: "visa en transito", comprobante: "ME-1", sentido: "credito" }];
  const est = [{ fecha: "2026-01-02", debito: 0, credito: 1341.20, descripcion: "CR REMISION - V/MC", fila: 5 }];
  const h = paso0(p0, est, [], null, 3, 0.01);
  eq(h.filter(x => x.clase === "aviso").length, 0);
  eq(h.filter(x => /aún NO compensó/.test(x.texto)).length, 0, "compensó");
});

/* ---- El navegador de Caja General recortado ----
   El de febrero llegó sin la etiqueta "Balance Inicial (fecha):" y sin las filas de totales del final:
   quedó solo el importe suelto en la primera fila. Sin esa cifra no corre el cuadre del Paso 0, que es
   justo el control que avisa si el resumen en tránsito trae partidas de más o de menos. */
test("recupera el saldo de apertura aunque falte su etiqueta", () => {
  const rows = [
    [null, null, null, null, null, null, null, null, null, null, null, null, "B/ 18,134.77", null, null],
    [null, "Account", "Fecha", "Referencia", "Ref. Sec", "Fuente", "Descripción"],
    [null, "[1.1.8] Caja General", "2026-02-02", "ME-1", null, "MAN-ENTRY", "DEPOSITO", null, null, null, null, null, null, "B/ 0.00", "B/ 265.00"]
  ];
  const s = parseSaldoCajaGeneral(rows);
  cerca(s.inicial, 18134.77);
  eq(s.inicialInferido, true, "queda marcado como inferido, no leído de su etiqueta");
});

test("la etiqueta real gana sobre la inferencia", () => {
  const s = parseSaldoCajaGeneral([["Balance Inicial (2026-01-01):", null, "-B/ 2,469.06"]]);
  cerca(s.inicial, -2469.06);
  eq(!!s.inicialInferido, false);
});

test("no se inventa un saldo donde no lo hay", () => {
  // Una fila de encabezado con varias celdas de texto no es un saldo.
  eq(parseSaldoCajaGeneral([[null, "Account", "Fecha", "Referencia"], [null, "[1.1.8] Caja General"]]), null);
  eq(parseSaldoCajaGeneral([["Reporte de Caja General"]]), null);
  eq(parseSaldoCajaGeneral([]), null);
});

/* ---- Diferencias que se cancelan entre sí ----
   Caso real de febrero: los cheques del 11 (255.60+164.08+292.62+273.49 = 985.79) se depositaron el 12,
   el diario los registró ese día en dos asientos y el reporte solo puso 273.49 en su columna Cheque.
   Salían tres diferencias que son la misma partida vista tres veces, y suman cero. */
const D_FEB = () => [
  { fecha: "2026-02-12", banco: "Banistmo", monto: -712.30, clase: "diff", texto: "Diferencia Banistmo 2026-02-12", fuente: "x" },
  { fecha: "2026-02-11", banco: "Banistmo", monto: 985.79, clase: "diff", texto: "Cheques Banistmo 2026-02-11", fuente: "x" },
  { fecha: "2026-02-12", banco: "Banistmo", monto: -273.49, clase: "diff", texto: "Cheques Banistmo 2026-02-12", fuente: "x" }
];

test("tres diferencias que suman cero se colapsan en un aviso", () => {
  const r = colapsarCompensados(D_FEB(), 0.01);
  eq(r.length, 1, "las tres se reemplazan por uno solo");
  eq(r[0].clase, "aviso");
  eq(esNoRojo(r[0]), true, "ya no es una diferencia");
  cerca(r[0].monto, 985.79, "el monto es el bruto de la partida");
  if (!/se cancelan entre sí/.test(r[0].texto)) throw new Error("debe explicar por qué");
  ["985.79", "-712.30", "-273.49"].forEach(m => {
    if (!r[0].texto.includes(m)) throw new Error("debe nombrar las tres: falta " + m);
  });
});

test("dos diferencias opuestas también se colapsan", () => {
  const r = colapsarCompensados([
    { fecha: "2026-02-11", banco: "STG", monto: 300, clase: "diff", texto: "a", fuente: "x" },
    { fecha: "2026-02-12", banco: "STG", monto: -300, clase: "diff", texto: "b", fuente: "x" }
  ], 0.01);
  eq(r.length, 1);
  eq(r[0].clase, "aviso");
});

test("no se colapsan diferencias de bancos distintos", () => {
  const r = colapsarCompensados([
    { fecha: "2026-02-11", banco: "STG", monto: 300, clase: "diff", texto: "a", fuente: "x" },
    { fecha: "2026-02-11", banco: "Banistmo", monto: -300, clase: "diff", texto: "b", fuente: "x" }
  ], 0.01);
  eq(r.length, 2, "el cruce entre bancos lo maneja aparte el swap de banco");
});

test("no se colapsan diferencias separadas por semanas", () => {
  const r = colapsarCompensados([
    { fecha: "2026-02-02", banco: "STG", monto: 300, clase: "diff", texto: "a", fuente: "x" },
    { fecha: "2026-02-25", banco: "STG", monto: -300, clase: "diff", texto: "b", fuente: "x" }
  ], 0.01);
  eq(r.length, 2, "un corrimiento de fecha es de días, no de 23 días");
});

test("las diferencias que NO se cancelan quedan intactas", () => {
  const h = [
    { fecha: "2026-02-11", banco: "STG", monto: 300, clase: "diff", texto: "a", fuente: "x" },
    { fecha: "2026-02-12", banco: "STG", monto: -250, clase: "diff", texto: "b", fuente: "x" }
  ];
  eq(colapsarCompensados(h, 0.01).length, 2);
  eq(colapsarCompensados([], 0.01).length, 0);
});

test("solo se colapsan diferencias, no lo que ya era aviso o tránsito", () => {
  const h = [
    { fecha: "2026-02-11", banco: "STG", monto: 300, clase: "en_transito", texto: "a", fuente: "x" },
    { fecha: "2026-02-12", banco: "STG", monto: -300, clase: "aviso", texto: "b", fuente: "x" }
  ];
  eq(colapsarCompensados(h, 0.01).length, 2);
});

/* ---- Faltantes, sobrantes y ajustes ----
   No son un método de pago ni un depósito, pero mueven el saldo de Caja General en su propio diario. */
test("el asiento partido en dos líneas no cuenta doble", () => {
  // El navegador trae el faltante como dos líneas de Caja General con la MISMA referencia: una al débito
  // y otra al crédito, del mismo importe. El faltante es 0.20, ni 0.40 ni 0.
  const diario = [
    { fecha: "2026-06-02", debito: 0, credito: 0.20, descripcion: "FALTANTE DEL 02/6/2026", referencia: "ME-00000001961", fila: 43 },
    { fecha: "2026-06-02", debito: 0.20, credito: 0, descripcion: "FALTANTE DEL 02/06/2026", referencia: "ME-00000001961", fila: 57 }
  ];
  const d = faltSobrDiario(diario);
  eq(d.length, 1, "un comprobante, no dos");
  cerca(d[0].monto, 0.20);
  eq(d[0].tipo, "FALTANTE");
});

test("un asiento de una sola línea se toma tal cual", () => {
  const d = faltSobrDiario([{ fecha: "2026-01-21", debito: 0, credito: 0.75, descripcion: "FALTANTE DEL 21/01/2026", referencia: "ME-1", fila: 9 }]);
  eq(d.length, 1);
  cerca(d[0].monto, 0.75);
});

test("un faltante reportado y no asentado es diferencia", () => {
  const c = cotejarFaltantesSobrantes(
    [{ fecha: "2026-01-21", cajera: "ANA", tipo: "FALTANTE", monto: 5.00 }], [], 0.01);
  eq(c.length, 1);
  eq(c[0].clase, "monto");
  cerca(c[0].dif, -5.00, "el diario no tiene nada");
});

test("un asiento sin respaldo en el reporte también es diferencia", () => {
  const c = cotejarFaltantesSobrantes([], [{ fecha: "2026-01-10", tipo: "FALTANTE", tipos: ["FALTANTE"], monto: 3.00 }], 0.01);
  eq(c.length, 1);
  cerca(c[0].dif, 3.00);
});

test("si el importe cuadra pero la etiqueta no, es aviso y no diferencia", () => {
  const c = cotejarFaltantesSobrantes(
    [{ fecha: "2026-06-27", cajera: "EIRA", tipo: "SOBRANTE", monto: 0.01 }],
    [{ fecha: "2026-06-27", tipo: "AMBOS", tipos: ["FALTANTE", "SOBRANTE"], monto: 0.01 }], 0.01);
  eq(c.length, 1);
  eq(c[0].clase, "etiqueta", "el importe cuadra: lo que falla es la descripción");
});

test("lo que cuadra no genera nada", () => {
  eq(cotejarFaltantesSobrantes(
    [{ fecha: "2026-01-21", tipo: "FALTANTE", monto: 0.75 }],
    [{ fecha: "2026-01-21", tipo: "FALTANTE", tipos: ["FALTANTE"], monto: 0.75 }], 0.01).length, 0);
});

test("los ajustes del mes se listan; los de apertura no (los cuenta el Paso 0)", () => {
  const diario = [
    { fecha: "2026-01-01", debito: 18123.07, credito: 0, descripcion: "ajusta saldo errado de la caja general al cierre 2025.", referencia: "ME-00000002023", fila: 2 },
    { fecha: "2026-01-02", debito: 0, credito: 56.49, descripcion: "ajuste en caja general movido de diciembre 2025", referencia: "ME-00000001827", fila: 12 }
  ];
  const a = ajustesDelMes(diario, "2026-01-01");
  eq(a.length, 1, "solo el del 02-ene");
  cerca(a[0].monto, 56.49);
  eq(a[0].columna, "Crédito");
  eq(ajustesDelMes(diario, null).length, 2, "sin fecha de apertura, se listan los dos");
});

test("un ajuste en Caja General se reporta como aviso, no como diferencia", () => {
  const diario = [{ fecha: "2026-01-02", debito: 0, credito: 56.49, descripcion: "ajuste en caja general", referencia: "ME-1", fila: 12 }];
  const h = paso1([], diario, null, 0.01, [], "2026-01-01");
  eq(h.length, 1);
  eq(h[0].clase, "aviso");
  eq(esNoRojo(h[0]), true, "no bloquea el cierre");
});

/* ---- Las SALIDAS del banco quedan fuera del alcance ----
   Este módulo coteja lo que pasa por Caja General. Los pagos (cheques emitidos, ACH, planillas) y los
   cargos propios del banco (comisiones, ITBMS, retenciones, timbres) salen directo de la cuenta sin tocar
   Caja General: no se concilian, pero se cuenta lo que quedó fuera para que la exclusión sea explícita. */
const DIARIO_SALIDAS = [
  { fecha: "2026-01-26", debito: 0, credito: 1589.71, descripcion: "SEGUNDA QUINCENA DE ENERO 2026", referencia: "ME-00000001851", fila: 30 },
  { fecha: "2026-01-30", debito: 0, credito: 551.29, descripcion: "INDUSTRIAS MODERNAS, S.A. - Pago:PAY0004121", referencia: "PAY0004121", fila: 40 },
  { fecha: "2026-01-31", debito: 0, credito: 100, descripcion: "CARGOS BANCARIOS 45.27", referencia: "ME-1", fila: 50 },
  { fecha: "2026-01-05", debito: 920, credito: 0, descripcion: "DEPOSITO BRINKS DEL 05/01/2026", referencia: "ME-2", fila: 9 }
];
const ESTADO_SALIDAS = [
  { fecha: "2026-01-05", debito: 60, credito: 0, descripcion: "DB COMISION POR TRANSACCION DE ACH", fila: 3 },
  { fecha: "2026-01-14", debito: 237.68, credito: 0, descripcion: "Cheque 7831", fila: 8 },
  { fecha: "2026-06-30", debito: 30, credito: 0, descripcion: "DB COMISIÃ“N POR BAJO SALDO//COBRO COM JUN 26", fila: 9 },
  { fecha: "2026-01-02", debito: 0, credito: 1341.20, descripcion: "CR REMISION - V/MC", fila: 5 }
];

test("las salidas se cuentan pero no se cotejan", () => {
  const r = resumenSalidas(DIARIO_SALIDAS, ESTADO_SALIDAS);
  eq(r.pagos.n, 3, "los 3 créditos del diario; el débito Brinks es una entrada");
  cerca(r.pagos.total, 2241.00);
  eq(r.cargos.n, 3, "los 3 débitos del estado; el crédito de remisión es una entrada");
  cerca(r.cargos.total, 327.68);
});

test("un cheque emitido que el banco cobró no genera diferencia", () => {
  // "Cheque 7831" sale de la cuenta bancaria, no de Caja General: no es de este módulo.
  const h = paso3([], [], [], ESTADO_SALIDAS, null, null, 3, 0.01, null, null);
  eq(h.filter(x => (x.clase || "diff") === "diff" && /7831/.test(x.texto)).length, 0);
});

test("la exclusión de salidas se informa, no se descarta en silencio", () => {
  const h = paso3([], [], [], ESTADO_SALIDAS, null, null, 3, 0.01, null, null);
  const inf = h.filter(esInformativo);
  if (!inf.length) throw new Error("debe quedar constancia de lo que se dejó fuera");
  if (!/no se cotejan en este módulo/.test(inf[0].texto)) throw new Error("y decir por qué");
  // Ninguna SALIDA es diferencia roja. (El crédito de remisión del fixture sí lo es: es una entrada
  // que llegó al banco sin respaldo en el diario, y eso sí es de este módulo.)
  const rojasSalida = h.filter(x => !esNoRojo(x) && /Cheque 7831|COMISI/i.test(x.texto || ""));
  eq(rojasSalida.length, 0, "ni el cheque emitido ni las comisiones cuentan como diferencia");
});

test("lo que ya compensó se lista como tránsito ENTRANTE, no como pendiente", () => {
  const h = paso0(P0_VISA, EST_VISA(), [], null, 3, 0.01);
  eq(h.filter(x => esEnTransito(x) && /mes anterior/i.test(x.motivo || "")).length, 2, "se deja la traza");
  eq(h.filter(x => /aún NO compensó/.test(x.texto)).length, 0, "ninguna sigue pendiente");
});

/* =========================================================================
   6. E2E con el archivo real (se saltan si el archivo no está)
   ========================================================================= */
grupo("Extremo a extremo (archivo real)");

const ARCHIVO = "C:/Users/50762/Desktop/ARCHIVOS EMPRESA FAMILIAR/CONTAB/MI ASISTENTE CONTABLE/Petty Junio 2026/retenciones a empleados por pagar enero a junio 2026 petty.xlsx";
const PASO0 = [
  { fecha: "", concepto: "Son Import", monto: 120 },
  { fecha: "", concepto: "Refresquería", monto: 87.71 },
  { fecha: "", concepto: "Banco - Yennifer", monto: 63.27 }
];

if (!fs.existsSync(ARCHIVO)) {
  console.log("  – omitidas: no se encontró el archivo de datos");
} else {
  const wb = XLSX.read(fs.readFileSync(ARCHIVO), { type: "buffer", cellDates: true });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
  rows.hojas = {};
  wb.SheetNames.forEach(n => { rows.hojas[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null }); });
  const parsed = parseRetenciones(rows);
  const net = netearRetenciones(parsed.movs, PASO0);

  test("cuadra contra el Balance Final que declara el archivo", () => {
    const c = cuadreRetenciones(parsed, net);
    const malos = c.controles.filter(x => !x.ok).map(x => x.nombre).join("; ");
    eq(malos, "", "controles que fallan");
    eq(c.duplicados.length, 0, "duplicados");
  });

  test("totales del período", () => {
    cerca(net.totalDesc, 6834.86, "descontado");
    cerca(net.totalPago, 6020.29, "pagado");
    cerca(net.totalDesc - net.totalPago + net.totalSaldoIni, 1085.55, "pendiente total");
  });

  test("invariante por destino (pendientes − pagos sin descuento = desc + ini − pagado)", () => {
    Object.keys(net.porDestino).forEach(d => {
      const x = net.porDestino[d], det = net.detalle[d];
      const pend = det.pendientes.reduce((a, b) => a + b.monto, 0);
      const sin = det.pagosSinDesc.reduce((a, b) => a + b.monto, 0);
      cerca(pend - sin, x.desc + (x.saldoIni || 0) - x.pago, d);
    });
  });

  // Hallazgo: la Ñ rota ("MU?OZ") impedía imputar PAY0004115 y PAY0004244 a Yenifer.
  test("Yenifer: todos sus pagos de banco se le imputan (ninguno queda sin identificar)", () => {
    const L = libroMayorRet(net, "YENIFER MUNOZ", "Banco / Préstamo");
    if (!L.filas.some(f => /PAY0004115/.test(f.ref || ""))) throw new Error("falta PAY0004115");
    if (!L.filas.some(f => /PAY0004244/.test(f.ref || ""))) throw new Error("falta PAY0004244");
    cerca(L.totalPago, 885.78, "pagos imputados a Yenifer");
    // 15 obligaciones (apertura del Paso 0 + 14 quincenas) contra 14 pagadas → queda una quincena.
    cerca(L.totalRet, 949.05, "retenido + apertura");
    cerca(L.saldo, 63.27, "queda pendiente una quincena");
  });
  test("ningún pago de banco queda sin identificar el empleado", () => {
    const sinId = (net.pag["Banco / Préstamo"] || []).filter(p => p.sub === "(sin identificar)");
    eq(sinId.length, 0, "pagos sin empleado identificado");
  });

  // Hallazgo: el typo "ESTHER VILLAREAL" (una R) dejaba PAY0004405 fuera del libro.
  test("Esther: el pago con typo en el nombre igual se le imputa", () => {
    const L = libroMayorRet(net, "ESTHER VILLARREAL", "Banco / Préstamo");
    if (!L.filas.some(f => /PAY0004405/.test(f.ref || ""))) throw new Error("falta PAY0004405");
  });

  // Hallazgo: la 1ra quincena de marzo quedó sin pagar mientras se pagaron quincenas posteriores.
  test("Itza: se detecta la retención saltada ME-00000001897", () => {
    const s = (net.saltadas || []).find(x => /1897/.test(x.ref || ""));
    if (!s) throw new Error("no se detectó la saltada");
    cerca(s.monto, 94.13, "monto");
  });

  // Hallazgo: ':' pegado al monto + concepto y empleado en la misma línea.
  test("ME-00000001970 se desglosa por empleado (no queda '(sin detalle)')", () => {
    const lineas = (net.ded["Son Import"] || []).filter(x => /1970/.test(x.ref || ""));
    if (lineas.length < 5) throw new Error("solo " + lineas.length + " líneas");
    if (lineas.some(x => x.emp === "(sin detalle)")) throw new Error("quedó sin detalle");
    cerca(lineas.reduce((a, b) => a + b.monto, 0), 80, "suma del comprobante");
  });

  test("libro por acreedor coincide con el resumen por destino", () => {
    [["Son Import", "Son Import"], ["Refresquería", "Refresquería"],
     ["COOPERATIVA", "Cooperativa / Ahorro"], ["CASA DE FUNERALES", "Casa de Funerales"]].forEach(([q, d]) => {
      const L = libroMayorRet(net, q), x = net.porDestino[d];
      cerca(L.saldo, x.desc + (x.saldoIni || 0) - x.pago, q);
    });
  });

  test("libro por persona coincide con el detalle de pendientes (Banco)", () => {
    const g = {};
    net.detalle["Banco / Préstamo"].pendientes.forEach(p => { (g[p.sub || "?"] = g[p.sub || "?"] || []).push(p); });
    Object.keys(g).forEach(emp => {
      const L = libroMayorRet(net, emp, "Banco / Préstamo");
      cerca(L.saldo, g[emp].reduce((a, b) => a + b.monto, 0), emp);
    });
  });

  test("cada pago global se reparte y la suma de lo aplicado da el monto del pago", () => {
    (net.aplicaciones || []).forEach(a => {
      cerca(a.lotes.reduce((s, l) => s + l.monto, 0), a.monto, a.ref);
    });
  });

  test("los comprobantes sin detalle se detectan y traen sugerencia cuando existe patrón", () => {
    if (!net.sinDetalle.length) throw new Error("con este archivo debería haber comprobantes sin detalle");
    if (net.sinDetalle.some(s => /1970/.test(s.ref))) throw new Error("ME-1970 ya no debería estar");
  });
}

/* ---- De qué está hecho el saldo de Caja General ----
   El saldo contable al cierre NO es el tránsito: arrastra la apertura que ya compensó en el banco (nadie
   la da de baja de la cuenta) y las retenciones de tarjeta (la venta entra bruta, el depósito sale neto). */
test("el desglose del saldo de Caja General suma el saldo final", () => {
  // Apertura efectiva = Balance Inicial (−2,469.06) + ajuste ME-00000002023 (18,123.07) = 15,654.01.
  // De ahí sale lo que compensó y todavía no se descargó: 15,654.01 − 2,650.04 pendientes.
  STATE.transitoPrevio = null; STATE.diarioCaja = null;
  STATE.saldoCajaGeneral = { inicial: 15654.01, movimiento: 20660.32, final: 18191.26, fechaFinal: "2026-01-31" };
  STATE.results = {
    paso0: [
      { clase: "en_transito", motivo: "compensó — venía del mes anterior", monto: 13003.97, concepto: "x", texto: "x" },
      { clase: "en_transito", motivo: "aún pendiente de compensar", banco: "Banistmo", monto: 2650.04, concepto: "cheque", texto: "x" }
    ],
    paso2: [{ clase: "en_transito", motivo: "último día del mes", banco: "STG", monto: 1571.10, concepto: "tarjeta", texto: "x" }]
  };
  const d = desgloseSaldoCaja();
  // Dentro de Caja General solo sigue lo que no tiene asiento de salida: el item de tarjeta del Paso 2
  // nace de un CREDITO de Caja General, o sea que ya salio de la cuenta y va del lado del banco.
  cerca(d.transito, 2650.04, "solo lo pendiente del Paso 0");
  cerca(d.compenso, 13003.97, "la apertura que ya compensó");
  cerca(d.resto, 2537.25, "el resto del movimiento (retenciones + lo salido sin compensar)");
  cerca(d.transito + d.compenso + d.resto, d.final, "las tres partes dan el saldo final");
});

test("sin saldo final no hay desglose que mostrar", () => {
  STATE.saldoCajaGeneral = null;
  eq(desgloseSaldoCaja(), null);
  eq(desgloseSaldoCajaHtml(), "");
  STATE.saldoCajaGeneral = { inicial: 100, final: null };
  eq(desgloseSaldoCaja(), null);
});


/* ---- El resumen en tránsito toma TODOS los pasos ----
   Cada paso ve una parte distinta y ninguno lo ve entero. El Paso 2 rutea desde Caja General por banco,
   así que no ve el efectivo (Brinks y ventanilla no llevan etiqueta de banco): eso solo aparece en el
   Paso 3. En enero quedaban fuera 1,354.25 en cinco partidas del 28 al 31 (ME-1850/52/53/54). */
test("el efectivo que solo ve el Paso 3 entra al resumen", () => {
  STATE.results = {
    paso0: [{ clase: "en_transito", motivo: "aún pendiente de compensar", banco: "Banistmo", fecha: "2025-12-22", monto: 435.71, concepto: "cheque", texto: "x" }],
    paso2: [{ clase: "en_transito", motivo: "último día del mes", banco: "STG", fecha: "2026-01-31", monto: 246.20, concepto: "DEPOSITO POR TARJETA CLAVE STG", texto: "x" }],
    paso3: [
      { clase: "en_transito", motivo: "depósito de fin de mes", banco: "STG", fecha: "2026-01-28", monto: 405.00, concepto: "DEPOSITO BRINKS DEL 28/01/2026", texto: "x" },
      { clase: "en_transito", motivo: "último día del mes", banco: "STG", fecha: "2026-01-31", monto: 1.95, concepto: "DEPOSITO DEL 31/01/2026", texto: "x" }
    ]
  };
  const it = recolectarEnTransito();
  eq(it.length, 4, "las dos del Paso 3 se suman");
  cerca(it.reduce((a, b) => a + b.monto, 0), 1088.86);
  // El 1.95 es del mismo día y banco que el 246.20 pero es otra partida: no se debe tapar.
  if (!it.some(x => Math.abs(x.monto - 1.95) < 0.001)) throw new Error("el 1.95 tiene que estar");
});

test("una partida que dos pasos ven no se cuenta dos veces", () => {
  // El Paso 2 la ve partida (detalle de cheques) y el Paso 3 entera (un asiento del diario).
  STATE.results = {
    paso2: [
      { clase: "en_transito", motivo: "último día del mes", banco: "Banistmo", fecha: "2026-01-31", monto: 181.13, concepto: "Cheque", texto: "x" },
      { clase: "en_transito", motivo: "último día del mes", banco: "Banistmo", fecha: "2026-01-31", monto: 336.18, concepto: "Cheque", texto: "x" }
    ],
    paso3: [{ clase: "en_transito", motivo: "último día del mes", banco: "Banistmo", fecha: "2026-01-31", monto: 517.31, concepto: "DEPOSITO DE BANISTMO CK", texto: "x" }]
  };
  const it = recolectarEnTransito();
  eq(it.length, 2, "el 517.31 ya está cubierto por 181.13 + 336.18");
  cerca(it.reduce((a, b) => a + b.monto, 0), 517.31);
});

test("dos partidas iguales del MISMO paso no se tapan entre sí", () => {
  STATE.results = { paso2: [
    { clase: "en_transito", motivo: "cheque pendiente por cambiar", banco: "Banistmo", fecha: "2026-02-27", monto: 90.00, concepto: "Cheque", texto: "x" },
    { clase: "en_transito", motivo: "cheque pendiente por cambiar", banco: "Banistmo", fecha: "2026-02-27", monto: 90.00, concepto: "Cheque", texto: "x" }
  ]};
  const it = recolectarEnTransito();
  eq(it.length, 2, "son dos cheques reales");
  cerca(it.reduce((a, b) => a + b.monto, 0), 180.00);
});

test("recolectar dos veces seguidas da lo mismo", () => {
  STATE.results = { paso2: [{ clase: "en_transito", motivo: "x", banco: "STG", fecha: "2026-01-31", monto: 100, concepto: "y", texto: "x" }],
                    paso3: [{ clase: "en_transito", motivo: "x", banco: "STG", fecha: "2026-01-31", monto: 100, concepto: "y", texto: "x" }] };
  const a = recolectarEnTransito().length, b = recolectarEnTransito().length;
  eq(a, 1); eq(b, 1, "el marcador de dedupe no se arrastra entre llamadas");
});


/* ---- El tilde de "corregido" sigue a su partida ----
   Se guardaba con la POSICIÓN del hallazgo ("paso0_3"). Al recalcular un paso la lista cambia de orden y
   de tamaño, así que los tildes quedaban aplicados a otras partidas y el Excel exportaba "Corregido: Sí"
   sobre una que nadie revisó. La clave ahora es el contenido. */
const H = (fecha, banco, monto, concepto) => ({ fecha, banco, monto, concepto, texto: "x", clase: "en_transito" });

test("la clave de un hallazgo no depende de su posición", () => {
  const lista1 = [H("2025-12-22", "Banistmo", 435.71, "cheque en transito"), H("2025-12-30", "Banistmo", 80, "cheque en transito")];
  const lista2 = [H("2026-01-05", "STG", 92.97, "deposito"), H("2025-12-30", "Banistmo", 80, "cheque en transito"), H("2025-12-22", "Banistmo", 435.71, "cheque en transito")];
  const k1 = clavesDeHallazgos("paso0", lista1), k2 = clavesDeHallazgos("paso0", lista2);
  eq(k1[0], k2[2], "el 435.71 conserva su clave aunque se mueva de la posición 0 a la 2");
  eq(k1[1], k2[1], "y el 80.00 también");
});

test("dos partidas idénticas reciben claves distintas", () => {
  // Dos cheques de 90.00 el mismo día son dos partidas reales: marcar una no debe marcar la otra.
  const k = clavesDeHallazgos("paso2", [H("2026-02-27", "Banistmo", 90, "Cheque"), H("2026-02-27", "Banistmo", 90, "Cheque")]);
  eq(k.length, 2);
  if (k[0] === k[1]) throw new Error("las claves no pueden repetirse");
  // ...pero el orden entre ellas es estable, así que el tilde no salta de una a otra al recalcular.
  const k2 = clavesDeHallazgos("paso2", [H("2026-02-27", "Banistmo", 90, "Cheque"), H("2026-02-27", "Banistmo", 90, "Cheque")]);
  eq(k[0], k2[0]); eq(k[1], k2[1]);
});

test("la clave distingue paso, fecha, banco, monto y concepto", () => {
  const base = H("2026-01-31", "STG", 246.20, "tarjeta clave");
  const k = clavesDeHallazgos("paso2", [base])[0];
  [["paso3", base], ["paso2", H("2026-01-30", "STG", 246.20, "tarjeta clave")],
   ["paso2", H("2026-01-31", "Banistmo", 246.20, "tarjeta clave")],
   ["paso2", H("2026-01-31", "STG", 246.21, "tarjeta clave")],
   ["paso2", H("2026-01-31", "STG", 246.20, "otra cosa")]].forEach(function(p){
    if (clavesDeHallazgos(p[0], [p[1]])[0] === k) throw new Error("debería ser otra clave: " + JSON.stringify(p));
  });
});

test("un hallazgo sin banco ni concepto igual recibe clave", () => {
  const k = clavesDeHallazgos("paso1", [{ fecha: "", banco: "", monto: 0, clase: "aviso", texto: "sin estados de cuenta" }]);
  eq(k.length, 1);
  if (!k[0]) throw new Error("no puede quedar vacía");
});


/* ---- Caja General es la cuenta puente de TODA la venta ----
   No es solo efectivo: cada método que el informe reporte tiene que quedar cotejado o reportado. Faltaban
   YAPPY (925.47 en junio) y el ACH de Banco General (161.07): sin banco reconocido, esas columnas se
   descartaban en silencio y su venta nunca se cotejaba contra nada. */
// El parser reconoce el encabezado por Fecha/Cajera/Sr.George/Banistmo, así que el fixture siempre
// arranca con ese par de columnas de Visa; lo que se prueba se agrega después.
const INFORME = (cols, fila) => [
  [null, null, "TARJETA", null].concat(cols.map(function(c){ return /total/i.test(c) ? "Totales" : null; })),
  ["Fecha", "Cajera", "Visa Sr.George", "Visa Banistmo"].concat(cols),
  ["2026-06-11", "ANA", 0, 0].concat(fila)
];

test("mapea Yappy y el ACH de Banco General", () => {
  const r = parseReporteConsolidado(INFORME(
    ["ACH Banistmo", "ACH B. GENERAL ", "Yappy Yappy", "total yappy"],
    [44.89, 161.07, 925.47, 925.47]));
  const m = {}; r.forEach(x => { const k = x.metodo + "|" + x.banco; m[k] = (m[k] || 0) + x.monto; });
  cerca(m["YAPPY|Banco General"], 925.47, "Yappy compensa en Banco General");
  cerca(m["ACH|Banco General"], 161.07, "B. GENERAL nombra el banco sin decir Banistmo ni George");
  cerca(m["ACH|Banistmo"], 44.89);
});

// "total yappy" contiene YAPPY y se colaba: duplicaba el Yappy del mes (1,850.94 en vez de 925.47).
test("las columnas de Totales no se cuentan como venta", () => {
  const r = parseReporteConsolidado(INFORME(["Yappy Yappy", "total yappy"], [925.47, 925.47]));
  cerca(r.filter(x => x.metodo === "YAPPY").reduce((a, b) => a + b.monto, 0), 925.47);
});

test("las columnas de ajuste clb no son venta cobrada", () => {
  const r = parseReporteConsolidado(INFORME(["Yappy Yappy", "Yappy clb(+)"], [925.47, 50]));
  cerca(r.filter(x => x.metodo === "YAPPY").reduce((a, b) => a + b.monto, 0), 925.47);
});

test("lo que queda fuera del cotejo se informa, no se descarta", () => {
  const r = parseReporteConsolidado(INFORME(["Efectivo Brink", "Crédito", "Faltante"], [9997, 896.75, 0.75]));
  const et = (r.sinMapear || []).map(c => c.etiqueta);
  // El efectivo ya no es "sin cotejar": se coteja por dia contra Caja General en el Paso 1.
  if (et.indexOf("Efectivo Brink") >= 0) throw new Error("el efectivo se coteja, no va a sin cotejar");
  cerca((r.efectivo || []).reduce(function(a, e){ return a + e.monto; }, 0), 9997, "el efectivo viaja por dia");
  if (et.indexOf("Crédito") < 0) throw new Error("el crédito también");
  if (et.some(x => /Faltante/i.test(x))) throw new Error("faltante y sobrante se cotejan aparte");
  if (et.some(x => /Fecha|Cajera/i.test(x))) throw new Error("Fecha y Cajera no son métodos de pago");
  cerca(r.sinMapear.find(c => c.etiqueta === "Crédito").total, 896.75);
});

/* ---- Trazabilidad de los reportes ----
   Un papel de trabajo sin período, fecha de emisión ni versión de la herramienta no se puede auditar. Y
   fue lo que impidió distinguir un resumen en tránsito viejo de uno nuevo cuando arrastraba partidas ya
   compensadas. Lo delicado: el resumen es el INSUMO del Paso 0 del mes siguiente, así que la cabecera no
   puede romper su relectura. */
test("la cabecera de trazabilidad trae período, fecha, versión y archivos", () => {
  STATE.periodos = { mesTrabajo: "2026-01", alertas: [] };
  STATE.options = { ventanaDias: 3, tolerancia: 0.01 };
  STATE.files = { diarioCaja: { name: "navegador CAJA GENERAL enero.xlsx" },
                  estStg: { name: "STG estado de cuenta.xls" } };
  const f = filasTraza("Checklist de prueba");
  const plano = f.map(r => (r || []).join(" | ")).join(" ~ ");
  ["Checklist de prueba", "enero 2026", APP_VERSION, "navegador CAJA GENERAL enero.xlsx",
   "STG estado de cuenta.xls", "3 días / B/ 0.01"].forEach(function(t){
    if (plano.indexOf(t) < 0) throw new Error("falta en la cabecera: " + t);
  });
  if (!/[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}/.test(plano)) throw new Error("falta la fecha y hora de emisión");
});

test("la cabecera no rompe la relectura del resumen en tránsito", () => {
  // El Paso 0 del mes siguiente lee este mismo archivo: si la cabecera lo tapara, se rompe el ciclo.
  STATE.periodos = { mesTrabajo: "2026-01", alertas: [] };
  STATE.options = { ventanaDias: 3, tolerancia: 0.01 };
  STATE.files = { diarioCaja: { name: "x.xlsx" } };
  const rows = filasTraza("Partidas en tránsito al cierre");
  rows.push(["Fecha", "Banco", "Monto", "Concepto", "Comprobante", "Motivo"]);
  rows.push(["2025-12-22", "Banistmo", 435.71, "cheque en transito", "ME-00000001817", "pendiente"]);
  rows.push(["2026-01-31", "STG", 246.20, "tarjeta clave", "ME-00000001854", "último día del mes"]);
  const tp = parseTransitoPrevio(rows);
  eq(tp.length, 2, "las dos partidas se releen");
  cerca(tp.reduce((a, b) => a + b.monto, 0), 681.91);
  eq(identificarArchivo(rows), "transitoPrevio", "y se sigue reconociendo el archivo");
  eq(validarArchivoParaCasilla("transitoPrevio", rows), null);
});

test("sin período detectado cae al rango del navegador de Caja General", () => {
  STATE.periodos = null;
  STATE.saldoCajaGeneral = { inicial: 0, final: 0, fechaInicial: "2026-02-01", fechaFinal: "2026-02-28" };
  eq(periodoTrabajo(), "2026-02-01 al 2026-02-28");
  STATE.saldoCajaGeneral = null;
  eq(periodoTrabajo(), "—", "y si no hay nada, no se inventa");
});

/* ---- La búsqueda de combinaciones no puede colgar la pestaña ----
   buscarSubsetSuma es exponencial y cuando el objetivo NO se puede alcanzar recorre todo el espacio.
   Medido antes del tope: 28 partidas con maxN 60 = 268 millones de nodos y 3,7 s, y crece de ahí. Una
   corrida real completa de los 4 pasos consume entre 2.500 y 10.000 nodos. */
test("una búsqueda imposible se corta en vez de colgarse", () => {
  const pool = [];
  for (let i = 0; i < 34; i++) pool.push({ fecha: "2026-01-15", monto: Math.round((10 + i * 0.37) * 100) / 100, usado: false });
  const suma = pool.reduce((a, b) => a + b.monto, 0);
  subsetTruncado = 0;
  const t = Date.now();
  const r = buscarSubsetSuma(pool, "2026-01-15", suma + 0.5, 366, 0.01, 60);
  const ms = Date.now() - t;
  eq(r, null, "no hay combinación posible");
  if (ms > 1000) throw new Error("tardó " + ms + " ms: el tope no está actuando");
  eq(subsetTruncado, 1, "y queda registrado que se cortó");
});

test("una búsqueda que sí cuadra no se ve afectada por el tope", () => {
  const pool = [{ fecha: "2026-01-02", monto: 60.41, usado: false },
                { fecha: "2026-01-02", monto: 32.56, usado: false },
                { fecha: "2026-01-05", monto: 40.00, usado: false }];
  subsetTruncado = 0;
  const r = buscarSubsetSuma(pool, "2025-12-29", 92.97, 366, 0.01, 3);
  eq(r.length, 2);
  eq(subsetTruncado, 0, "no se cortó nada");
});

// Un corte silencioso se leería como "no compensa" y mandaría al mes siguiente una partida que sí
// cuadraba. El aviso lo agrega computePasoResult leyendo la señal que deja la búsqueda.
test("un paso que corta una búsqueda deja la señal para el aviso", () => {
  const est = [];
  for (let i = 0; i < 34; i++) est.push({ fecha: "2026-01-15", debito: 0, credito: Math.round((10 + i * 0.37) * 100) / 100, descripcion: "Remisión V/Mc", fila: i });
  const diario = [{ fecha: "2026-01-31", debito: 99999.99, credito: 0, descripcion: "DEPOSITOS POR TARJETA VISA STG DEL 1 AL 31 DE ENERO 2026.", referencia: "ME-1", fila: 90 }];
  subsetTruncado = 0;
  const t = Date.now();
  paso3(diario, [], est, [], null, null, 3, 0.01, null, null);
  if (Date.now() - t > 2000) throw new Error("el paso tardó demasiado: el tope no actuó");
  if (!subsetTruncado) throw new Error("tiene que quedar registrado que la búsqueda se cortó");
});

test("poolDelMetodo lee el campo de ambos pasos", () => {
  // El Paso 2 arma su pool con "desc" y el Paso 3 con "descripcion".
  const p2 = [{ desc: "Remisión V/Mc 016005605", monto: 100 }, { desc: "DEPOSITO", monto: 50 }];
  const p3 = [{ descripcion: "Remisión V/Mc 016005605", monto: 100 }, { descripcion: "DEPOSITO", monto: 50 }];
  eq(poolDelMetodo(p2, "DEPOSITOS POR TARJETA VISA STG").length, 1);
  eq(poolDelMetodo(p3, "DEPOSITOS POR TARJETA VISA STG").length, 1);
  eq(poolDelMetodo(p3, "DEPOSITO BRINKS"), null, "sin método reconocido no se restringe");
  eq(poolDelMetodo([{ descripcion: "DEPOSITO", monto: 5 }], "TARJETA VISA"), null,
     "si el método no deja ninguna línea, mejor buscar en todo que no buscar");
});

/* ---- Celdas de importe que no se pueden leer ----
   money() devolvía 0 ante cualquier cosa que no entendiera. Probado sobre enero: corromper la celda del
   crédito de 1,341.20 dejaba el cierre en CERO diferencias y mandaba esa partida al resumen del mes
   siguiente como si nunca hubiera compensado — sin una sola señal. */
test("los formatos válidos se siguen leyendo igual", () => {
  ilegiblesN = 0;
  [["B/ 1,234.56", 1234.56], ["(500.00)", -500], ["-500", -500], ["20,00", 20], ["1,234", 1234],
   ["$100", 100], ["0", 0], ["", 0], ["   ", 0], [null, 0], [42, 42], [".5", 0.5], ["5.", 5],
   ["-B/ 2,469.06", -2469.06], ["B/ 0.00", 0]].forEach(function(p){
    cerca(money(p[0]), p[1], "money(" + JSON.stringify(p[0]) + ")");
  });
  eq(ilegiblesN, 0, "ninguno de estos es ilegible");
});

test("el texto que no es un importe se registra en vez de valer cero en silencio", () => {
  ["#REF!", "N/A", "12ABC", "sin dato", "-", "500 USD", "1.2.3"].forEach(function(v){
    ilegiblesN = 0;
    eq(money(v), 0, "devuelve 0 para no romper las sumas");
    eq(ilegiblesN, 1, "pero queda registrado: " + v);
  });
});

test("una celda ilegible queda registrada al leer el archivo", () => {
  ilegiblesN = 0; ilegiblesVals = [];
  const movs = parseEstadoCuenta([["Fecha", "Descripción", "Débito", "Crédito", "Saldo"],
                                  ["2026-01-02", "CR REMISION - V/MC", "0", "#REF!", "100"]], "banistmo");
  eq(movs.length, 1);
  cerca(movs[0].credito, 0, "se toma como cero para no romper las sumas");
  eq(ilegiblesN, 1, "pero queda la señal para que el paso lo avise");
  eq(ilegiblesVals[0], "#REF!", "con el valor, para poder buscarlo en el Excel");
});

// Caso real: el informe de febrero trae "273.49-255.60-164.08-292.62" escrito en la celda de Cheque del
// 12-feb. Se leía como 0 y por eso el reporte no cuadraba contra el diario — era la causa de las tres
// diferencias que se cancelaban entre sí.
test("un desglose escrito a mano en la celda de importe se detecta", () => {
  ilegiblesN = 0; ilegiblesVals = [];
  eq(money("273.49-255.60-164.08-292.62"), 0);
  eq(ilegiblesN, 1);
});

test("la tolerancia máxima es 0.03", () => {
  eq(TOLERANCIA_MAX, 0.03);
});

/* ---- El saldo de Caja General tiene que SER el tránsito que sigue DENTRO de la cuenta ----
   Una sola vara para las dos puntas del mes: la misma que usa el cuadre de apertura del mes siguiente. Lo que
   se acreditó el día del depósito (cheques, Brinks, y todo lo que el Paso 2 ve como crédito de Caja General)
   viaja en el resumen para que el banco lo confirme, pero YA SALIÓ de la cuenta y no suma al saldo. Cerrar el
   mes con el total del resumen deja la apertura del mes siguiente descuadrada por esa diferencia — le pasó a
   febrero de 2026, que abrió en 6,755.43 con 2,650.04 adentro. */
test("cuando el saldo iguala al tránsito que sigue dentro de la cuenta, el control da verde", () => {
  STATE.transitoPrevio = null; STATE.diarioCaja = null;
  STATE.saldoCajaGeneral = { inicial: 2650.04, final: 2650.04, fechaFinal: "2026-01-31" };
  STATE.results = {
    paso0: [{ clase: "en_transito", motivo: "aún pendiente", banco: "Banistmo", fecha: "2025-12-22", monto: 2650.04, concepto: "cheque", texto: "x" }],
    paso2: [{ clase: "en_transito", motivo: "último día del mes", banco: "STG", fecha: "2026-01-31", monto: 1571.10, concepto: "tarjeta", texto: "x" }]
  };
  const h = desgloseSaldoCajaHtml();
  if (h.indexOf("Coincide") < 0) throw new Error("debería dar verde");
  if (h.indexOf("Qué falta para que cuadre") >= 0) throw new Error("no debería pedir asientos");
  if (h.indexOf("no lo sumes al cerrar") < 0) throw new Error("tiene que decir que lo ya acreditado no suma al saldo");
  // Cerrar con el total del resumen (2,650.04 + 1,571.10) ya NO da verde: es lo que descuadraba la apertura.
  STATE.saldoCajaGeneral = { inicial: 2650.04, final: 4221.14, fechaFinal: "2026-01-31" };
  const h2 = desgloseSaldoCajaHtml();
  if (h2.indexOf("Coincide") >= 0) throw new Error("el total del resumen no es el saldo de la cuenta");
});

test("cuando no coincide, dice de qué se compone la diferencia", () => {
  // apertura efectiva = Balance Inicial (−2,469.06) + ajuste ME-00000002023 (18,123.07) = 15,654.01
  STATE.transitoPrevio = null; STATE.diarioCaja = null;
  STATE.saldoCajaGeneral = { inicial: 15654.01, final: 18191.26, fechaFinal: "2026-01-31" };
  STATE.results = {
    paso0: [
      { clase: "en_transito", motivo: "compensó — venía del mes anterior", banco: "STG", fecha: "2026-01-02", monto: 13003.97, concepto: "deposito", texto: "x" },
      { clase: "en_transito", motivo: "aún pendiente", banco: "Banistmo", fecha: "2025-12-22", monto: 2650.04, concepto: "cheque", texto: "x" }
    ],
    paso2: [{ clase: "en_transito", motivo: "último día del mes", banco: "STG", fecha: "2026-01-31", monto: 1571.10, concepto: "tarjeta", texto: "x" }],
    paso3: [{ clase: "en_transito", motivo: "depósito de fin de mes", banco: "STG", fecha: "2026-01-28", monto: 1354.25, concepto: "DEPOSITO BRINKS", texto: "x" }]
  };
  const d = desgloseSaldoCaja();
  cerca(d.totalResumen, 5575.39, "el tránsito completo");
  cerca(d.compenso, 13003.97);
  cerca(d.soloBanco, 2925.35, "lo que ya salió de Caja General pero el banco no reflejó");
  cerca(d.resto, 2537.25, "resto del movimiento (retenciones y tarjeta de fin de mes)");
  // Los tres componentes explican la diferencia al centavo.
  cerca(d.final - d.compenso + d.soloBanco - d.resto, d.totalResumen, "el puente cierra");
  const h = desgloseSaldoCajaHtml();
  if (h.indexOf("Coincide") >= 0) throw new Error("no debería dar verde");
  ["13,003.97", "2,925.35", "2,537.25", "Qué falta para que cuadre"].forEach(function(t){
    if (h.indexOf(t) < 0) throw new Error("falta en el desglose: " + t);
  });
  // Lo ya acreditado se muestra aparte, no como componente de la diferencia.
  if (h.indexOf("Aparte: en tránsito pero ya acreditado") < 0) throw new Error("tiene que ir aparte");
  // La diferencia es contra lo que sigue DENTRO de la cuenta (2,650.04), no contra el resumen completo.
  // La diferencia se compone de lo que compensó y falta descargar, el arrastre y el residuo: lo ya
  // acreditado quedó fuera porque nunca estuvo en el saldo.
  cerca(d.final - d.transito, d.compenso + d.arrastre + d.resto, "la diferencia usa la misma vara que la apertura del mes siguiente");
});

test("el detalle lista las partidas que ya salieron de Caja General", () => {
  // Mismo estado que la prueba anterior: el tránsito del Paso 3 no está en Caja General.
  STATE.estados = null; STATE.retVisaDetalle = null;
  const ya = partidasYaAcreditadas();
  if (ya.length !== 2) throw new Error("esperaba dos partidas, hubo " + ya.length);
  cerca(Math.round(ya.reduce(function(a,x){ return a+x.monto; },0)*100)/100, 2925.35);
  const h = desgloseSaldoCajaHtml();
  if (h.indexOf("DEPOSITO BRINKS") < 0) throw new Error("la tabla no muestra el concepto");
});

test("un cargo de ITBMS sobre comisión no se cuenta como comisión", () => {
  STATE.saldoCajaGeneral = { inicial: 0, final: 0, fechaFinal: "2026-01-31" };
  STATE.estados = { Banistmo: [
    { fecha: "2026-01-15", debito: 100, credito: 0, descripcion: "COMISION V/MC ESTABLECIMIENTO AFILIADO" },
    { fecha: "2026-01-15", debito: 7, credito: 0, descripcion: "ITBMS SOBRE COMISION V/MC" },
    { fecha: "2026-01-20", debito: 50, credito: 0, descripcion: "RETENCION ITBMS V/MC" },
    { fecha: "2026-02-02", debito: 999, credito: 0, descripcion: "COMISION V/MC" }   // fuera del mes
  ] };
  const cg = cargosTarjetaPorBanco();
  cerca(cg[0].porTipo["Comisión"], 100);
  cerca(cg[0].porTipo["ITBMS"], 7);
  cerca(cg[0].total, 157, "no arrastra los días del mes siguiente");
  STATE.estados = null;
});

test("el reporte de Caja General se puede imprimir solo", () => {
  STATE.saldoCajaGeneral = { inicial: 0, final: 100, fechaFinal: "2026-01-31" };
  STATE.results = { paso2: [{ clase: "en_transito", motivo: "x", banco: "STG", fecha: "2026-01-31", monto: 100, concepto: "t", texto: "x" }] };
  const h = desgloseSaldoCajaHtml();
  // El botón necesita el id del recuadro: sin él, el CSS de impresión no sabe qué dejar visible.
  if (h.indexOf("id=\"cgReporte\"") < 0) throw new Error("falta el id del recuadro");
  if (h.indexOf("id=\"btnPrintCG\"") < 0) throw new Error("falta el botón de imprimir");
  // En el papel el reporte va solo, así que lleva su propio encabezado y su pie de trazabilidad.
  // Al pie ya no van los archivos usados sino los asientos que quedan por registrar: la traza del
  // periodo va en el encabezado de la hoja y el checklist del modulo la repite entera.
  if (h.indexOf("cg-pie-as") < 0) throw new Error("falta el bloque de asientos por registrar");
});

test("el panel de períodos cierra su propio recuadro", () => {
  // Comparte el nombre de variable con otros armadores de HTML: si se le cuela el cierre de otro panel,
  // el aviso de archivos de otro mes se rompe justo cuando más importa.
  const h = periodosHtml({ mesTrabajo: "2026-01", archivos: 3, alertas: [
    { clase: "ajeno", nombre: "Estado Banistmo", archivo: "BANISTMO.xlsx", periodo: { desde: "2025-07-01", hasta: "2025-07-31" } }
  ]});
  if (h.indexOf("per-panel") < 0) throw new Error("no armó el panel");
  if (h.indexOf("cg-solo-pie") >= 0) throw new Error("se le coló el pie del reporte de Caja General");
  const abre = (h.match(/<div/g)||[]).length, cierra = (h.match(/<\/div>/g)||[]).length;
  if (abre !== cierra) throw new Error("quedan " + (abre-cierra) + " div sin cerrar");
});

test("el descargo del tránsito del mes anterior no se cuenta como diferencia", () => {
  // Febrero 2026: un solo crédito de 1,354.25 a STG el 28-feb descarga los cinco depósitos que quedaron
  // en tránsito de enero. La cajera reportó esa venta en ENERO, así que el reporte de febrero no la trae.
  const diario = [{ fecha: "2026-02-28", debito: 0, credito: 1354.25, descripcion: "DESCARGO DEL DEPOSITO STG EN TRANSITO DE ENERO", referencia: "ME-00000001896", fila: 90 }];
  const transito = [
    { fecha: "2026-01-28", banco: "STG", monto: 405.00, concepto: "DEPOSITO BRINKS DEL 28/01/2026", sentido: "credito" },
    { fecha: "2026-01-29", banco: "STG", monto: 195.00, concepto: "DEPOSITO BRINKS DEL 29/01/2026", sentido: "credito" },
    { fecha: "2026-01-30", banco: "STG", monto: 751.00, concepto: "DEPOSITO BRINKS DEL 30/01/2026", sentido: "credito" },
    { fecha: "2026-01-30", banco: "STG", monto: 1.30, concepto: "DEPOSITO DEL 30/01/2026", sentido: "credito" },
    { fecha: "2026-01-31", banco: "STG", monto: 1.95, concepto: "DEPOSITO DEL 31/01/2026", sentido: "credito" }
  ];
  const sin = paso1([], diario, null, 0.01, [], "2026-02-01", null);
  eq(contarRojas(sin), 1, "sin el tránsito previo sale como diferencia");
  const con = paso1([], diario, null, 0.01, [], "2026-02-01", transito);
  eq(contarRojas(con), 0, "con el tránsito previo deja de ser diferencia");
  // La exclusión se lista: sacarla en silencio haría parecer que ese crédito nunca existió.
  const inf = con.filter(x => x.clase === "informativo" && /Descargo del tránsito/.test(x.texto));
  eq(inf.length, 1, "falta el informativo del descargo");
  if (inf[0].texto.indexOf("5 partida(s)") < 0) throw new Error("no dice cuántas partidas descarga");
  if (inf[0].texto.indexOf("ME-00000001896") < 0) throw new Error("no cita el comprobante");
});

test("un depósito que el reporte de cajeras sí respalda no se toma por descargo", () => {
  // Mismo importe que una partida en tránsito, pero la cajera lo reportó ESTE mes: es venta del mes y
  // tiene que seguir cotejándose. Sin esta condición el cotejo se borraría solo por coincidir el monto.
  const reporte = [{ fecha: "2026-02-10", banco: "STG", metodo: "CLAVE", monto: 405.00, cajera: "A" }];
  const diario = [{ fecha: "2026-02-10", debito: 0, credito: 405.00, descripcion: "DEPOSITO POR TARJETA CLAVE STG DEL 10/02/2026", referencia: "ME-2", fila: 5 }];
  const transito = [{ fecha: "2026-01-28", banco: "STG", monto: 405.00, concepto: "DEPOSITO BRINKS DEL 28/01/2026", sentido: "credito" }];
  const h = paso1(reporte, diario, null, 0.01, [], "2026-02-01", transito);
  eq(contarRojas(h), 0, "el día cuadra");
  eq(h.filter(x => /Descargo del tránsito/.test(x.texto || "")).length, 0, "no debía tomarlo por descargo");
});

test("el estado de Banco General se lee con una sola columna Monto con signo", () => {
  // Banco General cambió el formato entre enero y febrero de 2026: antes Débito/Crédito, ahora un solo
  // "Monto" firmado. Sin esto el archivo de febrero no se leía y se caía la conciliación entera.
  const rows = [
    ["Numero de Cuenta:03-30-00-000067-9"],
    ["Movimientos desde 01-feb-2026 hasta 28-feb-2026"],
    ["Fecha", "Referencia", "Descripción", "Monto", "Saldo total"],
    ["2026-02-28", "305", "COMISION MENSUAL POR SERVICIO BANCA EN LINEA", -5.35, 978.60],
    ["2026-02-20", "410", "DEPOSITO YAPPY", 120.50, 983.95]
  ];
  const e = parseEstadoCuenta(rows, "bancogeneral");
  eq(e.length, 2);
  cerca(e[0].debito, 5.35, "el monto negativo es un débito");
  cerca(e[0].credito, 0);
  cerca(e[1].credito, 120.50, "el positivo es un crédito");
  cerca(e[1].debito, 0);
});

test("el estado de Banco General con columna Monto se acepta al subirlo", () => {
  // El parser ya leía el formato nuevo, pero el validador de subida no lo reconocía y lo rechazaba con
  // "Archivo equivocado" antes de llegar a leerlo. Las dos puertas tienen que conocer el mismo formato.
  const rows = [
    ["Numero de Cuenta:03-30-00-000067-9"],
    ["Fecha", "Referencia", "Descripción", "Monto", "Saldo total"],
    ["2026-02-28", "305", "COMISION MENSUAL POR SERVICIO BANCA EN LINEA", -5.35, 978.60]
  ];
  eq(identificarArchivo(rows), "estado");
  eq(bancoDeEstado(rows), "bancogeneral");
  eq(validarArchivoParaCasilla("estBancoGeneral", rows), null, "no debería alertar");
  // Y en la casilla que no le toca sigue alertando.
  if (!validarArchivoParaCasilla("estStg", rows)) throw new Error("debería alertar en la casilla de STG");
});

test("la ventana de días se mide en días hábiles del banco, no de calendario", () => {
  // Febrero 2026: el banco no tuvo un solo movimiento el 15, 16 ni 17 (domingo y los dos días de
  // carnaval). Los depósitos CLAVE de STG del 13 y el 14 compensaron el 18 y con la ventana de 3 días de
  // calendario salían como diferencia aunque estuvieran cotejados.
  const filas = [["Fecha", "Descripcion", "Debitos", "Creditos", "Balance"]];
  ["02","03","04","05","06","09","10","11","12","13","14","18","19","20","23"].forEach(function(d){
    filas.push(["2026-02-" + d, "MOVIMIENTO", 0, 10, 100]);
  });
  fijarCalendarioBancario({ estStg: filas });
  eq(distanciaBancaria("2026-02-13", "2026-02-18"), 2, "del 13 al 18 hay 2 días hábiles");
  eq(distanciaBancaria("2026-02-14", "2026-02-18"), 1);
  eq(distanciaBancaria("2026-02-12", "2026-02-13"), 1, "días seguidos siguen a distancia 1");
  eq(daysBetween("2026-02-13", "2026-02-18"), 5, "el calendario no cambia");
  // Fuera del período que cubren los estados no se descuenta nada: ahí no sabemos si el banco cerró o
  // si el archivo simplemente no llega hasta esa fecha.
  eq(distanciaBancaria("2026-03-10", "2026-03-15"), 5, "fuera del rango, días de calendario");
  CAL_BANCARIO = null;
});

test("un estado de cuenta de pocas líneas no arma calendario bancario", () => {
  // El de Banco General trae una sola línea al mes. Si eso definiera los días hábiles, todo el resto del
  // mes contaría como inhábil y la ventana se volvería infinita.
  fijarCalendarioBancario({ estBancoGeneral: [
    ["Fecha", "Referencia", "Descripción", "Monto", "Saldo total"],
    ["2026-02-28", "305", "COMISION MENSUAL", -5.35, 978.60]
  ]});
  eq(CAL_BANCARIO, null, "no debería armarlo con tan pocos días");
  eq(distanciaBancaria("2026-02-13", "2026-02-18"), 5, "sin calendario, días de calendario");
});

test("la ventana por defecto es de 7 dias habiles", () => {
  // 7 dias habiles del banco cubren el rezago real de acreditacion. Bajarla vuelve a cortar cotejos
  // legitimos cuando cae un feriado largo; subirla sin medir arriesga emparejar partidas ajenas.
  // Se lee del fuente y no de STATE: otras pruebas le cambian las opciones al vuelo.
  const m = html.match(/options:\{ ventanaDias:(\d+)/);
  if (!m) throw new Error("no se encontró el valor por defecto en el fuente");
  eq(parseInt(m[1], 10), 7);
});

test("el aviso de celda ilegible dice archivo, hoja, celda, fila y columna", () => {
  // Caso real: en el informe de febrero alguien escribió los cuatro cheques del día seguidos en la celda
  // del método. "Buscalo en el Excel" no alcanza: el informe tiene 30 columnas y dos filas de encabezado.
  const filas = [];
  filas[5] = [null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,"CHEQUE"];
  filas[6] = ["Fecha","Empresa","Cajera",null,null,null,null,null,null,null,null,null,null,null,null,"Cheque\nSr.George","Cheque\nBanistmo"];
  filas[18] = ["2026-02-12","PETTY SHOP","DARITZA",80,null,null,null,null,null,null,null,null,null,null,null,0,"273.49-255.60-164.08-292.62"];
  const libro = filas; libro.hojas = { "FEBRERO ": filas };
  STATE.files = { reporte: { name: "resumen de caja febrero petty.xlsx" } };
  const u = ubicarIlegible({ reporte: libro }, "273.49-255.60-164.08-292.62");
  if (!u) throw new Error("no encontró la celda");
  eq(u.celda, "Q19", "columna 17 = Q, fila 19");
  eq(u.hoja, "FEBRERO ");
  eq(u.fecha, "2026-02-12");
  eq(u.columna, "Cheque / Banistmo", "el encabezado viene en dos renglones");
  eq(u.quien, "Cajera DARITZA");
  const t = textoUbicacion(u);
  ["resumen de caja febrero petty.xlsx", "hoja FEBRERO", "celda Q19", "Cheque / Banistmo"].forEach(function(x){
    if (t.indexOf(x) < 0) throw new Error("falta en el texto: " + x);
  });
  // Un valor que no está en ningún libro no revienta: el aviso sale igual, sin ubicación.
  eq(ubicarIlegible({ reporte: libro }, "no existe"), null);
  eq(textoUbicacion(null), "");
  STATE.files = {};
});

test("el valor ilegible se guarda completo, no recortado", () => {
  // Se recortaba a 24 caracteres y así no se podía volver a buscar la celda en el libro.
  ilegiblesN = 0; ilegiblesVals = [];
  money("273.49-255.60-164.08-292.62");
  eq(ilegiblesN, 1);
  eq(ilegiblesVals[0], "273.49-255.60-164.08-292.62");
  ilegiblesN = 0; ilegiblesVals = [];
});

test("los pasos recogidos se recuerdan entre sesiones", () => {
  // La lista se vuelve a dibujar entera con cada tilde de "corregido": sin guardar el estado, cada clic
  // desplegaria de nuevo todo lo que se habia recogido.
  Object.keys(PLEGADOS).forEach(function(k){ delete PLEGADOS[k]; });
  plegarPaso("paso2", true);
  eq(PLEGADOS.paso2, true);
  eq(leerPrefs().plegados.paso2, true, "tiene que quedar en las preferencias");
  plegarPaso("paso2", false);
  eq(PLEGADOS.paso2, undefined, "al desplegar se borra la clave, no queda en false");
  eq(leerPrefs().plegados.paso2, undefined);
});

test("el reporte de Caja General se puede imprimir aunque la conciliación no cierre", () => {
  // El botón Imprimir vivía dentro del bloque de cierre, que solo se dibuja cuando los Pasos 1 y 2
  // cuadran: justo cuando el papel de trabajo hace más falta, no había con qué sacarlo.
  STATE.saldoCajaGeneral = { inicial: 0, final: 100, fechaFinal: "2026-02-28" };
  STATE.results = {
    paso2: [{ clase: "en_transito", motivo: "x", banco: "STG", fecha: "2026-02-28", monto: 100, concepto: "t", texto: "x" }],
    paso3: [{ clase: "diff", banco: "Banistmo", fecha: "2026-02-02", monto: 230.31, texto: "una diferencia abierta" }]
  };
  eq(rojasAbiertas(), 1);
  const h = desgloseSaldoCajaHtml();
  if (h.indexOf("btnPrintCG") < 0) throw new Error("falta el botón de imprimir");
  // Y el papel tiene que decir que salió con diferencias abiertas: si no, se archiva un cuadre que no cerró.
  if (h.indexOf("cg-prov") < 0) throw new Error("no avisa que las cifras son provisionales");
  if (h.indexOf("1 diferencia(s) sin resolver al emitir") < 0) throw new Error("el encabezado de la hoja no lo dice");
});

test("si no se puede leer el Balance Final, el panel lo dice en vez de desaparecer", () => {
  // Desaparecía sin explicación y parecía que el botón de imprimir se había roto.
  STATE.saldoCajaGeneral = { inicial: 5575.39, final: null, fechaFinal: null };
  STATE.results = {};
  const h = desgloseSaldoCajaHtml();
  if (h.indexOf("Balance Final") < 0) throw new Error("debería explicar por qué no se puede calcular");
  // Sin navegador de Caja General no hay nada que comparar: ahí sí va vacío.
  STATE.saldoCajaGeneral = null;
  eq(desgloseSaldoCajaHtml(), "");
});

test("un depósito consolidado que aún no compensa queda en tránsito, no en rojo", () => {
  // Febrero 2026: el asiento del 27-feb registra 2,108.52 bajo la etiqueta VISA, pero es el total del día
  // (VISA 1,124.69 + CLAVE 983.83). El banco lo acreditó en marzo. Registrar el total sumado no es un
  // error: mientras el informe respalde el importe y el banco no haya acreditado nada, es tránsito.
  const cg = [{ fecha: "2026-02-27", debito: 0, credito: 2108.52, referencia: "ME-00000001876",
                descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 27/02/2026", fila: 80 }];
  const reporte = [
    { fecha: "2026-02-27", banco: "Banistmo", metodo: "VISA", monto: 1124.69, cajera: "A" },
    { fecha: "2026-02-27", banco: "Banistmo", metodo: "CLAVE", monto: 983.83, cajera: "A" }
  ];
  const estVacio = [{ fecha: "2026-02-20", descripcion: "DEPOSITO", debito: 0, credito: 50, fila: 2 }];
  const h = paso2(cg, estVacio, [], null, null, null, 7, 0.01, reporte, null);
  eq(contarRojas(h), 0, "no es una diferencia");
  const t = h.filter(function(x){ return x.clase === "en_transito"; });
  eq(t.length, 1);
  cerca(t[0].monto, 2108.52);
  if (t[0].texto.indexOf("VISA B/ 1,124.69 + CLAVE B/ 983.83") < 0) throw new Error("no muestra el desglose");

  // Pero si el banco YA acreditó una de las dos partidas y la otra no, media compensación no es un corte
  // de mes limpio: eso sigue siendo una diferencia que hay que mirar.
  const estMitad = [{ fecha: "2026-02-27", descripcion: "CR REMISION - V/MC", debito: 0, credito: 1124.69, fila: 2 }];
  const h2 = paso2(cg, estMitad, [], null, null, null, 7, 0.01, reporte, null);
  eq(contarRojas(h2), 1, "compensó solo una parte: hay que revisarla");
});

/* ---- Descargos del transito previo en los Pasos 2 y 3 ---- */
const TR_DESC = [{ fecha: "2026-01-28", banco: "STG", monto: 405.00, concepto: "DEPOSITO BRINKS", sentido: "credito" }];
const EST_DESC = [{ fecha: "2026-02-02", descripcion: "Ach De Brinks Panama, S.A.", debito: 0, credito: 405.00, fila: 2 }];

test("Paso 2: el asiento que descarga transito compensado no es un deposito nuevo", () => {
  // Febrero 2026: el ME-1896 descargaba el efectivo de enero (ya compensado el 02-feb) y salia como
  // "en transito" otra vez, inflando el resumen. La linea del estado la consume el Paso 0, asi que el
  // cotejo normal no la encuentra: hay que reconocerlo contra el transito previo compensado.
  const cg = [{ fecha: "2026-02-28", debito: 0, credito: 405.00, descripcion: "DEPOSITO EFECTIVO STG PENDIENTE DE ENERO", referencia: "ME-9", fila: 5 }];
  const h = paso2(cg, [], EST_DESC.map(function(x){ return Object.assign({}, x); }), null, null, null, 7, 0.01, null, TR_DESC);
  eq(h.filter(esEnTransito).length, 0, "no debe quedar en transito");
  const inf = h.filter(function(x){ return x.clase === "informativo" && /Descargo/.test(x.concepto || ""); });
  eq(inf.length, 1, "falta el informativo del descargo");
  cerca(inf[0].monto, 405.00);
});

test("Paso 2: sin compensacion y sin etiqueta, el mismo importe NO es descargo", () => {
  // La partida sigue pendiente en el banco: un deposito nuevo que coincida por casualidad debe seguir
  // su camino normal (en transito de fin de mes), no borrarse como descargo.
  const cg = [{ fecha: "2026-02-28", debito: 0, credito: 405.00, descripcion: "DEPOSITO POR TARJETA CLAVE STG DEL 28/02/2026", referencia: "ME-9", fila: 5 }];
  const h = paso2(cg, [], [], null, null, null, 7, 0.01, null, TR_DESC);
  eq(h.filter(function(x){ return x.clase === "informativo" && /Descargo/.test(x.concepto || ""); }).length, 0);
  eq(h.filter(esEnTransito).length, 1, "queda en transito, como corresponde");
});

test("Paso 2: la etiqueta DESCARGO matchea directo, y sin correspondencia avisa", () => {
  // Con la palabra DESCARGO la intencion es explicita: se acepta contra cualquier partida del transito
  // previo aunque el estado no muestre la compensacion (p.ej. estado aun no exportado).
  const cg = [{ fecha: "2026-02-15", debito: 0, credito: 405.00, descripcion: "DESCARGO TRANSITO ENERO STG", referencia: "ME-9", fila: 5 }];
  const h = paso2(cg, [], [], null, null, null, 7, 0.01, null, TR_DESC);
  eq(h.filter(function(x){ return x.clase === "informativo" && /Descargo/.test(x.concepto || ""); }).length, 1);
  // Y si dice DESCARGO pero el importe no corresponde a nada, se avisa en vez de callar.
  const cg2 = [{ fecha: "2026-02-15", debito: 0, credito: 999.99, descripcion: "DESCARGO TRANSITO ENERO STG", referencia: "ME-9", fila: 5 }];
  const h2 = paso2(cg2, [], [], null, null, null, 7, 0.01, null, TR_DESC);
  const av = h2.filter(function(x){ return x.clase === "aviso" && /correspondencia/.test(x.concepto || ""); });
  eq(av.length, 1, "falta el aviso de DESCARGO sin correspondencia");
});

test("Paso 3: el debito del navegador que descarga transito compensado no queda en transito", () => {
  // El mismo asiento visto del lado del banco (debito al banco). Camino sin CK (conciliarBancoEstado)...
  const dStg = [{ fecha: "2026-02-05", debito: 405.00, credito: 0, descripcion: "DESCARGO TRANSITO ENERO", referencia: "ME-9", fila: 4 }];
  const h = paso3([], dStg, [], EST_DESC.map(function(x){ return Object.assign({}, x); }), null, null, 7, 0.01, null, TR_DESC);
  eq(contarRojas(h), 0);
  eq(h.filter(esEnTransito).length, 0, "no debe quedar en transito");
  eq(h.filter(function(x){ return x.clase === "informativo" && /Descargo/.test(x.concepto || ""); }).length, 1);
  // ...y camino con concepto de cheque (pasa por la conciliacion de cheques): el ME-1855 de febrero.
  const dB = [{ fecha: "2026-02-05", debito: 405.00, credito: 0, descripcion: "DESCARGO DE CK DE ENERO", referencia: "ME-9", fila: 4 }];
  const trB = [{ fecha: "2026-01-28", banco: "Banistmo", monto: 405.00, concepto: "cheque en transito", sentido: "credito" }];
  const estB = [{ fecha: "2026-02-02", descripcion: "DEPOSITO", debito: 0, credito: 405.00, fila: 2 }];
  const h2 = paso3(dB, [], estB, [], null, null, 7, 0.01, null, trB);
  eq(h2.filter(esEnTransito).length, 0, "el cheque-descargo tampoco queda en transito");
  eq(h2.filter(function(x){ return x.clase === "informativo" && /Descargo/.test(x.concepto || ""); }).length, 1);
});

test("la misma partida con fechas distintas en dos pasos se cuenta una sola vez", () => {
  // El Paso 2 usa la fecha del reporte (cheque recibido el 11-feb) y el Paso 3 la del asiento (digitado
  // el 12-feb): con fecha exacta se contaba dos veces. La ventana de dias del cotejo lo resuelve.
  STATE.options = { ventanaDias: 7, tolerancia: 0.01 };
  STATE.results = {
    paso2: [{ clase: "en_transito", motivo: "cheque pendiente por cambiar", banco: "Banistmo", fecha: "2026-02-11", monto: 273.49, concepto: "Cheque (detalle individual)", texto: "x" }],
    paso3: [{ clase: "en_transito", motivo: "cheque pendiente por cambiar", banco: "Banistmo", fecha: "2026-02-12", monto: 273.49, concepto: "DEPOSITO DE BANISTMO CK 12/02/2026", texto: "x" }]
  };
  eq(recolectarEnTransito().length, 1, "es la misma plata");
  cerca(transitoPorMetodo().total, 273.49);
});

test("el renglon de apertura sale de sus partidas, no de una resta", () => {
  // Calculado como apertura - pendiente - descargado, el renglon absorbia cualquier descuadre de la
  // apertura y lo presentaba como plata por descargar: en junio de 2026 pedia un asiento de 14,463.12
  // cuando las partidas que de verdad habian compensado sumaban 1,307.78. Ahora sale de las partidas, y
  // el detalle cuadra con el total por construccion.
  STATE.transitoPrevio = null; STATE.diarioCaja = null; STATE.chequesDetalle = null;
  STATE.estados = null; STATE.retVisaDetalle = null;
  // Apertura de 9,000 contra un transito previo de 750: un descuadre enorme, que NO es plata por descargar.
  STATE.saldoCajaGeneral = { inicial: 9000, final: 600, fechaFinal: "2026-02-28" };
  const inf = { clase: "informativo", concepto: "Descargo de transito", banco: "STG", fecha: "2026-02-10", monto: 350,
                partidas: [{ banco: "STG", fecha: "2026-01-20", monto: 350, concepto: "deposito" }], texto: "x" };
  STATE.results = {
    paso0: [
      { clase: "en_transito", motivo: "compensó — venía del mes anterior", banco: "STG", fecha: "2026-02-05", monto: 350, concepto: "deposito", texto: "x" },
      { clase: "en_transito", motivo: "compensó — venía del mes anterior", banco: "STG", fecha: "2026-02-06", monto: 120, concepto: "deposito", texto: "x" },
      { clase: "en_transito", motivo: "aún pendiente", banco: "STG", fecha: "2026-01-25", monto: 400, concepto: "deposito", texto: "x" }
    ],
    paso1: [inf],
    paso3: [Object.assign({}, inf)]
  };
  // El mismo descargo lo ven dos pasos: se cuenta una sola vez.
  cerca(totalDescargado(), 350, "un solo asiento, aunque lo vean dos pasos");
  const ap = partidasApertura();
  eq(ap.length, 1, "de las dos compensadas, una ya tiene descargo");
  cerca(ap[0].monto, 120);
  const d = desgloseSaldoCaja();
  cerca(d.compenso, 120, "solo lo que compenso y sigue sin descargar");
  cerca(d.compenso, ap.reduce(function(a,x){ return a+x.monto; },0), "el renglon es la suma de su detalle");
});

test("una remision de tarjeta al arranque del mes es compensacion del mes anterior, no diferencia", () => {
  // Febrero 2026: el 01 fue domingo y el banco arranco el 02. La remision V/MC de 230.31 del 02-feb
  // (ventas de fin de enero, asiento en el diario de enero) salia como roja porque la regla comparaba
  // contra el dia 1 del calendario. Ahora el limite es el primer dia CON MOVIMIENTO, y las remisiones
  // tienen 3 dias habiles de margen (clarean con rezago).
  const est = [
    { fecha: "2026-02-02", descripcion: "CR REMISION - V/MC PAGO DE FACTURACION//01866314", debito: 0, credito: 230.31, fila: 3 },
    { fecha: "2026-02-03", descripcion: "CR REMISION - CLAVE PAGO DE FACTURACION//01866314", debito: 0, credito: 359.71, fila: 4 },
    { fecha: "2026-02-02", descripcion: "DEPOSITO", debito: 0, credito: 500.00, fila: 5 },
    { fecha: "2026-02-10", descripcion: "CR REMISION - V/MC PAGO DE FACTURACION//01866314", debito: 0, credito: 777.77, fila: 6 },
    { fecha: "2026-02-10", descripcion: "MOVIMIENTO RELLENO", debito: 5, credito: 0, fila: 7 }
  ];
  const h = paso3(est.length ? [] : null, [], est, [], null, null, 7, 0.01, null, null);
  const porMonto = function(m){ return h.filter(function(x){ return Math.abs(x.monto - m) < 0.005; })[0]; };
  eq(porMonto(230.31).clase, "en_transito", "remision del primer dia con movimiento");
  eq(porMonto(359.71).clase, "en_transito", "remision al dia siguiente, dentro del margen de rezago");
  if (!/mes anterior/i.test(porMonto(230.31).motivo)) throw new Error("debe contar como entrante del mes anterior");
  eq(porMonto(500.00).clase, "en_transito", "un deposito comun del primer dia con movimiento tambien");
  eq(porMonto(777.77).clase, "diff", "una remision a mitad de mes sigue siendo diferencia real");
  // Y como son ENTRANTES (ya compensaron), no se arrastran al resumen en transito del proximo mes.
  STATE.results = { paso3: h };
  eq(recolectarEnTransito().filter(function(x){ return Math.abs(x.monto-230.31)<0.005; }).length, 0);
});

test("el historial en transito muestra cada partida y marca el arrastre de meses viejos", () => {
  // El motor arrastra sin limite de tiempo, pero el cierre solo mostraba totales por metodo: un cheque
  // de diciembre invisible en pantalla es un deposito omitido que nadie va a notar.
  STATE.periodos = { mesTrabajo: "2026-02" };
  STATE.saldoCajaGeneral = { inicial: 0, final: 100, fechaFinal: "2026-02-28" };
  STATE.transitoPrevio = null; STATE.diarioCaja = null; STATE.chequesDetalle = null;
  STATE.results = { paso0: [
    { clase: "en_transito", motivo: "aún pendiente de compensar", banco: "Banistmo", fecha: "2025-10-15", monto: 500.00, concepto: "cheque en transito", texto: "x" },
    { clase: "en_transito", motivo: "aún pendiente de compensar", banco: "Banistmo", fecha: "2025-12-22", monto: 435.71, concepto: "cheque en transito", texto: "x" }
  ], paso2: [
    { clase: "en_transito", motivo: "último día del mes", banco: "STG", fecha: "2026-02-28", monto: 90.00, concepto: "Cheque (detalle individual)", texto: "x" }
  ]};
  const h = tablaTransitoHtml();
  ["2025-10-15", "2025-12-22", "2026-02-28"].forEach(function(f){
    if (h.indexOf(f) < 0) throw new Error("falta la partida del " + f);
  });
  if (h.indexOf("arrastre de diciembre 2025") < 0) throw new Error("no marca el arrastre de diciembre");
  // El de octubre lleva mas de 4 meses (136 dias al cierre): un cheque ya vencido debe alertar fuerte.
  if (h.indexOf("más de 4 meses") < 0) throw new Error("no alerta el cheque vencido");
  if (h.indexOf("2 viene(n) arrastrándose") < 0) throw new Error("no cuenta el arrastre en la nota");
  // Y el motor los sigue arrastrando: los tres estan en el resumen, sin limite de antiguedad.
  eq(recolectarEnTransito().length, 3);
});

test("los asientos sugeridos salen del estado de cuenta, no de una diferencia", () => {
  // Los cargos son dato duro: se leen del estado y del informe de retenciones, y se desglosan por banco
  // y concepto para poder digitar el asiento directo. Deducirlos por diferencia arrastraria cualquier
  // otro descuadre al renglon de gastos bancarios.
  STATE.transitoPrevio = null; STATE.diarioCaja = null; STATE.chequesDetalle = null;
  // La cuenta cierra en 1,894.32 con 1,000.00 en transito: los 894.32 de residuo son los cargos que
  // quedaron atrapados adentro. Sin residuo no hay nada que sacar de Caja General (ver el test de abajo).
  STATE.saldoCajaGeneral = { inicial: 0, final: 1894.32, fechaFinal: "2026-02-28" };
  STATE.results = { paso2: [{ clase: "en_transito", motivo: "último día del mes", banco: "STG", fecha: "2026-02-28", monto: 1000, concepto: "Cheque (detalle individual)", texto: "x" }] };
  STATE.estados = { Banistmo: [
    { fecha: "2026-02-15", debito: 170.00, credito: 0, descripcion: "COMISION V/MC ESTABLECIMIENTO AFILIADO" },
    { fecha: "2026-02-15", debito: 22.76, credito: 0, descripcion: "ITBMS SOBRE COMISION V/MC" },
    { fecha: "2026-02-20", debito: 503.11, credito: 0, descripcion: "RETENCION ITBMS V/MC" }
  ]};
  STATE.retVisaDetalle = [{ fecha: "2026-02-10", bruto: 500, retenciones: -198.45, neto: 301.55 }];
  const h = asientosSugeridosHtml();
  if (h.indexOf("Cargos bancarios y de facturación de tarjeta") < 0) throw new Error("falta el asiento de cargos");
  // 170.00 + 22.76 + 503.11 + 198.45 = 894.32
  if (h.indexOf("894.32") < 0) throw new Error("el total de los cargos no cuadra");
  ["Retención ITBMS", "Comisión", "ITBMS", "Retención VISA"].forEach(function(t){
    if (h.indexOf(t) < 0) throw new Error("falta el desglose de " + t);
  });
  if (h.indexOf("[1.1.8] Caja General") < 0) throw new Error("el asiento no nombra la cuenta a acreditar");
  STATE.estados = null; STATE.retVisaDetalle = null;
});

test("si no queda ningun asiento por registrar, el bloque lo dice", () => {
  // Sin cargos ni apertura sin descargar, el saldo YA es el transito: el pie tiene que decirlo en vez de
  // quedar vacio y hacer dudar de si se calculo algo.
  STATE.estados = null; STATE.retVisaDetalle = null;
  STATE.transitoPrevio = null; STATE.diarioCaja = null; STATE.chequesDetalle = null;
  STATE.saldoCajaGeneral = { inicial: 0, final: 500, fechaFinal: "2026-02-28" };
  STATE.results = { paso2: [{ clase: "en_transito", motivo: "último día del mes", banco: "STG", fecha: "2026-02-28", monto: 500, concepto: "Cheque (detalle individual)", texto: "x" }] };
  const h = asientosSugeridosHtml();
  if (h.indexOf("No queda ninguno") < 0) throw new Error("deberia decir que no queda nada por registrar");
});

test("un deposito por tarjeta no cuadra con lineas de otro concepto", () => {
  // 17-jun-2026: el deposito de tarjeta de 847.07 "cuadro" con 609.00 de un pago de certificado + 236.82
  // de una remision clave + 1.26 sueltos. La suma daba, pero le robo al deposito del 22 la remision que
  // era suya, y ese termino saliendo como diferencia. Un deposito por tarjeta compensa en remisiones.
  const cg = [{ fecha: "2026-06-17", debito: 0, credito: 847.07, descripcion: "DEPOSITO POR TARJETA CLAVE STG DEL 17/6/2026", referencia: "ME-1", fila: 5 }];
  const est = [
    { fecha: "2026-06-23", descripcion: "Pago De Shopping Petty Certificado", debito: 0, credito: 609.00, fila: 2 },
    { fecha: "2026-06-23", descripcion: "Remision Clave 016005605", debito: 0, credito: 236.82, fila: 3 },
    { fecha: "2026-06-22", descripcion: "Descripción", debito: 0, credito: 1.26, fila: 4 },
    { fecha: "2026-06-18", descripcion: "Remision Clave 016005605", debito: 0, credito: 435.22, fila: 5 }
  ];
  const h = paso2(cg, [], est, null, null, null, 7, 0.01, null, null);
  // No cuadra por combinacion falsa: queda pendiente (en transito), que es lo honesto.
  eq(h.filter(function(x){ return x.clase === "en_transito" || (x.clase || "diff") === "diff"; }).length, 1);
  // Y la remision del 23 NO fue consumida: sigue disponible para el deposito que le corresponde.
  if (est[1]._transitoUsado) throw new Error("no debia tocar la remision del 23");
});

test("la partida VISA del desglose se busca NETA de retencion", () => {
  // 22-jun-2026: el asiento de 480.43 dice CLAVE pero es VISA 243.61 + CLAVE 236.82. La VISA compensa
  // neta (243.61 - 11.91 = 231.70) y la CLAVE al dia siguiente. El desglose buscaba la VISA por su bruto
  // y no la encontraba nunca, asi que el asiento entero salia como diferencia.
  const cg = [{ fecha: "2026-06-22", debito: 0, credito: 480.43, descripcion: "DEPOSITO POR TARJETA CLAVE STG DEL 22/6/2026", referencia: "ME-00000001976", fila: 9 }];
  const reporte = [
    { fecha: "2026-06-22", banco: "STG", metodo: "VISA", monto: 243.61, cajera: "A" },
    { fecha: "2026-06-22", banco: "STG", metodo: "CLAVE", monto: 236.82, cajera: "A" }
  ];
  const est = [
    { fecha: "2026-06-22", descripcion: "Remisión V/Mc 016005605 Liq. No. 3906896", debito: 0, credito: 231.70, fila: 2 },
    { fecha: "2026-06-23", descripcion: "Remision Clave 016005605", debito: 0, credito: 236.82, fila: 3 }
  ];
  const ret = { "2026-06-22": 11.91 };
  const h = paso2(cg, [], est, null, ret, null, 7, 0.01, reporte, null);
  eq(contarRojas(h), 0, "las dos partidas compensaron");
  eq(h.filter(esEnTransito).length, 0, "y no queda nada en transito");
  // Sin el informe de retenciones no hay como saber el neto: ahi si queda pendiente.
  const h2 = paso2(cg, [], est.map(function(x){ return Object.assign({}, x); }), null, null, null, 7, 0.01, reporte, null);
  if (contarRojas(h2) + h2.filter(esEnTransito).length === 0) throw new Error("sin retenciones no deberia cuadrar solo");
});

test("la ventana de compensacion del Paso 0 depende del tipo de partida", () => {
  // Un cheque puede clarear hasta 4 meses despues; un deposito de ventanilla o de efectivo, no. Con una
  // ventana unica de 366 dias, el deposito de B/ 1.92 del 20-mar-2026 "compenso" con otro 1.92 del
  // 03-jun (75 dias despues) por pura coincidencia de importe, y dejo de arrastrarse justo cuando esa
  // insistencia es la senal de que el deposito nunca se hizo.
  eq(ventanaTransito({ concepto: "Cheque en circulacion" }), 90);
  eq(ventanaTransito({ concepto: "deposito en transito" }), 15);
  eq(ventanaTransito({ concepto: "DEPOSITO POR TARJETA CLAVE STG" }), 12);

  CAL_BANCARIO = null;
  const previo = [
    { fecha: "2026-03-20", banco: "STG", monto: 1.92, concepto: "deposito en transito", sentido: "credito" },
    { fecha: "2026-03-19", banco: "STG", monto: 500.00, concepto: "Cheque en circulacion", sentido: "credito" }
  ];
  const estado = [
    { fecha: "2026-06-03", descripcion: "Descripción", debito: 0, credito: 1.92, fila: 2 },
    { fecha: "2026-06-03", descripcion: "DEPOSITO", debito: 0, credito: 500.00, fila: 3 }
  ];
  const r = consumirTransitoPrevio(previo, { STG: estado }, 0.01);
  const pend = r.pendientes.map(function(p){ return p.monto; });
  if (pend.indexOf(1.92) < 0) throw new Error("el deposito de 1.92 a 75 dias no debia darse por compensado");
  eq(r.compensadas.length, 1, "el cheque si compensa: para el la ventana es de 4 meses");
  cerca(r.compensadas[0].monto, 500.00);
});

test("un ACH puede compensar ANTES del asiento; el resto de los metodos no", () => {
  // 27-jun-2026: el ACH de 1,313.10 entro al banco el 22 (100.00 + 579.10 + 25.00) y el 23 (609.00), o
  // sea antes de que se registrara el asiento. Eso es normal en un ACH: se ordena y despues se digita.
  const est = [
    { fecha: "2026-06-22", descripcion: "Bouti A Petty Cert De Mayo", debito: 0, credito: 579.10, fila: 2 },
    { fecha: "2026-06-22", descripcion: "Son Import A Petty Certificado", debito: 0, credito: 25.00, fila: 3 },
    { fecha: "2026-06-22", descripcion: "Bouti A Petty Certif", debito: 0, credito: 100.00, fila: 4 },
    { fecha: "2026-06-23", descripcion: "Pago De Shopping Petty Certificado", debito: 0, credito: 609.00, fila: 5 }
  ];
  const ach = [{ fecha: "2026-06-27", debito: 1313.10, credito: 0, descripcion: "DEPOSITO ACH STG DEL 27/6/2026", referencia: "ME-1", fila: 9 }];
  const c = conciliarBancoEstado(ach, est.map(function(x){ return Object.assign({}, x); }), 7, 0.01, null);
  eq(c.faltanEnBanco.length, 0, "el ACH tiene que cotejar aunque el banco lo haya acreditado antes");

  // El mismo importe y las mismas lineas, pero como deposito de EFECTIVO: ahi no puede ser anterior.
  const efe = [{ fecha: "2026-06-27", debito: 1313.10, credito: 0, descripcion: "DEPOSITO BRINKS DEL 27/6/2026", referencia: "ME-2", fila: 9 }];
  const c2 = conciliarBancoEstado(efe, est.map(function(x){ return Object.assign({}, x); }), 7, 0.01, null);
  eq(c2.faltanEnBanco.length, 1, "un deposito de efectivo no se acredita antes de entregarse");
});

test("una misma partida vista por tres pasos se cuenta una sola vez", () => {
  // Junio 2026: el Yappy de 16.04 lo veian el Paso 0, el 2 y el 3. Al marcarlo consumido en el Paso 2
  // dejaba de estar disponible para el 3, que lo volvia a sumar: el transito quedaba inflado en 16.04.
  STATE.options = { ventanaDias: 7, tolerancia: 0.01 };
  const base = { clase: "en_transito", banco: "Banco General", fecha: "2026-06-30", monto: 16.04, texto: "x" };
  STATE.results = {
    paso0: [Object.assign({}, base, { motivo: "aún pendiente de compensar", concepto: "yappy en transito" })],
    paso2: [Object.assign({}, base, { motivo: "último día del mes", concepto: "DEPOSITO POR YAPPY DEL 30/06/2026" })],
    paso3: [Object.assign({}, base, { motivo: "último día del mes", concepto: "DEPOSITO POR YAPPY DEL 30/06/2026" })]
  };
  eq(recolectarEnTransito().length, 1, "es la misma plata vista tres veces");
  cerca(transitoPorMetodo().total, 16.04);

  // Pero dos partidas DISTINTAS del mismo importe y dia dentro de un mismo paso siguen siendo dos.
  STATE.results = { paso2: [
    { clase: "en_transito", motivo: "x", banco: "Banistmo", fecha: "2026-02-27", monto: 90.00, concepto: "Cheque (detalle individual)", texto: "x" },
    { clase: "en_transito", motivo: "x", banco: "Banistmo", fecha: "2026-02-27", monto: 90.00, concepto: "Cheque (detalle individual)", texto: "x" }
  ]};
  eq(recolectarEnTransito().length, 2, "dos cheques iguales del mismo dia son dos partidas reales");
});

test("el renglon de apertura compensada muestra que partidas lo componen", () => {
  // El renglon daba un total y nada mas: no habia forma de saber que asiento falta. Son las partidas del
  // Paso 0 que ya compensaron en el banco y todavia no tienen su descargo asentado.
  STATE.transitoPrevio = null; STATE.diarioCaja = null; STATE.chequesDetalle = null;
  STATE.estados = null; STATE.retVisaDetalle = null;
  STATE.saldoCajaGeneral = { inicial: 1000, final: 800, fechaFinal: "2026-02-28" };
  STATE.results = {
    paso0: [
      { clase: "en_transito", motivo: "compensó — venía del mes anterior", banco: "STG", fecha: "2026-02-02", monto: 246.20, concepto: "DEPOSITO POR TARJETA CLAVE STG DEL 31/01/2026", texto: "x" },
      { clase: "en_transito", motivo: "compensó — venía del mes anterior", banco: "Banistmo", fecha: "2026-02-03", monto: 153.56, concepto: "Cheque (detalle individual)", texto: "x" },
      { clase: "en_transito", motivo: "aún pendiente de compensar", banco: "Banistmo", fecha: "2025-12-22", monto: 600.24, concepto: "cheque en transito", texto: "x" }
    ],
    // El descargo del cheque SI se asento: esa partida no debe aparecer en el detalle.
    paso3: [{ clase: "informativo", concepto: "Descargo de transito", banco: "Banistmo", fecha: "2026-02-03", monto: 153.56,
              partidas: [{ banco: "Banistmo", fecha: "2026-01-15", monto: 153.56, concepto: "Cheque (detalle individual)" }], texto: "x" }]
  };
  const ap = partidasApertura();
  eq(ap.length, 1, "solo la que no tiene descargo");
  cerca(ap[0].monto, 246.20);
  // Y el detalle suma exactamente lo que dice el renglon.
  const d = desgloseSaldoCaja();
  cerca(ap.reduce(function(a,x){ return a+x.monto; },0), d.compenso, "el detalle cuadra con el total");
  const h = desgloseSaldoCajaHtml();
  if (h.indexOf("Apertura que ya compensó en el banco") < 0) throw new Error("falta el bloque");
  // El concepto se recorta a 44 caracteres en la tabla, asi que se busca el prefijo.
  if (h.indexOf("DEPOSITO POR TARJETA CLAVE STG DEL") < 0) throw new Error("no lista la partida");
  if (h.indexOf("Cheque (detalle individual)") >= 0) throw new Error("lista una que ya se descargo");
});

test("el descargo visto solo por el Paso 1 tambien excluye sus partidas del detalle", () => {
  // El Paso 1 detecta el descargo desde el credito en Caja General, sin necesidad del navegador del
  // banco. Su hallazgo no llevaba la lista de partidas, asi que el TOTAL del renglon si restaba el
  // descargo pero el DETALLE listaba esas mismas partidas como pendientes: la tabla contradecia al
  // numero de arriba. Pasaba con los 6 cheques de Banistmo de febrero cuando faltaba ese navegador.
  const cg = [{ fecha: "2026-02-02", debito: 0, credito: 490.00, descripcion: "DESCARGO CK BANISTMO EN CIRCULACION DE ENERO", referencia: "ME-1855", fila: 8 }];
  const transito = [
    { fecha: "2026-01-15", banco: "Banistmo", monto: 250.00, concepto: "Cheque (detalle individual)", sentido: "credito" },
    { fecha: "2026-01-22", banco: "Banistmo", monto: 240.00, concepto: "Cheque (detalle individual)", sentido: "credito" }
  ];
  const h1 = paso1([], cg, null, 0.01, [], "2026-02-01", transito);
  const inf = h1.filter(function(x){ return x.clase === "informativo" && /Descargo/.test(x.concepto || ""); });
  eq(inf.length, 1, "el Paso 1 tiene que reconocer el descargo");
  if (!inf[0].partidas) throw new Error("el hallazgo del Paso 1 debe llevar las partidas que descarga");
  eq(inf[0].partidas.length, 2);

  // Con ese hallazgo, el detalle de la apertura no debe listar las dos partidas ya descargadas.
  STATE.transitoPrevio = null; STATE.diarioCaja = null; STATE.chequesDetalle = null;
  STATE.estados = null; STATE.retVisaDetalle = null;
  STATE.saldoCajaGeneral = { inicial: 800, final: 600, fechaFinal: "2026-02-28" };
  STATE.results = {
    paso0: [
      { clase: "en_transito", motivo: "compensó — venía del mes anterior", banco: "Banistmo", fecha: "2026-02-03", monto: 250.00, concepto: "Cheque (detalle individual)", texto: "x" },
      { clase: "en_transito", motivo: "compensó — venía del mes anterior", banco: "Banistmo", fecha: "2026-02-09", monto: 240.00, concepto: "Cheque (detalle individual)", texto: "x" },
      { clase: "en_transito", motivo: "compensó — venía del mes anterior", banco: "STG", fecha: "2026-02-02", monto: 310.00, concepto: "DEPOSITO BRINKS", texto: "x" }
    ],
    paso1: h1
  };
  const ap = partidasApertura();
  eq(ap.length, 1, "solo la de STG, que no tiene descargo");
  cerca(ap[0].monto, 310.00);
  // Y el detalle cuadra con el total del renglon.
  cerca(ap.reduce(function(a,x){ return a+x.monto; },0), desgloseSaldoCaja().compenso, "detalle = renglon");
});

test("un archivo con celdas de importe ilegibles no se puede subir", () => {
  // Se leerian como CERO y esa partida quedaria fuera del cotejo: el paso saldria "sin diferencias" con
  // plata faltando. Mejor rechazarlo al subirlo, que es cuando corregir el Excel cuesta menos.
  const filas = [];
  filas[5] = [null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,"CHEQUE"];
  filas[6] = ["Fecha","Empresa","Cajera","Efectivo\nBrink",null,null,null,null,null,null,null,null,null,null,null,"Cheque\nSr.George","Cheque\nBanistmo"];
  filas[7] = ["2026-02-11","PETTY SHOP","VERONICA",100,null,null,null,null,null,null,null,null,null,null,null,0,50];
  filas[18] = ["2026-02-12","PETTY SHOP","DARITZA",80,null,null,null,null,null,null,null,null,null,null,null,0,"273.49-255.60-164.08-292.62"];
  const libro = filas; libro.hojas = { "FEBRERO ": filas };
  const msg = validarArchivoParaCasilla("reporte", libro);
  if (!msg) throw new Error("deberia rechazar el archivo");
  if (msg.indexOf("273.49-255.60-164.08-292.62") < 0) throw new Error("no dice cual es el valor ilegible");
  if (msg.indexOf("celda Q19") < 0) throw new Error("no dice en que celda esta");
  if (msg.indexOf("Cheque / Banistmo") < 0) throw new Error("no dice de que columna es");

  // El mismo archivo con la celda corregida entra sin problema.
  filas[18][16] = 985.79;
  eq(validarArchivoParaCasilla("reporte", libro), null, "corregida, tiene que entrar");

  // Y el contador global no queda alterado: lo usa el aviso de cada paso.
  ilegiblesN = 0; ilegiblesVals = [];
  filas[18][16] = "no es un numero";
  validarArchivoParaCasilla("reporte", libro);
  eq(ilegiblesN, 0, "la validacion no debe ensuciar el contador del cotejo");
  filas[18][16] = 985.79;
});

test("el Paso 2 cuadra un ACH que el banco partio en cuatro abonos", () => {
  // 27-jun-2026: Caja General registra el ACH de 1,313.10 en un solo asiento y el banco lo acredito
  // separado, un abono por cada quien transfirio: 100.00 + 579.10 + 25.00 el 22 y 609.00 el 23. Son
  // CUATRO lineas y buscarCombinacion solo prueba hasta tres. El subset-sum sobre el pool entero se
  // cortaba por el tope de nodos, asi que primero se reduce a las lineas donde un ACH puede caer.
  CAL_BANCARIO = null;
  const cg = [{ fecha: "2026-06-27", debito: 0, credito: 1313.10, descripcion: "DEPOSITO ACH STG DEL 27/6/2026", referencia: "ME-1983", fila: 9 }];
  const est = [
    { fecha: "2026-06-22", descripcion: "Bouti A Petty Certif", debito: 0, credito: 100.00, fila: 2 },
    { fecha: "2026-06-22", descripcion: "Bouti A Petty Cert De Mayo", debito: 0, credito: 579.10, fila: 3 },
    { fecha: "2026-06-22", descripcion: "Son Import A Petty Certificado", debito: 0, credito: 25.00, fila: 4 },
    { fecha: "2026-06-23", descripcion: "Pago De Shopping Petty Certificado", debito: 0, credito: 609.00, fila: 5 }
  ];
  const h = paso2(cg, [], est, null, null, null, 7, 0.01, null, null);
  eq(contarRojas(h), 0, "el ACH tiene que cuadrar");
  eq(h.filter(esEnTransito).length, 0, "y no queda en transito");
});

test("el pool de un ACH descarta tarjeta, efectivo del camion y cargos", () => {
  // Un ACH cae en transferencias y depositos de terceros, nunca en una remision de tarjeta ni en el
  // camion de valores. Ademas de ser lo correcto, es lo que hace que el subset-sum no se corte.
  const pool = [
    { fecha: "2026-06-22", desc: "Bouti A Petty Certif", monto: 100 },
    { fecha: "2026-06-22", desc: "Remisión V/Mc 016005605", monto: 231.70 },
    { fecha: "2026-06-22", desc: "Remision Clave 016005605", monto: 236.82 },
    { fecha: "2026-06-22", desc: "Ach De Brinks Panama, S.A.", monto: 310 },
    { fecha: "2026-06-22", desc: "COMISION V/MC ESTABLECIMIENTO", monto: 12 }
  ];
  const sub = poolParaAch(pool);
  eq(sub.length, 1, "solo la transferencia del cliente");
  eq(sub[0].desc, "Bouti A Petty Certif");
});

test("el resumen en transito corrige las fechas que Excel guardo invertidas", () => {
  // Excel guarda las fechas ambiguas (dia <= 12) como Date con MES/DIA cambiados: el cheque del 07-abr
  // quedaba como 04-jul y el del 12-may como 05-dic. Con eso la partida viaja al futuro, nunca compensa
  // --el matching va hacia adelante-- y el historial la marca vencida por mas de 4 meses.
  // Las inequivocas (dia > 12) dan el rango real; en el resumen de junio venian como TEXTO.
  const rows = [
    ["Fecha","Banco","Monto","Concepto","Comprobante"],
    ["19/3/2026", "Banistmo", 500.00, "deposito de Banistmo CK", ""],
    ["20/4/2026", "Banistmo", 85.50, "deposito de Banistmo CK", ""],
    ["30/5/2026", "Banistmo", 224.89, "deposito de Banistmo CK", ""],
    [new Date(2026, 6, 4), "Banistmo", 66.45, "deposito de Banistmo CK", ""],
    [new Date(2026, 11, 5), "Banistmo", 270.41, "deposito de Banistmo CK", ""],
    [new Date(2026, 3, 25), "Banistmo", 289.60, "deposito de Banistmo CK", ""]
  ];
  const tr = parseTransitoPrevio(rows);
  const porMonto = function(m){ return tr.filter(function(x){ return Math.abs(x.monto-m)<0.005; })[0]; };
  eq(porMonto(66.45).fecha, "2026-04-07", "04-jul era 07-abr");
  eq(porMonto(270.41).fecha, "2026-05-12", "05-dic era 12-may");
  // Las que ya caian dentro del rango no se tocan, ambiguas o no.
  eq(porMonto(289.60).fecha, "2026-04-25");
  eq(porMonto(500.00).fecha, "2026-03-19");
  eq(porMonto(224.89).fecha, "2026-05-30");
});

test("el asiento de descargo muestra las partidas que lo componen", () => {
  // Pedia un monto sin decir de que salia: el historial en transito de abajo es otra cosa (lo que queda
  // pendiente) y no tiene por que sumar lo mismo, asi que no habia con que contrastarlo.
  STATE.transitoPrevio = null; STATE.diarioCaja = null; STATE.chequesDetalle = null;
  STATE.estados = null; STATE.retVisaDetalle = null;
  STATE.saldoCajaGeneral = { inicial: 500, final: 900, fechaFinal: "2026-06-30" };
  STATE.results = { paso0: [
    { clase: "en_transito", motivo: "compensó — venía del mes anterior", banco: "Banistmo", fecha: "2026-06-15", monto: 66.45, concepto: "deposito de Banistmo CK", texto: "x" },
    { clase: "en_transito", motivo: "compensó — venía del mes anterior", banco: "Banistmo", fecha: "2026-06-03", monto: 224.89, concepto: "deposito de Banistmo CK", texto: "x" }
  ]};
  const h = asientosSugeridosHtml();
  if (h.indexOf("Descargo del tránsito del mes anterior") < 0) throw new Error("falta el asiento");
  ["2026-06-15", "66.45", "2026-06-03", "224.89", "291.34"].forEach(function(t){
    if (h.indexOf(t) < 0) throw new Error("el asiento no muestra " + t);
  });
});

test("el efectivo del dia se empareja partida por partida antes que por la suma", () => {
  // El banco acredita el Brinks por un lado y la ventanilla por otro, y hasta en dias distintos: el
  // 11-jun-2026 la ventanilla de 3.61 entro el 12 y el Brinks de 535.00 el 15. Buscar la suma del dia
  // primero hacia que una combinacion cuadrara de casualidad y se llevara la linea de otro dia, y esos
  // depositos quedaban en transito teniendo su credito en el banco.
  CAL_BANCARIO = null;
  const diario = [
    { fecha: "2026-06-11", debito: 535.00, credito: 0, descripcion: "DEPOSITO BRINKS DEL 11/6/2026", fila: 2 },
    { fecha: "2026-06-11", debito: 3.61, credito: 0, descripcion: "DEPOSITO DEL 11/6/2026", fila: 3 }
  ];
  const estado = [
    { fecha: "2026-06-12", descripcion: "Descripción", debito: 0, credito: 3.61, fila: 5 },
    { fecha: "2026-06-15", descripcion: "Ach De Brink S Panama S.A.", debito: 0, credito: 535.00, fila: 6 }
  ];
  const c = conciliarBancoEstado(diario, estado, 7, 0.01, null);
  eq(c.faltanEnBanco.length, 0, "los dos tienen su credito en el banco, en dias distintos");

  // Y cuando el banco SI los junta en un solo deposito, la consolidacion por suma sigue funcionando.
  const diario2 = [
    { fecha: "2026-06-11", debito: 535.00, credito: 0, descripcion: "DEPOSITO BRINKS DEL 11/6/2026", fila: 2 },
    { fecha: "2026-06-11", debito: 3.61, credito: 0, descripcion: "DEPOSITO DEL 11/6/2026", fila: 3 }
  ];
  const estado2 = [{ fecha: "2026-06-12", descripcion: "Ach De Brink S Panama S.A.", debito: 0, credito: 538.61, fila: 5 }];
  const c2 = conciliarBancoEstado(diario2, estado2, 7, 0.01, null);
  eq(c2.faltanEnBanco.length, 0, "juntos en una sola linea tambien cuadran");
});

test("la parte de un deposito consolidado no se suma ademas del total", () => {
  // 30-jun-2026: el Paso 2 trae de Caja General el asiento consolidado de 280.21 (VISA 91.26 + CLAVE
  // 188.95) y el Paso 3 ve la CLAVE de 188.95 por separado en el diario del banco. Son la misma plata:
  // sumar las dos inflaba el transito en 188.95.
  STATE.options = { ventanaDias: 7, tolerancia: 0.01 };
  STATE.results = {
    paso2: [{ clase: "en_transito", motivo: "último día del mes", banco: "STG", fecha: "2026-06-30", monto: 280.21,
              concepto: "DEPOSITO POR TARJETA VISA STG DEL 30/06/2026", texto: "x",
              partes: [{ metodo: "VISA", monto: 91.26 }, { metodo: "CLAVE", monto: 188.95 }] }],
    paso3: [{ clase: "en_transito", motivo: "último día del mes", banco: "STG", fecha: "2026-06-30", monto: 188.95,
              concepto: "DEPOSITO POR TARJETA CLAVE STG DEL 30/06/2026", texto: "x" }]
  };
  eq(recolectarEnTransito().length, 1, "es la misma plata");
  cerca(transitoPorMetodo().total, 280.21, "queda el consolidado, que es el total");

  // Una partida que NO es parte del consolidado si se suma.
  STATE.results.paso3.push({ clase: "en_transito", motivo: "último día del mes", banco: "STG", fecha: "2026-06-30",
                             monto: 9.02, concepto: "DEPOSITO DEL 30/06/2026", texto: "x" });
  eq(recolectarEnTransito().length, 2);
  cerca(transitoPorMetodo().total, 289.23);
});

test("cada diferencia dice que asiento hay que registrar", () => {
  // Quien usa esto no tiene formacion contable: "hay una diferencia de B/ 149.73" no alcanza para saber
  // que hacer. La regla de fondo: cuando el dinero sale de caja al banco, el banco se DEBITA y Caja
  // General se ACREDITA.
  // Paso 1, la cajera reporto mas de lo registrado: falta el asiento del deposito.
  const a1 = asientoDelHallazgo({ clase: "diff", banco: "STG", fecha: "2026-02-05", monto: 149.73,
    texto: "Diferencia STG 2026-02-05: reporte de cajeras B/ 202.12 vs. diario Caja General" }, "paso1");
  if (!a1) throw new Error("el Paso 1 deberia sugerir asiento");
  eq(a1.debito, "[1.1.1.10] St. Georges Bank", "el banco recibe: va al debito");
  eq(a1.credito, "[1.1.8] Caja General", "la caja entrega: va al credito");
  cerca(a1.monto, 149.73);
  if (a1.revisarPrimero) throw new Error("este caso es un asiento directo, no un reverso");

  // Paso 1 al reves (el diario tiene mas que el informe): es un reverso y hay que revisar antes.
  const a2 = asientoDelHallazgo({ clase: "diff", banco: "STG", fecha: "2026-02-02", monto: -556.51,
    texto: "Diferencia STG 2026-02-02: reporte de cajeras B/ 1,094.72 vs. diario Caja General" }, "paso1");
  eq(a2.debito, "[1.1.8] Caja General", "el reverso va al reves");
  eq(a2.credito, "[1.1.1.10] St. Georges Bank");
  cerca(a2.monto, 556.51, "el monto va en positivo aunque la diferencia sea negativa");
  if (!a2.revisarPrimero) throw new Error("un reverso hay que revisarlo antes de registrarlo");

  // Paso 3, el banco acredito y no hay asiento: entra plata que no esta en los libros.
  const a3 = asientoDelHallazgo({ clase: "diff", banco: "Banistmo", fecha: "2026-02-26", monto: 371.28,
    texto: "Banistmo 2026-02-26: B/ 371.28 en el estado de cuenta no aparece registrado en el diario contable" }, "paso3");
  eq(a3.debito, "[1.1.1.07] Banistmo");
  eq(a3.credito, "[1.1.8] Caja General");

  // Lo que no se arregla con un asiento no lo sugiere.
  eq(asientoDelHallazgo({ clase: "aviso", banco: "STG", fecha: "2026-02-05", monto: 10, texto: "x" }, "paso1"), null);
  eq(asientoDelHallazgo({ clase: "en_transito", banco: "STG", fecha: "2026-02-05", monto: 10, texto: "x" }, "paso2"), null);
  // Y el HTML lleva las tres lineas del asiento.
  const h = asientoHallazgoHtml(a1);
  ["Débito", "Crédito", "Concepto", "149.73"].forEach(function(t){
    if (h.indexOf(t) < 0) throw new Error("al asiento le falta " + t);
  });
});

test("un asiento ya registrado se marca REGISTRADO", () => {
  // Una vez hecho el asiento y reexportado el navegador, el reporte no debe seguir pidiendolo.
  STATE.transitoPrevio = null; STATE.chequesDetalle = null; STATE.retVisaDetalle = null;
  STATE.saldoCajaGeneral = { inicial: 0, final: 1673.11, fechaFinal: "2026-02-28" };
  STATE.results = { paso2: [{ clase: "en_transito", motivo: "x", banco: "STG", fecha: "2026-02-28", monto: 1000, concepto: "Cheque (detalle individual)", texto: "x" }] };
  STATE.estados = { Banistmo: [
    { fecha: "2026-02-15", debito: 170.00, credito: 0, descripcion: "COMISION V/MC ESTABLECIMIENTO AFILIADO" },
    { fecha: "2026-02-20", debito: 503.11, credito: 0, descripcion: "RETENCION ITBMS V/MC" }
  ]};
  STATE.diarioCaja = [];
  if (asientosSugeridosHtml().indexOf("as-reg") >= 0) throw new Error("sin el asiento no debe decir REGISTRADO");
  // Registrado en un solo renglon.
  STATE.diarioCaja = [{ fecha: "2026-02-28", debito: 0, credito: 673.11, descripcion: "COMISIONES Y RETENCIONES DE TARJETA", referencia: "ME-1899", fila: 9 }];
  if (asientosSugeridosHtml().indexOf("as-reg") < 0) throw new Error("deberia marcarlo REGISTRADO");
  // Digitado renglon por renglon el mismo dia, que es como suele hacerse.
  STATE.diarioCaja = [
    { fecha: "2026-02-28", debito: 0, credito: 170.00, descripcion: "COMISION DE TARJETA", referencia: "ME-1899", fila: 8 },
    { fecha: "2026-02-28", debito: 0, credito: 503.11, descripcion: "RETENCION ITBMS DE TARJETA", referencia: "ME-1899", fila: 9 }
  ];
  if (asientosSugeridosHtml().indexOf("as-reg") < 0) throw new Error("varios renglones del mismo dia tambien cuentan");
  // Ni un importe distinto ni otro concepto lo marcan.
  STATE.diarioCaja = [{ fecha: "2026-02-28", debito: 0, credito: 999.99, descripcion: "COMISION DE TARJETA", referencia: "ME-1", fila: 9 }];
  if (asientosSugeridosHtml().indexOf("as-reg") >= 0) throw new Error("otro importe no es este asiento");
  STATE.diarioCaja = [{ fecha: "2026-02-28", debito: 0, credito: 673.11, descripcion: "DEPOSITO BRINKS DEL 28/02/2026", referencia: "ME-1", fila: 9 }];
  if (asientosSugeridosHtml().indexOf("as-reg") >= 0) throw new Error("otro concepto no es este asiento");
  STATE.estados = null; STATE.diarioCaja = null;
});

test("cada casilla dice de donde sacar su archivo", () => {
  // El nombre de la casilla usa el vocabulario del sistema de origen ("Navegador"), no el de quien la usa.
  // Sin la instruccion de exportacion, alguien que no conoce el circuito no puede ni empezar.
  STATE.files = {};
  ["transitoPrevio","reporte","diarioCaja","estBanistmo","estStg","estBancoGeneral","retVisa",
   "diarioBanistmo","diarioStg","diarioBancoGeneral"].forEach(function(k){
    if (!DE_DONDE[k]) throw new Error("falta la instruccion de " + k);
    const h = dzHtml(k, "x", "y");
    if (h.indexOf("¿De dónde saco este archivo?") < 0) throw new Error("la casilla " + k + " no la muestra");
  });
  // Los estados de cuenta avisan del recorte de fechas: fue causa real de diferencias falsas en febrero.
  ["estBanistmo","estStg","estBancoGeneral"].forEach(function(k){
    if (!/último día del mes/.test(DE_DONDE[k])) throw new Error(k + " no avisa del rango de fechas");
  });
});

test("el reverso esconde el debito/credito hasta confirmar la revision", () => {
  // Un reverso anula un asiento ya registrado. Quien no tiene criterio contable no deberia poder copiar
  // el debito/credito sin antes mirar de donde salio: si el error estaba en el informe y no en la
  // contabilidad, reversar lo empeora.
  const rev = asientoDelHallazgo({ clase: "diff", banco: "STG", fecha: "2026-02-02", monto: -556.51,
    texto: "Diferencia STG 2026-02-02: reporte de cajeras B/ 1,094.72 vs. diario Caja General" }, "paso1");
  const h = asientoHallazgoHtml(rev, "paso1");
  if (h.indexOf("Revisá esto antes de tocar nada") < 0) throw new Error("no encabeza con la advertencia");
  if (h.indexOf("<details") < 0) throw new Error("el detalle del reverso deberia ir plegado");
  // Los pasos de revision del Paso 1 estan y son concretos.
  if (h.indexOf("informe de caja") < 0) throw new Error("no dice que revisar");
  eq((h.match(/<li>/g) || []).length, QUE_REVISAR.paso1.length, "un punto por cada cosa a revisar");
  // El debito/credito existe, pero DENTRO del details.
  const iDet = h.indexOf("<details"), iDeb = h.indexOf("Débito");
  if (!(iDeb > iDet)) throw new Error("el débito quedó fuera del plegado");

  // Un asiento que NO es reverso se muestra directo, sin plegar: no hay nada que confirmar.
  const dir = asientoDelHallazgo({ clase: "diff", banco: "STG", fecha: "2026-02-05", monto: 149.73,
    texto: "Diferencia STG 2026-02-05: reporte de cajeras B/ 202.12 vs. diario Caja General" }, "paso1");
  const h2 = asientoHallazgoHtml(dir, "paso1");
  if (h2.indexOf("<details") >= 0) throw new Error("un asiento directo no debe ir plegado");
  if (h2.indexOf("Asiento que falta registrar") < 0) throw new Error("le falta el titulo");
});

test("ST GEORGES se reconoce como STG", () => {
  // El banco se escribe de varias formas segun quien exporte. Sin esto, el resumen en transito de junio
  // de 2026 traia 1,972.60 con banco "ST GEORGES" y esas cinco partidas quedaban fuera del cotejo del
  // Paso 0: ni compensaban ni quedaban pendientes, desaparecian.
  ["STG", "ST GEORGES", "St. Georges", "DEPOSITO POR TARJETA CLAVE STG"].forEach(function(s){
    eq(clasificarBancoPorTexto(s), "STG", s + " deberia ser STG");
  });
  eq(clasificarBancoPorTexto("Banistmo"), "Banistmo");
  eq(clasificarBancoPorTexto("Banco General"), "Banco General");
});

test("un banco no reconocido en el resumen en transito se denuncia", () => {
  // Una partida cuyo banco no se reconoce no entra a ningun pool: no compensa ni queda pendiente. Que eso
  // pase en silencio es peor que una diferencia, porque el total del resumen deja de cuadrar sin motivo.
  const previo = [
    { fecha: "2026-05-30", banco: "Bancolombia", monto: 500.00, concepto: "deposito en transito", sentido: "credito" },
    { fecha: "2026-05-30", banco: "STG", monto: 100.00, concepto: "deposito en transito", sentido: "credito" }
  ];
  const h = paso0(previo, [], [], null, 7, 0.01);
  const av = h.filter(function(x){ return /no reconozco/.test(x.texto || ""); });
  eq(av.length, 1, "deberia avisar del banco desconocido");
  cerca(av[0].monto, 500.00);
  if (av[0].texto.indexOf("Bancolombia") < 0) throw new Error("no dice cual es el banco raro");
  eq(contarRojas(h) >= 1, true, "es una diferencia, no un aviso menor");
});

test("el arrastre de meses anteriores sale del residuo, en las dos direcciones", () => {
  // Metido dentro del renglon residual, un descuadre de apertura se disfraza de "cargos de tarjeta" y
  // manda a buscar donde no es: en junio de 2026 el residuo daba 9,446.30 cuando los cargos del mes eran
  // 990.54. Y sin contemplar el signo negativo, enero daba -10,466.72 en vez de 2,537.25.
  STATE.chequesDetalle = null; STATE.estados = null; STATE.retVisaDetalle = null;
  // La cuenta abre con 900 y el resumen del mes pasado justifica 400: sobran 500 de meses viejos.
  STATE.saldoCajaGeneral = { inicial: 900, final: 950, fechaFinal: "2026-06-30", fechaInicial: "2026-06-01" };
  STATE.diarioCaja = [];
  STATE.transitoPrevio = [{ fecha: "2026-05-20", banco: "STG", monto: 400, concepto: "deposito en transito", sentido: "credito" }];
  STATE.results = { paso0: [{ clase: "en_transito", motivo: "aún pendiente", banco: "STG", fecha: "2026-05-20", monto: 400, concepto: "deposito", texto: "x" }] };
  let d = desgloseSaldoCaja();
  cerca(d.arrastre, 500, "la cuenta trae 500 de mas al abrir");
  cerca(d.transito + d.compenso + d.resto + d.arrastre, d.final, "los cuatro renglones dan el saldo");
  let h = desgloseSaldoCajaHtml();
  if (h.indexOf("Arrastre de meses anteriores") < 0) throw new Error("falta el bloque de arrastre");
  if (h.indexOf("no se generó este mes") < 0) throw new Error("no explica que no es de este mes");

  // Al reves: la cuenta abre con 200 y el resumen justifica 400. Falta plata en la apertura.
  STATE.saldoCajaGeneral = { inicial: 200, final: 950, fechaFinal: "2026-06-30", fechaInicial: "2026-06-01" };
  d = desgloseSaldoCaja();
  cerca(d.arrastre, -200, "la cuenta abre con 200 de menos");
  cerca(d.transito + d.compenso + d.resto + d.arrastre, d.final, "sigue cuadrando");
  h = desgloseSaldoCajaHtml();
  if (h.indexOf("abre con menos") < 0) throw new Error("no explica el caso inverso");

  // Si la apertura cuadra con el resumen, no hay bloque de arrastre que mostrar.
  STATE.saldoCajaGeneral = { inicial: 400, final: 950, fechaFinal: "2026-06-30", fechaInicial: "2026-06-01" };
  d = desgloseSaldoCaja();
  cerca(d.arrastre, 0);
  if (desgloseSaldoCajaHtml().indexOf("Arrastre de meses anteriores") >= 0) throw new Error("no deberia mostrar arrastre");
  STATE.transitoPrevio = null; STATE.diarioCaja = null;
});

test("avisa cuando al navegador de Caja General le faltan lineas", () => {
  // Un deposito tiene dos lados con el mismo comprobante: debito al banco y credito a Caja General. Si el
  // navegador se exporto filtrado, falta un lado y el Paso 1 marca como "asiento que falta registrar"
  // algo que SI esta registrado — y encima sugiere un asiento que ya existe. Paso en febrero de 2026 con
  // el ME-00000001876 (3,571.60) y el ME-00000001877 (2,662.52).
  const caja = [
    { fecha: "2026-02-27", debito: 3853.89, credito: 0, descripcion: "REPORTE DE VENTA DEL 27/02/2026", referencia: "ME-00000001876", fila: 90 }
  ];
  const banistmo = [
    { fecha: "2026-02-27", debito: 1463.08, credito: 0, descripcion: "DEPOSITO BANISTMO CK DEL 27/02/2026", referencia: "ME-00000001876", fila: 5 },
    { fecha: "2026-02-27", debito: 2108.52, credito: 0, descripcion: "DEPOSITO BANISTMO /VISA/CLAVE DEL 27/02/2026", referencia: "ME-00000001876", fila: 6 },
    { fecha: "2026-02-28", debito: 2662.52, credito: 0, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 28/02/2026", referencia: "ME-00000001877", fila: 7 }
  ];
  const f = integridadComprobantes(caja, { Banistmo: banistmo });
  eq(f.length, 2, "los dos comprobantes tienen el lado del banco y no el de Caja General");
  cerca(f[0].falta + f[1].falta, 6234.12);
  eq(f[1].ausente, true, "el ME-1877 no aparece en absoluto");
  eq(f[0].ausente, false, "el ME-1876 aparece, pero sin sus creditos");
  const h = integridadHtml(f);
  ["ME-00000001876", "ME-00000001877", "6,234.12", "volvé a exportar"].forEach(function(t){
    if (h.toLowerCase().indexOf(t.toLowerCase()) < 0) throw new Error("al aviso le falta: " + t);
  });

  // Si el comprobante SI tiene creditos en Caja General, la diferencia puede ser legitima (hay depositos
  // que no vienen de Caja General). Ahi no se alarma: en enero de 2026 eso marcaba dos correctos.
  const caja2 = caja.concat([{ fecha: "2026-02-27", debito: 0, credito: 3571.60, descripcion: "DEPOSITO BANISTMO DEL 27/02/2026", referencia: "ME-00000001876", fila: 91 }]);
  const f2 = integridadComprobantes(caja2, { Banistmo: banistmo.slice(0, 2) });
  eq(f2.length, 0, "con el credito puesto, no hay nada que denunciar");
  const caja3 = [{ fecha: "2026-01-14", debito: 0, credito: 1122.79, descripcion: "DEPOSITO", referencia: "ME-1837", fila: 3 }];
  const stg3 = [{ fecha: "2026-01-14", debito: 1197.79, credito: 0, descripcion: "DEPOSITO DEL DIA 14", referencia: "ME-1837", fila: 4 }];
  eq(integridadComprobantes(caja3, { STG: stg3 }).length, 0, "una diferencia parcial no se denuncia");

  // Sin navegador de Caja General no hay nada que comparar.
  eq(integridadComprobantes(null, { Banistmo: banistmo }).length, 0);
  eq(integridadHtml([]), "");
});

test("un deposito de fin de mes sin credito en Caja General es transito, no diferencia", () => {
  // Con la mecanica nueva el credito a Caja General se registra el dia que el BANCO COMPENSA. Un deposito
  // de los ultimos dias del mes compensa el mes siguiente, asi que su credito tambien: comparar el reporte
  // del dia contra los creditos del dia lo marcaba como "asiento que falta registrar" todos los meses.
  // Paso en febrero de 2026 con los 3,571.60 del 27-feb y los 2,662.52 del 28-feb.
  CAL_BANCARIO = null;
  const reporte = [
    { fecha: "2026-02-10", banco: "Banistmo", metodo: "VISA", monto: 500.00, cajera: "A" },
    { fecha: "2026-02-27", banco: "Banistmo", metodo: "VISA", monto: 1124.69, cajera: "A" },
    { fecha: "2026-02-27", banco: "Banistmo", metodo: "CHEQUE", monto: 1463.08, cajera: "A" },
    { fecha: "2026-02-28", banco: "Banistmo", metodo: "VISA", monto: 300.00, cajera: "A" }
  ];
  // El diario solo registra el deposito del 10; los de fin de mes van el mes que viene.
  const cg = [{ fecha: "2026-02-10", debito: 0, credito: 500.00, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 10/02/2026", referencia: "ME-1", fila: 5 }];
  const h = paso1(reporte, cg, null, 0.01, [], "2026-02-01", null);
  eq(contarRojas(h), 0, "los de fin de mes no son diferencias");
  const t = h.filter(esEnTransito);
  eq(t.length, 2, "el 27 y el 28 quedan en transito");
  cerca(t.reduce(function(a,x){ return a+x.monto; },0), 2887.77);
  if (!t[0].partes) throw new Error("el hallazgo debe llevar su desglose por metodo");

  // Uno de mitad de mes sin credito SIGUE siendo diferencia: ahi si falta el asiento.
  const reporte2 = [{ fecha: "2026-02-10", banco: "Banistmo", metodo: "VISA", monto: 500.00, cajera: "A" }];
  const h2 = paso1(reporte2, [], null, 0.01, [], "2026-02-01", null);
  eq(contarRojas(h2), 1, "a mitad de mes, sin credito, falta el asiento");
});

test("los cheques del detalle no se suman ademas del consolidado que los contiene", () => {
  // El consolidado del 27-feb-2026 (3,571.60) incluye CHEQUE 1,463.08, que el detalle del informe trae
  // como doce cheques sueltos. Sumar las dos cosas inflaba el transito en 1,463.08.
  STATE.options = { ventanaDias: 7, tolerancia: 0.01 };
  STATE.results = {
    paso1: [{ clase: "en_transito", motivo: "depósito de fin de mes", banco: "Banistmo", fecha: "2026-02-27", monto: 3571.60,
              concepto: "Depósito de fin de mes reportado por la cajera", texto: "x",
              partes: [{ metodo: "VISA", monto: 1124.69 }, { metodo: "CLAVE", monto: 983.83 }, { metodo: "CHEQUE", monto: 1463.08 }] }],
    paso2: [
      { clase: "en_transito", motivo: "cheque pendiente", banco: "Banistmo", fecha: "2026-02-27", monto: 270.30, concepto: "Cheque (detalle individual)", texto: "x" },
      { clase: "en_transito", motivo: "cheque pendiente", banco: "Banistmo", fecha: "2026-02-27", monto: 1192.78, concepto: "Cheque (detalle individual)", texto: "x" }
    ]
  };
  eq(recolectarEnTransito().length, 1, "los cheques ya estan dentro del consolidado");
  cerca(transitoPorMetodo().total, 3571.60);

  // Una partida de OTRO metodo, que no es parte del consolidado, si se suma.
  STATE.results.paso2.push({ clase: "en_transito", motivo: "x", banco: "Banistmo", fecha: "2026-02-27", monto: 9.02, concepto: "DEPOSITO DEL 27/02/2026", texto: "x" });
  eq(recolectarEnTransito().length, 2, "un deposito de ventanilla no es parte de VISA/CLAVE/CHEQUE");
  cerca(transitoPrevioTotalTest(), 3580.62);

  // Y una partida del dia siguiente no puede comerse el saldo del dia anterior.
  STATE.results.paso2 = [{ clase: "en_transito", motivo: "x", banco: "Banistmo", fecha: "2026-02-28", monto: 270.30, concepto: "Cheque (detalle individual)", texto: "x" }];
  eq(recolectarEnTransito().length, 2, "otra fecha, otra partida");
});
function transitoPrevioTotalTest(){ return transitoPorMetodo().total; }


test("avisa cuando al navegador de un BANCO le faltan los depositos", () => {
  // Caja General acredita los depositos del mes con comprobantes ME-18xx.
  const caja = [
    { fecha:"2026-02-02", referencia:"ME-00000001855", descripcion:"DEPOSITO BRINKS", debito:0, credito:1000 },
    { fecha:"2026-02-03", referencia:"ME-00000001856", descripcion:"DEPOSITO BRINKS", debito:0, credito:500 }
  ];
  // STG trae su lado; Banistmo salio filtrado y no comparte NI UN comprobante.
  const diarios = {
    STG: [{ fecha:"2026-02-02", referencia:"ME-00000001855", descripcion:"DEPOSITO", debito:1000, credito:0 }],
    Banistmo: [{ fecha:"2026-02-11", referencia:"PAY0010655", descripcion:"TRASPASO", debito:3000, credito:0 }]
  };
  const estados = {
    STG: [{ fecha:"2026-02-02", descripcion:"DEPOSITO", debito:0, credito:1000 }],
    Banistmo: [{ fecha:"2026-02-03", descripcion:"CR REMISION", debito:0, credito:500 }]
  };
  const r = integridadDiariosBanco(caja, diarios, estados);
  eq(r.length, 1, "solo se denuncia el banco sin comprobantes en comun");
  eq(r[0].banco, "Banistmo");
  cerca(r[0].sinRespaldo, 500);   // ME-1856 quedo sin contrapartida en ningun banco

  // Si el navegador de Banistmo trae su lado, no se denuncia nada.
  diarios.Banistmo.push({ fecha:"2026-02-03", referencia:"ME-00000001856", descripcion:"DEPOSITO", debito:500, credito:0 });
  eq(integridadDiariosBanco(caja, diarios, estados).length, 0, "archivo completo, sin aviso");

  // Un banco cuyo estado de cuenta no tuvo entradas ese mes no se denuncia aunque no comparta nada.
  const sinEntradas = { Banistmo: [] };
  eq(integridadDiariosBanco(caja, { Banistmo: [] }, sinEntradas).length, 0, "sin entradas en el estado, sin aviso");
});


test("si la cuenta ya cuadra, los cargos no se acreditan a Caja General", () => {
  // La venta entra bruta y el deposito sale bruto tambien: los cargos del banco nunca quedan atrapados
  // en Caja General. Cuando el saldo YA es el transito, pedir el asiento de cargos contra Caja General la
  // dejaria corta por su importe. En febrero de 2026 eran 1,268.76 sobre una cuenta cuadrada al centavo.
  STATE.transitoPrevio = null; STATE.diarioCaja = null; STATE.chequesDetalle = null; STATE.retVisaDetalle = null;
  STATE.saldoCajaGeneral = { inicial: 0, final: 1000, fechaFinal: "2026-02-28" };
  STATE.results = { paso2: [{ clase: "en_transito", motivo: "último día del mes", banco: "STG", fecha: "2026-02-28", monto: 1000, concepto: "Cheque (detalle individual)", texto: "x" }] };
  STATE.estados = { Banistmo: [
    { fecha: "2026-02-15", debito: 170.00, credito: 0, descripcion: "COMISION V/MC ESTABLECIMIENTO AFILIADO" },
    { fecha: "2026-02-20", debito: 503.11, credito: 0, descripcion: "RETENCION ITBMS V/MC" }
  ]};
  const h = asientosSugeridosHtml();
  if (h.indexOf("nada que registrar contra Caja General") < 0) throw new Error("deberia avisar que no va contra Caja General");
  if (h.indexOf("Gastos bancarios / Comisiones") >= 0) throw new Error("no debe proponer el asiento contra Caja General");
  if (h.indexOf("673.11") < 0) throw new Error("el aviso tiene que decir de cuanto son los cargos");
  STATE.estados = null;
});


test("la tabla de lo ya acreditado suma exactamente su propio total", () => {
  // Las dos caras del transito se calculaban por separado: una recorriendo el Paso 0 y los cheques del
  // Paso 2, la otra restando eso del total del resumen. En febrero de 2026 el renglon decia 9,856.78 y su
  // tabla listaba 11,499.86. Ahora las dos salen de clasificar la MISMA lista, asi que no pueden diferir.
  STATE.transitoPrevio = null; STATE.diarioCaja = null; STATE.chequesDetalle = null; STATE.retVisaDetalle = null;
  STATE.estados = null;
  STATE.saldoCajaGeneral = { inicial: 0, final: 5000, fechaFinal: "2026-02-29" };
  STATE.results = {
    paso0: [{ clase: "en_transito", motivo: "aún pendiente de compensar", banco: "Banistmo", fecha: "2025-12-22", monto: 435.71, concepto: "cheque en transito", texto: "x" }],
    paso1: [{ clase: "en_transito", motivo: "depósito de fin de mes — el crédito se registra al compensar", banco: "Banistmo", fecha: "2026-02-27", monto: 3571.60, concepto: "Depósito de fin de mes reportado por la cajera", texto: "x" }],
    paso2: [{ clase: "en_transito", motivo: "último día del mes", banco: "STG", fecha: "2026-02-28", monto: 4148.70, concepto: "DEPOSITOS POR TARJETA VISA STG DEL 1 AL 28 DE FEBRERO 2026.", texto: "x" }],
    paso3: []
  };
  const c = clasificarTransito();
  // El deposito de fin de mes del Paso 1 sigue DENTRO de la cuenta: es justo lo que Caja General no acredito.
  cerca(c.totalDentro, 4007.31);   // 435.71 + 3,571.60
  cerca(c.totalFuera, 4148.70);    // la VISA acumulada ya tiene su credito
  eq(c.dentro.length + c.fuera.length, recolectarEnTransito().length, "ninguna partida se pierde ni se duplica");
  const suma = Math.round(partidasYaAcreditadas().reduce(function(a,x){ return a+x.monto; },0)*100)/100;
  cerca(suma, desgloseSaldoCaja().soloBanco);
});

test("una venta que entra y no sale por ningun deposito se denuncia", () => {
  // El 28 de febrero de 2026 entraron 5,047.42 de venta, la cajera reporto 2,662.52 depositados a Banistmo
  // y de los otros 2,384.90 no habia rastro. Iban dentro del renglon de retenciones, donde se leian como
  // un cargo del banco en vez de plata que hay que ir a buscar.
  STATE.results = { paso1: [{ clase: "en_transito", motivo: "depósito de fin de mes", banco: "Banistmo", fecha: "2026-02-28", monto: 2662.52, concepto: "Depósito de fin de mes reportado por la cajera", texto: "x" }] };
  STATE.retVisaDetalle = null;
  STATE.diarioCaja = [
    { fecha: "2026-02-28", referencia: "ME-1877", debito: 5047.42, credito: 0, descripcion: "REPORTE DE VENTA DEL 28/02/2026" },
    { fecha: "2026-02-27", referencia: "ME-1876", debito: 900.00, credito: 900.00, descripcion: "REPORTE DE VENTA DEL 27/02/2026" }
  ];
  const v = ventasSinDeposito();
  eq(v.length, 1, "solo el dia que quedo sin explicar");
  cerca(v[0].pendiente, 2384.90);

  // Un ajuste de saldo no es una venta: no obliga a ningun deposito.
  STATE.diarioCaja = [{ fecha: "2026-01-01", referencia: "ME-2023", debito: 18123.07, credito: 0, descripcion: "AJUSTA SALDO ERRADO DE LA CAJA GENERAL AL CIERRE" }];
  eq(ventasSinDeposito().length, 0, "un ajuste de saldo no se denuncia como venta sin depositar");

  // La VISA de St. Georges se acredita en un solo asiento a fin de mes: su venta diaria no esta pendiente.
  STATE.diarioCaja = [{ fecha: "2026-02-12", referencia: "ME-1864", debito: 431.05, credito: 0, descripcion: "REPORTE DE VENTA DEL 12/02/2026" }];
  STATE.results = { paso1: [] };
  eq(ventasSinDeposito().length, 1, "sin el informe de retenciones la venta VISA queda pendiente");
  STATE.retVisaDetalle = [{ fecha: "2026-02-12", bruto: 431.05, retenciones: -19.97, neto: 411.08 }];
  eq(ventasSinDeposito().length, 0, "con el informe, la venta VISA del dia ya esta explicada");
  STATE.diarioCaja = null; STATE.retVisaDetalle = null;
});


test("una venta sin deposito queda en transito y viaja al mes siguiente", () => {
  // No la ve ningun paso: no hay linea de banco que cotejar, justamente porque el deposito falta. Si no
  // entra al resumen, el mes que viene nadie se acuerda de ella y una venta que nunca llego al banco
  // desaparece sin dejar rastro.
  STATE.transitoPrevio = null; STATE.chequesDetalle = null; STATE.retVisaDetalle = null; STATE.estados = null;
  STATE.saldoCajaGeneral = { inicial: 0, final: 2384.86, fechaFinal: "2026-02-29" };
  STATE.results = {
    paso0: [], paso1: [], paso2: [],
    // El Brinks del mes dice donde compensa el efectivo: de ahi sale el banco de la partida.
    paso3: [{ clase: "en_transito", motivo: "depósito de fin de mes", banco: "STG", fecha: "2026-02-26", monto: 605.00, concepto: "DEPOSITO BRINKS DEL 26/02/2026", texto: "x" }]
  };
  STATE.diarioCaja = [{ fecha: "2026-02-28", referencia: "ME-1877", debito: 2384.86, credito: 0, descripcion: "REPORTE DE VENTA DEL 28/02/2026" }];
  eq(bancoDelEfectivo(), "STG", "el banco sale de donde compenso el efectivo del mes");
  const tr = recolectarEnTransito();
  const p = tr.filter(function(x){ return x.concepto === "Depósito pendiente de identificar"; });
  eq(p.length, 1, "la venta sin deposito entra al resumen en transito");
  eq(p[0].banco, "STG");
  cerca(p[0].monto, 2384.86);
  cerca(transitoPorMetodo().total, 2989.86);   // 605.00 del Brinks + 2,384.86 de la venta
  // Y sigue DENTRO de Caja General: entro y no salio, asi que no descuadra el saldo contra el transito.
  const c = clasificarTransito();
  eq(c.dentro.filter(function(x){ return x.concepto === "Depósito pendiente de identificar"; }).length, 1);
  cerca(desgloseSaldoCaja().resto, 0);

  // Sin evidencia de donde compensa el efectivo, la partida va sin banco en vez de con uno inventado.
  STATE.results.paso3 = [];
  eq(bancoDelEfectivo(), null, "sin evidencia no se inventa un banco");
  eq(recolectarEnTransito().filter(function(x){ return x.concepto === "Depósito pendiente de identificar"; })[0].banco, "");
  STATE.diarioCaja = null;
});


/* ---- Un pendiente que nacio del asiento, no de un deposito que falte ----
   11-abr-2026, ME-00000001915: el debito "REPORTE DE VENTA DEL 11/04/2026" dice 2,111.02 y sus creditos
   suman 2,046.94 (Brinks 332.10 + CK Banistmo 164.08 + VISA/CLAVE Banistmo 1,550.76). El informe de
   cajeras de ese dia declara exactamente 2,046.94 de venta, y el 2,111.02 no aparece en ningun otro
   documento: ni en el reporte, ni en el estado de Banistmo, ni en el navegador del banco, ni en las
   retenciones VISA. Los 64.08 son del ASIENTO: esa plata nunca existio, asi que no hay credito que
   buscar y la partida viajo de abril a julio diciendo "aun NO compenso este mes" todos los meses.
   El Paso 1 no lo ve: coteja por banco/dia y el debito de venta es una linea sola sin banco en el texto. */
test("el pendiente que viene de un asiento digitado por mas NO se busca en el banco", () => {
  STATE.transitoPrevio = null; STATE.chequesDetalle = null; STATE.retVisaDetalle = null; STATE.estados = null;
  STATE.saldoCajaGeneral = { inicial: 0, final: 64.08, fechaFinal: "2026-04-30" };
  STATE.results = { paso0: [], paso1: [], paso2: [],
    paso3: [{ clase: "en_transito", motivo: "x", banco: "STG", fecha: "2026-04-11", monto: 332.10, concepto: "DEPOSITO BRINKS DEL 11/04/2026", texto: "x" }] };
  STATE.diarioCaja = [
    { fecha: "2026-04-11", referencia: "ME-00000001915", debito: 2111.02, credito: 0, descripcion: "REPORTE DE VENTA DEL 11/04/2026" },
    { fecha: "2026-04-11", referencia: "ME-00000001915", debito: 0, credito: 332.10, descripcion: "DEPOSITO BRINKS DEL 11/04/2026" },
    { fecha: "2026-04-11", referencia: "ME-00000001915", debito: 0, credito: 164.08, descripcion: "DEPOSITO DE BANISTMO CK DEL 11/04/2026" },
    { fecha: "2026-04-11", referencia: "ME-00000001915", debito: 0, credito: 1550.76, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 11/04/2026" }
  ];
  const rep = [
    { fecha: "2026-04-11", banco: "Banistmo", metodo: "VISA", monto: 982.09 },
    { fecha: "2026-04-11", banco: "Banistmo", metodo: "CLAVE", monto: 568.67 },
    { fecha: "2026-04-11", banco: "Banistmo", metodo: "CHEQUE", monto: 164.08 }
  ];
  // El efectivo viene aparte: parseReporteConsolidado lo devuelve en .efectivo, no como metodo por banco.
  rep.efectivo = [ { fecha: "2026-04-11", tipo: "BRINK", monto: 330.00 }, { fecha: "2026-04-11", tipo: "VENTANILLA", monto: 2.10 } ];
  STATE.reporteCajas = rep;

  cerca(ventaReportadaDia(rep, "2026-04-11"), 2046.94);
  const v = ventasSinDeposito();
  eq(v.length, 1, "el pendiente se detecta igual");
  cerca(v[0].pendiente, 64.08);
  eq(!!v[0].digitacion, true, "y se reconoce que sale del propio asiento");
  cerca(v[0].digitacion.reportado, 2046.94);
  cerca(v[0].digitacion.dif, 64.08);

  const it = partidasVentaSinDeposito();
  eq(it.length, 1);
  cerca(it[0].monto, 64.08, "igual viaja al resumen: el debito esta posteado y el saldo lo tiene dentro");
  eq(/DIGITADO POR MAS/.test(normTxt(it[0].motivo)), true, "el motivo lleva la marca que cruza al mes siguiente");
  eq(it[0].texto.indexOf("2,111.02") >= 0 && it[0].texto.indexOf("2,046.94") >= 0, true, "nombra los dos importes");
  eq(it[0].texto.indexOf("hasta que el depósito aparezca en el banco"), -1,
     "y NO manda a buscar un deposito que no existe");

  /* El guard: la diferencia tiene que COINCIDIR con el pendiente. Si el informe declara otra cosa, hay dos
     cosas distintas pasando el mismo dia y rotularlo como error de digitacion mandaria a corregir un
     asiento que esta bien. */
  const rep2 = [{ fecha: "2026-04-11", banco: "Banistmo", metodo: "VISA", monto: 2000.00 }];
  rep2.efectivo = [];
  STATE.reporteCajas = rep2;
  const v2 = ventasSinDeposito();
  eq(v2.length, 1);
  eq(v2[0].digitacion, null, "una diferencia que no coincide con el pendiente no es error de digitacion");
  eq(partidasVentaSinDeposito()[0].texto.indexOf("hasta que el depósito aparezca en el banco") >= 0, true,
     "ahi sigue siendo un deposito que falta");

  // Sin informe de cajeras no hay con que comparar: no se inventa el diagnostico.
  STATE.reporteCajas = null;
  eq(ventaReportadaDia(null, "2026-04-11"), null);
  eq(ventasSinDeposito()[0].digitacion, null, "sin informe de cajeras no se rotula nada");
  STATE.diarioCaja = null; STATE.reporteCajas = null;
});

/* La marca tiene que CRUZAR de un mes al siguiente, porque el hallazgo que Diba ve en julio lo emite el
   Paso 0 leyendo el resumen, no el Paso 1. Lo unico que viaja es la columna Motivo — igual que con el
   resto de redondeo (restoRedondeo), que se perdia al re-rotularse y volvia a los 15 dias de ventana. */
test("la marca de asiento digitado por mas viaja en el resumen al mes siguiente", () => {
  const rows = [
    ["Fecha","Banco","Monto","Concepto","Comprobante","Motivo","Crédito a Caja General"],
    ["11/04/2026","STG",64.08,"Depósito pendiente de identificar","ME-00000001915","el asiento está DIGITADO POR MÁS de lo vendido","pendiente"],
    ["11/04/2026","STG",50.00,"Depósito pendiente de identificar","ME-00000001916","aún pendiente de compensar","pendiente"]
  ];
  const tr = parseTransitoPrevio(rows);
  eq(tr.length, 2);
  eq(tr[0].digitado, true, "se lee del resumen");
  eq(tr[1].digitado, false, "y no se le pega a las demas");

  // Y el Paso 0 lo vuelve a decir, con el mismo motivo, para que sobreviva al salto siguiente.
  const h = paso0(tr, [], [], null, 7, 0.01);
  const d = h.filter(function(x){ return Math.abs(x.monto - 64.08) < 0.005; });
  eq(d.length, 1);
  eq(/DIGITADO POR MAS/.test(normTxt(d[0].motivo)), true, "el motivo se conserva salto a salto");
  eq(d[0].texto.indexOf("NO hay nada que buscar en el banco") >= 0, true, "y el hallazgo lo dice");
  const otra = h.filter(function(x){ return Math.abs(x.monto - 50.00) < 0.005; });
  eq(otra.length, 1);
  eq(otra[0].texto.indexOf("NO hay nada que buscar en el banco"), -1, "la partida normal no hereda el texto");
});

test("el descargo se reconoce ANTES de buscarle contrapartida en el banco", () => {
  // Un descargo no tiene linea propia en el estado: las que le corresponden ya las consumio el Paso 0.
  // Buscandole match primero, el motor le adjudicaba lineas de OTROS depositos. En febrero de 2026 el
  // descargo de 1,354.25 se llevo la remision V/Mc del 2-feb (759.45) y con esa linea consumida el
  // acumulado de VISA del mes ya no podia cuadrar: 4,148.70 salian "en transito" habiendo compensado.
  const caja = [
    // El asiento de descargo. Su concepto no dice "descargo" -- viene escrito con las palabras de quien lo
    // digito -- asi que se reconoce por sus partidas, no por su texto.
    { fecha: "2026-02-02", referencia: "ME-1855", debito: 0, credito: 759.45, descripcion: "se registra lo que quedo en circulacion en enero STG", fila: 2 },
    { fecha: "2026-02-28", referencia: "ME-1877", debito: 0, credito: 500.00, descripcion: "DEPOSITOS POR TARJETA VISA STG DEL 1 AL 28 DE FEBRERO 2026", fila: 3 }
  ];
  const estStg = [
    { fecha: "2026-02-02", descripcion: "Remisión V/Mc 016005605 Liq. No. 3770756", debito: 0, credito: 759.45, fila: 2 },
    { fecha: "2026-02-12", descripcion: "Remisión V/Mc 016005605 Liq. No. 3781020", debito: 0, credito: 480.00, fila: 3 }
  ];
  // El Paso 0 dice que la partida de 759.45 de enero ya compenso: eso convierte al asiento en descargo.
  const transitoPrevio = [{ banco: "STG", fecha: "2026-01-31", monto: 759.45, concepto: "DEPOSITO POR TARJETA VISA STG DEL 31/01/2026" }];
  const retVisaDia = { "2026-02-12": 20.00 };
  const h = paso2(caja, [], estStg, null, retVisaDia, null, 7, 0.01, null, transitoPrevio);
  const desc = h.filter(function(x){ return String(x.concepto||"").indexOf("Descargo") >= 0; });
  eq(desc.length, 1, "el asiento de enero se reconoce como descargo");
  // Y la remision del 2-feb queda libre, asi que el acumulado de VISA cuadra contra su neto (500 - 20 = 480).
  const transito = h.filter(function(x){ return esEnTransito(x) && String(x.concepto||"").indexOf("VISA STG DEL 1 AL") >= 0; });
  eq(transito.length, 0, "el acumulado del mes no queda en transito: compenso contra las remisiones");
  eq(contarRojas(h), 0, "y no deja diferencias");
});

test("el resumen en transito lleva y lee si el credito a Caja General ya se hizo", () => {
  // Febrero de 2026: los cheques de 273.49 y 238.55 y el Brinks de 605.00 se acreditaron en Caja General al
  // depositarlos y compensaron en marzo. Sin esta columna volvian como si siguieran dentro de la cuenta.
  const rows = [
    ["Fecha","Banco","Monto","Concepto","Comprobante","Motivo","Crédito a Caja General"],
    ["12/02/2026","Banistmo",273.49,"Cheque (detalle individual)","","cheque pendiente por cambiar","ya hecho"],
    ["26/02/2026","STG",605.00,"DEPOSITO BRINKS DEL 26/02/2026","","en tránsito","ya hecho"],
    ["27/02/2026","STG",282.29,"Depósito de fin de mes reportado por la cajera","","depósito de fin de mes — el crédito se registra al compensar","pendiente"]
  ];
  const tr = parseTransitoPrevio(rows);
  eq(tr.sinColumnaCredito, false);
  eq(tr[0].creditoCG, "hecho"); eq(tr[1].creditoCG, "hecho"); eq(tr[2].creditoCG, "pendiente");
  eq(pasaPorCajaGeneral(tr[0]), false, "un cheque ya acreditado no esta dentro de Caja General");
  eq(pasaPorCajaGeneral(tr[2]), true, "el fin de mes si");
  const c = cuadreSaldoInicialPaso0(tr, { inicial: 282.29, fechaInicial: "2026-03-01" });
  eq(c.ok, true, "la apertura solo espera lo que sigue dentro de la cuenta");
  // Un resumen bajado antes de este cambio: se lee igual que siempre y queda marcado para avisar.
  const viejo = parseTransitoPrevio(rows.map(function(r){ return r.slice(0,6); }));
  eq(viejo.sinColumnaCredito, true);
  eq(viejo[0].creditoCG, null);
  eq(pasaPorCajaGeneral(viejo[0]), true, "sin la columna, como hasta ahora");
});

test("un cheque ya acreditado que compensa el mes siguiente no pide asiento de descargo", () => {
  // Era el riesgo de marzo: el panel iba a pedir Debito Banistmo / Credito Caja General por 273.49,
  // acreditando la cuenta por segunda vez.
  STATE.transitoPrevio = null; STATE.diarioCaja = null; STATE.chequesDetalle = null;
  STATE.estados = null; STATE.retVisaDetalle = null;
  STATE.saldoCajaGeneral = { inicial: 246.20, final: 0, fechaFinal: "2026-03-31" };
  const trPrev = [
    { fecha: "2026-02-12", banco: "Banistmo", monto: 273.49, concepto: "Cheque (detalle individual)", comprobante: "", sentido: "credito", creditoCG: "hecho" },
    { fecha: "2026-02-26", banco: "Banistmo", monto: 246.20, concepto: "Depósito de fin de mes reportado por la cajera", comprobante: "", sentido: "credito", creditoCG: "pendiente" }
  ];
  const estB = [
    { fecha: "2026-03-02", descripcion: "DEPOSITO", debito: 0, credito: 246.20, fila: 2 },
    { fecha: "2026-03-11", descripcion: "DEPOSITO", debito: 0, credito: 273.49, fila: 3 }
  ];
  const h0 = paso0(trPrev, estB, [], null, 7, 0.01);
  const comp = h0.filter(function(x){ return /mes anterior/.test(x.motivo || ""); });
  eq(comp.length, 2, "las dos compensaron");
  STATE.results = { paso0: h0 };
  const ap = partidasApertura();
  eq(ap.length, 1, "solo la que seguia dentro de Caja General");
  cerca(ap[0].monto, 246.20);
  cerca(desgloseSaldoCaja().compenso, 246.20, "el descargo no incluye el cheque");
  const ch = comp.filter(function(x){ return Math.abs(x.monto - 273.49) < 0.005; })[0];
  if (ch.texto.indexOf("No lleva asiento de descargo") < 0) throw new Error("el Paso 0 debe decir que no lleva descargo");
  eq(h0.filter(function(x){ return x.clase === "aviso" && /Crédito a Caja General/.test(x.concepto || ""); }).length, 0,
     "con la columna no hay aviso de version anterior");
});

test("lo que sale del cierre vuelve a entrar con su estado, mes tras mes", () => {
  STATE.transitoPrevio = null; STATE.diarioCaja = null; STATE.chequesDetalle = null;
  STATE.estados = null; STATE.retVisaDetalle = null;
  STATE.saldoCajaGeneral = { inicial: 0, final: 887.29, fechaFinal: "2026-02-28" };
  STATE.results = {
    paso0: [{ clase: "en_transito", motivo: "aún pendiente de compensar", banco: "Banistmo", fecha: "2026-01-20", monto: 238.55,
              concepto: "Cheque (detalle individual)", comprobante: "", creditoCG: "hecho", texto: "x" }],
    paso1: [{ clase: "en_transito", motivo: "depósito de fin de mes — el crédito se registra al compensar", banco: "STG", fecha: "2026-02-27",
              monto: 282.29, concepto: "Depósito de fin de mes reportado por la cajera", comprobante: "", texto: "x" }],
    paso3: [{ clase: "en_transito", motivo: "en tránsito", banco: "STG", fecha: "2026-02-26", monto: 605.00,
              concepto: "DEPOSITO BRINKS DEL 26/02/2026", comprobante: "", texto: "x" }]
  };
  let libro = null;
  const orig = XLSX.writeFile;
  XLSX.writeFile = function(wb){ libro = wb; };
  try { exportarEnTransito(); } finally { XLSX.writeFile = orig; }
  if (!libro) throw new Error("no se exporto");
  const rows = XLSX.utils.sheet_to_json(libro.Sheets["En transito"], { header: 1, raw: true });
  const tr = parseTransitoPrevio(rows);
  const por = function(m){ return tr.filter(function(x){ return Math.abs(x.monto - m) < 0.005; })[0]; };
  eq(tr.length, 3);
  eq(por(605.00).creditoCG, "hecho", "Brinks: se acredita al depositar");
  eq(por(282.29).creditoCG, "pendiente", "fin de mes: se acredita al compensar");
  eq(por(238.55).creditoCG, "hecho", "lo ya acreditado no se olvida al pasar otro mes");
});

test("las erratas de una y dos letras se corrigen, pero solo hacia palabras clave y sin ambiguedad", () => {
  // Marzo de 2026: "Banismto" dejo 1,643.08 sin banco y el Paso 1 no pudo reconocer el descargo.
  eq(clasificarBancoPorTexto("deposito Banismto ck 1463.08 del 27/2/2026"), "Banistmo", "dos letras invertidas");
  eq(clasificarBancoPorTexto("DEPOSITO BANISTOM"), "Banistmo");
  if (normTxt("DEPSOITO DE BANISTMO").indexOf("DEPOSITO") < 0) throw new Error("DEPSOITO no se corrigio");
  eq(normTxt("RETENSIONN DEL MES"), "RETENCION DEL MES", "dos letras en una palabra de 10");
  eq(normTxt("REMISON V/MC"), "REMISION V/MC");
  eq(normTxt("COMISION"), "COMISION", "una palabra clave exacta nunca se toca");
  // Resguardos: corregir mal mueve plata de lugar.
  eq(normTxt("YESENIA BLANCO"), "YESENIA BLANCO", "palabras de menos de 6 letras quedan exactas");
  eq(normTxt("CARLOS PEREZ"), "CARLOS PEREZ", "un nombre no se vuelve CARGOS");
  eq(normTxt("deposito omitido"), "DEPOSITO OMITIDO", "OMITIDO no es EMITIDO");
  eq(normTxt("debido a"), "DEBIDO A", "DEBIDO no es DEBITO");
  eq(normTxt("VETA"), "VETA");
});

test("la fecha de origen se lee del texto del asiento", () => {
  eq(fechaOrigenEnTexto("deposito Banistmo tarjeta visa 28/2", "2026-03-01"), "2026-02-28");
  eq(fechaOrigenEnTexto("deposito Banismto ck 1463.08 del 27/2/2026", "2026-03-01"), "2026-02-27");
  eq(fechaOrigenEnTexto("deposito Banismto ck 90.00 y 90.00 28/2", "2026-03-01"), "2026-02-28", "los importes no son fechas");
  eq(fechaOrigenEnTexto("DEPOSITO BRINKS DEL 01/03/2026", "2026-03-01"), null, "la fecha del propio mes no es de origen");
  eq(fechaOrigenEnTexto("deposito del 30/12", "2026-01-02"), "2025-12-30", "cruza el año");
});

function lineaCG(fecha, desc, credito){ return { fecha: fecha, debito: 0, credito: credito, descripcion: desc, referencia: "ME-00000001878", fila: 1 }; }

test("el descargo repartido por medio de pago se reconoce (1-mar-2026, Banistmo, -4,591.04)", () => {
  const reporte = [
    { fecha: "2026-03-01", banco: "Banistmo", metodo: "VISA", monto: 1040.29, cajera: "G" },
    { fecha: "2026-03-01", banco: "Banistmo", metodo: "CLAVE", monto: 752.77, cajera: "G" },
    { fecha: "2026-03-01", banco: "Banistmo", metodo: "CHEQUE", monto: 90.00, cajera: "G" }
  ];
  const cg = [
    lineaCG("2026-03-01", "DEPOSITO DE BANISTMO CK DEL 01/03/2026", 90.00),
    lineaCG("2026-03-01", "DEPOSITO POR TARJETA VISA BANISTMO DEL 01/03/2026", 1793.06),
    lineaCG("2026-03-01", "deposito Banistmo tarjeta visa 28/2", 1013.53),
    lineaCG("2026-03-01", "deposito Banistmo tarjeta clave 28/2", 1468.99),
    lineaCG("2026-03-01", "deposito Banismto ck 90.00 y 90.00 28/2", 180.00),
    lineaCG("2026-03-01", "deposito Banismto ck 1463.08 del 27/2/2026", 1463.08),
    lineaCG("2026-03-01", "deposito Banistmo tarjeta visa 27/2", 1124.69),
    lineaCG("2026-03-01", "deposito Banistmo tarjeta clave 27/2", 983.83)
  ];
  const transito = [
    { fecha: "2026-02-27", banco: "Banistmo", monto: 3571.60, concepto: "Depósito de fin de mes reportado por la cajera", sentido: "credito" },
    { fecha: "2026-02-28", banco: "Banistmo", monto: 2662.52, concepto: "Depósito de fin de mes reportado por la cajera", sentido: "credito" }
  ];
  const h = paso1(reporte, cg, null, 0.01, [], "2026-03-01", transito);
  eq(contarRojas(h), 0, "la diferencia de -4,591.04 era el descargo");
  const d = h.filter(function(x){ return x.clase === "informativo" && /Descargo/.test(x.concepto || ""); });
  eq(d.length, 2, "un descargo por cada partida de febrero");
  const por = function(m){ return d.filter(function(x){ return Math.abs(x.monto - m) < 0.005; })[0]; };
  eq(por(3571.60).lineas.length, 3, "ck + visa + clave del 27-feb");
  eq(por(2662.52).lineas.length, 3, "ck + visa + clave del 28-feb");
  if (por(3571.60).texto.indexOf("suman B/ 3,571.60") < 0) throw new Error("el texto debe decir que las lineas suman la partida");
});

test("un descargo que cita su fecha pero no suma lo mismo marca la diferencia contra la partida, no contra la cajera (1-mar-2026, STG)", () => {
  STATE.decisiones = {};
  const cg = [
    lineaCG("2026-03-01", "deposito brinks St georges 28/2", 2380.00),
    lineaCG("2026-03-01", "deposito efectivo St georges 28/2", 4.88),
    lineaCG("2026-03-01", "deposito brinks St georges 27/2", 280.00),
    lineaCG("2026-03-01", "deposito efectivo St georges 27/2", 2.32)
  ];
  // El resumen de febrero bajado con la version 2026.09.26 traia otros importes.
  const transito = [
    { fecha: "2026-02-27", banco: "STG", monto: 282.29, concepto: "Depósito pendiente de identificar", sentido: "credito" },
    { fecha: "2026-02-28", banco: "STG", monto: 1116.10, concepto: "Depósito pendiente de identificar", sentido: "credito" }
  ];
  const h = paso1([], cg, null, 0.01, [], "2026-03-01", transito);
  const nc = h.filter(function(x){ return /no coincide/.test(x.concepto || ""); });
  eq(nc.length, 2, "una por fecha de origen");
  nc.forEach(function(x){ eq(x.clase, "diff", "es una diferencia real"); });
  const d28 = nc.filter(function(x){ return x.lineas.some(function(l){ return /28\/2/.test(l.descripcion); }); })[0];
  cerca(d28.monto, 1268.78, "la diferencia es contra la partida de 1,116.10, no el total");
  const d27 = nc.filter(function(x){ return x.lineas.some(function(l){ return /27\/2/.test(l.descripcion); }); })[0];
  cerca(d27.monto, 0.03);
  eq(contarRojas(h), 2, "no aparece la diferencia de 2,667.20 contra el reporte de cajeras en cero");
  eq(h.filter(function(x){ return x.clase === "diff" && Math.abs(Math.abs(x.monto) - 2667.20) < 0.01; }).length, 0);
  // El Paso 2 hereda la decision: aparta las lineas y no la vuelve a reportar.
  const dec = STATE.decisiones.descargos.lista.filter(function(d){ return d.dif != null; });
  eq(dec.length, 2, "la decision viaja a los Pasos 2 y 3");
});

test("una linea que cita una fecha del mes anterior sin partida de esa fecha tampoco vuelve al cotejo del dia", () => {
  STATE.decisiones = {};
  const cg = [ lineaCG("2026-03-01", "deposito brinks St georges 25/2", 500.00) ];
  const transito = [{ fecha: "2026-02-27", banco: "STG", monto: 480.00, concepto: "Depósito pendiente de identificar", sentido: "credito" }];
  const h = paso1([], cg, null, 0.01, [], "2026-03-01", transito);
  const nc = h.filter(function(x){ return /no coincide/.test(x.concepto || ""); });
  eq(nc.length, 1);
  cerca(nc[0].monto, 20.00, "contra la partida mas parecida del banco");
  if (nc[0].texto.indexOf("no trae ninguna partida de STG del 2026-02-25") < 0) throw new Error("debe decir que esa fecha no esta: " + nc[0].texto);
  eq(contarRojas(h), 1, "una sola diferencia, no otra contra la cajera");
});

test("el desglose por medio de pago viaja en el resumen y reconoce un descargo sin fecha en el texto", () => {
  const partes = [{ metodo: "CHEQUE", monto: 1463.08 }, { metodo: "VISA", monto: 1124.69 }, { metodo: "CLAVE", monto: 983.83 }];
  // Ida y vuelta por el Excel del cierre.
  STATE.transitoPrevio = null; STATE.diarioCaja = null; STATE.chequesDetalle = null;
  STATE.estados = null; STATE.retVisaDetalle = null;
  STATE.saldoCajaGeneral = { inicial: 0, final: 3571.60, fechaFinal: "2026-02-28" };
  STATE.results = { paso1: [{ clase: "en_transito", motivo: "depósito de fin de mes — el crédito se registra al compensar", banco: "Banistmo",
    fecha: "2026-02-27", monto: 3571.60, concepto: "Depósito de fin de mes reportado por la cajera", comprobante: "", partes: partes, texto: "x" }] };
  let libro = null;
  const orig = XLSX.writeFile;
  XLSX.writeFile = function(wb){ libro = wb; };
  try { exportarEnTransito(); } finally { XLSX.writeFile = orig; }
  const tr = parseTransitoPrevio(XLSX.utils.sheet_to_json(libro.Sheets["En transito"], { header: 1, raw: true }));
  eq(tr.length, 1);
  eq((tr[0].partes || []).length, 3, "el desglose vuelve a entrar");
  eq(tr[0].partes[0].metodo, "CHEQUE");
  cerca(tr[0].partes[0].monto, 1463.08);

  // Lineas SIN fecha de origen y un transito con otra combinacion posible (2,108.52 + 1,463.08 = 3,571.60):
  // sin el desglose seria adivinar; con el desglose es exacto.
  const cg = [
    lineaCG("2026-03-02", "DEPOSITO POR TARJETA VISA BANISTMO", 1124.69),
    lineaCG("2026-03-02", "DEPOSITO POR TARJETA CLAVE BANISTMO", 983.83),
    lineaCG("2026-03-02", "DEPOSITO DE BANISTMO CK", 1463.08)
  ];
  const transito = [
    { fecha: "2026-02-27", banco: "Banistmo", monto: 3571.60, concepto: "Depósito de fin de mes reportado por la cajera", sentido: "credito", partes: partes },
    { fecha: "2026-02-20", banco: "Banistmo", monto: 2108.52, concepto: "deposito en transito", sentido: "credito" },
    { fecha: "2026-02-21", banco: "Banistmo", monto: 1463.08, concepto: "cheque en transito", sentido: "credito" }
  ];
  const h = paso1([], cg, null, 0.01, [], "2026-03-01", transito);
  eq(contarRojas(h), 0);
  const d = h.filter(function(x){ return x.clase === "informativo" && /Descargo/.test(x.concepto || ""); });
  eq(d.length, 1, "un solo descargo");
  eq(d[0].partidas.length, 1, "descarga la partida del desglose, no la otra combinacion");
  cerca(d[0].partidas[0].monto, 3571.60);
});

test("el excedente del dia sin fecha ni desglose solo se da por descargo si la combinacion es unica", () => {
  const cg = [lineaCG("2026-03-02", "DEPOSITO DE BANISTMO CK", 500.00), lineaCG("2026-03-02", "DEPOSITO DE BANISTMO CK", 300.00)];
  // Unica: 800 = 800.
  const unica = paso1([], cg, null, 0.01, [], "2026-03-01",
    [{ fecha: "2026-02-10", banco: "Banistmo", monto: 800.00, concepto: "cheque en transito", sentido: "credito" }]);
  eq(contarRojas(unica), 0, "una sola combinacion posible: descargo");
  // Ambigua: 800 = 800 o 500 + 300 de otras partidas. Queda como diferencia para que se revise.
  const cg2 = [lineaCG("2026-03-02", "DEPOSITO DE BANISTMO CK", 450.00), lineaCG("2026-03-02", "DEPOSITO DE BANISTMO CK", 350.00)];
  const ambigua = paso1([], cg2, null, 0.01, [], "2026-03-01", [
    { fecha: "2026-02-10", banco: "Banistmo", monto: 800.00, concepto: "cheque en transito", sentido: "credito" },
    { fecha: "2026-02-11", banco: "Banistmo", monto: 500.00, concepto: "cheque en transito", sentido: "credito" },
    { fecha: "2026-02-12", banco: "Banistmo", monto: 300.00, concepto: "cheque en transito", sentido: "credito" }
  ]);
  eq(contarRojas(ambigua) > 0, true, "dos combinaciones posibles: no se adivina");
});

test("el Paso 2 aparta el descargo repartido en varias lineas antes de conciliar", () => {
  const caja = [
    { fecha: "2026-03-01", referencia: "ME-00000001878", debito: 0, credito: 1013.53, descripcion: "deposito Banistmo tarjeta visa 28/2", fila: 2 },
    { fecha: "2026-03-01", referencia: "ME-00000001878", debito: 0, credito: 1468.99, descripcion: "deposito Banistmo tarjeta clave 28/2", fila: 3 },
    { fecha: "2026-03-01", referencia: "ME-00000001878", debito: 0, credito: 180.00, descripcion: "deposito Banismto ck 90.00 y 90.00 28/2", fila: 4 }
  ];
  const transitoPrevio = [{ banco: "Banistmo", fecha: "2026-02-28", monto: 2662.52, concepto: "Depósito de fin de mes reportado por la cajera", sentido: "credito" }];
  const h = paso2(caja, [], [], null, {}, null, 7, 0.01, null, transitoPrevio);
  const desc = h.filter(function(x){ return /Descargo/.test(x.concepto || ""); });
  eq(desc.length, 1, "un descargo");
  eq(desc[0].lineas.length, 3);
  eq(h.filter(function(x){ return esEnTransito(x) || x.clase === "diff"; }).length, 0, "sus lineas no quedan en transito ni como diferencia");
});

test("no se avisa 'descargo que no coincide' de lineas que otro reconocimiento si explico", () => {
  // Cita una sola fecha (31/01) pero descarga partidas de dos fechas: no cuadra por fecha de origen y si por
  // partidas. Paso en febrero de 2026 con el asiento de 1,354.25: el aviso salia aunque el descargo se reconocia.
  const cg = [lineaCG("2026-02-02", "DESCARGO DEPOSITOS BRINKS STG AL 31/01", 450.00)];
  const transito = [
    { fecha: "2026-01-31", banco: "STG", monto: 100.00, concepto: "DEPOSITO BRINKS", sentido: "credito" },
    { fecha: "2026-01-29", banco: "STG", monto: 350.00, concepto: "DEPOSITO BRINKS", sentido: "credito" }
  ];
  const h = paso1([], cg, null, 0.01, [], "2026-02-01", transito);
  eq(h.filter(function(x){ return x.clase === "informativo" && /Descargo/.test(x.concepto || ""); }).length, 1, "se reconoce por sus partidas");
  eq(h.filter(function(x){ return x.clase === "aviso" && /no coincide/.test(x.concepto || ""); }).length, 0, "sin aviso falso");
  eq(contarRojas(h), 0);
});

test("el transito anterior se coteja una sola vez: los Pasos 2 y 3 heredan lo que decidio el Paso 0", () => {
  STATE.decisiones = {};
  const trPrev = [{ fecha: "2026-02-27", banco: "Banistmo", monto: 500.00, concepto: "cheque en transito", comprobante: "", sentido: "credito" }];
  const fila = function(){ return [{ fecha: "2026-03-02", descripcion: "DEPOSITO", credito: 500.00, debito: 0, fila: 2 }]; };
  paso0(trPrev, fila(), [], null, 7, 0.01);
  let llamadas = 0;
  const orig = consumirTransitoPrevio;
  consumirTransitoPrevio = function(){ llamadas++; return orig.apply(null, arguments); };
  try {
    const e2 = fila();   // el mismo estado leido de nuevo
    paso2([], e2, [], null, null, null, 7, 0.01, null, trPrev);
    eq(e2[0]._transitoUsado, true, "el Paso 2 aparta la linea que uso el Paso 0");
    const e3 = fila();
    paso3([], [], e3, [], null, null, 7, 0.01, null, trPrev);
    eq(e3[0]._transitoUsado, true, "el Paso 3 tambien");
  } finally { consumirTransitoPrevio = orig; }
  eq(llamadas, 0, "ni el Paso 2 ni el Paso 3 vuelven a cotejar el transito");
  // Con OTRO estado de cuenta la decision no aplica y el paso coteja por su cuenta.
  STATE.decisiones = {};
  paso0(trPrev, fila(), [], null, 7, 0.01);
  const otro = [{ fecha: "2026-03-05", descripcion: "DEPOSITO", credito: 500.00, debito: 0, fila: 9 }];
  paso2([], otro, [], null, null, null, 7, 0.01, null, trPrev);
  eq(otro[0]._transitoUsado, true, "con otro archivo decide de nuevo, no usa la decision vieja");
});

test("el descargo se decide en el Paso 1 y el Paso 2 lo hereda aunque el texto no tenga fecha", () => {
  STATE.decisiones = {};
  const partes = [{ metodo: "CHEQUE", monto: 1463.08 }, { metodo: "VISA", monto: 1124.69 }, { metodo: "CLAVE", monto: 983.83 }];
  const trPrev = [{ fecha: "2026-02-27", banco: "Banistmo", monto: 3571.60, concepto: "Depósito de fin de mes reportado por la cajera", sentido: "credito", partes: partes }];
  const cg = [
    lineaCG("2026-03-02", "DEPOSITO POR TARJETA VISA BANISTMO", 1124.69),
    lineaCG("2026-03-02", "DEPOSITO POR TARJETA CLAVE BANISTMO", 983.83),
    lineaCG("2026-03-02", "DEPOSITO DE BANISTMO CK", 1463.08)
  ];
  // El banco acredito la partida de febrero de una vez: esa linea la consume el Paso 0.
  const estB = [{ fecha: "2026-03-02", descripcion: "DEPOSITO", credito: 3571.60, debito: 0, fila: 4 }];
  paso0(trPrev, estB, [], null, 7, 0.01);
  const h1 = paso1([], cg, null, 0.01, [], "2026-03-01", trPrev);
  eq(contarRojas(h1), 0, "el Paso 1 lo reconoce por el desglose");
  const h2 = paso2(cg, [{ fecha: "2026-03-02", descripcion: "DEPOSITO", credito: 3571.60, debito: 0, fila: 4 }], [], null, null, null, 7, 0.01, null, trPrev);
  eq(h2.filter(function(x){ return /Descargo/.test(x.concepto || ""); }).length, 1, "el Paso 2 usa el descargo del Paso 1");
  eq(contarRojas(h2), 0, "y sus lineas no salen como depositos sin compensar");
});

test("el informe de cajeras trae el efectivo por dia", () => {
  const rows = [
    [],
    [null, null, null, "EFECTIVO", null, null, "TARJETA", null],
    ["Fecha", "Empresa", "Cajera", "Efectivo\nBrink", "Efectivo\nVentanilla", "efectivo Yappy\nclb(-)", "Visa\nSr.George", "Visa\nBanistmo"],
    ["15/03/2026", "PETTY", "GENESIS", 535.00, 3.61, 0, null, 100.00],
    ["16/03/2026", "PETTY", "EIRA", 320.00, 0, 0, null, null]
  ];
  const r = parseReporteConsolidado(rows);
  eq((r.efectivo || []).length, 3, "535 + 3.61 del 15 y 320 del 16");
  eq(r.efectivo[0].tipo, "BRINK"); eq(r.efectivo[1].tipo, "VENTANILLA");
  eq(r.efectivo[0].fecha, "2026-03-15");
  eq((r.sinMapear || []).filter(function(c){ return /brink|ventanilla/i.test(c.etiqueta); }).length, 0, "el efectivo ya no queda como metodo sin cotejar");
});

test("el efectivo de la cajera se coteja contra Caja General en el Paso 1", () => {
  STATE.decisiones = {};
  const rep = [{ fecha: "2026-03-10", banco: "STG", metodo: "VISA", monto: 100.00, cajera: "A" }];
  rep.efectivo = [
    { fecha: "2026-03-10", tipo: "BRINK", monto: 535.00 }, { fecha: "2026-03-10", tipo: "VENTANILLA", monto: 3.61 },
    { fecha: "2026-03-31", tipo: "BRINK", monto: 280.00 }
  ];
  const base = [
    lineaCG("2026-03-10", "DEPOSITO POR TARJETA VISA STG DEL 10/03/2026", 100.00),
    lineaCG("2026-03-10", "DEPOSITO BRINKS DEL 10/03/2026", 535.00)
  ];
  const completo = base.concat([lineaCG("2026-03-10", "DEPOSITO DEL 10/03/2026", 3.61)]);
  const h = paso1(rep, completo, null, 0.01, [], "2026-03-01", null);
  eq(contarRojas(h), 0, "Brink + ventanilla = lo acreditado");
  const fin = h.filter(function(x){ return esEnTransito(x) && /Efectivo de fin de mes/.test(x.concepto || ""); });
  eq(fin.length, 1, "el Brinks del 31 sin credito queda en transito");
  cerca(fin[0].monto, 280.00);
  // Falta asentar la ventanilla: diferencia roja.
  const falta = paso1(rep, base, null, 0.01, [], "2026-03-01", null);
  const rojas = falta.filter(function(x){ return !esNoRojo(x); });
  eq(rojas.length, 1);
  if (rojas[0].texto.indexOf("Efectivo 2026-03-10") < 0) throw new Error("debe decir que es el efectivo: " + rojas[0].texto);
});

/* Al cierre, Caja General puede tener el credito de un efectivo que el informe de la cajera no trae. El
   credito YA se hizo, asi que la plata salio de la cuenta: lo que queda en transito es del lado del banco y
   lo reporta el Paso 2 (hereda la misma linea). Emitirlo tambien como diferencia en el Paso 1 lo contaba
   dos veces. Caso real: 28-may-2026, "DEPOSITO DEL 28/5/2026" por 73.00 en ventanilla, informe en 0.00. */
test("el efectivo asentado al cierre que el informe no trae es aviso, no diferencia (28-may-2026)", () => {
  STATE.decisiones = {};
  const rep = [{ fecha: "2026-05-28", banco: "STG", metodo: "VISA", monto: 100.00, cajera: "A" }];
  rep.efectivo = [{ fecha: "2026-05-20", tipo: "BRINK", monto: 400.00 }];
  const cg = [
    lineaCG("2026-05-20", "DEPOSITO BRINKS DEL 20/05/2026", 400.00),
    lineaCG("2026-05-28", "DEPOSITO POR TARJETA VISA STG DEL 28/05/2026", 100.00),
    lineaCG("2026-05-28", "DEPOSITO DEL 28/5/2026", 73.00),
    lineaCG("2026-05-29", "DEPOSITO POR TARJETA VISA STG DEL 29/05/2026", 0.01)
  ];
  const h = paso1(rep, cg, null, 0.01, [], "2026-05-01", null);
  eq(contarRojas(h), 0, "el efectivo de ventanilla del cierre no es una diferencia");
  const av = h.filter(function(x){ return esAviso(x) && /informe de la cajera no trae/.test(x.concepto || ""); });
  eq(av.length, 1, "sale como aviso de archivo de origen");
  cerca(av[0].monto, 73.00, "el monto del aviso es lo que falta en el informe");
  eq(av[0].fecha, "2026-05-28");
  if (av[0].texto.indexOf("falta es la línea en el informe de la cajera") < 0)
    throw new Error("el aviso debe decir que falta la linea en el informe: " + av[0].texto);
  // Y no viaja como transito de Caja General: eso inflaria el saldo de apertura del mes siguiente.
  eq(h.filter(function(x){ return esEnTransito(x) && Math.abs((x.monto||0) - 73.00) < 0.005; }).length, 0,
     "el credito ya se hizo: no es transito DENTRO de Caja General");
});

/* El guard: el aviso es solo para el cierre. En medio del mes no hay rezago del banco que lo explique, asi
   que un efectivo asentado que la cajera no reporto sigue siendo una diferencia roja. */
test("un efectivo asentado sin reportar en MEDIO del mes sigue siendo diferencia", () => {
  STATE.decisiones = {};
  const rep = []; rep.efectivo = [{ fecha: "2026-05-20", tipo: "BRINK", monto: 400.00 }];
  const cg = [
    lineaCG("2026-05-10", "DEPOSITO DEL 10/5/2026", 73.00),
    lineaCG("2026-05-20", "DEPOSITO BRINKS DEL 20/05/2026", 400.00),
    lineaCG("2026-05-29", "DEPOSITO BRINKS DEL 29/05/2026", 0.01)
  ];
  const h = paso1(rep, cg, null, 0.01, [], "2026-05-01", null);
  const rojas = h.filter(function(x){ return !esNoRojo(x); });
  eq(rojas.length, 1, "el 10 de mayo no es cierre: la diferencia queda");
  eq(rojas[0].fecha, "2026-05-10");
  cerca(rojas[0].monto, -73.00, "sigue con el signo de siempre");
});

/* Y el caso inverso no cambia: cuando la cajera SI reporto y Caja General no acredito, la plata sigue
   DENTRO de la cuenta y viaja al resumen como transito. */
test("el efectivo de cierre reportado y sin asentar sigue siendo tránsito", () => {
  STATE.decisiones = {};
  const rep = []; rep.efectivo = [
    { fecha: "2026-05-20", tipo: "BRINK", monto: 400.00 },
    { fecha: "2026-05-29", tipo: "VENTANILLA", monto: 73.00 }
  ];
  const cg = [
    lineaCG("2026-05-20", "DEPOSITO BRINKS DEL 20/05/2026", 400.00),
    lineaCG("2026-05-29", "DEPOSITO POR TARJETA VISA STG DEL 29/05/2026", 0.01)
  ];
  const h = paso1(rep, cg, null, 0.01, [], "2026-05-01", null);
  eq(contarRojas(h), 0);
  const fin = h.filter(function(x){ return esEnTransito(x) && /Efectivo de fin de mes/.test(x.concepto || ""); });
  eq(fin.length, 1, "sin credito a Caja General, sigue adentro y viaja al resumen");
  cerca(fin[0].monto, 73.00);
});

/* Un asiento acumulado de fin de mes puede traer adentro el descargo de una partida que venia en transito:
   el credito a Caja General va cuando el banco COMPENSA, asi que lo del mes pasado se descarga este mes y a
   veces se digita dentro del mismo asiento del metodo. Entonces el acumulado registra MAS de lo que el
   informe trae en el rango. Caso real: 31-may-2026, "DEPOSITOS POR YAPPY DEL 1 AL 30 DE MAYO" por 973.96 =
   764.34 del Yappy de mayo + 209.62 del Yappy del 30-abr, que el banco acredito el 1-may. */
function decisionTransitoCompensada(items){
  STATE.decisiones = STATE.decisiones || {};
  STATE.decisiones.transito = { compensadas: items.map(function(t){
    return { banco:t.banco, fecha:t.fecha, fechaOrig:t.fecha, monto:t.monto, concepto:t.concepto, sentido:"credito" }; }) };
}
test("el acumulado que trae adentro el descargo del tránsito no es diferencia (31-may-2026, Yappy 209.62)", () => {
  STATE.decisiones = {};
  const rep = []; rep.efectivo = [];
  [["2026-05-12",0.64],["2026-05-14",38.90],["2026-05-16",124.88],["2026-05-22",76.98],["2026-05-30",41.70]]
    .forEach(function(p){ rep.push({ fecha:p[0], banco:"Banco General", metodo:"YAPPY", monto:p[1], cajera:"A" }); });
  const suma = 0.64 + 38.90 + 124.88 + 76.98 + 41.70;            // 283.10 del mes
  const transito = [{ fecha:"2026-04-30", banco:"Banco General", monto:209.62,
                      concepto:"Depósito de fin de mes reportado por la cajera", sentido:"credito", creditoCG:"pendiente" }];
  decisionTransitoCompensada(transito);                           // el Paso 0 la vio compensar
  const cg = [lineaCG("2026-05-31", "DEPOSITOS POR YAPPY DEL 1 AL 30 DE MAYO", Math.round((suma + 209.62)*100)/100)];
  const h = paso1(rep, cg, null, 0.01, [], "2026-05-01", transito);
  eq(contarRojas(h), 0, "el asiento incluye el descargo: no es una diferencia");
  const inf = h.filter(function(x){ return x.clase === "informativo" && /Descargo de tránsito incluido/.test(x.concepto || ""); });
  eq(inf.length, 1, "se informa el descargo que trae adentro");
  cerca(inf[0].monto, 209.62);
  eq(inf[0].partidas.length, 1);
  cerca(inf[0].partidas[0].monto, 209.62);
  // Y queda la decisión para que el Paso 3 no le pida al banco el total del asiento.
  const dec = STATE.decisiones.acumDescargo;
  eq(!!dec && dec.lista.length, 1, "el Paso 3 hereda el ajuste");
  cerca(dec.lista[0].descargo, 209.62);
  cerca(dec.lista[0].monto, Math.round((suma + 209.62)*100)/100);
});

/* El guard: sin la evidencia del Paso 0 de que la partida COMPENSÓ, no se reconoce nada. Si no, cualquier
   importe que coincida por casualidad con una partida vieja se daría por descargado. */
test("sin la evidencia de que compensó, el acumulado sigue siendo diferencia", () => {
  STATE.decisiones = {};
  const rep = []; rep.efectivo = [];
  rep.push({ fecha:"2026-05-12", banco:"Banco General", metodo:"YAPPY", monto:100.00, cajera:"A" });
  rep.push({ fecha:"2026-05-30", banco:"Banco General", metodo:"YAPPY", monto:50.00, cajera:"A" });
  const transito = [{ fecha:"2026-04-30", banco:"Banco General", monto:209.62,
                      concepto:"Depósito de fin de mes reportado por la cajera", sentido:"credito", creditoCG:"pendiente" }];
  // NO se declara compensada: el Paso 0 no la vio cerrar en el banco.
  const cg = [lineaCG("2026-05-31", "DEPOSITOS POR YAPPY DEL 1 AL 30 DE MAYO", 359.62)];
  const h = paso1(rep, cg, null, 0.01, [], "2026-05-01", transito);
  const rojas = h.filter(function(x){ return !esNoRojo(x); });
  eq(rojas.length, 1, "sin evidencia de compensación, la diferencia queda");
  cerca(rojas[0].monto, -209.62);
});

/* Y el guard de siempre: con dos partidas compensadas del mismo importe que podrían explicarlo, no se
   adivina cuál es. */
test("con dos partidas posibles, el descargo del acumulado no se adivina", () => {
  STATE.decisiones = {};
  const rep = []; rep.efectivo = [];
  rep.push({ fecha:"2026-05-12", banco:"Banco General", metodo:"YAPPY", monto:100.00, cajera:"A" });
  rep.push({ fecha:"2026-05-30", banco:"Banco General", metodo:"YAPPY", monto:50.00, cajera:"A" });
  const transito = [
    { fecha:"2026-04-29", banco:"Banco General", monto:60.00, concepto:"Depósito de fin de mes", sentido:"credito", creditoCG:"pendiente" },
    { fecha:"2026-04-30", banco:"Banco General", monto:60.00, concepto:"Depósito de fin de mes", sentido:"credito", creditoCG:"pendiente" },
    { fecha:"2026-04-28", banco:"Banco General", monto:120.00, concepto:"Depósito de fin de mes", sentido:"credito", creditoCG:"pendiente" }
  ];
  decisionTransitoCompensada(transito);
  // 120.00 se alcanza de dos formas: la partida de 120.00, o 60.00 + 60.00.
  const cg = [lineaCG("2026-05-31", "DEPOSITOS POR YAPPY DEL 1 AL 30 DE MAYO", 270.00)];
  const h = paso1(rep, cg, null, 0.01, [], "2026-05-01", transito);
  const rojas = h.filter(function(x){ return !esNoRojo(x); });
  eq(rojas.length, 1, "dos combinaciones posibles: no se toca");
  cerca(rojas[0].monto, -120.00);
});

/* La otra mitad: del lado del banco ese acumulado es UN debito por el total, pero su linea del estado ya no
   esta libre — el Paso 0 la consumio al ver compensar la partida. Buscando el total no aparece nunca y el
   Paso 3 devolvia una diferencia por CADA credito del estado: en mayo de 2026 el Yappy salia en 15. */
test("el Paso 3 coteja el acumulado por el importe neto del descargo que trae adentro", () => {
  STATE.decisiones = {};
  const rep = []; rep.efectivo = [];
  [["2026-05-12",100.00],["2026-05-20",80.00],["2026-05-30",50.00]]
    .forEach(function(p){ rep.push({ fecha:p[0], banco:"Banco General", metodo:"YAPPY", monto:p[1], cajera:"A" }); });
  const transito = [{ fecha:"2026-04-30", banco:"Banco General", monto:209.62,
                      concepto:"Depósito de fin de mes reportado por la cajera", sentido:"credito", creditoCG:"pendiente" }];
  decisionTransitoCompensada(transito);
  // El asiento del mes: 230.00 del Yappy de mayo + 209.62 del descargo de abril = 439.62.
  const cg = [lineaCG("2026-05-31", "DEPOSITOS POR YAPPY DEL 1 AL 30 DE MAYO", 439.62)];
  eq(contarRojas(paso1(rep, cg, null, 0.01, [], "2026-05-01", transito)), 0, "el Paso 1 lo reconoce");
  // El navegador de Banco General trae el mismo asiento del lado del debito.
  const navBG = [{ fecha:"2026-05-31", debito:439.62, credito:0, descripcion:"DEPOSITOS POR YAPPY DEL 1 AL 30 DE MAYO",
                   referencia:"ME-00000001964", fila:2 }];
  // El estado acredita el Yappy dia por dia; el 209.62 del 1-may es el que compenso la partida de abril y lo
  // aparta el Paso 0 (aca se marca a mano: el test llama al paso suelto).
  const estBG = [
    { fecha:"2026-05-01", descripcion:"DEPOSITO YAPPY - POS", debito:0, credito:209.62, fila:2, _transitoUsado:true },
    { fecha:"2026-05-13", descripcion:"DEPOSITO YAPPY - POS", debito:0, credito:100.00, fila:3 },
    { fecha:"2026-05-21", descripcion:"DEPOSITO YAPPY - POS", debito:0, credito:80.00, fila:4 },
    { fecha:"2026-05-31", descripcion:"DEPOSITO YAPPY - POS", debito:0, credito:50.00, fila:5 }
  ];
  const h = paso3([], [], [], [], navBG, estBG, 7, 0.01, null, null);
  const rojas = h.filter(function(x){ return !esNoRojo(x) && x.banco === "Banco General"; });
  eq(rojas.length, 0, "el asiento cuadra por 230.00 contra los tres créditos del mes");
});

/* Guard del Paso 3: sin la decisión del Paso 1 no se ajusta nada — el asiento se sigue cotejando por su
   total, que es el comportamiento de siempre. */
test("sin la decisión del Paso 1, el Paso 3 coteja el acumulado por su total", () => {
  STATE.decisiones = {};
  const navBG = [{ fecha:"2026-05-31", debito:439.62, credito:0, descripcion:"DEPOSITOS POR YAPPY DEL 1 AL 30 DE MAYO",
                   referencia:"ME-00000001964", fila:2 }];
  const estBG = [
    { fecha:"2026-05-13", descripcion:"DEPOSITO YAPPY - POS", debito:0, credito:100.00, fila:3 },
    { fecha:"2026-05-21", descripcion:"DEPOSITO YAPPY - POS", debito:0, credito:80.00, fila:4 },
    { fecha:"2026-05-31", descripcion:"DEPOSITO YAPPY - POS", debito:0, credito:50.00, fila:5 }
  ];
  const h = paso3([], [], [], [], navBG, estBG, 7, 0.01, null, null);
  // 230.00 no es 439.62: el asiento queda en tránsito y los créditos sin asiento.
  if (!h.some(function(x){ return x.banco === "Banco General" && Math.abs((x.monto||0) - 439.62) < 0.01; }))
    throw new Error("el asiento debe seguir cotejándose por su total");
});

/* El ACH de Brinks dice en su texto QUE DIA se retiro el efectivo ("D08563bsafe 130526" = 13/05/26) y el
   banco lo acredita uno o dos dias despues. Sin leer esa fecha todos los ACH son intercambiables mientras el
   importe cuadre, y uno se va al dia equivocado: en mayo de 2026 el asiento del 4-may (452.22) cuadro con
   65.00 + 385.00 + 2.22 llevandose el ACH del retiro del 13-may, y el efectivo del 12-may (66.66 = 65.00 del
   ACH + 1.66 de ventanilla) salia como "no aparece en el estado de cuenta". Brinks no puede haber retirado el
   13 el efectivo que entro a caja el 4. */
test("fechaRetiroBrinks lee la fecha del retiro y no confunde el código de la remesa", () => {
  eq(fechaRetiroBrinks("Ach De Brinks Panama, S.A. - D08563bsafe 130526 Davi"), "2026-05-13");
  eq(fechaRetiroBrinks("Ach De Brink S Panama S.A. - D08563bsafe 270526 "), "2026-05-27");
  eq(fechaRetiroBrinks("Ach De Brinks Panama, S.A. - D08563bsafe 300426 Davi"), "2026-04-30");
  eq(fechaRetiroBrinks("ACH DE BRINKS PANAMA"), null, "sin fecha en el texto no se inventa");
  eq(fechaRetiroBrinks("Remisión V/Mc 016005605 Liq. No. 3884415"), null, "no es un Brinks");
  eq(fechaRetiroBrinks("Ach De Brinks - 995626 x"), null, "mes 56 no existe: no se toma");
});
test("un ACH de Brinks no lo toma un asiento muy anterior a su retiro (12-may-2026, 66.66)", () => {
  STATE.decisiones = {};
  const rep = []; rep.efectivo = [
    { fecha:"2026-05-04", tipo:"BRINK", monto:452.22 },
    { fecha:"2026-05-12", tipo:"BRINK", monto:66.66 }
  ];
  const cg = [
    lineaCG("2026-05-04", "DEPOSITO BRINKS DEL 04/05/2026", 452.22),
    lineaCG("2026-05-12", "DEPOSITO BRINKS DEL 12/05/2026", 66.66)
  ];
  eq(contarRojas(paso1(rep, cg, null, 0.01, [], "2026-05-01", null)), 0, "el Paso 1 los ve asentados");
  // Los mismos importes de mayo de 2026: la ÚNICA forma de llegar a 452.22 pasa por el ACH de 65.00, que es
  // del retiro del 13. Sin el guard, el asiento del 4 se lo lleva y el del 12 queda sin compensar.
  const estS = [
    { fecha:"2026-05-08", descripcion:"Ach De Brinks Panama, S.A. - D08563bsafe 070526 Davi", credito:385.00, debito:0, fila:2 },
    { fecha:"2026-05-06", descripcion:"Descripción", credito:2.22, debito:0, fila:3 },
    { fecha:"2026-05-14", descripcion:"Ach De Brinks Panama, S.A. - D08563bsafe 130526 Davi", credito:65.00, debito:0, fila:4 },
    { fecha:"2026-05-15", descripcion:"Descripción", credito:1.66, debito:0, fila:5 }
  ];
  const h = paso2(cg, [], estS, null, null, null, 7, 0.01, null, null);
  const rojas = h.filter(function(x){ return !esNoRojo(x); });
  eq(rojas.filter(function(x){ return Math.abs(x.monto - 66.66) < 0.01; }).length, 0,
     "el efectivo del 12 cuadra con el ACH de su retiro (65.00) + su ventanilla (1.66)");
  // El del 4 queda sin compensar, que es lo correcto: su ACH no está en este estado de cuenta.
  eq(rojas.length, 1, "solo queda el del 4, cuyo ACH no aparece");
  cerca(rojas[0].monto, 452.22);
});
/* El guard del guard: cuando el retiro es ANTERIOR o del mismo día que el asiento no se restringe nada — el
   asiento se digita a veces días después del retiro, y cortar ahí dejaría sin compensar cosas que cuadran. */
test("un ACH cuyo retiro es anterior al asiento sigue pudiendo compensarlo", () => {
  STATE.decisiones = {};
  const rep = []; rep.efectivo = [{ fecha:"2026-05-04", tipo:"BRINK", monto:108.00 }];
  const cg = [lineaCG("2026-05-04", "DEPOSITO BRINKS DEL 04/05/2026", 108.00)];
  eq(contarRojas(paso1(rep, cg, null, 0.01, [], "2026-05-01", null)), 0);
  // El retiro fue el 30-abr y el asiento se digitó el 4-may: es el mismo dinero.
  const estS = [{ fecha:"2026-05-04", descripcion:"Ach De Brinks Panama, S.A. - D08563bsafe 300426 Davi", credito:108.00, debito:0, fila:2 }];
  eq(contarRojas(paso2(cg, [], estS, null, null, null, 7, 0.01, null, null)), 0, "el retiro previo al asiento cuadra igual");
});

/* El sistema anula un movimiento marcando UNA linea "ABORTED", pero la transaccion son las dos: la original y
   la que la reversa, bajo el mismo comprobante. Filtrando solo la que lleva la palabra, la otra competia con
   el asiento bueno por la misma linea del banco. Dos casos reales, los dos traspasos entre cuentas propias
   anulados y vueltos a registrar el mismo dia: 1,003.34 el 27-mar-2026 y 650.00 el 24-abr-2026. */
test("una transacción anulada se excluye junto con su contrapartida (24-abr-2026, 650.00)", () => {
  const navStg = [
    { fecha:"2026-04-24", debito:650.00, credito:0, descripcion:"PETTY SHOP, S.A. - Pago: PAY0004295 - TRASPASO DE FONDO", referencia:"PAY0004295", fila:2 },
    { fecha:"2026-04-24", debito:0, credito:650.00, descripcion:"ABORTED PETTY SHOP, S.A. - Pago: PAY0004295 - TRASPASO DE FONDO", referencia:"PAY0004295", fila:3 },
    { fecha:"2026-04-24", debito:650.00, credito:0, descripcion:"PETTY SHOP, S.A. - Pago: PAY0004300 - TRASPASO DE FONDO", referencia:"PAY0004300", fila:4 }
  ];
  // El banco lo acredito UNA sola vez.
  const estStg = [{ fecha:"2026-04-24", debito:0, credito:650.00, descripcion:"Ach De Petty Shop S.A. - Bng A Stg", fila:2 }];
  const c = conciliarBancoEstado(navStg, estStg, 7, 0.01, null);
  eq(c.faltanEnBanco.length, 0, "el débito anulado no compite: solo queda el bueno, y cuadra");
  eq(c.faltanEnDiario.length, 0, "el crédito del banco queda usado");
});
/* El guard: una linea que dice ABORTED sin comprobante no puede arrastrar a nadie (no hay a quien), y un
   comprobante SIN ninguna linea anulada se sigue cotejando entero. */
test("un comprobante sin línea anulada no se toca", () => {
  const nav = [
    { fecha:"2026-04-24", debito:650.00, credito:0, descripcion:"PETTY SHOP, S.A. - Pago: PAY0004300 - TRASPASO DE FONDO", referencia:"PAY0004300", fila:2 },
    { fecha:"2026-04-24", debito:120.00, credito:0, descripcion:"DEPOSITO DEL 24/04/2026", referencia:"ME-00000001900", fila:3 }
  ];
  const est = [
    { fecha:"2026-04-24", debito:0, credito:650.00, descripcion:"Ach De Petty Shop S.A. - Bng A Stg", fila:2 },
    { fecha:"2026-04-24", debito:0, credito:120.00, descripcion:"Deposito", fila:3 }
  ];
  const c = conciliarBancoEstado(nav, est, 7, 0.01, null);
  eq(c.faltanEnBanco.length, 0, "los dos asientos cuadran");
  eq(c.faltanEnDiario.length, 0);
});
test("una línea ABORTED sin comprobante no arrastra a las demás", () => {
  const nav = [
    { fecha:"2026-04-24", debito:0, credito:650.00, descripcion:"ABORTED algo sin referencia", referencia:"", fila:2 },
    { fecha:"2026-04-24", debito:650.00, credito:0, descripcion:"PETTY SHOP, S.A. - Pago: PAY0004300 - TRASPASO DE FONDO", referencia:"PAY0004300", fila:3 }
  ];
  const est = [{ fecha:"2026-04-24", debito:0, credito:650.00, descripcion:"Ach De Petty Shop S.A. - Bng A Stg", fila:2 }];
  const c = conciliarBancoEstado(nav, est, 7, 0.01, null);
  eq(c.faltanEnBanco.length, 0, "el asiento bueno sigue cuadrando");
});

/* El borde de mes del Paso 2 exigia el ULTIMO DIA CALENDARIO exacto, mientras el Paso 1 usa una ventana de 3
   dias bancarios y el Paso 3 un lag por metodo. Cuando el mes termina en fin de semana el ultimo dia con
   actividad no calificaba: la CLAVE del sabado 30-may-2026 (1,352.68) salia como diferencia porque mayo
   cerraba el domingo 31, y su remision entra en junio. */
test("lagFinMes da el margen por método", () => {
  eq(lagFinMes("DEPOSITO BRINKS DEL 30/05/2026"), 5, "el efectivo del camión tarda más");
  eq(lagFinMes("DEPOSITO POR TARJETA CLAVE STG DEL 30/5/2026"), 3);
  eq(lagFinMes("DEPOSITOS POR YAPPY DEL 1 AL 30 DE MAYO"), 3);
  eq(lagFinMes("DEPOSITO DE BANISTMO CK DEL 30/05/2026"), 0, "un cheque no tiene margen de cierre");
});
test("la tarjeta de los últimos días del mes queda en tránsito, no en diferencia (30-may-2026)", () => {
  STATE.decisiones = {};
  const cg = [
    lineaCG("2026-05-20", "DEPOSITO POR TARJETA CLAVE STG DEL 20/5/2026", 211.94),
    lineaCG("2026-05-30", "DEPOSITO POR TARJETA CLAVE STG DEL 30/5/2026", 1352.68)
  ];
  // El banco acredita la del 20 y la del 30 recién en junio. Mayo cierra el domingo 31.
  const estS = [{ fecha:"2026-05-21", descripcion:"Remision Clave 016005605", credito:211.94, debito:0, fila:2 }];
  const h = paso2(cg, [], estS, null, null, null, 7, 0.01, null, null);
  eq(contarRojas(h), 0, "la del 30 es de los últimos días: tránsito, no diferencia");
  const tr = h.filter(function(x){ return esEnTransito(x) && Math.abs(x.monto - 1352.68) < 0.01; });
  eq(tr.length, 1, "viaja al resumen del próximo mes");
});
/* El guard: el margen es por método y el cheque no tiene ninguno — un cheque del último día sigue saliendo
   por su propia vía (la pasada de cheques), no por el borde de mes. Y lo de MEDIADOS de mes tampoco entra. */
test("un depósito de mediados de mes no se cuela por el borde de mes", () => {
  STATE.decisiones = {};
  const cg = [lineaCG("2026-05-15", "DEPOSITO POR TARJETA CLAVE STG DEL 15/5/2026", 500.00)];
  const estS = [{ fecha:"2026-05-29", descripcion:"Remision Clave 016005605", credito:999.99, debito:0, fila:2 }];
  const h = paso2(cg, [], estS, null, null, null, 7, 0.01, null, null);
  eq(contarRojas(h), 1, "el 15 no es fin de mes: sigue siendo diferencia");
  cerca(h.filter(function(x){ return !esNoRojo(x); })[0].monto, 500.00);
});

test("el Paso 2 busca en el banco el efectivo que decidio el Paso 1", () => {
  STATE.decisiones = {};
  const rep = []; rep.efectivo = [{ fecha: "2026-03-10", tipo: "BRINK", monto: 535.00 }, { fecha: "2026-03-10", tipo: "VENTANILLA", monto: 3.61 }];
  const cg = [lineaCG("2026-03-10", "DEPOSITO BRINKS DEL 10/03/2026", 535.00), lineaCG("2026-03-10", "DEPOSITO DEL 10/03/2026", 3.61)];
  eq(contarRojas(paso1(rep, cg, null, 0.01, [], "2026-03-01", null)), 0);
  // El banco lo acredito consolidado dos dias despues.
  const estS = [{ fecha: "2026-03-12", descripcion: "ACH DE BRINKS PANAMA", credito: 538.61, debito: 0, fila: 2 }];
  eq(contarRojas(paso2(cg, [], estS, null, null, null, 7, 0.01, null, null)), 0, "encuentra el efectivo consolidado");
  // Si el banco no lo tiene, es diferencia.
  const sinEf = [{ fecha: "2026-03-12", descripcion: "ACH DE BRINKS PANAMA", credito: 100.00, debito: 0, fila: 2 }];
  const h = paso2(cg, [], sinEf, null, null, null, 7, 0.01, null, null);
  eq(h.filter(function(x){ return x.clase === "diff" && /efectivo/i.test(x.texto || ""); }).length, 2, "Brinks y ventanilla sin credito en el banco");
});

test("el efectivo que el banco acredita junto con un deposito ajeno a Caja General compensa (deposito mixto)", () => {
  // 04-feb-2026: STG acredito 4,465.00 = 265.00 del Brinks del 02-feb + 4,200.00 de caja menuda (PDN-000000044),
  // que esta solo en el diario del banco. Los 265.00 salian como "no aparece en el estado de cuenta".
  STATE.decisiones = {};
  const rep = []; rep.efectivo = [{ fecha: "2026-02-02", tipo: "BRINK", monto: 265.00 }];
  const cg = [lineaCG("2026-02-02", "DEPOSITO BRINKS DEL 02/02/2026", 265.00)];
  cg[0].referencia = "ME-00000001855";
  eq(contarRojas(paso1(rep, cg, null, 0.01, [], "2026-02-01", null)), 0);
  const estS = function(){ return [{ fecha: "2026-02-04", descripcion: "Ach De Brinks Panama, S.A. - D08563bsafe 030226 David", credito: 4465.00, debito: 0, fila: 2 }]; };
  const diarioStg = [
    { fecha: "2026-02-02", debito: 265.00, credito: 0, descripcion: "DEPOSITO BRINKS DEL 02/02/2026", referencia: "ME-00000001855", fila: 3 },
    { fecha: "2026-02-04", debito: 4200.00, credito: 0, descripcion: "dueños/préstamo interno - caja menuda", referencia: "PDN-000000044", fila: 4 }
  ];
  const h = paso2(cg, [], estS(), null, null, null, 7, 0.01, null, null, { STG: diarioStg });
  eq(contarRojas(h), 0, "compensa dentro del deposito mixto");
  const m = h.filter(function(x){ return x.motivo === "compensó en un depósito mixto"; });
  eq(m.length, 1);
  ["4,465.00", "4,200.00", "PDN-000000044"].forEach(function(s){ if (m[0].texto.indexOf(s) < 0) throw new Error("al texto le falta " + s); });

  // Sin el diario del banco el resto no esta explicado: sigue siendo diferencia.
  eq(contarRojas(paso2(cg, [], estS(), null, null, null, 7, 0.01, null, null)), 1, "sin diario, no se adivina");
  // Si el resto lo explica un asiento que SI esta en Caja General (otro deposito del navegador), tampoco.
  const diario2 = [{ fecha: "2026-02-04", debito: 4200.00, credito: 0, descripcion: "DEPOSITO", referencia: "ME-00000001855", fila: 4 }];
  eq(contarRojas(paso2(cg, [], estS(), null, null, null, 7, 0.01, null, null, { STG: diario2 })), 1, "el resto tiene que ser ajeno a Caja General");
});

test("el Paso 4 no usa una remision VISA que el Paso 2 asigno a otra venta", () => {
  STATE.decisiones = {};
  const estStg = function(){ return [{ fecha: "2026-03-11", descripcion: "Remisión V/Mc 016005605", credito: 95.00, debito: 0, fila: 5 }]; };
  const cg = [lineaCG("2026-03-10", "DEPOSITO POR TARJETA VISA STG DEL 10/03/2026", 100.00)];
  const e = estStg();
  eq(contarRojas(paso2(cg, [], e, null, { "2026-03-10": 5.00 }, null, 7, 0.01, null, null)), 0, "el Paso 2 asigna la remision a la venta del 10");
  // El informe lista primero el 11: sin la asignacion, el 11 se llevaba la remision del 10.
  const ret = [
    { fecha: "2026-03-11", bruto: 100.00, retenciones: -5.00, neto: 95.00 },
    { fecha: "2026-03-10", bruto: 100.00, retenciones: -5.00, neto: 95.00 }
  ];
  const h = paso4(ret, e, 7, 0.01);
  eq(h.length, 1, "un solo dia sin remision");
  eq(h[0].fecha, "2026-03-11", "y es el 11: la remision ya pago la venta del 10");
});

test("el año mal tecleado no convierte el efectivo del dia en descargo (02-ene-2026)", () => {
  eq(fechaOrigenEnTexto("DEPOSITO BRINKS DEL 02/01/2025", "2026-01-02"), null, "mismo dia y mes: es la fecha del asiento");
  eq(fechaOrigenEnTexto("deposito Banistmo tarjeta visa 28/2", "2026-03-01"), "2026-02-28", "una fecha de otro dia sigue siendo origen");
  STATE.decisiones = {};
  const rep = []; rep.efectivo = [{ fecha: "2026-01-02", tipo: "BRINK", monto: 740.00 }, { fecha: "2026-01-02", tipo: "VENTANILLA", monto: 55.76 }];
  const cg = [lineaCG("2026-01-02", "DEPOSITO BRINKS DEL 02/01/2025", 740.00), lineaCG("2026-01-02", "DEPOSITO DEL 02/01/2025", 55.76)];
  eq(contarRojas(paso1(rep, cg, null, 0.01, [], "2026-01-01", null)), 0, "el efectivo del dia cuadra con la cajera");
});

test("el Paso 3 no reabre un descargo que el Paso 1 ya decidio (164.08 del 27-jun-2026)", () => {
  // Una linea que nombra banco la vio el Paso 1: si la cajera la reporto, es deposito del mes. El Paso 3 la
  // tomaba como descargo de otro cheque de 164.08 de mayo y los dos pasos se contradecian.
  STATE.decisiones = {};
  const trPrev = [{ fecha: "2026-05-20", banco: "Banistmo", monto: 164.08, concepto: "cheque en transito", sentido: "credito" }];
  const estB = function(){ return [{ fecha: "2026-06-03", descripcion: "DEPOSITO", credito: 164.08, debito: 0, fila: 2 }]; };
  paso0(trPrev, estB(), [], null, 7, 0.01);
  const rep = [{ fecha: "2026-06-27", banco: "Banistmo", metodo: "CHEQUE", monto: 164.08, cajera: "A" }];
  const cg = [lineaCG("2026-06-27", "DEPOSITO DE BANISTMO CK DEL 27/6/2026", 164.08)];
  const h1 = paso1(rep, cg, null, 0.01, [], "2026-06-01", trPrev);
  eq(h1.filter(function(x){ return /Descargo/.test(x.concepto || ""); }).length, 0, "el Paso 1 lo coteja contra la cajera");
  const dB = [{ fecha: "2026-06-27", debito: 164.08, credito: 0, descripcion: "DEPOSITO DE BANISTMO CK DEL 27/6/2026", referencia: "ME-00000001878", fila: 3 }];
  const h3 = paso3(dB, [], estB(), [], null, null, 7, 0.01, null, trPrev);
  eq(h3.filter(function(x){ return /Descargo/.test(x.concepto || ""); }).length, 0, "el Paso 3 no lo convierte en descargo");
});

test("el efectivo toma la combinacion del banco mas cercana a su fecha (junio de 2026)", () => {
  // El 13 tiene sus 4.90 el 15; los 4.90 del 19 son del 17. Con la primera combinacion que sumaba, el 13 se
  // llevaba los del 19 y el 17 quedaba sin compensar.
  STATE.decisiones = {};
  const rep = []; rep.efectivo = [{ fecha: "2026-06-13", tipo: "BRINK", monto: 869.90 }, { fecha: "2026-06-17", tipo: "BRINK", monto: 364.90 }];
  const cg = [lineaCG("2026-06-13", "DEPOSITO BRINKS DEL 13/6/2026", 869.90), lineaCG("2026-06-17", "DEPOSITO BRINKS DEL 17/6/2026", 364.90)];
  eq(contarRojas(paso1(rep, cg, null, 0.01, [], "2026-06-01", null)), 0);
  // Ordenado como el estado real: de la fecha mas nueva a la mas vieja.
  const estS = [
    { fecha: "2026-06-19", descripcion: "Ach De Brink S Panama 180626", credito: 360.00, debito: 0, fila: 1 },
    { fecha: "2026-06-19", descripcion: "Descripción", credito: 4.90, debito: 0, fila: 2 },
    { fecha: "2026-06-16", descripcion: "Ach De Brinks Panama 140626", credito: 865.00, debito: 0, fila: 3 },
    { fecha: "2026-06-15", descripcion: "Descripción", credito: 4.90, debito: 0, fila: 4 }
  ];
  eq(contarRojas(paso2(cg, [], estS, null, null, null, 7, 0.01, null, null)), 0, "cada dia encuentra su propio efectivo");
});

test("la venta sin deposito no se confunde con el efectivo de fin de mes del mismo dia (28-mar-2026)", () => {
  // La cajera reporto 189.31 de ventanilla y Caja General acredito 31.40: quedan 157.91 de efectivo en transito.
  // Aparte, la venta del dia deja 65.10 sin ningun deposito. Las dos cosas viajan al mes siguiente.
  STATE.decisiones = {}; STATE.transitoPrevio = null; STATE.chequesDetalle = null; STATE.estados = null; STATE.retVisaDetalle = null;
  STATE.diarioCaja = [
    { fecha: "2026-03-28", referencia: "ME-00000001905", debito: 2002.43, credito: 0, descripcion: "REPORTE DE VENTA DEL 28/03/2026", fila: 1 },
    { fecha: "2026-03-28", referencia: "ME-00000001905", debito: 0, credito: 1779.42, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 28/03/2026", fila: 2 }
  ];
  STATE.results = { paso1: [{ clase: "en_transito", fecha: "2026-03-28", banco: "STG", monto: 157.91,
    concepto: "Efectivo de fin de mes reportado por la cajera", comprobante: "", motivo: "efectivo de fin de mes sin crédito en Caja General",
    partes: [{ metodo: "EFECTIVO VENTANILLA", monto: 189.31 }], texto: "x" }] };
  const tr = recolectarEnTransito();
  eq(tr.length, 2, "el efectivo y la venta sin deposito");
  cerca(tr.reduce(function(a, x){ return a + x.monto; }, 0), 223.01, "157.91 + 65.10");
});

test("el Paso 0 dice en su propio resultado si la apertura de Caja General cuadra", () => {
  STATE.decisiones = {}; STATE.diarioCaja = [];
  const trPrev = [{ fecha: "2026-02-20", banco: "Banistmo", monto: 500.00, concepto: "cheque en transito", sentido: "credito" }];
  STATE.saldoCajaGeneral = { inicial: 500.00, fechaInicial: "2026-03-01", final: 0, fechaFinal: "2026-03-31" };
  const ok = paso0(trPrev, [], [], null, 7, 0.01);
  const cuadra = ok.filter(function(x){ return /Apertura de Caja General cuadrada/.test(x.concepto || ""); });
  eq(cuadra.length, 1, "lo dice el Paso 0, no solo el panel del saldo");
  eq(contarRojas(ok), 0);
  // Y cuando no cuadra, lo avisa con la diferencia.
  STATE.decisiones = {};
  STATE.saldoCajaGeneral = { inicial: 400.00, fechaInicial: "2026-03-01", final: 0, fechaFinal: "2026-03-31" };
  const mal = paso0(trPrev, [], [], null, 7, 0.01);
  const av = mal.filter(function(x){ return x.clase === "aviso" && /apertura/i.test(x.concepto || ""); });
  eq(av.length, 1, "avisa que no cuadra");
  cerca(av[0].monto, 100.00);
});

test("la venta que entra y no sale la detecta el Paso 1, no el cierre", () => {
  STATE.decisiones = {}; STATE.transitoPrevio = null; STATE.chequesDetalle = null; STATE.estados = null; STATE.retVisaDetalle = null;
  const reporte = [{ fecha: "2026-03-10", banco: "Banistmo", metodo: "VISA", monto: 700.00, cajera: "A" }];
  const cg = [
    { fecha: "2026-03-10", referencia: "ME-00000001900", debito: 1000.00, credito: 0, descripcion: "REPORTE DE VENTA DEL 10/03/2026", fila: 1 },
    { fecha: "2026-03-10", referencia: "ME-00000001900", debito: 0, credito: 700.00, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 10/03/2026", fila: 2 }
  ];
  const h = paso1(reporte, cg, null, 0.01, [], "2026-03-01", null);
  const vsd = h.filter(function(x){ return /Depósito pendiente de identificar/.test(x.concepto || ""); });
  eq(vsd.length, 1, "el Paso 1 la denuncia en su propio resultado");
  cerca(vsd[0].monto, 300.00, "1,000 de venta menos 700 acreditados");
  eq(contarRojas(h), 0, "no es una diferencia: es plata que sigue pendiente de depositar");
  // Y en el cierre no se cuenta dos veces.
  STATE.diarioCaja = cg; STATE.results = { paso1: h };
  const tr = recolectarEnTransito().filter(function(x){ return /Depósito pendiente de identificar/.test(x.concepto || ""); });
  eq(tr.length, 1, "una sola vez en el resumen");
});

test("los cheques los decide el Paso 2 y el Paso 3 verifica el total del navegador", () => {
  STATE.decisiones = {};
  const detalle = [
    { fecha: "2026-03-05", banco: "Banistmo", monto: 100.00 },
    { fecha: "2026-03-06", banco: "Banistmo", monto: 50.00 }
  ];
  const cg = [
    lineaCG("2026-03-05", "DEPOSITO DE BANISTMO CK DEL 05/03/2026", 100.00),
    lineaCG("2026-03-06", "DEPOSITO DE BANISTMO CK DEL 06/03/2026", 50.00)
  ];
  // El banco los junta en un solo deposito.
  const estB = function(){ return [{ fecha: "2026-03-08", descripcion: "DEPOSITO", credito: 150.00, debito: 0, fila: 2 }]; };
  const h2 = paso2(cg, estB(), [], null, null, detalle, 7, 0.01, null, null);
  eq(contarRojas(h2), 0, "los dos cheques clarean en el Paso 2");
  eq(h2.filter(esEnTransito).length, 0, "ninguno queda pendiente");
  // El Paso 3 no los vuelve a clarear: recibe las lineas usadas y solo verifica el navegador.
  // Cada corrida con filas nuevas: el Paso 3 marca las que usa y no se pueden reusar entre llamadas.
  const dB = function(){ return [
    { fecha: "2026-03-05", debito: 100.00, credito: 0, descripcion: "DEPOSITO DE BANISTMO CK DEL 05/03/2026", referencia: "ME-1", fila: 2 },
    { fecha: "2026-03-06", debito: 50.00, credito: 0, descripcion: "DEPOSITO DE BANISTMO CK DEL 06/03/2026", referencia: "ME-2", fila: 3 }
  ]; };
  const h3 = paso3(dB(), [], estB(), [], null, null, 7, 0.01, null, null);
  eq(contarRojas(h3), 0, "el deposito de 150 ya lo explico el Paso 2");
  eq(h3.filter(esEnTransito).length, 0, "y los cheques no vuelven a quedar en transito");
  // Si al navegador del banco le falta un cheque, el Paso 3 lo avisa.
  const h3b = paso3([dB()[0]], [], estB(), [], null, null, 7, 0.01, null, null);
  const av = h3b.filter(function(x){ return x.clase === "aviso" && /cheque/i.test(x.concepto || ""); });
  eq(av.length, 1, "avisa que el navegador no tiene todos los cheques");
  if (av[0].texto.indexOf("150.00") < 0 || av[0].texto.indexOf("100.00") < 0) throw new Error("el aviso debe decir los dos totales: " + av[0].texto);
});

test("un asiento repetido en el navegador del banco no viaja en silencio al resumen", () => {
  STATE.decisiones = {};
  // El mismo deposito, dos veces, bajo el mismo comprobante, y ninguno compensa en el estado.
  const linea = function(fila){ return { fecha: "2026-03-10", referencia: "ME-00000001900", debito: 300.00, credito: 0,
    descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 10/03/2026", fila: fila }; };
  const h = paso3([linea(2), linea(3)], [], [], [], null, null, 7, 0.01, null, null);
  const av = h.filter(function(x){ return x.clase === "aviso" && /repetido/i.test(x.concepto || ""); });
  eq(av.length, 1, "un solo aviso, no uno por copia");
  if (av[0].texto.indexOf("2 veces") < 0) throw new Error("el aviso debe decir cuantas veces aparece: " + av[0].texto);
  eq(h.filter(esEnTransito).length, 2, "siguen en transito: el aviso no cambia el arrastre");
  // Un deposito que aparece una sola vez no genera aviso.
  STATE.decisiones = {};
  const h2 = paso3([linea(2)], [], [], [], null, null, 7, 0.01, null, null);
  eq(h2.filter(function(x){ return x.clase === "aviso" && /repetido/i.test(x.concepto || ""); }).length, 0);
});

test("al arranque del mes, el Paso 3 dice si el resumen del mes anterior no trae esa partida", () => {
  STATE.decisiones = {}; STATE.diarioCaja = null;
  const estB = function(){ return [{ fecha: "2026-03-02", descripcion: "CR REMISION - V/MC PAGO DE FACTURACION", credito: 230.31, debito: 0, fila: 2 }]; };
  // Sin resumen del mes anterior: es el respaldo por fecha y queda en transito para confirmar.
  const sinResumen = paso3([], [], estB(), [], null, null, 7, 0.01, null, null);
  eq(contarRojas(sinResumen), 0);
  eq(sinResumen.filter(esEnTransito).length, 1, "sin resumen, se confirma a mano");
  // Con resumen que trae esa misma partida pendiente, el Paso 0 la da por compensada y consume la linea:
  // el Paso 3 ni siquiera la ve, que es lo correcto.
  const trPrev = [{ fecha: "2026-02-28", banco: "Banistmo", monto: 230.31, concepto: "Remisión V/Mc de fin de mes", sentido: "credito" }];
  STATE.decisiones = {};
  const est2 = estB();
  const conPartida = paso3([], [], est2, [], null, null, 7, 0.01, null, trPrev);
  eq(est2[0]._transitoUsado, true, "la compensó el Paso 0");
  eq(conPartida.length, 0, "el Paso 3 no tiene nada que decir de esa línea");
  // Con resumen que NO la trae: no se silencia como transito, se pide confirmarla. No bloquea: puede ser
  // legitima (su asiento esta en el navegador del mes pasado, como las remisiones del 02-feb-2026).
  const otro = [{ fecha: "2026-02-28", banco: "Banistmo", monto: 99.99, concepto: "cheque en transito", sentido: "credito" }];
  STATE.decisiones = {};
  const sinPartida = paso3([], [], estB(), [], null, null, 7, 0.01, null, otro);
  eq(contarRojas(sinPartida), 0, "no bloquea el paso");
  const sc = sinPartida.filter(esSinConfirmar);
  eq(sc.length, 1, "queda como sin confirmar");
  if (sc[0].texto.indexOf("no trae ninguna partida de ese importe") < 0) throw new Error("debe decir por que: " + sc[0].texto);
});

test("una fecha mal tecleada en la venta del dia no se toma por descargo si la cajera la reporto (4-jun-2026, 04/5)", () => {
  STATE.decisiones = {};
  const reporte = [{ fecha: "2026-06-04", banco: "Banistmo", metodo: "CLAVE", monto: 130.45, cajera: "A" }];
  const cg = [ lineaCG("2026-06-04", "DEPOSITO POR TAREJTA CLAVE BTS DEL 04/5/2026", 130.45) ];
  const transito = [{ fecha: "2026-04-11", banco: "Banistmo", monto: 164.08, concepto: "deposito de Banistmo CK", sentido: "credito" }];
  const h = paso1(reporte, cg, null, 0.01, [], "2026-06-01", transito);
  eq(contarRojas(h), 0, "la venta del dia cuadra con la cajera");
  eq(h.filter(function(x){ return /no coincide/.test(x.concepto || ""); }).length, 0, "no se reporta como descargo");
});

test("el cierre dice en qué días buscar el residuo, y el cuadro suma exactamente el residuo", () => {
  STATE.transitoPrevio = null; STATE.estados = null; STATE.chequesDetalle = null; STATE.decisiones = {};
  // Dos días de venta: el primero deja la retención de tarjeta, el segundo un hueco de 200 que no explica nadie.
  STATE.diarioCaja = [
    { fecha: "2026-05-04", debito: 1000.00, credito: 0, descripcion: "REPORTE DE VENTA DEL 04/05/2026", referencia: "ME-1", fila: 1 },
    { fecha: "2026-05-04", debito: 0, credito: 950.00, descripcion: "DEPOSITO POR TARJETA VISA STG DEL 04/05/2026", referencia: "ME-1", fila: 2 },
    { fecha: "2026-05-05", debito: 1000.00, credito: 0, descripcion: "REPORTE DE VENTA DEL 05/05/2026", referencia: "ME-2", fila: 3 },
    { fecha: "2026-05-05", debito: 0, credito: 800.00, descripcion: "DEPOSITO POR TARJETA VISA STG DEL 05/05/2026", referencia: "ME-2", fila: 4 },
    { fecha: "2026-05-06", debito: 300.00, credito: 0, descripcion: "AJUSTA SALDO ERRADO DE LA CAJA GENERAL", referencia: "ME-3", fila: 5 }
  ];
  STATE.retVisaDetalle = [{ fecha: "2026-05-04", bruto: 1000.00, retenciones: -50.00, neto: 950.00 }];
  STATE.saldoCajaGeneral = { inicial: 0, final: 550.00, fechaInicial: "2026-05-01", fechaFinal: "2026-05-31" };
  STATE.results = { paso0: [], paso1: [], paso2: [], paso3: [] };
  const d = desgloseSaldoCaja();
  const p = pistasResiduo();
  cerca(p.total, d.resto, "el cuadro suma el residuo, no un número aparte");
  const d4 = p.dias.filter(function(x){ return x.fecha === "2026-05-04"; })[0];
  cerca(d4.sinExplicar, 50.00, "el día normal deja solo la retención");
  cerca(d4.retencion, 50.00, "y al lado se ve la retención del informe para compararla");
  // El hueco de 200 del día 5 no es residuo: es una venta que entró y no salió, con su propio renglón.
  eq(p.dias.filter(function(x){ return x.fecha === "2026-05-05"; }).length, 0);
  eq(p.dias[0].fecha, "2026-05-06", "el mayor va primero");
  cerca(p.dias[0].sinExplicar, 300.00, "el ajuste que no es venta ni depósito");
  eq(p.dias.length, 2);
  // El ajuste, que no es venta ni depósito, se lista aparte para poder ir a buscarlo.
  eq(p.otros.length, 1);
  cerca(p.otros[0].monto, 300.00);
  const h = desgloseSaldoCajaHtml();
  if (h.indexOf("Dónde buscar") < 0) throw new Error("el cuadro tiene que salir en el reporte");
  if (h.indexOf("AJUSTA SALDO ERRADO") < 0) throw new Error("y listar el asiento que no es venta ni depósito");
});

test("el descargo del mes anterior no aparece como un hueco del día: se empareja con la apertura", () => {
  STATE.decisiones = {}; STATE.estados = null; STATE.chequesDetalle = null; STATE.retVisaDetalle = null;
  STATE.transitoPrevio = [{ fecha: "2026-04-28", banco: "STG", monto: 500.00, concepto: "deposito en transito", sentido: "credito" }];
  STATE.diarioCaja = [
    { fecha: "2026-05-04", debito: 0, credito: 500.00, descripcion: "deposito St georges 28/4", referencia: "ME-1", fila: 1 }
  ];
  STATE.saldoCajaGeneral = { inicial: 500.00, final: 0, fechaInicial: "2026-05-01", fechaFinal: "2026-05-31" };
  STATE.results = { paso0: [], paso1: [{ clase:"informativo", concepto:"Descargo de tránsito", banco:"STG", fecha:"2026-05-04",
    monto:500.00, texto:"x", partidas:[{banco:"STG", fecha:"2026-04-28", monto:500.00, concepto:"deposito en transito"}],
    lineas:[{fecha:"2026-05-04", monto:500.00, descripcion:"deposito St georges 28/4"}] }], paso2: [], paso3: [] };
  const p = pistasResiduo();
  eq(p.dias.length, 0, "el día del descargo no queda con un hueco");
  cerca(p.descargos, 500.00);
  cerca(p.total, desgloseSaldoCaja().resto);
});

test("las partidas acreditadas que se reingresaron en el cierre anterior cuentan como dentro de Caja General", () => {
  // El resumen de enero de 2026 se bajo con 15 partidas "credito ya hecho" (4,105.39). Despues, en enero, se
  // registro el reingreso (ME-1853 y ME-1854) y Caja General abrio febrero con el total del resumen: 6,755.43.
  // El Paso 0 acusaba 4,105.39 "de mas" cada vez que se ejecutaba un paso, aunque la cuenta estaba bien.
  const tr = [
    { fecha: "2025-12-22", banco: "Banistmo", monto: 2644.19, concepto: "cheque en transito", creditoCG: "pendiente" },
    { fecha: "2026-01-28", banco: "STG", monto: 405.00, concepto: "DEPOSITO BRINKS DEL 28/01/2026", creditoCG: "hecho" },
    { fecha: "2026-01-30", banco: "Banistmo", monto: 230.31, concepto: "DEPOSITO POR TARJETA VISA BANISTMO", creditoCG: "hecho" }
  ];
  corregirAcreditadasReingresadas(tr, { inicial: 3279.50, fechaInicial: "2026-02-01" }, []);
  eq(tr[1].creditoCG, "pendiente", "reingresada: vuelve a estar dentro");
  eq(tr[2].reingresada, true);
  cerca(tr.reingresadas.total, 635.31);
  eq(cuadreSaldoInicialPaso0(tr, { inicial: 3279.50, fechaInicial: "2026-02-01" }, []).ok, true, "la apertura cuadra");

  // Si la cuenta abre solo con las pendientes, el credito si se hizo: no se toca nada.
  const tr2 = tr.map(function(x, i){ return Object.assign({}, x, { creditoCG: i ? "hecho" : "pendiente", reingresada: undefined }); });
  corregirAcreditadasReingresadas(tr2, { inicial: 2644.19, fechaInicial: "2026-02-01" }, []);
  eq(tr2[1].creditoCG, "hecho");
  eq(tr2.reingresadas, undefined);
  // Y si la apertura no es ninguna de las dos cosas, tampoco: el aviso tiene que salir.
  const tr3 = tr.map(function(x, i){ return Object.assign({}, x, { creditoCG: i ? "hecho" : "pendiente" }); });
  corregirAcreditadasReingresadas(tr3, { inicial: 5000, fechaInicial: "2026-02-01" }, []);
  eq(tr3[1].creditoCG, "hecho");
});

test("el resumen no lleva el deposito consolidado y ademas sus partes", () => {
  // Enero de 2026: el Paso 2 dejo en transito los 590.02 del 30-ene (VISA + CLAVE en un solo asiento) y el
  // Paso 3 las mismas VISA 230.31 y CLAVE 359.71 sueltas. El resumen las llevo las tres.
  STATE.results = {
    paso2: [{ fecha: "2026-01-30", banco: "Banistmo", monto: 590.02, clase: "en_transito", motivo: "depósito consolidado — aún no compensa",
              concepto: "DEPOSITO POR TARJETA VISA BANISTMO DEL 30/01/2026", partes: [{ metodo: "VISA", monto: 230.31 }, { metodo: "CLAVE", monto: 359.71 }] }],
    paso3: [{ fecha: "2026-01-30", banco: "Banistmo", monto: 230.31, clase: "en_transito", motivo: "depósito de fin de mes", concepto: "DEPOSITO POR TARJETA VISA BANISTMO DEL 30/01/2026" },
            { fecha: "2026-01-30", banco: "Banistmo", monto: 359.71, clase: "en_transito", motivo: "depósito de fin de mes", concepto: "DEPOSITO POR TARJETA CLAVE BANISTMO DEL 30/01/2026" }]
  };
  const tr = recolectarEnTransito();
  eq(tr.length, 1, "una sola partida");
  cerca(tr[0].monto, 590.02);
  STATE.results = {};
});

test("el Paso 0 cuenta una sola vez el consolidado que el resumen viejo trae junto con sus partes", () => {
  const tr = [
    { fecha: "2025-12-22", banco: "Banistmo", monto: 435.71, concepto: "cheque en transito", creditoCG: "pendiente" },
    { fecha: "2026-01-30", banco: "Banistmo", monto: 590.02, concepto: "DEPOSITO POR TARJETA VISA BANISTMO DEL 30/01/2026", comprobante: "ME-00000001853", creditoCG: "pendiente" },
    { fecha: "2026-01-30", banco: "Banistmo", monto: 230.31, concepto: "DEPOSITO POR TARJETA VISA BANISTMO DEL 30/01/2026", creditoCG: "pendiente" },
    { fecha: "2026-01-30", banco: "Banistmo", monto: 359.71, concepto: "DEPOSITO POR TARJETA CLAVE BANISTMO DEL 30/01/2026", creditoCG: "pendiente" }
  ];
  quitarConsolidadosDuplicados(tr);
  eq(tr.length, 3, "sale el consolidado");
  eq(tr.duplicados.length, 1);
  cerca(tr.duplicados[0].monto, 590.02);
  // El reingreso registrado por el doble aparece en el cuadre de apertura como lo que es.
  const h = paso0(tr, [], [], null, 7, 0.01);
  if (!h.some(function(x){ return x.concepto === "Partida contada dos veces en el resumen"; })) throw new Error("falta el aviso");

  // Dos partidas distintas del mismo dia que no suman otra: no se toca nada.
  const tr2 = [
    { fecha: "2026-01-30", banco: "STG", monto: 100.00, concepto: "A" },
    { fecha: "2026-01-30", banco: "STG", monto: 40.00, concepto: "B" },
    { fecha: "2026-01-30", banco: "STG", monto: 50.00, concepto: "C" }
  ];
  quitarConsolidadosDuplicados(tr2);
  eq(tr2.length, 3);
});

test("un descargo que ya esta en Caja General no se vuelve a pedir aunque no nombre banco", () => {
  // 02-feb-2026: Caja General tiene "Descargo de partidas que venian en transito..." por 246.20 (la CLAVE STG
  // del 31-ene) y el navegador de St. Georges no trae su debito. El panel lo seguia pidiendo.
  STATE.results = { paso0: [
    { fecha: "2026-02-02", banco: "STG", monto: 246.20, clase: "en_transito", motivo: "compensó — venía del mes anterior", concepto: "CLAVE STG 31/01" },
    { fecha: "2026-02-02", banco: "STG", monto: 405.00, clase: "en_transito", motivo: "compensó — venía del mes anterior", concepto: "BRINKS 28/01" }
  ] };
  STATE.diarioCaja = [{ fecha: "2026-02-02", debito: 0, credito: 246.20, referencia: "ME-00000001855",
    descripcion: "Descargo de partidas que venían en tránsito del mes anterior y ya compensaron en el banco" }];
  const p = partidasApertura();
  eq(p.length, 1, "solo falta el de 405.00");
  cerca(p[0].monto, 405.00);
  STATE.results = {}; STATE.diarioCaja = null;
});

test("el .xls del navegador contable (una pagina web) se lee tal cual viene", () => {
  // El sistema exporta el navegador como HTML con extension .xls, sin charset y con los acentos en
  // Windows-1252. Antes la app lo rechazaba como "archivo equivocado".
  const html = "\n\n\t<table><tr><td colspan='12'><strong>Balance Inicial (2026-01-01):</strong></td><td>-B/ 2,469.06</td></tr>" +
    "<tr><td></td><td>Account</td><td>Fecha</td><td>Referencia</td><td>Ref. Sec</td><td>Fuente</td><td>Descripción</td><td>Guardado Por</td>" +
    "<td>Centro de Costos</td><td>OF</td><td>Contenedor</td><td>Acreedor</td><td>Proveedor</td><td>Débito</td><td>Crédito</td></tr>" +
    "<tr><td></td><td>[1.1.8] Caja General</td><td>2026-01-30</td><td>ME-00000001853</td><td></td><td>MAN-ENTRY</td><td>DEPOSITO BRINKS DEL 30/01/2026</td>" +
    "<td>ARELYS SALDAÑA</td><td></td><td></td><td></td><td></td><td></td><td>B/ 0.00</td><td>B/ 751.00</td></tr></table>";
  const bytes = Uint8Array.from(Array.from(html).map(function(c){ return c.charCodeAt(0); }));   // latin-1, como viene
  eq(esLibroHtml(bytes), true);
  const wb = leerLibro(bytes);
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
  eq(identificarArchivo(rows), "diarioCaja");
  eq(validarArchivoParaCasilla("diarioCaja", rows), null, "entra en su casilla");
  const d = parseDiario(rows, "Caja General");
  eq(d.length, 1);
  cerca(d[0].credito, 751.00);
  // Un .xlsx de verdad sigue por el camino de siempre.
  eq(esLibroHtml(Uint8Array.from([0x50, 0x4B, 3, 4])), false);
});

test("el cuadre de apertura dice cuándo la diferencia es lo que ya se había acreditado (febrero 2026)", () => {
  // Caso real: el resumen de enero trae 18 partidas por 6,755.43, de las cuales 15 (B/ 4,105.39) ya tenían su
  // crédito en Caja General. La cuenta abrió febrero con el total del resumen en vez de con los 2,650.04
  // que seguían adentro.
  const transito = [
    { fecha: "2025-12-22", banco: "Banistmo", monto: 435.71, concepto: "cheque en transito", sentido: "credito", creditoCG: "pendiente" },
    { fecha: "2025-12-22", banco: "Banistmo", monto: 2208.48, concepto: "cheque en transito", sentido: "credito", creditoCG: "pendiente" },
    { fecha: "2025-12-06", banco: "STG", monto: 5.85, concepto: "deposito en transito", sentido: "credito", creditoCG: "pendiente" },
    { fecha: "2026-01-28", banco: "STG", monto: 405.00, concepto: "DEPOSITO BRINKS DEL 28/01/2026", sentido: "credito", creditoCG: "hecho" },
    { fecha: "2026-01-31", banco: "Banistmo", monto: 3700.39, concepto: "Cheque (detalle individual)", sentido: "credito", creditoCG: "hecho" }
  ];
  const saldo = { inicial: 6755.43, final: 0, fechaInicial: "2026-02-01", fechaFinal: "2026-02-28" };
  const c = cuadreSaldoInicialPaso0(transito, saldo, []);
  eq(c.ok, false);
  cerca(c.total, 2650.04, "solo lo que sigue dentro de la cuenta");
  cerca(c.totalAcreditadas, 4105.39);
  eq(c.nAcreditadas, 2);
  eq(c.esResumenCompleto, true, "la apertura es el resumen completo");
  const h = cuadreSaldoIniHtml(c);
  if (h.indexOf("La diferencia es exactamente eso") < 0) throw new Error("tiene que decirlo: " + h.slice(0, 400));
  if (h.indexOf("2,650.04") < 0) throw new Error("y decir en cuánto debió cerrar el mes pasado");
  // Con la apertura correcta, cuadra.
  const c2 = cuadreSaldoInicialPaso0(transito, { inicial: 2650.04, fechaInicial: "2026-02-01" }, []);
  eq(c2.ok, true);
});

test("el efectivo asentado en una linea se parte: ventanilla suelta + camion en un deposito mixto", () => {
  // 12-mar-2026: el asiento junta el camion y la ventanilla del dia en un solo credito de 25.28 (25.00 del
  // Brinks + 0.28 de ventanilla); antes venian en dos lineas. El banco los acredito separados el 16: los
  // 0.28 como linea suelta y los 25.00 dentro del ACH de 5,025.00, cuyo resto son los 5,000.00 del
  // prestamo interno que solo esta en el diario del banco. Buscando el total tal cual, ninguna de las dos
  // partes aparecia y los 25.28 salian como diferencia teniendolas las dos en el estado.
  const cg = [{ fecha: "2026-03-12", debito: 0, credito: 25.28, descripcion: "DEPOSITO BRINKS DEL 12/03/2026", referencia: "ME-00000001886", fila: 7 }];
  const est = function(){ return [
    { fecha: "2026-03-16", descripcion: "Descripción", debito: 0, credito: 0.28, fila: 3 },
    { fecha: "2026-03-16", descripcion: "Ach De Brinks Panama, S.A. - D08563bsafe 130326 David", debito: 0, credito: 5025.00, fila: 4 }
  ]; };
  const diarioStg = [{ fecha: "2026-03-16", debito: 5000.00, credito: 0, descripcion: "dueños/préstamo interno - caja", referencia: "PDN-000000050", fila: 11 }];
  const dec = function(){ STATE.decisiones = { efectivo: { firmaCaja: firmaDiario(cg), banco: "STG", filas: { 7: true } } }; };
  dec();
  const h = paso2(cg, [], est(), null, null, null, 7, 0.01, null, null, { STG: diarioStg });
  eq(contarRojas(h), 0, "el efectivo compensó partido en dos");
  const inf = h.filter(function(x){ return x.clase === "informativo" && /partido/.test(x.motivo || ""); });
  eq(inf.length, 1, "y se informa cómo compensó");
  if (inf[0].texto.indexOf("0.28") < 0 || inf[0].texto.indexOf("25.00") < 0) {
    throw new Error("tiene que nombrar las dos partes: " + inf[0].texto);
  }
  // Sin el navegador del banco no hay con que explicar los 5,000.00, y ahi si es una diferencia.
  dec();
  eq(contarRojas(paso2(cg, [], est(), null, null, null, 7, 0.01, null, null)), 1,
     "sin el diario del banco el resto del depósito no se explica");
});

test("el camion de dos dias en un solo ACH, y cada ventanilla en su dia", () => {
  // 16 y 17-mar-2026: 41.56 y 44.29, cada uno en una sola linea. El banco acredito las ventanillas el 18
  // (1.56 y 4.29) y los dos Brinks de 40.00 juntos, como un ACH de 80.00 el 19. Ademas de cuadrar, cada
  // ventanilla tiene que quedar en SU dia: con la asignacion cruzada el total da igual, pero el hallazgo
  // diria 37.27 y 42.73 del camion, importes que nunca existieron.
  const cg = [
    { fecha: "2026-03-16", debito: 0, credito: 41.56, descripcion: "DEPOSITO BRINKS DEL 16/03/2026", referencia: "ME-00000001890", fila: 8 },
    { fecha: "2026-03-17", debito: 0, credito: 44.29, descripcion: "DEPOSITO BRINKS DEL 17/03/2026", referencia: "ME-00000001891", fila: 9 }
  ];
  const est = [
    { fecha: "2026-03-18", descripcion: "Descripción", debito: 0, credito: 1.56, fila: 5 },
    { fecha: "2026-03-18", descripcion: "Descripción", debito: 0, credito: 4.29, fila: 6 },
    { fecha: "2026-03-19", descripcion: "Ach De Brinks Panama, S.A. - D08563bsafe 180326 David", debito: 0, credito: 80.00, fila: 7 }
  ];
  STATE.decisiones = { efectivo: { firmaCaja: firmaDiario(cg), banco: "STG", filas: { 8: true, 9: true } } };
  const h = paso2(cg, [], est, null, null, null, 7, 0.01, null, null, { STG: [] });
  eq(contarRojas(h), 0, "los dos días compensaron en el mismo ACH");
  const inf = h.filter(function(x){ return x.clase === "informativo" && /partido/.test(x.motivo || ""); });
  eq(inf.length, 2);
  const d16 = inf.filter(function(x){ return x.fecha === "2026-03-16"; })[0];
  const d17 = inf.filter(function(x){ return x.fecha === "2026-03-17"; })[0];
  if (d16.texto.indexOf("1.56") < 0 || d16.texto.indexOf("40.00") < 0) {
    throw new Error("el 16 lleva su ventanilla de 1.56 y 40.00 del camión: " + d16.texto);
  }
  if (d17.texto.indexOf("4.29") < 0 || d17.texto.indexOf("40.00") < 0) {
    throw new Error("el 17 lleva su ventanilla de 4.29 y 40.00 del camión: " + d17.texto);
  }
});

test("una remision paga el mismo metodo de dos dias seguidos", () => {
  // 15 y 16-mar-2026: los asientos de 189.06 y 394.95 dicen VISA pero traen VISA + CLAVE. Las VISA
  // compensan sueltas (90.25 el 16, 251.78 el 17) y las CLAVE van JUNTAS en una sola remision:
  // 98.81 + 143.17 = 241.98 el 17. Buscando cada parte por su cuenta no aparecia ninguna CLAVE, el
  // desglose se revertia entero y los dos asientos salian como diferencia con su plata en el banco.
  const cg = [
    { fecha: "2026-03-15", debito: 0, credito: 189.06, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 15/03/2026", referencia: "ME-00000001889", fila: 2 },
    { fecha: "2026-03-16", debito: 0, credito: 394.95, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 16/03/2026", referencia: "ME-00000001890", fila: 3 }
  ];
  const reporte = [
    { fecha: "2026-03-15", banco: "Banistmo", metodo: "VISA", monto: 90.25, cajera: "A" },
    { fecha: "2026-03-15", banco: "Banistmo", metodo: "CLAVE", monto: 98.81, cajera: "A" },
    { fecha: "2026-03-16", banco: "Banistmo", metodo: "VISA", monto: 251.78, cajera: "A" },
    { fecha: "2026-03-16", banco: "Banistmo", metodo: "CLAVE", monto: 143.17, cajera: "A" }
  ];
  const est = [
    { fecha: "2026-03-16", descripcion: "CR REMISION - V/MC PAGO DE FACTURACION//01866314", debito: 0, credito: 90.25, fila: 2 },
    { fecha: "2026-03-17", descripcion: "CR REMISION - V/MC PAGO DE FACTURACION//01866314", debito: 0, credito: 251.78, fila: 3 },
    { fecha: "2026-03-17", descripcion: "CR REMISION - CLAVE PAGO DE FACTURACION//01866314", debito: 0, credito: 241.98, fila: 4 }
  ];
  STATE.decisiones = {};
  const h = paso2(cg, est, [], null, null, null, 7, 0.01, reporte, null);
  eq(contarRojas(h), 0, "los dos asientos compensaron");
  eq(h.filter(esEnTransito).length, 0, "y no queda nada en tránsito");
  // La remision agrupada se consume UNA sola vez: no puede pagar los dos dias por separado.
  eq(est.filter(function(x){ return x.credito === 241.98; }).length, 1);
});

test("un asiento acumula el metodo de todo el mes aunque su texto no declare el rango", () => {
  // 31-mar-2026: "DEPOSITOS POR YAPPY 404.49" junta los siete depositos que el banco fue acreditando del
  // 19 al 29. Como el texto no dice "DEL 1 AL 31", conciliarAcumuladoPeriodo no lo ve, y siete lineas
  // exceden el tope de cinco del emparejamiento normal: los seis creditos que no cuadraban salian como
  // "no aparece registrado en el diario" teniendo su asiento.
  const nav = [{ fecha: "2026-03-31", debito: 404.49, credito: 0, descripcion: "DEPOSITOS POR YAPPY 404.49", referencia: "ME-00000001906", fila: 1 }];
  const est = [
    { fecha: "2026-03-19", descripcion: "DEPOSITO YAPPY - POS PE (3 TRANSACCIONES)", debito: 0, credito: 89.83, fila: 2 },
    { fecha: "2026-03-20", descripcion: "DEPOSITO YAPPY - POS PE (2 TRANSACCIONES)", debito: 0, credito: 24.59, fila: 3 },
    { fecha: "2026-03-21", descripcion: "DEPOSITO YAPPY - POS PE (1 TRANSACCIONES)", debito: 0, credito: 21.39, fila: 4 },
    { fecha: "2026-03-26", descripcion: "DEPOSITO YAPPY - POS PE (3 TRANSACCIONES)", debito: 0, credito: 34.82, fila: 5 },
    { fecha: "2026-03-27", descripcion: "DEPOSITO YAPPY - POS PE (1 TRANSACCIONES)", debito: 0, credito: 10.69, fila: 6 },
    { fecha: "2026-03-28", descripcion: "DEPOSITO", debito: 0, credito: 157.94, fila: 7 },
    { fecha: "2026-03-29", descripcion: "DEPOSITO YAPPY - POS PE (3 TRANSACCIONES)", debito: 0, credito: 65.23, fila: 8 }
  ];
  const c = conciliarBancoEstado(nav, est.map(function(x){ return Object.assign({}, x); }), 7, 0.01, null);
  eq(c.faltanEnDiario.length, 0, "los siete créditos cuadran contra el asiento acumulado");
  eq(c.faltanEnBanco.length, 0, "y el asiento no queda en tránsito");
  eq(c.bloques.length, 1, "cuadró como bloque");
  eq(c.bloques[0].creditos.length, 7);
  cerca(c.bloques[0].total, 404.49);
});

test("el banco reagrupa: el mismo total repartido de otra forma cuadra como bloque", () => {
  // 30-mar-2026: las tarjetas del 27 y 28 (VISA 546.65 + 739.62 = 1,286.27) entraron como DOS remisiones
  // de 824.01 + 462.26, el mismo total repartido distinto. Ninguna linea coincide con ninguna, asi que las
  // remisiones salian como diferencia Y los asientos inflaban el transito. Lo mismo con la CLAVE.
  const nav = [
    { fecha: "2026-03-27", debito: 546.65, credito: 0, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 27/03/2026", referencia: "ME-1903", fila: 1 },
    { fecha: "2026-03-28", debito: 739.62, credito: 0, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 28/03/2026", referencia: "ME-1904", fila: 2 },
    { fecha: "2026-03-27", debito: 100.47, credito: 0, descripcion: "DEPOSITO POR TARJETA CLAVE BANISTMO DEL 27/03/2026", referencia: "ME-1903", fila: 3 },
    { fecha: "2026-03-28", debito: 1008.37, credito: 0, descripcion: "DEPOSITO POR TARJETA CLAVE BANISTMO DEL 28/03/2026", referencia: "ME-1904", fila: 4 }
  ];
  const est = [
    { fecha: "2026-03-30", descripcion: "CR REMISION - V/MC PAGO DE FACTURACION//01866314", debito: 0, credito: 824.01, fila: 2 },
    { fecha: "2026-03-30", descripcion: "CR REMISION - V/MC PAGO DE FACTURACION//01866314", debito: 0, credito: 462.26, fila: 3 },
    { fecha: "2026-03-30", descripcion: "CR REMISION - CLAVE PAGO DE FACTURACION//01866314", debito: 0, credito: 318.92, fila: 4 },
    { fecha: "2026-03-30", descripcion: "CR REMISION - CLAVE PAGO DE FACTURACION//01866314", debito: 0, credito: 789.92, fila: 5 }
  ];
  const c = conciliarBancoEstado(nav, est, 7, 0.01, null);
  eq(c.faltanEnDiario.length, 0, "las cuatro remisiones cuadran");
  eq(c.faltanEnBanco.length, 0, "y los cuatro asientos no quedan en tránsito");
  eq(c.bloques.length, 2, "un bloque por método: V/MC y CLAVE");
  // Y no se mezclan los metodos: cada bloque suma lo suyo.
  const totales = c.bloques.map(function(b){ return Math.round(b.total*100)/100; }).sort();
  cerca(totales[0], 1108.84, "el bloque de CLAVE");
  cerca(totales[1], 1286.27, "el bloque de V/MC");
});

test("un deposito que no esta en ningun archivo sigue saliendo como diferencia", () => {
  // Los 270.30 y 328.16 que entraron a Banistmo el 11-mar-2026 no estan en el informe de cajeras, ni en
  // Caja General, ni en el diario del banco, ni en el desglose de cheques. El diario de ese dia solo tiene
  // pagos, asi que no hay con que armar su total y tienen que seguir apareciendo: es plata que entro al
  // banco y nadie registro.
  const nav = [
    { fecha: "2026-03-11", debito: 0, credito: 2000.00, descripcion: "SON IMPORT, S.A. - Pago", referencia: "PAY0004267", fila: 1 },
    { fecha: "2026-03-11", debito: 0, credito: 2443.25, descripcion: "PRIMERA QUINCENA DE MARZO", referencia: "ME-1897", fila: 2 }
  ];
  const est = [
    { fecha: "2026-03-11", descripcion: "DEPOSITO", debito: 0, credito: 270.30, fila: 2 },
    { fecha: "2026-03-11", descripcion: "DEPOSITO", debito: 0, credito: 328.16, fila: 3 }
  ];
  const c = conciliarBancoEstado(nav, est, 7, 0.01, null);
  eq(c.faltanEnDiario.length, 2, "los dos depósitos siguen sin registrar");
  eq(c.bloques.length, 0, "y no se cierra ningún bloque");
});

test("con dos formas de llegar al mismo total, el bloque no se da por cuadrado", () => {
  // El resguardo del cotejo por bloques: elegir una de dos combinaciones posibles seria adivinar, y
  // adivinar aca mueve plata de lugar. Los creditos suman 300.00 y el diario puede armarlo de dos maneras
  // (150+150 o 100+200), asi que se deja como diferencia.
  const nav = [
    { fecha: "2026-03-10", debito: 150.00, credito: 0, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 10/03/2026", referencia: "ME-1", fila: 1 },
    { fecha: "2026-03-10", debito: 150.00, credito: 0, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 10/03/2026", referencia: "ME-2", fila: 2 },
    { fecha: "2026-03-11", debito: 100.00, credito: 0, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 11/03/2026", referencia: "ME-3", fila: 3 },
    { fecha: "2026-03-11", debito: 200.00, credito: 0, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 11/03/2026", referencia: "ME-4", fila: 4 }
  ];
  const est = [
    { fecha: "2026-03-12", descripcion: "CR REMISION - V/MC PAGO DE FACTURACION", debito: 0, credito: 130.00, fila: 2 },
    { fecha: "2026-03-12", descripcion: "CR REMISION - V/MC PAGO DE FACTURACION", debito: 0, credito: 170.00, fila: 3 }
  ];
  const c = conciliarBancoEstado(nav, est, 7, 0.01, null);
  eq(c.bloques.length, 0, "la combinación es ambigua: no se cierra el bloque");
  eq(c.faltanEnDiario.length, 2, "las dos remisiones quedan como diferencia");
});

test("una partida de fin de mes compensa POR PARTES, cada medio de pago por su cuenta", () => {
  // 27-feb-2026: el deposito de 3,571.60 es CHEQUE 1,463.08 + VISA 1,124.69 + CLAVE 983.83, y el banco
  // acredito cada medio por separado: las dos tarjetas el 2-mar y los cheques repartidos en tres depositos
  // (864.62 el 2, mas 270.30 y 328.16 el 11). Buscando el total no aparecia nunca: la partida viajaba al
  // resumen del mes siguiente habiendo compensado completa, y los dos depositos del 11 salian como plata
  // que nadie registro.
  const partes = [{ metodo: "VISA", monto: 1124.69 }, { metodo: "CLAVE", monto: 983.83 }, { metodo: "CHEQUE", monto: 1463.08 }];
  const tr = [{ fecha: "2026-02-27", banco: "Banistmo", monto: 3571.60, concepto: "Depósito de fin de mes reportado por la cajera", sentido: "credito", partes: partes }];
  const est = function(){ return [
    { fecha: "2026-03-02", descripcion: "CR REMISION - V/MC PAGO DE FACTURACION//01866314", debito: 0, credito: 1124.69, fila: 2 },
    { fecha: "2026-03-02", descripcion: "CR REMISION - CLAVE PAGO DE FACTURACION//01866314", debito: 0, credito: 983.83, fila: 3 },
    { fecha: "2026-03-02", descripcion: "DEPOSITO", debito: 0, credito: 864.62, fila: 4 },
    { fecha: "2026-03-11", descripcion: "DEPOSITO", debito: 0, credito: 270.30, fila: 5 },
    { fecha: "2026-03-11", descripcion: "DEPOSITO", debito: 0, credito: 328.16, fila: 6 }
  ]; };
  const e1 = est();
  const r = consumirTransitoPrevio(tr, { Banistmo: e1, STG: [] }, 0.01);
  eq(r.compensadas.length, 1, "la partida compensó completa, por partes");
  eq(r.pendientes.length, 0);
  eq(r.compensadas[0].porPartes, true);
  // Las cinco lineas quedaron consumidas: ninguna puede volver a usarse en los Pasos 2 y 3.
  eq(e1.filter(function(x){ return x._transitoUsado; }).length, 5, "las cinco líneas del banco quedan apartadas");

  /* Si falta UNA parte, la partida compensa A MEDIAS y viaja solo el resto (Paso C).
     Antes seguia pendiente ENTERA — "media compensacion no es una compensacion"—, pero arrastrar el total
     hace que lo ya acreditado se le vuelva a pedir al banco mes tras mes y descuadra el cierre por esa
     plata: el efectivo del 27-may-2026 (76.50) lo mostro, con 1.50 acreditados el 30-may y 75.00 el 2-jun.
     Las tarjetas SI entraron, asi que se descargan; lo que viaja son los cheques.
     Dentro de una parte sigue siendo todo o nada: la de CHEQUE tiene 864.62 y 270.30 en el banco pero le
     falta 328.16, asi que no se consume ninguna de las dos. */
  const e2 = est().filter(function(x){ return Math.abs(x.credito - 328.16) > 0.01; });
  const r2 = consumirTransitoPrevio(tr.map(function(t){ return Object.assign({}, t); }), { Banistmo: e2, STG: [] }, 0.01);
  eq(r2.pendientes.length, 1, "la partida sigue en el resumen, por el resto");
  eq(r2.pendientes[0].parcial, true, "compensó a medias");
  cerca(r2.pendientes[0].montoCompensado, 2108.52);        // VISA 1,124.69 + CLAVE 983.83
  cerca(r2.pendientes[0].montoPend, 1463.08);              // los cheques, que no entraron
  eq(r2.pendientes[0].partes.length, 1, "al mes siguiente viaja solo el desglose que falta");
  eq(normTxt(r2.pendientes[0].partes[0].metodo), "CHEQUE");
  eq(e2.filter(function(x){ return x._transitoUsado; }).length, 2, "se apartan las dos líneas que sí compensaron");
  // Y las de la parte que no cuadra quedan libres: dentro de una parte es todo o nada.
  eq(e2.filter(function(x){ return x._transitoUsado && x.credito < 900; }).length, 0,
     "ni 864.62 ni 270.30 se consumen a medias");
});

test("un asiento que acumula el mes sin decirlo en su texto tampoco queda en transito", () => {
  // 31-mar-2026: "DEPOSITOS POR YAPPY 404.49" junta los siete depositos que el banco fue acreditando del
  // 19 al 29. El Paso 3 ya lo cuadraba como bloque, pero el Paso 2 lo evalua por su cuenta: no lograba
  // emparejarlo —siete lineas exceden el match directo y el texto no declara el rango— y como es del
  // ultimo dia del mes lo mandaba a transito. El resumen del mes siguiente se llevaba 404.49 que ya
  // habian compensado.
  const cg = [{ fecha: "2026-03-31", debito: 0, credito: 404.49, descripcion: "DEPOSITOS POR YAPPY 404.49", referencia: "ME-00000001906", fila: 9 }];
  const est = [
    { fecha: "2026-03-19", descripcion: "DEPOSITO YAPPY - POS PE (3 TRANSACCIONES)", debito: 0, credito: 89.83, fila: 2 },
    { fecha: "2026-03-20", descripcion: "DEPOSITO YAPPY - POS PE (2 TRANSACCIONES)", debito: 0, credito: 24.59, fila: 3 },
    { fecha: "2026-03-21", descripcion: "DEPOSITO YAPPY - POS PE (1 TRANSACCIONES)", debito: 0, credito: 21.39, fila: 4 },
    { fecha: "2026-03-26", descripcion: "DEPOSITO YAPPY - POS PE (3 TRANSACCIONES)", debito: 0, credito: 34.82, fila: 5 },
    { fecha: "2026-03-27", descripcion: "DEPOSITO YAPPY - POS PE (1 TRANSACCIONES)", debito: 0, credito: 10.69, fila: 6 },
    { fecha: "2026-03-28", descripcion: "DEPOSITO", debito: 0, credito: 157.94, fila: 7 },
    { fecha: "2026-03-29", descripcion: "DEPOSITO YAPPY - POS PE (3 TRANSACCIONES)", debito: 0, credito: 65.23, fila: 8 }
  ];
  STATE.decisiones = {};
  const h = paso2(cg, [], [], est, null, null, 7, 0.01, null, null);
  eq(contarRojas(h), 0, "el asiento acumulado compensó");
  eq(h.filter(esEnTransito).length, 0, "y NO queda en tránsito: ya está en el banco");

  // Con los creditos de UN SOLO dia no se acepta hacia atras: ahi lo normal es que el banco acredite
  // despues del deposito, y darlo por compensado seria aceptar plata acreditada antes de entregarse.
  const est1 = [
    { fecha: "2026-03-30", descripcion: "DEPOSITO", debito: 0, credito: 200.00, fila: 2 },
    { fecha: "2026-03-30", descripcion: "DEPOSITO", debito: 0, credito: 104.49, fila: 3 },
    { fecha: "2026-03-30", descripcion: "DEPOSITO", debito: 0, credito: 100.00, fila: 4 }
  ];
  STATE.decisiones = {};
  const h2 = paso2(cg, [], [], est1, null, null, 7, 0.01, null, null);
  eq(contarRojas(h2) + h2.filter(esEnTransito).length, 1, "con un solo día no se da por compensado");
});

test("el acumulado del mes cuadra aunque el banco lo haya acreditado en nueve dias", () => {
  // 30-abr-2026: "DEPOSITOS POR YAPPY DEL 1 AL 30 DE ABRIL" por 403.33 contra NUEVE depositos del estado.
  // El texto declara el rango pero sin año, asi que rangoDeposito no lo lee y no entra por el acumulado
  // del periodo; quedaba el cotejo por bloques, que probaba hasta 8 lineas. Con nueve se caia justo cuando
  // mas hacia falta, y las ocho que no cuadraban salian como "no aparece registrado en el diario".
  const nav = [{ fecha: "2026-04-30", debito: 403.33, credito: 0, descripcion: "DEPOSITOS POR YAPPY DEL 1 AL 30 DE ABRIL", referencia: "ME-00000001932", fila: 3 }];
  const montos = [[ "2026-04-02", 23.85 ], [ "2026-04-03", 39.27 ], [ "2026-04-08", 70.57 ], [ "2026-04-15", 52.40 ],
                  [ "2026-04-16", 14.00 ], [ "2026-04-18", 21.39 ], [ "2026-04-19", 65.22 ], [ "2026-04-26", 111.65 ],
                  [ "2026-04-28", 4.98 ]];
  const est = montos.map(function(m, i){
    return { fecha: m[0], descripcion: "DEPOSITO YAPPY - POS PE", debito: 0, credito: m[1], fila: i + 2 };
  });
  cerca(Math.round(montos.reduce(function(a, m){ return a + m[1]; }, 0)*100)/100, 403.33, "los nueve suman el asiento");
  const c = conciliarBancoEstado(nav, est, 7, 0.01, null);
  eq(c.faltanEnDiario.length, 0, "los nueve créditos cuadran contra el acumulado");
  eq(c.faltanEnBanco.length, 0);
  eq(c.bloques.length, 1);
  eq(c.bloques[0].creditos.length, 9);
});

// Hallazgo (abril 2026): "DEPOSITO DE VISA 1AL 30 DE ABRIL 2026" por 1,443.41 y "DEPOSITOS POR YAPPY DEL 1
// AL 30 DE ABRIL" por 403.33 no se reconocian como acumulados — el primero por el "1AL" pegado y sin "DEL",
// el segundo porque el texto no trae el año — y cada dia de esos dos metodos salia como diferencia roja.
test("el rango se reconoce con el dia pegado al AL y sin el DEL", () => {
  const r = rangoDeposito("DEPOSITO DE VISA 1AL 30 DE ABRIL 2026");
  if (!r) throw new Error("no reconoció el rango");
  eq(r.ym, "2026-04"); eq(r.diaIni, 1); eq(r.diaFin, 30);
});

test("sin año en el texto, el rango toma el año del asiento", () => {
  const r = rangoDeposito("DEPOSITOS POR YAPPY DEL 1 AL 30 DE ABRIL", "2026-04-30");
  if (!r) throw new Error("no reconoció el rango");
  eq(r.ym, "2026-04"); eq(r.diaIni, 1); eq(r.diaFin, 30);
  // Un acumulado se asienta al CERRAR el rango, nunca antes: si el mes del texto es posterior al del
  // asiento, el rango es del año anterior (el de diciembre se asienta en enero).
  const dic = rangoDeposito("DEPOSITOS POR YAPPY DEL 1 AL 31 DE DICIEMBRE", "2026-01-05");
  eq(dic.ym, "2025-12", "diciembre asentado en enero es del año anterior");
  // Sin fecha de asiento no se inventa el año.
  eq(rangoDeposito("DEPOSITOS POR YAPPY DEL 1 AL 30 DE ABRIL"), null, "sin año y sin asiento, no hay rango");
});

// Hallazgo (abril 2026): el asiento de fin de mes de la VISA de St. Georges no dice a que banco entro
// ("DEPOSITO DE VISA 1AL 30 DE ABRIL 2026"), asi que clasificarBancoPorTexto daba null y la linea se
// descartaba antes de llegar al cotejo. Los cuatro dias de VISA STG salian como diferencias rojas
// (77.01, 611.70, 260.97, 493.73) con el asiento hecho por el total exacto.
test("un acumulado que no dice banco se rutea por monto contra los dias sin asiento propio", () => {
  const reporte = [
    { fecha: "2026-04-09", banco: "STG", metodo: "VISA", monto: 77.01, cajera: "A" },
    { fecha: "2026-04-17", banco: "STG", metodo: "VISA", monto: 611.70, cajera: "A" },
    { fecha: "2026-04-28", banco: "STG", metodo: "VISA", monto: 260.97, cajera: "A" },
    { fecha: "2026-04-30", banco: "STG", metodo: "VISA", monto: 493.73, cajera: "A" },
    // La VISA de Banistmo tiene su asiento diario: el acumulado no puede comersela.
    { fecha: "2026-04-10", banco: "Banistmo", metodo: "VISA", monto: 800.00, cajera: "A" }
  ];
  const cg = [
    { fecha: "2026-04-10", debito: 0, credito: 800.00, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 10/04/2026", referencia: "ME-1", fila: 5 },
    { fecha: "2026-04-30", debito: 0, credito: 1443.41, descripcion: "DEPOSITO DE VISA 1AL 30 DE ABRIL 2026", referencia: "ME-2", fila: 9 }
  ];
  const h = paso1(reporte, cg, null, 0.01, [], "2026-04-01", null);
  eq(contarRojas(h), 0, "el acumulado cubre los cuatro dias de STG");
});

test("el acumulado sin banco no toca un dia que ya tiene su asiento", () => {
  // El acumulado suma justo lo de un dia que YA esta asentado. Tomarlo dejaria el dia sin credito y el
  // acumulado dado por bueno: los dos lados mal. El dia asentado no es candidato, asi que no cuadra.
  const reporte = [{ fecha: "2026-04-10", banco: "Banistmo", metodo: "VISA", monto: 500.00, cajera: "A" }];
  const cg = [
    { fecha: "2026-04-10", debito: 0, credito: 500.00, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 10/04/2026", referencia: "ME-1", fila: 5 },
    { fecha: "2026-04-30", debito: 0, credito: 500.00, descripcion: "DEPOSITO DE VISA 1AL 30 DE ABRIL 2026", referencia: "ME-2", fila: 9 }
  ];
  const h = paso1(reporte, cg, null, 0.01, [], "2026-04-01", null);
  const sinRutear = h.filter(function(x){ return String(x.texto||"").indexOf("no dice a qué banco entró") >= 0; });
  eq(sinRutear.length, 1, "el acumulado queda sin rutear y se avisa");
});

test("con dos formas de llegar al monto, el acumulado sin banco no se adivina", () => {
  // 100 + 200 y 150 + 150 dan los mismos 300: elegir una dejaria dos dias sin credito por decision de la
  // app. Se deja como hallazgo, igual que en el resto de las reglas de combinacion.
  const reporte = [
    { fecha: "2026-04-05", banco: "STG", metodo: "VISA", monto: 100.00, cajera: "A" },
    { fecha: "2026-04-06", banco: "STG", metodo: "VISA", monto: 200.00, cajera: "A" },
    { fecha: "2026-04-07", banco: "STG", metodo: "VISA", monto: 150.00, cajera: "A" },
    { fecha: "2026-04-08", banco: "STG", metodo: "VISA", monto: 150.00, cajera: "A" }
  ];
  const cg = [{ fecha: "2026-04-30", debito: 0, credito: 300.00, descripcion: "DEPOSITO DE VISA 1AL 30 DE ABRIL 2026", referencia: "ME-2", fila: 9 }];
  const h = paso1(reporte, cg, null, 0.01, [], "2026-04-01", null);
  const sinRutear = h.filter(function(x){ return String(x.texto||"").indexOf("no dice a qué banco entró") >= 0; });
  eq(sinRutear.length, 1, "con dos combinaciones posibles no se rutea");
});

// Hallazgo: el Yappy solo entra a Banco General, pero swapDeBanco daba por "registrado en otro banco"
// cada dia de Yappy cuyo Banco General quedaba vacio y Banistmo tenia excedente. Esos dias no contaban
// como cubiertos y el acumulado del mes salia con una diferencia inventada.
test("el Yappy de un dia no se toma por registrado en otro banco", () => {
  const reporte = [
    { fecha: "2026-04-14", banco: "Banco General", metodo: "YAPPY", monto: 52.40, cajera: "A" },
    { fecha: "2026-04-15", banco: "Banco General", metodo: "YAPPY", monto: 14.00, cajera: "A" },
    // Banistmo con excedente el 14: el reporte no lo trae y el diario si.
    { fecha: "2026-04-14", banco: "Banistmo", metodo: "VISA", monto: 100.00, cajera: "A" }
  ];
  const cg = [
    { fecha: "2026-04-14", debito: 0, credito: 900.00, descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 14/04/2026", referencia: "ME-1", fila: 5 },
    { fecha: "2026-04-30", debito: 0, credito: 66.40, descripcion: "DEPOSITOS POR YAPPY DEL 1 AL 30 DE ABRIL", referencia: "ME-2", fila: 9 }
  ];
  const h = paso1(reporte, cg, null, 0.01, [], "2026-04-01", null);
  const acum = h.filter(function(x){ return String(x.texto||"").indexOf("Depósito acumulado YAPPY") >= 0; });
  eq(acum.length, 0, "los dos dias de Yappy cuadran con el acumulado");
});

// Hallazgo (abril 2026): el reporte de cajeras trae 10 dias de Yappy por 612.95 y el asiento acumulado
// registro 403.33. La diferencia (209.62) es real y tiene que salir: el acumulado no puede taparla.
test("el acumulado que no alcanza la suma del reporte sale como diferencia", () => {
  const reporte = [
    { fecha: "2026-04-14", banco: "Banco General", metodo: "YAPPY", monto: 52.40, cajera: "A" },
    { fecha: "2026-04-15", banco: "Banco General", metodo: "YAPPY", monto: 14.00, cajera: "A" }
  ];
  const cg = [{ fecha: "2026-04-30", debito: 0, credito: 50.00, descripcion: "DEPOSITOS POR YAPPY DEL 1 AL 30 DE ABRIL", referencia: "ME-2", fila: 9 }];
  const h = paso1(reporte, cg, null, 0.01, [], "2026-04-01", null);
  const acum = h.filter(function(x){ return String(x.texto||"").indexOf("Depósito acumulado YAPPY") >= 0; });
  eq(acum.length, 1, "la diferencia del acumulado sale");
  cerca(acum[0].monto, 16.40, "el reporte suma 66.40 y el asiento 50.00");
});

// Hallazgo (abril 2026): el Yappy se asienta en UN solo crédito de fin de mes, así que la venta del día no
// tiene su crédito ese día. `ventasSinDeposito` lo denunciaba como "venta que entró y no salió por ningún
// depósito" — ocho veces en abril (111.56 el 25) — y en marzo esas partidas viajaron al resumen del mes
// siguiente con el banco del efectivo (STG) en vez de Banco General, donde no compensan nunca.
function ventasPendientes(h){
  return h.filter(function(x){ return String(x.concepto||"").indexOf("pendiente de identificar") >= 0; });
}
test("el método que un acumulado de fin de mes cubre no es una venta sin depositar", () => {
  const reporte = [
    { fecha: "2026-04-14", banco: "Banco General", metodo: "YAPPY", monto: 52.40, cajera: "A" },
    { fecha: "2026-04-15", banco: "Banco General", metodo: "YAPPY", monto: 14.00, cajera: "A" }
  ];
  const cg = [
    { fecha: "2026-04-14", debito: 52.40, credito: 0, descripcion: "REPORTE DE VENTA DEL 14/04/2026", referencia: "ME-1", fila: 1 },
    { fecha: "2026-04-15", debito: 14.00, credito: 0, descripcion: "REPORTE DE VENTA DEL 15/04/2026", referencia: "ME-2", fila: 2 },
    { fecha: "2026-04-30", debito: 0, credito: 66.40, descripcion: "DEPOSITOS POR YAPPY DEL 1 AL 30 DE ABRIL", referencia: "ME-3", fila: 3 }
  ];
  eq(ventasPendientes(paso1(reporte, cg, null, 0.01, [], "2026-04-01", null)).length, 0,
     "el acumulado cubre esos dos días");
});

test("sin el asiento acumulado, la venta sin depositar SÍ sale", () => {
  // La regla no puede taparlo por ser Yappy: lo tapa el asiento. Si no existe, es plata sin depositar.
  const reporte = [
    { fecha: "2026-04-14", banco: "Banco General", metodo: "YAPPY", monto: 52.40, cajera: "A" },
    { fecha: "2026-04-15", banco: "Banco General", metodo: "YAPPY", monto: 14.00, cajera: "A" }
  ];
  const cg = [
    { fecha: "2026-04-14", debito: 52.40, credito: 0, descripcion: "REPORTE DE VENTA DEL 14/04/2026", referencia: "ME-1", fila: 1 },
    { fecha: "2026-04-15", debito: 14.00, credito: 0, descripcion: "REPORTE DE VENTA DEL 15/04/2026", referencia: "ME-2", fila: 2 }
  ];
  const v = ventasPendientes(paso1(reporte, cg, null, 0.01, [], "2026-04-01", null));
  eq(v.length, 2, "las dos siguen saliendo");
  // Y el banco sale del MÉTODO que falta, no de donde compensó el efectivo: el Yappy va a Banco General.
  eq(v[0].banco, "Banco General", "el banco sale del método del informe");
  eq(v[1].banco, "Banco General");
});

// Hallazgo (abril 2026): un cobro con tarjeta partido entre los dos POS. El informe lo reportó el 28 y la
// contabilidad lo asentó el 29, así que salían dos diferencias de 38.17 que se cancelan. Pero la del 28 cae
// en los últimos días del mes y el Paso 1 la clasifica EN TRÁNSITO, así que colapsarCompensados —que solo
// miraba las de clase "diff"— no las juntaba: una salía roja y la otra viajaba al resumen del mes siguiente.
test("la mitad que quedó como fin de mes se cancela con su diferencia y no viaja al resumen", () => {
  const reporte = [
    { fecha: "2026-04-28", banco: "Banistmo", metodo: "VISA", monto: 38.17, cajera: "A" },
    { fecha: "2026-04-29", banco: "Banistmo", metodo: "VISA", monto: 100.00, cajera: "A" }
  ];
  // El asiento del 29 trae las dos: los 100 del día y los 38.17 del 28.
  const cg = [{ fecha: "2026-04-29", debito: 0, credito: 138.17,
                descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 29/04/2026", referencia: "ME-1", fila: 5 }];
  const h = paso1(reporte, cg, null, 0.01, [], "2026-04-01", null);
  eq(contarRojas(h), 0, "no queda ninguna diferencia");
  eq(h.filter(function(x){ return esEnTransito(x) && Math.abs(x.monto - 38.17) < 0.01; }).length, 0,
     "y la de fin de mes ya no viaja al resumen");
  const av = h.filter(function(x){ return String(x.concepto||"") === "Diferencias que se compensan"; });
  eq(av.length, 1, "queda un solo aviso");
});

test("dos partidas de fin de mes que se cancelan entre sí NO se colapsan", () => {
  // Sin ninguna diferencia real en el grupo no hay error de día que corregir, y colapsarlas las sacaría del
  // resumen del mes siguiente sin motivo.
  const reporte = [
    { fecha: "2026-04-28", banco: "Banistmo", metodo: "VISA", monto: 38.17, cajera: "A" },
    { fecha: "2026-04-29", banco: "Banistmo", metodo: "VISA", monto: 38.17, cajera: "A" }
  ];
  const h = paso1(reporte, [], null, 0.01, [], "2026-04-01", null);
  eq(h.filter(esEnTransito).length, 2, "las dos siguen en tránsito");
  eq(h.filter(function(x){ return String(x.concepto||"") === "Diferencias que se compensan"; }).length, 0);
});

// Hallazgo (abril 2026): el asiento describe el PROBLEMA y no el método ("DEPOSITO BANISTMO SE LE DESCONTO
// AL CLIENTE 38.17 EL DIA 28/4 EN ST GEORGES, BANISTMO NO REFLEJA BAUCHER..."), así que
// compatibleConRemision le prohibía tomar su propia remisión CLAVE — la misma fecha y el mismo importe.
test("un asiento que no nombra el método toma su remisión del mismo día", () => {
  const nav = [{ fecha: "2026-04-29", debito: 38.17, credito: 0, referencia: "ME-1", fila: 1,
                 descripcion: "DEPOSITO BANISTMO SE LE DESCONTO AL CLIENTE 38.17 EL DIA 28/4 EN ST GEORGES" }];
  const est = [{ fecha: "2026-04-29", debito: 0, credito: 38.17, fila: 2,
                 descripcion: "CR REMISION - CLAVE PAGO DE FACTURACION//01866314" }];
  const c = conciliarBancoEstado(nav, est, 7, 0.01, null);
  eq(c.faltanEnBanco.length, 0, "el asiento compensa");
  eq(c.faltanEnDiario.length, 0, "y la línea del estado queda registrada");
});

test("con dos líneas posibles del mismo importe, el asiento sin método no se adivina", () => {
  const nav = [{ fecha: "2026-04-29", debito: 38.17, credito: 0, referencia: "ME-1", fila: 1,
                 descripcion: "DEPOSITO BANISTMO SE LE DESCONTO AL CLIENTE 38.17 EL DIA 28/4" }];
  const est = [
    { fecha: "2026-04-29", debito: 0, credito: 38.17, fila: 2, descripcion: "CR REMISION - CLAVE PAGO DE FACTURACION//01" },
    { fecha: "2026-04-29", debito: 0, credito: 38.17, fila: 3, descripcion: "CR REMISION - CLAVE PAGO DE FACTURACION//02" }
  ];
  const c = conciliarBancoEstado(nav, est, 7, 0.01, null);
  eq(c.faltanEnBanco.length, 1, "no se elige ninguna");
  eq(c.faltanEnDiario.length, 2);
});

test("un asiento que SÍ nombra su método sigue sin poder tomar una remisión de otro", () => {
  // El resguardo de siempre: el efectivo no se come la remisión de una venta con tarjeta.
  const nav = [{ fecha: "2026-04-29", debito: 38.17, credito: 0, referencia: "ME-1", fila: 1,
                 descripcion: "DEPOSITO BRINKS DEL 29/04/2026" }];
  const est = [{ fecha: "2026-04-29", debito: 0, credito: 38.17, fila: 2,
                 descripcion: "CR REMISION - V/MC PAGO DE FACTURACION" }];
  const c = conciliarBancoEstado(nav, est, 7, 0.01, null);
  eq(c.faltanEnBanco.length, 1, "el efectivo no toma la remisión de tarjeta");
  eq(c.faltanEnDiario.length, 1);
});

// Hallazgo (marzo 2026): el asiento del Yappy del mes se digitó "DEPOSITOS POR YAPPY 404.49" — sin declarar
// "DEL 1 AL 31" —, así que el mecanismo de acumulados no lo veía y sus seis días salían como ventas sin
// depositar. Su plata YA había compensado: el estado de Banco General de marzo trae los seis depósitos.
test("un acumulado que no declara el rango igual cubre los días de su método", () => {
  const reporte = [
    { fecha: "2026-03-18", banco: "Banco General", metodo: "YAPPY", monto: 89.83, cajera: "A" },
    { fecha: "2026-03-19", banco: "Banco General", metodo: "YAPPY", monto: 24.59, cajera: "A" }
  ];
  const cg = [
    { fecha: "2026-03-18", debito: 89.83, credito: 0, descripcion: "REPORTE DE VENTA DEL 18/03/2026", referencia: "ME-1", fila: 1 },
    { fecha: "2026-03-19", debito: 24.59, credito: 0, descripcion: "REPORTE DE VENTA DEL 19/03/2026", referencia: "ME-2", fila: 2 },
    // Sin rango en el texto, y por MÁS de la suma: el de marzo traía además un depósito que no era Yappy.
    { fecha: "2026-03-31", debito: 0, credito: 404.49, descripcion: "DEPOSITOS POR YAPPY 404.49", referencia: "ME-3", fila: 3 }
  ];
  eq(ventasPendientes(paso1(reporte, cg, null, 0.01, [], "2026-03-01", null)).length, 0,
     "el asiento del cierre los cubre");
});

test("un acumulado sin rango que NO alcanza no cubre nada", () => {
  const reporte = [
    { fecha: "2026-03-18", banco: "Banco General", metodo: "YAPPY", monto: 89.83, cajera: "A" },
    { fecha: "2026-03-19", banco: "Banco General", metodo: "YAPPY", monto: 24.59, cajera: "A" }
  ];
  const cg = [
    { fecha: "2026-03-18", debito: 89.83, credito: 0, descripcion: "REPORTE DE VENTA DEL 18/03/2026", referencia: "ME-1", fila: 1 },
    { fecha: "2026-03-19", debito: 24.59, credito: 0, descripcion: "REPORTE DE VENTA DEL 19/03/2026", referencia: "ME-2", fila: 2 },
    { fecha: "2026-03-31", debito: 0, credito: 50.00, descripcion: "DEPOSITOS POR YAPPY 50.00", referencia: "ME-3", fila: 3 }
  ];
  eq(ventasPendientes(paso1(reporte, cg, null, 0.01, [], "2026-03-01", null)).length, 2,
     "con 50.00 no se cubren 114.42: las dos siguen saliendo");
});

// Hallazgo (abril 2026): el informe trae 612.95 de Yappy y el asiento acumulado 403.33, así que el acumulado
// salía con una diferencia de 209.62. Pero el asiento cuadra al centavo con los NUEVE depósitos que el banco
// acreditó: los 209.62 son el Yappy del 30-abr, que compensa en mayo. No es una diferencia, es tránsito.
test("la cola del rango que el banco aún no acreditó queda en tránsito, no como diferencia", () => {
  const reporte = [
    { fecha: "2026-04-14", banco: "Banco General", metodo: "YAPPY", monto: 52.40, cajera: "A" },
    { fecha: "2026-04-15", banco: "Banco General", metodo: "YAPPY", monto: 14.00, cajera: "A" },
    { fecha: "2026-04-30", banco: "Banco General", metodo: "YAPPY", monto: 209.62, cajera: "A" }
  ];
  const cg = [{ fecha: "2026-04-30", debito: 0, credito: 66.40,
                descripcion: "DEPOSITOS POR YAPPY DEL 1 AL 30 DE ABRIL", referencia: "ME-1", fila: 3 }];
  const h = paso1(reporte, cg, null, 0.01, [], "2026-04-01", null);
  const acum = h.filter(function(x){ return String(x.texto||"").indexOf("Depósito acumulado YAPPY") >= 0; });
  eq(acum.length, 0, "el acumulado no sale como diferencia");
  const t = h.filter(function(x){ return esEnTransito(x) && Math.abs(x.monto - 209.62) < 0.01; });
  eq(t.length, 1, "la cola queda en tránsito y viaja al resumen");
});

test("lo que sobra después de la cola de fin de mes sigue siendo diferencia", () => {
  // La cola explica 209.62 y la diferencia es 259.62: los 50 de más son una diferencia real.
  const reporte = [
    { fecha: "2026-04-14", banco: "Banco General", metodo: "YAPPY", monto: 50.00, cajera: "A" },
    { fecha: "2026-04-30", banco: "Banco General", metodo: "YAPPY", monto: 209.62, cajera: "A" }
  ];
  const cg = [{ fecha: "2026-04-30", debito: 0, credito: 0.01,
                descripcion: "DEPOSITOS POR YAPPY DEL 1 AL 30 DE ABRIL", referencia: "ME-1", fila: 3 }];
  const h = paso1(reporte, cg, null, 0.01, [], "2026-04-01", null);
  eq(h.filter(function(x){ return String(x.texto||"").indexOf("Depósito acumulado YAPPY") >= 0; }).length, 1,
     "la diferencia que la cola no explica sale igual");
});

// Hallazgo (abril 2026): al asiento del 15-abr se le cayó el "CK" y quedó "DEPOSITO DE BANISTMO DEL DEL
// 15/04/2026" — los otros doce depósitos de cheque del mes dicen "CK DEL". La app no sabía que era un
// depósito de cheques, así que el consolidado salía como diferencia roja Y ADEMÁS sus dos cheques (208.14 +
// 200.42) viajaban al resumen del mes siguiente: la misma plata contada dos veces. Los cheques tardan — esos
// dos entraron al banco el 20 de mayo.
test("el asiento que no dice CK se reconoce por el CHEQUE del informe de ese día", () => {
  const cg = [{ fecha: "2026-04-15", debito: 0, credito: 408.56, referencia: "ME-1", fila: 5,
                descripcion: "DEPOSITO DE BANISTMO DEL DEL 15/04/2026" }];
  const reporte = [{ fecha: "2026-04-15", banco: "Banistmo", metodo: "CHEQUE", monto: 408.56, cajera: "A" }];
  const det = [{ fecha: "2026-04-15", banco: "Banistmo", monto: 208.14, fila: 29 },
               { fecha: "2026-04-15", banco: "Banistmo", monto: 200.42, fila: 30 }];
  const h = paso2(cg, [], [], null, null, det, 7, 0.01, reporte, null, {});
  eq(contarRojas(h), 0, "el consolidado no sale como diferencia");
  eq(h.filter(esEnTransito).length, 2, "y sus dos cheques quedan en tránsito, que es lo que son");
});

test("si el importe no cuadra con el cheque del informe, sigue siendo diferencia", () => {
  // El resguardo: no se da por cheque cualquier asiento sin etiqueta. El informe tiene que respaldar el
  // importe EXACTO, o un crédito de tarjeta pasaría por depósito de cheques.
  const cg = [{ fecha: "2026-04-15", debito: 0, credito: 408.56, referencia: "ME-1", fila: 5,
                descripcion: "DEPOSITO DE BANISTMO DEL DEL 15/04/2026" }];
  const reporte = [{ fecha: "2026-04-15", banco: "Banistmo", metodo: "CHEQUE", monto: 300.00, cajera: "A" }];
  const det = [{ fecha: "2026-04-15", banco: "Banistmo", monto: 300.00, fila: 29 }];
  const h = paso2(cg, [], [], null, null, det, 7, 0.01, reporte, null, {});
  eq(contarRojas(h), 1, "408.56 contra 300.00 del informe: no es el depósito de esos cheques");
});

// Hallazgo (abril 2026): al informe de cajeras le falta la fila del 11-abr, así que el punto 3 no podía
// desglosar el asiento de 1,550.76 ("DEPOSITO POR TARJETA VISA BANISTMO") — que son VISA 982.09 + CLAVE
// 568.67, las dos acreditadas el 13-abr. poolDelMetodo reserva las remisiones V/MC para los depósitos que
// dicen VISA, así que la de CLAVE nunca podía entrar y el asiento salía como diferencia.
const REMIS_11 = [
  { fecha: "2026-04-13", debito: 0, credito: 324.39, descripcion: "CR REMISION - V/MC PAGO DE FACTURACION", fila: 2 },
  { fecha: "2026-04-13", debito: 0, credito: 57.47,  descripcion: "CR REMISION - CLAVE PAGO DE FACTURACION", fila: 3 },
  { fecha: "2026-04-13", debito: 0, credito: 982.09, descripcion: "CR REMISION - V/MC PAGO DE FACTURACION", fila: 4 },
  { fecha: "2026-04-13", debito: 0, credito: 568.67, descripcion: "CR REMISION - CLAVE PAGO DE FACTURACION", fila: 5 }
];
test("un asiento de tarjeta cuadra mezclando remisiones V/MC y CLAVE cuando no hay informe", () => {
  const cg = [{ fecha: "2026-04-11", debito: 0, credito: 1550.76, referencia: "ME-1", fila: 5,
                descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 11/04/2026" }];
  const h = paso2(cg, REMIS_11, [], null, null, null, 7, 0.01, null, null, {});
  eq(contarRojas(h), 0, "el asiento cuadra contra las dos remisiones");
  // Y toma las que le tocan: quedan libres las otras dos.
  const nav = [{ fecha: "2026-04-11", debito: 1550.76, credito: 0, referencia: "ME-1", fila: 5,
                 descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 11/04/2026" }];
  const c = conciliarBancoEstado(nav, REMIS_11, 7, 0.01, null);
  eq(c.faltanEnDiario.length, 2, "deja libres las otras dos remisiones");
  cerca(c.faltanEnDiario.reduce(function(a, x){ return a + x.monto; }, 0), 381.86, "las libres son 324.39 + 57.47");
});

test("con dos formas de sumar el asiento, no se mezcla nada", () => {
  // 500 + 300 y 600 + 200 dan los mismos 800: elegir una le robaría las remisiones al depósito que sí las
  // necesita. Se deja como diferencia, igual que en el resto de las reglas de combinación.
  const cg = [{ fecha: "2026-04-11", debito: 0, credito: 800.00, referencia: "ME-1", fila: 5,
                descripcion: "DEPOSITO POR TARJETA VISA BANISTMO DEL 11/04/2026" }];
  const est = [
    { fecha: "2026-04-13", debito: 0, credito: 500.00, descripcion: "CR REMISION - V/MC PAGO DE FACTURACION", fila: 2 },
    { fecha: "2026-04-13", debito: 0, credito: 300.00, descripcion: "CR REMISION - CLAVE PAGO DE FACTURACION", fila: 3 },
    { fecha: "2026-04-13", debito: 0, credito: 600.00, descripcion: "CR REMISION - V/MC PAGO DE FACTURACION", fila: 4 },
    { fecha: "2026-04-13", debito: 0, credito: 200.00, descripcion: "CR REMISION - CLAVE PAGO DE FACTURACION", fila: 5 }
  ];
  eq(contarRojas(paso2(cg, est, [], null, null, null, 7, 0.01, null, null, {})), 1, "con dos combinaciones no se adivina");
});

test("el efectivo no cuadra mezclando remisiones de tarjeta", () => {
  // El resguardo de siempre: solo un depósito de TARJETA puede compensar en remisiones de tarjeta.
  const cg = [{ fecha: "2026-04-11", debito: 0, credito: 1550.76, referencia: "ME-1", fila: 5,
                descripcion: "DEPOSITO BRINKS DEL 11/04/2026" }];
  const nav = [{ fecha: "2026-04-11", debito: 1550.76, credito: 0, referencia: "ME-1", fila: 5,
                 descripcion: "DEPOSITO BRINKS DEL 11/04/2026" }];
  const c = conciliarBancoEstado(nav, REMIS_11, 7, 0.01, null);
  eq(c.faltanEnBanco.length, 1, "el efectivo no toma remisiones de tarjeta");
});

/* ---- El efectivo de fin de mes compensa contra el ACH de Brinks, no contra un "DEPOSITO" ----
   Hallazgo (oct 2026, al rastrear el descuadre del cierre de mayo): el efectivo del 27 y 28 de feb de 2026
   (282.32 y 2,384.88) se acredito en St. Georges el 2 de marzo, pero el banco no lo llama "DEPOSITO": lo
   acredita como "Ach De Brinks Panama, S.A. - D08563bsafe 280226 David" mas una linea de redondeo que St.
   Georges deja con el texto "Descripcion" (el encabezado, literal en el Excel). esDepositoEstado rechazaba
   las dos, asi que el efectivo de fin de mes NO TENIA CONTRA QUE COMPENSAR NUNCA y viajaba al resumen mes
   tras mes: en octubre seguia ahi, descuadrando el cierre de cada mes en 2,667.20 y arrastrando el
   descuadre de apertura de marzo en adelante. */
const EST_BRINKS_FINMES = () => [
  { fecha: "2026-03-02", debito: 0, credito: 2380.00, descripcion: "Ach De Brinks Panama, S.A. - D08563bsafe 010326 David", fila: 2 },
  { fecha: "2026-03-02", debito: 0, credito: 4.88,    descripcion: "Descripción", fila: 3 },
  { fecha: "2026-03-02", debito: 0, credito: 280.00,  descripcion: "Ach De Brinks Panama, S.A. - D08563bsafe 280226 David", fila: 4 },
  { fecha: "2026-03-02", debito: 0, credito: 2.32,    descripcion: "Descripción", fila: 5 }
];
test("el efectivo de fin de mes compensa contra el ACH de Brinks y su redondeo", () => {
  const previo = [
    { fecha: "2026-02-27", banco: "STG", monto: 282.32,  concepto: "Efectivo de fin de mes reportado por la cajera" },
    { fecha: "2026-02-28", banco: "STG", monto: 2384.88, concepto: "Efectivo de fin de mes reportado por la cajera" }
  ];
  const h = paso0(previo, [], EST_BRINKS_FINMES(), null, 7, 0.01);
  const pend = h.filter(x => /aún NO compensó/.test(String(x.texto || "")));
  eq(pend.length, 0, "las dos compensaron: 2,380.00 + 4.88 y 280.00 + 2.32");
  eq(contarRojas(h), 0, "compensar no es una diferencia");
});

test("el efectivo de fin de mes no se arma con redondeos de otros dias", () => {
  // La guardia de siempre: la combinacion es del MISMO dia. Sin eso, 282.32 se armaria juntando centavos
  // sueltos de cualquier fecha y se daria por compensado algo que sigue pendiente.
  const est = [
    { fecha: "2026-03-02", debito: 0, credito: 280.00, descripcion: "Ach De Brinks Panama, S.A. - D08563bsafe 280226 David", fila: 2 },
    { fecha: "2026-03-11", debito: 0, credito: 1.63,   descripcion: "Descripción", fila: 3 },
    { fecha: "2026-03-13", debito: 0, credito: 0.69,   descripcion: "Descripción", fila: 4 }
  ];
  const previo = [{ fecha: "2026-02-27", banco: "STG", monto: 282.32, concepto: "Efectivo de fin de mes reportado por la cajera" }];
  const h = paso0(previo, [], est, null, 7, 0.01);
  eq(h.filter(x => /aún NO compensó/.test(String(x.texto || ""))).length, 1, "280.00 + 1.63 + 0.69 son de tres dias: sigue pendiente");
});

test("un cheque en tránsito no compensa contra un ACH de Brinks", () => {
  // El pool del efectivo va aparte justamente para esto: ensanchando el de los cheques, un cheque por
  // depositar "compensaria" contra el ACH del efectivo y se daria por cobrado sin estarlo.
  const est = [{ fecha: "2026-03-02", debito: 0, credito: 500.00, descripcion: "Ach De Brinks Panama, S.A. - D08563bsafe 280226 David", fila: 2 }];
  const previo = [{ fecha: "2026-02-27", banco: "STG", monto: 500.00, concepto: "Cheque (detalle individual)" }];
  const h = paso0(previo, [], est, null, 7, 0.01);
  eq(h.filter(x => /aún NO compensó/.test(String(x.texto || ""))).length, 1, "el cheque sigue pendiente: el ACH de Brinks es del efectivo");
});

/* ---- Un reingreso DEDUCIDO no se presenta como asiento listo para registrar ----
   Hallazgo (oct 2026, lo levanto Diba antes de digitar): una partida que el resumen marca «credito ya
   hecho» solo lleva descargo si el cierre del mes pasado le hizo el asiento de REINGRESO. Ese asiento es
   del mes ANTERIOR y el navegador del mes no lo trae, asi que corregirAcreditadasReingresadas lo DEDUCE de
   que la apertura coincida con el total del resumen. La coincidencia no distingue «reingreso» de «hay otra
   cosa dentro por el mismo importe»: en febrero de 2026 la apertura cuadro al centavo, el app dio por
   reingresadas 13 partidas por 2,679.15 y propuso su descargo, y el navegador de enero mostro reingreso de
   solo dos (590.02 y 1,354.25). Los 6 cheques de Banistmo por 1,324.90 no tenian ninguno: registrarlos
   habria DUPLICADO el debito al banco.
   El cuadre de apertura se sigue dando por bueno —el saldo cuadra, eso es un hecho—; lo que ya no se afirma
   es que esas partidas lleven descargo. Van marcadas y el asiento lo advierte. */
test("la partida cuyo reingreso se dedujo viaja marcada hasta el asiento", () => {
  // Resumen con una partida "ya hecho" y una "pendiente"; la apertura coincide con el total de las DOS,
  // que es lo que hace a corregirAcreditadasReingresadas deducir el reingreso de la primera.
  const tr = [
    { fecha: "2026-01-20", banco: "Banistmo", monto: 300.00, concepto: "Cheque (detalle individual)", creditoCG: "hecho" },
    { fecha: "2025-12-10", banco: "Banistmo", monto: 100.00, concepto: "cheque en transito",          creditoCG: "pendiente" }
  ];
  corregirAcreditadasReingresadas(tr, { inicial: 400.00, fechaInicial: "2026-02-01", final: 400.00, fechaFinal: "2026-02-28" }, []);
  eq(tr[0].creditoCG, "pendiente", "la deduccion la reclasifica, como antes");
  eq(tr[0].reingresada, true, "y queda marcada como deducida");
  eq(!!tr[1].reingresada, false, "la que ya venia pendiente no se marca: su reingreso no se dedujo");
  // Y la marca llega al hallazgo del Paso 0, que es de donde la lee el asiento sugerido.
  const est = [{ fecha: "2026-02-05", debito: 0, credito: 300.00, descripcion: "DEPOSITO", fila: 2 }];
  const h = paso0(tr, est, [], null, 7, 0.01);
  const comp = h.filter(x => /compensó/.test(String(x.motivo || "")) && Math.abs(x.monto - 300) < 0.005);
  eq(comp.length, 1, "la de 300.00 compenso");
  eq(comp[0].reingresada, true, "y el hallazgo lleva la marca");
});

test("sin deduccion de reingreso, ninguna partida sale marcada", () => {
  // La apertura es solo la partida "pendiente": no hay nada que deducir y el resumen se respeta tal cual.
  const tr = [
    { fecha: "2026-01-20", banco: "Banistmo", monto: 300.00, concepto: "Cheque (detalle individual)", creditoCG: "hecho" },
    { fecha: "2025-12-10", banco: "Banistmo", monto: 100.00, concepto: "cheque en transito",          creditoCG: "pendiente" }
  ];
  corregirAcreditadasReingresadas(tr, { inicial: 100.00, fechaInicial: "2026-02-01", final: 100.00, fechaFinal: "2026-02-28" }, []);
  eq(tr[0].creditoCG, "hecho", "sin coincidencia de apertura no se reclasifica");
  eq(!!tr[0].reingresada, false, "y no se marca nada");
});

/* ---- El aviso de apertura dice de que mes viene y a donde mirar ----
   Hallazgo (oct 2026): el arrastre de febrero reaparecio identico en marzo, abril y mayo, cada vez como si
   fuera un hallazgo nuevo del mes, y el consejo mandaba a buscar "una fila de tarjeta sin monto" en un
   resumen que estaba perfecto. Dos arreglos: nombrar el mes del que viene el descuadre (es de la apertura,
   asi que se genero en el cierre anterior o antes) y poner el descargo sin registrar como primera causa
   cuando la cuenta abre con MAS de lo que el resumen justifica. */
test("con la cuenta abriendo de más, el aviso manda al descargo y nombra el mes", () => {
  const tr = [{ fecha: "2026-04-28", banco: "Banistmo", monto: 38.17, concepto: "Depósito de fin de mes reportado por la cajera", creditoCG: "pendiente" }];
  const c = cuadreSaldoInicialPaso0(tr, { inicial: 3517.01, fechaInicial: "2026-05-01", final: 3036.13, fechaFinal: "2026-05-31" }, []);
  eq(c.ok, false, "no cuadra");
  const h = cuadreSaldoIniHtml(c);
  eq(/El descargo del tránsito del mes pasado no se registró/.test(h), true, "el descargo va primero");
  eq(/se generó en el cierre de <b>abril 2026<\/b> o antes, no en mayo 2026/.test(h), true, "nombra el mes de origen");
  eq(/un solo asiento sin registrar que se arrastra/.test(h), true, "y avisa que no es un hallazgo nuevo del mes");
});

test("con el resumen trayendo de más, el consejo sigue siendo el de la partida repetida", () => {
  // El otro signo no cambia: ahi si lo que sobra esta en el resumen, no en un asiento sin registrar.
  const tr = [
    { fecha: "2026-04-28", banco: "Banistmo", monto: 3000.00, concepto: "Depósito de fin de mes reportado por la cajera", creditoCG: "pendiente" },
    { fecha: "2026-04-29", banco: "STG",      monto: 2000.00, concepto: "Depósito de fin de mes reportado por la cajera", creditoCG: "pendiente" }
  ];
  const c = cuadreSaldoInicialPaso0(tr, { inicial: 1000.00, fechaInicial: "2026-05-01", final: 900.00, fechaFinal: "2026-05-31" }, []);
  const h = cuadreSaldoIniHtml(c);
  eq(/El resumen trae B\/ 4,000.00 de más/.test(h), true, "mantiene el texto del otro signo");
  eq(/El descargo del tránsito del mes pasado no se registró/.test(h), false, "y no mete el consejo del descargo");
  eq(/se generó en el cierre de <b>abril 2026<\/b>/.test(h), true, "pero igual nombra el mes: el descuadre es de la apertura");
});

test("el mes de origen cruza el año sin romperse", () => {
  const tr = [{ fecha: "2025-12-28", banco: "Banistmo", monto: 10.00, concepto: "Cheque (detalle individual)", creditoCG: "pendiente" }];
  const c = cuadreSaldoInicialPaso0(tr, { inicial: 500.00, fechaInicial: "2026-01-01", final: 500.00, fechaFinal: "2026-01-31" }, []);
  eq(/cierre de <b>diciembre 2025<\/b> o antes, no en enero 2026/.test(cuadreSaldoIniHtml(c)), true, "enero mira a diciembre del año anterior");
});

/* ---- El credito que el MISMO comprobante reingresa no se compara contra el banco ----
   Hallazgo (oct 2026, junio de 2026): al cerrar el mes el asiento del ultimo dia trae las dos patas juntas.
   ME-00000001986 del 30-jun saca de Caja General un credito de 280.21 ("DEPOSITO POR TARJETA VISA STG DEL
   30/06/2026", el total del dia: VISA 91.26 + CLAVE 188.95) y en el MISMO comprobante devuelve los debitos
   de 91.26 y 188.95 por separado. El comprobante cierra en cero —608.99 a cada lado— y contabilidad ya
   reconocio el transito, pero el Paso 2 pedia los 280.21 en el estado de junio, donde no podian estar.
   marcarNeutros ya hacia esto para el Paso 3, pero empareja 1:1 y aca el credito viene consolidado.
   No toca el caso del 27-feb-2026 (el test de mas arriba): ahi el reingreso se hizo el 1-mar en otro
   comprobante, asi que el credito de febrero no tiene su contrapartida en el mismo y sigue su camino. */
test("el crédito que el mismo comprobante reingresa no sale como diferencia", () => {
  // El último día del mes, que es cuando la regla corre (ver marcarReingresadosDelMes).
  const cg = [
    { fecha: "2026-06-30", debito: 0,      credito: 280.21, referencia: "ME-00000001986", fila: 10,
      descripcion: "DEPOSITO POR TARJETA VISA STG DEL 30/06/2026" },
    { fecha: "2026-06-30", debito: 91.26,  credito: 0,      referencia: "ME-00000001986", fila: 11,
      descripcion: "DEPOSITO POR TARJETA VISA STG DEL 30/06/2026" },
    { fecha: "2026-06-30", debito: 188.95, credito: 0,      referencia: "ME-00000001986", fila: 12,
      descripcion: "DEPOSITO POR TARJETA CLAVE STG DEL 30/06/2026" }
  ];
  const est = [{ fecha: "2026-06-30", debito: 0, credito: 86.79, descripcion: "Remisión V/Mc 016005605", fila: 2 }];
  const h = paso2(cg, [], est, null, null, null, 7, 0.01, null, null, {});
  eq(contarRojas(h), 0, "el comprobante ya reconoció el tránsito: no es una diferencia");
  const t = h.filter(x => x.clase === "en_transito" && Math.abs(x.monto - 280.21) < 0.01);
  eq(t.length, 1, "sale una sola vez, en tránsito");
  if (t[0].texto.indexOf("MISMO comprobante") < 0) throw new Error("no explica por qué se excluyó");
  /* Y lleva sus PARTES anotadas. Sin esto el Paso 3 ve la CLAVE por separado en el diario del banco y la
     suma ADEMAS del total: el resumen de junio de 2026 para julio salia en 25,474.86 con los 188.95
     contados dos veces, cuando son 25,285.91. */
  eq(!!t[0].partes, true, "lleva el desglose de lo que lo reingresa");
  eq(t[0].partes.length, 2, "las dos patas: VISA y CLAVE");
  cerca(t[0].partes.reduce((a, p) => a + p.monto, 0), 280.21, "y suman el total");
  if (!t[0].partes.some(p => /CLAVE/.test(p.metodo))) throw new Error("no identifica el método de cada parte");
});

test("sin reingreso en el mismo comprobante, el crédito sigue su camino", () => {
  // La guardia: el 27-feb-2026 tiene su reingreso recién el 1-mar, en otro comprobante. Un credito suelto
  // no se puede dar por reingresado o cualquier deposito que el banco no acredito se borraria del cotejo.
  const cg = [
    { fecha: "2026-06-15", debito: 0, credito: 280.21, referencia: "ME-00000001986", fila: 10,
      descripcion: "DEPOSITO POR TARJETA VISA STG DEL 15/06/2026" },
    { fecha: "2026-06-30", debito: 0, credito: 50.00,  referencia: "ME-00000001990", fila: 13,
      descripcion: "DEPOSITO POR TARJETA VISA STG DEL 30/06/2026" }
  ];
  const est = [{ fecha: "2026-06-16", debito: 0, credito: 86.79, descripcion: "Remisión V/Mc", fila: 2 }];
  eq(contarRojas(paso2(cg, [], est, null, null, null, 7, 0.01, null, null, {})), 1, "sin la pata de vuelta, sigue siendo diferencia");
});

test("el reingreso no se arma con débitos de otro comprobante", () => {
  // En medio del mes: así el crédito no tiene tampoco la salida del borde de mes y la diferencia se ve.
  const cg = [
    { fecha: "2026-06-15", debito: 0,      credito: 280.21, referencia: "ME-00000001986", fila: 10,
      descripcion: "DEPOSITO POR TARJETA VISA STG DEL 15/06/2026" },
    { fecha: "2026-06-15", debito: 91.26,  credito: 0,      referencia: "ME-00000001987", fila: 11,
      descripcion: "DEPOSITO POR TARJETA VISA STG DEL 15/06/2026" },
    { fecha: "2026-06-15", debito: 188.95, credito: 0,      referencia: "ME-00000001987", fila: 12,
      descripcion: "DEPOSITO POR TARJETA CLAVE STG DEL 15/06/2026" },
    { fecha: "2026-06-30", debito: 0,      credito: 50.00,  referencia: "ME-00000001990", fila: 13,
      descripcion: "DEPOSITO POR TARJETA VISA STG DEL 30/06/2026" }
  ];
  const est = [{ fecha: "2026-06-16", debito: 0, credito: 86.79, descripcion: "Remisión V/Mc", fila: 2 }];
  eq(contarRojas(paso2(cg, [], est, null, null, null, 7, 0.01, null, null, {})), 1, "los débitos son de otro comprobante: no lo reingresan");

  // Y la guardia nueva: en MEDIO del mes el crédito con su reingreso en el mismo comprobante tampoco se
  // excluye. En junio de 2026 el asiento diario reclasifica el método con debito y credito del mismo
  // importe, y tomarlo por reingreso saco del cotejo 45 de los 56 creditos del mes.
  const cgMedio = [
    { fecha: "2026-06-15", debito: 0,      credito: 280.21, referencia: "ME-00000001986", fila: 10,
      descripcion: "DEPOSITO POR TARJETA VISA STG DEL 15/06/2026" },
    { fecha: "2026-06-15", debito: 91.26,  credito: 0,      referencia: "ME-00000001986", fila: 11,
      descripcion: "DEPOSITO POR TARJETA VISA STG DEL 15/06/2026" },
    { fecha: "2026-06-15", debito: 188.95, credito: 0,      referencia: "ME-00000001986", fila: 12,
      descripcion: "DEPOSITO POR TARJETA CLAVE STG DEL 15/06/2026" },
    { fecha: "2026-06-30", debito: 0,      credito: 50.00,  referencia: "ME-00000001990", fila: 13,
      descripcion: "DEPOSITO POR TARJETA VISA STG DEL 30/06/2026" }
  ];
  eq(contarRojas(paso2(cgMedio, [], est, null, null, null, 7, 0.01, null, null, {})), 1,
     "en medio del mes el crédito se coteja igual: el débito del mismo importe es reclasificación, no reingreso");
});

/* ── El acumulado que el banco acreditó día por día ───────────────────────────────────
   Un asiento de fin de mes que junta todo el método del mes ("DEPOSITOS POR YAPPY DEL 1 AL 30 DE MAYO")
   cae en el borde de mes del Paso 2 y se iba en tránsito sin cotejar — aunque el banco ya lo hubiera
   acreditado completo, repartido en depósitos diarios. En mayo de 2026 eran 15 depósitos por 973.96 que
   SÍ estaban en el estado, y la partida viajó a junio y a julio sin tener nada pendiente.
   El matching normal no los encuentra: son muchas más líneas de las que busca una combinación (por eso
   estos casos usan 15 y no 4 — con pocas líneas el camino normal las cuadra y la regla no hace falta).
   La verificación no es buscar una combinación entre muchas, es sumar TODOS los créditos de ese método
   en el rango que el propio asiento declara y ver si dan el total. Si dan exacto, no hay ambigüedad. */
const YAPPY_MAYO = [["2026-05-01",209.62],["2026-05-13",0.64],["2026-05-15",38.90],["2026-05-16",11.75],
  ["2026-05-17",124.88],["2026-05-19",14.92],["2026-05-20",10.69],["2026-05-21",11.76],["2026-05-23",76.98],
  ["2026-05-24",124.93],["2026-05-26",4.62],["2026-05-27",153.05],["2026-05-28",146.32],["2026-05-29",3.20]];
function credsYappy(extra){
  return YAPPY_MAYO.concat(extra || []).map(function(p,i){
    return { fecha:p[0], debito:0, credito:p[1], descripcion:"DEPOSITO YAPPY - POS", fila:i+1 };
  });
}
/* El 209.62 del 1-may es el descargo del Yappy del 30-abr: el Paso 0 ya consumio esa linea del estado, asi
   que al matching normal le falta y no cuadra. Es la condicion real de mayo de 2026 — sin ella el camino
   normal combina las 15 lineas y la regla no hace falta. */
function transitoAbril(){
  return [{ fecha:"2026-04-30", banco:"Banco General", monto:209.62, sentido:"credito", creditoCG:"pendiente",
            concepto:"Dep\u00f3sito de fin de mes reportado por la cajera" }];
}
function cgAcum(monto){
  return [{ fecha:"2026-05-31", debito:0, credito:monto, referencia:"ME-00000001964", fila:1,
            descripcion:"DEPOSITOS POR YAPPY DEL 1 AL 30 DE MAYO" }];
}
test("el acumulado que el banco acreditó día por día no queda en tránsito (31-may-2026, Yappy)", () => {
  STATE.decisiones = {};
  const est = credsYappy();                                   // los 14 del 1 al 29: 932.26
  const h = paso2(cgAcum(932.26), [], [], est, null, null, 3, 0.01, null, transitoAbril());
  eq(contarRojas(h), 0, "el acumulado está completo en el estado: no es diferencia");
  const t = h.filter(function(x){ return esEnTransito(x) && Math.abs(x.monto - 932.26) < 0.01; });
  eq(t.length, 0, "no se va en tránsito");
  const inf = h.filter(function(x){ return x.clase === "informativo" && /día por día/.test(x.motivo || ""); });
  eq(inf.length, 1, "se informa que el banco lo acreditó día por día");
  cerca(inf[0].monto, 932.26);
});

/* El rango que declara el asiento es de VENTA, no de acreditación: el banco acredita el último día al día
   siguiente. En mayo de 2026 el asiento decía "DEL 1 AL 30" y el Yappy del 30 cayó el 31 — 41.70 de los
   973.96. Cortando en el día 30 literal la suma daba 932.26 y la regla no disparaba. */
test("el cierre del rango se acepta acreditado al día siguiente (el Yappy del 30 cayó el 31)", () => {
  STATE.decisiones = {};
  const est = credsYappy([["2026-05-31",41.70]]);             // 932.26 + 41.70 = 973.96
  const h = paso2(cgAcum(973.96), [], [], est, null, null, 3, 0.01, null, transitoAbril());
  eq(contarRojas(h), 0, "sin rojas");
  const inf = h.filter(function(x){ return x.clase === "informativo" && /día por día/.test(x.motivo || ""); });
  eq(inf.length, 1, "se reconoce con el cierre acreditado al día siguiente");
  eq(/al día siguiente/.test(inf[0].texto || ""), true, "el texto avisa que el cierre lo acreditó el banco al día siguiente");
});

/* El guard de siempre: suma exacta. Si al estado le falta o le sobra plata del método en el rango, el
   acumulado NO está completo y la partida se queda en tránsito. Sin esto, estirar el rango hasta fin de
   mes daría por acreditado cualquier acumulado que se acerque. */
test("si los créditos del rango no suman exacto, el acumulado sigue en tránsito", () => {
  STATE.decisiones = {};
  const est = credsYappy();                                   // 932.26 contra un asiento de 973.96
  const h = paso2(cgAcum(973.96), [], [], est, null, null, 3, 0.01, null, transitoAbril());
  const inf = h.filter(function(x){ return x.clase === "informativo" && /día por día/.test(x.motivo || ""); });
  eq(inf.length, 0, "no cuadra: no se da por acreditado");
  const t = h.filter(function(x){ return esEnTransito(x) && Math.abs(x.monto - 973.96) < 0.01; });
  eq(t.length, 1, "queda en tránsito para el mes siguiente");
});

/* Y el otro guard: solo se verifica el método que el asiento declara. Los créditos de otro método del
   mismo rango no entran a la suma — si no, el total de un banco explicaría cualquier acumulado. */
test("los créditos de otro método no entran a la suma del rango", () => {
  STATE.decisiones = {};
  const est = credsYappy().concat([{ fecha:"2026-05-18", debito:0, credito:41.70, fila:99,
                                     descripcion:"REMISION CLAVE 016005605" }]);
  const h = paso2(cgAcum(973.96), [], [], est, null, null, 3, 0.01, null, transitoAbril());
  const inf = h.filter(function(x){ return x.clase === "informativo" && /día por día/.test(x.motivo || ""); });
  eq(inf.length, 0, "el crédito de CLAVE no completa el Yappy");
});

/* ── Arrastre parcial: compensa lo que entro, viaja el resto (Paso C) ──────────────────────
   Una partida de transito puede quedar partida entre dos meses: el banco acredita un medio de pago en uno
   y otro en el siguiente. Arrastrar el total hace que lo ya acreditado se le vuelva a pedir al banco mes
   tras mes — y como el resumen alimenta la apertura del Paso 0, el cierre descuadra por esa plata.
   El corte no se adivina: se sigue el DESGLOSE que declara el propio asiento, parte por parte, con suma
   exacta y combinacion unica. Sin desglose no se parte nada. */
test("la partida que compensó a medias arrastra solo el resto, y el hallazgo lo dice", () => {
  const partes = [{ metodo:"VISA", monto:200.00 }, { metodo:"CHEQUE", monto:300.00 }];
  const tr = [{ fecha:"2026-05-31", banco:"STG", monto:500.00, sentido:"credito", partes:partes,
                concepto:"Depósito de fin de mes reportado por la cajera", comprobante:"ME-00000001958" }];
  const est = [{ fecha:"2026-06-02", descripcion:"REMISION V/MC 016005605", debito:0, credito:200.00, fila:2 }];
  const h = paso0(tr, [], est, null, 7, 0.01);
  const p = h.filter(function(x){ return /compensó a medias/.test(x.motivo || ""); });
  eq(p.length, 1, "se reporta la compensación parcial");
  cerca(p[0].monto, 300.00, "al resumen viaja el RESTO, no el total");
  eq(/B\/ 200\.00/.test(p[0].texto), true, "el texto nombra lo que el banco sí acreditó");
  eq(h.filter(function(x){ return esEnTransito(x) && Math.abs(x.monto - 500.00) < 0.01; }).length, 0,
     "el total ya no viaja: eso es lo que duplicaba el reclamo al banco");
});

/* El guard de la parte: dentro de un medio de pago sigue siendo todo o nada. Si a la parte de CHEQUE le
   falta plata, no se consume lo que hay — dejaria lineas del banco apartadas por una compensacion que no
   ocurrio, y esas lineas son las que los Pasos 2 y 3 necesitan cotejar. */
test("dentro de una parte es todo o nada: no se consume de a pedazos", () => {
  const partes = [{ metodo:"VISA", monto:200.00 }, { metodo:"CHEQUE", monto:300.00 }];
  const tr = [{ fecha:"2026-05-31", banco:"STG", monto:500.00, sentido:"credito", partes:partes,
                concepto:"Depósito de fin de mes reportado por la cajera" }];
  const est = [{ fecha:"2026-06-02", descripcion:"REMISION V/MC 016005605", debito:0, credito:200.00, fila:2 },
               { fecha:"2026-06-03", descripcion:"DEPOSITO", debito:0, credito:120.00, fila:3 }];  // falta para 300
  const r = consumirTransitoPrevio(tr, { STG:est, Banistmo:[] }, 0.01);
  eq(r.pendientes.length, 1);
  cerca(r.pendientes[0].montoPend, 300.00, "la parte incompleta viaja entera");
  eq(est.filter(function(x){ return x._transitoUsado; }).length, 1, "solo la línea de VISA queda apartada");
  eq(est.filter(function(x){ return x._transitoUsado && Math.abs(x.credito - 120.00) < 0.01; }).length, 0,
     "el depósito de 120.00 queda libre para los Pasos 2 y 3");
});

/* El guard de la unicidad, parte por parte: si el importe de una parte se alcanza de dos maneras, esa
   parte no se descarga. Sin esto, el arrastre parcial elegiria una combinacion cualquiera y dejaria
   huerfana la linea que de verdad le tocaba. */
test("si la parte se alcanza de dos maneras, no se descarga", () => {
  const partes = [{ metodo:"VISA", monto:200.00 }, { metodo:"CHEQUE", monto:300.00 }];
  const tr = [{ fecha:"2026-05-31", banco:"STG", monto:500.00, sentido:"credito", partes:partes,
                concepto:"Depósito de fin de mes reportado por la cajera" }];
  // 200.00 de VISA se alcanza con la línea de 200.00 o con 120.00 + 80.00.
  const est = [{ fecha:"2026-06-02", descripcion:"REMISION V/MC 016005605", debito:0, credito:200.00, fila:2 },
               { fecha:"2026-06-03", descripcion:"REMISION V/MC 016005605", debito:0, credito:120.00, fila:3 },
               { fecha:"2026-06-03", descripcion:"REMISION V/MC 016005605", debito:0, credito:80.00,  fila:4 },
               { fecha:"2026-06-04", descripcion:"DEPOSITO", debito:0, credito:300.00, fila:5 }];
  const r = consumirTransitoPrevio(tr, { STG:est, Banistmo:[] }, 0.01);
  eq(r.pendientes.length, 1);
  cerca(r.pendientes[0].montoPend, 200.00, "la de CHEQUE sí se descarga; la de VISA es ambigua y viaja");
  eq(r.pendientes[0].partes.length, 1);
  eq(normTxt(r.pendientes[0].partes[0].metodo), "VISA");
});

/* Y el guard de fondo: una partida SIN desglose no se parte. En mayo de 2026 St. Georges tenia 24 lineas
   de redondeo libres y DOS de 1.50 — cualquier resto chico se habria "explicado" de varias formas. El
   76.50 del 27-may (1.50 el 30-may + 75.00 el 2-jun) necesita que el corte lo declare el asiento. */
test("sin desglose la partida no se parte: el corte no se adivina", () => {
  const tr = [{ fecha:"2026-05-27", banco:"STG", monto:76.50, sentido:"credito", partes:null,
                concepto:"DEPOSITO BRINKS DEL 27/5/2026", comprobante:"ME-00000001958" }];
  const est = [{ fecha:"2026-06-02", descripcion:"Ach De Brinks Panama, S.A. - D08563bsafe 010626 David", debito:0, credito:75.00, fila:2 },
               { fecha:"2026-06-03", descripcion:"Descripción", debito:0, credito:1.50, fila:3 },
               { fecha:"2026-06-04", descripcion:"Descripción", debito:0, credito:1.50, fila:4 }];
  const r = consumirTransitoPrevio(tr, { STG:est, Banistmo:[] }, 0.01);
  eq(r.pendientes.length, 1);
  eq(!!r.pendientes[0].parcial, false, "sin desglose no hay corte que seguir");
  cerca(r.pendientes[0].monto, 76.50, "viaja entera, como hasta ahora");
});

/* ── La sugerencia del corte, para la partida sin desglose ─────────────────────────────
   El Paso C no parte lo que no trae desglose, asi que el 76.50 del 27-may-2026 seguia viajando entero sin
   decir donde estaba su plata. Cuando en el pool queda UN solo ACH de Brinks que podria ser la parte
   gruesa, el hallazgo lo nombra y propone el desglose a anotar — nada mas: no consume la linea ni mueve
   plata, porque el corte lo confirma quien concilia. */
test("el hallazgo propone el corte cuando hay un solo ACH candidato (76.50 = 75.00 + 1.50)", () => {
  const tr = [{ fecha:"2026-05-27", banco:"STG", monto:76.50, sentido:"credito", partes:null,
                concepto:"DEPOSITO BRINKS DEL 27/5/2026", comprobante:"ME-00000001958" }];
  const est = [{ fecha:"2026-06-02", descripcion:"Ach De Brinks Panama, S.A. - D08563bsafe 010626 David", debito:0, credito:75.00, fila:2 },
               { fecha:"2026-06-03", descripcion:"Ach De Brink S Panama S.A. - D08563bsafe 020626 David", debito:0, credito:30.00, fila:3 },
               { fecha:"2026-06-04", descripcion:"Ach De Brink S Panama S.A. - D08563bsafe 030626 David", debito:0, credito:25.00, fila:4 }];
  const r = consumirTransitoPrevio(tr, { STG:est, Banistmo:[] }, 0.01);
  eq(r.pendientes.length, 1);
  const cs = r.pendientes[0].corteSugerido;
  eq(!!cs, true, "se propone un corte");
  cerca(cs.monto, 75.00);
  cerca(cs.resto, 1.50, "el resto tiene el tamaño del redondeo del depósito");
  eq(cs.retiro, "2026-06-01", "nombra la fecha de retiro, para poder confirmarlo");
  eq(cs.cicloNormal, false, "el retiro cae fuera del ciclo de X+1 y el texto lo advierte");
  // Los otros dos ACH no son candidatos: su resto (46.50 y 51.50) es MAYOR que el propio ACH.
  eq(est.filter(function(x){ return x._transitoUsado; }).length, 0, "no consume ninguna línea: solo informa");
});

/* El guard: con dos candidatos posibles no se sugiere nada. Proponer uno seria elegir por el que concilia,
   y con el ACH equivocado el corte manda la plata al dia equivocado. */
test("con dos ACH candidatos no se propone corte", () => {
  const tr = [{ fecha:"2026-05-27", banco:"STG", monto:76.50, sentido:"credito", partes:null,
                concepto:"DEPOSITO BRINKS DEL 27/5/2026" }];
  const est = [{ fecha:"2026-06-02", descripcion:"Ach De Brinks Panama, S.A. - D08563bsafe 010626 David", debito:0, credito:75.00, fila:2 },
               { fecha:"2026-06-03", descripcion:"Ach De Brink S Panama S.A. - D08563bsafe 020626 David", debito:0, credito:76.00, fila:3 }];
  const r = consumirTransitoPrevio(tr, { STG:est, Banistmo:[] }, 0.01);
  eq(!!r.pendientes[0].corteSugerido, false, "dos candidatos: no se adivina cuál");
});

/* Y no se propone para una tarjeta: ahi un ACH de efectivo no explica nada. */
test("no se propone corte de efectivo para una partida de tarjeta", () => {
  const tr = [{ fecha:"2026-05-27", banco:"STG", monto:76.50, sentido:"credito", partes:null,
                concepto:"DEPOSITO POR TARJETA CLAVE STG DEL 27/5/2026" }];
  const est = [{ fecha:"2026-06-02", descripcion:"Ach De Brinks Panama, S.A. - D08563bsafe 010626 David", debito:0, credito:75.00, fila:2 }];
  const r = consumirTransitoPrevio(tr, { STG:est, Banistmo:[] }, 0.01);
  eq(!!r.pendientes[0].corteSugerido, false, "la CLAVE no se compensa con un ACH de Brinks");
});

/* ── El redondeo no puede ser posterior al ACH que acompana ────────────────────────────
   combinacionMasCercana armaba el importe de un asiento de efectivo con un ACH mas lineas de redondeo de
   CUALQUIER fecha de la ventana. En marzo de 2026 el asiento del 20-mar (166.92) se cuadro con el ACH de
   165.00 del 23 mas los redondeos de 1.27 y 0.65 del 30: suma exacta, pero esos dos pertenecen al 26-mar
   (331.27 = 330.00 + 1.27) y al 27-mar (145.65 = 145.00 + 0.65). Al llevarselos dejaba huerfano al 331.27,
   que sin suma exacta caia en la rama de "efectivo de fin de mes" y viajaba en el resumen a abril, mayo y
   junio — y el 145.65 con el.
   Es el falso positivo del 5.85 de enero otra vez: armar un importe chico juntando centavos de cualquier
   fecha. El guard de mismo dia quedo en comboMismoDia y nunca llego a esta funcion. */
function achBrinks(fecha, monto, retiro){
  return { fecha:fecha, monto:monto, usado:false,
           descripcion:"Ach De Brinks Panama, S.A. - D08563bsafe " + retiro + " David" };
}
function redondeo(fecha, monto){ return { fecha:fecha, monto:monto, descripcion:"Descripción", usado:false }; }
test("el redondeo posterior al ACH no completa el efectivo (20-mar-2026, 166.92)", () => {
  const pool = [achBrinks("2026-03-23", 165.00, "220326"), achBrinks("2026-03-30", 330.00, "270326"),
                redondeo("2026-03-30", 1.27), redondeo("2026-03-30", 0.65)];
  // 165.00 + 1.27 + 0.65 = 166.92 exacto, pero los redondeos son siete dias POSTERIORES al ACH.
  eq(combinacionMasCercana(pool, "2026-03-20", 166.92, 10, 0.01), null,
     "no se completa con redondeos que llegaron después del ACH");
  // Y por eso el que SÍ le corresponde queda disponible: ACH del 30 + su redondeo del mismo día.
  const c = combinacionMasCercana(pool, "2026-03-26", 331.27, 10, 0.01);
  eq(!!c, true, "el 331.27 cuadra con su propio ACH y su redondeo");
  eq(c.length, 2);
  cerca(pool[c[0]].monto + pool[c[1]].monto, 331.27);
});

/* El guard NO exige mismo dia, a proposito: el redondeo se deposita el dia del RETIRO y el ACH llega dos o
   tres dias despues, asi que a veces entra ANTES. En marzo de 2026 pasa dos veces: el 112.26 del 19-mar
   (ACH de 110.00 el 23, redondeo de 2.26 el 20) y el 377.26 del 24-mar (ACH de 375.00 el 26, redondeo de
   2.26 el 25). Exigir mismo dia habria roto los dos. */
test("el redondeo que llega ANTES del ACH sigue completando el efectivo (19-mar-2026, 112.26)", () => {
  const pool = [achBrinks("2026-03-23", 110.00, "200326"), redondeo("2026-03-20", 2.26)];
  const c = combinacionMasCercana(pool, "2026-03-19", 112.26, 10, 0.01);
  eq(!!c, true, "el redondeo del día del retiro sí cuenta");
  eq(c.length, 2);
});

/* Sin ACH en la combinacion el guard no aplica: dos depositos de ventanilla de fechas distintas se siguen
   sumando como antes. El guard ordena el redondeo CONTRA SU ACH, no las demas lineas entre si. */
test("sin ACH en la combinación el orden del redondeo no se exige", () => {
  const pool = [{ fecha:"2026-03-23", monto:100.00, descripcion:"DEPOSITO", usado:false },
                { fecha:"2026-03-30", monto:50.00,  descripcion:"DEPOSITO", usado:false }];
  const c = combinacionMasCercana(pool, "2026-03-20", 150.00, 10, 0.01);
  eq(!!c, true, "dos depósitos normales se combinan igual");
  eq(c.length, 2);
});

/* ── El camion entro y falta el redondeo: viaja solo el resto ─────────────────────────
   El redondeo normalmente llega el dia del retiro o el del ACH, pero puede atrasarse MESES: el 1.92 del
   efectivo del 20-mar-2026 (166.92) entro por "Descripcion" el 3 de junio, mientras su ACH de 165.00 ya
   habia entrado el 23-mar. El Paso 2 era todo o nada —cuadraba el total, lo mandaba entero a transito, o
   lo sacaba como diferencia por los 166.92 completos— y en los tres casos reclamaba al banco plata que ya
   tenia; encima otro paso ya arrastraba el 1.92, asi que la misma plata tenia dos relatos.
   achDelCamionConResto elige el ACH, y solo si es UNICO: con dos posibles no se toca, porque elegir uno
   manda el efectivo al dia equivocado. */
function efAsiento(fecha, monto){ return { fecha:fecha, monto:monto, descripcion:"DEPOSITO BRINKS DEL "+fecha, usado:false }; }
test("el ACH del camión se reconoce cuando solo falta el redondeo (20-mar-2026, 165.00 de 166.92)", () => {
  const pool = [achBrinks("2026-03-23", 165.00, "220326")];
  const ach = achDelCamionConResto(pool, efAsiento("2026-03-20", 166.92), 10, 0.01);
  eq(!!ach, true, "el ACH del 23 es el del efectivo del 20");
  cerca(ach.monto, 165.00);
});

/* El guard de unicidad: con dos ACH que dejarian un resto de tamano de redondeo, no se elige. */
test("con dos ACH posibles no se parte el efectivo", () => {
  const pool = [achBrinks("2026-03-23", 165.00, "220326"), achBrinks("2026-03-23", 166.00, "220326")];
  eq(achDelCamionConResto(pool, efAsiento("2026-03-20", 166.92), 10, 0.01), null,
     "dos candidatos: no se adivina cuál");
});

/* El guard del retiro: aca SI se exige, porque esto COMPENSA (consume el ACH). Un ACH cuyo retiro es muy
   posterior al asiento no es de este efectivo — es el ciclo del camion el que decide, no el importe. */
test("un ACH con retiro incompatible no es el del efectivo", () => {
  const pool = [achBrinks("2026-03-30", 165.00, "300326")];   // retiro diez dias despues del asiento
  eq(achDelCamionConResto(pool, efAsiento("2026-03-20", 166.92), 10, 0.01), null,
     "el retiro no corresponde al asiento");
});

/* Y el guard del tamano: si lo que falta no es un redondeo sino plata de verdad, no se parte. Un resto
   grande significa que ese ACH no es el de este asiento, o que falta otro movimiento entero. */
test("si lo que falta no tiene tamaño de redondeo, no se parte", () => {
  const pool = [achBrinks("2026-03-23", 100.00, "220326")];   // faltarian 66.92, no es redondeo
  eq(achDelCamionConResto(pool, efAsiento("2026-03-20", 166.92), 10, 0.01), null,
     "66.92 no es el redondeo de un depósito");
});

/* ── Las lineas del efectivo no las consume el cotejo general ───────────────────────────
   El cotejo general del Paso 2 (depositos, cheques, tarjetas) y la seccion de efectivo comparten el pool de
   creditos, y el general corre primero. En junio de 2026 una linea de 1.92 menos al arrancar le hizo armar
   otra combinacion y se llevo los SIETE ACH de Brinks y redondeos de principio de mes: el efectivo del 1,
   2, 3 y 6 de junio llego a su turno sin nada con que cuadrar y salieron cuatro diferencias FALSAS, todas
   con su plata completa en el banco.
   Un ACH de Brinks es efectivo del camion por definicion. El Paso 3 ya lo separa asi —esEfectivoConNombre
   lo deja fuera de la pasada 4, "si no, un Brinks de 38.17 se comeria la remision de tarjeta de 38.17 del
   mismo dia"—; esto es lo mismo, en el Paso 2.
   El redondeo NO se reserva, y es a proposito: reservarlo le quitaba al cotejo general lineas que usa para
   armar los acumulados de fin de mes, y el Yappy de 4,198.23 de mayo dejaba de cuadrar. */
test("un ACH de Brinks queda reservado para el efectivo", () => {
  eq(reservadoParaEfectivo("Ach De Brinks Panama, S.A. - D08563bsafe 270326 David", 330.00), true);
  eq(reservadoParaEfectivo("Ach De Brink S Panama S.A. - D08563bsafe 020626 David", 30.00), true);
});
test("el redondeo y los demás créditos siguen disponibles para el cotejo general", () => {
  eq(reservadoParaEfectivo("Descripción", 1.92), false, "el redondeo no se reserva: el Yappy acumulado lo necesita");
  eq(reservadoParaEfectivo("DEPOSITO", 500.00), false);
  eq(reservadoParaEfectivo("Remision Clave 016005605", 253.82), false);
  eq(reservadoParaEfectivo("Remisión V/Mc 016005605 Liq. No. 3884415", 1221.64), false);
});

/* ── El resto de un redondeo tiene ventana larga, y la conserva entre meses ──────────────────
   El banco acredita el redondeo cuando quiere: el 1.92 del 20-mar-2026 entro el 3 de junio, a 75 dias
   habiles — cinco veces la ventana del efectivo. Y el motivo tiene que CONSERVARSE en cada salto: con el
   motivo perdido en abril, en junio la partida volvia a la ventana de 15 dias y nunca alcanzaba su linea. */
test("el resto de un redondeo lleva ventana larga", () => {
  eq(ventanaTransito({ concepto:"DEPOSITO BRINKS DEL 20/03/2026", restoRedondeo:true }), 150);
  eq(ventanaTransito({ concepto:"DEPOSITO BRINKS DEL 20/03/2026" }), 15, "el efectivo normal no la recibe");
});
test("el motivo del resto de redondeo se conserva al volver a viajar", () => {
  const tr = [{ fecha:"2026-03-20", banco:"STG", monto:1.92, sentido:"credito", restoRedondeo:true,
                concepto:"DEPOSITO BRINKS DEL 20/03/2026", comprobante:"ME-00000001895" }];
  const h = paso0(tr, [], [], null, 7, 0.01);          // sin estado: no puede compensar, vuelve a viajar
  const p = h.filter(function(x){ return esEnTransito(x) && Math.abs(x.monto - 1.92) < 0.01; });
  eq(p.length, 1);
  eq(/falta el redondeo/i.test(p[0].motivo || ""), true,
     "el motivo viaja: es lo que le da la ventana larga el mes siguiente");
});

/* Y la marca se LEE del motivo del resumen, no del importe, para que la ventana larga no se le regale a
   cualquier deposito de efectivo chico. */
test("la marca del resto de redondeo se lee de la columna Motivo", () => {
  const rows = [["Fecha","Banco","Monto","Concepto","Comprobante","Motivo","Crédito a Caja General","Desglose"],
                ["2026-03-20","STG",1.92,"DEPOSITO BRINKS DEL 20/03/2026","ME-00000001895","falta el redondeo — aún pendiente","pendiente",""],
                ["2026-03-21","STG",1.92,"DEPOSITO BRINKS DEL 21/03/2026","ME-00000001896","aún pendiente de compensar","pendiente",""]];
  const t = parseTransitoPrevio(rows);
  eq(t.length, 2);
  eq(t[0].restoRedondeo, true, "la que el app marcó");
  eq(t[1].restoRedondeo, false, "una pendiente cualquiera del mismo importe, no");
});

/* ── El cobro a un tercero puede registrarse DESPUES de que el banco lo acredita ──────────
   El Paso 3 filtra por sentido: "adelante" descarta creditos anteriores al asiento ("el banco no acredita
   antes del deposito") y "atras" descarta asientos posteriores al credito. El supuesto vale para un
   deposito propio —nadie deposita antes de registrarlo— pero NO para un cobro que llega por iniciativa de
   quien paga: el banco acredita cuando el tercero transfiere y contabilidad lo registra cuando se entera.
   El 232.15 de Tejar lo acredito St. Georges el 21-jul-2026 y el asiento RCP00248 es del 22 (digitado el
   23): salia como "no aparece registrado en el diario" teniendo su asiento exacto a UN dia. En el mismo
   mes el de 2,000.00 de Tejar si cuadraba, porque su RCP00252 es del mismo dia — la unica diferencia era
   la fecha.
   El discriminante es la referencia: el navegador del banco usa ME- para los asientos de caja, PAY para
   los pagos y RCP (fuente AR-PAY) para los recibos de COBRO. */
function reciboCobro(fecha, monto, ref){
  return { fecha:fecha, debito:monto, credito:0, referencia:ref, fila:1,
           descripcion:"TEJAR, S.A - Pago:" + ref + " CASH" };
}
function credTercero(fecha, monto, fila){
  return { fecha:fecha, debito:0, credito:monto, fila:fila||2,
           descripcion:"Pago De Cxc Y Cxp De Tejar A Petty" };
}
test("el cobro de un tercero cuadra con su recibo del día siguiente (232.15 de Tejar, 21-jul-2026)", () => {
  const c = conciliarBancoEstado([reciboCobro("2026-07-22", 232.15, "RCP00248")],
                                 [credTercero("2026-07-21", 232.15)], 7, 0.01, null);
  eq(c.faltanEnDiario.length, 0, "el recibo del 22 explica el crédito del 21");
  eq(c.faltanEnBanco.length, 0, "y el recibo tampoco queda suelto en el diario");
});

/* El guard de unicidad: con dos recibos del mismo importe en la ventana no se elige. Emparejar el
   equivocado deja huerfano al que de verdad le tocaba, que es el falso positivo de siempre. */
test("con dos recibos del mismo importe no se empareja", () => {
  const c = conciliarBancoEstado([reciboCobro("2026-07-22", 232.15, "RCP00248"),
                                  reciboCobro("2026-07-23", 232.15, "RCP00249")],
                                 [credTercero("2026-07-21", 232.15)], 7, 0.01, null);
  eq(c.faltanEnDiario.length, 1, "dos candidatos: no se adivina cuál");
});

/* Y el guard de fondo: la excusa del sentido es SOLO para los recibos de cobro. Un asiento de caja (ME-)
   posterior al credito sigue sin explicarlo — ahi el supuesto es correcto: el deposito se registra
   cuando se hace, no despues de que el banco lo acredita. */
test("un asiento de caja posterior al crédito no recibe la excusa del sentido", () => {
  const dep = { fecha:"2026-07-22", debito:232.15, credito:0, referencia:"ME-00000002001", fila:1,
                descripcion:"DEPOSITO POR TARJETA CLAVE STG DEL 22/07/2026" };
  const c = conciliarBancoEstado([dep], [credTercero("2026-07-21", 232.15)], 7, 0.01, null);
  eq(c.faltanEnDiario.length, 1, "solo los RCP pueden ir después del banco");
});

/* Y no se empareja por aproximación: 1:1 por el importe exacto, nunca una combinación. */
test("el recibo de cobro no se empareja por una suma de importes", () => {
  const c = conciliarBancoEstado([reciboCobro("2026-07-22", 200.00, "RCP00248"),
                                  reciboCobro("2026-07-22", 32.15, "RCP00249")],
                                 [credTercero("2026-07-21", 232.15)], 7, 0.01, null);
  eq(c.faltanEnDiario.length, 1, "200.00 + 32.15 no arma el crédito: solo 1:1 exacto");
});

/* ── Con importes iguales se empareja el MAS CERCANO en fecha ────────────────────────
   buscarCombinacion tomaba el PRIMER candidato del array que coincidia en importe. Con varios importes
   iguales en la ventana eso empareja en cascada y deja uno huerfano: en julio de 2026 los cuatro prestamos
   de Topy (1,000 el 3 y 2,000 el 15, 22 y 29) y sus cuatro creditos (1,000 el 3 y 2,000 el 16, 22 y 30)
   cuadran uno a uno, pero el recibo del 15 se llevo el credito del 22, el del 22 el del 30, y el credito
   del 16 salio como "no aparece registrado en el diario" con su recibo exacto a UN dia.
   Es el mismo problema del ACH del retiro del 13-may: importes intercambiables y uno se va al dia
   equivocado dejando huerfano al que le tocaba. combinacionMasCercana ya elegia por distancia minima; este
   criterio nunca habia llegado a buscarCombinacion. */
function pago(fecha, monto, ref){
  return { fecha:fecha, monto:monto, referencia:ref, usado:false,
           descripcion:"Confecciones Topy / prestamo interno - Pago:" + ref + " CASH" };
}
test("con tres importes iguales se elige el más cercano en fecha (Topy, julio 2026)", () => {
  const pool = [pago("2026-07-22", 2000.00, "RCP00249"),   // el orden del array pone este primero
                pago("2026-07-15", 2000.00, "RCP00245"),
                pago("2026-07-29", 2000.00, "RCP00250")];
  const c = buscarCombinacion(pool, "2026-07-16", 2000.00, 7, 0.01, null);
  eq(c.length, 1);
  eq(pool[c[0]].referencia, "RCP00245", "el del 15 está a un día del 16; el del 22 a cuatro");
});

/* Y los cuatro pares completos cuadran sin dejar ninguno huerfano. */
test("los cuatro préstamos de Topy cuadran uno a uno", () => {
  const dia = [["2026-07-03",1000,"RCP00251"],["2026-07-15",2000,"RCP00245"],
               ["2026-07-22",2000,"RCP00249"],["2026-07-29",2000,"RCP00250"]]
    .map(function(p, i){ return { fecha:p[0], debito:p[1], credito:0, referencia:p[2], fila:i+1,
      descripcion:"Confecciones Topy / prestamo interno - Pago:" + p[2] + " CASH" }; });
  const est = [["2026-07-03",1000],["2026-07-16",2000],["2026-07-22",2000],["2026-07-30",2000]]
    .map(function(p, i){ return { fecha:p[0], debito:0, credito:p[1], fila:100+i,
      descripcion:"Abono De Topy A Petty Pi" }; });
  const c = conciliarBancoEstado(dia, est, 7, 0.01, null);
  eq(c.faltanEnDiario.length, 0, "ningún crédito queda sin asiento");
  eq(c.faltanEnBanco.length, 0, "ningún asiento queda sin crédito");
});

/* El guard: la cercania decide entre candidatos del mismo importe, pero NO afloja la ventana ni el
   sentido. Un candidato fuera de la ventana sigue fuera, por cerca que sea el resto. */
test("la cercanía no afloja la ventana", () => {
  const pool = [pago("2026-08-20", 2000.00, "RCP00260")];   // a mas de 7 dias habiles
  eq(buscarCombinacion(pool, "2026-07-16", 2000.00, 7, 0.01, null), null);
});

/* ── Un cheque tampoco llega siempre al banco como "DEPOSITO" ─────────────────────
   St. Georges deja la fila sin texto y escribe el encabezado "Descripcion". Ya estaba visto para el
   efectivo, pero ahi son centavos (el redondeo del deposito) y aca puede ser cualquier importe: el cheque
   de Farid Salmanzadeh por 1,068.00 entro asi el 15-jul-2026, con su asiento ME-00000001998 del mismo dia.
   Sin reconocerlo, el mismo movimiento se reportaba DOS VECES mal: el cheque del diario salia como
   "pendiente por cambiar" habiendo clareado, y su credito del estado quedaba huerfano, asi que el Paso 3
   lo daba como no registrado en el diario. */
function chequeDiario(fecha, monto, ref){
  return { fecha:fecha, debito:monto, credito:0, referencia:ref, fila:1,
           descripcion:"DEP DE CK DE FARID SALMZANDEH" };
}
test("el cheque que el banco acredita sin texto clarea (1,068.00 del 15-jul-2026)", () => {
  const diario = [chequeDiario("2026-07-15", 1068.00, "ME-00000001998")];
  const estado = [{ fecha:"2026-07-15", debito:0, credito:1068.00, descripcion:"Descripción", fila:2 }];
  const h = [];
  conciliarChequesPaso3(diario, estado, [], null, 0.01, "STG", h, null, false);
  eq(h.filter(function(x){ return /pendiente por cambiar/.test(x.motivo || ""); }).length, 0,
     "el cheque clareó: no queda pendiente por cambiar");
  eq(!!diario[0]._chqUsado, true, "el asiento se aparta");
  eq(!!estado[0]._chqUsado, true, "y su crédito también: si no, el Paso 3 lo reporta huérfano");
});

/* El guard: las lineas sin descripcion CHICAS se quedan afuera. Son el redondeo del efectivo, y meterlas
   aca le daria a buscarSubsetSuma centavos de cualquier fecha con los que armar un importe — el falso
   positivo del 5.85 de enero, que costo tres depositos huerfanos. */
test("los redondeos chicos no entran al pool de cheques", () => {
  const diario = [chequeDiario("2026-07-15", 7.00, "ME-00000001998")];
  const estado = [{ fecha:"2026-07-15", debito:0, credito:3.00, descripcion:"Descripción", fila:2 },
                  { fecha:"2026-07-16", debito:0, credito:4.00, descripcion:"Descripción", fila:3 }];
  const h = [];
  conciliarChequesPaso3(diario, estado, [], null, 0.01, "STG", h, null, false);
  eq(h.filter(function(x){ return /pendiente por cambiar/.test(x.motivo || ""); }).length, 1,
     "3.00 + 4.00 no arma el cheque de 7.00: esos centavos son del efectivo");
  eq(!!estado[0]._chqUsado, false);
  eq(!!estado[1]._chqUsado, false);
});

/* Y la que SI dice DEPOSITO sigue funcionando como siempre. */
test("el cheque acreditado como DEPOSITO clarea igual", () => {
  const diario = [chequeDiario("2026-07-15", 1068.00, "ME-00000001998")];
  const estado = [{ fecha:"2026-07-16", debito:0, credito:1068.00, descripcion:"DEPOSITO", fila:2 }];
  const h = [];
  conciliarChequesPaso3(diario, estado, [], null, 0.01, "STG", h, null, false);
  eq(h.filter(function(x){ return /pendiente por cambiar/.test(x.motivo || ""); }).length, 0);
  eq(!!estado[0]._chqUsado, true);
});

/* ── La devolucion de un deposito mal enviado alcanza partidas viejas ─────────────────
   Un deposito enviado a la cuenta equivocada puede tardar MESES en volver, y mientras tanto la partida
   viaja en el resumen. El 27-may-2026 St. Georges devolvio 11.70 en UNA linea ("Blvd A Petty Dev De Dep
   Mal Enviado") que son dos partidas de 5.85: la del 27-may y la del 6-DIC-2025, a 172 dias habiles, once
   veces la ventana del transito.
   La senal se lee del BANCO porque los asientos no la traen: uno dice "REE DEPOSITO DE BLVD ENVIADO POR
   ERROR" pero el otro dice solo "deposito en transito".
   Nota: esto NO cierra el caso real de mayo de 2026, porque ahi la partida del 27-may nace en el propio
   mes (la genera el Paso 2) y el Paso 0 solo recibe la de diciembre — las dos piezas nunca coinciden en un
   mismo mes. Sirve cuando las dos vienen del resumen, que es el caso normal. */
test("la devolución junta dos partidas de 5.85 separadas por cinco meses", () => {
  const tr = [{ fecha:"2026-05-27", banco:"STG", monto:5.85, sentido:"credito", comprobante:"ME-00000001958",
                concepto:"REE DEPOSITO DE BLVD ENVIADO POR ERROR DE 12/1/2026 POR 5.85" },
              { fecha:"2025-12-06", banco:"STG", monto:5.85, sentido:"credito", comprobante:"ME-00000001799",
                concepto:"deposito en transito" }];
  const est = [{ fecha:"2026-05-27", debito:0, credito:11.70, fila:22,
                 descripcion:"Blvd A Petty Dev De Dep Mal Enviado" }];
  const r = consumirTransitoPrevio(tr, { STG:est, Banistmo:[] }, 0.01);
  eq(r.compensadas.length, 2, "las dos compensan contra la devolución");
  eq(r.pendientes.length, 0);
});

/* El guard de unicidad: con una ventana de un ano, varias partidas chicas armarian el importe de muchas
   maneras. Si hay mas de una combinacion no se elige ninguna. */
test("si la devolución se puede armar de dos maneras, no se compensa", () => {
  const tr = [["2026-05-20",5.85],["2025-12-06",5.85],["2026-01-15",11.70]].map(function(p, i){
    return { fecha:p[0], banco:"STG", monto:p[1], sentido:"credito", concepto:"deposito en transito",
             comprobante:"ME-" + (1800 + i) }; });
  const est = [{ fecha:"2026-05-27", debito:0, credito:11.70, fila:22,
                 descripcion:"Blvd A Petty Dev De Dep Mal Enviado" }];
  const r = consumirTransitoPrevio(tr, { STG:est, Banistmo:[] }, 0.01);
  eq(r.compensadas.length, 0, "11.70 sale de la partida sola o de los dos 5.85: no se adivina");
  eq(r.pendientes.length, 3);
});

/* Y la ventana larga es SOLO para la devolucion: un credito normal sigue con la ventana de su tipo, asi
   que no alcanza una partida de hace cinco meses. */
test("un crédito normal no alcanza partidas de hace cinco meses", () => {
  const tr = [{ fecha:"2025-12-06", banco:"STG", monto:11.70, sentido:"credito",
                concepto:"deposito en transito", comprobante:"ME-00000001799" }];
  const est = [{ fecha:"2026-05-27", debito:0, credito:11.70, descripcion:"DEPOSITO", fila:22 }];
  const r = consumirTransitoPrevio(tr, { STG:est, Banistmo:[] }, 0.01);
  eq(r.pendientes.length, 1, "sin señal de devolución, la ventana del tránsito manda");
});

/* ── El efectivo del Paso 0 es ACH + redondeo, y caen en dias distintos ───────────────
   comboMismoDia no junta lineas de fechas distintas, y su restriccion existe por una razon buena: sin ella
   un importe chico se arma con centavos de cualquier fecha — el falso positivo del 5.85 de enero. Pero el
   efectivo de un dia ES un ACH mas su redondeo, y esas piezas caen en dias distintos: el 324.32 del
   31-mar-2026 son 320.00 del ACH del 2-abr (retiro 01/04) mas 4.32 de redondeo del 1-abr. El redondeo
   entro el dia del RETIRO y el ACH dos dias despues, que es el ciclo del camion.
   El Paso 2 ya sabia esto (redondeoNoPosteriorAlACH); al Paso 0 no habia llegado. */
function trEfectivo(fecha, monto, ref){
  return { fecha:fecha, banco:"STG", monto:monto, sentido:"credito", comprobante:ref,
           concepto:"DEPOSITO BRINKS DEL " + fecha };
}
function credAch(fecha, monto, retiro){
  return { fecha:fecha, debito:0, credito:monto,
           descripcion:"Ach De Brinks Panama, S.A. - D08563bsafe " + retiro + " David" };
}
function credRed(fecha, monto){ return { fecha:fecha, debito:0, credito:monto, descripcion:"Descripción" }; }
test("el efectivo cuadra con su ACH y su redondeo de días distintos (324.32 del 31-mar-2026)", () => {
  const tr = [trEfectivo("2026-03-31", 324.32, "ME-00000001906")];
  const est = [credRed("2026-04-01", 2.43), credRed("2026-04-01", 31.40), credRed("2026-04-01", 4.32),
               credAch("2026-04-01", 295.00, "310326"), credAch("2026-04-02", 320.00, "010426")];
  const r = consumirTransitoPrevio(tr, { STG:est, Banistmo:[] }, 0.01);
  eq(r.compensadas.length, 1, "320.00 del 2-abr + 4.32 del 1-abr = 324.32");
  eq(r.pendientes.length, 0);
});

/* El guard del orden: el redondeo acompana a su ACH, asi que no puede ser POSTERIOR. Si lo fuera, se
   estaria tomando el redondeo de un deposito que todavia no ocurrio. */
test("el redondeo posterior al ACH no completa el efectivo", () => {
  const tr = [trEfectivo("2026-03-31", 324.32, "ME-00000001906")];
  const est = [credAch("2026-04-01", 320.00, "310326"), credRed("2026-04-03", 4.32)];
  const r = consumirTransitoPrevio(tr, { STG:est, Banistmo:[] }, 0.01);
  eq(r.pendientes.length, 1, "el redondeo del 3 no es de este ACH del 1");
});

/* El guard de unicidad entre ACH: con dos que cuadren no se elige. Tomar el equivocado deja huerfano al
   que de verdad le tocaba, que es el problema del ACH del retiro del 13-may. */
test("con dos ACH que cuadran no se parte el efectivo", () => {
  const tr = [trEfectivo("2026-03-31", 324.32, "ME-00000001906")];
  /* Dos detalles del armado, que costaron un test mal hecho:
     - las piezas van en dias DISTINTOS, porque si no comboMismoDia las cuadra antes y no se ejercita este
       guard;
     - los DOS restos tienen que ser de tamano de redondeo (<= 20). Con un resto de 24.32 el segundo ACH
       no tiene con que completarse y no hay ambiguedad que probar. */
  const est = [credRed("2026-04-01", 4.32), credRed("2026-04-01", 14.32),
               credAch("2026-04-02", 320.00, "010426"), credAch("2026-04-03", 310.00, "020426")];
  const r = consumirTransitoPrevio(tr, { STG:est, Banistmo:[] }, 0.01);
  eq(r.pendientes.length, 1, "320+4.32 y 310+14.32 dan lo mismo: no se adivina");
});

/* Y el guard del tamano: una linea sin descripcion GRANDE no es redondeo (puede ser un cheque, ver
   conciliarChequesPaso3), asi que no completa un ACH. */
test("una línea sin descripción grande no hace de redondeo", () => {
  const tr = [trEfectivo("2026-03-31", 420.00, "ME-00000001906")];
  const est = [credRed("2026-04-01", 100.00), credAch("2026-04-02", 320.00, "010426")];
  const r = consumirTransitoPrevio(tr, { STG:est, Banistmo:[] }, 0.01);
  eq(r.pendientes.length, 1, "100.00 no es el redondeo de un depósito");
});

/* ---- Cuentas bancarias adicionales: STG Super y STG Bordados ----
   Dos cuentas mas de St. Georges, con las mismas funciones que las demas en el Paso 2 y el Paso 3. Lo
   que hay que congelar es el RUTEO, porque el nombre de las dos contiene "GEORGE": sin mirar la cuenta
   antes del banco base, toda su plata se iria a la cuenta principal de St. Georges y las tres quedarian
   mal — la principal con depositos que no son suyos y las otras dos sin los que si. */
test("una cuenta extra se rutea a SU cuenta, no al banco base", () => {
  eq(clasificarBancoPorTexto("DEPOSITO POR TARJETA CLAVE ST. GEORGES BORDADOS DEL 5/10/2026"), "STG Bordados");
  eq(clasificarBancoPorTexto("DEPOSITO BRINKS STG SUPER DEL 5/10/2026"), "STG Super");
  // Y la cuenta principal sigue siendo la principal: la extra no se lleva lo que no es suyo.
  eq(clasificarBancoPorTexto("DEPOSITO POR TARJETA CLAVE ST. GEORGES BANK DEL 5/10/2026"), "STG");
  eq(clasificarBancoPorTexto("DEPOSITO BTS DEL 5/10/2026"), "Banistmo");
});

/* El guard de la sena: "SUPER" puede ser un TERCERO ("SUPER 99" es un cliente), asi que sola no alcanza
   — se exige la mencion del banco base. Sin base la linea queda SIN banco, que es lo que se quiere:
   el paso la reporta en vez de mandar la plata a una cuenta adivinada. */
test("la seña sola no manda plata a la cuenta extra", () => {
  eq(clasificarBancoPorTexto("PAGO DE SUPER 99, S.A. RCP00251"), null, "sin banco base no se rutea");
  eq(clasificarBancoPorTexto("COBRO A BORDADOS DEL ISTMO"), null);
  // Y la sena es palabra completa: SUPERMERCADO no es la cuenta Super.
  eq(clasificarBancoPorTexto("DEPOSITO STG SUPERMERCADO EL DORADO"), "STG", "SUPERMERCADO no es Super");
});

/* El navegador se identifica por su NOMBRE DE CUENTA, donde la sena sola si alcanza (lo escribe
   contabilidad, no hay texto de tercero). Sin esto el archivo de Bordados se identificaba como el
   navegador de St. Georges y la casilla correcta lo rechazaba por "no corresponde". */
test("el navegador de una cuenta extra se identifica por su cuenta", () => {
  const cab = ["Account", "Fecha", "Referencia", "Descripcion", "Debito", "Credito"];
  eq(identificarArchivo([cab, ["[1.1.1.07] ST GEORGES BORDADOS", "05/10/2026", "ME-1", "x", 0, 10]]),
     "diarioStgBordados");
  eq(identificarArchivo([cab, ["[1.1.1.06] ST GEORGES SUPER", "05/10/2026", "ME-1", "x", 0, 10]]),
     "diarioStgSuper");
  // La cuenta principal no se confunde con las extra.
  eq(identificarArchivo([cab, ["[1.1.1.05] ST GEORGE BANK", "05/10/2026", "ME-1", "x", 0, 10]]),
     "diarioStg");
});

/* Paso 2: el deposito que Caja General manda a una cuenta extra se coteja contra EL ESTADO DE ESA
   CUENTA. El estado de la cuenta principal tiene el mismo importe el mismo dia a proposito: si el
   ruteo fallara, cuadraria contra el equivocado y las dos cuentas quedarian mal. */
test("el Paso 2 coteja la cuenta extra contra su propio estado", () => {
  const diario = [
    { fecha: "2026-10-05", debito: 0, credito: 250.00, descripcion: "DEPOSITO POR TARJETA CLAVE ST. GEORGES SUPER DEL 05/10/2026", referencia: "ME-00000002100", fila: 2 }
  ];
  const estPrincipal = [{ fecha: "2026-10-05", debito: 0, credito: 250.00, descripcion: "Remision Clave", fila: 9 }];
  const estSuper     = [{ fecha: "2026-10-05", debito: 0, credito: 250.00, descripcion: "Remision Clave", fila: 4 }];
  const h = paso2(diario, [], estPrincipal, null, null, null, 7, 0.01, null, null, null,
                  { "STG Super": estSuper });
  eq(contarRojas(h), 0, "cuadra contra el estado de Super");
  // Sin el estado de Super no hay contra que cotejar: la partida tiene que SALIR, no cuadrar de prestado.
  const h2 = paso2(diario, [], estPrincipal, null, null, null, 7, 0.01, null, null, null, null);
  if (h2.filter(x => !esNoRojo(x) || (x.clase || "") === "en_transito").length === 0)
    throw new Error("sin el estado de la cuenta extra la partida no puede desaparecer");
});

/* Paso 3: la cuenta extra concilia diario vs estado igual que las demas, y solo si estan LOS DOS
   archivos (con uno solo no hay nada que conciliar). */
test("el Paso 3 concilia la cuenta extra con sus dos archivos", () => {
  const diarioSuper = [
    { fecha: "2026-10-06", debito: 0, credito: 80.00, descripcion: "DEPOSITO", referencia: "ME-00000002101", cuenta: "ST GEORGES SUPER", fila: 2 }
  ];
  const estSuper = [{ fecha: "2026-10-06", debito: 0, credito: 80.00, descripcion: "DEPOSITO", fila: 3 }];
  const ok = paso3([], [], [], [], null, null, 7, 0.01, null, null,
                   [{ nombre: "STG Super", diario: diarioSuper, estado: estSuper }]);
  eq(contarRojas(ok), 0, "diario y estado cuadran");

  // El credito del estado que el diario NO tiene sale como diferencia, con el nombre de SU cuenta.
  const estSobra = estSuper.concat([{ fecha: "2026-10-07", debito: 0, credito: 41.25, descripcion: "DEPOSITO", fila: 4 }]);
  const con = paso3([], [], [], [], null, null, 7, 0.01, null, null,
                    [{ nombre: "STG Super", diario: diarioSuper, estado: estSobra }]);
  const rojas = con.filter(x => !esNoRojo(x) && Math.abs(x.monto - 41.25) < 0.005);
  eq(rojas.length, 1, "el credito huerfano de la cuenta extra se reporta");
  eq(rojas[0].banco, "STG Super", "y dice de que cuenta es");

  // Con un solo archivo la cuenta se omite: el estado suelto no genera 41.25 diferencias falsas.
  const medio = paso3([], [], [], [], null, null, 7, 0.01, null, null,
                      [{ nombre: "STG Super", diario: null, estado: estSobra }]);
  eq(medio.filter(x => (x.banco || "") === "STG Super").length, 0, "sin navegador no se concilia");
});

/* Paso 0: una partida en transito de una cuenta extra tiene que poder COMPENSAR. Sin su estado de
   cuenta en el mapa de estados, esa partida no tendria contra que cuadrar y viajaria mes tras mes sin
   que nada lo delate — el mismo callejon sin salida que tuvo el efectivo antes de comboAchConRedondeo. */
test("el Paso 0 descarga una partida en tránsito de la cuenta extra", () => {
  const tr = [{ fecha: "2026-09-30", banco: "STG Bordados", monto: 133.40, sentido: "credito",
                comprobante: "ME-00000002090", concepto: "DEPOSITO POR TARJETA CLAVE ST. GEORGES BORDADOS DEL 30/9/2026" }];
  const est = [{ fecha: "2026-10-01", debito: 0, credito: 133.40, descripcion: "Remision Clave", fila: 3 }];
  const con = paso0(tr, [], [], null, 7, 0.01, { "STG Bordados": est });
  eq(recolectarEnTransito(con).filter(x => Math.abs(x.monto - 133.40) < 0.005).length, 0, "compensó");
  /* Y el caso que de verdad pasa: los estados principales estan subidos y el de la cuenta extra no. La
     partida no tiene contra que compensar, asi que NO puede desaparecer — el paso tiene que decir que
     falta ese estado, no dejar el resultado en cero como si estuviera cuadrado. Y el mensaje tiene que
     mandar a subir el estado, no a "corregir la columna Banco": la app si conoce esta cuenta. */
  const otro = [{ fecha: "2026-10-01", debito: 0, credito: 9.99, descripcion: "DEPOSITO", fila: 2 }];
  const sin = paso0(tr, otro, otro, null, 7, 0.01, null);
  const av = sin.filter(x => x.motivo === "cuenta sin estado de cuenta");
  eq(av.length, 1, "avisa que falta el estado de esa cuenta");
  eq(av[0].banco, "STG Bordados");
  cerca(av[0].monto, 133.40);
  eq(/banco que no reconozco/.test(av[0].texto), false, "la cuenta se reconoce; lo que falta es el estado");
  eq(sin.filter(x => x.motivo === "banco no reconocido").length, 0);
});

/* ---- El hueco silencioso que abrieron las cuentas opcionales ----
   El cotejo del Paso 2 recorre los bancos que tienen estado de cuenta, asi que un credito de Caja
   General ruteado a un banco que NO esta en ese mapa no lo miraba nadie: no cuadraba, no quedaba
   pendiente y no salia en ninguna parte. El paso podia terminar en CERO DIFERENCIAS con esa plata
   afuera. Ya pasaba con Banco General — todo lo que dice YAPPY se rutea ahi — y no se habia notado
   porque su estado siempre se sube. */
test("el Paso 2 no se come la plata de un banco sin estado de cuenta", () => {
  const diario = [
    { fecha: "2026-10-05", debito: 0, credito: 412.00, descripcion: "DEPOSITOS POR YAPPY DEL 05/10/2026", referencia: "ME-00000002102", fila: 2 }
  ];
  const h = paso2(diario, [], [], null, null, null, 7, 0.01, null, null, null, null);
  const av = h.filter(x => x.motivo === "banco sin estado de cuenta");
  eq(av.length, 1, "no puede desaparecer en silencio");
  eq(av[0].banco, "Banco General", "el Yappy se rutea a Banco General");
  cerca(av[0].monto, 412.00);
  eq(esNoRojo(av[0]), false, "es una diferencia: el resultado del paso esta incompleto");
  // Con el estado subido no hay aviso: el cotejo normal se encarga.
  const est = [{ fecha: "2026-10-05", debito: 0, credito: 412.00, descripcion: "DEPOSITO YAPPY", fila: 3 }];
  const h2 = paso2(diario, [], [], est, null, null, 7, 0.01, null, null, null, null);
  eq(h2.filter(x => x.motivo === "banco sin estado de cuenta").length, 0);
  eq(contarRojas(h2), 0);
});

/* ---- El estado de cuenta puede venir partido por mes, una hoja por mes ----
   La banca exporta el mes y nada mas, pero un archivo armado a mano puede traer el año entero. Shopping
   mando dos asi en enero de 2026: el de Bordados con 843 lineas de enero a septiembre en la primera hoja
   (y "Ene 2026" al lado con las 118 de enero), y el de Super con la primera hoja de JULIO (y "Enero 2026"
   al lado). Leyendo la primera hoja se le metian al cotejo del mes 725 lineas de otros meses, o el mes
   equivocado entero. */
function hojaStg(filas){
  var r = [["Fecha","Descripci\u00f3n","D\u00e9bitos(-)","Cr\u00e9ditos(+)","Balance"]];
  filas.forEach(function(f){ r.push([f[0], f[1]||"DEPOSITO", 0, f[2], 0]); });
  return r;
}
function libro(hojas){                       // {nombre: rows}, la primera es la que la app leeria
  var nombres = Object.keys(hojas);
  var primera = hojas[nombres[0]];
  primera.hojas = hojas;
  return primera;
}
function conMes(ym, fn){                     // fija el mes de trabajo y lo repone
  var prev = MES_TRABAJO, prevH = HOJAS_ELEGIDAS;
  MES_TRABAJO = ym; HOJAS_ELEGIDAS = [];
  try { return fn(); } finally { MES_TRABAJO = prev; HOJAS_ELEGIDAS = prevH; }
}

test("se lee la hoja del mes cuando la primera mezcla meses", () => {
  const lib = libro({
    "Todo":      hojaStg([["2026-01-05",null,10], ["2026-01-06",null,20], ["2026-02-05",null,99], ["2026-03-05",null,98]]),
    "Ene 2026":  hojaStg([["2026-01-05",null,10], ["2026-01-06",null,20]])
  });
  conMes("2026-01", () => {
    const e = parseEstadoCuenta(lib, "stg");
    eq(e.length, 2, "solo las dos lineas de enero");
    cerca(e.reduce((a,x)=>a+x.credito,0), 30);
    eq(HOJAS_ELEGIDAS.length, 1, "y se reporta que se cambio de hoja");
    eq(HOJAS_ELEGIDAS[0].hoja, "Ene 2026");
    eq(HOJAS_ELEGIDAS[0].motivo, "mezcla");
  });
});

/* El caso de Super: la primera hoja no mezcla nada, es de OTRO mes. No hay lineas del mes con que
   comparar, asi que el conteo no aplica — pero la hoja del mes existe y es la que corresponde leer. */
test("se lee la hoja del mes cuando la primera es de otro mes", () => {
  const lib = libro({
    "Julio 2026":  hojaStg([["2026-07-05",null,55], ["2026-07-06",null,66]]),
    "Enero 2026":  hojaStg([["2026-01-05",null,10], ["2026-01-06",null,20]])
  });
  conMes("2026-01", () => {
    const e = parseEstadoCuenta(lib, "stg");
    eq(e.length, 2);
    cerca(e.reduce((a,x)=>a+x.credito,0), 30, "las de enero, no las de julio");
    eq(HOJAS_ELEGIDAS[0].motivo, "otroMes");
  });
});

/* El guard que evita cambiar las cifras en silencio: si la hoja del mes NO trae las mismas lineas de ese
   mes que la hoja mezclada, las dos no dicen lo mismo y no se toca nada. */
test("si la hoja del mes no coincide en líneas, no se cambia", () => {
  const lib = libro({
    "Todo":      hojaStg([["2026-01-05",null,10], ["2026-01-06",null,20], ["2026-02-05",null,99]]),
    "Ene 2026":  hojaStg([["2026-01-05",null,10]])         // le falta una
  });
  conMes("2026-01", () => {
    const e = parseEstadoCuenta(lib, "stg");
    eq(e.length, 3, "se sigue leyendo la hoja mezclada");
    eq(HOJAS_ELEGIDAS.length, 0, "y no se reporta ningun cambio");
  });
});

/* Y el guard que preserva la leccion de BOUTI: si el libro no tiene NINGUNA hoja del mes de trabajo, no
   hay nada que elegir y el control de periodos tiene que gritar. Taparlo cambiando de hoja seria peor
   que el problema — BOUTI mando el estado de julio llamandolo enero y eso solo dio 159 rojas falsas. */
test("sin hoja del mes no se inventa nada", () => {
  const lib = libro({
    "Julio 2026":  hojaStg([["2026-07-05",null,55]]),
    "Agosto 2026": hojaStg([["2026-08-05",null,66]])
  });
  conMes("2026-01", () => {
    const e = parseEstadoCuenta(lib, "stg");
    eq(e.length, 1, "se lee la primera hoja, tal cual");
    cerca(e[0].credito, 55);
    eq(HOJAS_ELEGIDAS.length, 0);
  });
});

// Solucion UNICA, como en todo el resto: con dos hojas candidatas del mismo mes no se adivina.
test("con dos hojas del mismo mes no se elige ninguna", () => {
  const unaDeEnero = [["2026-01-05",null,10], ["2026-01-06",null,20]];
  const lib = libro({
    "Todo":        hojaStg(unaDeEnero.concat([["2026-02-05",null,99]])),
    "Ene 2026":    hojaStg(unaDeEnero),
    "Enero (bis)": hojaStg(unaDeEnero)
  });
  conMes("2026-01", () => {
    eq(parseEstadoCuenta(lib, "stg").length, 3, "se queda con la hoja mezclada");
    eq(HOJAS_ELEGIDAS.length, 0);
  });
});

/* Y el mes no se adivina: lo vota la MAYORIA de los archivos cargados, con la misma votacion que ya usa
   el control de periodos. Dos archivos de enero contra la primera hoja mezclada cuyo mes dominante es
   marzo: manda enero. */
test("el mes de trabajo lo votan los archivos, no el que viene mezclado", () => {
  const lib = libro({
    "Todo":      hojaStg([["2026-01-05",null,10], ["2026-03-05",null,98], ["2026-03-06",null,97], ["2026-03-07",null,96]]),
    "Ene 2026":  hojaStg([["2026-01-05",null,10]])
  });
  // DOS archivos votan enero contra UNO que vota marzo. El voto manda; los registros solo desempatan,
  // y aca marzo tiene MAS registros que cada uno de los de enero a proposito.
  const estBan = [["Cuenta","Fecha","Hora","Cheque","Descripci\u00f3n","D\u00e9bito","Cr\u00e9dito","Saldo","Signo"],
                  ["1","2026-01-10","00:00",0,"DEPOSITO",0,5,0,"C"],
                  ["1","2026-01-11","00:00",0,"DEPOSITO",0,6,0,"C"]];
  const raws = { estBanistmo: estBan, estBancoGeneral: estBan, estStg: lib };
  fijarMesTrabajo(raws);
  eq(MES_TRABAJO, "2026-01", "gana enero, que es el de la mayoria");
  HOJAS_ELEGIDAS = [];
  eq(parseEstadoCuenta(lib, "stg").length, 1, "y por eso se lee la hoja de enero");
  MES_TRABAJO = null; HOJAS_ELEGIDAS = [];
});

/* ---- El informe de cajeras tenia SU PROPIA copia del ruteo por banco ----
   Shopping va a agregarle columnas de Super y Bordados. Una que diga "Visa Sr.George Super" contiene
   "GEORGE", asi que iba a la cuenta PRINCIPAL de St. Georges; y una que diga solo "Visa Super" no nombra
   ningun banco y caia en colsFuera, o sea quedaba fuera del cotejo. En las dos formas la venta de la
   cuenta extra terminaba mal contada. Era la tercera copia del mismo ruteo — al tocar una, revisar las
   otras. */
test("el informe de cajeras rutea las columnas de las cuentas extra", () => {
  // Dos filas de encabezado, como el informe real: grupo arriba, banco/metodo abajo.
  const grupo = [null, null, null, "TARJETA", null, null, null];
  const sub   = ["Fecha", "Empresa", "Cajera", "Visa\nSr.George", "Visa\nSr.George Super",
                 "Clave\nSuper", "Visa\nBordados"];
  const rows = [grupo, sub,
                ["2026-01-05", "SHOPPING", "NORIS", 100, 200, 300, 400]];
  const r = parseReporteConsolidado(rows);
  function monto(banco, metodo){
    const f = r.filter(x => x.banco === banco && x.metodo === metodo);
    return f.reduce((a, x) => a + x.monto, 0);
  }
  cerca(monto("STG", "VISA"), 100, "la principal se queda solo con lo suyo");
  cerca(monto("STG Super", "VISA"), 200, "aunque la columna diga Sr.George Super");
  cerca(monto("STG Super", "CLAVE"), 300, "y aunque no nombre el banco");
  cerca(monto("STG Bordados", "VISA"), 400);
  // Ninguna de las tres puede quedar fuera del cotejo.
  eq(r.filter(x => x.banco === "STG").length, 1, "una sola columna es de la cuenta principal");
});

/* ---- Una columna que nombra DOS metodos no se adivina ----
   El bucle de metodos tomaba el PRIMERO de su lista que apareciera en el texto, asi que la columna
   "VISA CLAVE / SUPER" que mando Shopping —que es la columna de CLAVE— se leia como VISA: su venta se
   iba al metodo equivocado SIN AVISAR, el Paso 1 le pedia al banco una VISA que no existe y dejaba sin
   cotejar la CLAVE que si. Es el criterio de corregirErrata, que no corrige una palabra que esta igual
   de cerca de COMISION y de REMISION. */
test("una columna que nombra dos métodos no se adivina", () => {
  const rows = [[null, null, null, "TARJETA", null],
                ["Fecha", "Empresa", "Cajera", "Visa\nSr.George", "VISA CLAVE\nSr.George"],
                ["2026-01-05", "SHOPPING", "NORIS", 100, 250]];
  const r = parseReporteConsolidado(rows);
  eq(r.filter(x => x.metodo === "VISA").length, 1, "solo la columna que dice un metodo");
  cerca(r.filter(x => x.metodo === "VISA")[0].monto, 100, "los 250 NO se suman a la VISA");
  eq(r.filter(x => x.metodo === "CLAVE").length, 0, "y tampoco se adivina que son CLAVE");
  // Pero no desaparecen: la columna queda reportada, con los dos metodos que nombra.
  const amb = (r.sinMapear || []).filter(x => x.ambiguo);
  eq(amb.length, 1, "la columna se reporta");
  cerca(amb[0].total, 250);
  eq(amb[0].ambiguo.indexOf("VISA") >= 0 && amb[0].ambiguo.indexOf("CLAVE") >= 0, true, "y dice cuales son");
});

// Y el Paso 1 la saca como DIFERENCIA, no como informativo: esa venta si tiene que llegar al banco.
test("el Paso 1 reporta la columna ambigua como diferencia", () => {
  const rows = [[null, null, null, "TARJETA"],
                ["Fecha", "Empresa", "Cajera", "VISA CLAVE\nSr.George"],
                ["2026-01-05", "SHOPPING", "NORIS", 250]];
  const h = paso1(parseReporteConsolidado(rows), [], null, 0.01, null, null, null, {});
  const amb = h.filter(x => x.motivo === "columna ambigua");
  eq(amb.length, 1);
  eq(esNoRojo(amb[0]), false, "es roja: la venta queda sin cotear");
  cerca(amb[0].monto, 250);
  eq(/VISA y CLAVE/.test(amb[0].texto), true, "y el texto nombra los dos metodos");
});

/* ---- Una fecha en texto MM/DD salia con mes 13, 14, 15... ----
   La fecha en TEXTO pasaba derecho a toISODate(raw,false), que asume DD/MM sin mirar nada. La 2a pestana
   del informe de Shopping de enero de 2026 ("DESGOLCE DE CK") esta escrita en MM/DD, asi que
   "01/13/2026" salia como "2026-13-01". Un mes 13 no es una fecha y nadie se daba cuenta: esas 19 filas
   quedaban en un dia inexistente y, con sus pares del dia correcto, sacaban 54 diferencias falsas en el
   Paso 1 — 27 pares de igual importe y signo opuesto, neto CERO. */
test("una fecha imposible no se emite: el mes decide por aritmética", () => {
  // "01/13/2026" leido DD/MM daria mes 13: imposible, asi que solo puede ser el 13 de enero.
  eq(fechaReporteConsolidado("01/13/2026", []), "2026-01-13");
  // Y al reves sigue funcionando: "13/01/2026" solo puede ser DD/MM.
  eq(fechaReporteConsolidado("13/01/2026", []), "2026-01-13");
  // Con las dos orientaciones posibles no se adivina: queda la lectura DD/MM de siempre.
  eq(fechaReporteConsolidado("02/01/2026", []), "2026-01-02");
  // ...salvo que el mes dominante de la hoja lo decida.
  eq(fechaReporteConsolidado("02/01/2026", [2]), "2026-02-01");
});

/* La otra mitad: una hoja escrita en MM/DD no votaba NADA, asi que `meses` quedaba vacio y las celdas
   que llegan como Date de esa misma hoja se leian al reves (sin mes dominante se cae a la lectura tal
   cual). Si el SEGUNDO campo pasa de 12 no puede ser un mes, asi que el mes es el primero. */
test("una hoja escrita en MM/DD enseña su orientación", () => {
  const hoja = [["Fecha", "Monto"],
                ["01/13/2026", 10],     // MM/DD inequivoco: el 13 no es mes
                ["01/14/2026", 20],
                [new Date(2026, 1, 1), 30]];   // 1-feb como Date = "02/01" en el archivo
  const meses = mesesDominantesReporte(hoja, 0, 1);
  eq(JSON.stringify(meses), "[1]", "la hoja declara que su mes es enero");
  // Y con eso la celda Date se lee bien: es el 2 de enero, no el 1 de febrero.
  eq(fechaReporteConsolidado(hoja[3][0], meses), "2026-01-02");
  // Sin aprender la orientacion, `meses` quedaba vacio y esa misma celda daba el 1 de febrero.
  eq(fechaReporteConsolidado(hoja[3][0], []), "2026-02-01");
});

/* ---- El comprobante dice de que cuenta es cuando el texto no lo dice ----
   Caja General registra los depositos de una cuenta como "Deposito Contable: DP-00005410 Realizado Con:
   CASH": no nombra el banco ni la cuenta, asi que el ruteo por texto devolvia null y esas lineas caian
   al balon del efectivo, atribuido al banco VOTADO. En enero de 2026 de Shopping eran 175 lineas por
   B/ 141,038.76 contra la cuenta equivocada: el 96% de las rojas del Paso 2 y el 70% de las del Paso 1.
   El navegador de STG Super tenia las 175 con el MISMO comprobante y el MISMO importe, y ningun otro
   navegador tenia una sola linea DP-. */
function navDP(ref, monto, cuenta){
  return [["Account","Fecha","Referencia","Descripcion","Debito","Credito"],
          [cuenta, "2026-01-05", ref, "Deposito", monto, 0]];
}
test("el comprobante rutea el depósito a su cuenta", () => {
  const raws = { diarioStgSuper: navDP("DP-00005410", 2410, "[1.1.1.02] ST. GEORGE BANK (SUPER)") };
  fijarComprobantesDeBanco(raws);
  eq(clasificarBancoPorTexto("Deposito Contable: DP-00005410 Realizado Con: CASH"), "STG Super");
  // Un comprobante que no esta en ningun navegador sigue sin banco: no se inventa.
  eq(clasificarBancoPorTexto("Deposito Contable: DP-00009999 Realizado Con: CASH"), null);
  COMPROBANTE_BANCO = null;
});

test("el texto siempre gana sobre el comprobante", () => {
  const raws = { diarioStgSuper: navDP("DP-00005410", 2410, "[1.1.1.02] ST. GEORGE BANK (SUPER)") };
  fijarComprobantesDeBanco(raws);
  // La linea nombra Banistmo: ese es el banco, aunque el comprobante este mapeado a Super.
  eq(clasificarBancoPorTexto("DEPOSITO DE BANISTMO CK DP-00005410"), "Banistmo");
  COMPROBANTE_BANCO = null;
});

// Y el guard de siempre: un comprobante en DOS cuentas no se mapea.
test("un comprobante en dos cuentas no se adivina", () => {
  const raws = { diarioStgSuper:   navDP("DP-00005410", 2410, "[1.1.1.02] ST. GEORGE BANK (SUPER)"),
                 diarioStgBordados: navDP("DP-00005410", 2410, "[1.1.1.24] ST GEORGES - BORDADOS") };
  fijarComprobantesDeBanco(raws);
  eq(clasificarBancoPorTexto("Deposito Contable: DP-00005410 Realizado Con: CASH"), null);
  COMPROBANTE_BANCO = null;
});

/* Sin navegadores con comprobantes DP- el mapa queda VACIO y el ruteo es exactamente el de antes. Eso es
   lo que protege a las empresas cuyos asientos no usan esa serie (Petty usa ME- y PDN-). */
test("sin comprobantes DP- el ruteo no cambia", () => {
  fijarComprobantesDeBanco({ diarioStg: [["Account","Fecha","Referencia","Descripcion","Debito","Credito"],
                                         ["[1.1.1.10] ST. GEORGES BANK","2026-01-05","ME-00000001877","Deposito",100,0]] });
  eq(COMPROBANTE_BANCO, null, "el mapa no se arma");
  eq(clasificarBancoPorTexto("Deposito Contable: DP-00005410 Realizado Con: CASH"), null);
  eq(clasificarBancoPorTexto("DEPOSITO BRINKS DEL 29/9/2026"), null, "y lo de siempre sigue igual");
  eq(clasificarBancoPorTexto("DEPOSITO POR TARJETA CLAVE ST. GEORGES BANK"), "STG");
  COMPROBANTE_BANCO = null;
});

/* ---- El informe de VISA viene por AFILIADO ----
   VISA liquida por comercio afiliado, y una empresa con varias cuentas de St. Georges tiene un afiliado
   por cuenta. El informe consolidado suma los tres, asi que su neto diario no coincide con ninguna
   remision individual: en enero de 2026 de Shopping ninguno de los 30 netos aparecia en ningun estado
   (37 rojas por B/ 49,827.76 en el Paso 3) aunque la suma de las tres cuentas daba el total al centavo.
   Lo que lo resuelve es que la remision del estado NOMBRA el afiliado, y no solo en Shopping: en Petty
   tambien ("Remision V/Mc 016005605 Liq. No. 3992027"). Asi que el mapa afiliado -> cuenta lo declaran
   los datos de los dos lados, no una configuracion. */
function hojaVisa(afil, filas){
  const r = [["Sucursal","ID Sucursal","Terminal","Fecha","Monto Bruto","Ret. Imp","Comision","ITBMS"]];
  filas.forEach(f => r.push(["SHOPPING CENTER", afil, "T1", f[0], f[1], f[2], 0, 0]));
  return r;
}
function estRemis(afil, filas){
  const r = [["Fecha","Descripci\u00f3n","D\u00e9bitos(-)","Cr\u00e9ditos(+)","Balance"]];
  filas.forEach(f => r.push([f[0], "Remisi\u00f3n V/Mc " + afil + " Liq. No. 1234567", 0, f[1], 0]));
  return r;
}
test("el afiliado se lee de los dos lados", () => {
  eq(afiliadoDeRemision("Remisión V/Mc 016005613 Liq. No. 3768763"), "016005613");
  eq(afiliadoDeRemision("Remision Clave 123"), null, "sin 9 dígitos no hay afiliado");
  eq(afiliadoDeHojaVisa(hojaVisa("016026729", [["01/05/2026", 100, -3]]), "SUPER 016026729"), "016026729");
  // Y del encabezado del consolidado, que no trae columna ID Sucursal.
  const cons = [[" Comercio: SHOPPING CENTER BUILDING (016000317)"], [],
                ["Sucursal","Terminal","Fecha","Monto Bruto","Ret. Imp","Comision","ITBMS"]];
  eq(afiliadoDeHojaVisa(cons, "016000317"), "016000317");
});

test("cada cuenta recibe el informe de SU afiliado", () => {
  const visa = { hojas: {
    "PRINCIPAL 016005613": hojaVisa("016005613", [["01/05/2026", 100, -3]]),
    "SUPER 016026729":     hojaVisa("016026729", [["01/05/2026", 500, -11]])
  }};
  visa.hojas["PRINCIPAL 016005613"].hojas = visa.hojas;
  const estados = {
    "STG":        parseEstadoCuenta(estRemis("016005613", [["2026-01-05", 97]]), "stg"),
    "STG Super":  parseEstadoCuenta(estRemis("016026729", [["2026-01-05", 489]]), "stg")
  };
  const r = retVisaPorCuenta(visa.hojas["PRINCIPAL 016005613"], estados);
  eq(r.mapa["STG"], "016005613");
  eq(r.mapa["STG Super"], "016026729");
  cerca(r.porCuenta["STG"]["2026-01-05"], 3, "la retencion de la principal");
  cerca(r.porCuenta["STG Super"]["2026-01-05"], 11, "y la de Super, que antes no recibia ninguna");
});

/* El consolidado NO entra: sumado a las otras hojas contaria todo dos veces. Ninguna cuenta lo reclama
   -su afiliado no aparece en ninguna remision- asi que queda afuera, y se reporta. */
test("la hoja que ninguna cuenta reclama queda afuera y se reporta", () => {
  const visa = { hojas: {
    "CONSOLIDADO 016000317": hojaVisa("016000317", [["01/05/2026", 600, -14]]),
    "PRINCIPAL 016005613":   hojaVisa("016005613", [["01/05/2026", 100, -3]])
  }};
  visa.hojas["CONSOLIDADO 016000317"].hojas = visa.hojas;
  const estados = { "STG": parseEstadoCuenta(estRemis("016005613", [["2026-01-05", 97]]), "stg") };
  const r = retVisaPorCuenta(visa.hojas["CONSOLIDADO 016000317"], estados);
  eq(Object.keys(r.porCuenta).length, 1, "solo la cuenta que se pudo identificar");
  cerca(r.porCuenta["STG"]["2026-01-05"], 3);
  eq(r.hojasFuera.length, 1, "y el consolidado se reporta, no se silencia");
  eq(r.hojasFuera[0].afiliado, "016000317");
});

// El guard de siempre: si dos cuentas nombran el MISMO afiliado, no se sabe de cual es y no se mapea.
test("un afiliado reclamado por dos cuentas no se mapea", () => {
  const visa = { hojas: { "H": hojaVisa("016005613", [["01/05/2026", 100, -3]]) } };
  visa.hojas["H"].hojas = visa.hojas;
  const estados = {
    "STG":       parseEstadoCuenta(estRemis("016005613", [["2026-01-05", 97]]), "stg"),
    "STG Super": parseEstadoCuenta(estRemis("016005613", [["2026-01-06", 50]]), "stg")
  };
  const r = retVisaPorCuenta(visa.hojas["H"], estados);
  eq(Object.keys(r.porCuenta).length, 0, "ninguna lo recibe");
  eq(r.hojasFuera.length, 1);
});

/* =========================================================================
   PLANTILLA DE PAGOS — LA PLANTILLA MADRE
   Las cuentas de estas pruebas son FICTICIAS (conservan la forma de las reales): las de los
   beneficiarios no se guardan en el repositorio.
   ========================================================================= */
grupo("Plantilla de pagos — lectura de una línea");

// La forma limpia: cuenta, prefijo + nombre, banco.
test("línea limpia: cuenta, nombre sin el prefijo y banco", () => {
  const f = ppParsearLinea("0430000000001,PAGO DE PROVEEDOR Kenyi Graell,BG");
  eq(f.cuenta, "0430000000001"); eq(f.nombre, "Kenyi Graell"); eq(f.banco, "Banco General");
});
// Hallazgo: SUFECHI trae la coma ANTES del nombre ("PAGO DE PROVEEDOR,PEDRO MORALES"). Leído por posición,
// el nombre quedaba en el campo del banco y la línea salía sin nombre.
test("la coma antes del nombre no deja el nombre en el campo del banco", () => {
  const f = ppParsearLinea("0472000000002,PAGO DE PROVEEDOR,PEDRO MORALES");
  eq(f.nombre, "PEDRO MORALES"); eq(f.banco, "");
});
test("el banco pegado al nombre con un espacio se despega", () => {
  const f = ppParsearLinea("0395000000003,PAGO DE PROVEEDOR,IMPADOEL BG");
  eq(f.nombre, "IMPADOEL"); eq(f.banco, "Banco General");
  const g = ppParsearLinea("88137000004,PAGO DE PROVEEDOR CARMEN ROSA ARABA GLOBAL BANK");
  eq(g.nombre, "CARMEN ROSA ARABA"); eq(g.banco, "Global Bank");
});
// Solo del FINAL: en el medio no hay forma de saber si es el banco o parte del nombre.
test("un banco en el medio del nombre no se toca", () => {
  const f = ppParsearLinea("0430000000005,PAGO DE PROVEEDOR DANIEL MENDOZA BG INDUSTRIAS DNL");
  eq(f.nombre, "DANIEL MENDOZA BG INDUSTRIAS DNL"); eq(f.banco, "");
});
// Hallazgo: "PAGO DE PROVEEDOR BAC,6667.89" es un pago AL banco. Despegar "BAC" dejaba la línea sin nombre.
test("despegar el banco nunca deja el nombre vacío", () => {
  const f = ppParsearLinea("217000006,PAGO DE PROVEEDOR BAC,6667.89");
  eq(f.nombre, "BAC"); eq(f.montoViejo, "6667.89");
});
// En un traspaso el banco ES el concepto: sin el prefijo de proveedor no se despega nada.
test("sin «PAGO DE PROVEEDOR» el texto se conserva tal cual", () => {
  const f = ppParsearLinea("1200000007,TRASPASO A CALIZAS A CANAL BANK,5000.00 CALIZAS");
  eq(f.nombre, "TRASPASO A CALIZAS A CANAL BANK"); eq(f.conPrefijo, false); eq(f.montoViejo, "5000.00");
});
test("variantes del prefijo: «PAGO A», «PAGO, DE», doble coma y prefijo pegado al nombre", () => {
  eq(ppParsearLinea("0395000000008,PAGO A PROVEEDOR \tDISTRIBUIDORA IMPERIO BG").nombre, "DISTRIBUIDORA IMPERIO");
  eq(ppParsearLinea("104000009,PAGO, DE PROVEEDOR VENTAS Y MERCADEO,BAC").nombre, "VENTAS Y MERCADEO");
  eq(ppParsearLinea("104000010,,PAGO DE PROVEEDOR ADIPAN,BAC").nombre, "ADIPAN");
  eq(ppParsearLinea("010000000011, PAGO A PROVEEDOR GRUPO LIANA SA,BN").banco, "Banco Nacional");
  eq(ppParsearLinea("0100000012,PAGO DE PROVEEDOREL RANCHERITO S A,BANIS").nombre, "EL RANCHERITO S A");
});
// Hallazgo: REALTY trae "10000339780PAGO DE PROVEEDOR SERGIO GONZALEZ" — sin coma tras la cuenta.
test("la cuenta pegada al texto se lee y se avisa", () => {
  const f = ppParsearLinea("10000000013PAGO DE PROVEEDOR SERGIO GONZALEZ,BN NOTARIA");
  eq(f.cuenta, "10000000013"); eq(f.nombre, "SERGIO GONZALEZ"); eq(f.banco, "Banco Nacional"); eq(f.nota, "NOTARIA");
  eq(f.avisos.indexOf("cuentaPegada") !== -1, true);
});
// Hallazgo: 43 líneas traían el monto de una corrida anterior, pegado a cualquier cosa.
test("el monto de una corrida anterior se aparta, venga pegado a lo que venga", () => {
  const a = ppParsearLinea("0395000000014,PAGO DE PROVEEDOR ASOCIACION APEX,85.00BG");
  eq(a.nombre, "ASOCIACION APEX"); eq(a.montoViejo, "85.00"); eq(a.banco, "Banco General");
  const b = ppParsearLinea("0357000000015,PAGO DE PROVEEDOR,48.22VIVERO SARA CELY");
  eq(b.nombre, "VIVERO SARA CELY"); eq(b.montoViejo, "48.22");
  const c = ppParsearLinea("0330000000016,PAGO DE PROVEEDOR AGRO PRO PANAMA SA,16666.67");
  eq(c.nombre, "AGRO PRO PANAMA SA"); eq(c.montoViejo, "16666.67");
});
// La factura vieja al final del nombre: la app le va a pegar la del pago nuevo, y saldrían las dos.
test("la factura de una corrida anterior no queda en el nombre", () => {
  const a = ppParsearLinea("0442000000017,PAGO DE PROVEEDOR ALEXIS MONTENEGRO fact 605,BG");
  eq(a.nombre, "ALEXIS MONTENEGRO"); eq(a.facturaVieja, true);
  const b = ppParsearLinea("0430000000018,PAGO DE PROVEEDOR ANTHONY CHEN FACT,BG");
  eq(b.nombre, "ANTHONY CHEN"); eq(b.facturaVieja, true);
  eq(ppParsearLinea("0430000000019,PAGO DE PROVEEDOR FACTORY OUTLET,BG").facturaVieja, false);
});
test("«NO USAR» y «NO UTILIZAR ESTA CUENTA» bloquean la línea", () => {
  const a = ppParsearLinea("10500000020,PAGO DE PROVEEDOR MULTIBANK,6667.89 NO USAR");
  eq(a.noUsar, true); eq(a.nombre, "MULTIBANK");
  const b = ppParsearLinea("0342000000021,PAGO DE PROVEEDOR,ZAROSA BG NO UTILIZAR ESTA CUENTA");
  eq(b.noUsar, true); eq(b.nombre, "ZAROSA"); eq(b.banco, "Banco General");
});
test("el correo va a la nota, no al nombre", () => {
  const f = ppParsearLinea("0345000000022,PAGO DE PROVEEDOR PRESTA PANAMA KENIA GONZALEZ,BG COBROS@PRESTAPANAMA.COM...");
  eq(f.nombre, "PRESTA PANAMA KENIA GONZALEZ"); eq(f.banco, "Banco General"); eq(f.nota, "COBROS@PRESTAPANAMA.COM");
});
// "GENERAL", "CANAL", "MULTI" son palabras comunes: solo valen como banco cuando ocupan SOLAS su campo.
test("una forma ambigua del banco solo vale sola en su campo", () => {
  eq(ppParsearLinea("0312000000023,PAGO DE PROVEEDOR INTERMEDIC, GENERAL").banco, "Banco General");
  const f = ppParsearLinea("0312000000024,PAGO DE PROVEEDOR SERVICIOS EN GENERAL");
  eq(f.nombre, "SERVICIOS EN GENERAL"); eq(f.banco, "");
});
// El nombre va a un archivo separado por comas: una coma adentro le agregaría un campo.
test("el nombre nunca conserva una coma", () => {
  const f = ppParsearLinea("104000025,PAGO A PROVEEDOR Management Information System, S.A. BAC");
  eq(f.nombre, "Management Information System S.A"); eq(f.banco, "BAC");
  eq(f.nombre.indexOf(","), -1);
});
// Hallazgo: los .txt traen espacios duros (U+00A0) dentro de los nombres; comparados tal cual,
// "ETIPLAST DE PANAMA S A" eran dos proveedores distintos.
test("el espacio duro cuenta como espacio", () => {
  eq(ppParsearLinea("100000026,PAGO DE PROVEEDOR ETIPLAST DE PANAMA S A BAC").nombre, "ETIPLAST DE PANAMA S A");
});
// Lo que hay después de la última coma y no es un banco no se adivina: queda como nota y se reporta.
test("un último campo que no es banco queda fuera del nombre y marcado", () => {
  const f = ppParsearLinea("0442000000027,PAGO DE PROVEEDOR CC SERVICES,SA");
  eq(f.nombre, "CC SERVICES"); eq(f.sinReconocer, "SA");
});
test("lo que no empieza con una cuenta no es una línea de pago", () => eq(ppParsearLinea("SUFECHI"), null));

grupo("Plantilla de pagos — el archivo completo");

const ppArch = (nombre, lineas) => ({ nombre, texto: lineas.join("\r\n") });
const ppTipos = (r, tipo) => r.hallazgos.filter(h => h.tipo === tipo);

test("las empresas salen de los encabezados y cada línea queda en la suya", () => {
  const r = ppParsearPlantilla([ppArch("PLANTILLAS.txt", [
    "SUFECHI", "0752000000001,PAGO DE PROVEEDOR OVIDIO NUNEZ,BG", "", "",
    "SON IMPORT", "4010000002,PAGO DE PROVEEDOR GRUPO FOSTER CREDICORP BANK"])]);
  eq(r.empresas.join("|"), "SUFECHI|SON IMPORT");
  eq(r.filas.length, 2); eq(r.filas[1].empresa, "SON IMPORT"); eq(r.filas[1].banco, "Credicorp Bank");
  eq(r.hallazgos.length, 0, "un archivo limpio no reporta nada");
});
// Hallazgo: la plantilla de SUPER1 no trae encabezado. Sin esto sus 215 líneas no tenían empresa.
test("sin encabezado, la empresa sale del nombre del archivo y se avisa", () => {
  const r = ppParsearPlantilla([ppArch("PLANTILLA DE SUPER1 ACTUALIZADA.txt", ["104000003,PAGO DE PROVEEDOR NUTRIAMERICAS SA, BAC"])]);
  eq(r.filas[0].empresa, "SUPER1");
  eq(ppTipos(r, "empresaDeArchivo").length, 1);
  eq(ppEmpresaDeArchivo("22aaf866-PLANTILLA_DE_FARMACIA.txt").indexOf("FARMACIA") !== -1, true);
});
// Hallazgo: AP FARY termina en "0457000027", una línea cortada. No hay a quién pagarle.
test("una línea cortada (cuenta sin nombre) es una diferencia, no una fila", () => {
  const r = ppParsearPlantilla([ppArch("P.txt", ["AP FARY", "0457000004"])]);
  eq(r.filas.length, 0); eq(ppTipos(r, "sinNombre").length, 1); eq(r.hallazgos[0].clase, "diff");
});
/* Hallazgo: EMPRESAS CARBONE figura con 0313… en una empresa y 0312… en otra, y JOSUE MCPHEE con y sin el
   cero inicial. Al buscar por nombre habría que elegir una cuenta, y no hay con qué. */
test("el mismo nombre con dos cuentas es una diferencia, y dice en qué difieren", () => {
  const r = ppParsearPlantilla([ppArch("P.txt", [
    "SUFECHI",  "0313000000005,PAGO DE PROVEEDOR,EMPRESAS CARBONE SA",
    "SHOPPING", "0312000000005,PAGO DE PROVEEDOR EMPRESAS CARBONE,BG",
    "SUPER1",   "118000006,PAGO DE PROVEEDOR JOSUE MCPHEE,", "0118000006,PAGO DE PROVEEDOR JOSUE MCPHEE,BANISTMO"])]);
  const h = ppTipos(r, "nombreDosCuentas");
  eq(h.length, 2);
  eq(h[0].texto.indexOf("un solo dígito") !== -1, true, "Carbone");
  eq(h[1].texto.indexOf("ceros a la izquierda") !== -1, true, "McPhee");
  eq(r.filas.every(f => f.enConflicto), true, "las cuatro líneas quedan marcadas");
});
// Hallazgo: la cuenta de FELIPE MOTTA figura también como AVICOLAS ATHENAS. Uno de los dos está mal.
test("la misma cuenta con dos nombres que no se parecen es una diferencia", () => {
  const r = ppParsearPlantilla([ppArch("P.txt", ["SUPER1",
    "0302000000007,PAGO DE PROVEEDOR,FELIPE MOTTA BG", "0302000000007,PAGO DE PROVEEDOR AVICOLAS ATHENAS,"])]);
  eq(ppTipos(r, "cuentaDosNombres").length, 1);
});
/* ...pero una cuenta con varias PERSONAS es normal: PRESTA PANAMA cobra en una sola cuenta lo de ocho
   empleados, y el texto dice de quién es cada pago. Reportarlo taparía los conflictos de verdad. */
test("una financiera con varias personas en la misma cuenta no es un conflicto", () => {
  const r = ppParsearPlantilla([ppArch("P.txt", [
    "SHOPPING", "0345000000008,PAGO DE PROVEEDOR PRESTA PANAMA ALBERTO MONTEZUMA,",
    "BLVD",     "0345000000008,PAGO DE PROVEEDOR PRESTA PANAMA ARELYS SALDANA,BG",
    "BOUTI",    "0345000000008,PAGO DE PROVEEDOR PRESTA PANAMA KENIA GONZALEZ,BG"])]);
  eq(r.filas.length, 3, "las tres líneas se conservan: el nombre identifica a la persona");
  eq(r.hallazgos.length, 0);
});
test("«REPRICO», «REPRICO SA» y «REPRICO S A» son el mismo proveedor", () => {
  const r = ppParsearPlantilla([ppArch("P.txt", [
    "FARMACIA", "0324000000009,PAGO DE PROVEEDOR REPRICO, GENERAL",
    "SUPER1",   "0324000000009,PAGO DE PROVEEDOR REPRICO SA,BG",
    "BLVD",     "0324000000009,PAGO DE PROVEEDOR REPRICO S A,BG"])]);
  eq(r.hallazgos.length, 0);
});
test("la misma línea dos veces en una empresa queda una sola, y se dice", () => {
  const r = ppParsearPlantilla([ppArch("P.txt", ["SUPER1",
    "0402000000010,PAGO DE PROVEEDOR DISTRIBUIDORA LEVEL SA,BG", "0402000000010,PAGO DE PROVEEDOR DISTRIBUIDORA LEVEL SA,BG"])]);
  eq(r.filas.length, 1); eq(ppTipos(r, "duplicada").length, 1);
});
// Hallazgo: SON IMPORT y SOLDEMI aparecen dos veces como encabezado en el mismo archivo.
test("una empresa que aparece dos veces se junta y se avisa", () => {
  const r = ppParsearPlantilla([ppArch("P.txt", [
    "SOLDEMI", "0472000000011,PAGO DE PROVEEDOR JESUS LEDEZMA BEEPERS,BG",
    "REALTY",  "10000000012,PAGO DE PROVEEDOR,JUAN SILVERA BN",
    "SOLDEMI", "0301000000013,PAGO DE PROVEEDOR SEGURO SURAMERICAN SA"])]);
  eq(r.empresas.length, 2);
  eq(r.filas.filter(f => f.empresa === "SOLDEMI").length, 2);
  eq(ppTipos(r, "empresaRepetida").length, 1);
});
test("las diferencias van primero en la lista de hallazgos", () => {
  const r = ppParsearPlantilla([ppArch("P.txt", ["GANADERA",
    "0342000000014,PAGO DE PROVEEDOR,ZAROSA BG NO UTILIZAR ESTA CUENTA",
    "0317000000015,PAGO DE PROVEEDOR Cemento Bayano SA,829.24",
    "0457000016"])]);
  eq(r.hallazgos.map(h => h.clase).join(","), "diff,aviso,informativo");
});
// Protege de subir un Excel o cualquier otro archivo a la casilla: se leería como plantilla vacía.
test("un archivo que no es una plantilla se reconoce", () => {
  eq(ppPareceplantilla("SUFECHI\r\n0752000000001,PAGO DE PROVEEDOR OVIDIO NUNEZ,BG"), true);
  eq(ppPareceplantilla("PK\u0003\u0004 esto es un xlsx\nFecha,Monto\n"), false);
});
test("la pantalla del módulo dibuja la plantilla y escapa lo que viene del archivo", () => {
  ppVaciarPlantilla(); ppImportar([ppArch("P.txt", ["SUFECHI", "0752000000001,PAGO DE PROVEEDOR <b>OVIDIO</b>,BG", "0457000016"])]);
   renderModulo4();
  const h = store.resultsArea4.innerHTML;
  eq(h.indexOf("&lt;b&gt;OVIDIO&lt;/b&gt;") !== -1, true, "el nombre se muestra escapado");
  eq(h.indexOf("<b>OVIDIO</b>"), -1);
  eq(h.indexOf("1 por resolver") !== -1, true);
  ppVaciarPlantilla();
});

grupo("Plantilla de pagos — el archivo de pago");

const ppPago = (o) => Object.assign({ id: "x" + Math.random(), empresa: "BLVD", cuenta: "0447000000001",
  nombre: "ROSY MIRANDA TRANSPORTE KALIR", factura: "3404", monto: "15.00", confirmado: true }, o || {});

/* El caso que validó el flujo: la guía de entrega 3404 de Transporte Kalir a BLVD por 15.00, leída de una
   foto y cruzada con la única línea "KALIR" de la plantilla de BLVD. */
test("la línea de pago: cuenta, nombre + factura, monto", () =>
  eq(ppLineaDePago(ppPago()), "0447000000001,ROSY MIRANDA TRANSPORTE KALIR 3404,15.00"));

// Decidido con Diba: el monto va SIN separador de miles. Con la coma, "13,130.00" parte el campo en dos y
// el banco lee la factura 13 y el monto 130.00.
test("el monto va sin separador de miles", () => {
  eq(ppMontoArchivo("13,130.00"), "13130.00");
  eq(ppMontoArchivo("146130"), "146130.00");
  eq(ppMontoArchivo("B/ 1,234.5"), "1234.50");
  eq(ppLineaDePago(ppPago({ monto: "13,130.00" })).split(",").length, 3, "siguen siendo tres campos");
});
test('el monto con coma decimal "20,00" es 20.00, no 2000', () => eq(ppMontoArchivo("20,00"), "20.00"));
// Un monto dudoso no se redondea ni se arregla: vuelve a quien lo escribió.
test("un monto que no se entiende no se adivina", () => {
  ["", "0", "-15", "15.005", "1,2345", "15 aprox", "quince", "1.234.567"].forEach(v =>
    eq(ppMontoArchivo(v), null, JSON.stringify(v)));
});
test("la factura no puede llevar coma ni quedar vacía", () => {
  eq(ppFacturaArchivo(" 3404 "), "3404");
  eq(ppFacturaArchivo("A-1619 / 2128"), "A-1619 / 2128");
  eq(ppFacturaArchivo("1619,2128"), null);
  eq(ppFacturaArchivo("  "), null);
});
test("un pago incompleto no produce línea, y dice qué le falta", () => {
  eq(ppLineaDePago(ppPago({ factura: "" })), null);
  eq(ppProblemasDePago(ppPago({ factura: "" }))[0], "Falta el número de factura");
  eq(ppProblemasDePago(ppPago({ monto: "abc" })).length, 1);
  eq(ppProblemasDePago(ppPago()).length, 0);
});
/* El archivo, tal como salía del bloc de notas: CRLF entre líneas y sin salto al final (las dos líneas de
   la muestra medían 75 caracteres contando el salto como uno). */
test("el archivo: una línea por pago, CRLF y sin salto final", () => {
  const txt = ppArchivoDePago([
    ppPago({ cuenta: "0430000000001", nombre: "Kenyi Graell", factura: "13", monto: "130.00" }),
    ppPago({ cuenta: "0472000000002", nombre: "PEDRO MORALES", factura: "146", monto: "130.00" })]);
  eq(txt, "0430000000001,Kenyi Graell 13,130.00\r\n0472000000002,PEDRO MORALES 146,130.00");
  eq(txt.replace(/\r\n/g, "\n").length, 75);
});
// Lo que no se confirmó no viaja: se queda pendiente para la próxima plantilla.
test("al archivo solo entra lo confirmado, y solo lo de esa empresa", () => {
  const pagos = [ppPago({ factura: "1" }), ppPago({ factura: "2", confirmado: false }),
    ppPago({ factura: "3", empresa: "SUFECHI" }), ppPago({ factura: "4", monto: "abc" })];
  eq(ppPagosListos(pagos, "BLVD").map(p => p.factura).join(","), "1");
  eq(ppPagosListos(pagos, "SUFECHI").length, 1);
});
// Pedido de Diba: una plantilla por empresa, con su nombre — "pago proveedores BLVD 16 de noviembre 2026".
// Después pidió que el nombre diga STG (16-nov-2026): el archivo es solo para St. Georges Bank.
test("el nombre del archivo lleva la empresa y la fecha del día", () => {
  eq(ppNombreArchivo("BLVD", new Date(2026, 10, 16)), "pago proveedores STG BLVD 16 de noviembre 2026.txt");
  eq(ppNombreArchivo("SON IMPORT", new Date(2027, 0, 5)), "pago proveedores STG SON IMPORT 5 de enero 2027.txt");
  eq(ppNombreArchivo("COMPRA/VENTA: DIBA", new Date(2026, 10, 16)), "pago proveedores STG COMPRA VENTA DIBA 16 de noviembre 2026.txt");
});
test("con pagos confirmados en varias empresas se ofrece bajar una plantilla por cada una", () => {
  ppVaciarPlantilla();
  STATE.mod4.pagos = [ppPago({ factura: "1" }), ppPago({ factura: "2", empresa: "SUFECHI" }), ppPago({ factura: "3", empresa: "CALIZAS", confirmado: false })];
  renderModulo4();
  eq(store.pagosArea4.innerHTML.indexOf("Descargar las 2 plantillas") !== -1, true, "CALIZAS no cuenta: no tiene nada confirmado");
  STATE.mod4.pagos = [ppPago()]; renderPagosMod4();
  eq(store.pagosArea4.innerHTML.indexOf("ppBajarTodas"), -1, "con una sola empresa alcanza su propio botón");
  STATE.mod4.pagos = [];
});

const ppFila = (o) => Object.assign({ cuenta: "0447000000001", nombre: "ROSY MIRANDA TRANSPORTE KALIR", empresa: "BLVD" }, o || {});
test("un pago nuevo nace sin confirmar y con el monto ya normalizado", () => {
  const r = ppNuevoPago([], "BLVD", ppFila(), "3404", "15");
  eq(r.pago.confirmado, false); eq(r.pago.monto, "15.00"); eq(r.pago.cuenta, "0447000000001");
});
// La misma factura a la misma cuenta dos veces es el mismo pago cargado dos veces: sale plata doble.
test("la misma factura a la misma cuenta no se carga dos veces", () => {
  const ya = [ppPago()];
  eq(/ya está pendiente/.test(ppNuevoPago(ya, "BLVD", ppFila(), "3404", "15").error), true);
  eq(/ya está pendiente/.test(ppNuevoPago(ya, "SUFECHI", ppFila(), "3404", "15").error), true, "tampoco desde otra empresa");
  eq(!!ppNuevoPago(ya, "BLVD", ppFila(), "3405", "15").pago, true, "otra factura sí");
  eq(!!ppNuevoPago(ya, "BLVD", ppFila({ cuenta: "0447000000009" }), "3404", "15").pago, true, "otra cuenta sí");
});
test("no se arma un pago sin beneficiario de la plantilla, ni a una línea NO USAR", () => {
  eq(!!ppNuevoPago([], "BLVD", undefined, "1", "10").error, true);
  eq(/NO USAR/.test(ppNuevoPago([], "BLVD", ppFila({ noUsar: true }), "1", "10").error), true);
  eq(!!ppNuevoPago([], "", ppFila(), "1", "10").error, true);
});
test("un pago a una cuenta en conflicto se puede cargar, pero queda marcado", () =>
  eq(ppNuevoPago([], "BLVD", ppFila({ enConflicto: true }), "1", "10").pago.cuentaPorConfirmar, true));
// La lista de beneficiarios es compartida: los de la empresa primero, y los de las demás solo si se pide.
test("los beneficiarios: los de la empresa, y los de todas si se pide; nunca los NO USAR", () => {
  const P = ppParsearPlantilla([ppArch("P.txt", [
    "BLVD",    "0447000000001,PAGO DE PROVEEDOR ROSY MIRANDA TRANSPORTE KALIR", "0342000000014,PAGO DE PROVEEDOR,ZAROSA BG NO UTILIZAR ESTA CUENTA",
    "SUFECHI", "0447000000001,PAGO DE PROVEEDOR,ROSY MIRANDA TRANSPORTE KALIR", "0752000000002,PAGO DE PROVEEDOR OVIDIO NUNEZ,BG"])]);
  eq(ppBeneficiarios(P, "BLVD", false).map(f => f.nombre).join("|"), "ROSY MIRANDA TRANSPORTE KALIR");
  eq(ppBeneficiarios(P, "BLVD", true).map(f => f.nombre).join("|"), "ROSY MIRANDA TRANSPORTE KALIR|OVIDIO NUNEZ");
});
/* "Plantilla generada" borra lo que entró al archivo y nada más. No hay historial: lo no confirmado y lo
   de las otras empresas tiene que seguir ahí. */
test("marcar la plantilla como generada borra solo lo que entró al archivo", () => {
  STATE.mod4.pagos = [ppPago({ factura: "1" }), ppPago({ factura: "2", confirmado: false }), ppPago({ factura: "3", empresa: "SUFECHI" })];
  eq(ppMarcarGenerada("BLVD"), 1);
  eq(STATE.mod4.pagos.map(p => p.empresa + ":" + p.factura).join(","), "BLVD:2,SUFECHI:3");
  STATE.mod4.pagos = [];
});
test("la pantalla de pagos dibuja el archivo y no habilita «generada» sin haberlo descargado", () => {
  ppVaciarPlantilla(); ppImportar([ppArch("P.txt", ["BLVD", "0447000000001,PAGO DE PROVEEDOR ROSY MIRANDA TRANSPORTE KALIR"])]);
  STATE.mod4.pagos = [ppPago()]; STATE.mod4.descargas = {};
  ppReleer(); renderModulo4();
  let h = store.pagosArea4.innerHTML;
  eq(h.indexOf("0447000000001,ROSY MIRANDA TRANSPORTE KALIR 3404,15.00") !== -1, true, "la vista previa del archivo");
  eq(/pp-generada"[^>]*disabled/.test(h), true, "sin descarga, no se puede marcar como generada");
  STATE.mod4.descargas.BLVD = ppArchivoDePago(STATE.mod4.pagos); renderPagosMod4();
  eq(/pp-generada"[^>]*disabled/.test(store.pagosArea4.innerHTML), false, "con la descarga al día, sí");
  STATE.mod4.pagos[0].monto = "16.00"; renderPagosMod4();
  eq(/pp-generada"[^>]*disabled/.test(store.pagosArea4.innerHTML), true, "si el pago cambió después de bajar el archivo, otra vez no");
  STATE.mod4.pagos = []; STATE.mod4.descargas = {}; ppVaciarPlantilla();
});

grupo("Plantilla de pagos — lectura de facturas");

const ppPlantillaBLVD = () => ppParsearPlantilla([ppArch("P.txt", [
  "BLVD",
    "0447000000001,PAGO DE PROVEEDOR ROSY MIRANDA TRANSPORTE KALIR",
    "0447000000031,PAGO DE PROVEEDOR EDWIN ESPINOSA,BG",
    "3320000000032,PAGO DE PROVEEDOR MARIA MIRANDA,",
    "0345000000033,PAGO DE PROVEEDOR PRESTA PANAMA ARELYS SALDANA,BG",
    "0345000000033,PAGO DE PROVEEDOR PRESTA PANAMA OSCAR SERRANO,BG",
  "SUFECHI",
    "0752000000034,PAGO DE PROVEEDOR OVIDIO NUNEZ,BG",
  "SUFECHI BORDADOS",
    "0442000000035,PAGO DE PROVEEDOR ERNESTO COTO,BG"])]);
/* La lectura real que validó el flujo: guía de entrega 3404 de TRANSPORTE KALIR SMILE, destinatario
   "BLVD Quinta Ave", dos renglones (3.00 y 12.00) y un total manuscrito de 15.00. */
const ppLecturaKalir = (o) => ppNormalizarLectura(Object.assign({ proveedor: "TRANSPORTE KALIR SMILE", tipo: "guia de entrega",
  numero: "3404", fecha: "2026-11-16", cliente: "BLVD Quinta Ave",
  lineas: [{ descripcion: "1 bulto O/C 1619", total: 3 }, { descripcion: "3 bultos O/C 2128", total: 12 }],
  subtotal: null, impuesto: null, total: 15, manuscrito: true, dudas: [] }, o || {}));

test("el caso real: la guía 3404 de Transporte Kalir a BLVD queda propuesta completa", () => {
  const r = ppCruzarFactura(ppLecturaKalir(), ppPlantillaBLVD(), []);
  eq(r.empresa, "BLVD");
  eq(r.fila.nombre, "ROSY MIRANDA TRANSPORTE KALIR", "el membrete no es el titular de la cuenta: se cruza por KALIR");
  eq(r.fila.cuenta, "0447000000001");
  eq(r.factura, "3404"); eq(r.monto, "15.00");
  eq(r.avisos.length, 1, "solo el aviso de que el total es manuscrito");
});
// La empresa sale del destinatario solo si nombra a UNA. Con dos sin relación, o ninguna, la elige una persona.
test("la empresa: la más específica gana, y si no hay una sola no se elige", () => {
  const E = ["BLVD", "SUFECHI", "SUFECHI BORDADOS", "SHOPPING", "SHOPPING MARKET", "SUPER1"];
  eq(ppEmpresaDeTexto("BLVD Quinta Ave", E).empresa, "BLVD");
  eq(ppEmpresaDeTexto("Sufechi Bordados", E).empresa, "SUFECHI BORDADOS", "no SUFECHI a secas");
  eq(ppEmpresaDeTexto("SUFECHI, S.A.", E).empresa, "SUFECHI");
  eq(ppEmpresaDeTexto("Super 1", E).empresa, "SUPER1");
  eq(ppEmpresaDeTexto("SHOPPING / BLVD", E).empresa, null);
  eq(ppEmpresaDeTexto("SHOPPING / BLVD", E).posibles.length, 2);
  eq(ppEmpresaDeTexto("Comercial La Estrella", E).empresa, null);
  eq(ppEmpresaDeTexto("BLVDS", E).empresa, null, "tiene que ser la palabra entera");
});
/* Dentro de claude.ai el iframe no permite ventanas modales: confirm() devuelve false sin mostrar nada
   y alert() no aparece. La X de una factura de WhatsApp no borraba (Diba, 17-nov-2026). Todo aviso o
   confirmación pasa por dialogo(), que dibuja la ventana en la propia página. */
test("ninguna pantalla usa confirm() ni alert() del navegador: el visor de claude.ai los bloquea", () => {
  const sinDialogo = script.replace(/\/\* Ventana de aviso[\s\S]*?\nfunction confirmar/, "");
  eq(/(^|[^A-Za-z_.])confirm\(/.test(sinDialogo), false, "confirm() directo");
  eq(/(^|[^A-Za-z_.])alert\(/.test(sinDialogo), false, "alert() directo");
});
// Las razones sociales que dio Diba (16-nov-2026) y cómo llegaron escritas en las primeras facturas de WhatsApp.
test("la razón social de la factura lleva a la empresa de la plantilla, aunque venga mal escrita", () => {
  const E = ["BLVD", "GANADERA", "NATURAL", "SHOPPING", "SHOPPING MARKET", "SUFECHI", "SUFECHI BORDADOS"];
  eq(ppEmpresaDeTexto("SHOPING CENTER BUILDING SOCIEDAD ANONIMA", E).empresa, "SHOPPING", "con una sola P (factura 198)");
  eq(ppEmpresaDeTexto("Shopping Center Building, S.A.", E).empresa, "SHOPPING");
  eq(ppEmpresaDeTexto("Shopping Market", E).empresa, "SHOPPING MARKET", "la más larga sigue ganando");
  eq(ppEmpresaDeTexto("Ganadera Santa Ritha S.A.", E).empresa, "GANADERA");
  eq(ppEmpresaDeTexto("SANTA RITA, S.A.", E).empresa, "GANADERA", "sin la palabra GANADERA");
  eq(ppEmpresaDeTexto("Boulevard Quinta Avenida", E).empresa, "BLVD");
  eq(ppEmpresaDeTexto("QUINTA AVENIDA S.A.", E).empresa, "BLVD");
  eq(ppEmpresaDeTexto("Natural Productos Agrícolas", E).empresa, "NATURAL");
  eq(ppEmpresaDeTexto("Sufechi Bordados", E).empresa, "SUFECHI BORDADOS", "las letras dobles no rompen lo demás");
  eq(ppEmpresaDeTexto("Comercial La Estrella", E).empresa, null);
  // Cable & Wireless, 18-dic-2026: «SHOPPINGCENTER BULIDING, S.A MAESTRA 6 (CUENTA …)» bajaba a una carpeta con el texto entero.
  eq(ppEmpresaDeTexto("SHOPPINGCENTER BULIDING, S.A MAESTRA 6 (CUENTA 33-000000-0600-8)", E).empresa, "SHOPPING", "junto y con errata");
  eq(ppEmpresaDeTexto("Shopping Center Buliding S.A.", E).empresa, "SHOPPING");
  eq(ppEmpresaDeTexto("SHOPPING CENTER BOUTI, S.A", E.concat(["BOUTI"])).empresa, "BOUTI", "la razón social de Bouti nombra también a SHOPPING");
  eq(ppEmpresaDeTexto("Shopping Center Building", E.concat(["BOUTI"])).empresa, "SHOPPING");
  eq(/BLVD \(BLVD QUINTA AVENIDA\)/.test(ppPromptFactura(E)), true, "el modelo recibe la razón social");
});
test("sin empresa reconocida no se propone beneficiario: los candidatos dependen de la empresa", () => {
  // Antes el ejemplo era «Quinta Avenida»; desde PP_RAZONES eso ya es BLVD (lo dijo Diba).
  const r = ppCruzarFactura(ppLecturaKalir({ cliente: "Comercial La Estrella" }), ppPlantillaBLVD(), []);
  eq(r.empresa, ""); eq(r.fila, null);
  eq(/no nombra a ninguna empresa/.test(r.avisos[0]), true);
  const f = ppCruzarFactura(ppLecturaKalir({ cliente: "Comercial La Estrella" }), ppPlantillaBLVD(), [], "BLVD");
  eq(f.fila.cuenta, "0447000000001", "cuando una persona elige la empresa, el cruce sigue");
});
/* Con varias líneas parecidas, elegir sería adivinar. "PRESTA PANAMA" tiene una línea por persona con la
   misma cuenta: el membrete no dice de quién es el pago. */
test("varios candidatos igual de parecidos: no se elige, se ofrecen", () => {
  const r = ppCruzarFactura(ppLecturaKalir({ proveedor: "PRESTA PANAMA S.A." }), ppPlantillaBLVD(), []);
  eq(r.fila, null); eq(r.candidatos.length, 2);
  eq(/Hay 2 líneas que se parecen/.test(r.avisos.join("|")), true);
});
test("el candidato que comparte más palabras gana solo si comparte al menos dos", () => {
  const P = ppPlantillaBLVD();
  eq(ppCruzarFactura(ppLecturaKalir({ proveedor: "ROSY MIRANDA" }), P, []).fila.nombre, "ROSY MIRANDA TRANSPORTE KALIR");
  const r = ppCruzarFactura(ppLecturaKalir({ proveedor: "MIRANDA" }), P, []);
  eq(r.fila, null, "«MIRANDA» sola calza con dos líneas"); eq(r.candidatos.length, 2);
});
/* La lista de beneficiarios es compartida: si no está en la de la empresa, se busca en las demás.
   Antes se avisaba («no está en la lista de BLVD: confirmá que es el mismo beneficiario»). Diba lo sacó
   (16-nov-2026): las líneas de la plantilla sirven para todas las empresas aunque el encabezado diga otra,
   así que el aviso salía en cada factura de Aldo Martínez sin que hubiera nada que confirmar. */
test("un beneficiario que solo figura en otra empresa se toma de ahí, sin aviso", () => {
  const r = ppCruzarFactura(ppLecturaKalir({ proveedor: "OVIDIO NUNEZ" }), ppPlantillaBLVD(), []);
  eq(r.fila.cuenta, "0752000000034"); eq(r.deOtraLista, true);
  eq(/no está en la lista/.test(r.avisos.join("|")), false);
});
/* Caso real (16-nov-2026): la factura 729 de ALDO MARTÍNEZ a SHOPPING. En la lista de SHOPPING el único
   MARTINEZ era «DIEGO MARTINEZ M TECHNOLOGY» y, como se buscaba primero ahí, se proponía a él aunque
   «ALDO MARTINEZ» estuviera completo en COMPRA Y VENTA DIBA. El pago terminó confirmado a otra cuenta. */
test("el nombre completo de otra lista le gana a una sola palabra en la propia", () => {
  const P = ppParsearPlantilla([ppArch("P.txt", [
    "SHOPPING",
      "0301000000041,PAGO DE PROVEEDOR DIEGO MARTINEZ M TECHNOLOGY",
      "0301000000042,PAGO DE PROVEEDOR ASSA COMPANIA DE SEGUROS SA",
    "COMPRA Y VENTA DIBA",
      "0472000000043,PAGO DE PROVEEDOR ALDO MARTINEZ"])]);
  const r = ppCruzarFactura(ppLecturaKalir({ proveedor: "ALDO MARTÍNEZ", cliente: "Shopping Center" }), P, []);
  eq(r.empresa, "SHOPPING");
  eq(r.fila && r.fila.nombre, "ALDO MARTINEZ"); eq(r.fila.cuenta, "0472000000043"); eq(r.deOtraLista, true);
  // Si Aldo no estuviera en ninguna lista, «DIEGO MARTINEZ» sigue siendo el único parecido: ahí sí se
  // propone, porque la regla de un solo candidato no cambió (es la que cruza el caso Kalir).
});
// Con dos parecidos por una sola palabra, uno en cada lista, ya no hay uno solo: no se elige.
test("una palabra en la propia y otra en otra lista: no se elige", () => {
  const P = ppParsearPlantilla([ppArch("P.txt", [
    "SHOPPING", "0301000000041,PAGO DE PROVEEDOR DIEGO MARTINEZ M TECHNOLOGY",
    "SUPER1",   "0302000000044,PAGO DE PROVEEDOR DARIO MARTINEZ"])]);
  const r = ppCruzarFactura(ppLecturaKalir({ proveedor: "ALDO MARTÍNEZ", cliente: "Shopping" }), P, []);
  eq(r.fila, null); eq(r.candidatos.length, 2);
});
test("un proveedor que no se parece a ninguna línea queda sin beneficiario", () => {
  const r = ppCruzarFactura(ppLecturaKalir({ proveedor: "FERRETERIA EL CLAVO" }), ppPlantillaBLVD(), []);
  eq(r.fila, null); eq(r.candidatos.length, 0);
});
/* El monto se propone solo si la propia factura lo respalda. Si el total no cuadra con el detalle, alguno
   de los dos se leyó mal y no hay forma de saber cuál. */
test("el total que no cuadra con los renglones no se propone", () => {
  const t = ppTotalDeLectura(ppLecturaKalir({ total: 75 }));
  eq(t.monto, ""); eq(/no coinciden/.test(t.aviso), true);
  eq(ppTotalDeLectura(ppLecturaKalir()).monto, "15.00");
});
test("el ITBMS aparte se suma al detalle antes de comparar", () => {
  const con = ppLecturaKalir({ lineas: [{ descripcion: "a", total: 100 }], subtotal: 100, impuesto: 7, total: 107 });
  eq(ppTotalDeLectura(con).monto, "107.00");
  const mal = ppLecturaKalir({ lineas: [{ descripcion: "a", total: 100 }], subtotal: 100, impuesto: 7, total: 170 });
  eq(ppTotalDeLectura(mal).monto, "");
  const sub = ppLecturaKalir({ lineas: [{ descripcion: "a", total: 100 }], subtotal: 90, impuesto: null, total: 90 });
  eq(ppTotalDeLectura(sub).monto, "", "renglones y subtotal tampoco pueden contradecirse");
});
test("renglones con el ITBMS incluido: valen si dan el total y el subtotal más el impuesto también", () => {
  // Intermedic 73069 (11-dic-2026): 8 renglones suman 35.27 = total; subtotal 33.88 + ITBMS 1.39 = 35.27.
  const ok = ppLecturaKalir({ lineas: [{ descripcion: "a", total: 30.00 }, { descripcion: "b", total: 5.27 }], subtotal: 33.88, impuesto: 1.39, total: 35.27 });
  const t = ppTotalDeLectura(ok);
  eq(t.monto, "35.27"); eq(/ya traen el impuesto/.test(t.aviso), true);
  // Ferval 23861: los renglones dan 171.26 y el total 171.27. Un centavo: no se adivina.
  eq(ppTotalDeLectura(ppLecturaKalir({ lineas: [{ descripcion: "a", total: 171.26 }], subtotal: 160.07, impuesto: 11.2, total: 171.27 })).monto, "");
  // Sin impuesto no hay de dónde sale la diferencia: sigue sin proponerse (Reprico, renglones antes del descuento).
  eq(ppTotalDeLectura(ppLecturaKalir({ lineas: [{ descripcion: "a", total: 28.56 }], subtotal: 23.42, impuesto: 0, total: 23.42 })).monto, "");
  // El total que no da con el subtotal + impuesto tampoco.
  eq(ppTotalDeLectura(ppLecturaKalir({ lineas: [{ descripcion: "a", total: 35.27 }], subtotal: 33.88, impuesto: 1.00, total: 35.27 })).monto, "");
});
test("facturas de compra: lo del número de inventario no va a pagos y baja en su carpeta", () => {
  // Diba (11-dic-2026): las del 6229-2026 son para registrar la compra en el inventario, no para pagar.
  // Desde el 17-dic-2026 el número ya no decide: todo es registro salvo lo que diga «pago» (ver más abajo).
  eq(ppEsCompra({ de:"50762292026" }), true);
  eq(ppEsCompra({ de:"50762292026", destino:"pagar" }), false, "«Es para pagar» la devuelve a pagos");
  eq(ppEsCompra({ de:"50760449399", destino:"compra" }), true);
  const F32 = n => String(n).repeat(32).slice(0, 32);
  const lec = (prov, num, tot) => ({ cliente:"FARMACIA SOLDEMI", proveedor:prov, numero:num, fecha:"2026-12-10", total:tot, lineas:[] });
  const c = { plantilla:[], bajados:[], planillas:[], pagos:[], pagadas:[], regpagos:[], estprov:[], envios:[],
    bandeja:[ { id:"wa-50762292026-934", data:{ de:"50762292026", foto:F32("a"), recibido:"2026-12-11 15:25", lectura:lec("Compañía Astor, S.A.", "7000250496", 1083.02) } },
              // Desde el 16-dic-2026 TODA factura a Soldemi es compra (al crédito), venga del número que venga:
              // la que va a pagos se prueba con otra empresa.
              { id:"wa-50760449399-925", data:{ de:"50760449399", nota:"para pago", foto:F32("b"), recibido:"2026-12-11 10:00", lectura:Object.assign(lec("Uno", "1", 5), { cliente:"BLVD" }) } } ] };
  const it = arcInventario(c, ["SOLDEMI", "FARMACIA", "BLVD"]);
  eq(arcRutas(it.map(x => Object.assign({}, x, { ext:"jpg" }))).join(" | "),
     "FACTURAS DE COMPRA/SOLDEMI/2026-12-10 COMPAÑÍA ASTOR, S.A 7000250496.jpg | FACTURAS/BLVD/2026-12-10 UNO 1.jpg");
  eq(it[0].compartido, "2026-12-11 15:25");
  // La misma factura mandada dos veces se marca.
  const mk = (id, prov, num, tot) => ppCompraDeDoc(id, { de:"50762292026", recibido:id, lectura:lec(prov, num, tot) });
  const g = cmpAgrupar([mk("b", "FERVAL", "0000023861", 171.27), mk("a", "FERVAL", "23861", 171.27)], ["SOLDEMI", "FARMACIA"]);
  eq(g[0].empresa, "SOLDEMI"); eq(g[0].compras.map(x => x.id + (x.repetida ? "*" : "")).join(), "b*,a", "la que llegó después es la repetida");
});
test("facturas de compra: la empresa escrita en el documento manda (Premium, sin plantilla)", () => {
  // Diba (14-dic-2026): lo de Premium Tropical Exports es para registrar solamente y no está en la plantilla madre.
  const F32 = n => String(n).repeat(32).slice(0, 32);
  const L = { cliente:"PREMUIN tropical Exports", proveedor:"Fonda La Vida es Bella", numero:"1416", fecha:"2026-12-10", total:38.5, lineas:[] };
  const doc = { de:"50763001147", destino:"compra", empresa:"premium", foto:F32("c"), recibido:"2026-12-14 08:53", lectura:L };
  eq(ppEsCompra(doc), true);
  eq(cmpAgrupar([ppCompraDeDoc("x", doc)], ["SOLDEMI", "BLVD"])[0].empresa, "PREMIUM");
  const c = { plantilla:[], bajados:[], planillas:[], pagos:[], pagadas:[], regpagos:[], estprov:[], envios:[], bandeja:[{ id:"wa-50763001147-1085", data:doc }] };
  eq(arcRutas(arcInventario(c, ["SOLDEMI"]).map(x => Object.assign({}, x, { ext:"jpg" }))).join(),
     "FACTURAS DE COMPRA/PREMIUM/2026-12-10 FONDA LA VIDA ES BELLA 1416.jpg");
  // Sin el campo sigue mandando el destinatario.
  eq(cmpEmpresaDe({}, { cliente:"FARMACIA SOLDEMI" }, ["SOLDEMI", "FARMACIA"]), "SOLDEMI");
});
test("Premium y Malabar: solo registro, nunca pago, ni con «Es para pagar»", () => {
  // Diba (14-dic-2026): «que las facturas de premium y malabar nunca pasen para pago, solo para registro».
  const doc = (cliente, proveedor, extra) => Object.assign({ de:"50763001147", lectura:{ cliente, proveedor } }, extra || {});
  eq(ppSoloRegistroDe(doc("EMMANUEL SPADAFORA PERALTA - MALABARS CAFE", "SYY")), "MALABAR");
  eq(ppSoloRegistroDe(doc("Malabar café", "Hidroponic")), "MALABAR");
  eq(ppSoloRegistroDe(doc("PREMUIN tropical Exports", "Fonda")), "PREMIUM", "así llegó escrito a mano");
  eq(ppSoloRegistroDe(doc("Premiomo tropical Exports", null)), "PREMIUM");
  eq(ppSoloRegistroDe(doc("Consumidor final", "PREMIUM TROPICAL EXPORTS")), "PREMIUM", "lo que emite Premium también");
  eq(ppEsCompra(doc("Malabar cafe", "X", { destino:"pagar" })), true, "«Es para pagar» no la devuelve a pagos");
  eq(ppEsCompra(doc("BLVD QUINTA AVENIDA", "X", { nota:"Para el pago de X" })), false, "las demás, si dicen pago, van a pagos");
  eq(ppSoloRegistroDe(doc("SUPERMERCADO", "PREMIER")), "", "PREMIER no es Premium");
  eq(cmpEmpresaDe(doc("Malabar café", "Hidroponic"), { cliente:"Malabar café" }, ["BLVD"]), "MALABAR");
});
test("lo bajado y terminado sale de la base; lo pendiente de pago se queda", () => {
  // Diba (14-dic-2026): «una vez yo descargue los documentos, bórralos de la base, y lo mismo al generar las plantillas».
  const F = n => String(n).repeat(32).slice(0, 32);
  const lec = c => ({ cliente:c, proveedor:"PROV", numero:"1", fecha:"2026-12-10", total:5, lineas:[] });
  const c = { plantilla:[], bajados:[], pagos:[{ id:"p1", data:{ foto:F("d"), empresa:"BLVD", factura:"9" } }], regpagos:[], estprov:[], envios:[],
    planillas:[{ id:"pl1", data:{ archivo:F("e"), terminada:1, lectura:{ empresa:"BOUTI , S.A.", fecha:"2026-11-30", totales:{ ingreso:1, deduccion:0, retencion:0, neto:1 } } } }],
    pagadas:[{ id:"f-1-2", data:{ foto:F("f"), cuenta:"1", factura:"2", empresa:"BLVD" } }],
    bandeja:[ { id:"wa-1-1", data:{ de:"50763001147", foto:F("a"), lectura:lec("PREMIUM TROPICAL EXPORTS") } },
              { id:"wa-1-2", data:{ de:"50763001147", foto:F("a"), lectura:lec("PREMIUM TROPICAL EXPORTS") } },
              { id:"wa-1-3", data:{ de:"50760449399", nota:"para pago", foto:F("b"), lectura:lec("BLVD") } } ] };
  const it = arcInventario(c, ["BLVD"]);
  const de = f => it.filter(x => x.fuente.id === F(f))[0];
  eq(arcPasosBorrar(de("a")).map(p => p.ruta).join(), "bandeja/wa-1-1,bandeja/wa-1-2", "la compra repetida sale con sus dos documentos");
  eq(arcPasosBorrar(de("b")).length, 0, "la factura por revisar se queda");
  eq(arcPasosBorrar(de("d")).length, 0, "el pago pendiente se queda");
  const fp = arcPasosBorrar(de("f"));
  eq(fp.length, 1); eq(fp[0].ruta, "pagadas/f-1-2"); eq(fp[0].datos.foto, undefined, "a la ficha pagada solo se le quita la foto"); eq(fp[0].datos.factura, "2");
  const pl = arcPasosBorrar(de("e"));
  eq(pl[0].ruta, "planillas/pl1"); eq(pl[0].datos.cerrada, true); eq(pl[0].datos.archivo, "");
  // La ficha conserva la huella: la misma planilla mandada otra vez sigue bloqueada.
  const orig = { id:"x", recibido:"b", lectura:c.planillas[0].data.lectura }, ficha = { id:"y", recibido:"a", lectura:pl[0].datos.lectura };
  eq(rpHuella(orig), rpHuella(ficha)); eq(rpRepetidaDe(orig, [orig, ficha]) === ficha, true);
  // Sin `terminada` la planilla no se toca aunque se haya bajado su PDF.
  c.planillas[0].data.terminada = 0;
  eq(arcPasosBorrar(arcInventario(c, ["BLVD"]).filter(x => x.fuente.id === F("e"))[0]).length, 0);
  eq(rpPlanillaTerminada({ errores:[], pendientes:[], externas:[], internas:[], salarios:[] }), true);
  eq(rpPlanillaTerminada({ errores:[], pendientes:[{}], externas:[], internas:[], salarios:[] }), false, "con pendientes no está terminada");
});
// Diba (18-dic-2026): «en cada módulo debe quedar el historial de cada mes del nombre del archivo que se bajó,
// solo el texto de referencia».
test("historial de descargas: cada carpeta de «Bajar a la PC» tiene su módulo y se agrupa por mes", () => {
  ["PLANILLAS","FACTURAS","FACTURAS DE COMPRA",RG_CARPETA,"ESTADOS DE CUENTA","ESTADOS BANCARIOS","PRESTAMOS","LIQUIDACIONES"]
    .forEach(c => eq(!!HS_MODULOS[HS_CARPETA_MODULO[c]], true, c+" tiene módulo"));
  eq(hsValido("x", { modulo:"modulo4", mes:"2026-12", nombres:["a.txt", 3, "<b>x</b>"], ts:5 }).nombres.join("|"), "a.txt|b x /b", "solo texto, sin etiquetas");
  eq(hsValido("x", { modulo:"otro", mes:"2026-12", nombres:["a"] }), null, "un módulo que no existe no entra");
  eq(hsValido("x", { modulo:"modulo4", mes:"2026-13", nombres:["a"] }), null);
  eq(hsValido("x", { modulo:"modulo4", mes:"2026-12", nombres:[] }), null);
  const docs = [ { modulo:"modulo4", mes:"2026-11", nombres:["n1"], ts:1 }, { modulo:"modulo4", mes:"2026-12", nombres:["d1"], ts:2 },
                 { modulo:"modulo4", mes:"2026-12", nombres:["d2","d3"], ts:3 }, { modulo:"compras", mes:"2026-12", nombres:["c"], ts:4 } ];
  const g = hsAgrupar(docs, "modulo4");
  eq(g.map(x => x.mes + ":" + x.bajadas.map(b => b.nombres.join("+")).join(",")).join(" | "), "2026-12:d2+d3,d1 | 2026-11:n1", "del mes más reciente al más viejo");
  HS.docs = docs.map((d, i) => hsValido("h"+i, d)); HS.listo = true;
  const h = hsHtml("modulo4");
  eq(/Historial de descargas/.test(h) && /4 archivos bajados/.test(h) && /diciembre 2026/.test(h), true);
  eq(/>c</.test(h), false, "lo de otro módulo no se mezcla");
  HS.docs = []; HS.listo = false;
});
testAsync("historial de descargas: lo de más de 30 días se borra de la base y no se muestra", async () => {
  // Diba (18-dic-2026): «suma el historial al respaldo de Supabase y que se borre después de 30 días».
  const ahora = Date.now(), dia = 86400000, borrados = [];
  let alLlegar = null;
  const db = { doc: r => ({ delete: () => { borrados.push(r); return Promise.resolve(); }, set: () => Promise.resolve() }),
               collection: () => ({ onSnapshot(fn){ alLlegar = fn; } }) };
  global.claude = { use: n => Promise.resolve(n === "db" ? db : null) };
  HS.iniciada = false; HS.db = null; HS.borrando = {};
  hsIniciar(); await ppTic();
  const snap = docs => ({ docs: docs.map(([id, d]) => ({ id, data: () => d })) });
  const s = snap([["nuevo", { modulo:"compras", mes:"2026-12", nombres:["a"], ts: ahora - 29*dia }],
                  ["viejo", { modulo:"compras", mes:"2026-11", nombres:["b"], ts: ahora - 31*dia }],
                  ["malo", { modulo:"x", mes:"2026-11", nombres:["c"], ts: ahora }]]);
  alLlegar(s); alLlegar(s);
  eq(HS.docs.map(h => h.id).join(), "nuevo");
  eq(borrados.sort().join(), "historial/malo,historial/viejo", "se borra una sola vez aunque llegue dos veces");
  eq(hsVencido({ ts: ahora - 30*dia + 1000 }, ahora), false); eq(hsVencido({ ts: 0 }, ahora), true);
  delete global.claude; HS.iniciada = false; HS.db = null; HS.docs = []; HS.listo = false; HS.borrando = {};
});
// Diba (29-dic-2026): «tienes que reportarme lo que te hablan los contactos, no los puedes ignorar», y que la
// Bitácora lo vea. La tarea deja cada pedido o reclamo en `avisos`; la página los lista y se marcan atendidos.
test("avisos de WhatsApp: solo texto, validados, y los atendidos se borran a los 30 días", () => {
  const ok = avValido("wa-50762292026-2690", { contacto:"Soldemi", de:"507-6229", recibido:"2026-12-29 09:07", hasta:"2026-12-29 09:27",
    texto:"Esta tampoco <script>", veces:20, ts:5 });
  eq(ok.texto, "Esta tampoco script", "sin etiquetas"); eq(ok.veces, 20); eq(ok.de, "5076229"); eq(ok.atendido, null);
  eq(avValido("../config", { texto:"x" }), null, "id sin forma");
  eq(avValido("wa-50762292026-2690", { texto:"   " }), null, "sin texto no entra");
  eq(avValido("wa-50762292026-2690", { texto:"x", recibido:"ayer", veces:9999 }).recibido, "");
  eq(avValido("wa-50762292026-2690", { texto:"x", veces:9999 }).veces, 500);
  eq(avValido("wa-50762292026-2690", { texto:"x", atendido:{ ts:"hoy" } }).atendido, null, "una marca sin fecha no cuenta como atendido");
  const dia = 86400000, ahora = Date.now();
  eq(avVencido({ atendido:null }, ahora), false, "lo pendiente nunca vence");
  eq(avVencido({ atendido:{ ts: ahora - 31*dia } }, ahora), true);
  eq(avVencido({ atendido:{ ts: ahora - 29*dia } }, ahora), false);
});
test("avisos de WhatsApp: pendientes por contacto, primero el que espera desde antes", () => {
  const l = [
    avValido("wa-1111111-3", { contacto:"Building", texto:"falta factura", recibido:"2026-12-28 10:00" }),
    avValido("wa-2222222-1", { contacto:"Soldemi", texto:"De ayer no has subido nada", recibido:"2026-12-24 08:00" }),
    avValido("wa-2222222-2", { contacto:"Soldemi", texto:"Esta tampoco", recibido:"2026-12-29 09:07" }),
    avValido("wa-1111111-4", { contacto:"Building", texto:"ya", recibido:"2026-12-20 10:00", atendido:{ ts:1, por:"Diba" } })];
  const g = avAgrupar(l);
  eq(g.map(x => x.contacto + ":" + x.avisos.length).join(), "Soldemi:2,Building:1", "lo atendido no cuenta");
  eq(g[0].avisos[0].texto, "De ayer no has subido nada");
});
testAsync("avisos de WhatsApp: la vista lista lo pendiente y «Atendido» escribe quién y cuándo", async () => {
  const esc = []; let alLlegar = null;
  const db = { doc: r => ({ update: d => { esc.push([r, d]); return Promise.resolve(); }, delete: () => Promise.resolve() }),
    collection: () => ({ onSnapshot(f){ alLlegar = f; } }) };
  global.claude = { use: () => Promise.resolve(db) };
  AV.iniciada = false; AV.db = null; AV.docs = []; AV.listo = false; AV.estado = "";
  STATE.view = "avisos"; renderAvisos(); await ppTic();
  alLlegar({ docs:[{ id:"wa-2222222-2", data:() => ({ contacto:"Soldemi", texto:"Esta tampoco", recibido:"2026-12-29 09:07", veces:3 }) }] });
  eq(/Esta tampoco/.test(app.innerHTML), true); eq(/3 veces/.test(app.innerHTML), true); eq(avPendientes(), 1);
  AV.de = "Ana";
  eq(await avMarcar("wa-2222222-2", { por:AV.de, ts:7, nota:"" }), true);
  eq(esc[0][0], "avisos/wa-2222222-2"); eq(esc[0][1].atendido.por, "Ana");
  eq(/1 aviso de WhatsApp sin atender/.test(avBotonHtml()), true);
  delete global.claude; AV.iniciada = false; AV.db = null; AV.docs = []; AV.listo = false; STATE.view = "menu";
});
// Pedido de Diba (29-dic-2026): «todos los modulos deben permitir subir los documentos». Un invitado no veía cómo
// subir una factura (la lectura de fotos depende del permiso de Claude de cada cuenta) y Facturas de compra,
// Planillas y los estados de proveedores no tenían botón.
const cbBaseCon = db => Object.assign(CB_BASE, { iniciada:true, estado:"compartida", db, envios:[], listo:true, error:"" });
const cbBaseFuera = () => Object.assign(CB_BASE, { iniciada:false, estado:"", db:null, envios:[], listo:false, error:"" });
test("subir: lo que lee la tarea puede llegar sin empresa; un estado bancario no", () => {
  const base = { mes:"2026-12", nombre:"factura.jpg", tam:10, partes:1 };
  const e = cbEnvioValido("abc123-x", Object.assign({ casilla:"factCompra", procesado:"bandeja/pg-abc123-x" }, base));
  eq(e.empresa, ""); eq(e.procesado, "bandeja/pg-abc123-x");
  eq(cbEnvioValido("abc123-x", Object.assign({ casilla:"estBanistmo" }, base)), null, "el estado bancario sigue exigiendo empresa");
  eq(cbEnvioValido("abc123-x", Object.assign({ casilla:"liqPdf", empresa:"NATURAL", procesado:"x" }, base)).procesado, "", "procesado solo vale para lo que lee la tarea");
  eq(bzTiposTexto(["jpg","png","pdf"]), "una foto (JPG o PNG) o un PDF");
  eq(bzTiposTexto(["pdf","xlsx","xls","jpg","png"]), "un PDF, un Excel (.xlsx o .xls) o una foto (JPG o PNG)");
  eq(bzTiposTexto(["pdf"]), "un PDF");
});
test("subir: lo que espera a la tarea no baja a la PC (bajaría dos veces)", () => {
  const env = (id, casilla, empresa) => ({ id, data:{ casilla, empresa, mes:"2026-12", nombre:"x.pdf", tam:10, partes:1, ts:1 } });
  const it = arcInventario({ envios:[env("aaaaaa-1", "planPdf", ""), env("aaaaaa-2", "factCompra", "BLVD"), env("aaaaaa-3", "liqPdf", "NATURAL")] }, ["BLVD"]);
  eq(it.map(x => x.clave).join(), "envios-aaaaaa-3");
});
testAsync("subir: la factura va al buzón con su casilla, y lo que la tarea ya leyó se borra con sus trozos", async () => {
  const F = baseFalsa({});
  cbBaseCon(F.db);
  await BZ_FACT_COMPRA.guardar({ empresa:"", nota:"centro de costo 4", de:"Ana", nombre:"fact 123.jpg" }, new Uint8Array([0xff,0xd8,0xff,1,2,3]));
  const ids = [...F.docs.keys()];
  const envio = ids.filter(k => k.startsWith("envios/"));
  eq(envio.length, 1); eq(ids.filter(k => k.startsWith("partes/")).length, 1);
  const d = F.docs.get(envio[0]);
  eq(d.casilla, "factCompra"); eq(d.empresa, ""); eq(d.de, "Ana"); eq(d.nota, "centro de costo 4");
  eq(F.escrituras.indexOf("set " + envio[0]) > F.escrituras.findIndex(x => x.startsWith("set partes/")), true, "primero los trozos");
  const id = envio[0].split("/")[1];
  CB_BASE.envios = [cbEnvioValido(id, d)];
  eq(bzPorLeer("factCompra").length, 1);
  const h = bzPorLeerHtml(BZ_FACT_COMPRA, "Subir una factura de compra", "x");
  eq(/Subir una factura \(foto o PDF\)/.test(h), true); eq(/Por leer \(1\)/.test(h), true); eq(/fact 123\.jpg/.test(h), true);
  const leida = cbEnvioValido(id, Object.assign({}, d, { procesado:"bandeja/pg-" + id }));
  eq(bzPorLeer("factCompra").length, 1);
  cbLimpiarProcesados([leida]); await ppTic();
  eq(F.docs.has(envio[0]), false); eq([...F.docs.keys()].some(k => k.startsWith("partes/")), false);
  cbBaseFuera(); CB_BORRANDO = {};
});
test("subir: fuera de claude.ai o sin base no se ofrece (no hay dónde guardar)", () => {
  Object.assign(CB_BASE, { iniciada:true, estado:"local", listo:false, envios:[] });
  eq(bzPorLeerHtml(BZ_PLANILLA, "Subir una planilla", "x"), "");
  cbBaseFuera();
});
testAsync("subir: un estado de proveedor va directo, con lo que escribe quien lo sube", async () => {
  const F = baseFalsa({});
  Object.assign(EP_BASE, { db:F.db });
  eq(EP_SUBIR.validar({ extra:{ proveedor:"" } }), "Escribí el proveedor.");
  eq(EP_SUBIR.validar({ extra:{ proveedor:"Ultramedic", saldo:"mil" } }), "El saldo no es un número: «mil».");
  eq(EP_SUBIR.validar({ extra:{ proveedor:"Ultramedic", saldo:"1,234.50", fecha:"2026-12-15" } }), "");
  await EP_SUBIR.guardar({ empresa:"SOLDEMI", nota:"", de:"Ana", nombre:"estado.pdf", tipo:"pdf", extra:{ proveedor:"Ultramedic", saldo:"1,234.50", fecha:"2026-12-15" } },
    new Uint8Array([0x25,0x50,0x44,0x46,1,2]));
  const k = [...F.docs.keys()].filter(x => x.startsWith("estprov/"))[0];
  const e = epValido(k.split("/")[1], F.docs.get(k));
  eq(e.proveedor, "ULTRAMEDIC"); eq(e.empresa, "SOLDEMI"); eq(e.saldo, 1234.5); eq(e.fecha, "2026-12-15"); eq(e.tipo, "pdf"); eq(e.de, "Ana");
  const t = F.docs.get("epartes/" + e.id + "-0");
  eq(t.estado, e.id); eq(e.partes, 1); eq(e.tam, 6); eq(/^[0-9a-f]{64}$/.test(e.sha), true);
  eq(F.escrituras.indexOf("set " + k) > F.escrituras.indexOf("set epartes/" + e.id + "-0"), true, "primero los trozos");
  Object.assign(EP_BASE, { db:null });
});
testAsync("historial de descargas: se anota solo si la descarga se entregó, con los nombres de adentro del ZIP", async () => {
  const esc = [];
  const db = { doc: r => ({ set: d => { esc.push([r, d]); return Promise.resolve(); } }), collection: () => ({ onSnapshot(){} }) };
  let entrega = true;
  global.claude = { use: n => Promise.resolve(n === "db" ? db : n === "downloads" ? { save: () => entrega ? Promise.resolve() : Promise.reject({ code:"declined" }) } : null) };
  HS.iniciada = false; HS.db = null;
  STATE.view = "modulo4";
  eq(await guardarArchivo("pago proveedores STG BLVD.txt", "x", "text/plain"), true); await ppTic();
  eq(esc.length, 1); eq(/^historial\/modulo4-/.test(esc[0][0]), true); eq(esc[0][1].nombres.join(), "pago proveedores STG BLVD.txt");
  entrega = false;
  eq(await guardarArchivo("otro.txt", "x", "text/plain"), false); await ppTic();
  eq(esc.length, 1, "rechazada, no se anota");
  entrega = true; STATE.view = "archivo";
  await guardarArchivo("MI ASISTENTE CONTABLE.zip", "x", "application/zip", { compras:["FACTURAS DE COMPRA/A/x.jpg"], liquidaciones:["LIQUIDACIONES/N/y.pdf"] }); await ppTic();
  eq(esc.slice(1).map(e => e[1].modulo + ":" + e[1].nombres.join()).sort().join(" | "), "compras:FACTURAS DE COMPRA/A/x.jpg | liquidaciones:LIQUIDACIONES/N/y.pdf", "cada módulo lo suyo");
  delete global.claude; HS.iniciada = false; HS.db = null; STATE.view = "menu";
});
testAsync("arcLimpiar borra primero el documento y después sus trozos, y solo lo ya bajado", () => {
  const hechos = [];
  ARC.dueno = undefined; global.claude = { use: n => Promise.resolve(n==="user" ? { isOwner: () => Promise.resolve(true) } : null) };
  ARC.db = { doc: r => ({ delete: () => { hechos.push("-" + r); return Promise.resolve(); }, set: () => { hechos.push("=" + r); return Promise.resolve(); } }) };
  const it1 = { bajado:true, borrar:{ docs:["envios/e1"], trozos:{ col:"partes", id:"e1", n:2 } } }, it2 = { bajado:false, borrar:{ docs:["envios/e2"] } };
  return arcLimpiar([it1, it2]).then(n => {
    ARC.db = null; delete global.claude; ARC.dueno = undefined;
    eq(n, 1); eq(hechos.join(), "-envios/e1,-partes/e1-0,-partes/e1-1"); eq(it1.limpio, true); eq(!!it2.limpio, false);
  });
});
/* Diba (18-dic-2026): «asegurate que solo se borre cuando bajo a la PC yo, para no perder la información si otro
   lo baja». Antes cualquiera del equipo que bajaba lo marcaba bajado y lo borraba: la copia quedaba en SU PC. */
testAsync("solo la dueña borra lo bajado: otro del equipo, o sin saber quién mira, no borra nada", async () => {
  const hechos = [];
  ARC.db = { doc: r => ({ delete: () => { hechos.push("-" + r); return Promise.resolve(); }, set: () => { hechos.push("=" + r); return Promise.resolve(); } }) };
  const it = () => ({ bajado:true, borrar:{ docs:["envios/e1"], trozos:{ col:"partes", id:"e1", n:1 } } });
  ARC.dueno = undefined; global.claude = { use: n => Promise.resolve(n==="user" ? { isOwner: () => Promise.resolve(false) } : null) };
  eq(await arcLimpiar([it()]), 0, "otro usuario");
  ARC.dueno = undefined; global.claude = { use: () => Promise.resolve(null) };
  eq(await arcLimpiar([it()]), 0, "el visor no dice quién mira");
  ARC.dueno = undefined; delete global.claude;
  eq(await arcLimpiar([it()]), 0, "fuera de claude.ai");
  eq(hechos.length, 0, "nada borrado");
  ARC.db = null; ARC.dueno = undefined;
});
test("Soldemi: todo es al crédito, solo registro, venga del número que venga", () => {
  // Diba (16-dic-2026). Las del 16-dic llegaron de su número y no del 6229-2026, escritas de cuatro formas.
  const doc = (cliente, proveedor) => ({ de:"50762292831", lectura:{ cliente, proveedor } });
  ["FARMACIA SOL DE MI S A (40089)", "Farmacia Soldeni David/ Soldeni, S.A.", "9225 | FARMACIA SOLDEMY", "FARMACIA SOLDEMI, S.A."].forEach(c =>
    eq(ppSoloRegistroDe(doc(c, "C. G. de Haseth")), "SOLDEMI", c));
  eq(ppEsCompra(Object.assign(doc("SOLDEMI, S.A.", "Leterago"), { destino:"pagar" })), true, "no vuelve a pago");
  eq(ppSoloRegistroDe(doc("BLVD QUINTA AVENIDA", "FARMACIA SOLDEMI")), "", "lo que EMITE Soldemi es una venta suya, no una compra");
  eq(ppSoloRegistroDe(doc("Nancy Acosta", "Farmacias Europeas")), "");
});
test("todo es registro; solo lo que diga «pago» en el chat va a la plantilla", () => {
  // Diba (17-dic-2026): «en teoría todas las facturas son para registro. Solo las que digan para pago son las que
  // incluyes en la plantilla». Reemplaza la regla del 16-dic (la clase inventario/gasto y el número decidían).
  const d = (clase, nota, extra) => Object.assign({ de:"50760449399", nota:nota || "", lectura:{ cliente:"BLVD", proveedor:"X", clase } }, extra || {});
  eq(ppEsCompra(d(null)), true, "sin nada en el chat, a registro");
  eq(ppEsCompra(d("gasto")), true, "la clase que lee la tarea ya no la manda a pago");
  eq(ppEsCompra(d("inventario", "Para el pago de Zuellen")), false, "así escribe Shopping Market");
  eq(ppEsCompra(d(null, "Pago de Félix")), false);
  eq(ppEsCompra(d(null, "PAGOS PARA SHOPPING CENTER")), false);
  eq(ppEsCompra(d(null, "pagar hoy")), false);
  eq(ppEsCompra(d(null, "Nc de zuellen")), true, "una nota de crédito sin «pago» se registra");
  eq(ppEsCompra(d(null, "Descontar nota de crédito de AF Comercial")), false, "la que se descuenta de un pago va con el pago");
  eq(ppEsCompra(d(null, "registro, pagar después")), true, "con las dos palabras no decide la nota: queda registro");
  eq(ppEsCompra(d(null, "", { destino:"pagar" })), false, "«Es para pagar» en la página manda");
  eq(ppEsCompra(d(null, "para pago", { destino:"compra" })), true);
  eq(ppDestinoDeNota("Ree caja menuda"), ""); eq(ppDestinoDeNota("compra al crédito"), "compra");
  eq(ppDestinoDeNota("Para pago a matadero Chiriquí"), "pagar");
});
test("FARMACIA SOLDEMY (con Y) también es SOLDEMI", () => {
  const emps = ["FARMACIA", "SOLDEMI", "SHOPPING"];
  eq(ppEmpresaDeTexto("9225 | FARMACIA SOLDEMY", emps).empresa, "SOLDEMI");
  eq(ppEmpresaDeTexto("FARMACIA", emps).empresa, "FARMACIA", "la FARMACIA sola sigue siendo FARMACIA");
});
test("sin detalle legible el total se propone, pero avisando que no se pudo comprobar", () => {
  const t = ppTotalDeLectura(ppLecturaKalir({ lineas: [] }));
  eq(t.monto, "15.00"); eq(/no se pudo comprobar/.test(t.aviso), true);
  const medio = ppTotalDeLectura(ppLecturaKalir({ lineas: [{ descripcion: "a", total: 3 }, { descripcion: "b", total: null }] }));
  eq(/no se pudo comprobar/.test(medio.aviso), true, "con un renglón sin leer, la suma no prueba nada");
  eq(ppTotalDeLectura(ppLecturaKalir({ total: null })).monto, "");
});
// Lo que devuelve el modelo no es de confianza: cualquier forma rara termina en campos vacíos, no en un error.
test("una respuesta del modelo con forma rara no rompe nada ni inventa datos", () => {
  [null, "hola", [], { total: "quince", lineas: "x", dudas: 5, numero: { a: 1 } }].forEach(o => {
    const L = ppNormalizarLectura(o);
    eq(L.total, null); eq(L.lineas.length, 0); eq(L.numero, ""); eq(L.dudas.length, 0);
    const r = ppCruzarFactura(L, ppPlantillaBLVD(), []);
    eq(r.fila, null); eq(r.monto, ""); eq(r.factura, "");
  });
  const L = ppNormalizarLectura({ numero: "N° 3,404", total: "1,250.50", manuscrito: "sí" });
  eq(L.numero, "3 404", "la coma no puede llegar a la línea de pago"); eq(L.total, 1250.5); eq(L.manuscrito, false);
});
test("las dudas del modelo y la factura repetida llegan como avisos", () => {
  const ya = [ppPago({ cuenta: "0447000000001", factura: "3404" })];
  const r = ppCruzarFactura(ppLecturaKalir({ dudas: ["el total podría ser 13.00"] }), ppPlantillaBLVD(), ya);
  eq(/Duda de lectura: el total podría ser 13.00/.test(r.avisos.join("|")), true);
  eq(/ya está pendiente/.test(r.avisos.join("|")), true);
});
const ppConLector = (json) => { global.claude = { use: n => Promise.resolve(n === "sample" ? Object.assign(() => {}, { json }) : null) }; };
testAsync("leer una foto: lo propuesto queda para revisar, no entra solo a los pendientes", async () => {
  let pedido = null;
  ppVaciarPlantilla(); ppImportar([ppArch("P.txt", ["BLVD", "0447000000001,PAGO DE PROVEEDOR ROSY MIRANDA TRANSPORTE KALIR"])]);
   STATE.mod4.pagos = [];
  STATE.mod4.lector = { tipos: ["image/jpeg"], sample: { json: (prompt, opts) => { pedido = { prompt, opts }; return Promise.resolve({
    proveedor: "TRANSPORTE KALIR SMILE", numero: "3404", cliente: "BLVD Quinta Ave", lineas: [{ descripcion: "a", total: 3 }, { descripcion: "b", total: 12 }], total: 15, manuscrito: true, dudas: [] }); } } };
  const it = { id: "f1", nombre: "factura.jpg", file: { name: "factura.jpg" }, mini: "", estado: "en cola", form: null };
  STATE.mod4.fotos = [it];
  await ppLeerFoto(it);
  eq(it.estado, "leída");
  eq(pedido.opts.images[0], it.file, "la foto viaja como imagen");
  eq(/BLVD/.test(pedido.prompt), true, "el pedido nombra las empresas de la plantilla");
  eq(it.form.empresa + "|" + it.form.factura + "|" + it.form.monto, "BLVD|3404|15.00");
  eq(STATE.mod4.pagos.length, 0, "leer no agrega nada por su cuenta");
  renderModulo4();
  eq(store.pagosArea4.innerHTML.indexOf("TRANSPORTE KALIR SMILE") !== -1, true);
});
testAsync("si Claude no puede leer la foto, se dice por qué y no se propone nada", async () => {
  STATE.mod4.lector = { tipos: [], sample: { json: () => Promise.reject({ code: "image_rejected", message: "x" }) } };
  const it = { id: "f2", nombre: "rota.jpg", file: {}, mini: "", estado: "en cola", form: null };
  STATE.mod4.fotos = [it];
  await ppLeerFoto(it);
  eq(it.estado, "error"); eq(/no aceptó la imagen/.test(it.error), true); eq(it.form, null);
  STATE.mod4.lector = { tipos: [], sample: { json: () => Promise.reject({ code: "not_granted", message: "x" }) } };
  it.estado = "en cola"; await ppLeerFoto(it);
  eq(STATE.mod4.lector, false, "sin permiso, la lectura se apaga para toda la vista");
  STATE.mod4.fotos = []; STATE.mod4.lector = false; ppVaciarPlantilla();
});

grupo("Plantilla de pagos — la plantilla guardada y editable");

const ppBase = () => { ppVaciarPlantilla(); STATE.mod4.pagos = []; return ppImportar([ppArch("P.txt", [
  "SUFECHI",  "0313000000005,PAGO DE PROVEEDOR,EMPRESAS CARBONE SA", "0447000000001,PAGO DE PROVEEDOR,ROSY MIRANDA TRANSPORTE KALIR",
  "SHOPPING", "0312000000005,PAGO DE PROVEEDOR EMPRESAS CARBONE,BG", "0447000000001,PAGO DE PROVEEDOR,ROSY MIRANDA TRANSPORTE KALIR",
              "0345000000008,PAGO DE PROVEEDOR PRESTA PANAMA ALBERTO MONTEZUMA,",
  "BLVD",     "0447000000001,PAGO DE PROVEEDOR ROSY MIRANDA TRANSPORTE KALIR", "0345000000008,PAGO DE PROVEEDOR PRESTA PANAMA ARELYS SALDANA,BG",
              "0457000016"])]); };
const ppDe = (empresa, patron) => ppFilas().filter(f => f.empresa === empresa && patron.test(f.nombre))[0];

// Pedido de Diba: la plantilla madre tiene que estar siempre, sin subirla en cada sesión.
test("la plantilla queda guardada: al volver a abrir el módulo está ahí", () => {
  const imp = ppBase();
  eq(imp.nuevas, 7);
  STATE.mod4.filas = null; STATE.mod4.plantilla = undefined; STATE.mod4.importe = null;   // como al recargar la página
  renderModulo4();
  eq(STATE.mod4.plantilla.filas.length, 7);
  eq(STATE.mod4.plantilla.empresas.join("|"), "SUFECHI|SHOPPING|BLVD");
  eq(store.resultsArea4.innerHTML.indexOf("ROSY MIRANDA TRANSPORTE KALIR") !== -1, true);
  eq(STATE.mod4.sinGuardar, false);
});
// Importar SUMA: no borra ni pisa. Si pisara, cada reimportación desharía lo corregido en la app.
test("importar de nuevo suma lo que falta y no pisa lo editado", () => {
  ppBase();
  ppEditarBeneficiario(ppDe("BLVD", /KALIR/).id, { cuenta: "0447000000001", nombre: "ROSY MIRANDA TRANSPORTE KALIR", banco: "BG", noUsar: false });
  const imp = ppImportar([ppArch("P2.txt", ["BLVD", "0447000000001,PAGO DE PROVEEDOR ROSY MIRANDA TRANSPORTE KALIR", "0430000000077,PAGO DE PROVEEDOR JORGE ARAUZ,BG"])]);
  eq(imp.nuevas, 1); eq(imp.repetidas, 1);
  eq(ppDe("BLVD", /KALIR/).banco, "Banco General", "el banco que se le puso a mano sigue ahí");
  eq(ppFilas().length, 8);
});
// Los hallazgos de LECTURA son del archivo; los de cuenta se recalculan siempre sobre toda la plantilla.
test("los controles de cuenta se recalculan al cambiar la plantilla", () => {
  ppBase();
  const tipos = () => STATE.mod4.plantilla.hallazgos.map(h => h.tipo).sort().join(",");
  eq(tipos(), "nombreDosCuentas,sinNombre", "Carbone con dos cuentas + la línea cortada del archivo");
  eq(ppDe("SHOPPING", /CARBONE/).enConflicto, true);
  // corregir el dígito de la cuenta de Shopping cierra el conflicto
  ppEditarBeneficiario(ppDe("SHOPPING", /CARBONE/).id, { cuenta: "0313000000005", nombre: "EMPRESAS CARBONE", banco: "BG", noUsar: false });
  eq(tipos(), "sinNombre");
  eq(ppDe("SHOPPING", /CARBONE/).enConflicto, false);
  // y agregar el mismo nombre con otra cuenta lo abre de nuevo
  ppAgregarBeneficiario({ empresa: "blvd", cuenta: "0999000000005", nombre: "Empresas Carbone", banco: "" });
  eq(tipos(), "nombreDosCuentas,sinNombre");
});
test("un beneficiario escrito a mano se valida antes de guardarse", () => {
  ppBase();
  const v = (d) => ppValidarBeneficiario(ppFilas(), Object.assign({ empresa: "BLVD", cuenta: "0430000000077", nombre: "JORGE ARAUZ", banco: "" }, d), null);
  eq(/solo números/.test(v({ cuenta: "0430-0000-77" }).error), true, "sin guiones");
  eq(/solo números/.test(v({ cuenta: "04300000007A" }).error), true);
  eq(/solo números/.test(v({ cuenta: "123" }).error), true, "demasiado corta");
  eq(/Falta el nombre/.test(v({ nombre: " , " }).error), true);
  eq(/Falta la empresa/.test(v({ empresa: "" }).error), true);
  eq(/ya está en la lista de BLVD/.test(v({ cuenta: "0447000000001", nombre: "Rosy Miranda Transporte Kalir S.A." }).error), true, "la misma línea no entra dos veces");
  const ok = v({ empresa: " tejar ", nombre: "Arauz, Jorge", banco: "bg" }).fila;
  eq(ok.empresa, "TEJAR", "una empresa nueva se puede crear al cargar su primer beneficiario");
  eq(ok.nombre, "Arauz Jorge", "el nombre nunca conserva una coma"); eq(ok.banco, "Banco General");
});
/* Corregir una cuenta es lo más delicado de esta pantalla. Un proveedor tiene una sola cuenta, así que la
   misma línea en las demás empresas se corrige junto — y los pagos pendientes, que guardan la cuenta con
   la que se cargaron, pasan a la nueva y vuelven a pedir confirmación. Sin eso, el pago que ya estaba
   cargado saldría a la cuenta que se acaba de corregir. */
test("corregir una cuenta la corrige en todas las empresas y en los pagos pendientes", () => {
  ppBase();
  STATE.mod4.pagos = [ppPago({ empresa: "SUFECHI", factura: "9", confirmado: true }), ppPago({ empresa: "BLVD", factura: "3404", confirmado: true }),
    ppPago({ empresa: "BLVD", cuenta: "0345000000008", nombre: "PRESTA PANAMA ARELYS SALDANA", factura: "1", confirmado: true })];
  const al = ppAlcanceDeCuenta(ppDe("BLVD", /KALIR/));
  eq(al.otras.length, 2); eq(al.pagos.length, 2);
  const r = ppEditarBeneficiario(ppDe("BLVD", /KALIR/).id, { cuenta: "0447000000999", nombre: "ROSY MIRANDA TRANSPORTE KALIR", banco: "", noUsar: false });
  eq(r.otras, 2); eq(r.pagos, 2);
  eq(ppFilas().filter(f => /KALIR/.test(f.nombre)).every(f => f.cuenta === "0447000000999"), true, "las tres empresas");
  eq(STATE.mod4.pagos.filter(p => /KALIR/.test(p.nombre)).every(p => p.cuenta === "0447000000999" && !p.confirmado), true, "los dos pagos, sin confirmar");
  const presta = STATE.mod4.pagos[2];
  eq(presta.cuenta + "|" + presta.confirmado, "0345000000008|true", "un pago a otra línea no se toca");
  STATE.mod4.pagos = [];
});
// Una cuenta con varias personas: cambiar la de una NO arrastra a las demás, que son otras líneas.
test("cambiar la cuenta de una línea no toca a otra persona que compartía la cuenta", () => {
  ppBase();
  ppEditarBeneficiario(ppDe("BLVD", /ARELYS/).id, { cuenta: "0345000000777", nombre: "PRESTA PANAMA ARELYS SALDANA", banco: "BG", noUsar: false });
  eq(ppDe("SHOPPING", /MONTEZUMA/).cuenta, "0345000000008");
});
test("marcar NO USAR desde la app bloquea la línea para pagos; quitarla la saca de la lista", () => {
  ppBase();
  const k = ppDe("BLVD", /KALIR/);
  ppEditarBeneficiario(k.id, { cuenta: k.cuenta, nombre: k.nombre, banco: "", noUsar: true });
  eq(ppBeneficiarios(STATE.mod4.plantilla, "BLVD", false).some(f => /KALIR/.test(f.nombre)), false);
  eq(STATE.mod4.plantilla.hallazgos.some(h => h.tipo === "noUsar"), true);
  eq(ppQuitarBeneficiario(k.id), true);
  eq(ppFilas().length, 6); eq(ppDe("BLVD", /KALIR/), undefined);
});
/* El respaldo tiene que volver igual. Va sin el prefijo «PAGO DE PROVEEDOR»: con él, al reimportar se le
   despegaría el banco a un nombre que termina en uno ("TRASPASO A CALIZAS A CANAL BANK"). */
test("la plantilla descargada como .txt se vuelve a importar idéntica", () => {
  ppBase();
  ppAgregarBeneficiario({ empresa: "CALIZAS", cuenta: "1200000007", nombre: "TRASPASO A CALIZAS A CANAL BANK", banco: "" });
  ppAgregarBeneficiario({ empresa: "CALIZAS", cuenta: "0342000000021", nombre: "ZAROSA", banco: "BG", noUsar: true });
  const foto = () => ppFilas().map(f => [f.empresa, f.cuenta, f.nombre, f.banco, f.noUsar].join("|")).join("\n");
  const antes = foto(), txt = ppPlantillaComoTexto(ppFilas());
  eq(/PAGO DE PROVEEDOR/.test(txt), false);
  ppVaciarPlantilla();
  eq(ppImportar([{ nombre: "plantilla madre de pagos.txt", texto: txt }]).nuevas, 9);
  eq(foto(), antes);
});
// Hallazgo de diseño: guardarPref se traga el error si el navegador no deja escribir. Acá se avisa.
test("si el navegador no deja guardar, se dice en vez de perderlo en silencio", () => {
  ppBase();
  const orig = localStorage.setItem;
  localStorage.setItem = () => { throw new Error("QuotaExceeded"); };
  try { ppAgregarBeneficiario({ empresa: "BLVD", cuenta: "0430000000077", nombre: "JORGE ARAUZ", banco: "" }); } finally { localStorage.setItem = orig; }
  eq(STATE.mod4.sinGuardar, true);
  renderModulo4();
  eq(/no dejó guardar la plantilla/.test(global.app.innerHTML), true);
  ppGuardarFilas(); eq(STATE.mod4.sinGuardar, false);
});
test("sin plantilla se puede empezar una a mano, y la tabla ofrece editar cada línea", () => {
  ppVaciarPlantilla();
  renderModulo4();
  eq(store.resultsArea4.innerHTML.indexOf("ppAltaAbrir") !== -1, true, "el alta está aunque no haya ningún .txt");
  ppAgregarBeneficiario({ empresa: "BLVD", cuenta: "0430000000077", nombre: "<i>JORGE</i>", banco: "" });
  STATE.mod4.editando = null; renderModulo4();
  const h = store.resultsArea4.innerHTML;
  eq(h.indexOf("pp-editar") !== -1 && h.indexOf("pp-borrar") !== -1, true);
  eq(h.indexOf("<i>JORGE</i>"), -1, "lo escrito a mano también se escapa");
  STATE.mod4.editando = { id: ppFilas()[0].id, cuenta: "0430000000077", nombre: "JORGE", banco: "", noUsar: false, error: "" };
  renderResultadosMod4();
  eq(store.resultsArea4.innerHTML.indexOf("ppEdGuardar") !== -1, true);
  STATE.mod4.editando = null; ppVaciarPlantilla();
});

/* Hallazgo: dentro de claude.ai el visor ignora los enlaces de descarga, así que el botón no hacía nada —
   y aun así se anotaba la descarga y quedaba habilitado «Plantilla generada». Se podían borrar los pagos
   sin tener el archivo. Ahora la descarga se anota solo si el archivo de verdad se entregó. */
grupo("Plantilla de pagos — la descarga dentro de claude.ai");
const ppConVisor = (save) => { global.claude = { use: n => Promise.resolve(n === "downloads" ? { save } : null) }; };
testAsync("el archivo se ofrece por el permiso de descargas, con su nombre y su contenido", async () => {
  let pedido = null;
  ppConVisor(req => { pedido = req; return Promise.resolve({ status: "saved" }); });
  STATE.mod4.pagos = [ppPago()]; STATE.mod4.descargas = {};
  eq(await ppBajarPlantilla("BLVD"), true);
  eq(/^pago proveedores STG BLVD \d+ de [a-z]+ \d{4}\.txt$/.test(pedido.filename), true, pedido.filename);
  eq(pedido.data, "0447000000001,ROSY MIRANDA TRANSPORTE KALIR 3404,15.00");
  eq(STATE.mod4.descargas.BLVD, pedido.data, "la descarga queda anotada");
});
testAsync("si se cancela el guardado, la descarga NO se anota y «generada» sigue deshabilitada", async () => {
  ppConVisor(() => Promise.reject({ code: "declined", message: "" }));
  STATE.mod4.pagos = [ppPago()]; STATE.mod4.descargas = {};
  eq(await ppBajarPlantilla("BLVD"), false);
  eq(STATE.mod4.descargas.BLVD, undefined);
  renderModulo4();
  eq(/pp-generada"[^>]*disabled/.test(store.pagosArea4.innerHTML), true);
});
testAsync("un Excel también sale por el permiso de descargas dentro de claude.ai", async () => {
  let pedido = null;
  ppConVisor(req => { pedido = req; return Promise.resolve({ status: "saved" }); });
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["a", 1]]), "H");
  eq(await guardarLibro(wb, "prueba.xlsx"), true);
  eq(pedido.filename, "prueba.xlsx");
  eq(XLSX.read(pedido.data, { type: "array" }).SheetNames[0], "H", "lo que se entrega es un libro válido");
});
testAsync("fuera de claude.ai el Excel sigue saliendo por XLSX.writeFile", async () => {
  delete global.claude;
  const orig = XLSX.writeFile; let nombre = null;
  XLSX.writeFile = (wb, n) => { nombre = n; };
  try { eq(await guardarLibro(XLSX.utils.book_new(), "igual.xlsx"), true); } finally { XLSX.writeFile = orig; }
  eq(nombre, "igual.xlsx");
  STATE.mod4.pagos = []; STATE.mod4.descargas = {};
});

/* =========================================================================
   LA BASE COMPARTIDA
   Dentro de claude.ai la plantilla, los pagos y las facturas de WhatsApp viven en la base de la página.
   Acá va una base de mentira en memoria, con la misma forma que la real (doc/collection/onSnapshot).
   ========================================================================= */
grupo("Plantilla de pagos — la base compartida");

function baseFalsa(inicial, opciones) {
  const docs = new Map(Object.entries(inicial || {})), subs = [], escrituras = [], turnos = {};
  const copia = v => JSON.parse(JSON.stringify(v));
  const foto = col => {
    const ds = [...docs.entries()].filter(([k]) => k.split("/")[0] === col).sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([k, v]) => ({ id: k.split("/")[1], exists: true, data: () => copia(v), metadata: { fromCache: false, hasPendingWrites: false } }));
    return { docs: ds, size: ds.length, empty: !ds.length, docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } };
  };
  const avisar = col => subs.filter(s => s.col === col).forEach(s => s.next(foto(col)));
  const db = {
    doc: ruta => ({
      set: d => { escrituras.push("set " + ruta); docs.set(ruta, copia(d)); avisar(ruta.split("/")[0]); return Promise.resolve(); },
      delete: () => { escrituras.push("delete " + ruta); docs.delete(ruta); avisar(ruta.split("/")[0]); return Promise.resolve(); },
      acquire: o => { if (turnos[ruta] && turnos[ruta] !== o.holder) return Promise.resolve({ acquired: false }); turnos[ruta] = o.holder; return Promise.resolve({ acquired: true, holder: o.holder }); },
      onSnapshot: next => { const dar = () => next({ id: ruta.split("/")[1], exists: docs.has(ruta), data: () => (docs.has(ruta) ? copia(docs.get(ruta)) : undefined) });
        subs.push({ col: ruta.split("/")[0], next: dar }); if (!(opciones && opciones.muda)) Promise.resolve().then(dar); return () => {}; }
    }),
    collection: col => ({ onSnapshot: next => { subs.push({ col, next }); if (!(opciones && opciones.muda)) Promise.resolve().then(() => next(foto(col))); return () => {}; } })
  };
  return { db, docs, escrituras, deOtro(ruta, d) { if (d === null) docs.delete(ruta); else docs.set(ruta, copia(d)); avisar(ruta.split("/")[0]); } };
}
const ppTic = () => new Promise(r => setTimeout(r, 5));
// Abre el módulo "dentro de claude.ai" con esa base, y espera a que llegue.
async function ppAbrirConBase(F) {
  ppBaseReiniciar();
  global.claude = { use: n => Promise.resolve(n === "db" ? F.db : null) };
  Object.assign(STATE.mod4, { filas: null, pagos: null, pagadas: null, plantilla: undefined, importe: null, editando: null, bandeja: [], fotos: [], descargas: {}, lector: false, podadas: 0 });
  STATE.view = "modulo4"; renderModulo4();
  await ppTic();
}
function ppCerrarBase() { delete global.claude; ppBaseReiniciar(); PP_BASE.iniciada = true; STATE.view = "menu";
  Object.assign(STATE.mod4, { filas: null, pagos: null, pagadas: null, plantilla: undefined, importe: null, bandeja: [], fotos: [], podadas: 0 }); }
const ppDocBLVD = () => ({ empresa: "BLVD", orden: 0, filas: [
  { id: "b1", cuenta: "0447000000001", nombre: "ROSY MIRANDA TRANSPORTE KALIR", banco: "", nota: "", noUsar: false },
  { id: "b2", cuenta: "0430000000077", nombre: "JORGE ARAUZ", banco: "Banco General", nota: "", noUsar: false }] });

/* La regla que protege a todo el equipo: comparar contra una base "vacía" que todavía no llegó subiría la
   copia vieja de este navegador encima de la de todos. */
testAsync("antes de recibir la base no se muestra lo local ni se escribe nada", async () => {
  ppCerrarBase(); ppVaciarPlantilla();
  ppImportar([ppArch("P.txt", ["TEJAR", "0301000000020,PAGO DE PROVEEDOR COCHEZ Y CIA,BG"])]);     // copia local de antes
  const F = baseFalsa({ "plantilla/BLVD": ppDocBLVD() }, { muda: true });
  await ppAbrirConBase(F);
  eq(ppBaseLista(), false);
  eq(/Conectando con la base compartida/.test(global.app.innerHTML), true);
  eq(ppFilas().length, 0, "la copia de este navegador no se muestra");
  ppAgregarBeneficiario({ empresa: "TEJAR", cuenta: "0301000000021", nombre: "ALGUIEN", banco: "" });
  ppGuardarPagos(); await ppTic();
  eq(F.escrituras.length, 0, "y nada llega a la base");
  ppCerrarBase();
});
testAsync("al abrir, la plantilla y los pagos son los de la base, no los del navegador", async () => {
  const F = baseFalsa({ "plantilla/BLVD": ppDocBLVD(),
    "pagos/p1": { id: "p1", empresa: "BLVD", cuenta: "0447000000001", nombre: "ROSY MIRANDA TRANSPORTE KALIR", factura: "3404", monto: "15.00", confirmado: true, creado: 5 } });
  await ppAbrirConBase(F);
  eq(ppBaseLista(), true); eq(ppCompartida(), true);
  eq(ppFilas().map(f => f.nombre).join("|"), "ROSY MIRANDA TRANSPORTE KALIR|JORGE ARAUZ");
  eq(STATE.mod4.pagos.length, 1); eq(STATE.mod4.pagos[0].confirmado, true);
  eq(/base compartida/.test(global.app.innerHTML), true);
  eq(/quedaron guardados de antes/.test(global.app.innerHTML), true, "ofrece pasar la copia que quedó en el navegador");
  eq(F.escrituras.length, 0, "abrir no escribe nada");
  ppCerrarBase();
});
testAsync("cada cambio escribe solo el documento que cambió", async () => {
  const F = baseFalsa({ "plantilla/BLVD": ppDocBLVD(), "plantilla/SUFECHI": { empresa: "SUFECHI", orden: 1, filas: [{ id: "s1", cuenta: "0752000000001", nombre: "OVIDIO NUNEZ", banco: "", nota: "", noUsar: false }] } });
  await ppAbrirConBase(F);
  ppEditarBeneficiario("b2", { cuenta: "0430000000077", nombre: "JORGE ARAUZ", banco: "BAC", noUsar: false }); await ppTic();
  eq(F.escrituras.join(","), "set plantilla/BLVD", "SUFECHI no se toca");
  eq(F.docs.get("plantilla/BLVD").filas[1].banco, "BAC");
  const r = ppNuevoPago(ppPagos(), "BLVD", ppFilas()[0], "3404", "15"); ppPagos().push(r.pago); ppGuardarPagos(); await ppTic();
  eq(F.escrituras[1], "set pagos/" + r.pago.id);
  ppGuardarPagos(); ppGuardarFilas(); await ppTic();
  eq(F.escrituras.length, 2, "guardar sin cambios no escribe");
  STATE.mod4.pagos[0].confirmado = true; ppGuardarPagos(); await ppTic();
  eq(ppMarcarGenerada("BLVD"), 1); ppGuardarPagos(); await ppTic();
  // Desde el 18-nov-2026 (pedido de Diba) al generarse queda la ficha en «pagadas», para no pagarla dos veces.
  eq(F.escrituras.slice(2).join(","), "set pagos/" + r.pago.id + ",set pagadas/f-0447000000001-3404,delete pagos/" + r.pago.id, "al generarse la plantilla, el pago se borra para todos y queda su ficha");
  eq(F.docs.has("pagos/" + r.pago.id), false);
  ppAgregarBeneficiario({ empresa: "TEJAR", cuenta: "0301000000020", nombre: "COCHEZ Y CIA", banco: "" }); await ppTic();
  eq(F.escrituras[5], "set plantilla/TEJAR"); eq(F.docs.get("plantilla/TEJAR").orden, 2, "una empresa nueva va al final");
  ppQuitarBeneficiario(ppFilas().filter(f => f.empresa === "TEJAR")[0].id); await ppTic();
  eq(F.escrituras[6], "delete plantilla/TEJAR", "una empresa sin beneficiarios deja de existir");
  ppCerrarBase();
});
testAsync("lo que cambia otra persona llega solo, y no se reescribe", async () => {
  const F = baseFalsa({ "plantilla/BLVD": ppDocBLVD() });
  await ppAbrirConBase(F);
  const otro = ppDocBLVD(); otro.filas[0].cuenta = "0447000000999";
  F.deOtro("plantilla/BLVD", otro);
  F.deOtro("pagos/p9", { empresa: "BLVD", cuenta: "0447000000999", nombre: "ROSY MIRANDA TRANSPORTE KALIR", factura: "7", monto: "20.00", confirmado: false, creado: 1 });
  eq(ppFilas()[0].cuenta, "0447000000999");
  eq(STATE.mod4.pagos[0].id, "p9");
  eq(/0447000000999/.test(store.resultsArea4.innerHTML), true, "y la pantalla se redibuja");
  F.deOtro("pagos/p9", null);
  eq(STATE.mod4.pagos.length, 0, "si otro genera la plantilla, el pago desaparece acá también");
  ppGuardarFilas(); ppGuardarPagos(); await ppTic();
  eq(F.escrituras.length, 0);
  ppCerrarBase();
});
// Un documento de la base es dato de afuera: lo que no tenga forma de línea de pago no entra a la plantilla.
testAsync("la pantalla dice cuándo se revisó el WhatsApp por última vez", async () => {
  const F = baseFalsa({ "plantilla/BLVD": ppDocBLVD(), "config/whatsapp": { ultimo: { "50762292831": 4 }, corrida: "2026-11-17 08:17 <b>" } });
  await ppAbrirConBase(F);
  eq(/Última revisión del WhatsApp: 2026-11-17 08:17 &lt;b&gt;\./.test(store.pagosArea4.innerHTML), true);
  ppCerrarBase();
});
testAsync("una fila rota en la base no entra a la plantilla", async () => {
  const F = baseFalsa({ "plantilla/BLVD": { empresa: "BLVD", orden: 0, filas: [null, { cuenta: "12ab", nombre: "X" }, { cuenta: "0447000000001", nombre: "" },
    { cuenta: "0447000000001", nombre: "KALIR, ROSY" }] }, "plantilla/ROTO": { empresa: 5, filas: "no" } });
  await ppAbrirConBase(F);
  eq(ppFilas().length, 1); eq(ppFilas()[0].nombre, "KALIR ROSY", "y el nombre sigue sin poder traer una coma");
  ppCerrarBase();
});
testAsync("la copia que quedó en el navegador se suma a la base sin pisarla", async () => {
  ppCerrarBase(); ppVaciarPlantilla(); LS["miAsistenteContable.prefs"] = "{}";
  ppImportar([ppArch("P.txt", ["BLVD", "0447000000001,PAGO DE PROVEEDOR ROSY MIRANDA TRANSPORTE KALIR,BG", "TEJAR", "0301000000020,PAGO DE PROVEEDOR COCHEZ Y CIA,BG"])]);
  STATE.mod4.pagos = [ppPago({ id: "viejo", factura: "88", confirmado: true })]; ppGuardarPagos();
  const F = baseFalsa({ "plantilla/BLVD": ppDocBLVD() });
  await ppAbrirConBase(F);
  const r = ppPasarCopiaLocal(); await ppTic();
  eq(r.filas, 1, "solo TEJAR: la línea de BLVD ya estaba"); eq(r.pagos, 1);
  eq(F.docs.get("plantilla/BLVD").filas[0].banco, "", "la de la base no se pisa con la del navegador");
  eq(F.docs.get("plantilla/TEJAR").filas[0].nombre, "COCHEZ Y CIA");
  eq(F.docs.get("pagos/viejo").confirmado, false, "un pago que entra a la base hay que volver a confirmarlo");
  eq(ppCopiaLocal().filas.length, 0, "y no se vuelve a ofrecer");
  ppCerrarBase(); LS["miAsistenteContable.prefs"] = "{}";
});
/* Dos personas con los mismos pagos confirmados bajan cada una su archivo y los dos se suben al banco.
   El turno deja pasar a una sola. */
testAsync("el turno de una empresa lo tiene una sola pestaña a la vez", async () => {
  const F = baseFalsa({ "plantilla/BLVD": ppDocBLVD(), "pagos/p1": { empresa: "BLVD", cuenta: "0447000000001", nombre: "ROSY MIRANDA TRANSPORTE KALIR", factura: "3404", monto: "15.00", confirmado: true, creado: 1 } });
  await ppAbrirConBase(F);
  let guardados = 0;
  global.claude = { use: n => Promise.resolve(n === "db" ? F.db : n === "downloads" ? { save: () => { guardados++; return Promise.resolve({ status: "saved" }); } } : null) };
  PP_BASE.pestana = "ana"; eq(await ppBajarPlantilla("BLVD"), true);
  PP_BASE.pestana = "beto"; STATE.mod4.descargas = {};
  eq(await ppBajarPlantilla("BLVD"), false, "la segunda persona no baja el archivo");
  eq(guardados, 1); eq(STATE.mod4.descargas.BLVD, undefined);
  eq(await ppBajarPlantilla("SUFECHI"), false, "sin pagos confirmados no hay nada que bajar");
  PP_BASE.pestana = "ana"; eq(await ppBajarPlantilla("BLVD"), true, "la primera puede volver a bajarlo");
  ppCerrarBase();
});
/* Pedido de Diba: lo que llega por LetsBot queda guardado y a la vista de todos hasta que la plantilla
   se da por generada. La factura entra a la bandeja, de ahí al pago pendiente —con su foto, quién la
   mandó y cuándo— y se va con él. */
const ppFacturaWA = (o) => Object.assign({ lectura: { proveedor: "TRANSPORTE KALIR SMILE", numero: "3404", cliente: "BLVD Quinta Ave",
  lineas: [{ descripcion: "a", total: 3 }, { descripcion: "b", total: 12 }], total: 15, manuscrito: true, dudas: [] },
  foto: "0123456789abcdef0123456789abcdef", nombre: "Diba", de: "50762292831", recibido: "2026-11-16 23:28:13", mensaje: 4,
  nota: "para pago" }, o || {});   // desde el 17-dic-2026 sin «pago» en el chat iría a registro
testAsync("una factura de WhatsApp aparece para revisar, con su foto y su propuesta", async () => {
  const F = baseFalsa({ "plantilla/BLVD": ppDocBLVD(), "bandeja/wa-4": ppFacturaWA() });
  await ppAbrirConBase(F);
  eq(STATE.mod4.bandeja.length, 1);
  const h = store.pagosArea4.innerHTML, it = STATE.mod4.bandeja[0];
  eq(/Llegó por WhatsApp de Diba · 2026-11-16 23:28:13/.test(h), true);
  eq(h.indexOf('src="/_blob/0123456789abcdef0123456789abcdef"') !== -1, true, "la foto es la que quedó guardada en la página");
  eq(it.form.empresa + "|" + it.form.factura + "|" + it.form.monto, "BLVD|3404|15.00");
  eq(F.escrituras.length, 0, "verla no cambia nada");
  // otra persona la corrige mientras tanto: lo que yo estaba editando no se pierde
  // (otra factura: la misma reenviada saldría sola de la lista, ver la prueba de las repetidas)
  it.form.monto = "16.00"; F.deOtro("bandeja/wa-5", ppFacturaWA({ mensaje: 5, recibido: "2026-11-17 08:00:00",
    lectura: Object.assign({}, ppFacturaWA().lectura, { numero: "3405" }) }));
  eq(STATE.mod4.bandeja.length, 2); eq(STATE.mod4.bandeja[0].form.monto, "16.00");
  ppCerrarBase();
});
testAsync("al pasarla a pendientes se lleva la foto y deja la bandeja; al generarse, se borra todo", async () => {
  const F = baseFalsa({ "plantilla/BLVD": ppDocBLVD(), "bandeja/wa-4": ppFacturaWA() });
  await ppAbrirConBase(F);
  const r = ppFacturaAPendientes(STATE.mod4.bandeja[0]); await ppTic();
  eq(F.docs.has("bandeja/wa-4"), false, "sale de la bandeja para todos");
  const d = F.docs.get("pagos/" + r.pago.id);
  eq(d.origen + "|" + d.foto + "|" + d.de + "|" + d.recibido + "|" + d.confirmado, "whatsapp|0123456789abcdef0123456789abcdef|Diba|2026-11-16 23:28:13|false");
  eq(/Llegó por WhatsApp de Diba/.test(store.pagosArea4.innerHTML) && /\/_blob\/0123456789abcdef0123456789abcdef/.test(store.pagosArea4.innerHTML), true, "el pago pendiente muestra de dónde salió");
  STATE.mod4.pagos[0].confirmado = true; ppGuardarPagos(); ppMarcarGenerada("BLVD"); ppGuardarPagos(); await ppTic();
  // Del pago solo queda la ficha mínima del registro de pagadas. Desde el 3-dic-2026 la ficha guarda el id de la
  // foto (no la foto): Diba pidió que las facturas pagadas también lleguen a la carpeta de la PC.
  eq([...F.docs.keys()].join(","), "plantilla/BLVD,pagadas/f-0447000000001-3404", "del pago solo queda su ficha de pagada");
  eq(Object.keys(F.docs.get("pagadas/f-0447000000001-3404")).sort().join(","), "cuenta,empresa,factura,fecha,foto,id,junto,linea,monto,nombre,proveedor,ts", "con el id de la foto (junto y linea: si salió en un solo pago con otras)");
  ppCerrarBase();
});
/* Pedido de Diba (17-nov-2026): lo que ya pasó la verificación no se queda en «Facturas por revisar».
   La Fonchy 0000009646 y la Mirna Morales 185 llegaron dos veces por WhatsApp: la primera pasó a pendientes
   y la copia se quedaba en la lista, rechazada por repetida cada vez. */
testAsync("una factura que ya está en pendientes, o que llegó dos veces, sale sola de la lista", async () => {
  const otra = (n, o) => ppFacturaWA(Object.assign({ mensaje: n, lectura: Object.assign({}, ppFacturaWA().lectura, o || {}) }));
  const F = baseFalsa({ "plantilla/BLVD": ppDocBLVD(), "bandeja/wa-4": ppFacturaWA(),
    "bandeja/wa-6": otra(6, { numero: "0000003404" }),                     // la misma, con los ceros del talonario
    "bandeja/wa-7": otra(7, { numero: "3404", total: 16, lineas: [] }),     // mismo número, otro total: otro documento
    "bandeja/wa-8": otra(8, { numero: null }),                              // sin número: no se decide nada
    "bandeja/wa-9": otra(9, { numero: null }) });
  await ppAbrirConBase(F);
  eq(STATE.mod4.bandeja.map(x => x.id).join(","), "wa-4,wa-7,wa-8,wa-9", "la copia de wa-4 sale sola; las dudosas se quedan");
  eq(F.docs.has("bandeja/wa-6"), false, "y sale para todos");
  eq(/1 repetida quitada/.test(store.pagosArea4.innerHTML), true, "y se dice");
  ppFacturaAPendientes(STATE.mod4.bandeja[0]); await ppTic();
  F.deOtro("bandeja/wa-10", otra(10, { proveedor: "Transporte Kalir Smile, S.A." }));   // la reenvían después de pasarla
  renderPagosMod4(); await ppTic();
  eq(F.docs.has("bandeja/wa-10"), false, "la que ya está en pendientes no vuelve a la lista");
  // contra un pago alcanza proveedor y número: Abrego 22421 llegó por 2,006.00 y se pagó 1,976.54 (nota de crédito)
  eq(STATE.mod4.bandeja.map(x => x.id).join(","), "wa-8,wa-9", "wa-7 es la misma factura 3404 de Kalir, ya pendiente");
  ppCerrarBase();
});
/* Pedido de Diba (18-nov-2026): al generar la plantilla los pagos se borran y la app olvidaba qué se pagó;
   una factura reenviada días después entraba como nueva y salía dos veces. Queda una ficha por 12 meses. */
testAsync("una factura ya pagada no se vuelve a cargar: ni a mano, ni si la reenvían por WhatsApp", async () => {
  const F = baseFalsa({ "plantilla/BLVD": ppDocBLVD(), "bandeja/wa-4": ppFacturaWA() });
  await ppAbrirConBase(F);
  ppFacturaAPendientes(STATE.mod4.bandeja[0]); await ppTic();
  STATE.mod4.pagos[0].confirmado = true; ppGuardarPagos(); ppMarcarGenerada("BLVD"); ppGuardarPagos(); await ppTic();
  eq(STATE.mod4.pagos.length, 0, "el pago se fue con la plantilla");
  const fila = ppBeneficiarios(STATE.mod4.plantilla, "BLVD", true).filter(f => f.cuenta === "0447000000001")[0];
  const r = ppNuevoPago(ppPagos(), "BLVD", fila, "0000003404", "15.00");
  eq(/ya se pagó el \d{4}-\d{2}-\d{2} en la plantilla de BLVD por B\/ 15\.00/.test(r.error || ""), true, "a mano: bloqueada, aunque traiga los ceros del talonario");
  eq(!!ppNuevoPago(ppPagos(), "BLVD", fila, "3405", "15.00").pago, true, "otra factura del mismo proveedor sí entra");
  // la reenvían por WhatsApp, con otro monto (descontada una nota de crédito): sale sola de la lista
  F.deOtro("bandeja/wa-9", ppFacturaWA({ mensaje: 9, lectura: Object.assign({}, ppFacturaWA().lectura, { total: 12, lineas: [] }) }));
  await ppTic(); renderPagosMod4(); await ppTic();
  eq(F.docs.has("bandeja/wa-9"), false, "la ya pagada no se queda para revisar");
  // otra persona abre la página después: el registro viene de la base
  ppCerrarBase(); await ppAbrirConBase(F);
  eq(ppPagadas().length, 1); eq(!!ppPagadaDe("0447000000001", "3404"), true);
  // si el pago no salió del banco, se quita el registro y se puede volver a cargar
  ppQuitarPagada(ppPagadas()[0].id); await ppTic();
  eq([...F.docs.keys()].filter(k => k.startsWith("pagadas/")).length, 0);
  eq(!!ppNuevoPago(ppPagos(), "BLVD", fila, "3404", "15.00").pago, true);
  ppCerrarBase();
});
testAsync("las fichas de pagadas vencen a los 12 meses y se borran solas", async () => {
  const viejo = Date.now() - 366 * 86400000, nuevo = Date.now() - 10 * 86400000;
  const F = baseFalsa({ "plantilla/BLVD": ppDocBLVD(),
    "pagadas/f-0447000000001-1": { cuenta: "0447000000001", factura: "1", monto: "5.00", empresa: "BLVD", fecha: "2025-11-01", ts: viejo },
    "pagadas/f-0447000000001-2": { cuenta: "0447000000001", factura: "2", monto: "5.00", empresa: "BLVD", fecha: "2026-11-08", ts: nuevo },
    "pagadas/raro": { cuenta: "abc", factura: "" } });
  await ppAbrirConBase(F); await ppTic();
  eq(ppPagadas().map(r => r.factura).join(","), "2", "la vencida y la rara no cuentan");
  eq(F.docs.has("pagadas/f-0447000000001-1"), false, "la vencida se borra de la base");
  ppCerrarBase();
});
/* Pedido de Diba (19-nov-2026): varias facturas al mismo proveedor van en UN solo pago de la plantilla,
   y el registro de pagadas guarda cuáles fueron juntas. */
test("varias facturas al mismo beneficiario salen en una sola línea, con la suma y los números", () => {
  const a = ppPago({ id: "a", factura: "3404", monto: "15.00" }), b = ppPago({ id: "b", factura: "3405", monto: "20.10" }),
        c = ppPago({ id: "c", factura: "0007", monto: "9.95", nombre: "Rosy Miranda Transporte Kalir, S.A." }),
        otro = ppPago({ id: "d", cuenta: "0430000000077", nombre: "JORGE ARAUZ", factura: "88", monto: "5.00" });
  eq(ppArchivoDePago([a, otro, b, c]),
     "0447000000001,ROSY MIRANDA TRANSPORTE KALIR 3404 3405 0007,45.05\r\n0430000000077,JORGE ARAUZ 88,5.00",
     "la suma en centavos, el orden en que se cargaron, y el nombre escrito distinto es el mismo beneficiario");
  eq(ppArchivoDePago([a]), ppLineaDePago(a), "con una sola factura la línea es la de siempre");
  // la misma cuenta con OTRA persona no se junta: PRESTA PANAMA cobra lo de ocho empleados en una cuenta
  const p1 = ppPago({ id: "p1", cuenta: "0100000000009", nombre: "PRESTA PANAMA ANA RIOS", factura: "1", monto: "10.00" }),
        p2 = ppPago({ id: "p2", cuenta: "0100000000009", nombre: "PRESTA PANAMA LUIS PAZ", factura: "2", monto: "10.00" });
  eq(ppArchivoDePago([p1, p2]).split("\r\n").length, 2);
});
testAsync("al generarse, cada factura del pago unificado queda en pagadas con las que fueron juntas", async () => {
  const F = baseFalsa({ "plantilla/BLVD": ppDocBLVD() });
  await ppAbrirConBase(F);
  const fila = ppFilas().filter(f => f.cuenta === "0447000000001")[0];
  ["3404", "3405"].forEach((fac, i) => { const r = ppNuevoPago(ppPagos(), "BLVD", fila, fac, i ? "30.00" : "15.00"); r.pago.confirmado = true; ppPagos().push(r.pago); });
  ppGuardarPagos(); await ppTic();
  eq(/2 facturas de ROSY MIRANDA TRANSPORTE KALIR van en un solo pago/.test(store.pagosArea4.innerHTML), true, "la pantalla lo dice antes de bajar");
  ppMarcarGenerada("BLVD"); ppGuardarPagos(); await ppTic();
  const a = F.docs.get("pagadas/f-0447000000001-3404"), b = F.docs.get("pagadas/f-0447000000001-3405");
  eq(a.monto + "|" + a.junto + "|" + a.linea, "15.00|3405|45.00");
  eq(b.monto + "|" + b.junto + "|" + b.linea, "30.00|3404|45.00");
  eq(!!ppNuevoPago(ppPagos(), "BLVD", fila, "3405", "30.00").error, true, "y cada una sigue bloqueada por separado");
  ppCerrarBase();
});
testAsync("una factura de WhatsApp con datos raros no rompe la pantalla ni carga una imagen de afuera", async () => {
  const F = baseFalsa({ "plantilla/BLVD": ppDocBLVD(), "bandeja/x": { nota: "para pago", lectura: "<b>hola</b>", foto: "https://malo.example/x.png", nombre: "<i>N</i>" }, "bandeja/y": "nada" });
  await ppAbrirConBase(F);
  const h = store.pagosArea4.innerHTML;
  eq(STATE.mod4.bandeja.length, 1); eq(STATE.mod4.bandeja[0].mini, "");
  eq(/malo\.example/.test(h), false); eq(h.indexOf("<i>N</i>"), -1);
  eq(STATE.mod4.bandeja[0].form.monto, "", "sin lectura no se propone nada");
  ppCerrarBase();
});
testAsync("si la página no tiene base, todo sigue en el navegador como antes", async () => {
  ppCerrarBase(); ppVaciarPlantilla();
  ppImportar([ppArch("P.txt", ["TEJAR", "0301000000020,PAGO DE PROVEEDOR COCHEZ Y CIA,BG"])]);
  ppBaseReiniciar(); global.claude = { use: () => Promise.resolve(null) };
  Object.assign(STATE.mod4, { filas: null, pagos: null, plantilla: undefined });
  STATE.view = "modulo4"; renderModulo4(); await ppTic();
  eq(PP_BASE.estado, "local"); eq(ppFilas().length, 1, "vuelve a mostrarse la copia del navegador");
  ppCerrarBase(); ppVaciarPlantilla();
});

/* =========================================================================
   MÓDULO 5 — Plantilla de pagos Banistmo: retenciones de planilla
   Formato dado por Diba (26-nov-2026) con «RETENCION DE BLVD OCT 28.csv». Cuentas y RUC ficticios.
   ========================================================================= */
grupo("Módulo 5 — retenciones Banistmo");
const RB_EJ = [
  "﻿11111111111111;PRESTA PANAMA;300000000001;71;135;22; ARELYS SALDANA",
  "8NT000001;CAJA DE AHORROS;4000000001;770;157.46;52; EVELYN GOMEZ",
  "6000000000001;BANITMO;7300000001;26;57.73;52; FRANCHESCA MORA",
  "2000001;ECASESO;300000000009;71;837.5;22;AHORRO DE OCTUBRE",
  "1300000000001;CASA DE FUNERALES VIDA;400000000005;71;14;32; PEPE SALINAS",
  ""].join("\r\n");
const rbFilasEj = () => rbParsearArchivo(RB_EJ).filas;
// La plantilla es una sola para todas las empresas (Diba, 26-nov-2026): lo que va en el archivo de una
// empresa es lo que se marca. En las pruebas, todo marcado.
const rbTodas = fs => fs.map(f => f.id);
const rbPeriodo = (fs, q, mes, aj, ctl) => rbLineasDelPeriodo(fs, q, mes, aj, ctl, rbTodas(fs));
test("lee el formato de Banistmo: 7 campos con «;», BOM y espacios delante de la persona", () => {
  const r = rbParsearArchivo(RB_EJ);
  eq(r.errores.length, 0); eq(r.filas.length, 5);
  const p = r.filas[0];
  eq([p.ruc, p.entidad, p.cuenta, p.ruta, p.monto, p.tipo, p.persona, p.empresa].join("|"), "11111111111111|PRESTA PANAMA|300000000001|71|135.00|22|ARELYS SALDANA|GENERAL");
});
test("los préstamos (52) van en las dos quincenas; lo demás es mensual", () => {
  eq(rbFilasEj().map(f => f.frecuencia).join(","), "mensual,quincenal,quincenal,mensual,mensual");
});
test("una sola plantilla general: un título o un nombre de empresa en una línea se salta", () => {
  const r = rbParsearArchivo("PETTY\r\n8NT000001;CAJA DE AHORROS;4000000002;770;10;52;ANA\r\nBLVD\r\n8NT000001;CAJA DE AHORROS;4000000003;770;11;52;LUIS");
  eq(r.errores.length, 0);
  eq(r.filas.map(f => f.empresa + ":" + f.persona).join(","), "GENERAL:ANA,GENERAL:LUIS");
});
test("nada va al archivo sin marcar: la plantilla es de todas las empresas", () => {
  const fs = rbFilasEj();
  eq(rbLineasDelPeriodo(fs, 2, 9).filter(l => l.incluida).length, 0);
  eq(rbArchivo(rbLineasDelPeriodo(fs, 2, 9)), null);
  const ls = rbLineasDelPeriodo(fs, 2, 9, { [fs[1].id]: { dentro: true } });
  eq(ls.filter(l => l.incluida).length, 1);
  eq(rbLineasDelPeriodo(fs, 2, 9, { [fs[1].id]: { dentro: false } }, [], [fs[1].id]).filter(l => l.incluida).length, 0, "desmarcar gana sobre la propuesta");
});
test("se proponen las líneas del último archivo de esa empresa, no las de otra", () => {
  const prev = STATE.mod5.generadas;
  STATE.mod5.generadas = {
    "BLVD-2026-10-q1": { empresa: "BLVD", ts: 1, ids: ["a"] }, "BLVD-2026-10-q2": { empresa: "BLVD", ts: 2, ids: ["a", "b"] },
    "SUFECHI-BORDADOS-2026-11-q1": { empresa: "SUFECHI BORDADOS", ts: 9, ids: ["z"] }, "SUFECHI-2026-10-q2": { empresa: "SUFECHI", ts: 3, ids: ["s"] } };
  eq(rbSeleccionPrevia("BLVD").join(","), "a,b");
  eq(rbSeleccionPrevia("SUFECHI").join(","), "s", "SUFECHI BORDADOS es otra empresa");
  eq(rbSeleccionPrevia("PETTY").length, 0);
  STATE.mod5.generadas = prev;
});
test("lo que no se entiende no entra: tipo, cuenta, monto y campos de menos", () => {
  ["8NT1;CAJA;4000000002;770;10;99;ANA", "8NT1;CAJA;40-ABC;770;10;52;ANA", "8NT1;CAJA;4000000002;770;10 aprox;52;ANA", "8NT1;CAJA;4000000002;770;10;52"]
    .forEach(l => eq(!!rbParsearLinea(l).error, true, l));
});
test("descripción de un préstamo: «PRI DE» en la 1ª quincena y «SEG DE» en la 2ª", () => {
  const f = rbFilasEj()[1];
  eq(rbDescripcion(f, 1, 9), "PRI DE OCT EVELYN GOMEZ");
  eq(rbDescripcion(f, 2, 9), "SEG DE OCT EVELYN GOMEZ");
});
test("lo mensual lleva el mes; si la persona ya nombra un mes, se cambia por el del período", () => {
  const fs = rbFilasEj();
  eq(rbDescripcion(fs[0], 2, 9), "OCTUBRE ARELYS SALDANA");
  eq(rbDescripcion(fs[3], 2, 10), "AHORRO DE NOVIEMBRE");
});
test("la descripción no pasa de 30 caracteres ni lleva Ñ o tildes", () => {
  const f = rbParsearLinea("8NT1;CAJA;4000000002;770;10;52;FRANCHESCA MARÍA PEÑA DE LA OSSA").fila;
  const d = rbDescripcion(f, 2, 9);
  eq(d.length <= 30, true); eq(/[ÑÍ]/.test(d), false); eq(d, "SEG DE OCT FRANCHESCA MARIA PE");
});
test("1ª quincena: solo los préstamos; 2ª: préstamos y mensuales", () => {
  const fs = rbFilasEj();
  eq(rbPeriodo(fs, 1, 9).length, 2);
  eq(rbPeriodo(fs, 2, 9).length, 5);
});
test("el archivo sale como el de Banistmo: BOM, «;», monto sin ceros de relleno, CRLF y salto al final", () => {
  const a = rbArchivo(rbPeriodo(rbFilasEj(), 2, 9));
  eq(a.charCodeAt(0), 0xFEFF); eq(a.slice(-2), "\r\n");
  const l = a.slice(1).split("\r\n");
  eq(l[0], "11111111111111;PRESTA PANAMA;300000000001;71;135;22;OCTUBRE ARELYS SALDANA");
  eq(l[3], "2000001;ECASESO;300000000009;71;837.5;22;AHORRO DE OCTUBRE");
  eq(l[1], "8NT000001;CAJA DE AHORROS;4000000001;770;157.46;52;SEG DE OCT EVELYN GOMEZ");
});
test("el monto corregido en pantalla manda, y uno ilegible bloquea el archivo", () => {
  const fs = rbFilasEj(), id = fs[3].id;
  let ls = rbPeriodo(fs, 2, 9, { [id]: { monto: "555" } });
  eq(/;555;22;/.test(rbArchivo(ls)), true);
  cerca(rbTotal(ls), 135 + 157.46 + 57.73 + 555 + 14);
  ls = rbPeriodo(fs, 2, 9, { [id]: { monto: "555 aprox" } });
  eq(rbArchivo(ls), null, "no se redondea ni se arregla");
  ls = rbPeriodo(fs, 2, 9, { [id]: { monto: "555 aprox", dentro: false } });
  eq(rbArchivo(ls) !== null, true, "sacada del archivo, ya no bloquea");
});
// Hallazgo (26-nov-2026): en la plantilla general, RUTH SAONA y JOSE SANDOVAL tenían la misma cuenta de
// préstamo del Banco Nacional. Diba corrigió la de JOSE SANDOVAL.
test("un préstamo con dos personas en la misma cuenta se marca y bloquea esas líneas", () => {
  const fs = rbParsearArchivo("8NT2;BANCO NACIONAL;100000000001;13;101.27;52; RUTH SAONA\r\n8NT2;BANCO NACIONAL;100000000001;13;90.54;52; JOSE SANDOVAL\r\n11111111111111;PRESTA PANAMA;300000000001;71;63;22;KENIA\r\n11111111111111;PRESTA PANAMA;300000000001;71;84;22;VILMA").filas;
  const c = rbControles(fs).filter(h => h.clase === "diff");
  eq(c.length, 2, "PRESTA PANAMA (22) cobra lo de varias personas en una cuenta y no se marca");
  eq(rbArchivo(rbPeriodo(fs, 2, 9, {}, rbControles(fs))), null);
});
test("un código de banco que no se conoce se avisa sin bloquear", () => {
  const fs = rbParsearArchivo("8NT1;BANCO RARO;4000000002;999;10;52;ANA").filas;
  const c = rbControles(fs);
  eq(c.length, 1); eq(c[0].clase, "aviso");
  eq(rbArchivo(rbPeriodo(fs, 1, 9, {}, c)) !== null, true);
});
test("importar suma y no pisa: lo que ya está queda como está", () => {
  const actuales = rbFilasEj(); actuales[0].monto = "140.00";
  const r = rbSumarFilas(actuales, rbFilasEj());
  eq(r.nuevas, 0); eq(r.repetidas, 5); eq(actuales[0].monto, "140.00");
});
// Hallazgo (26-nov-2026): la plantilla general trae dos «AHORRO» de ECASESO en la misma cuenta, 487.50 y
// 555, de empresas distintas. Con la clave cuenta + persona la segunda se perdía al importar.
test("dos retenciones con la misma cuenta y persona pero distinto monto son dos líneas", () => {
  const r = rbParsearArchivo("2000001;ECASESO;300000000009;71;487.5;22;AHORRO\r\n2000001;ECASESO;300000000009;71;555;22;AHORRO \r\n2000001;ECASESO;300000000009;71;555;22;AHORRO");
  const fs = []; const s = rbSumarFilas(fs, r.filas);
  eq(s.nuevas, 2); eq(s.repetidas, 1, "la misma línea dos veces sí es repetida");
});
test("el respaldo .csv se reimporta igual (ida y vuelta)", () => {
  const fs = rbFilasEj(), t = rbPlantillaComoTexto(fs);
  const r = rbParsearArchivo(t);
  eq(r.errores.length, 0);
  eq(JSON.stringify(r.filas.map(f => [f.empresa, f.ruc, f.entidad, f.cuenta, f.ruta, f.monto, f.tipo, f.persona])),
     JSON.stringify(fs.map(f => [f.empresa, f.ruc, f.entidad, f.cuenta, f.ruta, f.monto, f.tipo, f.persona])));
});
test("nombre del archivo: «RETENCION DE BLVD OCT 28.csv»", () => {
  eq(rbNombreArchivo("blvd", new Date(2026, 9, 28)), "RETENCION DE BLVD OCT 28.csv");
});
testAsync("con base compartida: la plantilla general llega de la base y un cambio escribe solo ese documento", async () => {
  const F = baseFalsa({ "retenciones/GENERAL": { empresa: "GENERAL", orden: 0, filas: rbFilasEj().map(rbFilaGuardable) },
                        "retenciones/PETTY": { empresa: "PETTY", orden: 1, filas: [{ id: "x", ruc: "<b>", entidad: "MALA", cuenta: "abc", ruta: "13", tipo: "52", persona: "X", monto: "1" }] } });
  rbBaseReiniciar(); global.claude = { use: n => Promise.resolve(n === "db" ? F.db : null) };
  Object.assign(STATE.mod5, { filas: null, generadas: null });
  STATE.view = "modulo5"; renderModulo5(); await ppTic();
  eq(rbBaseLista(), true); eq(rbFilas().length, 5, "la fila de PETTY sin cuenta numérica no entra");
  F.escrituras.length = 0;
  eq(rbEditar(rbFilas()[0].id, "monto", "150"), "");
  await ppTic();
  eq(F.escrituras.join(","), "set retenciones/GENERAL", "el documento sin ninguna línea válida no se borra");
  eq(F.docs.get("retenciones/GENERAL").filas[0].monto, "150.00");
  eq(/Error|undefined/.test(app.innerHTML), false);
  delete global.claude; rbBaseReiniciar(); STATE.view = "menu";
});
testAsync("un documento por empresa de antes de unificar se suma a la general sin repetir y se reemplaza", async () => {
  const fs = rbFilasEj().map(rbFilaGuardable);
  const F = baseFalsa({ "retenciones/BLVD": { empresa: "BLVD", orden: 0, filas: fs.slice(0, 3) }, "retenciones/PETTY": { empresa: "PETTY", orden: 1, filas: fs.slice(2) } });
  rbBaseReiniciar(); global.claude = { use: n => Promise.resolve(n === "db" ? F.db : null) };
  Object.assign(STATE.mod5, { filas: null, generadas: null });
  STATE.view = "modulo5"; renderModulo5(); await ppTic();
  eq(rbFilas().length, 5, "la línea que estaba en las dos no se repite");
  F.escrituras.length = 0;
  rbEditar(rbFilas()[0].id, "monto", "150"); await ppTic();
  eq(F.escrituras.sort().join(","), "delete retenciones/BLVD,delete retenciones/PETTY,set retenciones/GENERAL");
  eq(F.docs.get("retenciones/GENERAL").filas.length, 5);
  delete global.claude; rbBaseReiniciar(); STATE.view = "menu";
});
testAsync("la descarga se anota recién cuando se entregó, y la segunda vez se avisa", async () => {
  rbBaseReiniciar(); RB_BASE.iniciada = true;
  Object.assign(STATE.mod5, { filas: rbFilasEj(), generadas: {} });
  const g = STATE.mod5.gen; Object.assign(g, { empresa: "BLVD", q: 2, mes: 9, anio: 2026, ajustes: {} });
  const fs = STATE.mod5.filas;
  const id = rbIdPeriodo("BLVD", 2026, 9, 2);
  eq(id, "BLVD-2026-10-q2");
  await rbAnotarGenerada(id, { empresa: "BLVD", fecha: "28 de octubre 2026 10:00", total: 1201.69, lineas: 2, archivo: "x.csv", ts: 1, ids: [fs[0].id, fs[3].id] });
  STATE.view = "modulo5"; renderModulo5();
  eq(/ya se descargó el <b>28 de octubre 2026 10:00<\/b>/.test(app.innerHTML), true);
  eq(/2 marcadas<\/b> de 5/.test(app.innerHTML), true, "lo que llevó el último archivo de BLVD viene marcado");
  g.empresa = "PETTY"; renderModulo5();
  eq(/0 marcadas<\/b> de 5/.test(app.innerHTML), true, "otra empresa arranca sin marcar");
  STATE.view = "menu"; Object.assign(STATE.mod5, { filas: null, generadas: null }); guardarPref(RB_KEY, []); guardarPref(RB_GEN_KEY, {});
});

/* --- Planillas (módulo 5). Reglas de Diba (30-nov-2026) sobre la planilla de SOLDEMI de la II quincena de
   noviembre; nombres, cédulas y cuentas ficticios, mismas cifras y estructura. --- */
grupo("Módulo 5 — planillas");
const rpEmp = (nombre, cedula, neto, cs) => ({ nombre, cedula, neto, conceptos: cs.map(([descripcion, ingreso, deduccion, retencion]) => ({ descripcion, ingreso, deduccion, retencion })) });
const rpLecturaEj = () => ({ empresa: "SOLDEMI, S.A. (539)", fecha: "2026-11-30", empleados: [
  rpEmp("Ana Uno", "4-1-1", 322.79, [["H REG", 407.62, 0, 0], ["SEGURO SOCIAL", 0, 0, -39.74], ["SEGURO EDUCATIVO", 0, 0, -5.09],
    ["SOLDEMI, S.A. RETENCIONES DE I.S.R. PENDIENTE AÑO 2025", 0, -10, 0], ["SOLDEMI, S.A. DESCUENTO DE TELEFONO", 0, -20, 0], ["SOLDEMI, S.A. DESCUENTO DE PRESTAMO", 0, -10, 0]]),
  rpEmp("Berta Dos", "4-2-2", 193.95, [["H REG", 351.42, 0, 0], ["SEGURO SOCIAL", 0, 0, -37.60], ["SEGURO EDUCATIVO", 0, 0, -4.82],
    ["SON IMPORT, S.A. DESCUENTO DE SON IMPORT", 0, -15, 0], ["SOLDEMI, S.A. DESCUENTO DE PRESTAMO", 0, -20, 0],
    ["BANCO NACIONAL DE PANAMÁ PRESTAMO HIPOTECARIO", 0, -77.66, 0], ["H DOMINGO (1.5)", 34.16, 0, 0], ["REFRESQUERIA", 0, -36.55, 0]]),
  rpEmp("Carla Tres", "4-3-3", 260.35, [["H REG", 356.90, 0, 0], ["50% Hora extra Mixta", 26.51, 0, 0], ["SEGURO SOCIAL", 0, 0, -34.69], ["SEGURO EDUCATIVO", 0, 0, -4.44],
    ["BANCO GENERAL PRESTAMO BANCARIO", 0, -40.48, 0], ["AUS", -27.60, 0, 0], ["REFRESQUERIA", 0, -15.85, 0]])],
  totales: { ingreso: 1149.01, deduccion: -245.54, retencion: -126.38, neto: 777.09 } });
const rpGeneralEj = () => rbParsearArchivo("8NT2;BANCO NACIONAL;100000000077;13;77.66;52; BERTA DOS\r\n11111111111111;PRESTA PANAMA;300000000001;71;63;22;ANA UNO").filas;
const rpInternasEj = () => rpParsearInternas("﻿7000001-1-1;SON IMPORT;20000000000001;1494;0;22\r\n7000002-1-2;SHOPPING CENTER;20000000000002;1494;0;22\r\n7000003-2-3;SHOPPING MARKET;20000000000003;1494;0;22\r\n").filas;
test("la planilla se comprueba contra sus totales: un importe mal leído la bloquea entera", () => {
  eq(rpValidarPlanilla(rpLecturaEj()).length, 0);
  const L = rpLecturaEj(); L.empleados[1].conceptos[5].deduccion = -76.66;
  const err = rpValidarPlanilla(L);
  eq(err.some(e => /Berta Dos: los conceptos suman/.test(e)), true);
  const R = rpArmarPlanilla(L, rpGeneralEj(), rpInternasEj(), []);
  eq(rpArchivo(R), null, "no sale nada");
});
test("el encabezado dice quién paga y la fecha la quincena", () => {
  const R = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj(), []);
  eq(R.empresa + "|" + R.q + "|" + R.mes, "SOLDEMI|2|10");
});
test("ISR y «descuento de préstamo» no se pagan; el Seguro Social (columna Retención) no se mira", () => {
  const R = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj(), []);
  eq(R.noSePagan.map(it => it.monto).join(","), "10,10,20");
  eq(/I\.S\.R/.test(R.noSePagan[0].motivo), true);
});
test("teléfono, refresquería y Son Import: una línea por empresa que cobra, con su desglose", () => {
  const R = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj(), []);
  eq(R.internas.map(g => g.fila.nombre + ":" + g.monto + ":" + g.desc).join(" | "),
     "SHOPPING CENTER:20:SEG DE NOV TELEFONO | SON IMPORT:15:SEG DE NOV SON IMPORT | SHOPPING MARKET:52.4:SEG DE NOV REFRESQUERIA");
  eq(R.internas[2].desglose.map(it => it.empleado + " " + it.monto).join(", "), "Berta Dos 36.55, Carla Tres 15.85");
  eq(/Berta Dos  36\.55/.test(rpDesgloseTexto(R, "x.csv")), true);
});
test("si la empresa que paga es la que cobra, ese descuento no se paga", () => {
  const L = rpLecturaEj(); L.empresa = "SHOPPING CENTER BUILDING, S.A. (100)";
  const R = rpArmarPlanilla(L, rpGeneralEj(), rpInternasEj(), []);
  eq(R.internas.some(g => g.cobrador === "SHOPPING CENTER"), false);
  eq(R.noSePagan.some(it => /misma empresa/.test(it.motivo) && it.monto === 20), true);
});
test("el préstamo de un banco se cruza con la plantilla general por acreedor y persona", () => {
  const R = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj(), []);
  eq(R.externas.length, 1);
  eq(R.externas[0].fila.cuenta + "|" + R.externas[0].desc, "100000000077|SEG DE NOV BERTA DOS");
});
test("un préstamo que no está en la plantilla general queda pendiente con alerta", () => {
  const R = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj(), []);
  eq(R.pendientes.some(it => it.empleado === "Carla Tres" && /no está en la plantilla general/.test(it.motivo)), true);
});
// Diba (30-nov-2026), corrigiendo la regla anterior: «obvia el monto que diga la plantilla, siempre guiate con
// la retención que indica la planilla». Antes un monto distinto dejaba la línea pendiente.
test("el monto lo manda la planilla: si la plantilla dice otro, se paga el de la planilla y se avisa", () => {
  const G = rpGeneralEj(); G[0].monto = "80.00";
  const R = rpArmarPlanilla(rpLecturaEj(), G, rpInternasEj(), []);
  eq(R.externas.length, 1); eq(R.externas[0].monto, 77.66);
  eq(/80\.00: se paga lo que retiene la planilla/.test(R.externas[0].nota), true);
  eq(R.pendientes.some(it => /BANCO NACIONAL/.test(it.descripcion)), false);
});
test("sin la cuenta de la empresa que cobra, su desglose queda pendiente", () => {
  const R = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj().filter(f => f.nombre !== "SHOPPING MARKET"), []);
  eq(R.internas.some(g => g.cobrador === "SHOPPING MARKET"), false);
  eq(R.pendientes.filter(it => /SHOPPING MARKET/.test(it.motivo)).length, 2);
});
test("sin la plantilla de colaboradores, los salarios quedan pendientes", () => {
  const R = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj(), []);
  eq(R.salarios.length, 0);
  eq(R.pendientes.filter(it => /colaboradores no está cargada/.test(it.motivo)).map(it => it.monto).join(","), "322.79,193.95,260.35");
});
// Formato del archivo real «plantilla general de colaboradores banistmo» (30-nov-2026): el del pago de
// planilla de Banistmo, aparte del de retenciones (Diba). La Ñ llega rota como «n» minúscula (ANA MUnOZ).
const rpColabEj = () => rpParsearColaboradores("\uFEFF4000000001;0;2DA QUINCENA DE NOVIEMBRE;ANA UNO;ana@x.com\r\n4000000002;0;2da Quincena de Octubre;BERTA DOS;b@x.com\r\n4000000004;0;SEGUNDA DE OCT;CARLA TRES;c@x.com\r\n4000000005;0;SEGUNDA DE OCT;JOSE PEnA;j@x.com\r\n").filas;
test("los salarios van en un archivo aparte, con el formato de planilla de Banistmo", () => {
  const R = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj(), [], rpColabEj());
  eq(R.salarios.length, 3);
  const a = rpArchivoSalarios(R);
  eq(a.charCodeAt(0), 0xFEFF); eq(a.slice(-2), "\r\n");
  eq(a.slice(1).split("\r\n")[0], "4000000001;322.79;2DA QUINCENA DE NOVIEMBRE;ANA UNO;ana@x.com");
  cerca(rpTotalSalarios(R), 777.09, "la suma de los netos es el neto del pie");
  eq(rpNombreArchivoSalarios("soldemi", new Date(2026, 10, 30)), "PLANILLA DE SOLDEMI NOV 30.csv");
  eq(rpDescQuincena(1, 10), "1RA QUINCENA DE NOVIEMBRE");
});
test("el colaborador se busca por nombre, con la Ñ rota; sin uno inequívoco el salario queda pendiente", () => {
  eq(rpColaboradorDe("José Peña", rpColabEj()).length, 1);
  const cs = rpColabEj(); cs.push(rpColaboradorValido({ cuenta: "4000000009", nombre: "ANA UNO", correo: "" }));
  const R = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj(), [], cs);
  eq(R.salarios.some(s => s.empleado === "Ana Uno"), false);
  eq(R.pendientes.some(it => it.empleado === "Ana Uno" && /2 colaboradores/.test(it.motivo)), true);
});
// Diba (30-nov-2026): Caja de Ahorros guarda en la plantilla el monto del mes; la planilla descuenta la
// mitad cada quincena (63.38 de 126.76, 81.85 de 163.70, 45 de 90).
test("Caja de Ahorros: la planilla descuenta la mitad del monto mensual de la plantilla", () => {
  const G = rbParsearArchivo("8NT1;CAJA DE AHORROS;4400000001;770;126.76;52;BERTA DOS\r\n8NT3;BANCO NACIONAL;100000000078;13;80;52;BERTA DOS").filas;
  const L = rpLecturaEj(); L.empleados[1].conceptos[5].descripcion = "CAJA DE AHORROS HIPOTECA"; L.empleados[1].conceptos[5].deduccion = -63.38;
  L.empleados[1].neto = 208.23; L.totales.deduccion = -231.26; L.totales.neto = 791.37;
  const R = rpArmarPlanilla(L, G, rpInternasEj(), []);
  eq(R.errores.length, 0);
  eq(R.externas.length, 1); eq(R.externas[0].monto, 63.38, "se paga lo que descuenta la planilla");
  eq(rpMontoCuadra(G[1], 40), false, "la mitad vale solo para Caja de Ahorros");
});
test("el archivo: préstamos primero, una línea por empresa que cobra, formato de Banistmo", () => {
  const R = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj(), []);
  const a = rpArchivo(R);
  eq(a.charCodeAt(0), 0xFEFF); eq(a.slice(-2), "\r\n");
  const l = a.slice(1).split("\r\n");
  eq(l[0], "8NT2;BANCO NACIONAL;100000000077;13;77.66;52;SEG DE NOV BERTA DOS");
  eq(l[3], "700000323;SHOPPING MARKET;20000000000003;1494;52.4;22;SEG DE NOV REFRESQUERIA", "el RUC va sin guiones, como en la plantilla general");
  cerca(rpTotal(R), 165.06);
});
test("lo que ya salió en un archivo de esta planilla no se vuelve a incluir", () => {
  const R1 = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj(), []);
  const ya = R1.externas.map(i => i.clave).concat(...R1.internas.map(g => g.desglose.map(i => i.clave)));
  const R2 = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj(), ya);
  eq(R2.externas.length + R2.internas.length, 0); eq(R2.yaPagadas, 5);
  eq(rpArchivo(R2), null);
});
test("una descripción sin regla queda pendiente, no se adivina", () => {
  const L = rpLecturaEj(); L.empleados[0].conceptos.push({ descripcion: "CUOTA SINDICAL", ingreso: 0, deduccion: -5, retencion: 0 });
  L.empleados[0].neto = 317.79; L.totales.deduccion = -250.54; L.totales.neto = 772.09;
  const R = rpArmarPlanilla(L, rpGeneralEj(), rpInternasEj(), []);
  eq(R.errores.length, 0);
  eq(R.pendientes.some(it => it.descripcion === "CUOTA SINDICAL" && /No hay regla/.test(it.motivo)), true);
});
testAsync("la planilla llega de la base, se muestra, y al descargar se anota lo que salió", async () => {
  const F = baseFalsa({ "retenciones/GENERAL": { empresa: "GENERAL", orden: 0, filas: rpGeneralEj().map(rbFilaGuardable) },
    "internas/GENERAL": { filas: rpInternasEj() },
    "planillas/wa-1-2": { lectura: rpLecturaEj(), archivo: "https://malo.example/x.pdf", nombre: "<b>N</b>", recibido: "2026-11-30 10:00", extra: "se conserva" } });
  rbBaseReiniciar(); global.claude = { use: n => Promise.resolve(n === "db" ? F.db : (n === "downloads" ? { save: () => Promise.resolve(true) } : null)) };
  Object.assign(STATE.mod5, { filas: null, generadas: null, internas: null, planillas: [] });
  // Desde el 18-dic-2026 las planillas tienen su módulo en RRHH; el módulo 5 solo enlaza.
  STATE.view = "planillas"; renderPlanillas(); await ppTic();
  eq(rbBaseLista(), true);
  const h = app.innerHTML;
  eq(/SOLDEMI · 2ª quincena de noviembre 2026/.test(h), true);
  eq(/malo\.example/.test(h), false); eq(h.indexOf("<b>N</b>"), -1);
  eq(/no está en la plantilla general/.test(h), true);
  eq(/colaboradores no está cargada/.test(h), true);
  const p = STATE.mod5.planillas[0];
  const R = rpArmarPlanilla(p.lectura, rbFilas(), rpInternas(), p.pagadas);
  R.externas.forEach(it => p.pagadas.push(it.clave)); p.descargas.push({ fecha: "hoy", archivo: "x.csv", total: 165.06 });
  await rpEscribirPlanilla(p); await ppTic();
  const d = F.docs.get("planillas/wa-1-2");
  eq(d.pagadas.length, 1); eq(d.extra, "se conserva");
  delete global.claude; rbBaseReiniciar(); STATE.view = "menu"; Object.assign(STATE.mod5, { filas: null, generadas: null, internas: null, planillas: [] });
});

// Pedido de Diba (30-nov-2026): con planillas de varias empresas, cada una se despliega y se recoge por su
// cuenta, para revisarlas de a una.
test("con varias planillas, cada empresa arranca recogida y se despliega por separado", () => {
  rbBaseReiniciar(); RB_BASE.iniciada = true;
  const L2 = rpLecturaEj(); L2.empresa = "PANAFRUIT, S.A. (512)";
  Object.assign(STATE.mod5, { filas: [], generadas: {}, internas: [], colaboradores: [], planillasAbiertas: {},
    planillas: [{ id: "a", crudo: {}, lectura: rpLecturaEj(), recibido: "1", pagadas: [], descargas: [] },
                { id: "b", crudo: {}, lectura: L2, recibido: "2", pagadas: [], descargas: [] }] });
  STATE.view = "planillas"; renderPlanillas();
  eq((app.innerHTML.match(/step-block plegado"><div class="step-head rp-head/g) || []).length, 2, "las dos recogidas");
  eq(app.innerHTML.indexOf("PANAFRUIT") < app.innerHTML.indexOf("SOLDEMI"), true, "ordenadas por empresa");
  STATE.mod5.planillasAbiertas = { a: true }; rbRedibujar();
  eq(/RRHH<\/span><span>\/<\/span><span>Planillas/.test(app.innerHTML), true, "el redibujo se queda en Planillas");
  eq((app.innerHTML.match(/step-block plegado"><div class="step-head rp-head/g) || []).length, 1, "solo SOLDEMI desplegada");
  eq(/Descargar RETENCION DE SOLDEMI/.test(app.innerHTML), true);
  STATE.view = "modulo5"; renderModulo5();
  eq(/rp-head/.test(app.innerHTML), false, "el módulo 5 ya no muestra las planillas");
  eq(/Abrir Planillas/.test(app.innerHTML), true);
  STATE.view = "menu"; Object.assign(STATE.mod5, { filas: null, generadas: null, internas: null, colaboradores: null, planillas: [], planillasAbiertas: {} });
});

/* --- Planillas reales del 30-nov-2026 (Panafruit ×4, Petty, BOUTI, BLVD, Shopping): lo que no se reconocía. --- */
const rpConDeduccion = (desc, monto) => {
  const L = rpLecturaEj(), c = L.empleados[1].conceptos[5], dif = monto - 77.66;
  c.descripcion = desc; c.deduccion = -monto;
  L.empleados[1].neto = +(193.95 - dif).toFixed(2); L.totales.deduccion = +(-245.54 - dif).toFixed(2); L.totales.neto = +(777.09 - dif).toFixed(2);
  return L;
};
test("un nombre con una letra distinta (PITTY / PITTI) se acepta solo si el monto también coincide", () => {
  eq(rpCasiIgual("PITTY", "PITTI"), true); eq(rpCasiIgual("STEPHANY", "STEPHANIE"), false, "dos letras");
  eq(rpCasiIgual("YOMELYS", "YOMELIS"), true); eq(rpCasiIgual("ANA", "ANO"), false, "palabras cortas no");
  const G = rbParsearArchivo("6000000000001;BANITMO;7300000001;26;58.02;52;BERTHA DOS").filas;
  let R = rpArmarPlanilla(rpConDeduccion("BANISTMO PRESTAMO BANCARIO", 58.02), G, rpInternasEj(), []);
  eq(R.externas.length, 1); eq(/figura como «BERTHA DOS»/.test(R.externas[0].nota), true);
  R = rpArmarPlanilla(rpConDeduccion("BANISTMO PRESTAMO BANCARIO", 60), G, rpInternasEj(), []);
  eq(R.externas.length, 0, "con otro monto, un nombre parecido no alcanza");
});
test("«CAJA DE AHORRO» en singular es la Caja de Ahorros de la plantilla; «HIPOTECA» es un acreedor", () => {
  const G = rbParsearArchivo("8NT1;CAJA DE AHORROS;4400000001;770;155.32;52;BERTA DOS").filas;
  const R = rpArmarPlanilla(rpConDeduccion("CAJA DE AHORRO HIPOTECA", 77.66), G, rpInternasEj(), []);
  eq(R.externas.length, 1); eq(R.externas[0].fila.entidad, "CAJA DE AHORROS");
  eq(rpClasificar("CAJA DE AHORRO HIPOTECA", []).clase, "externa", "sin plantilla, igual es un acreedor y queda pendiente");
});
test("«FINANCIERA EL SOL» es la «CORPORACION EL SOL» de la plantilla", () => {
  const G = rbParsearArchivo("15900000000001;CORPORACION EL SOL;301000000001;71;77.66;22;BERTA DOS").filas;
  const R = rpArmarPlanilla(rpConDeduccion("FINANCIERA EL SOL PRESTAMO BANCARIO", 77.66), G, rpInternasEj(), []);
  eq(R.externas.length, 1);
});
// Panafruit (30-nov-2026): el mismo PDF llegó dos veces y se transcribió con nombres apenas distintos
// («Guillermo» / «Guillermo Montezuma»); los totales eran idénticos. Sin el control, se pagaba dos veces.
test("la misma planilla mandada dos veces: la segunda queda bloqueada", () => {
  const a = { id: "wa-1", recibido: "2026-11-30 16:52", lectura: rpLecturaEj() }, b = { id: "wa-2", recibido: "2026-11-30 16:56", lectura: rpLecturaEj() };
  b.lectura.empleados[0].nombre = "Ana Uno Tasa";
  eq(rpRepetidaDe(a, [a, b]), null); eq(rpRepetidaDe(b, [a, b]).id, "wa-1");
  const c = { id: "wa-3", recibido: "2026-11-30 16:57", lectura: rpConDeduccion("BANCO NACIONAL DE PANAMA PRESTAMO", 70) };
  eq(rpRepetidaDe(c, [a, b, c]), null, "otra planilla de la misma empresa, con otros totales, no es repetida");
  eq(rpSufijo(a, [a, b, c]) + "|" + rpSufijo(c, [a, b, c]), " - 1| - 2", "dos planillas distintas de SOLDEMI: archivos numerados");
  eq(rpConSufijo("RETENCION DE SOLDEMI NOV 30.csv", " - 2"), "RETENCION DE SOLDEMI NOV 30 - 2.csv");
});

// Diba (30-nov-2026): «para los salarios que no tienen número de cuenta habilitado, un botón que diga pago por
// cheque para que no se bloquee la generación de la plantilla».
test("pago por cheque: el salario sin cuenta sale de pendientes, no va al archivo y vale para las próximas", () => {
  const cs = rpColabEj().filter(f => f.nombre !== "CARLA TRES");
  let R = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj(), [], cs, []);
  eq(R.pendientes.some(it => it.empleado === "Carla Tres" && it.descripcion === "Salario neto"), true);
  R = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj(), [], cs, [rpClaveNombre("CARLA TRES")]);
  eq(R.pendientes.some(it => it.descripcion === "Salario neto"), false);
  eq(R.cheques.map(s => s.empleado + ":" + s.monto).join(), "Carla Tres:260.35");
  eq(/CARLA TRES/.test(rpArchivoSalarios(R)), false, "no va al archivo del banco");
  R = rpArmarPlanilla(rpLecturaEj(), rpGeneralEj(), rpInternasEj(), [], rpColabEj(), [rpClaveNombre("Carla Tres")]);
  eq(R.cheques.length, 0, "si después tiene cuenta, gana la cuenta");
});
test("marcar y desmarcar cheque queda guardado (navegador)", () => {
  rbBaseReiniciar(); RB_BASE.iniciada = true; STATE.mod5.cheques = null; guardarPref(RP_CHEQUES_KEY, []);
  rpMarcarCheque("José Peña", true); STATE.mod5.cheques = null;
  eq(rpCheques().join(), "JOSE PENA");
  rpMarcarCheque("JOSE PEÑA", false); STATE.mod5.cheques = null;
  eq(rpCheques().length, 0);
});


/* --- Módulo 3: Conciliación bancaria (buzón de archivos del mes) ---
   Diba (1-dic-2026): el equipo manda los estados de cuenta desde su cuenta de Claude y ella concilia. */
test("conciliación bancaria: el envío que llega de la base se valida antes de usarlo", () => {
  const ok = { empresa:" petty shop ", mes:"2026-11", casilla:"estStg", nombre:"estado nov.xlsx", tam:1000, partes:1, gz:true, sha:"a".repeat(64), de:"Ana", ts:5 };
  const e = cbEnvioValido("abc123-x", ok);
  eq(e.empresa, "PETTY SHOP"); eq(e.casilla, "estStg"); eq(e.gz, true);
  eq(cbEnvioValido("abc123-x", Object.assign({}, ok, { casilla:"otra" })), null, "casilla desconocida");
  eq(cbEnvioValido("abc123-x", Object.assign({}, ok, { mes:"2026-13" })), null, "mes imposible");
  eq(cbEnvioValido("abc123-x", Object.assign({}, ok, { partes:0 })), null);
  eq(cbEnvioValido("abc123-x", Object.assign({}, ok, { tam:99e9 })), null);
  eq(cbEnvioValido("../x", ok), null, "id con forma rara");
  eq(cbEnvioValido("abc123-x", Object.assign({}, ok, { sha:"no" })).sha, "", "una huella mal formada no se usa");
  eq(/</.test(cbEnvioValido("abc123-x", Object.assign({}, ok, { nombre:"<img src=x>.xlsx" })).nombre), false);
});
test("conciliación bancaria: el archivo se parte en trozos menores al tope de un documento y vuelve igual", () => {
  const u8 = new Uint8Array(500000); for (let i = 0; i < u8.length; i++) u8[i] = (i * 7919) % 256;
  const partes = cbPartir(cbABase64(u8));
  eq(partes.length > 1, true);
  eq(partes.every(p => p.length <= CB_PARTE), true);
  eq(CB_PARTE < 256 * 1024 - 1000, true, "deja lugar para los demás campos del documento");
  const vuelta = cbDeBase64(partes.join(""));
  eq(vuelta.length, u8.length); eq(vuelta.every((b, i) => b === u8[i]), true);
});
test("conciliación bancaria: mes anterior y agrupado por empresa y mes, con el repetido marcado", () => {
  eq(cbMesAnterior(new Date(2026, 0, 5)), "2025-12");
  eq(cbMesAnterior(new Date(2026, 11, 1)), "2026-11");
  eq(cbMesTexto("2026-11"), "noviembre 2026");
  const mk = (id, empresa, mes, casilla, ts) => cbEnvioValido(id, { empresa, mes, casilla, nombre:id+".xlsx", tam:10, partes:1, ts });
  const g = cbAgrupar([mk("aaaaaa", "BOUTI", "2026-10", "estStg", 1), mk("bbbbbb", "PETTY", "2026-11", "estBanistmo", 1),
    mk("cccccc", "PETTY", "2026-11", "estStg", 1), mk("dddddd", "PETTY", "2026-11", "estStg", 9)]);
  eq(g.map(x => x.empresa + " " + x.mes).join(), "PETTY 2026-11,BOUTI 2026-10", "el mes más reciente arriba");
  eq(g[0].envios.map(e => e.id + (e.repetida ? "*" : "")).join(), "bbbbbb,dddddd,cccccc*", "estados en el orden de las casillas; el viejo, marcado");
});
test("conciliación bancaria: la casilla que se propone sale del contenido del archivo", () => {
  eq(cbCasillaSugerida([["Fecha", "Descripción", "Débitos(-)", "Créditos(+)", "Balance"], ["01/11/2026", "x", 0, 5, 5]]), "estStg");
  eq(cbCasillaSugerida([["nada"]]), "");
  eq(CB_CASILLAS.indexOf("estStgSuper") !== -1, true, "las cuentas adicionales también se pueden mandar");
});


test("préstamos bancarios: el desglose va por el buzón, se agrupa por empresa y baja a PRESTAMOS", () => {
  // Diba (12-dic-2026): los desgloses de préstamo que mandó por WhatsApp no se bajaban; reemplazan a «Retenciones a empleados».
  const mk = (id, empresa, casilla, nombre, ts, nota) => ({ id, data:{ empresa, mes:"2026-12", casilla, nombre, tam:10, partes:1, ts, nota } });
  const crudos = [ mk("wa-50762292831-884", "PANAFRUIT", "prestPdf", "Prestamo 010503608050.pdf", 2, "Llegó por WhatsApp el 2026-12-11 12:13"),
                   mk("wa-50762292831-883", "CALIZAS", "prestPdf", "Prestamo 010011804514.pdf", 1, "Llegó por WhatsApp el 2026-12-11 12:13"),
                   mk("wa-50760449399-576", "BLVD", "estPdf", "St Georges 1 al 04-12-2026.pdf", 3, "") ];
  const envios = crudos.map(d => cbEnvioValido(d.id, d.data));
  eq(envios.every(Boolean), true, "la casilla prestPdf es válida");
  eq(cbNombreCasilla("prestPdf"), "Desglose de préstamo");
  eq(prAgrupar(envios).map(g => g.empresa + ":" + g.docs.length).join(), "CALIZAS:1,PANAFRUIT:1", "solo los préstamos, por empresa");
  const it = arcInventario({ plantilla:[], bajados:[], planillas:[], bandeja:[], pagos:[], pagadas:[], regpagos:[], estprov:[], envios:crudos }, []);
  eq(arcRutas(it).join(" | "), "PRESTAMOS/PANAFRUIT/2026-12-11 Prestamo 010503608050.pdf | PRESTAMOS/CALIZAS/2026-12-11 Prestamo 010011804514.pdf | ESTADOS BANCARIOS/BLVD/2026-12/Estado de cuenta en PDF - St Georges 1 al 04-12-2026.pdf");
});

test("RRHH / liquidaciones: la liquidación laboral va por el buzón, no al módulo 3, y baja a LIQUIDACIONES", () => {
  // Diba (18-dic-2026): «crea en el punto 5 RRHH uno para planillas y otro para liquidaciones». Las liquidaciones
  // de Natural llegaron en PDF y la tarea las saltaba, porque no dicen «INFORME DE PLANILLA».
  const mk = (id, empresa, casilla, nombre, ts) => ({ id, data:{ empresa, mes:"2026-11", casilla, nombre, tam:10, partes:1, ts, recibido:"2026-12-18 10:39" } });
  const crudos = [ mk("wa-50765518362-1677", "NATURAL", "liqPdf", "Liquidacion ANGEL MONTEZUMA.pdf", 2),
                   mk("wa-50765518362-1694", "GANADERA", "liqPdf", "Liquidacion RODOLFO ELLE.pdf", 3),
                   mk("wa-50765518362-1539", "PANAFRUIT", "prestPdf", "Prestamo 1.pdf", 1) ];
  const envios = crudos.map(d => cbEnvioValido(d.id, d.data));
  eq(envios.every(Boolean), true, "la casilla liqPdf es válida");
  eq(cbNombreCasilla("liqPdf"), "Liquidación laboral");
  eq(prAgrupar(envios, "liqPdf").map(g => g.empresa + ":" + g.docs.length).join(), "GANADERA:1,NATURAL:1", "solo las liquidaciones, por empresa");
  eq(prAgrupar(envios).map(g => g.empresa).join(), "PANAFRUIT", "préstamos sigue igual");
  eq(!!CB_DE_OTRO_MODULO.liqPdf && !!CB_DE_OTRO_MODULO.prestPdf, true, "el módulo 3 no los lista ni los ofrece");
  const it = arcInventario({ plantilla:[], bajados:[], planillas:[], bandeja:[], pagos:[], pagadas:[], regpagos:[], estprov:[], envios:crudos }, []);
  eq(arcRutas(it).join(" | "), "LIQUIDACIONES/NATURAL/2026-12-18 Liquidacion ANGEL MONTEZUMA.pdf | LIQUIDACIONES/GANADERA/2026-12-18 Liquidacion RODOLFO ELLE.pdf | PRESTAMOS/PANAFRUIT/2026-12-18 Prestamo 1.pdf");
  eq(it[0].borrar.docs.join(), "envios/wa-50765518362-1677", "bajada, sale de la base como los préstamos");
});

test("RRHH / reembolso de salarios: el cuadro va por el buzón, acepta PDF, Excel y foto, y baja a REEMBOLSO DE SALARIOS", () => {
  // Diba (28-dic-2026): «agrega debajo de RRHH el cuadro de reembolso de salarios para recibir esa información también».
  const mk = (id, empresa, casilla, nombre, ts) => ({ id, data:{ empresa, mes:"2026-12", casilla, nombre, tam:10, partes:1, ts, recibido:"2026-12-28 09:15" } });
  const crudos = [ mk("rs-0000001", "SHOPPING", "reembSal", "Reembolso salarios DIC.xlsx", 2),
                   mk("rs-0000002", "BLVD", "reembSal", "Cuadro reembolso.pdf", 1),
                   mk("wa-50765518362-1677", "NATURAL", "liqPdf", "Liquidacion ANGEL MONTEZUMA.pdf", 3) ];
  const envios = crudos.map(d => cbEnvioValido(d.id, d.data));
  eq(envios.every(Boolean), true, "la casilla reembSal es válida");
  eq(cbNombreCasilla("reembSal"), "Reembolso de salarios");
  eq(prAgrupar(envios, "reembSal").map(g => g.empresa + ":" + g.docs.length).join(), "BLVD:1,SHOPPING:1", "solo los reembolsos, por empresa");
  eq(prAgrupar(envios, "liqPdf").map(g => g.empresa).join(), "NATURAL", "liquidaciones sigue igual");
  eq(!!CB_DE_OTRO_MODULO.reembSal, true, "el módulo 3 no los lista ni los ofrece");
  const it = arcInventario({ plantilla:[], bajados:[], planillas:[], bandeja:[], pagos:[], pagadas:[], regpagos:[], estprov:[], envios:crudos }, []);
  eq(arcRutas(it).join(" | "), "REEMBOLSO DE SALARIOS/SHOPPING/2026-12-28 Reembolso salarios DIC.xlsx | REEMBOLSO DE SALARIOS/BLVD/2026-12-28 Cuadro reembolso.pdf | LIQUIDACIONES/NATURAL/2026-12-28 Liquidacion ANGEL MONTEZUMA.pdf");
  eq(it[0].borrar.docs.join(), "envios/rs-0000001", "bajado, sale de la base como las liquidaciones");
  eq(HS_CARPETA_MODULO["REEMBOLSO DE SALARIOS"], "reembolsos", "el historial de descargas va a su módulo");
  // El tipo se mira por los primeros bytes, no por el nombre.
  eq(bzTipoArchivo(new Uint8Array([0x25,0x50,0x44,0x46,0x2d])), "pdf");
  eq(bzTipoArchivo(new Uint8Array([0x50,0x4b,0x03,0x04,0])), "xlsx");
  eq(bzTipoArchivo(new Uint8Array([0xd0,0xcf,0x11,0xe0,0])), "xls");
  eq(bzTipoArchivo(new Uint8Array([0xff,0xd8,0xff,0xe0])), "jpg");
  eq(bzTipoArchivo(new Uint8Array([0x89,0x50,0x4e,0x47])), "png");
  eq(bzTipoArchivo(new Uint8Array([0x68,0x6f,0x6c,0x61])), "", "un texto cualquiera no entra");
  eq(bzMimeDe("Cuadro.XLSX"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  eq(bzMimeDe("foto.jpeg"), "image/jpeg");
});

test("conciliación bancaria: el PDF de la banca (WhatsApp) entra al buzón, no va al conciliador y baja a la PC", () => {
  // Diba (4-dic-2026): mandaron por WhatsApp los «Resumen de su Cuenta» de St. Georges y no aparecían.
  const mk = (id, casilla, nombre, ts) => cbEnvioValido(id, { empresa:"BLVD", mes:"2026-12", casilla, nombre, tam:10, partes:1, ts });
  const a = mk("wa-50760449399-576", "estPdf", "St Georges 20000000000001 al 04-12-2026.pdf", 1);
  const b = mk("wa-50760449399-591", "estPdf", "St Georges 20000000000002 al 04-12-2026.pdf", 2);
  eq(a.casilla, "estPdf"); eq(cbNombreCasilla("estPdf"), "Estado de cuenta en PDF");
  eq(cbAgrupar([a, b])[0].envios.some(e => e.repetida), false, "dos PDF (dos cuentas) no se tapan entre sí");
  eq(cbEsPdf(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])), true); eq(cbEsPdf(new Uint8Array([0x50, 0x4b, 3, 4, 0])), false);
  const it = arcInventario({ plantilla:[], bajados:[], planillas:[], bandeja:[], pagos:[], pagadas:[], regpagos:[], estprov:[],
    envios:[{ id:a.id, data:{ empresa:"BLVD", mes:"2026-12", casilla:"estPdf", nombre:a.nombre, tam:10, partes:1 } }] }, ["BLVD"]);
  eq(arcRutas(it).join(), "ESTADOS BANCARIOS/BLVD/2026-12/Estado de cuenta en PDF - St Georges 20000000000001 al 04-12-2026.pdf");
});


/* --- Alertas a Monday (Diba, 1-dic-2026): lo que el banco movió y el CONIX no registró, como subelemento de
   la tarea «Conciliación <banco>» del mes, asignado a su responsable. Nombres tomados de los tableros reales. */
test("monday: solo los movimientos del estado que el diario no tiene, con su descripción", () => {
  const p3 = [
    { clase:"diff", banco:"STG", fecha:"2026-11-12", monto:184.26, concepto:"Dec De Ah Mal Enviado", texto:"STG 2026-11-12: B/ 184.26 en el estado de cuenta no aparece registrado en el diario contable — Dec De Ah Mal Enviado" },
    { clase:"diff", banco:"Banistmo", fecha:"2026-11-03", monto:50, texto:"Banistmo 2026-11-03: B/ 50.00 en el estado de cuenta no aparece registrado en el diario contable — Cargo X" },
    { clase:"sin_confirmar", banco:"STG", fecha:"2026-11-02", monto:9, texto:"... no aparece registrado en el diario ..." },
    { clase:"diff", banco:"STG", fecha:"2026-11-05", monto:7, texto:"STG: asiento pendiente por compensar en banco" }
  ];
  const a = mdAlertas(p3);
  eq(a.map(x => x.banco + ":" + x.desc).join(), "STG:Dec De Ah Mal Enviado,Banistmo:Cargo X");
  eq(a[0].clave === mdClave({ banco:"STG", fecha:"2026-11-12", monto:184.26, desc:"dec de ah mal enviado" }), true, "la clave no depende de mayúsculas");
});
test("monday: la tarea de cada banco por su nombre real, y con dos no se elige", () => {
  const its = ["Conciliacion STG corriente", "Conciliacion STG corriente (super)", "Conciliacion STG corriente bordados",
    "Conciliacion banco general", "Conciliacion banistmo", "Verificacion y Conciliacion del PAC  con la venta"].map((name, i) => ({ id:String(i), name }));
  eq(mdTareaDe(its, "STG").name, "Conciliacion STG corriente");
  eq(mdTareaDe(its, "STG Super").name, "Conciliacion STG corriente (super)");
  eq(mdTareaDe(its, "STG Bordados").name, "Conciliacion STG corriente bordados");
  eq(mdTareaDe(its, "Banco General").name, "Conciliacion banco general");
  eq(mdTareaDe(its, "Banistmo").name, "Conciliacion banistmo");
  eq(mdTareaDe(its.concat([{ id:"9", name:"Conciliación Banistmo (2)" }]), "Banistmo"), null, "dos candidatas: no se adivina");
});
test("monday: el tablero de la empresa, el grupo del mes y el responsable", () => {
  const bs = [{ id:"1", name:"SHOPPING" }, { id:"2", name:"SHOPPING MARKET" }, { id:"3", name:"Subelementos de SHOPPING" },
    { id:"4", name:"PETTY" }, { id:"5", name:"GRAPHIC" }, { id:"6", name:"GRAPHIC" }, { id:"7", name:"BLVD" }];
  eq(mdTableroDe(bs, "SHOPPING CENTER BUILDING").id, "1");
  eq(mdTableroDe(bs, "SHOPPING MARKET").id, "2");
  eq(mdTableroDe(bs, "PETTY SHOP").id, "4");
  eq(mdTableroDe(bs, "BLVD QUINTA AVENIDA").id, "7");
  eq(mdTableroDe(bs, "GRAPHIC"), null, "tablero repetido: lo elige la persona");
  eq(mdGrupoDelMes([{ id:"g1", title:"OCTUBRE 2026" }, { id:"g2", title:"Noviembre 2026" }], "2026-11").id, "g2");
  eq(mdGrupoDelMes([{ id:"g1", title:"OCTUBRE 2026" }], "2026-11"), null);
  const us = mdUsuarios("Users:\n  ID: 61357769\n  Name: IRIS TORRES\n  Email: x\n\n  ID: 61357770\n  Name: Arelys Saldaña\n");
  eq(mdPersona(us, "Arelys Saldana").id, 61357770);
  eq(mdPersona(us, "IRIS TORRES, Arelys Saldaña").id, 61357769);
  eq(mdPersona(us, "recepcion@x.com"), null);
});
test("monday: columnas por tipo y el subelemento listo para crear", () => {
  const cols = mdColumnas([{ id:"name", type:"name" }, { id:"responsable__1", type:"people" },
    { id:"status__1", type:"status", settings:{ labels:[{ label:"TERMINADO" }, { label:"PENDIENTE" }] } }, { id:"observaciones__1", type:"text" }]);
  eq([cols.personas, cols.estado, cols.pendiente, cols.texto].join(), "responsable__1,status__1,PENDIENTE,observaciones__1");
  const a = { banco:"STG", fecha:"2026-11-12", monto:184.26, desc:"Dec De Ah Mal Enviado", fuente:"Estado de cuenta STG (fila 40)" };
  eq(mdNombreSub(a), "12-nov-2026 · B/ 184.26 · Dec De Ah Mal Enviado");
  const v = mdValoresSub(cols, { id:61357769 }, a);
  eq(JSON.stringify(v.responsable__1), '{"personsAndTeams":[{"id":61357769,"kind":"person"}]}');
  eq(v.status__1.label, "PENDIENTE");
  eq(JSON.stringify(mdValoresSub(mdColumnas([]), null, a)), "{}", "sin columnas conocidas no se inventa ninguna");
});
test("monday: el plan reparte por banco, salta lo ya enviado y propone crear la tarea que falta", () => {
  const ctx = { mes:"2026-11", groups:[{ id:"g10", title:"OCTUBRE 2026" }, { id:"g11", title:"NOVIEMBRE 2026" }],
    colsTablero:{ personas:"project_owner" }, usuarios:[{ id:1, nombre:"SUGEILY" }, { id:2, nombre:"IRIS TORRES" }],
    items:[ { id:"a", name:"Conciliacion STG corriente", group:{ id:"g11" }, column_values:{ project_owner:"SUGEILY" }, created_at:"2026-12-01" },
            { id:"b", name:"Conciliacion Banistmo", group:{ id:"g10" }, column_values:{ project_owner:"IRIS TORRES" }, created_at:"2026-11-11" } ] };
  const al = [{ banco:"STG", fecha:"2026-11-12", monto:1, desc:"x" }, { banco:"STG", fecha:"2026-11-13", monto:2, desc:"y" },
    { banco:"Banistmo", fecha:"2026-11-14", monto:3, desc:"z" }].map(a => Object.assign(a, { clave:mdClave(a) }));
  ctx.enviadas = [al[0].clave];
  const plan = mdPlan(al, ctx);
  const stg = plan.find(p => p.banco === "STG"), ban = plan.find(p => p.banco === "Banistmo");
  eq([stg.tarea.id, stg.nuevas.length, stg.persona.nombre].join(), "a,1,SUGEILY");
  eq([ban.crear, ban.nombreTarea, ban.persona.nombre].join(), "true,Conciliacion Banistmo,IRIS TORRES", "la de noviembre falta: se crea con el responsable de octubre");
});

test("estados de proveedores: lo que llega de la base se filtra y se agrupa por empresa", () => {
  const ok = { tipo:"pdf", partes:1, tam:1000, nombre:"estado.pdf", proveedor:"Distribuidora X", cliente:"SHOPPING CENTER BUILDING, S.A.",
               fecha:"2026-11-30", saldo:1234.567, sha:"a".repeat(64), gz:true, dudas:["saldo borroso"] };
  const e = epValido("wa-50765518362-400", ok);
  eq(e.proveedor, "DISTRIBUIDORA X");
  eq(e.saldo, 1234.57);
  eq(epValido("wa-1-2", Object.assign({}, ok, { tipo:"exe" })), null, "tipo de archivo desconocido");
  eq(epValido("wa-1-2", Object.assign({}, ok, { partes:0 })), null);
  eq(epValido("../x", ok), null, "id con forma rara");
  eq(epValido("wa-1-2", Object.assign({}, ok, { fecha:"2026-13-01" })).fecha, "", "fecha imposible se descarta");
  // La empresa sale de «a quién va», con la razón social, como en las facturas.
  eq(epEmpresaDe(e, ["SHOPPING", "BLVD"]), "SHOPPING");
  eq(epEmpresaDe(epValido("wa-1-3", Object.assign({}, ok, { cliente:"Fulano" })), ["SHOPPING"]), "", "sin empresa clara no se elige");
  eq(epEmpresaDe(epValido("wa-1-4", Object.assign({}, ok, { empresa:"blvd" })), ["SHOPPING"]), "BLVD", "lo escrito a mano gana");
  const g = epAgrupar([e, epValido("wa-1-3", Object.assign({}, ok, { cliente:"Fulano" }))], ["SHOPPING"]);
  eq(g.map(x => x.empresa).join("|"), "|SHOPPING", "los sin empresa van primero");
});
test("estados de proveedores: el ZIP va por proveedor y se abre bien", () => {
  eq(epNombreSeguro('A/B: "C"?.'), "A B C");
  // Una carpeta por empresa, por lo que dice el encabezado (Diba, 2-dic-2026), y adentro una por proveedor.
  const est = [{ proveedor:"ABC", fecha:"2026-11-30", tipo:"pdf", cliente:"Shoping Center Building, S.A.", empresa:"" },
               { proveedor:"ABC", fecha:"2026-11-30", tipo:"pdf", cliente:"SHOPPING CENTER BUILDING", empresa:"" },
               { proveedor:"", fecha:"", tipo:"xlsx", cliente:"Inversiones Fulano, S.A.", empresa:"" },
               { proveedor:"XYZ", fecha:"2026-11-15", tipo:"pdf", cliente:"", empresa:"" }];
  eq(epRutasZip(est, ["SHOPPING", "BLVD"]).join("|"),
    "ESTADOS DE CUENTA/SHOPPING/ABC/2026-11-30 ABC.pdf|ESTADOS DE CUENTA/SHOPPING/ABC/2026-11-30 ABC (2).pdf|ESTADOS DE CUENTA/INVERSIONES FULANO, S.A/PROVEEDOR SIN NOMBRE/sin fecha PROVEEDOR SIN NOMBRE.xlsx|ESTADOS DE CUENTA/SIN EMPRESA/XYZ/2026-11-15 XYZ.pdf");
  eq(epNombreZip("SHOPPING", new Date(2026, 11, 2, 9, 5)), "ESTADOS DE CUENTA SHOPPING 2-dic-2026 09h05.zip");
  eq(epNombreZip("", new Date(2026, 11, 2, 9, 5)), "ESTADOS DE CUENTA 2-dic-2026 09h05.zip", "el de todas las empresas");
  eq(epCrc32(Buffer.from("123456789")), 0xCBF43926, "CRC-32 estándar");
  const zip = epZip([{ ruta:"PEÑA/a.txt", datos:Buffer.from("hola") }, { ruta:"B/b.txt", datos:Buffer.from("chau!") }], new Date(2026, 11, 2, 10, 0, 0));
  const cfb = XLSX.CFB.read(Buffer.from(zip), { type:"buffer" });
  // SheetJS no mira la marca UTF-8 del nombre (bit 11) y lo lee como latin1; Windows y Python sí la miran.
  const nombres = cfb.FullPaths.filter(p => /\.txt$/.test(p)).map(p => Buffer.from(p.replace(/^[^/]*\//, ""), "latin1").toString("utf8")).sort();
  eq(nombres.join("|"), "B/b.txt|PEÑA/a.txt");
  eq(Buffer.from(cfb.FileIndex[cfb.FullPaths.findIndex(p => /\/B\/b\.txt$/.test(p))].content).toString(), "chau!");
  eq(zip[7] & 0x08, 0x08, "bit 11 de la marca general: nombres en UTF-8");
  eq(epSaldoDeTexto("1,234.50"), 1234.5);
  eq(epSaldoDeTexto("-20,00"), -20);
  eq(epSaldoDeTexto("(15.10)"), -15.1);
  eq(epSaldoDeTexto("0"), 0, "saldo cero vale");
  eq(epSaldoDeTexto("15 aprox"), null);
});
test("menú: los estados de proveedores en su bloque y el buzón bancario en Conciliaciones", () => {
  eq(MENU_BLOQUES.map(b => b.titulo + ":" + b.modulos.join(",")).join(" | "),
    "Bancos:prestamos,modulo3 | Pagos:modulo4,modulo5,modulo7 | Proveedores:modulo6,compras | RRHH:planillas,liquidaciones,reembolsos");
});

test("registro de plantilla de pagos: una carpeta con ese nombre y una subcarpeta por empresa", () => {
  eq(rgTipoDe("pago proveedores STG BLVD.TXT"), "txt");
  eq(rgTipoDe("virus.exe"), "", "tipo no admitido");
  const ok = { empresa:"blvd", banco:"St. Georges", fecha:"2026-12-03", nombre:"pago proveedores STG BLVD 3 de diciembre 2026.txt", tam:500, partes:1, sha:"b".repeat(64), gz:true };
  const r = rgValido("abc123-x", ok);
  eq(r.empresa, "BLVD"); eq(r.tipo, "txt");
  eq(rgValido("abc123-x", Object.assign({}, ok, { nombre:"x.exe" })), null);
  eq(rgValido("abc123-x", Object.assign({}, ok, { banco:"Otro banco raro" })).banco, "", "banco desconocido no se muestra");
  const regs = [r, Object.assign({}, r, { id:"b", banco:"" }), Object.assign({}, r, { id:"c", empresa:"", fecha:"", nombre:"comprobante.pdf", tipo:"pdf" })];
  eq(rgRutasZip(regs).join("|"),
    "REGISTRO DE PLANTILLA DE PAGOS/BLVD/2026-12-03 St. Georges - pago proveedores STG BLVD 3 de diciembre 2026.txt|" +
    "REGISTRO DE PLANTILLA DE PAGOS/BLVD/2026-12-03 - pago proveedores STG BLVD 3 de diciembre 2026.txt|" +
    "REGISTRO DE PLANTILLA DE PAGOS/SIN EMPRESA/sin fecha St. Georges - comprobante.pdf");
  eq(rgNombreZip("", new Date(2026, 11, 3, 14, 30)), "REGISTRO DE PLANTILLA DE PAGOS 3-dic-2026 14h30.zip");
  eq(rgNombreZip("BLVD", new Date(2026, 11, 3, 14, 30)), "REGISTRO DE PLANTILLA DE PAGOS BLVD 3-dic-2026 14h30.zip");
  eq(rgAgrupar(regs).map(g => g.empresa + ":" + g.registros.length).join("|"), "BLVD:2|:1", "sin empresa al final");
});
asincronas = asincronas.then(() => {
  // Lo que se guarda en trozos vuelve igual, y un trozo de otro archivo no se acepta.
  const docs = {};
  const db = { doc: k => ({ set: v => { docs[k] = v; return Promise.resolve(); }, get: () => Promise.resolve({ exists: !!docs[k], data: () => docs[k] }) }) };
  const u8 = new Uint8Array(500000).map((_, i) => (i * 7) % 256);
  const b64 = cbABase64(u8), partes = cbPartir(b64);
  partes.forEach((p, n) => { docs["rgpartes/xyz123-" + n] = { registro:"xyz123", n, b64:p }; });
  return cbHuella(u8).then(sha => trozosTraer(db, "rgpartes", "registro", { id:"xyz123", partes:partes.length, gz:false, tam:u8.length, sha }))
    .then(back => test("registro de pagos: lo guardado en trozos vuelve igual", () => { eq(back.length, u8.length); eq(back[123456], u8[123456]); }))
    .then(() => { docs["rgpartes/xyz123-1"].registro = "otro"; return trozosTraer(db, "rgpartes", "registro", { id:"xyz123", partes:partes.length, gz:false, tam:u8.length, sha:"" }); })
    .then(() => test("registro de pagos: un trozo ajeno se rechaza", () => eq("aceptado", "rechazado")),
          e => test("registro de pagos: un trozo ajeno se rechaza", () => eq(/falta el trozo 2/.test(e.message), true)));
});

test("bajar a la PC: todo en un ZIP, por tipo de documento y por empresa", () => {
  const F32 = n => String(n).repeat(32).slice(0, 32);
  const tot = { ingreso:100, deduccion:-10, retencion:-5, neto:85 };
  const c = {
    plantilla:[], bajados:[{ id:"foto-" + F32("b") }],
    planillas:[ { id:"wa-1-10", data:{ archivo:F32("a"), recibido:"2026-11-30 10:00", lectura:{ empresa:"BLVD QUINTA AVENIDA, S.A (484)", fecha:"2026-11-30", totales:tot } } },
                { id:"wa-1-11", data:{ archivo:F32("c"), recibido:"2026-11-30 11:00", lectura:{ empresa:"BLVD QUINTA AVENIDA, S.A (484)", fecha:"2026-11-30", totales:tot } } } ],
    bandeja:[ { id:"wa-2-1", data:{ nota:"para pago", foto:F32("d"), recibido:"2026-12-01 09:00", lectura:{ cliente:"Shoping Center Building", proveedor:"Ferretería Uno", numero:"0001234", fecha:"2026-11-28" } } } ],
    pagos:[ { id:"p1", data:{ foto:F32("b"), empresa:"BLVD", nombre:"ROSY MIRANDA TRANSPORTE KALIR", factura:"3404", ts:Date.UTC(2026, 10, 20, 15) } } ],
    pagadas:[ { id:"f-1-3404", data:{ foto:F32("b"), empresa:"BLVD", proveedor:"TRANSPORTE KALIR SMILE", factura:"3404", fecha:"2026-12-02", cuenta:"1" } } ],
    regpagos:[], estprov:[], envios:[]
  };
  const it = arcInventario(c, ["BLVD", "SHOPPING"]);
  const rutas = arcRutas(it.map(x => Object.assign({}, x, { ext: x.ext || "jpg" })));
  eq(rutas.join("|"), "PLANILLAS/BLVD/2026-11-30 PLANILLA BLVD 2DA QUINCENA.pdf|FACTURAS/SHOPPING/2026-11-28 FERRETERÍA UNO 0001234.jpg|FACTURAS/BLVD/2026-12-02 TRANSPORTE KALIR SMILE 3404.jpg",
     "la planilla repetida no se baja dos veces; la misma foto de pendientes y de pagadas es una sola factura");
  eq(it.map(x => x.bajado).join(","), "false,false,true", "lo bajado se reconoce por la foto");
  eq(arcExt("image/jpeg") + arcExt("image/png") + arcExt("application/pdf") + arcExt(""), "jpgpngpdfbin");
  eq(arcNombreZip(new Date(2026, 11, 3, 16, 7)), "MI ASISTENTE CONTABLE 3-dic-2026 16h07.zip", "con la hora: dos ZIP del mismo día no chocan");
});

test("bajar a la PC: cada archivo dice cuándo se compartió", () => {
  // Diba (9-dic-2026): «agrega en el detalle de bajar a la PC la fecha en que fue compartido el documento».
  const F32 = n => String(n).repeat(32).slice(0, 32);
  const tot = { ingreso:100, deduccion:-10, retencion:-5, neto:85 };
  const c = { plantilla:[], bajados:[], regpagos:[], estprov:[],
    planillas:[ { id:"wa-1-10", data:{ archivo:F32("a"), recibido:"2026-11-30 10:05", lectura:{ empresa:"BLVD QUINTA AVENIDA, S.A", fecha:"2026-11-30", totales:tot } } } ],
    bandeja:[ { id:"wa-2-1", data:{ nota:"para pago", foto:F32("d"), recibido:"2026-12-01 09:00", lectura:{ cliente:"BLVD", proveedor:"Uno", numero:"1", fecha:"2026-11-28" } } } ],
    pagos:[ { id:"p1", data:{ foto:F32("d"), empresa:"BLVD", nombre:"UNO", factura:"1", recibido:"2026-12-01 09:00", ts:Date.UTC(2026, 11, 2, 15) } } ],
    pagadas:[],
    envios:[ { id:"wa-50760449399-576", data:{ empresa:"BLVD", mes:"2026-12", casilla:"estPdf", nombre:"St Georges 1 al 04-12-2026.pdf", tam:10, partes:1,
                ts:Date.UTC(2026, 11, 5), nota:"Llegó por WhatsApp el 2026-12-04 14:31" } } ] };
  const it = arcInventario(c, ["BLVD"]);
  eq(it.map(x => x.compartido).join(","), "2026-11-30 10:05,2026-12-01 09:00,2026-12-04 14:31",
     "la planilla y la factura por su llegada a WhatsApp; el estado bancario por la nota, no por cuándo se cargó");
  eq(arcCompartidoTexto("2026-12-04 14:31"), "4-dic-2026 14:31");
  eq(arcCompartido("", 0), "", "sin dato no se inventa");
});

test("décimo (XIII MES): cuadra con la holgura del redondeo, arma el archivo aparte y rechaza un número mal leído", () => {
  // Filas reales de forma (nombres y cuentas ficticios): el Excel no redondea, así que 26.17 − 1.90 da 24.28.
  const emp = (nombre, meses, total, bruto, ss, neto) => ({ nombre, meses, total, bruto, ss, neto });
  const L = { tipo:"decimo", empresa:"SHOPPING MARKET, S.A.", fecha:"2026-12-15", dudas:[],
    empleados:[ emp("Ana Uno", [0,0,0,0,314.08], 314.08, 26.17, 1.90, 24.28),
                emp("Beto Dos", [0,363.99,661.48,743.01,314.08], 2082.56, 173.55, 12.58, 160.96) ],
    totales:{ total:2396.64, bruto:199.72, ss:14.48, neto:185.24 } };
  const col = [{ id:"c1", cuenta:"0400000000001", nombre:"ANA UNO", correo:"" }, { id:"c2", cuenta:"0400000000002", nombre:"BETO DOS", correo:"" }];
  const R = rpArmarPlanilla(L, [], [], [], col, []);
  eq(R.errores.length, 0, R.errores.join(" / "));
  eq(R.decimo, true); eq(R.empresa, "SHOPPING MARKET");
  eq(R.salarios.map(x => x.monto).join(","), "24.28,160.96", "se paga el neto impreso de cada fila");
  eq(R.salarios[0].desc, "XIII MES DICIEMBRE 2026");
  eq(rpArchivoSalarios(R), "\uFEFF0400000000001;24.28;XIII MES DICIEMBRE 2026;ANA UNO;\r\n0400000000002;160.96;XIII MES DICIEMBRE 2026;BETO DOS;\r\n");
  eq(rpNombreArchivoSalarios(R.empresa, new Date(2026, 11, 3), R.decimo), "XIII MES DE SHOPPING MARKET DIC 3.csv");
  eq(rpNombreArchivoSalarios(R.empresa, new Date(2026, 11, 3)), "PLANILLA DE SHOPPING MARKET DIC 3.csv", "la planilla normal no cambia");
  // Un neto mal leído (160.69 en vez de 160.96) rompe bruto − S.S. = neto, aunque el pie también se hubiera leído mal.
  const M = JSON.parse(JSON.stringify(L)); M.empleados[1].neto = 160.69; M.totales.neto = 184.97;
  eq(rpArmarPlanilla(M, [], [], [], col, []).errores.some(e => /bruto menos Seguro Social/.test(e)), true);
  // Un mes mal leído rompe la suma de los meses.
  const N = JSON.parse(JSON.stringify(L)); N.empleados[1].meses[2] = 616.48;
  eq(rpValidarDecimo(N).some(e => /los meses suman/.test(e)), true);
  // El décimo y la planilla de la misma empresa y fecha no se confunden: no son «repetida» ni «planilla 2».
  const pl = { id:"a", recibido:"2026-12-15 10:00", lectura:{ empresa:"SHOPPING MARKET, S.A.", fecha:"2026-12-15", totales:{ ingreso:1, deduccion:0, retencion:0, neto:1 } } };
  const de = { id:"b", recibido:"2026-12-15 11:00", lectura:L };
  eq(rpRepetidaDe(de, [pl, de]), null); eq(rpSufijo(de, [pl, de]), "");
});

test("colaboradores de St. Georges: se importan del .txt y su salario sale en un .txt aparte", () => {
  // La «PLANTILLA DE COLABORADORES ACT ST GE» real (Diba, 3-dic-2026): `cuenta, NOMBRE,` con coma, a veces
  // sin la coma final, nombres en minúscula. Cuentas ficticias.
  const r = rpParsearColaboradores("50000000000001, ANA UNO,\r\n0400000000002,beto dos\r\n4000000003,CARLA TRES,\r\nTITULO,SIN CUENTA\r\n");
  eq(r.errores.length, 0, JSON.stringify(r.errores));
  eq(r.filas.map(f => f.cuenta + "|" + f.nombre + "|" + f.banco).join(" "), "50000000000001|ANA UNO|STG 0400000000002|BETO DOS|STG 4000000003|CARLA TRES|STG");
  eq(rpColaboradorValido(r.filas[0]).banco, "STG", "el banco sobrevive a la base");
  eq(rpParsearColaboradores("3320000001;0;2DA QUINCENA;DORA CUATRO;d@x.com").filas[0].banco, undefined, "la de Banistmo no cambia");
  const emp = (nombre, meses, total, bruto, ss, neto) => ({ nombre, meses, total, bruto, ss, neto });
  const L = { tipo:"decimo", empresa:"BLVD QUINTA AVENIDA, S.A.", fecha:"2026-12-15", dudas:[],
    empleados:[ emp("Ana Uno", [0,0,0,0,314.08], 314.08, 26.17, 1.90, 24.28),
                emp("Dora Cuatro", [0,363.99,661.48,743.01,314.08], 2082.56, 173.55, 12.58, 160.96),
                emp("Beto Dos De Tejeira", [0,0,0,0,314.08], 314.08, 26.17, 1.90, 24.28) ],
    totales:{ total:2710.72, bruto:225.89, ss:16.38, neto:209.52 } };
  const col = r.filas.concat(rpParsearColaboradores("3320000001;0;X;DORA CUATRO;d@x.com").filas);
  const R = rpArmarPlanilla(L, [], [], [], col, []);
  eq(R.errores.length, 0, R.errores.join(" / "));
  eq(R.pendientes.length, 0, "los tres tienen cuenta: dos en St. Georges y una en Banistmo");
  eq(rpArchivoSalarios(R), "\uFEFF3320000001;160.96;XIII MES DICIEMBRE 2026;DORA CUATRO;d@x.com\r\n", "al de Banistmo solo van los de Banistmo");
  eq(rpArchivoSalariosStg(R), "50000000000001,ANA UNO,24.28\r\n0400000000002,BETO DOS,24.28", "formato del .txt de St. Georges: sin BOM ni salto final");
  cerca(rpTotalSalarios(R, "STG"), 48.56); cerca(rpTotalSalarios(R, "Banistmo"), 160.96); cerca(rpTotalSalarios(R), 209.52);
  eq(rpNombreArchivoSalarios(R.empresa, new Date(2026, 11, 3), true, true), "XIII MES STG DE BLVD QUINTA AVENIDA DIC 3.txt");
  eq(rpNombreArchivoSalarios(R.empresa, new Date(2026, 11, 3), false, true), "PLANILLA STG DE BLVD QUINTA AVENIDA DIC 3.txt");
  // Bajado el de Banistmo, el de St. Georges sigue completo (y viceversa).
  const R2 = rpArmarPlanilla(L, [], [], rpSalariosDe(R, "Banistmo").map(s => s.clave), col, []);
  eq(rpArchivoSalarios(R2), null); eq(rpSalariosDe(R2, "STG").length, 2);
});

test("FARMACIA SOLDEMI es SOLDEMI, no queda sin empresa", () => {
  const emps = ["FARMACIA", "SOLDEMI", "SHOPPING"];
  eq(ppEmpresaDeTexto("FARMACIA SOLDEMI", emps).empresa, "SOLDEMI");
  eq(ppEmpresaDeTexto("4907-SOLDEMI S.A", emps).empresa, "SOLDEMI");
  eq(ppEmpresaDeTexto("FARMACIA", emps).empresa, "FARMACIA", "la FARMACIA sola sigue siendo FARMACIA");
});

test("estados de proveedores: un estado que llega como foto se acepta", () => {
  const base = { proveedor:"ULTRAMEDIC", cliente:"FARMACIA SOLDEMI", fecha:"2026-10-23", saldo:579.09, nombre:"ULTRAMEDIC 2026-10-23.jpg", tam:61022, partes:1, gz:true, sha:"a".repeat(64) };
  eq(!!epValido("wa-1-500", Object.assign({}, base, { tipo:"jpg" })), true);
  eq(!!epValido("wa-1-500", Object.assign({}, base, { tipo:"png" })), true);
  eq(epValido("wa-1-500", Object.assign({}, base, { tipo:"exe" })), null, "un tipo desconocido sigue fuera");
});

test("bajar a la PC: el aviso del menú cuenta lo mismo que «Bajar lo nuevo»", () => {
  const F32 = n => String(n).repeat(32).slice(0, 32);
  const c = { plantilla:[{ id:"BLVD", data:{ empresa:"BLVD" } }], bajados:[{ id:"foto-" + F32("b") }], planillas:[], pagos:[], regpagos:[], estprov:[], envios:[],
    bandeja:[ { id:"x1", data:{ nota:"para pago", foto:F32("d"), lectura:{ cliente:"BLVD", proveedor:"UNO", numero:"1", fecha:"2026-11-28" } } },
              { id:"x2", data:{ foto:F32("b"), lectura:{ cliente:"BLVD", proveedor:"DOS", numero:"2", fecha:"2026-11-28" } } } ],
    pagadas:[] };
  const r = arcContarNuevos(c);
  eq(r.total, 1, "la foto ya bajada no cuenta"); eq(r.porCarpeta.FACTURAS, 1);
  ARC_VIGIA.nuevos = 0; eq(arcAvisoHtml(), "", "sin nuevos no hay aviso");
  ARC_VIGIA.nuevos = 3; ARC_VIGIA.porCarpeta = { PLANILLAS:2, FACTURAS:1 };
  eq(/3 nuevos para bajar/.test(arcAvisoHtml()) && /PLANILLAS: 2 · FACTURAS: 1/.test(arcAvisoHtml()), true);
  ARC_VIGIA.nuevos = null;
});

/* --- resumen --- */
asincronas.then(() => {
  console.log("\n" + "=".repeat(52));
  console.log("  " + ok + " pasaron, " + fail + " fallaron");
  if (fail) { console.log("\nFallos:"); fails.forEach(f => console.log("  - " + f)); }
  console.log("=".repeat(52));
  process.exit(fail ? 1 : 0);
});
