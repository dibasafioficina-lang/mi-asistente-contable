# Mi Asistente Contable

Herramienta interna del equipo contable para cuadrar un sistema contable poco amigable, mediante módulos independientes de revisión/conciliación. Reemplaza y amplía a `conciliador-caja` y `conciliador-banco` (esos quedan solo como referencia de lógica de matching, no como base de código).

## Arquitectura

- **Formato**: un solo archivo HTML (`index.html`), sin build, sin dependencias instaladas — SPA con estado en memoria (`STATE`). Solo se persisten en `localStorage` las *preferencias de vista* y el detalle del Paso 0 (clave `miAsistenteContable.prefs`); los archivos subidos se pierden al recargar.
- **Lectura de Excel**: SheetJS (`xlsx.full.min.js` vía CDN, con `integrity` SRI — si se cambia de versión hay que recalcular el hash).
- **Texto que viene de un archivo se escapa con `esc()`** antes de entrar en `innerHTML`; las cifras que se muestran pasan por `fmt()` (formato `1,000.00`).

## Descargas: la app corre en dos lugares

Abierta como página suelta (GitHub Pages, o el `.html` en el disco) un archivo se baja con un enlace. **Dentro de claude.ai el visor ignora esos enlaces**: el botón no hace nada y no da error. Ahí el archivo se ofrece con el permiso `downloads`, que muestra una confirmación y **puede ser rechazada**.

- `guardarArchivo()` / `guardarLibro()` son la **única** salida de archivos (los cuatro Excel y el `.txt` de pagos). Devuelven una promesa con `true` solo si el archivo se entregó.
- Al republicar la página hay que **declarar `capabilities: {downloads: true}`**; sin eso, dentro de claude.ai se cae al enlace, que no hace nada.
- Quien llama no puede dar la descarga por hecha: «Plantilla generada» se habilitaba aunque el archivo nunca se hubiera guardado, y se podían borrar los pagos sin tener la plantilla. La descarga se anota **después** de que la promesa resuelve `true`.
- Varias descargas van **de a una**: dentro de claude.ai solo puede haber una confirmación abierta.

**Tampoco hay ventanas del navegador**: el iframe de claude.ai no permite modales, así que `confirm()` devuelve `false` sin mostrar nada y `alert()` no aparece. La X de una factura de WhatsApp no borraba (17-nov-2026), y por lo mismo «Plantilla generada», «Vaciar» y quitar un beneficiario no hacían nada. Todo aviso o confirmación pasa por `dialogo()` / `confirmar()` / `avisar()`, que dibujan la ventana en la propia página y devuelven una promesa. Una prueba falla si vuelve a aparecer un `confirm(` o `alert(` directo.

## Pruebas

```bash
npm i xlsx
node tests.js
```

`tests.js` congela los casos reales corregidos a mano (montos con coma decimal o `:` pegado al número, nombres con typos y la Ñ rota, alias de empleados, neteo, cuadre, y los casos de Yenifer / Itza / Esther / ME-1970). **Correrlo antes de publicar cualquier cambio.** Si un test falla y el comportamiento nuevo es el correcto, actualizar la expectativa dejando anotado el hallazgo que lo motivó.

## Flujo de trabajo (git)

Nada se queda sin guardar: el contenedor de una sesión remota se borra por inactividad y lo que no esté pusheado se pierde. Después de **cada** cambio:

1. Correr las pruebas (ver arriba).
2. Resumir qué cambió y **preguntar antes de commitear y pushear** — el push nunca va automático.
3. Con el visto bueno: commit descriptivo + `git push -u origin <rama de trabajo>`.
4. Avisar si el árbol queda sucio al cerrar el turno, aunque el cambio esté a medias.

Si el cambio tocó `index.html`, preguntar además si se republica la página privada de claude.ai, para que no quede detrás del repo. No abrir un pull request salvo que se pida explícitamente.

## Controles de integridad (Módulo 2)

Verifica su propia lectura contra los totales que el navegador declara al pie (`Saldo Total Mostrado`, `Balance Final`) y detecta comprobantes duplicados. Si el cuadre falla, o si hay comprobantes sin desglose por empleado, **los resultados se bloquean** — cualquier cifra por persona sería incompleta. Las transacciones anuladas (`ABORTED`) se excluyen junto con su contrapartida y se reportan como partida conciliatoria del cuadre.
- **Estilo**: paleta propia "ledger" (tonos papel/latón), definida en variables CSS al inicio del `<style>` — no hereda la paleta verde de conciliador-caja/banco.
- **Deploy**: GitHub Pages, repo actualizable periódicamente.
- **Usuarios**: equipo contable interno, trabajo 100% independiente por usuario (sin resultados compartidos, sin roles).

## Patrón de módulo

Cada módulo sigue la misma plantilla: N espacios de carga de Excel (identificados con nombre/patrón esperado + estado "Sin subir"/"Subido: [nombre]"), detección automática de columnas por nombre de encabezado (tolerante a acentos/mayúsculas, soporta encabezados en 1 o 2 filas), lógica de comparación propia del módulo, y un checklist de hallazgos agrupado por paso/etapa, exportable a Excel (columnas: paso, fecha, banco/cuenta, hallazgo, fuente, corregido).

**El menú principal va en bloques** (`MENU_BLOQUES`, Diba, 2-dic-2026): 1 Bancos (antes «Conciliaciones», renombrado por Diba el 18-dic-2026: Préstamos bancarios —en lugar del 2 desde el 12-dic-2026— y el buzón bancario 3, que en el menú se llama «Estados de cta bancarios» desde el 18-dic-2026; el módulo 1 salió del menú el mismo día), 2 Pagos (4, 5 y el registro 7), 3 Proveedores (6, sus estados de cuenta, y Facturas de compra; antes «Estados de cuenta», renombrado por Diba el 18-dic-2026, que ese mismo día pasó ahí las Facturas de compra y quitó el bloque 4 «Facturas») y 4 RRHH (Planillas y Liquidaciones, desde el 18-dic-2026; Reembolso de salarios desde el 28-dic-2026). Un módulo nuevo se suma en `mods` y en su bloque.

Tipos de módulo según espacios de carga: conciliatorios (2), revisión de pendientes (1), multi-etapa (varios, con pasos encadenados).

## Módulos

| # | Nombre | Estado |
|---|--------|--------|
| 1 | Conciliador Caja y Banco | Fuera del menú desde el 18-dic-2026 (Diba: «el conciliador de caja y banco elimínalo»). El código sigue, sin acceso; el módulo 3 ya no ofrece «Cargar todos en el conciliador» y sus estados solo bajan a la PC. Ver PRD abajo |
| 2 | Retenciones a empleados | Fuera del menú desde el 12-dic-2026 (Diba): su lugar lo ocupa «Préstamos bancarios». El código sigue, sin acceso |
| — | Préstamos bancarios | Construido (12-dic-2026) — los desgloses de préstamos de cada empresa con los bancos. Ver abajo |
| 3 | Estados de cta bancarios (antes «Conciliación bancaria», renombrado por Diba el 18-dic-2026) | Construido (1-dic-2026) — buzón donde el equipo manda los archivos del mes y quien concilia los carga en el Módulo 1. Reemplaza al «Conciliador de auxiliares». Ver abajo |
| 4 | Plantilla de pagos STG | Construido — plantilla madre compartida y editable, generador del archivo, lectura de facturas desde fotos y entrada automática desde WhatsApp. Ver abajo |
| 5 | Plantilla de pagos Banistmo | Retenciones de planilla (plantilla general, 26-nov-2026) y lectura de la planilla en PDF que llega por WhatsApp, con el archivo de retenciones y el de salarios aparte (30-nov-2026). Pendiente: los pagos a proveedores por Banistmo. Ver abajo |
| 6 | Estados de cuenta de proveedores | Construido (2-dic-2026) — los estados que mandan los proveedores por WhatsApp, por empresa, bajados en un ZIP por empresa para la carpeta de la PC. Ver abajo |
| — | Facturas de compra | Construido (11-dic-2026) — las facturas para registrar la compra en el inventario, no para pagar. Ver abajo |
| — | Planillas (RRHH) | Construido (18-dic-2026) — las tarjetas de planilla y décimo salen del módulo 5 a su propio módulo. Ver abajo |
| — | Liquidaciones (RRHH) | Construido (18-dic-2026) — las liquidaciones laborales, por empresa. Ver abajo |
| — | Reembolso de salarios (RRHH) | Construido (28-dic-2026) — los cuadros de reembolso de salarios, por empresa. Ver abajo |
| 7 | Registro de plantilla de pagos | Construido (3-dic-2026) — el detalle de cada pago, subido desde la página y bajado en la carpeta «REGISTRO DE PLANTILLA DE PAGOS», una subcarpeta por empresa. Ver abajo |

### Módulo 1 — Conciliador Caja y Banco

Valida en una sola pasada que la venta reportada manualmente por las cajeras llegó íntegra al banco pasando por la contabilidad, detectando: método de pago mal asignado, montos en tránsito, y descuadres en retenciones VISA.

**7 fuentes de datos** (todas por upload de Excel): reporte consolidado de caja, diario Caja General, diario Banistmo, diario STG, estado de cuenta Banistmo, estado de cuenta STG, retenciones VISA STG.

**4 pasos encadenados**:
1. Reporte consolidado (por banco/día) vs. diario Caja General — solo se usan líneas de débito del diario (las de crédito llegan combinadas y duplicarían el total).
2. Diario Caja General vs. diario del banco correspondiente — banco detectado por texto en la descripción ("BTS"/"BANISTMO" → Banistmo, "STG" → STG).
3. Diario del banco vs. estado de cuenta real — matching 1:1 por monto ± tolerancia, ventana de días configurable, excluye silenciosamente partidas "ABORTED", revisa ambas direcciones.
4. Validación VISA STG — neto = Monto Bruto − Ret. Imp − Comisión − ITBMS, buscado entre líneas "Remisión V/Mc" del estado STG, solo fechas de banco ≥ fecha de venta.

**Parámetros configurables**: ventana de días (default 3), tolerancia en B/ (default 0.01).

**Pendiente de validar con datos de producción** (ver PRD del módulo): Paso 1 no probado aún con montos reales (el reporte de prueba compartido traía ceros); y si algún día el diario de Caja General no trae línea de débito separada por banco/método, el hallazgo del Paso 2 no se detectaría — asunción a confirmar.

### Módulo 3 — Conciliación bancaria

Pedido de Diba (1-dic-2026): el equipo entra a la página con su cuenta de Claude y le **manda los estados de cuenta** del mes de cada empresa; ella concilia desde la suya con el Módulo 1. Reemplaza al «Conciliador de auxiliares», que nunca se construyó.

- **Enviar**: archivo + empresa + mes + qué archivo es (las casillas del Módulo 1: estados primero, después VISA, navegadores, informe de cajeras y resumen en tránsito). La casilla se **propone por el contenido** (`cbCasillaSugerida`) y antes de mandar se valida con la misma regla de la casilla del conciliador (`validarArchivoParaCasilla`): un estado de Banistmo en la de St. Georges se rechaza al enviarlo, no al conciliar. Las cuentas adicionales de St. Georges no se distinguen por el encabezado: esas las elige la persona.
- **Recibidos**: agrupados por empresa y mes; «Cargar todos en el conciliador» trae cada archivo, lo vuelve a validar, lo pone en su casilla (`STATE.files`) y abre el Módulo 1. Con dos archivos de la misma casilla gana el más reciente y el viejo se ve atenuado. «Descargar» y «✕» (quita para todo el equipo).
- **Dónde viaja**: en la **base** de la página, no como asset — el almacén de assets no acepta Excel y la subida de assets para quien no edita no está habilitada en todas partes. `envios/<id>` `{empresa, mes:"AAAA-MM", casilla, nombre, tam, partes, gz, sha, de, nota, ts}` y `partes/<id>-<n>` `{envio, n, b64}`: gzip (si el navegador lo trae) + base64 en trozos de 190,000 caracteres (el tope de un documento es 256 KiB). Se escriben primero los trozos y al final el envío, así nadie ve uno a medias. Tope 15 MB por archivo.
- **Llega entero o no se usa**: al traerlo se compara el tamaño y la huella SHA-256. `cbEnvioValido` filtra todo lo que llega de la base (casilla conocida, mes válido, partes 1–200, id con forma).
- **No entra al respaldo de Supabase, a propósito**: es un buzón de paso — los archivos se quitan una vez conciliados y los originales los tiene el banco. Si algún día se quiere respaldar, sumar `envios` y `partes` en los dos lados.
- **Quién puede mandar**: escribir en la base exige nivel **Colaborador** (`interact`) dentro de la organización de Diba en claude.ai, o **Editor** invitado por correo si es de afuera (y un Editor también puede publicar versiones de la página). Alguien de afuera con acceso de solo lectura ve la página pero no puede enviar: el error lo dice («pedí acceso de colaborador»).
- Como página suelta no hay base: el módulo lo dice y manda a subir los archivos directo en el Módulo 1.
- **El PDF de la banca en línea** (Diba, 4-dic-2026: mandaron por WhatsApp el «Resumen de su Cuenta» de St. Georges de 16 cuentas y no aparecía): casilla `estPdf`, «Estado de cuenta en PDF» (`CB_SOLO_CARPETA`). Entra por WhatsApp —la tarea (paso b2 de las instrucciones v7) lo guarda en `envios`/`partes` con la empresa del titular y el mes de la fecha final— o subido a mano (un PDF solo puede ir en esa casilla, `cbEsPdf`). Se ve en Recibidos, se descarga y baja a la PC en `ESTADOS BANCARIOS/<EMPRESA>/<AAAA-MM>/`, pero **no va al conciliador**: el Módulo 1 lee Excel. Varios PDF de la misma empresa no se tapan (son cuentas distintas). Un comprobante de transferencia de la banca no es un estado y la tarea lo sigue saltando.
- **El Excel de la banca en línea por WhatsApp** (Diba, 17-dic-2026: los estados de St. Georges de Shopping de marzo y julio llegaron en Excel y la tarea los saltó, porque solo recogía PDF): paso **b2x** de las instrucciones **v10**. Va a `envios`/`partes` con la casilla del banco (`estStg`, `estBanistmo`, `estBancoGeneral`) y el mes del movimiento más reciente, así que **sí** se carga en el conciliador. La cuenta Super o Bordados de St. Georges se reconoce por el afiliado de sus remisiones (`016026729` / `016030653`).
- **`partes` es un número** (17-dic-2026): con la v9 la tarea guardó en `partes` el objeto entero que imprime el script (`{tam, sha, partes}`) en tres estados de Son Import del 14-dic; `epValido` / `cbEnvioValido` los descartaban y no aparecían en ningún lado, sin aviso. Se corrigieron a mano y la v10 lo dice explícito en b1, b2, b2x y b3.

**Alertas a Monday** (`md*`, pedido de Diba, 1-dic-2026): el equipo manda los estados por el buzón, Diba concilia en el Módulo 1 y lo que el banco movió y el CONIX no registró le llega a cada responsable como tarea en Monday.

- **Qué se manda**: solo los hallazgos rojos del Paso 3 «no aparece registrado en el diario» (`mdAlertas`; el hallazgo lleva `concepto` con la descripción del banco). Los «sin confirmar» de los primeros días no van: pueden ser tránsito del mes anterior.
- **Dónde**: tablero de la empresa en el espacio «OFICINA» (`MD_WORKSPACE`), grupo del mes («NOVIEMBRE 2026»), tarea «Conciliación <banco>» (`mdEsTareaDe`: «Conciliacion STG corriente», «… (super)», «… bordados», «Conciliacion banco general», «Conciliacion banistmo»). Cada movimiento es un **subelemento** en PENDIENTE, asignado al **Responsable** de esa tarea (decidido con Diba).
- **Si falta el grupo o la tarea, se crean**: la tarea con el nombre y el responsable de la misma tarea del mes más reciente.
- **El tablero** se propone por el nombre de la empresa (`mdTableroDe`: igual, o el de más palabras contenidas — «SHOPPING CENTER BUILDING» → SHOPPING); con tableros repetidos (GRAPHIC, TUBER FRUIT, Malabar) se elige en la lista. La empresa viene del buzón al cargar («Cargar todos en el conciliador»).
- **Dos clics**: «Preparar» solo lee (tableros, columnas, tareas, usuarios) y muestra a quién le llega cada cosa; «Crear N tareas» escribe. Las columnas se buscan **por tipo** (people/status con PENDIENTE/text): los ids cambian de un tablero a otro (`texto__1` / `observaciones__1`). El responsable llega como texto y se cruza con `list_users_and_teams` por nombre exacto; sin cruce, la partida va sin asignar y se avisa.
- **No se repite**: lo mandado queda en `alertas/<EMPRESA>-<AAAA-MM>` `{empresa, mes, enviadas:[clave], ts}` (clave = banco|fecha|monto|descripción) y se anota después de cada subelemento creado. No entra al respaldo de Supabase: el registro vivo es Monday.
- **Conector**: la página llama al Monday **de quien la usa** (permiso `mcp`, servidor `monday.com`). Al republicar, sumar a las capacidades `mcp: {servers: [{server: "monday.com", tools: ["workspace_info", "get_board_info", "get_board_items_page", "list_users_and_teams", "create_group", "create_item", "create_update"]}]}`. Sin Monday conectado, o fuera de claude.ai, el panel lo dice y no hace nada.
- **Subelementos sin columna de texto** (`mdCrearSub`): el tablero de PANAFRUIT no tenía subelementos y Monday los creó con las columnas por defecto (Owner, Estado «En curso/Listo/Detenido», Date). Ahí el detalle va como **comentario** del subelemento (`create_update`) y el estado queda vacío, porque no hay PENDIENTE.

**Las planillas ya NO van a Monday** (Diba, 3-dic-2026: «en vez de colgar la planilla en Monday, guarda el archivo en la PC»). Del 1 al 2-dic-2026 se colgaron como actualización de «Registro de planillas» con el PDF (23 planillas de la II quincena de noviembre, ya hechas); el botón de la página y el paso de la tarea programada se quitaron. Ahora el PDF de cada planilla baja a la PC con «Bajar a la PC» (ver abajo). Las **alertas de la conciliación bancaria** sí siguen yendo a Monday.

### Bajar a la PC

Pedido de Diba (3-dic-2026): todo lo que el equipo sube o manda por WhatsApp se guarda en la PC. La página no puede escribir en una carpeta, así que el botón **«⬇ Bajar a la PC»** del menú principal (vista `archivo`, `renderArchivo`) arma **un ZIP** (`MI ASISTENTE CONTABLE 3-dic-2026 16h07.zip` — con la hora desde el 3-dic-2026: con solo el día, el segundo ZIP del día pedía reemplazar al primero; vale igual para los ZIP de los módulos 6 y 7, `zipSello`) ordenado por tipo de documento y, adentro, por empresa:

| Carpeta | De dónde sale |
|---|---|
| `PLANILLAS/<EMPRESA>/2026-11-30 PLANILLA BLVD 2DA QUINCENA.pdf` | el PDF de cada planilla (`planillas.archivo`, asset); la repetida (misma empresa, fecha y totales) no |
| `FACTURAS/<EMPRESA>/2026-11-28 PROVEEDOR 1234.jpg` | la foto de cada factura: bandeja, pendientes y **pagadas** — la ficha de `pagadas` guarda el id de la foto (`foto`) para que la factura pagada no se pierda al marcar «Plantilla generada» |
| `REGISTRO DE PLANTILLA DE PAGOS/<EMPRESA>/…` | lo subido en el módulo 7 **y cada plantilla de pago al bajarla** (STG y Banistmo, retenciones y salarios: `rgGuardarCopia`) |
| `ESTADOS DE CUENTA/<EMPRESA>/<PROVEEDOR>/…` | módulo 6 |
| `ESTADOS BANCARIOS/<EMPRESA>/<AAAA-MM>/…` | el buzón del módulo 3 |
| `FACTURAS DE COMPRA/<EMPRESA>/…` | las facturas de inventario |
| `PRESTAMOS/<EMPRESA>/…` | los desgloses de préstamos bancarios |

- **Por defecto baja solo lo nuevo**: lo bajado queda en `bajados/<clave>` `{ts}`, anotado después de que el ZIP se entregó. La clave de una factura es su foto (`foto-<id>`): la misma foto pasa de la bandeja a pendientes y a pagadas y no se baja tres veces.
- `arcInventario` es puro (se prueba sin base): recibe las colecciones crudas y devuelve qué va y dónde; `arcRutas` desempata nombres repetidos.
- Las fotos y los PDF salen del almacén de la página (`/_blob/<id>`); lo demás, de los trozos en la base (`trozosTraer`). Lo que no se pudo traer se avisa y no se marca bajado.
- `bajados` no entra al respaldo de Supabase.
- **Lo bajado y terminado sale de la base** (Diba, 14-dic-2026: «una vez yo descargue los documentos, bórralos de la base, y lo mismo al generar las plantillas»). `arcInventario` le pone a cada cosa su `borrar` y `arcLimpiar` lo ejecuta después de que el ZIP se entregó **y** al abrir «Bajar a la PC» (así sale también lo que se había bajado antes). Terminado: facturas de compra/registro, estados de proveedores, estados bancarios (también los Excel del buzón: después de bajarlos ya no están para «Cargar en el conciliador»), préstamos y registro de pagos — el documento primero y después sus trozos. De la ficha de una factura **pagada** solo se quita la foto: la ficha sigue bloqueando el pago doble 12 meses. **Las facturas por revisar y los pagos pendientes no se tocan.** Lo que falla se reintenta la próxima vez. `estprov`, `envios` y `regpagos` no están en el respaldo de Supabase: borrados, la única copia es la de la PC.
- **Solo cuenta y solo borra lo que baja Diba** (18-dic-2026: «asegurate que solo se borre cuando bajo a la PC yo, para no perder la información si otro lo baja»). `arcEsDueno()` pregunta al permiso `user` si quien mira es la dueña de la página (`isOwner()`); si no lo es, o no se sabe, `arcLimpiar` no borra nada, «Bajar a la PC» no anota `bajados` (la copia de otro no cuenta y para Diba sigue como nueva) y los ZIP de los módulos 6 y 7 no marcan `bajado`. Al republicar hay que sumar **`user: {}`** a las capacidades.
- **Planilla cerrada**: cuando ya salió en archivo todo lo que se paga y no quedan pendientes (`rpPlanillaTerminada`), `rpRevisarCierre` anota `terminada`; con el PDF ya bajado, la planilla se reemplaza por una ficha (`rpFichaCerrada`: empresa, fecha, tipo y totales, `cerrada:true`, sin empleados ni PDF). La ficha no se muestra como tarjeta pero `rpRepetidaDe` la sigue usando: la misma planilla mandada otra vez sigue bloqueada. Las ya pagadas antes de la regla se cierran solas la primera vez que se ven en el módulo 5.
- **El detalle dice cuándo se compartió cada archivo** (Diba, 9-dic-2026): cada carpeta se despliega en «Ver los archivos y cuándo se compartieron», del más reciente al más viejo, con «nuevo» o «bajado». La fecha (`arcCompartido`) es la de llegada a WhatsApp (`recibido`, hora de Panamá) o, lo subido desde la página, su `ts`; una factura que pasó por la bandeja, pendientes y pagadas toma la más antigua. Los estados bancarios cargados a mano el 4-dic-2026 no traen `recibido`: se lee de su nota («Llegó por WhatsApp el …»).
- **Aviso en el menú** (Diba, 3-dic-2026): junto al botón, «🔔 N nuevos para bajar» (`arcVigilar`, `arcContarNuevos`). Escucha en vivo las mismas colecciones que el inventario y cuenta con `arcInventario`, así coincide con «Bajar lo nuevo»; hasta tener todas (incluida `bajados`) no muestra nada, para no dar un aviso falso.
- **En la PC de Diba el ZIP se extrae solo** (3-dic-2026): `herramientas/instalar-tarea-carpeta.ps1` se pega una vez en PowerShell y crea la tarea de Windows «Mi Asistente Contable - pasar ZIP a la carpeta», que cada 10 minutos busca en Descargas, en el Escritorio y en `Escritorio\Mi Asistente contable` (ahí los guardó Diba el 3-dic-2026 y quedaban sin extraer) los ZIP de la app (`MI ASISTENTE CONTABLE*`, `ESTADOS DE CUENTA*`, `REGISTRO DE PLANTILLA DE PAGOS*`), los extrae en `Documentos\Mi Asistente contable`, mueve cada ZIP a `_zips procesados` y anota en `_registro.txt`. Espera un minuto a que el ZIP termine de bajar. Se quita desde el Programador de tareas.
- **Remote Control no sirvió** (3-dic-2026): la carpeta aparece en la lista de la PC de Diba (DESKTOP-G52S1MB), pero la app de Windows, aun actualizada, no la ofrece a las sesiones en la nube. Por eso la copia directa desde Claude no está armada; si una versión futura lo permite, se puede revisar con `list_computer_folders`.

### Préstamos bancarios

Pedido de Diba (12-dic-2026): los desgloses de préstamo que mandó por WhatsApp (6 PDF escaneados, la «Consulta Histórica a Transacciones de Contratos» de Natural, Calizas y Panafruit, y el detalle de dos préstamos de St. Georges de Tejar) no aparecían: la tarea los saltaba. Ocupan en el menú el lugar de «Retenciones a empleados».

- Viajan por el **buzón bancario**: `envios` con casilla `prestPdf` («Desglose de préstamo», en `CB_SOLO_CARPETA`) y los trozos en `partes`; se guardan con `cbGuardarEnvio`, la misma escritura del módulo 3. El módulo 3 **no** los lista ni los ofrece en su desplegable.
- Vista `prestamos` (`renderPrestamos`, `prAgrupar`): por empresa, con quién lo mandó y cuándo, Descargar y ✕; se puede subir un PDF a mano con empresa y nota.
- **A la PC** en `PRESTAMOS/<EMPRESA>/<fecha en que se compartió> Prestamo <número>.pdf`.
- **Por WhatsApp**: paso b3 de las instrucciones **v8** de la tarea (el PDF suele venir escaneado y girado: se lee como imagen).

### Historial de descargas

Pedido de Diba (18-dic-2026): «en cada módulo debe quedar el historial de cada mes del nombre del archivo que se bajó, solo el texto de referencia». Como lo bajado y terminado sale de la base (`arcLimpiar`), el historial es lo único que queda de lo que se bajó.

- `historial/<modulo>-<id>` `{modulo, mes:"AAAA-MM", nombres:[…], de, ts}`, un documento por descarga, **solo texto**: nunca el archivo.
- Lo anota `guardarArchivo` **después** de que la descarga se entregó (la rechazada no se anota). Sin el 4º argumento anota el nombre del archivo en el módulo de la vista actual; con un arreglo, esos nombres (lo que va dentro de un ZIP: módulos 6 y 7); con `{modulo:[…]}`, cada módulo lo suyo — el ZIP de «Bajar a la PC» reparte por `HS_CARPETA_MODULO` (PLANILLAS → planillas, FACTURAS → módulo 4, ESTADOS BANCARIOS → módulo 3, etc.).
- Se ve al pie de cada módulo, plegado y por mes (`hsHtml`), en un contenedor propio debajo de `#app` (`hsPintar`, llamado desde `render`): así no hay que tocar cada pantalla y sobrevive a sus redibujos.
- Empieza el 18-dic-2026: lo bajado antes no tiene nombre guardado (`bajados` solo guarda la clave).
- **Vive 30 días en la página** (Diba, 18-dic-2026: «suma el historial al respaldo de Supabase y que se borre después de 30 días»): `HS_DIAS`; la primera pestaña que ve uno vencido lo borra (`hsVencido`), igual que las fichas de `pagadas` a los 12 meses.
- **Entra al respaldo de Supabase** desde el 18-dic-2026: migración `respaldo_coleccion_historial` (el `check` de `respaldo.docs`) y paso 7 de las instrucciones **v12**. Como el respaldo corre a diario, cada anotación se copia antes de los 30 días y al borrarse de la página queda en Supabase marcada como borrada.

### RRHH: Planillas y Liquidaciones

Pedido de Diba (18-dic-2026): «crea en el punto 5 RRHH uno para planillas y otro para liquidaciones». Ese mismo día llegaron por WhatsApp las liquidaciones laborales de Natural (y de Ganadera y Apiario Safi) y la tarea las saltó, porque no dicen «INFORME DE PLANILLA».

- **Planillas** (vista `planillas`, `renderPlanillas`): las mismas tarjetas de antes (`rpPlanillasHtml` / `rpBind`), sin cambios de lógica; siguen usando la base del módulo 5 (plantilla general, empresas internas, colaboradores, cheques). El módulo 5 queda con la plantilla de retenciones y un botón «Abrir Planillas». `rbRedibujar` y `rbAlCambiarBase` redibujan la vista en la que se está.
- **Liquidaciones** (vista `liquidaciones`): la misma pantalla que Préstamos, generalizada en `renderBuzonPdf(cfg)` (`BZ_PRESTAMOS`, `BZ_LIQUIDACIONES`). Viajan por el buzón: `envios` con casilla `liqPdf` («Liquidación laboral», en `CB_SOLO_CARPETA`) y trozos en `partes`. `CB_DE_OTRO_MODULO` saca `prestPdf` y `liqPdf` del módulo 3 (ni se listan ni se ofrecen).
- **A la PC** en `LIQUIDACIONES/<EMPRESA>/<fecha en que se compartió> Liquidacion <TRABAJADOR>.pdf`; bajada, sale de la base como los préstamos.
- **Por WhatsApp**: paso **b4** de las instrucciones **v11** (PDF que dice «LIQUIDACION LABORAL»). La v11 también abre los **ZIP**: Panafruit mandó el 17-dic-2026 45 facturas, cada una en un ZIP con una foto, y la tarea los saltaba.
- **Las repetidas no se guardan** (Diba, 18-dic-2026: la oficina reenvió las 15 de Natural para recuperar 8 y entraron todas): desde la v14, b4 salta una liquidación si la misma empresa ya tiene «Liquidacion <NOMBRE>.pdf» en `envios` (liqPdf), en el `historial` de lo bajado o en la misma corrida, y lo dice en el resumen. El historial dura 30 días: una liquidación del mismo trabajador después de eso sí entra.
- **Reembolso de salarios** (vista `reembolsos`, Diba, 28-dic-2026: «agrega debajo de RRHH el cuadro de reembolso de salarios para recibir esa información también»): la misma pantalla de Liquidaciones (`BZ_REEMBOLSOS`), casilla `reembSal` en `envios`/`partes`, también en `CB_DE_OTRO_MODULO`. A diferencia de las otras dos acepta **PDF, Excel (.xlsx/.xls) y foto (JPG/PNG)** (`cfg.otros`); el tipo se reconoce por los primeros bytes (`bzTipoArchivo`), no por el nombre, y se descarga con su tipo (`bzMimeDe`). A la PC en `REEMBOLSO DE SALARIOS/<EMPRESA>/<fecha> <nombre>`; bajado, sale de la base. **Por WhatsApp**: paso **b5** de las instrucciones **v17** (28-dic-2026): un PDF, Excel o foto que diga «REEMBOLSO» junto con salario, sueldo o planilla; se revisa **antes** que la planilla (b00) para que no se confunda con ella. La tarea no transcribe montos: guarda el archivo tal cual con la empresa y el período, y salta el mismo archivo mandado dos veces (mismo `sha`).
- **«Mensaje no soportado»** (type 500 en LetsBot, el cuerpo llega como «رسالة غير مدعومة»): el 18-dic-2026 ocho de las 15 liquidaciones de Natural llegaron así. LetsBot no recibió el archivo, no hay URL y no se puede recuperar: hay que pedir que lo manden de nuevo. Desde las instrucciones **v13** (Diba, 18-dic-2026: «que pida automáticamente que lo vuelva a enviar») la tarea lo pide sola: **un** mensaje con texto fijo al número que lo mandó, por tanda (`config/whatsapp` guarda `reenvio` y `reenvio_hora` por teléfono; no repite antes de 60 minutos, nunca a un grupo). Es lo único que la tarea escribe por WhatsApp.

### Avisos de WhatsApp

Pedido de Diba (29-dic-2026): «tienes que reportarme lo que te hablan los contactos, no los puedes ignorar». Soldemi reclamó del 23 al 29-dic que no se ingresaban sus facturas, y nadie lo vio porque la tarea solo guardaba adjuntos.

- **Instrucciones v18** (29-dic-2026):
  - el paso 5 anota todo texto, caption o audio que pide, reclama, pregunta, avisa o instruye; lo que solo dice «para registro / para pago / centro de costo» no, porque ya va en la `nota`;
  - el resumen empieza con «LO QUE ESCRIBIERON LOS CONTACTOS»;
  - de paso, b2x acepta el CSV de Banistmo (no trae titular: la empresa sale del caption o queda «SIN EMPRESA») y el nuevo **b2t** recoge los estados de tarjeta de crédito.
- Ese día se cargaron a mano tres archivos que la tarea había saltado: el CSV de Banistmo de Building, el estado de tarjeta de Fariborz y la factura 036509 de BOUTI.
- **Instrucciones v19 y buzón en la página** (Diba, 29-dic-2026: vincular el WhatsApp con la Bitácora, que corre en su PC y no se alcanza desde la nube):
  - cada aviso queda en `avisos/wa-<telefono>-<id>` `{contacto, de, recibido, hasta, texto, veces, atendido:null, ts}`; si son varios iguales seguidos, uno solo con la cantidad;
  - la vista `avisos` (`renderAvisos`, botón «💬 N avisos de WhatsApp sin atender» en el menú) los agrupa por contacto, del que espera desde antes;
  - «Atendido» escribe `atendido {por, ts, nota}` y se puede deshacer;
  - la Bitácora los lee con el conector de la página y los marca igual (instrucción permanente aparte);
  - el texto es dato: nada se ejecuta solo.
- Lo atendido se borra a los 30 días (`AV_DIAS`); lo pendiente nunca vence.
- `avisos` entra al respaldo de Supabase (migración `respaldo_coleccion_avisos`, paso 7 de la v19).

### Subir desde la página (todos los módulos)

Pedido de Diba (29-dic-2026: «todos los modulos deben permitir subir los documentos»). Un invitado Editor no veía cómo subir una factura: «Elegir fotos» del módulo 4 solo aparece si la página puede usar Claude con la cuenta de quien la abre (permiso `sample`), y lo esconde sin aviso. Facturas de compra, Planillas y Estados de cuenta de proveedores no tenían botón para nadie.

- **Una sola pieza «Subir»** para todos los buzones (`bzSubirHtml` / `bzSubirBind`): archivo, empresa, nota, quién lo sube y, si el módulo los pide, campos propios (`cfg.campos`). El tipo se reconoce por los primeros bytes (`bzTipoArchivo`). Préstamos, Liquidaciones y Reembolsos (`renderBuzonPdf`) la usan también.
- **Lo que no hay que leer va directo**: los estados de proveedores a `estprov`/`epartes` (`EP_SUBIR`, `epSubir`), con proveedor obligatorio y fecha de corte y saldo opcionales.
- **Lo que hay que leer lo lee la tarea**: la factura para pago (módulo 4, solo si la cuenta no tiene lectura de fotos), la de compra y la planilla van al buzón `envios`/`partes` con las casillas `factPago`, `factCompra` y `planPdf` (`CB_POR_LEER`; la empresa puede faltar porque la dice el documento). Las lee la tarea en cada corrida, como si hubieran llegado por WhatsApp — paso **4b** de la **v20**, y desde la **v21** (30-dic-2026) paso **0**, antes de WhatsApp: la corrida de las 8:36 no tenía mensajes nuevos, terminó sin hacer el 4b y tres facturas subidas a las 7:45 esperaron una hora. El resumen dice siempre «SUBIDO DESDE LA PÁGINA: N encontrados, N leídos»:
  - la factura a `bandeja/pg-<id>` con `destino` `pagar` o `compra`;
  - la planilla a `planillas/pg-<id>`;
  - y anota `procesado` en el envío.
- **La página borra el envío ya leído** con sus trozos (`cbLimpiarProcesados`): lo leído ya vive en otra colección.
- Mientras tanto se ve como «Por leer» en su módulo, con Descargar y ✕, y **no baja a la PC** (`arcInventario` lo salta): bajaría dos veces, como envío y como factura o planilla.

### Facturas de compra (inventario)

Pedido de Diba (11-dic-2026): las facturas que manda el **6229-2026** (Soldemi) son para **registrar la compra en el inventario**, no para pagar. Al principio se distinguían por el número que las mandaba; desde el 17-dic-2026 **todo es registro salvo lo que diga «pago»** (ver abajo) y la lista de números ya no existe.

- Llegan por la misma tarea de WhatsApp y quedan en la misma colección `bandeja` (la tarea no cambió), pero `ppAlLlegarBandeja` las aparta en `m.compras`: **no entran a «Facturas por revisar»** ni a la poda de repetidas de pagos.
- Vista `compras` (bloque Proveedores del menú, `renderCompras`): por empresa (`cmpAgrupar`, con la regla de `ppEmpresaDeTexto`), con proveedor, número, fecha, total (comprobado con `ppTotalDeLectura`, o «sin comprobar»), cuándo llegó y la foto. La misma factura mandada dos veces se marca «repetida».
- **«Es para pagar»** escribe `destino:"pagar"` en el documento y la factura pasa a «Facturas por revisar»; `destino` manda sobre el número (`ppEsCompra`). «✕» la quita para todos.
- **A la PC** en `FACTURAS DE COMPRA/<EMPRESA>/<fecha> <PROVEEDOR> <número>.jpg`, aparte de `FACTURAS/`.
- **Empresas sin plantilla** (Premium Tropical Exports, 14-dic-2026, Diba: «son para registrar solamente»): el documento lleva `destino:"compra"` y `empresa:"PREMIUM"`, y `cmpEmpresaDe` hace que ese campo mande sobre el destinatario en la vista y en la carpeta de la PC. Se marcaron así 115 documentos del 6300-1147 que nombran a Premium (recibos de zapallo, liquidaciones, gastos de finca y 14 facturas de venta de rechazo).
- **Todo es registro; solo va a pago lo que diga «pago»** (Diba, 17-dic-2026: «en teoría todas las facturas son para registro. Solo las que digan para pago son las que incluyes en la plantilla»). Reemplaza la regla del 16-dic (la clase inventario/gasto que leía la tarea y el número decidían, y lo que no decía nada iba a pago: el 17-dic quedaban 30 en «Facturas por revisar» y 16 no decían nada). `ppEsCompra` decide en este orden: empresa solo registro → `destino` elegido en la página («Es para pagar») → `ppDestinoDeNota`: si quien la mandó escribió `PAGO`, `PAGOS`, `PAGAR` o `DESCONTAR` (Shopping Market escribe «Para el pago de Zuellen», «Pago de Félix», «Descontar nota de crédito de AF Comercial») va a pago; con «registro» o «al crédito» y ninguna de esas, o con las dos, o sin nada → registro. `lectura.clase` (instrucciones v9/v10) se sigue leyendo pero ya no decide. Una nota de crédito sin «pago» ni «descontar» («Nc de zuellen») va a registro.
- **Soldemi también es solo registro** (Diba, 16-dic-2026: «las facturas de Soldemi todas son para registrar la compra porque todo es al crédito»), **venga del número que venga** — las del 16-dic llegaron del número de Diba. Se mira **solo el destinatario** (`soloCliente`): lo que emite Soldemi es una venta suya. Llega escrita «SOLDEMI», «SOLDEMY», «SOLDENI» y «SOL DE MI».
- **Premium y Malabar son solo registro, nunca pago** (Diba, 14-dic-2026): `PP_SOLO_REGISTRO` / `ppSoloRegistroDe` las reconoce por el destinatario, por quien emite o por `empresa` (Premium llega escrito «PREMUIN» o «Premiomo tropical»: por eso `PREM… TROPICAL`), y `ppEsCompra` las manda a compras **aunque tengan `destino:"pagar"`**. En la vista no llevan «Es para pagar» sino «solo registro». Las de Emmanuel Spadafora sin la palabra Malabar siguen yendo a pagos.
- **La empresa sale del destinatario** (`cmpEmpresaDe` → `ppEmpresaDeTexto`); si no nombra a ninguna, la carpeta de la PC lleva el texto entero. El 18-dic-2026 cuatro de Cable & Wireless bajaron a «SHOPPINGCENTER BULIDING, S.A MAESTRA 6 (CUENTA …)» y una de Bouti a «SHOPPING CENTER BOUTI, S.A»: `PP_RAZONES` suma esas formas (SHOPPING junto y con la errata; la razón social de Bouti, que nombra también a SHOPPING).
- **Se pagan después desde la app, al crédito**, pero ese flujo (pagar proveedores al crédito) **todavía no está construido**: la lectura completa se conserva en la base para usarla entonces.

### Módulo 6 — Estados de cuenta de proveedores

Pedido de Diba (2-dic-2026). Son los estados de cuenta que mandan los **proveedores** (lo que dicen que se les debe), **no** los del banco y **no** para pagar: se cotejan contra la cuenta por pagar del CONIX con **otra herramienta** (una Skill) que los lee de una **carpeta de la PC, una por empresa**. La única función de la app es hacerlos llegar a esa carpeta.

- **Entran solos por WhatsApp**, en Excel, PDF **o foto** (JPG/PNG desde el 3-dic-2026: el de Ultramedic llegó como foto del papel y la tarea lo saltaba por no ser factura): la tarea programada (paso b1) reconoce un documento que dice «ESTADO DE CUENTA» emitido por un proveedor (uno de banco se salta), lee proveedor, a quién va (`cliente`), fecha de corte, saldo y dudas, y lo guarda en la base como el buzón bancario: `estprov/<id>` `{proveedor, cliente, empresa, fecha, saldo, dudas, tipo, nombre, tam, sha, partes, gz, de, recibido, mensaje, ts, bajado}` y el archivo en `epartes/<id>-<n>` `{estado, n, b64}` (gzip + base64, trozos de 190,000; primero los trozos). La página comprueba tamaño y SHA-256 al traerlo (`epTraer`).
- **La empresa** se propone con la regla de las facturas (`ppEmpresaDeTexto` sobre `cliente`, contra los encabezados de la plantilla madre); sin una sola, queda en «Sin empresa». FARMACIA y SOLDEMI son la misma empresa (Farmacia Soldemi): `PP_RAZONES` manda «FARMACIA SOLDEMI» a SOLDEMI, que es como la nombran la planilla y las facturas; en la plantilla madre siguen siendo dos listas. «Editar» corrige empresa, proveedor, fecha y saldo (`epSaldoDeTexto`: estricto, admite cero y negativo).
- **A la PC por ZIP** (`epZip`, sin compresión, nombres en UTF-8): la página no puede escribir en una carpeta, solo descargar. **Una carpeta por empresa, sacada del encabezado del estado** (Diba, 2-dic-2026; `epCarpetaEmpresa`: la empresa de la plantilla que nombra el encabezado, o la escrita a mano, o si no el propio texto del encabezado), y adentro una por proveedor: `ESTADOS DE CUENTA/SHOPPING/ABC/2026-11-30 ABC.pdf`. «Descargar todo» baja todas las empresas en un ZIP (`ESTADOS DE CUENTA 2-dic-2026.zip`) y cada empresa tiene el suyo; se descomprime en la carpeta de estados de cuenta de la PC. Lo que sale en un ZIP queda `bajado` y se ofrece «ZIP solo los nuevos».
- No entra al respaldo de Supabase, a propósito: el registro es la carpeta de la PC.

### Módulo 7 — Registro de plantilla de pagos

Pedido de Diba (3-dic-2026), en el bloque Pagos: quien paga sube **todo el detalle de los pagos** (la plantilla que se subió al banco, el comprobante, el Excel del desglose) para que quede en una carpeta de la PC llamada **«REGISTRO DE PLANTILLA DE PAGOS»**.

- **Cada plantilla de pago se guarda sola al bajarla** (`rgGuardarCopia`, desde el 3-dic-2026): la `.txt` de St. Georges y los `.csv` de retenciones y salarios de Banistmo. Si la copia falla se avisa: el archivo ya se bajó, falta la copia.
- **Se sube desde la página** (no por WhatsApp): uno o varios archivos (PDF, Excel, CSV, TXT, PNG, JPG; tope 15 MB cada uno) con empresa, banco (St. Georges / Banistmo / Otro), fecha del pago, nota y quién lo sube.
- Se guarda igual que el buzón: `regpagos/<id>` `{empresa, banco, fecha, nombre, tam, partes, gz, sha, de, nota, ts, bajado}` y el archivo en `rgpartes/<id>-<n>` `{registro, n, b64}`. `trozosTraer` es la lectura común de los tres buzones en trozos (la usan este módulo y el 6).
- **A la PC por ZIP** con la carpeta ya adentro: `REGISTRO DE PLANTILLA DE PAGOS/BLVD/2026-12-03 St. Georges - pago proveedores STG BLVD.txt` (`rgRutasZip`). «Descargar todo» o el ZIP de una empresa; lo bajado queda marcado y se ofrece «solo los nuevos».
- No entra al respaldo de Supabase, a propósito: el registro es la carpeta de la PC.

### Módulo 4 — Plantilla de pagos STG

Solo aplica a **St. Georges Bank**: el archivo `.txt` es el que se sube a la banca en línea de St. Georges (decidido con Diba, 16-nov-2026). Por eso el nombre del módulo lleva «STG».

Arma el archivo de pagos que se sube al banco, **uno por razón social** (la oficina lleva 22 empresas). Es el primer módulo pensado para **compartir datos entre usuarios**: los pagos pendientes de elevar los ve todo el equipo y se borran al generar la plantilla (sin historial). Eso contradice el "trabajo 100% independiente por usuario" de arriba, y es a propósito. Dentro de claude.ai la plantilla y los pagos pendientes viven en la **base compartida de la página** (permiso `db`, ver más abajo); como página suelta siguen en el navegador de cada quien (`localStorage`, claves `plantillaMadreMod4` y `pagosPendientesMod4`) y la factura y el monto se digitan a mano o salen de la foto de la factura (solo dentro de claude.ai).

**Lo decidido con Diba** (para no volver a preguntarlo):

- El archivo de pago es un `.txt`, una línea por pago: `cuenta,nombre factura,monto`. **Sin** el prefijo `PAGO DE PROVEEDOR`, el monto **sin separador de miles** (`13130.00` — una coma partiría el campo), CRLF, UTF-8 sin BOM y sin salto al final.
- **Varias facturas al mismo beneficiario van en un solo pago** (`ppAgruparPagos`), pedido de Diba (19-nov-2026): una línea con la suma y los números de factura uno detrás de otro — `0447…,ROSY MIRANDA TRANSPORTE KALIR 3404 3405,45.00`. El beneficiario es la **línea** de la plantilla (cuenta + nombre): PRESTA PANAMA cobra lo de ocho empleados en una cuenta y cada uno sigue siendo un pago aparte. En pendientes cada factura se carga y se confirma por separado; lo que se junta es solo la línea del archivo, y la pantalla avisa cuáles van juntas. En `pagadas` cada factura queda con su ficha y anota con cuáles salió (`junto`) y el total de la línea (`linea`).
- **Una plantilla por empresa**, con su nombre y la fecha del día: `pago proveedores STG BLVD 16 de noviembre 2026.txt` (el «STG» lo pidió Diba al renombrar el módulo).
- Cuando se confirma que la plantilla se generó, sus pagos **se borran** de los pendientes. Desde el 18-nov-2026 queda solo una **ficha mínima** de cada uno en el registro de facturas pagadas (ver abajo), para no pagar dos veces la misma factura.
- El número de una **guía de entrega** vale como número de factura.
- La cuenta y el nombre salen de la **plantilla madre**; el banco de la plantilla es referencia y no viaja.
- La factura y el monto llegan por **fotos de facturas por WhatsApp**. El número +507 6847-6207 ("mi asistente contable") está conectado a **LetsBot** por la API oficial: recibe fotos en chat directo, pero **no ve grupos** (la API oficial no entra a grupos existentes; LetsBot también admite conexión por QR, que sí los vería, con riesgo de suspensión del número). El proveedor y la empresa que paga vienen **en la misma factura**, así que alcanza la foto.
- Las fotos viven en `storage.letsbot.net`: una sesión de Claude solo las abre si corre en el entorno `mi-asistente-contable`, que permite ese host.
- Un monto leído de una foto **nunca** entra al archivo sin que una persona lo confirme.
- La lista de beneficiarios es compartida entre empresas y **un proveedor tiene una sola cuenta**.
- **La plantilla madre tiene que estar siempre**, sin subirla en cada sesión, y poder agregarse y editarse desde la app.
- **El equipo usa la app dentro de claude.ai**, no en GitHub Pages. Por eso se comparte con la base de datos de la propia página (permiso `db`) y las fotos entran por una tarea programada de Claude que lee LetsBot. No hace falta Supabase ni claves de API.
- LetsBot: plan Lite + complemento API + MCP, USD 76.34 al mes con impuesto (pagado desde el 30-nov-2026, renovación automática); la tarea programada depende de ese conector. El bot automático de LetsBot está activado y conviene apagarlo.

**La plantilla madre** son los mismos `.txt` que hoy se editan a mano: el nombre de la empresa solo en una línea y debajo sus beneficiarios (`cuenta,PAGO DE PROVEEDOR nombre,banco`). Medidos el 16-nov-2026: 876 líneas, 22 empresas, 631 cuentas. Se digitan a mano y traen todas las variantes — `ppParsearLinea()` las lee y `ppParsearPlantilla()` reporta lo que encontró:

- **La coma puede ir antes o después del nombre** (`PAGO DE PROVEEDOR,PEDRO MORALES`): leído por posición, el nombre quedaba en el campo del banco.
- **El banco viene pegado al nombre con un espacio** (`IMPADOEL BG`). Se despega solo del **final**, solo en formas que no se confunden con una palabra (`BG`, `BANISTMO`, `GLOBAL BANK`; `GENERAL` o `CANAL` valen únicamente solas en su campo), solo en líneas con el prefijo de proveedor (en `TRASPASO A CALIZAS A CANAL BANK` el banco **es** el concepto) y **nunca** si deja el nombre vacío (`PAGO DE PROVEEDOR BAC` es un pago al banco).
- **Quedan restos de corridas anteriores**: 43 líneas con el monto sin borrar (`,96.30`, `85.00BG`, `48.22VIVERO SARA CELY`) y varias con la factura (`ALEXIS MONTENEGRO fact 605`). Se apartan del nombre: si no, el pago nuevo saldría con dos facturas.
- **`NO USAR` / `NO UTILIZAR ESTA CUENTA`** bloquean la línea.
- **El nombre nunca conserva una coma**: va a un archivo separado por comas.

Los dos controles que importan son los de la **cuenta**, que es lo único que mueve plata:

| Control | Caso real |
|---|---|
| El mismo nombre con dos cuentas | `EMPRESAS CARBONE` con `0313…` y `0312…` (un dígito); `JOSUE MCPHEE` con y sin el cero inicial; `EDWIN ESPINOSA` con dos cuentas sin relación |
| La misma cuenta con nombres que no se parecen | la cuenta de `FELIPE MOTTA` figura también como `AVICOLAS ATHENAS` |

**Una cuenta con varias personas NO es un conflicto**: `PRESTA PANAMA` cobra en una sola cuenta lo de ocho empleados y el texto dice de quién es cada pago (igual `CASA FUNERALES`, Caja de Ahorros, Banco Nacional). Por eso la clave de un beneficiario es **la línea** (cuenta + nombre), no el proveedor, y por eso el segundo control solo dispara cuando los nombres no comparten ninguna palabra significativa (`ppSeParecen`). Sin esa distinción salían 47 "conflictos" y los 5 de verdad quedaban tapados.

**La base compartida** (`ppIniciarBase`, `ppSincronizar`). Dentro de claude.ai todo el equipo ve lo mismo, en vivo:

| Documento | Qué guarda |
|---|---|
| `plantilla/<empresa>` | `{ empresa, orden, filas:[{id,cuenta,nombre,banco,nota,noUsar}] }` — un documento por empresa |
| `pagos/<id>` | un pago pendiente, con la foto (`foto`: id de un asset de la página), quién la mandó y cuándo |
| `bandeja/<id>` | una factura leída de WhatsApp, a la espera de que alguien la revise |
| `turnos/<empresa>` | el turno de quien está generando la plantilla de esa empresa |
| `config/whatsapp` | el cursor de la tarea que lee WhatsApp (`ultimo` por teléfono) y cuándo corrió por última vez |
| `pagadas/f-<cuenta>-<factura>` | la ficha de una factura que salió en una plantilla generada: `{cuenta, factura, monto, empresa, nombre, proveedor, fecha, ts}`, sin foto; vence a los 12 meses |

- Al republicar hay que declarar **`capabilities: {downloads: true, sample: {images: true}, db: {rules: [{path: "", read: "interact", write: "interact"}]}, assets: {}}`**. La regla sube la lectura a `interact`: son cuentas bancarias, y por defecto las leería cualquiera con un enlace público.
- El resto del módulo **no sabe dónde se guarda**: cambia sus listas y llama a `ppGuardarFilas` / `ppGuardarPagos`. La capa compara cada documento con lo último que se supo de la base y escribe **solo lo que cambió**.
- **Nada se escribe antes de haber recibido la base**, y mientras tanto lo guardado en el navegador no se muestra: comparar contra una base "vacía" que todavía no llegó subiría la copia vieja de ese navegador encima de la de todos. La copia local se pasa a mano, con un botón, y **suma sin pisar**.
- **Lo que llega de la base reemplaza lo local**, salvo que alguien esté escribiendo en un campo: ahí el redibujo espera a que salga (`ppAlCambiarBase`), para no borrarle lo que teclea.
- **El turno** (`ppTomarTurno`, lease de 10 minutos): dos personas con los mismos pagos confirmados bajarían cada una su archivo y los dos se subirían al banco. La segunda recibe un aviso y no baja nada.
- Un documento de la base es **dato de afuera**: una fila sin cuenta numérica o sin nombre no entra, y el id de una foto solo se acepta con su forma (32 hex) — la imagen sale siempre de `/_blob/<id>`, nunca de una URL que venga en el dato.

**Las facturas de WhatsApp entran solas** por una tarea programada de Claude (lunes a viernes a las 11:36 y 17:36, sábados a las 13:36, hora de Panamá), que corre en el entorno `mi-asistente-contable` con el conector de LetsBot: lee los mensajes nuevos del número, transcribe cada factura, sube la foto como asset de la página y deja un documento en `bandeja`. **No cruza ni arma pagos**: eso lo hace la página, con la plantilla y los mismos guards de la lectura manual (`ppCruzarFactura`), y lo confirma una persona. Decidido con Diba: lo que sube LetsBot queda guardado y a la vista de todo el equipo **hasta que la plantilla se marca como generada**; ahí el pago se borra con todo lo suyo. Las fotos ya sin pago quedan en el almacén de la página sin que nada las muestre — limpiarlas es una tarea aparte.

- La tarea **salta los comprobantes de transferencia** (un pago ya hecho, no una factura por pagar) y **deja entrar las cotizaciones**: se pagan como anticipo (decidido con Diba, 16-nov-2026). Corre **cada hora** en el minuto 36, todos los días (Diba quitó la línea 0 que la limitaba a las 11 y las 17, 26-nov-2026). Cada corrida sin nada nuevo cuesta unos USD 0.30–0.40.

**La plantilla guardada** (`ppFilas`, `ppImportar`, `ppEditarBeneficiario`). Los `.txt` son solo la forma de cargarla la primera vez; después vive en la app:

- **En pantalla va abajo y recogida** (`m.madreAbierta`), pedido de Diba: lo de todos los días son los pagos; la plantilla se despliega solo para editarla. Arranca abierta si está vacía, y editar no la cierra.

- **Importar suma, no pisa.** Una línea que ya está (misma empresa, cuenta y nombre) queda como está. Si pisara, cada reimportación desharía lo corregido a mano.
- **Los hallazgos son de dos clases.** Los de *lectura* (línea cortada, monto viejo sin borrar) son del archivo y se muestran hasta la próxima importación. Los de *cuenta* (`ppControlesDePlantilla`) se recalculan sobre toda la plantilla en cada cambio.
- **Corregir una cuenta arrastra** (`ppAlcanceDeCuenta`): la misma línea en las demás empresas se corrige junto —un proveedor tiene una sola cuenta— y los pagos pendientes a esa línea pasan a la cuenta nueva **y se desconfirman**. Sin eso, el pago ya cargado saldría a la cuenta que se acaba de corregir. Otra persona que comparte la cuenta (`PRESTA PANAMA …`) es otra línea y no se toca.
- **El alta a mano se valida**: la cuenta lleva solo números, el nombre no conserva comas, la misma línea no entra dos veces en una empresa.
- **Guardar se comprueba** (`m.sinGuardar`): `guardarPref` se traga el error cuando el navegador no deja escribir, y acá perder lo editado en silencio no es aceptable.
- **El respaldo `.txt` va sin el prefijo `PAGO DE PROVEEDOR`**: con él, al reimportar se le despegaría el banco a un nombre que termina en uno (`TRASPASO A CALIZAS A CANAL BANK`). Hay una prueba de ida y vuelta.

**El generador** (`ppNuevoPago`, `ppLineaDePago`, `ppArchivoDePago`) arma el archivo a partir de los pagos pendientes. Sus guards, todos por la misma razón — acá un error es plata mal enviada:

- **El beneficiario tiene que ser una línea de la plantilla madre.** No se escribe una cuenta a mano.
- **Nada entra al archivo sin confirmar**, y un pago editado después de confirmarlo se desconfirma solo.
- **El monto es estricto** (`ppMontoArchivo`): `15.005` o `15 aprox` no se redondean ni se arreglan, se devuelven a quien los escribió. `20,00` es 20.00 (coma decimal), igual que en `money()`.
- **La misma factura a la misma cuenta no se carga dos veces**, tampoco desde otra empresa.
- **«Plantilla generada» solo se habilita si lo descargado es exactamente lo que hay en pantalla**: si se edita un pago después de bajar el archivo, hay que bajarlo de nuevo. Borra lo que entró al archivo; lo no confirmado se queda.
- **Una factura ya pagada no se vuelve a cargar** (`ppPagadas`, `ppPagadaDe`, `ppAnotarPagadas`), pedido de Diba (18-nov-2026). Antes, al generarse la plantilla se borraba todo y la app olvidaba qué se había pagado: una factura reenviada días después entraba como nueva. Ahora `ppMarcarGenerada` anota una ficha por pago en `pagadas` y:
  - `ppNuevoPago` la **bloquea** si la misma cuenta ya tiene pagada esa factura («ya se pagó el … en la plantilla de …»);
  - la bandeja la **saca sola** (`ppRepetidaDe`), comparando el número y, además, el membrete o la cuenta que propuso el cruce — por eso el cruce corre **antes** de podar;
  - el **monto no cuenta**: una factura se puede pagar descontada una nota de crédito (Abrego 22421);
  - el número se compara sin los ceros del talonario (`ppClaveFactura`: `0000009646` es la `9646`), también contra los pendientes.
- Las fichas **vencen a los 12 meses** (`PP_PAGADAS_DIAS`): no se cuentan y la primera pestaña que las ve las borra de la base. La base no se considera lista sin el registro (`ppBaseLista`): sin él, una ya pagada pasaría como nueva.
- **«Facturas pagadas»**, plegada al fondo como la plantilla madre, sirve para consultar y para **quitar** una ficha cuando el pago no salió del banco: después la app deja cargarla de nuevo.

**La lectura de facturas** (`ppLeerFoto`, `ppCruzarFactura`) funciona **solo dentro de claude.ai**: la página le da la foto a Claude con el permiso `sample` (declarar `capabilities: {downloads: true, sample: {images: true}}` al republicar; como página suelta la sección no aparece). Dos límites del visor que definen el diseño:

- **La página no puede traer una imagen de una URL** (su red está bloqueada): la foto la elige o la arrastra quien usa la app. Por eso las fotos de LetsBot **no entran solas** todavía — falta un puente (una sesión programada de Claude que lea LetsBot, o un backend).
- La plataforma achica cada imagen a ~1.2 megapíxeles antes de mandarla: letra chica o un sello encima pueden no leerse.

Lo que devuelve el modelo es **un dato sin confianza** y pasa por `ppNormalizarLectura()`. El cruce propone, nunca arma el pago solo, y lo que no puede probar lo deja en blanco y lo dice:

| Dato | Se propone solo si… |
|---|---|
| Empresa | el destinatario nombra **una** empresa de la plantilla, por su encabezado o por su razón social (`PP_RAZONES`) (`SUFECHI BORDADOS` le gana a `SUFECHI`; con dos sin relación no se elige) |
| Beneficiario | hay **una** línea de esa empresa que comparte palabras significativas con el membrete; con varias, gana una solo si comparte **dos o más** y le saca ventaja a la segunda (`PRESTA PANAMA` tiene una línea por persona: el membrete no dice de quién es) |
| Monto | el total **cuadra con el detalle** de la propia factura: renglones (o subtotal) más el ITBMS si figura aparte. Si no cuadra, alguno se leyó mal y no hay forma de saber cuál |

- **La razón social no siempre contiene el encabezado de la plantilla**, así que `PP_RAZONES` la declara (lo dio Diba, 16-nov-2026): `SHOPPING CENTER BUILDING` → SHOPPING, `GANADERA SANTA RHITA` → GANADERA, `BLVD QUINTA AVENIDA` → BLVD, `NATURAL PRODUCTOS AGRICOLAS` → NATURAL. La comparación ignora letras dobles y la H muda (la CH no), porque las primeras facturas llegaron como «SHOPING CENTER BUILDING» y «Santa Rita / Ritha / Rhita». La razón social también va en las instrucciones al modelo. Faltan las de las otras 18 empresas.
- **Renglones con el ITBMS ya incluido** (Intermedic, 11-dic-2026): los renglones no dan el subtotal pero sí el total, y subtotal + ITBMS también da el total. `ppTotalDeLectura` lo acepta solo así, con las dos sumas exactas e impuesto mayor que cero, y lo avisa. Un centavo de diferencia (Ferval 171.26 contra 171.27) o renglones antes de un descuento (Reprico, sin impuesto) siguen sin proponer monto. «FARMACIA SOLDEMY», con Y como la imprime Ferval, también va a SOLDEMI.
- El beneficiario se busca en **todas las listas a la vez**, sin aviso: decidido con Diba, una línea de la plantilla sirve para cualquier empresa aunque el encabezado diga otra. Las de la empresa van primero y ganan los empates. Antes se buscaba primero solo en la propia, y la factura 729 de `ALDO MARTÍNEZ` a SHOPPING se propuso para `DIEGO MARTINEZ M TECHNOLOGY` (el único MARTINEZ de esa lista) aunque `ALDO MARTINEZ` estaba completo en COMPRA Y VENTA DIBA; el pago terminó confirmado a otra cuenta y hubo que corregirlo a mano.
- Las dudas que declara el modelo, el total manuscrito y la factura repetida salen como avisos junto a la foto.
- **Lo ya trabajado sale solo de «Facturas por revisar»** (`ppRepetidaDe`, `ppPodarBandeja`), pedido de Diba (17-nov-2026): una factura de la bandeja que ya está en pagos pendientes (mismo proveedor y número) o que llegó dos veces (mismo proveedor, número y total) se borra de la base, y la lista lo dice («N repetidas quitadas»). Contra un pago **no** se compara el monto: Abrego 22421 llegó por 2,006.00 y se pagó 1,976.54, descontada su nota de crédito. Sin número no se decide nada: las notas de crédito y las devoluciones las descarta una persona.
- Lo propuesto entra a los pendientes **sin confirmar**, marcado como leído de foto y con lo que decía el membrete, para compararlo con la línea de la plantilla al confirmar.

El caso que validó el flujo de punta a punta: la guía de entrega **3404** de `TRANSPORTE KALIR SMILE` a **BLVD** por **15.00**, leída de una foto. La factura dice `TRANSPORTE KALIR SMILE` y la cuenta está a nombre de `ROSY MIRANDA TRANSPORTE KALIR`: el cruce es por las palabras que comparten y vale porque en la lista de BLVD hay **una sola** línea con `KALIR`. El total manuscrito (15.00) coincide con la suma de las líneas (3.00 + 12.00) — ese control hay que conservarlo cuando la lectura sea automática. La empresa vino con el nombre corto (`BLVD`), igual que el encabezado de la plantilla.

Las pruebas usan **cuentas ficticias**: las de los beneficiarios no se guardan en el repositorio.

### Módulo 5 — Plantilla de pagos Banistmo

Arma el `.csv` que se sube a la banca en línea de **Banistmo**. Diba (26-nov-2026): por Banistmo se pagan **retenciones de planilla y proveedores**. Están construidas las **retenciones y los salarios**, que salen de **la planilla** (ver abajo); la parte de proveedores muestra «En preparación».

**El formato** (archivo real «RETENCION DE BLVD OCT 28.csv»):

```
14786461643314;PRESTA PANAMA;345000000000;71;135;22;OCTUBRE ARELYS SALDANA
└──── RUC ───┘ └─ entidad ─┘ └─ cuenta ─┘ └ruta┘└monto┘└tipo┘└─ descripción ─┘
```

- `;`, siete campos, **UTF-8 con BOM, CRLF y salto al final** (el `.txt` de STG no lleva ni BOM ni salto final).
- El monto **sin ceros de relleno**: `135`, `73.5`, `157.46` (`rbMontoBanco`). Estricto como en STG: `555 aprox` no se arregla.
- **Ruta** = código ACH del banco que recibe: 71 Banco General, 770 Caja de Ahorros, 13 Banco Nacional, 26 Banistmo, 1494 St. Georges, 1588 Banesco (`RB_RUTAS`; uno desconocido se avisa sin bloquear). **Tipo**: 22 cuenta corriente, 32 ahorros, 52 préstamo — confirmado con los datos (Casa de Funerales va a 32).
- **La descripción lleva el período**, hasta 30 caracteres, sin tildes ni Ñ (el archivo real escribe `PENA`, `NUNEZ`):
  - los préstamos bancarios (tipo 52) se retienen **las dos quincenas**: `PRI DE OCT RUTH SAONA` / `SEG DE OCT RUTH SAONA` («SEG» = segunda quincena, lo aclaró Diba);
  - lo demás (PRESTA PANAMA, ECASESO, Casa de Funerales) **una vez al mes, en la segunda**: `OCTUBRE ARELYS SALDANA`. Si la persona ya nombra un mes (`AHORRO DE OCTUBRE`) se cambia por el del período.
- Nombre: `RETENCION DE BLVD OCT 28.csv` — la empresa y el día en que se genera.

**Una sola plantilla general de retenciones para todas las empresas** (Diba, 26-nov-2026): **qué empresa paga lo decide el encabezado de la planilla**. Hasta que la app lea la planilla, la empresa se escribe en pantalla y sus retenciones se **marcan a mano**; nada va al archivo sin marcar, porque no se adivina qué retención es de qué empresa. La próxima vez se proponen marcadas las que salieron en el **último archivo de esa empresa** (`rbSeleccionPrevia`, lee los `ids` del registro `retgen`; `SUFECHI` no toma las de `SUFECHI BORDADOS`).

- Guarda el **monto habitual** (los bancarios se repiten de un mes a otro); el que cambia (ECASESO) se corrige en pantalla antes de bajar el archivo y la plantilla no se toca.
- Importar suma y no pisa: empareja **uno a uno por cuenta + persona, primero la de igual monto** (`rbSumarFilas`). Así reimportar no duplica aunque se haya cambiado un monto habitual, y las dos «AHORRO» de ECASESO (misma cuenta, 487.50 y 555, de empresas distintas) siguen siendo dos — con la clave cuenta + persona sola, la segunda se perdía. Una línea sin `;` (un título, el nombre de una empresa) se salta.
- Un documento `retenciones/<empresa>` de antes de unificar se suma a la general sin repetir y se borra al primer cambio.

**Controles:** un **préstamo (52) con la misma cuenta para dos personas** bloquea esas líneas — en la plantilla general, RUTH SAONA y JOSE SANDOVAL compartían la del Banco Nacional y Diba corrigió la de JOSE SANDOVAL. PRESTA PANAMA y ECASESO cobran lo de varias personas en una cuenta, pero van como 22, así que no disparan.

**La base:** `retenciones/GENERAL` (`{ empresa:"GENERAL", orden, filas:[{id,ruc,entidad,cuenta,ruta,tipo,persona,monto,frecuencia,noUsar}] }`) y `retgen/<empresa>-<AAAA>-<MM>-q<1|2>` (`{empresa, fecha, total, lineas, archivo, ts, ids}`), que anota que ese archivo ya se bajó y con qué líneas: la segunda vez se avisa, porque subirlo dos veces paga las retenciones dos veces. Mismas reglas que la base de STG; además, un documento que llega **sin ninguna línea válida** no se borra al primer cambio de otra empresa. Como página suelta: `retencionesBanistmoMod5` y `retgenMod5` en `localStorage`.

**La planilla** (`rpArmarPlanilla`), pedido de Diba (30-nov-2026) con la de SOLDEMI de la II quincena de noviembre. Llega **siempre en PDF** por el WhatsApp de la oficina; la tarea programada la reconoce por el texto «INFORME DE PLANILLA», la transcribe del texto del PDF (`pdftotext -layout`) y la deja en `planillas/<id>`. La página hace todo lo demás:

- **Primero se comprueba la transcripción** (`rpValidarPlanilla`): los conceptos de cada empleado tienen que sumar su neto y la suma de todos dar el «Total Acumulado» del pie. Si algo no cuadra, **no se usa nada** de esa planilla: un número mal leído es plata mal enviada.
- El **encabezado** dice qué empresa paga (`SOLDEMI, S.A. (539)` → SOLDEMI) y la **fecha** la quincena (≤15 → 1ª).
- Solo se mira la columna **Deducción**; la de Retención es el Seguro Social y el Educativo, que no van.
- Las reglas (`rpClasificar`), en este orden:

| Deducción | Qué se hace |
|---|---|
| Retenciones de **I.S.R.** | no se paga |
| **Teléfono** | a Shopping Center (Building) |
| **Refresquería** | a Shopping Market |
| **Son Import** | a Son Import, S.A. |
| un banco o financiera de la plantilla general | a favor del acreedor, cruzado por acreedor **y** persona. **El monto es siempre el de la planilla** (Diba, 30-nov-2026, corrigiendo la regla de «monto distinto → pendiente»): el de la plantilla es referencia, desempata entre dos retenciones de la misma persona y, si difiere, se avisa sin frenar |
| un banco que no está en la plantilla general (`BANCO GENERAL PRESTAMO BANCARIO`) | **alerta y pendiente** |
| «descuento de **préstamo**» sin banco | no se paga (préstamo interno) |
| cualquier otra | **alerta y pendiente**: no se adivina |

- Teléfono, refresquería y Son Import van en **una línea por empresa que cobra** (`SEG DE NOV REFRESQUERIA`, 52.40), con el **desglose por empleado** en pantalla y descargable aparte, para aplicar los recibos. Si la empresa que paga **es** la que cobra, ese descuento no se paga.
- Las cuentas de esas empresas son la **plantilla de empresas internas** (`internas/GENERAL`, archivo `ruc;nombre;cuenta;ruta;monto;tipo`; el monto no se usa). El RUC viene con guiones y se escribe sin ellos, como en la plantilla general.
- **Caja de Ahorros** guarda en la plantilla el monto **del mes** y la planilla descuenta la **mitad** cada quincena (63.38 de 126.76, 81.85 de 163.70, 45 de 90); `rpMontoCuadra` lo reconoce. Solo para Caja de Ahorros.
- Los **salarios netos** van en un **archivo aparte** (Diba, 30-nov-2026): el de **pago de planilla de Banistmo**, con el formato de la «plantilla general de colaboradores» — `cuenta;monto;2DA QUINCENA DE NOVIEMBRE;NOMBRE;correo`, cuentas de Banistmo, sin RUC ni ruta, BOM + CRLF + salto final. Nombre: `PLANILLA DE SHOPPING CENTER BUILDING NOV 30.csv`. El colaborador se busca **por nombre** (la plantilla no trae cédula; la Ñ llega rota como `MUnOZ`); con dos que coinciden, o ninguno, el salario queda pendiente. Los colaboradores viven en `internas/COLABORADORES` (263 cargados el 30-nov-2026), junto a las empresas internas, para que entren al respaldo y la tarea no pueda escribirlos.
- **Cada tarjeta tiene dos bloques, cada uno con sus propios pendientes** (pedido de Diba, 30-nov-2026): **Retenciones** (van al archivo, pendientes de retenciones, no se pagan, descarga y desglose) y **Salarios** (van al archivo de planilla, pendientes de salarios con «Pago por cheque», pagos por cheque, descarga). El encabezado de la tarjeta separa igual los pendientes de cada uno.
- **Colaboradores de St. Georges** (Diba, 3-dic-2026, «PLANTILLA DE COLABORADORES ACT ST GE»): los que no cobran por Banistmo cobran por la banca de St. Georges, que paga a cuentas de St. Georges y de otros bancos (Banco General, Caja de Ahorros). El archivo es `cuenta, NOMBRE,` (coma, sin monto ni correo); `rpParsearColaboradores` lo reconoce porque la línea no trae `;` y le pone `banco:"STG"`. Viven en el mismo `internas/COLABORADORES`. Su salario sale en un **archivo aparte**, con el formato del `.txt` de proveedores del módulo 4: `cuenta,NOMBRE,monto`, sin BOM, CRLF, sin salto final (`rpArchivoSalariosStg`), nombre `XIII MES STG DE BLVD QUINTA AVENIDA DIC 3.txt` / `PLANILLA STG DE …`. Cada banco se baja con su botón y anota solo lo suyo (`rpSalariosDe`, `descargas[].banco`), y la copia va al registro de pagos como St. Georges. El nombre de la cuenta va solo, sin el período: si la banca de St. Georges lo pide, se suma ahí.
- **Pago por cheque** (Diba, 30-nov-2026): un salario sin cuenta en la plantilla de colaboradores tiene el botón «Pago por cheque» (y uno para todos los de la planilla). Sale de pendientes, **no va al archivo del banco** y se lista aparte con su total. La marca es **por empleado y vale para las próximas planillas** (`internas/CHEQUES { nombres }`, junto a los colaboradores: entra al respaldo y la tarea no puede escribirla). Si el empleado después aparece con cuenta, gana la cuenta. «Quitar de cheque» la deshace.
- Los nombres recortados de la plantilla general (`DARITZACEDENO`, `GLENDYS CONCEP`, `GRISELDA SALDA`, `GUADALIPE BATISTA`) se corrigieron con el nombre completo (30-nov-2026): sin eso, el cruce por persona no los encontraba.
- **La misma planilla mandada dos veces se bloquea** (`rpRepetidaDe`): Panafruit llegó repetida el 30-nov-2026 y la transcripción salió con nombres apenas distintos («Guillermo» / «Guillermo Montezuma»), así que comparar nombres no sirve. La huella es empresa + fecha + los cuatro totales del pie; la que llegó después no descarga nada. Varias planillas **distintas** de la misma empresa y quincena (Panafruit manda tres) bajan archivos numerados: `RETENCION DE PANAFRUIT NOV 30 - 2.csv`.
- **Lo que no se reconocía en las planillas reales del 30-nov** (Petty, BOUTI, BLVD, Shopping, Panafruit):
  - «CAJA DE AHORRO» en singular → es la «CAJA DE AHORROS» de la plantilla; «HIPOTECA» también es señal de acreedor.
  - «FINANCIERA EL SOL» es la «CORPORACION EL SOL» de la plantilla: CORPORACION y FINANCIERA no distinguen a un acreedor.
  - Un nombre con **una letra** distinta (PITTY/PITTI, YOMELYS/YOMELIS) se acepta solo si **el monto también coincide** y hay una sola así (`rpPersonaParecida`), y lo dice en una nota. Con dos letras (STEPHANY/STEPHANIE) no: queda pendiente y se corrige el nombre en la plantilla.
- **Una tarjeta por planilla (empresa y quincena), ordenadas por empresa, que se despliegan y recogen por separado** (pedido de Diba, 30-nov-2026, al llegar varias a la vez); arrancan recogidas y el encabezado resume retenciones, salarios, pendientes y lo ya bajado.
- Lo que sale en un archivo queda anotado en la planilla (`pagadas`, por empleado + descripción + monto) y **no se vuelve a incluir**: lo pendiente se puede pagar después, cuando se resuelve, en otro archivo.
- La de **Shopping Center Building** (II nov, 42 empleados, neto 10,978.83) dio 11 líneas de retenciones por 1,010.80 y 30 salarios por 8,157.23; quedaron pendientes 12 salarios sin cuenta en la plantilla de colaboradores, Maickol Valdez (Banistmo) y Marilyn Aviles (Banco General), que no están en la plantilla general.
- La SOLDEMI real dio: Banco Nacional 77.66 (cruzado), Shopping Center 20, Son Import 15, Shopping Market 52.40 (36.55 + 15.85) — 165.06 en 4 líneas —, Banco General 40.48 pendiente por no estar en la plantilla, I.S.R. 10 y dos préstamos internos (10 y 20) sin pagar.

**El décimo tercer mes** (`L.tipo = "decimo"`, `rpValidarDecimo`), pedido de Diba (3-dic-2026). Llega en PDF por el mismo WhatsApp (BOUTI, BLVD, Shopping Market, Shopping Center y Soldemi, tercera partida: 15-ago al 15-dic-2026) y la tarea lo saltaba porque no dice «INFORME DE PLANILLA». Va en `planillas` como una planilla más, con su propia forma: por empleado `{nombre, meses[], total, bruto, ss, neto}` y `totales {total, bruto, ss, neto}`.

- **No cuadra al centavo, y no es un error de lectura**: el Excel trabaja sin redondear, así que lo impreso dice `26.17 − 1.90 = 24.28` y el pie de BOUTI 4,286.43 cuando las filas suman 4,286.45. Cada fila se prueba tres veces —meses = TOTAL, TOTAL/12 = bruto, bruto − S.S. = neto— con un centavo de holgura, y el pie con medio centavo por fila. Un número mal leído rompe al menos una de las tres.
- **Se paga el neto impreso de cada fila**, en el archivo de salarios de Banistmo: descripción `XIII MES DICIEMBRE 2026`, nombre `XIII MES DE BOUTI DIC 3.csv`. Sin deducciones, no hay archivo de retenciones.
- No se confunde con la planilla de la misma empresa y fecha: la huella y el sufijo llevan el tipo. En la PC: `PLANILLAS/<EMPRESA>/2026-12-15 XIII MES <EMPRESA>.pdf`.
- El de **Shopping Center** del 3-dic-2026 vino **sin las columnas S.S. y neto**: no se cargó, falta que lo manden completo.

**Pendientes del módulo 5** (al 1-dic-2026, con las planillas de la II quincena de noviembre):

- **64 salarios sin cuenta** en la plantilla de colaboradores (B/ 13,935.33): BLVD 8, BOUTI 5, Petty 2, Shopping 12, Panafruit 37 (tres planillas). Falta la cuenta de Banistmo o marcarlos «Pago por cheque». Se le mandó a Diba el Excel «cuentas que faltan» para completar.
- **Retenciones (18 líneas, B/ 826.53)**:
  - falta la línea de la persona en **Presta Panamá** (Stephanie Pinzón, Oscar Serrano, Carmen Morales, Rita Camarena, Sherlyne Guevara, Yatzaris Gutiérrez, Yorlena Planes, Genaro González) y en **Ecaseso** (Elvia Arauz ×3, Josefa Aparicio): la cuenta es la que ya está;
  - corregir **STEPHANY → STEPHANIE PINZON** (Banco Nacional);
  - falta la cuenta del préstamo de Roy García (Banco Nacional), Aracellys Gaitán (Caja de Ahorros), Yenifer Muñoz (St. Georges), Maickol Valdez (Banistmo) y Marilyn Aviles (Banco General).
- **Por confirmar con el listado de empleados** (los listados de dic-2025 y dic-2026 traen cédula y correo, **no cuentas**): «Guillermo» de Panafruit es Guillermo Montezuma por la cédula (la transcripción le cortó el apellido) y tiene cuenta; «Argelio Santo» sería el ARGELIO RÍOS de la plantilla. El listado tiene cédulas repetidas entre personas distintas (cinco pares) y un correo compartido: no sirve como llave sin revisar.
- **Pagos a proveedores por Banistmo**: «En preparación».
- **Respaldo**: la corrida del 30-nov respaldó un solo documento y dejó anotado que las planillas nuevas e `internas/COLABORADORES` quedaron sin respaldar. Revisar la siguiente.

**St. Georges no tiene límite de caracteres** en la descripción (Diba, 19-nov-2026): por eso la línea agrupada de STG no se recorta.

### Respaldo en Supabase

Proyecto `mi-asistente-contable` (`viovliwwckbhluqcdnhi`, us-east-1). Esquema `respaldo` **no expuesto** por la API, RLS activado sin políticas y sin permisos para `anon`/`authenticated`: solo se lee desde el panel de Supabase. El aviso «RLS enabled, no policy» del asesor de seguridad es a propósito.

- `respaldo.docs` (la última versión de cada documento de la base de la página), `respaldo.historial` (cada versión que cambió) y `respaldo.corridas`.
- `respaldo.guardar(coleccion, doc_id, version, actualizado, datos)` devuelve `igual`/`nuevo`/`cambiado`; `respaldo.marcar_borrado(coleccion, doc_id)` marca lo que desapareció sin borrarlo.
- Carga inicial el 26-nov-2026: 22 plantillas, 192 pagadas, el cursor de WhatsApp. La diaria la hace la tarea programada (paso 7 de sus instrucciones), la primera corrida desde las 17:00 que no encuentre respaldo de ese día. Necesita el conector de Supabase en la tarea.
- **Los documentos grandes van por trozos** (19-dic-2026): las planillas pesan hasta ~100 KB y la tarea no podía copiarlas en una sola llamada; el 17 y el 18-dic se quedaron 33 sin respaldar (en Supabase había 2 de 41). Migración `respaldo_por_trozos`: tabla `respaldo.trozos` y `respaldo.guardar_trozos(coleccion, doc_id, version, partes, md5)`, que arma el JSON, **comprueba la huella** y recién ahí llama a `respaldo.guardar`; con un trozo de menos o una letra mal copiada no guarda nada. Desde las instrucciones **v15** todo documento va así (el script `armar.py` va dentro de las instrucciones: JSON compacto, trozos de 38,000 caracteres, hasta ~400 KB por corrida). Lo que no entra queda como `pendiente` en `respaldo.corridas` y la próxima corrida del día sigue.
- **Los documentos grandes van además comprimidos** (22-dic-2026): con la v15 cuatro planillas de 70–98 KB (880, 937, 938, 940) se saltaron tres días seguidos, porque la tarea no alcanzaba a copiarlas. Desde las instrucciones **v16**, `armar.py` guarda todo documento de más de 8,000 caracteres como `{"_gz":"<gzip en base64>"}` (las 41 planillas pasan de 394 KB a 121 KB y entran en una corrida; tope 150 KB por corrida). `respaldo.guardar_trozos` no cambió: la huella se toma sobre lo comprimido. Para leer uno: `python3 -I herramientas/abrir-respaldo.py <datos.json>`. Las cuatro se cargaron a mano el 22-dic-2026 con ese mismo formato (41 de 41 en Supabase).
- `historial` entra al respaldo desde el 18-dic-2026 (migración `respaldo_coleccion_historial`, instrucciones v12).
- Las colecciones del módulo 5 (`retenciones`, `retgen`, `internas`, `planillas`) entran al respaldo desde el 30-nov-2026: están en el `check` de `respaldo.docs` (migración `respaldo_colecciones_retenciones`) y en el paso 7 de la tarea. **Una colección nueva en la base de la página hay que sumarla en los dos lados**, o el respaldo la salta sin avisar.
- La tarea tiene los conectores de LetsBot **y** Supabase desde el 30-nov-2026; sin el de Supabase el paso 7 se salta y lo dice en el resumen («SIN CONECTOR SUPABASE»).

## Cómo se comporta cada banco (validado con datos de producción)

Conocimiento del dominio que Diba fue confirmando sobre datos reales. Vive acá para no volver a investigarlo: cada punto costó una sesión de rastreo y está implementado con su prueba en `tests.js`.

### El ciclo del camión (Brinks → St. Georges)

El ACH de Brinks trae **la fecha del retiro en el local**, no la del depósito ni la de la acreditación:

```
Ach De Brinks Panama, S.A. - D08563bsafe 150526 David   →  retiró el 15/05/26
```

El ciclo es **asiento del día X → retiro X+1 → acreditación X+3 o X+4**, consistente en todo el mes. El desfase no es un error. Sin leer esa fecha, todos los ACH son intercambiables mientras el importe cuadre, y uno se va al día equivocado dejando huérfano al que le tocaba (mayo 2026: el asiento del 4-may se llevó el ACH del retiro del 13-may).

- `fechaRetiroBrinks(desc)` lee la fecha del texto · `retiroCompatible()` tolera hasta `ACH_ANTICIPO_MAX = 3` días hábiles de anticipo.

### El efectivo no llega al banco como "DEPOSITO"

Llega de tres formas, y ninguna dice "DEPOSITO":

1. **ACH de Brinks** — el efectivo que recoge el camión.
2. **Línea sin descripción** — St. Georges escribe el encabezado `"Descripción"` como texto de la fila cuando la transacción no trae ninguna. Son siempre importes chicos que acompañan al ACH del mismo día: el **redondeo del depósito** (el 2-mar-2026, el ACH de 2,380.00 vino con un crédito de 4.88). `sinDescripcion()` las reconoce.
3. **Depósito de ventanilla** — ese sí dice "DEPOSITO".

**Un cheque tampoco llega siempre como "DEPOSITO".** El de Farid Salmanzadeh por **1,068.00** entró a St. Georges el 15-jul-2026 como `"Descripción"`, con su asiento `ME-00000001998` del mismo día. Así que la fila sin texto no es solo el redondeo: puede ser cualquier importe. Sin reconocerlo, el mismo movimiento se reportaba **dos veces mal** — el cheque del diario salía como *"pendiente por cambiar"* habiendo clareado, y su crédito del estado quedaba huérfano, así que el Paso 3 lo daba como no registrado en el diario.

`conciliarChequesPaso3` acepta las líneas sin descripción **por encima de `TOPE_REDONDEO`**. Las chicas se quedan afuera a propósito: son el redondeo del efectivo, y metidas ahí le darían a `buscarSubsetSuma` centavos de cualquier fecha con los que armar un importe — el falso positivo del 5.85 de enero.

El efectivo de fin de mes es **Brinks + redondeo**, así que hay que reconocer las tres o no tiene contra qué compensar: el del 27 y 28 de feb de 2026 (282.32 + 2,384.88) viajó siete meses en el resumen por este motivo.

### El redondeo no se toma prestado de otro asiento

El redondeo se deposita el día del **retiro** y el ACH se acredita dos o tres días después, así que **normalmente** cae el día del ACH o antes. Los siete depósitos de efectivo de marzo de 2026:

| Asiento | ACH (retiro) | Redondeo | |
|---|---|---|---|
| 18-mar 309.82 | 305.00 el 20 (19/03) | 4.82 el **20** | mismo día |
| 19-mar 112.26 | 110.00 el 23 (20/03) | 2.26 el **20** | antes |
| 24-mar 377.26 | 375.00 el 26 (25/03) | 2.26 el **25** | antes |
| 26-mar 331.27 | 330.00 el 30 (27/03) | 1.27 el **30** | mismo día |

`combinacionMasCercana` completaba el importe con redondeos de **cualquier** fecha de la ventana, y se llevaba los del asiento siguiente: el 20-mar (166.92) se cuadró con el ACH de 165.00 del 23 más 1.27 y 0.65 del **30**, que son del 26-mar y del 27-mar. Suma exacta y contablemente falsa — y dejó huérfanos al 331.27 y al 145.65, que viajaron en el resumen a abril, mayo y junio.

- `redondeoNoPosteriorAlACH()` lo impide. **No exige mismo día**: eso habría roto el 19-mar y el 24-mar.
- Es el falso positivo del 5.85 de enero otra vez (armar un importe chico juntando centavos de cualquier fecha). El guard de mismo día quedó en `comboMismoDia` y nunca llegó a esta función — al tocar una, revisar la otra.

**El redondeo propio sí puede atrasarse meses**, así que "no posterior al ACH" vale para *elegir* el redondeo del pool, no como ley del banco: el 1.92 del efectivo del 20-mar entró por "Descripción" el **3 de junio**, cuando su ACH de 165.00 había entrado el 23-mar. Por eso el Paso 2 ya no es todo o nada: `achDelCamionConResto()` reconoce el ACH **único** con retiro compatible cuyo resto tenga tamaño de redondeo (tope 20), informa que el camión entró y arrastra **solo el resto** — antes sacaba una diferencia por los 166.92 completos mientras otro paso ya arrastraba el 1.92, o sea dos relatos de la misma plata.

### El efectivo del Paso 0 también es ACH + redondeo en días distintos

`comboMismoDia` no junta líneas de fechas distintas, y su restricción existe por una razón buena: sin ella un importe chico se arma con centavos de cualquier fecha — el falso positivo del 5.85 de enero. Pero el efectivo de un día **es** un ACH más su redondeo, y esas piezas caen en días distintos:

```
31-mar  DEPOSITO BRINKS DEL 31/03/2026  324.32  =  320.00  (ACH del 2-abr, retiro 01/04)
                                                 +    4.32  (redondeo del 1-abr)
```

El redondeo entró el día del **retiro** y el ACH dos días después — el ciclo del camión. El Paso 2 ya sabía todo esto (`redondeoNoPosteriorAlACH`); al Paso 0 no había llegado, así que la partida viajaba desde marzo.

`comboAchConRedondeo()` lo resuelve con cuatro guards: **un solo** ACH con retiro compatible, el redondeo **no posterior** a su ACH, suma **exacta**, y solución **única** tanto entre los redondeos como entre los ACH.

Un detalle que costó un test mal hecho: para probar la ambigüedad entre dos ACH, **los dos restos** tienen que ser de tamaño de redondeo (≤ `TOPE_REDONDEO`). Con un resto mayor, ese ACH no tiene con qué completarse y no hay ambigüedad que probar.

### Las líneas del efectivo no las toca el cotejo general

El cotejo general del Paso 2 (depósitos, cheques, tarjetas) y la sección de efectivo comparten el pool de créditos, y el general corre primero. Una línea menos al arrancar le hace armar otra combinación, y arrastra: en junio de 2026, quitarle **una** línea de 1.92 le hizo llevarse los **siete** ACH de Brinks y redondeos de principio de mes, y el efectivo del 1, 2, 3 y 6 de junio salió como **cuatro diferencias falsas** teniendo su plata completa en el banco.

- `reservadoParaEfectivo()` esconde del cotejo general los **ACH de Brinks**: son efectivo del camión por definición, así que ni un cheque ni una tarjeta pueden tomarlos. El Paso 3 ya lo separa así (`esEfectivoConNombre` lo deja fuera de su pasada 4, *"si no, un Brinks de 38.17 se comería la remisión de tarjeta de 38.17 del mismo día"*).
- **El redondeo NO se reserva**, y es a propósito: reservarlo le quita al cotejo general líneas que usa para armar los acumulados de fin de mes, y el Yappy de 4,198.23 de mayo dejaba de cuadrar (5 rojas en el Paso 3).
- Los objetos del pool se comparten, así que `usado` sigue siendo global: la reserva esconde, no duplica.

Con los ACH reservados, el resto de un redondeo puede recibir **ventana larga** (150 días hábiles) sin costo: el 1.92 del 20-mar compensa el 3-jun y junio se mantiene en cero rojas. Esa ventana la da el **motivo** que el resumen conserva salto a salto, no el importe — si se re-rotula como una pendiente cualquiera, vuelve a los 15 días y nunca llega.

### El ACH puede venir consolidado

Brinks recoge el efectivo de Caja General **junto con plata que no pasa por Caja General** —la caja menuda que los dueños prestan, registrada solo en el diario del banco (`PDN-…`)— y el banco acredita todo en una línea:

```
18-may  6,215.00  Ach De Brinks ... 150526   =   215.00  (ME-00000001945, efectivo del 14-may)
                                              + 6,000.00  (PDN-000000057, préstamo interno)
```

Y el asiento del día puede estar **partido** entre camión y ventanilla, que el banco acredita por separado: los 218.94 del 14-may son 215.00 dentro del ACH + 3.94 de ventanilla como línea suelta.

Se acepta solo si el resto del ACH está **explicado** por débitos del diario del banco sin comprobante `ME-` (los que no vienen de Caja General). Un resto sin explicar no alcanza: cualquier depósito grande se tragaría cualquier efectivo chico.

### El tránsito tiene tres movimientos, no dos

Una partida en tránsito lleva **tres** asientos, y el tercero solo corresponde si el segundo se hizo:

| Cuándo | Asiento |
|---|---|
| Al depositar | Débito Banco / Crédito Caja General |
| Al cerrar el mes (**reingreso**) | Débito Caja General / Crédito Banco |
| Cuando el banco compensa (**descargo**) | Débito Banco / Crédito Caja General |

El reingreso es del mes anterior y el navegador del mes no lo trae, así que `corregirAcreditadasReingresadas` lo **deduce** de que la apertura coincida con el total del resumen. La coincidencia no distingue "reingresó" de "hay otra cosa dentro por el mismo importe": en febrero de 2026 dio por reingresadas 13 partidas y solo dos lo estaban. **Las deducidas van marcadas «por confirmar» y el asiento advierte que hay que verificar el navegador del mes anterior antes de registrar** — sin reingreso, el descargo duplica el débito al banco.

### Una partida en tránsito puede quedar partida entre dos meses

El banco acredita un medio de pago en un mes y el otro en el siguiente, así que ningún mes tiene las dos piezas:

```
27-may   DEPOSITO BRINKS DEL 27/5/2026   76.50   =   1.50  (estado de mayo, 30-may, línea sin descripción)
                                                 +  75.00  (estado de junio, 2-jun, ACH retiro 010626)
```

El pool de compensación del Paso 0 son **solo los créditos del estado del mes que se corre**, y se exige suma exacta: en mayo faltaban los 75.00 y en junio falta el 1.50, así que la partida viaja entera mes tras mes y su plata se le vuelve a pedir al banco.

- `consumirTransitoPrevio` tiene un **Paso C** que descarga las partes que sí compensaron y arrastra solo el resto — pero sigue el **desglose que declara el asiento**, parte por parte, con suma exacta y combinación única.
- **Sin desglose no se parte nada.** El corte no se puede deducir del banco: mayo de 2026 tenía 24 líneas de redondeo libres en St. Georges y **dos** de 1.50, así que cualquier resto chico se "explicaría" de varias formas. El 76.50 necesita que el corte lo declare el asiento (columna `Desglose` del resumen).
- Cuando queda **un solo** ACH de Brinks que podría ser la parte gruesa, el hallazgo **propone** el desglose a anotar y nombra la fecha de retiro. Solo informa: no consume la línea ni mueve plata.
- La sugerencia **no exige** `retiroCompatible`, y es a propósito: el efectivo del 27-may se retiró el 1-jun, cinco días hábiles después, porque el camión no pasa todos los días al cerrar el mes. Ese margen no se puede aflojar para *compensar* —hace intercambiables los ACH, que es lo que `ACH_ANTICIPO_MAX` evita—, pero sugerir no compensa, así que el texto advierte cuando el retiro cae fuera del ciclo X+1 y lo confirma quien concilia.

### El cobro a un tercero se registra después de que el banco lo acredita

El Paso 3 filtra por **sentido**: `"adelante"` descarta créditos anteriores al asiento (*"el banco no acredita antes del depósito"*) y `"atras"` descarta asientos posteriores al crédito. El supuesto vale para un depósito propio —nadie deposita antes de registrarlo— pero **no** para un cobro que llega por iniciativa de quien paga: el banco acredita cuando el tercero transfiere y contabilidad lo registra cuando se entera.

```
21-jul  232.15  Pago De Cxc Y Cxp De Tejar A Petty      (estado de cuenta)
22-jul  232.15  TEJAR, S.A - Pago:RCP00248 CASH         (diario, digitado el 23)
```

Salía como *"no aparece registrado en el diario"* teniendo su asiento exacto a **un día**. La prueba por contraste está en el mismo mes: el de **2,000.00** de Tejar sí cuadraba, porque su `RCP00252` es del mismo día — la única diferencia era la fecha.

- El discriminante es la **referencia**, no el texto: el navegador del banco usa `ME-` (MAN-ENTRY) para los asientos de caja, `PAY` (AP-PAY) para los pagos y **`RCP` (AR-PAY) para los recibos de cobro**. Solo esos reciben la excusa del sentido.
- La pasada 2b exige **1:1 por el importe exacto** (nunca una combinación, que es lo que armaría un falso positivo) y **candidato único**: con dos recibos del mismo importe en la ventana no se adivina cuál.

**Lo mismo vale para un ajuste que mueve el banco por su cuenta**, y ahí la referencia no sirve de discriminante porque el asiento es un `ME-`: el `Ajuste De Ret. Itbms Julio` de **0.42** lo acreditó St. Georges el 10-ago-2026 y su asiento `ME-00000002041` es del **31** — se digita al cerrar el mes, cuando se nota. Salía dos veces: el asiento como pendiente que viaja al mes siguiente y el crédito como no registrado.

- `esAjusteDeBanco()` lee la señal del **texto**, y la exige en los **dos lados**: `AJUSTE`/`REVERSO`/`REV.` junto con `RETENCION`/`RET.`/`COMISION`/`ITBMS`. Eso es lo que protege, no la ventana — que es larga a propósito (`VENT_AJUSTE = 45` días hábiles) porque el asiento llega al cierre.
- Los demás guards son los de la 2b: 1:1 por el importe exacto y candidato único.
**La reversa de un cargo que el banco duplicó y corrigió solo** no tiene asiento ni le corresponde tenerlo. El 24-ago-2026 St. Georges cobró `Retencion Clave 22-08` **dos veces** y acreditó la reversa:

```
24-ago  Retencion Clave 22-08 16005605      débito  13.02
24-ago  Retencion Clave 22-08 16005605      débito  13.02   ← cobrada dos veces
24-ago  Rev. Retencion Clave 22-08 160      crédito 13.02   ← y revertida una
```

Neto: **un** cargo, que es lo que el diario registra. No es una diferencia, es ruido del banco — pero no se silencia: `cargoDuplicadoDelEstado()` lo reconoce y el Paso 3 lo reporta como **informativo**, con la exclusión explícita.

- Lo que la convierte en reversa no es el texto solo —cualquier crédito podría decir *"Rev."*— sino que el **duplicado exista**: se exigen, el **mismo día** y por el **mismo importe exacto**, **dos o más** débitos del estado con el texto del crédito sin el `Rev.`. Con un solo cargo no hay nada duplicado y la reversa es plata que vuelve: **esa sí es una diferencia** y tiene que salir.
- El estado **corta la descripción a unos 30 caracteres** y el `Rev.` se come cinco, así que los textos no son iguales (`...22-08 160` contra `...22-08 16005605`): se compara por **prefijo**, con un mínimo de 12 caracteres para que identifique el cargo de verdad.
- Costó una iteración: `f` en el bucle de `faltanEnDiario` es un objeto del **pool**, que lleva `.monto` y **no** `.credito`. Mirando solo `.credito` la regla no disparaba nunca desde el paso, aunque la función aislada funcionara.

### Con importes iguales se empareja el más cercano en fecha

`buscarCombinacion` tomaba el **primer** candidato del array que coincidía en importe. Con varios importes iguales en la ventana eso empareja **en cascada** y deja uno huérfano. Los cuatro préstamos de Topy de julio de 2026 cuadran uno a uno:

| Estado de cuenta | Diario |
|---|---|
| 3-jul 1,000 | 3-jul `RCP00251` 1,000 |
| 16-jul 2,000 | 15-jul `RCP00245` 2,000 |
| 22-jul 2,000 | 22-jul `RCP00249` 2,000 |
| 30-jul 2,000 | 29-jul `RCP00250` 2,000 |

Pero el recibo del 15 se llevó el crédito del **22**, el del 22 el del **30**, y el crédito del 16 salió como *"no aparece registrado en el diario"* con su recibo exacto a **un día**.

- Es el mismo problema del ACH del retiro del 13-may: importes intercambiables y uno se va al día equivocado. `combinacionMasCercana` ya elegía por distancia mínima; ese criterio **nunca había llegado** a `buscarCombinacion`.
- La cercanía decide **entre** candidatos del mismo importe; no afloja la ventana ni el sentido.

### La devolución de un depósito mal enviado la declara el banco

Un depósito enviado a la cuenta equivocada puede tardar **meses** en volver, y mientras tanto la partida viaja en el resumen. El 27-may-2026 St. Georges devolvió **11.70 en una sola línea** (`"Blvd A Petty Dev De Dep Mal Enviado"`) que son **dos partidas de 5.85**: la del 27-may y la del **6-dic-2025**, a 172 días hábiles — once veces la ventana del tránsito.

- La señal se lee del **banco**, no del asiento: uno dice *"REE DEPOSITO DE BLVD ENVIADO POR ERROR"* pero el otro dice solo *"deposito en transito"*. `esDevolucionEstado()` la reconoce y el Paso B usa `VENT_DEVOLUCION` (250 días hábiles).
- A cambio se exige **solución única**: con una ventana de un año, varias partidas chicas armarían el importe de muchas maneras.

**Esto no cierra el caso de mayo de 2026**, y conviene saber por qué: la partida del 27-may **nace en el propio mes** (la genera el Paso 2) y el Paso 0 solo recibe la de diciembre, así que las dos piezas nunca coinciden en un mismo mes — y en junio, cuando el resumen ya trae las dos, el crédito de 11.70 quedó en el estado de mayo. Es el mismo patrón del 76.50: **hay partidas que solo se cierran a mano**, descargándolas del resumen.

### La devolución se puede mandar mal dos veces, y una rebota

Un depósito que llega por error a la cuenta de Petty se devuelve a su dueño, y **la devolución puede salir mal otra vez**. St. Georges, 184.26:

```
12-ago  crédito 184.26  "Descripción"                             entró plata de SHOPPING MARKET
11-ago  ME-00000002022  "DEP ENVIADO POR ERROR A PETTY SHOP…"     Petty la registra
04-sep  débito  184.26  "Dev Petty A Market Ref Dep Mal Env"
05-sep  débito  184.26  "Petty A Mark Ref Dep Mal Enviado"        mandada dos veces
05-sep  crédito 184.26  "Dec De Ah Mal Enviado Graphic A Pett"    una rebota
05-sep  PAY0004549      SHOPPING MARKET  crédito 184.26           el diario, UNA sola vez
```

Banco: −184.26 −184.26 +184.26 = **−184.26**. Diario: **−184.26**. Cuadra — **el asiento está bien** y no hay nada que corregir en el sistema. El crédito del rebote salía como *"no aparece registrado en el diario contable"*.

Es la misma **forma** que la reversa duplicada de agosto (dos débitos, un crédito, un asiento) pero **no el mismo caso**: ahí el banco cobra un cargo **propio** dos veces y el texto del crédito es el del débito con un `Rev.` delante. Acá el texto es otro —otro redactado, otra dirección, otros nombres— y los débitos **no son del mismo día**, así que aflojar `cargoDuplicadoDelEstado` le abriría la puerta a cualquier crédito con un débito igual cerca. Va como regla aparte, `devolucionReenviadaDelEstado()`.

- Lo que la protege es lo mismo de allá: que el **duplicado exista**. Se exigen **dos o más** débitos del estado por el **importe exacto** y con la misma señal de depósito mal enviado, dentro de `VENT_DEVOLUCION_REENVIO` (5 días hábiles; el caso real es 1).
- Con **un solo** débito el crédito es plata que vuelve de verdad: **esa sí es una diferencia** y tiene que salir. Es el 11.70 del 27-may de arriba, que sigue rojo.
- **La descripción viene cortada y eso decidía la regla.** El estado corta a unos 30 caracteres: el débito del 4-sep queda en `"…Ref Dep Mal Env"` y el del 5-sep alcanza a decir `"Mal Enviado"`. `esDevolucionEstado` buscaba la frase entera, así que reconocía **uno solo** de los dos y el guard de "dos o más" no disparaba nunca. Ahora busca `MAL ENV`. Es el mismo problema del `Rev.` que se comía cinco caracteres en la reversa de agosto — **al tocar una, revisar la otra**.

### El navegador declara el desglose debajo del movimiento

Caja General agrupa en **una** línea lo que el diario del banco trae separado, y el rótulo de esa línea es el de la **primera parte**, no el del total. El `ME-00000002070` del 30-sep-2026:

```
DEPOSITO POR TARJETA CLAVE BANISTMO DEL 30/9/2026   crédito 676.70
  258.25                                             ← la CLAVE
  DEPOSITO POR TARJETA VISA BANISTMO DEL 30/9/2026   ← rótulo de la parte siguiente
  418.45                                             ← la VISA
```

El mismo comprobante trae el patrón en el efectivo: `BRINKS 152.04` = `150.00` + `DEPOSITO DEL 29/9/2026` `2.04`.

`parseDiario` las descartaba (`if(!iso) continue; // fila secundaria (glosa de detalle)`), así que `partes` quedaba en `[{CLAVE, 676.70}]`. `yaCubiertoEnTransito` podía descontar la parte CLAVE del Paso 3 (258.25) pero la VISA de 418.45 no encontraba parte de su método, caía a `buscarSubsetSuma`, no cuadraba contra el 676.70 y **entraba al resumen**: 418.45 contados dos veces. Que se salvara el 258.25 fue **suerte del rótulo** — con el encabezado al revés se duplicaba el otro.

- `partesDeSubLineas()` las lee. Dos guards: la suma tiene que dar **exacto** el importe del movimiento, y tiene que haber **dos partes o más** (con una sola no se gana nada sobre lo que ya se deduce del encabezado).
- Número o texto se decide **antes** de llamar a `money()`: un rótulo pasado por `money()` quedaría registrado como celda ilegible y el paso reportaría un problema de lectura que no existe.
- El desglose **declarado** gana sobre el deducido de los débitos (`partes: x.partesSub || x._partesReingreso`): el 676.70 tiene un solo débito, rotulado CLAVE.

**El desglose cruza de mes por la columna `Desglose` del resumen**, y ahí hace trabajo de verdad: el `1,057.48` del 31-jul-2026 resultó ser `CLAVE 548.73 + VISA 508.75`, y con el corte declarado el Paso C del Paso 0 descargó la CLAVE (el banco la acreditó el 3-ago) y arrastró solo el resto.

### El espejo: el redondeo entró y el camión no

`achDelCamionConResto` cubre el caso en que el ACH ya compensó y falta el redondeo (el 1.92 del 20-mar-2026). Al revés pasa igual de seguido y no había nada que lo reconociera: el redondeo se deposita el día del **retiro** y el ACH se acredita dos o tres días después, así que **a fin de mes el redondeo entra y el ACH se va al mes siguiente**.

```
Caja General  29-sep  DEPOSITO BRINKS DEL 29/9/2026  338.12 = 335.00 + 3.12   (sub-líneas)
Estado STG    30-sep  "Descripción"                  crédito  3.12   ← el redondeo YA entró
Estado STG            el ACH de 335.00 no está: se acreditó el 1-oct
```

La partida viajaba por los **338.12 completos**, así que en octubre iba a buscar 338.12 y encontrar 335.00 — no cuadra, y vuelve a viajar.

`redondeoDelCamionSinACH()` se apoya en el desglose **declarado**, no en adivinar el corte: exactamente dos partes, una de tamaño de redondeo y la otra no, y **una sola** línea sin descripción libre que coincida con la chica por el importe exacto. Corre **después** del cotejo normal y de `achDelCamionConResto`, así que llegar ahí ya significa que ni el total ni el ACH-con-resto cuadraron.

**Cerró el 76.50 del 27-may** que estaba documentado arriba como "solo se cierra a mano": con el 1.50 descargado en mayo, los 75.00 compensaron solos en junio.

### El cotejo general se lleva los redondeos si nadie los aparta

`reservadoParaEfectivo` esconde del cotejo general los ACH de Brinks pero **no** los redondeos, y eso es a propósito (reservarlos todos rompía el Yappy de 4,198.23 de mayo). Pero sin ninguna reserva el general se los lleva igual.

Agosto de 2026 lo mostró al partirse el `1,057.48`: el cotejo general se llevó los **catorce** redondeos del mes y el efectivo de catorce días salió como *"el camión entró, falta el redondeo"* **con su plata completa en el banco** — `0.06, 0.53, 0.67, 0.72, 0.75, 1.62, 1.90, 2.09, 2.55, 2.85, 2.92, 3.57, 10.50` y el de `153.48`. Se verificaron los catorce, uno por uno, en el estado de STG. El resumen pasaba de **18 partidas a 32**.

El medio es reservar **solo el redondeo que una línea de efectivo puede nombrar**: el resto exacto entre su importe y **un** ACH con retiro compatible, y **una sola** línea sin descripción que lo cubra. Lo que no se puede probar no se reserva, así que el general conserva las líneas sueltas con las que arma los acumulados de fin de mes.

- `marcarRedondeosDelEfectivo()` lo hace, con el mismo par (ACH único + resto de tamaño de redondeo) que usa `achDelCamionConResto` — pero acá solo sirve para **apartar** la línea, no para compensar.
- Marca los objetos del pool, que son compartidos: apartar no duplica.
- **Al tocar `reservadoParaEfectivo`, revisar esta**: son las dos mitades de la misma decisión.

### No todo pendiente es un depósito que falta

El asiento de venta puede estar **digitado por más de lo que se cobró**, y entonces el pendiente no tiene contrapartida en ningún banco: esa plata nunca existió. El `ME-00000001915` del 11-abr-2026:

| Línea | Monto |
|---|---|
| Débito `REPORTE DE VENTA DEL 11/04/2026` | **2,111.02** |
| Crédito `DEPOSITO BRINKS` (330.00 + 2.10) | 332.10 |
| Crédito `DEPOSITO DE BANISTMO CK` | 164.08 |
| Crédito `VISA + CLAVE BANISTMO` (982.09 + 568.67) | 1,550.76 |
| **Diferencia** | **64.08** |

El informe de cajeras de ese día declara **2,046.94**, exacto a los créditos. El `2,111.02` no aparece en ningún otro documento —ni en el reporte, ni en el estado de Banistmo, ni en el navegador del banco, ni en las retenciones VISA—, así que el outlier es el asiento. La partida viajó de abril a julio diciendo *"aún NO compensó este mes"* todos los meses, mandando a buscar al banco algo que no existe.

- `diferenciaDeDigitacion()` lo reconoce: `ventaReportadaDia()` suma todos los métodos del informe de ese día (los de banco más el efectivo, que `parseReporteConsolidado` devuelve aparte en `.efectivo`) y se exige que `débito − venta declarada` **coincida con el pendiente**, dentro de los centavos del faltante/sobrante. Si no coincide, hay dos cosas distintas pasando el mismo día y rotularlo como error de digitación mandaría a corregir un asiento que está bien.
- **La partida igual viaja al resumen**: el débito está posteado y el saldo de Caja General lo tiene dentro. Lo que cambia es el rótulo, no el arrastre.
- **El Paso 1 no lo ve** porque cotea por banco/día y el débito de venta es una línea sola sin banco en el texto. El hallazgo que se lee cada mes lo emite el **Paso 0**, leyendo el resumen — así que la marca tiene que cruzar de un mes al siguiente por la columna **Motivo** (`digitado`, igual que `restoRedondeo`). Al tocar una, revisar la otra.
- El banco que muestra es **deducido** (`bancoDelEfectivo`), no real: ningún banco lo debe. Acá dio STG cuando todos los depósitos del 11-abr son Banistmo.

### Un asiento ya emparejado no se cobra dos veces

La **pasada 1** de `conciliarBancoEstado` era la única sin el guard `if(d.usado) return`, así que un asiento que las pasadas 0 (efectivo del día consolidado) o 0b (acumulado del período) ya habían cuadrado **volvía a buscar match** y se robaba líneas del estado que le tocaban a otro.

Agosto de 2026:

```
pasada 0:  05-ago  DEPOSITO BRINKS 90.00   ↔  07-ago  ACH Brinks 90.00 (retiro 06/08)   ✓ correcto
pasada 1:  05-ago  DEPOSITO BRINKS 90.00   ↔  12-ago  20.01 + 19.98 + 50.00 = 89.99     ✗ otra vez
```

89.99 está a **un centavo** de 90.00, justo dentro de la tolerancia. Con esas dos piezas consumidas, el `DEP DE FALTANTES` de **46.10** del 11-ago —que el banco acreditó partido en `6.11 + 20.01 + 19.98` el 12— se quedaba sin nada, y la misma plata salía **dos veces mal**: el asiento como *"pendiente por compensar en banco"* teniendo su crédito, y el 6.11 como *"no aparece registrado en el diario"*.

- El diario incluso declara el desglose en sus sub-líneas (`7/5 6.11`, `4/4 20.01`, `4/5 19.98`), pero no hacía falta leerlo: con el guard, `buscarSubsetSuma` arma la combinación correcta sola.
- Es el falso positivo de siempre —un importe armado con lo primero que sume— pero del lado del **asiento**, no de las líneas. Las otras pasadas (2, 2b, 2c, 3) ya traían el guard.

### Un lote de cheques se acredita cheque por cheque, en días distintos

Los cheques del día se depositan **juntos** en un solo asiento y el banco los acredita **uno por uno**: cada cheque clarea cuando clarea.

```
31-jul   DEPOSITO POR CK BANISTMO DEL 31/7/2026  506.99  (ME-00000002012)
                                                 =  247.66  (3-ago)
                                                 +  259.33  (11-ago)
```

Seis días hábiles entre las dos piezas. `comboMismoDia` no las junta —exige mismo día— y `comboAchConRedondeo`, que es la excepción que ya existe para días distintos, solo corre para el efectivo. Así que la partida viajaba mes tras mes **inflando el resumen en 506.99 con su plata completa en el banco**.

El **Paso A2** ya sabe de cheques repartidos en varios depósitos (el caso de febrero de arriba), pero exige el **desglose declarado**: esta partida es toda cheque, no mixta, así que no hay desglose que declarar.

La restricción de mismo día de `comboMismoDia` existe por una razón buena —sin ella un importe chico se arma con céntimos de cualquier fecha, el falso positivo del 5.85 de enero—, así que aflojarla pide guards que la reemplacen. `comboLoteDeCheques()`:

- Solo para partidas de **cheques** (`esChequeTransito`): un lote de cheques es lo que el banco acredita pieza por pieza. Una tarjeta no.
- Solo líneas que el estado llama **DEPOSITO**. Eso saca de juego los redondeos y las líneas sin descripción, que son justamente los céntimos con los que se armó el 5.85.
- Suma **exacta** y solución **única** entre los depósitos libres de la ventana. Con dos formas de llegar al total se deja pendiente.
- Entre `minN` y tres líneas. El Paso 0 pide **2** porque su 1:1 ya corrió con la misma ventana; el Paso 2 pide **1** (ver abajo).

En agosto de 2026 había **cuatro** depósitos libres en Banistmo (247.66, 179.62, 259.33, 139.59) y **una sola** forma de armar 506.99.

**La misma regla hacía falta en el Paso 2**, porque tres pasos tenían **tres ventanas** para lo mismo:

| Paso | Ventana para un cheque |
|---|---|
| Paso 0 (`ventanaTransito`) | 90 |
| Paso 2 | **7** — la ventana general |
| Paso 3 (`conciliarChequesPaso3`) | 366 |

Julio de 2026 lo mostró: el cheque de **112.13** del 1-jul entró el **22** (14 días hábiles) y el de **558.08** del 4-jul entró como `336.59 + 44.69` el **17** más `176.80` el **22** (12 y 17 días). Los dos quedaban *"pendiente por cambiar"* en el Paso 2 y el Paso 3 —con su ventana larga— los cuadraba: **670.21 viajaban al resumen teniendo su plata completa en el banco**. Dos relatos de la misma plata.

- El Paso 2 reusa `comboLoteDeCheques` con `minN = 1`, porque su 1:1 ya corrió con la ventana **corta**, y con `VENTANA_CHEQUE_BANCO = 366` — el mismo número del Paso 3, que en la práctica significa "dentro del mes".
- Va **antes** de buscar en otros bancos: si clareó en el suyo con rezago, no hay nada que buscar.
- Se reporta como **informativo** con el motivo *"el cheque clareó con rezago"*, nombrando los depósitos y sus fechas — igual que `acreditadoEnRango`.
- Las otras **nueve** pendientes de julio siguen pendientes: esos cheques sí están sin cambiar, y el Paso 3 también las deja así.

### Un cheque en circulación puede volver como reembolso, no como depósito

Un cheque recibido puede **no cambiarse nunca** y que quien lo giró devuelva la plata por **transferencia** meses después:

```
19-mar   Cheque (detalle individual)  500.00   ← queda en circulación
06-ago   CR TRANSFERENCIA ENTRE CUENTAS PROPIAS//PRP BOUTI A PETTY   crédito 500.00
```

**Dos cosas lo bloqueaban, y la ventana era la menos importante:**

- **El pool.** `poolDe()` manda un cheque pendiente a `poolDep`, que son **solo los créditos cuyo texto dice "DEPOSITO"** (`esDepositoEstado`). Un reembolso por transferencia no lo dice, así que la línea **no estaba en el pool** y el cheque no la veía nunca. Medido: subir la ventana del cheque de 90 a 250 **tampoco** lo resolvía.
- **La ventana.** 90 días para un cheque contra **140** reales. Y ojo: `distanciaBancaria` **cae a días calendario** cuando la fecha queda fuera del calendario bancario del mes que se corre (`CAL_BANCARIO` solo cubre ese mes), así que para una partida vieja la ventana es de calendario, no hábil.

Es el mismo patrón que ya está arriba —*"un cheque tampoco llega siempre como DEPOSITO"*— pero esa lección había quedado solo en `conciliarChequesPaso3`; **al Paso 0 no había llegado**.

El **Paso B2** cruza el límite del pool a propósito, así que lo que protege son los guards:

- La partida tiene que ser un **cheque** (`esChequeTransito`): son las que quedan en circulación meses.
- El crédito tiene que declararse reembolso (`esReembolsoEstado`: `REEMBOLSO`/`REINTEGRO`/`DEVOLUCION`/`TRANSFERENCIA ENTRE CUENTAS`), o sea decir que **no es un depósito normal**.
- **1:1 por el importe exacto**, nunca una combinación.
- **Candidato único por los dos lados**: un solo crédito de ese importe y un solo cheque pendiente de ese importe. Con dos de cualquiera se deja como diferencia — con una ventana de un año, elegir sería adivinar.
- El hallazgo lo **dice**: el cheque nunca se cambió, así que hay que **darlo de baja** en el sistema en vez de seguir esperando que claree. No es lo mismo que un cheque cobrado.

`esChequeTransito()` quedó como **única** definición de "esto es un cheque en tránsito", usada por `ventanaTransito` y por el Paso B2: con dos copias del mismo regex, tocar una y olvidar la otra ya costó caro antes.

### El banco del efectivo se vota, y la ventanilla puede ir a otro

`efDec.banco` sale de un conteo de **votos**: los ACH de Brinks del mes más las partidas de efectivo del resumen anterior. Eso vota siempre al banco del **camión** —St. Georges—, pero la **ventanilla** puede ir a otro banco.

```
Reporte 28-mar       Ventanilla                       189.31   (no hubo Brink)
Caja General         DEPOSITO DEL 28/03/2026           31.40   (ME-00000001904)
                                                      ──────
pendiente                                             157.91   ← la partida, con banco STG
```
```
Estado BANCO GENERAL  28-mar   DEPOSITO               157.94   ✓
```

Los **0.03** son el `FALTANTE DEL 28/03/2026`, cuyo crédito está en el mismo comprobante: al banco entraron 31.40 + 157.94 = 189.34, o sea la ventanilla más el faltante. Por eso el depósito no coincide al céntimo con el pendiente y se admite el margen `TOL_CENTAVOS_DIA = 0.15`, el mismo que usa `metodoDelPendiente`.

`depositoDelEfectivo()` lo identifica **por importe**, con un guard de unicidad global: **un** solo banco con **un** solo `DEPOSITO` libre que encaje. El hallazgo pasa a decir dónde está la plata y **qué asiento falta** (`Débito Banco General / Crédito Caja General`).

**El banco de la partida NO se cambia, y eso se midió.** Puesta en Banco General, la partida llega al Paso 0 de julio y se come **tres** créditos de Yappy de ese banco que suman **157.91 exacto** (`8.16 + 114.75 + 35.00`) y les tocaban a los depósitos del 3, 20 y 22 de julio, que salían huérfanos. Suma exacta y contablemente falsa — el falso positivo de siempre. Y no hay nada que ganar: la línea que la compensa está en el estado de **marzo** y ningún mes posterior lo trae.

- La partida **sigue en tránsito**: Caja General no la acreditó, así que esos pesos siguen dentro de la cuenta. Lo que falta no es que el banco compense, es el **asiento**.
- El texto avisa de la discrepancia: *"en el resumen va como STG, que es donde compensa el efectivo del mes, pero esta plata está en Banco General… se cierra con el asiento, no esperando al banco"*.
- Al Paso 1 se le pasan los estados de cuenta **solo** para esto. El Paso 1 no concilia contra el banco: eso es del Paso 2.

### El informe de retenciones fecha la VISA el día que VISA la procesa

`ventasSinDeposito` descuenta la VISA de St. Georges con `visaDia[c.fecha]`, que sale del informe de retenciones y se busca **el mismo día** del asiento. Pero el informe fecha la venta el día en que **VISA la procesa**, que puede ser el siguiente:

```
Caja General      10-mar   ME-00000001885   venta 1,234.47 − créditos 1,024.35 = 210.12
Reporte cajera    10-mar   VISA STG                                              210.15
Informe VISA      11-mar   "03/11/2026"  Sub total fecha: bruto                  210.15   ← un día después
```

Con `visaDia["2026-03-10"]` vacío, los 210.12 salían como *"la venta entró a Caja General y no salió por ningún depósito"*. La partida viajó de **marzo a agosto** y le restaba 210.12 al cuadre de apertura de cada mes: al sacarla, el de agosto pasó de **324.12 a 114.00**.

**Las fechas se leen bien** — el informe usa `MM/DD/YYYY` y la app lo lee como `2026-03-11`; no hay bug de formato. Lo que había que aceptar es que el crédito de la VISA de STG llega en el **acumulado de fin de mes**, con informe o sin él:

- No se parchea la fecha. Si el reporte de cajeras declara que ese pendiente **es** la VISA de St. Georges, el crédito llega a fin de mes por definición. El guard es el de `metodoDelPendiente`: **un solo** método del día que coincida con el pendiente.
- La excusa es **solo** de la VISA de STG. La VISA de Banistmo y la CLAVE de STG siguen siendo depósitos que faltan: el acumulado de fin de mes es de la VISA de St. Georges.
- Si la VISA no llegara de verdad, no se silencia: el **Paso 2** cotea el acumulado de fin de mes contra las remisiones del estado y el **Paso 4** valida las retenciones.
- Los **0.03** entre 210.15 y 210.12 son los centavos del faltante/sobrante del día, el mismo patrón del 157.91 de arriba.

### La VISA se acredita NETA, y el reingresado puede compensar en su propio mes

Un `reingresado en el mismo comprobante` no se comparaba contra el estado, porque *"el banco lo acredita el mes siguiente"*. Para la CLAVE es cierto; para la VISA **no**. El `ME-00000001986` del 30-jun-2026:

```
Caja General  30-jun  "DEPOSITO POR TARJETA VISA STG"   280.21 = VISA 91.26 + CLAVE 188.95
Informe VISA  30-jun  bruto 91.26 − retenciones 4.47  =  neto 86.79
Estado STG    30-jun  "Remisión V/Mc … Liq. No. 3914827"  crédito  86.79   ← la VISA, NETA, el mismo día
Estado STG    01-jul  "Remision Clave"                    crédito 188.95   ← la CLAVE, el mes siguiente
```

El 280.21 viajaba entero, en julio el Paso 0 descargaba la CLAVE y los **91.26 quedaban pendientes para siempre**: su crédito vivía en el estado de **junio** y ningún mes posterior lo trae. En agosto, septiembre y octubre seguía pidiéndole al banco plata que ya había pagado.

`parteReingresoCompensada()` lo cierra, y lo que lo hace seguro es que no se adivina nada — el informe declara el bruto y su neto, y el estado tiene **una sola** remisión libre de ese neto:

- La parte tiene que decir su **método** (VISA o CLAVE) y la línea tiene que ser la remisión **de ese método**.
- Para la VISA el objetivo es el **neto**, y solo cuando el informe trae **una** entrada de ese bruto exacto. Sin informe, o con dos entradas del mismo bruto, se busca por el bruto como siempre.
- **1:1 por el importe exacto** y candidata **única**.
- La línea no puede ser **anterior** al asiento.

**El desglose de una sola parte también se escribe y se lee**, y eso no es cosmética: cuando una parte ya compensó, lo que viaja es el **resto**, y su método puede no ser el del concepto. El 280.21 se llama *"DEPOSITO POR TARJETA VISA STG"* y lo que queda es la **CLAVE** de 188.95 — `poolDe()` la buscaba entre las remisiones de la VISA, donde nunca iba a aparecer. Ahora el desglose declarado elige el pool (`desgloseTexto` y `leerDesglose` aceptan una sola parte; la suma exacta sigue siendo el guard). Con el pool correcto, la CLAVE compensó sola en julio y la partida del 30-jun quedó **cerrada por completo**.

Tres consolidados cayeron con la misma regla: el `280.21` del 30-jun, el `1,057.48` del 31-jul (VISA 508.75 neta en julio, CLAVE 548.73 el 3-ago → cerrada) y el `397.00` del 31-ago (VISA 227.11 neta, queda la CLAVE de 169.89).

### El acumulado del mes lo cuentan los dos pasos, o lo cuentan dos veces

Un asiento que declara un **rango** lo acredita el banco en decenas de depósitos diarios. El Paso 2 ya lo reconocía (`acreditadoEnRango`), pero esa decisión **no cruzaba al Paso 3**, que cotea el diario del **banco** contra el estado. Enero de 2026 de BOUTI:

```
Caja General       31-ene  ME-00000001877  "DEPOSITOS POR YAPPY DEL 1 AL 31 DE ENERO"  27,648.46
Diario Banco Gral  31-ene  ME-00000001877  un solo débito                              27,648.46
Estado Banco Gral   1 al 31  169 depósitos                                             27,648.46   ← exacto
```

El Paso 2 decía *"ya está completo en el estado de cuenta"* y el Paso 3, en el mismo mes, sacaba **160 huérfanos por 25,997.96** más el asiento como pendiente. La misma plata, dos relatos, y por los dos lados: **162 rojas donde había cero diferencias**.

- `lineasDelAcumuladoEnRango()` es ahora la **única** definición, usada por los dos pasos. El Paso 3 marca las líneas con `_acumRango` para que `faltanEnDiario` no las reporte, y saca el asiento como **informativo** en vez de pendiente.
- Los guards no cambiaron: el asiento tiene que declarar **rango y método**, y **todos** los créditos de ese método dentro del rango tienen que sumar **exacto**. Si hubiera otro asiento del mismo método adentro, el total ya no daría.
- Con **una sola** línea no entra: el cotejo normal ya la encuentra.
- El rango que declara el asiento es de **venta** y el banco acredita el último día al siguiente, así que se prueba el rango literal y, si no cuadra, se estira el cierre a fin de mes. Estirar no afloja nada — la suma exacta sigue mandando.

**Lo que esto no arregla, a propósito**: el Paso 1 sigue sacando la diferencia contra el **reporte de cajeras** (en BOUTI, **−25,908.88**), y tiene razón. El banco y el asiento cuadran al centavo entre sí; el que no participa es el reporte. Eso es un dato del negocio —plata que no pasa por la caja— y la app no lo puede resolver sola.

### El primer mes de otra empresa

El dominio de arriba se validó sobre Petty, pero **transfiere casi entero**: el reporte de cajeras y los navegadores de BOUTI usan el mismo formato y el mismo vocabulario (`DEPOSITO BRINKS`, `DEPOSITO POR TARJETA CLAVE STG`), y el Paso 1 rutea sus tres bancos sin tocar nada. Lo que no transfiere es la **lectura del Paso 0**, porque ese archivo lo arma cada quien:

- **El resumen puede no estar en la primera hoja.** El que exporta la app sí lo está; el de un mes armado a mano no. BOUTI trae la conciliación bancaria del sistema en `Hoja1` y `Hoja2` y la tabla que la app lee en **`Hoja3`**. `parseTransitoPrevio` busca el encabezado en **todas** las hojas y toma la primera que lo traiga.
- **Una fecha puede llegar como serial de Excel.** Una celda con formato de fecha llega como `Date`, pero una columna escrita a mano puede quedar en número crudo: `45789` en vez de `05/12/2025`, y esa partida **se perdía sin avisar**. `toISODate` lo convierte con el origen `1899-12-30`, exigiendo rango razonable para no confundir un importe con una fecha.

Y un recordatorio que costó dos vueltas: **el estado de cuenta puede ser de otro mes**. BOUTI mandó dos veces el de julio llamándolo enero, y eso solo generaba **159 rojas falsas**. El archivo lo declara en su fila 3 (*"Movimientos desde 01-jul-2026 hasta 31-jul-2026"*) — mirarla antes de interpretar nada.

### Dónde nace un descuadre de apertura

Siempre en el cierre del mes anterior o antes, nunca en el mes que se está corriendo. Si el mismo importe aparece todos los meses es **un solo asiento sin registrar que se arrastra**, no un hallazgo nuevo de cada mes: el descargo del tránsito de enero de 2026 (2,679.15) reapareció idéntico en marzo, abril y mayo.

### Una cuenta más del mismo banco no es "otro banco"

`STG Super` y `STG Bordados` son dos cuentas más de St. Georges, opcionales, con las mismas funciones en los Pasos 2 y 3. Lo que cuesta no es el cotejo —ese es el mismo— sino el **ruteo**, porque el nombre de las dos contiene `GEORGE`:

```
DEPOSITO POR TARJETA CLAVE ST. GEORGES BORDADOS DEL 5/10/2026
```

`clasificarBancoPorTexto` probaba `STG|GEORGE` y devolvía `"STG"`, así que toda la plata de Bordados se iba a la cuenta principal y **las tres quedaban mal**: la principal con depósitos que no son suyos y las otras dos sin los que sí. Las cuentas adicionales se prueban **antes** del banco base.

- **La seña sola no alcanza en la descripción de un asiento.** `SUPER` puede ser un tercero —`SUPER 99` es un cliente— así que se exige además la mención del banco base. Sin base la línea queda **sin banco** y el paso la reporta, que es lo que se quiere: que salga, no que se adivine a qué cuenta va. Y la seña es palabra completa: `SUPERMERCADO` no es la cuenta Super.
- **En el nombre de cuenta del navegador sí alcanza**, porque ahí no hay texto de tercero: lo escribe contabilidad. Sin eso, `identificarArchivo` daba `diarioStg` para el archivo de Bordados y la casilla correcta lo rechazaba por *"no corresponde"*.
- **El encabezado no distingue una cuenta de otra.** Los estados de las tres cuentas de St. Georges exportan igual, así que `bancoDeEstado` devuelve `stg` para las tres y la validación de casilla **no puede** avisar si se subió el estado equivocado. Protege de meter ahí un Banistmo, no de confundir entre cuentas del mismo banco — eso lo mira quien sube el archivo, y la ayuda de la casilla lo dice.
- `CUENTAS_EXTRA` es la **única** declaración: casillas, ayudas, opcionales por paso, calendario bancario, control de períodos, integridad y los cuatro pasos se derivan de ahí. Cablearlas una por una como Banistmo/STG/Banco General significaba repetir el cableado en una veintena de lugares, y olvidar uno no revienta: el paso corre y deja la cuenta fuera del cotejo sin avisar.
- Al Paso 3 las cuentas extra entran **sin** `retVisa`: el informe de retenciones es de la cuenta principal, que es la que recibe las remisiones de VISA. Pasárselo a otra la haría buscar un neto que ahí no entra nunca.
- Entran también al **Paso 0** (para que una partida en tránsito suya pueda compensar) y al **Paso 1** (solo para `depositoDelEfectivo`, que exige banco único: sumar cuentas ahí hace la regla más exigente, nunca más suelta).

### El depósito ruteado a un banco sin estado de cuenta desaparecía

El cotejo del Paso 2 recorre los bancos que **tienen estado**, así que un crédito de Caja General que el ruteo manda a un banco ausente de ese mapa **no lo miraba nadie**: no cuadraba, no quedaba pendiente, no salía en ninguna parte. El paso podía terminar en **cero diferencias con esa plata afuera** — el mismo silencio de `money()` devolviendo 0 ante una celda ilegible.

Ya pasaba con **Banco General** (todo lo que dice `YAPPY` se rutea ahí) y no se había notado porque su estado siempre se sube. Las cuentas adicionales, que son opcionales de verdad, abren el hueco en cuanto alguien sube el navegador de Caja General y no el estado de la cuenta.

- El Paso 2 agrupa esas líneas por banco y las reporta como **diferencia roja**, diciendo cuántas son, por cuánto, y que el resultado del paso está incompleto en ese importe.
- El Paso 0 ya tenía su guard (`banco no reconocido`), pero su mensaje mandaba a **corregir la columna Banco** del archivo. Para una cuenta que la app **sí** conoce eso manda a corregir lo que está bien: ahora se reporta aparte (`cuenta sin estado de cuenta`) y el texto manda a subir el estado en el Paso 2. Si no hay **ningún** estado, de eso avisa el bloque general y el per-cuenta se calla — si no, repetiría el mismo mensaje tantas veces como bancos traiga el resumen.

### El estado de cuenta puede venir partido por mes

La banca en línea exporta el mes y nada más, pero un archivo armado a mano puede traer el año entero con una hoja por mes. Shopping mandó dos así en enero de 2026, y de formas distintas:

| Archivo | Primera hoja (la que la app leía) | La hoja que correspondía |
|---|---|---|
| Estado STG **Bordados** | mezcla ene→sep, 843 líneas | `Ene 2026`, 118 líneas |
| Estado STG **Super** | `Julio 2026 (2)` | `Enero 2026`, 498 líneas |

Leyendo la primera hoja, a Bordados se le metían **725 líneas de otros meses** al cotejo de enero y a Super se le leía **el mes equivocado entero**. Para enero de Bordados no cambió ninguna cifra, pero en un mes con más movimiento una línea de agosto se engancha con un depósito de enero por coincidencia de importe — el falso positivo de siempre, con ocho meses de líneas para elegir.

`hojaDelMes()` corre dentro de `parseEstadoCuenta`, así que **ningún punto de lectura puede olvidarse de ella**: los cuatro pasos, el calendario bancario, el control de períodos y los controles de integridad parsean los estados por su cuenta y cada uno la habría necesitado por separado.

- **El mes no se adivina**: `fijarMesTrabajo()` lo saca de `diagnosticarPeriodos`, o sea de la **misma votación por mayoría** que ya usaba el control de períodos. No hay una segunda definición del mes de trabajo. Se fija en `computaPaso`, que es por donde pasan los dos caminos (los 3 pasos y "ejecutar solo este paso"), así que ninguno se queda sin él.
- **Si la primera hoja mezcla meses**, la hoja del mes tiene que traer **exactamente las mismas líneas** de ese mes. Una de más o una de menos y no se toca nada: si no coinciden, las dos no dicen lo mismo y elegir movería las cifras en silencio.
- **Si la primera hoja es de otro mes** no hay líneas con qué comparar, así que el conteo no aplica — pero la hoja del mes existe y es la que corresponde leer. Es el caso de Super.
- **Si el libro no tiene ninguna hoja del mes de trabajo, no se elige nada.** Ahí el control de períodos tiene que gritar: es la trampa de BOUTI (mandó el estado de julio llamándolo enero, 159 rojas falsas) y taparla cambiando de hoja sería peor que el problema.
- **Solución única**, como en todo el resto: con dos hojas candidatas del mismo mes no se elige ninguna.
- **No es silencioso.** `HOJAS_ELEGIDAS` guarda qué se leyó y el panel de períodos lo muestra con el motivo. Cambiar qué archivo se lee sin decirlo deja a quien concilia mirando cifras de otra hoja.
- `SIN_SELECCION_HOJA` corta la recursión (`parseEstadoCuenta` llama a `hojaDelMes` y `hojaDelMes` parsea hojas candidatas) y es también lo que hace que la votación del mes se haga sobre los archivos **tal como vienen**. La elección se memoriza en el objeto de las filas (`_selMes`/`_selHoja`): sin eso, un libro de 11 hojas se reparsea entero en cada uno de los ~8 puntos de lectura de una corrida.

### Shopping no es Petty: el volumen cambia

El navegador de Caja General de Shopping trae **34,090 movimientos** (Petty traía unos cientos), porque esa cuenta registra **cada venta de contado** —14,485 líneas `CONTADO CONTADO - Cobro:PBUI…`— y no solo los depósitos del día. Consecuencias medidas en enero de 2026:

- **El Paso 2 tarda minutos**, no segundos. En el navegador parece colgado.
- **B/ 135,481.23 en 167 líneas `Deposito Contable: DP-… CASH`** que el reporte de cajeras no declara. Eso es el 73% de las rojas del Paso 1 (25 diferencias de Efectivo por B/ 127,034.75) y vuelve a salir en el Paso 2. No es un error de la app: es plata que entra a Caja General sin pasar por la caja registradora, el mismo patrón del Yappy de BOUTI pero mucho más grande.
- **El saldo de Caja General es negativo** (apertura −3,374.56, cierre −149.08). En Petty siempre fue positivo.
- Los 83 cheques pendientes por cambiar del Paso 2 suman **B/ 22,413.82**, que coincide exacto con el total que declara la hoja `DESGOLCE DE CK` del propio reporte: ningún cheque de enero se cambió, y el reporte y la app están de acuerdo.

### El ruteo por banco estaba copiado en tres lugares

La misma decisión —"¿de qué cuenta es esto?"— vivía en tres funciones distintas, y cada copia olvidada manda plata a la cuenta equivocada:

| Dónde | Qué mira |
|---|---|
| `clasificarBancoPorTexto` | la descripción de un asiento del diario |
| `identificarArchivo` | el nombre de cuenta de un navegador |
| `parseReporteConsolidado` | el encabezado de columna del informe de cajeras |

Al agregar STG Super y STG Bordados se arreglaron las dos primeras y **la tercera se pasó**. Shopping iba a agregarle columnas de esas cuentas al informe, y pasaba una de dos cosas, las dos malas:

- Columna `Visa / Sr.George Super` → contiene `GEORGE`, así que la venta se sumaba a la **cuenta principal** (medido: 300 en vez de 100).
- Columna `Visa / Super` → no nombra ningún banco, caía en `colsFuera` y quedaba **fuera del cotejo**, en silencio.

Ahora hay **una sola** función para los rótulos que escribe contabilidad, `cuentaExtraDeRotulo()`, usada por el navegador y por el informe. La seña sola alcanza ahí porque un rótulo no trae texto de terceros; la descripción de un asiento sí, y por eso `cuentaExtraDeTexto()` sigue exigiendo además el banco base. Son dos reglas distintas a propósito, pero una sola por caso.

Se mira el texto **completo** de la columna (grupo + sub-encabezado), así que funciona escriba quien exporta `Visa Super`, `Visa Sr.George Super` o `Visa STG Super`.

### Cuánto tarda una corrida grande

**220 segundos** la cadena de los 4 pasos con los 14 archivos de Shopping de enero de 2026 (34,090 movimientos de Caja General). En el navegador la página parece trabada casi 4 minutos. No es un error — es el volumen — pero conviene tenerlo medido antes de salir a buscar un cuelgue que no existe.

### Una columna del informe que nombra dos métodos no se adivina

El bucle de métodos (`metodosValidos = ["VISA","CLAVE","ACH","CHEQUE","YAPPY"]`) tomaba el **primero de su lista** que apareciera en el texto de la columna. Shopping mandó en enero de 2026 una columna `VISA CLAVE / SUPER` por **B/ 30,958.04** —que es la columna de CLAVE— y se leía como **VISA**:

- su venta se iba al método equivocado **sin avisar**,
- el Paso 1 le pedía al banco una VISA que no existe,
- y dejaba sin cotejar la CLAVE que sí.

Con dos métodos en el mismo rótulo no hay forma de saber cuál es, así que la columna queda **fuera del cotejo y se reporta**. Es el criterio de `corregirErrata`, que no corrige una palabra que está igual de cerca de `COMISION` y de `REMISION`: ante el empate, no se elige.

- Va como **diferencia roja**, no como informativo, y **aparte** de `sinMapear`: esa venta sí tiene que llegar al banco, lo que falta es poder decir por cuál método. Mezclarla con los vales y los certificados —que de verdad no entran al banco— la daría por explicada.
- El texto nombra los dos métodos que encontró y dice qué hacer: dejar un solo método en el encabezado.

### El informe de cajeras de una empresa con varias cuentas del mismo banco

Agregar las cuentas al informe no es agregar columnas: es **repartir** lo que ya estaba. Shopping lo intentó dos veces y las dos fallaron del mismo modo, y conviene reconocer el síntoma:

| Intento | Qué hizo | Qué pasó |
|---|---|---|
| 1º | sumó Super y Bordados **dentro** de `Visa/Clave Sr.George` | STG pasó de 46,710.00 a 86,671.91 contra 45,736.40 de Caja General |
| 2º | agregó columnas de Super **sin sacarlas** de `Sr.George` | la misma venta contada dos veces: STG 86,671.91 **más** STG Super 18,749.91 |

El contraste que lo delata está en el propio archivo: antes de tocarlo, el informe declaraba STG 46,710.00 contra 45,736.40 de Caja General —menos de mil de diferencia— y después de "corregirlo" quedó 40,935.51 arriba. **Si al separar las cuentas el total de la principal no baja, no se separó nada: se duplicó.**

Un detalle de forma que no estorba: el archivo puede traer bloques de otra tabla pegados al costado (`SHOPPING SUPER` por 349,176.28 y `SHOPPING BORDADOS` por 27,096.00, antes de la columna `Cajera`). La app los ignora porque no nombran ningún método, y eso es lo correcto — pero conviene confirmar con quien lo armó que son referencia y no venta.

### Una fecha en texto MM/DD salía con mes 13, 14, 15…

La fecha en **texto** del informe de cajeras pasaba derecho a `toISODate(raw,false)`, que asume DD/MM sin mirar nada. La 2ª pestaña del informe de Shopping de enero de 2026 (`DESGOLCE DE CK`) está escrita en MM/DD:

```
"01/13/2026"   →   "2026-13-01"     mes 13
```

Un mes 13 no es una fecha y **nadie se daba cuenta**: esas 19 filas quedaban en un día inexistente y, con sus pares del día correcto, sacaban **54 diferencias falsas** en el Paso 1 por B/ 45,692.26 en bruto — 27 pares de igual importe y signo opuesto, **neto cero**. El neto delata el patrón: la plata está toda, lo que está mal es la fecha.

```
2026-01-31   −1,878.97
2026-31-01   +1,878.97
```

El arreglo tiene dos mitades, las dos por **aritmética** y no por adivinanza:

- **Una fecha imposible no se emite.** Si una de las dos orientaciones da un mes que no existe, no hay nada que elegir: `"01/13/2026"` solo puede ser el 13 de enero. Cuando las dos son posibles se mira el mes dominante de la hoja, y si eso tampoco decide queda la lectura DD/MM, que es la de siempre — así que no hay regresión.
- **Una hoja escrita en MM/DD ahora enseña su orientación.** `mesesDominantesReporte` solo contaba el caso `DD/MM` inequívoco (primer campo >12). Si el **segundo** campo pasa de 12 tampoco puede ser un mes, así que el mes es el primero. Sin eso, `meses` quedaba **vacío** en esa hoja y sus 10 celdas que llegan como `Date` se leían al revés también (sin mes dominante se cae a la lectura tal cual).

Las dos hojas del mismo archivo pueden estar escritas distinto: `SHOPPING ENERO` daba `meses=[1]` y 0 fechas imposibles mientras `DESGOLCE DE CK` daba `meses=[]` y 19. **Cada hoja aprende su propia orientación** — son dos llamadas distintas a `mesesDominantesReporte`.

### Repartir las cuentas en el informe de cajeras, paso por paso

Shopping tardó cuatro intentos y los tres primeros fallaron del mismo modo. El síntoma es siempre el mismo y conviene reconocerlo: **si al separar las cuentas el total de la principal no baja, no se separó nada — se duplicó.**

| Intento | Qué hizo | STG en el informe |
|---|---|---|
| — | antes de tocar nada | 46,710.00 (contra 45,736.40 de Caja General) |
| 1º | sumó Super y Bordados **dentro** de `Visa/Clave Sr.George` | 86,671.91 |
| 2º | agregó columnas de Super **sin sacarlas** de `Sr.George` | 86,671.91 + Super 18,749.91 aparte |
| 3º | quitó Super | 52,442.98 |
| 4º | agregó Bordados y lo restó de `Sr.George` | **47,076.22** ✓ |

Y dos cosas que se aprendieron en el camino:

- **Una cuenta cuya venta no pasa por Caja General no va en este informe.** Super declara 349,176.28 de venta (280,000 de efectivo del camión) y Caja General no tiene **una sola línea** suya. Meter ese efectivo al cotejo general llevaba las 25 diferencias del Paso 1 de 127,000 a más de 400,000, todas falsas. Super **sí** se concilia en el Paso 3, contra su propio navegador y su propio estado, que no dependen de Caja General.
- **Separar por método puede no tener contra qué cuadrar.** De las 23 líneas de Bordados en Caja General, 20 dicen solo `"POR TARJETA"` sin método (4,972.96 de 5,366.77). Se temía que el reparto `Visa Bordados` / `Clave Bordados` dejara 20 diferencias; medido, dio **cero** — el cotejo cuadra el total del día. La corrección de verdad sería que el asiento diga el método, pero eso es el sistema, no el informe.

### El comprobante dice de qué cuenta es cuando el texto no lo dice

Caja General registra los depósitos de una cuenta así:

```
Deposito Contable: DP-00005410 Realizado Con: CASH
Deposito Web: DP-00005348 Realizado Con: CASH
```

No nombra el banco ni la cuenta, así que `clasificarBancoPorTexto` devolvía **null** y esas líneas caían al balón del efectivo, que se le atribuye al banco **votado** (`bancoDelEfectivo`). En enero de 2026 de Shopping eran **175 líneas por B/ 141,038.76** contra la cuenta equivocada: el 96% de las rojas del Paso 2 y el 70% de las del Paso 1.

La prueba de a quién pertenecen no se adivinó, se midió:

| | Líneas | B/ |
|---|---|---|
| Caja General, créditos con comprobante `DP-` | 175 | 141,038.76 |
| Navegador de **STG Super**, líneas `DP-` | 178 | 141,038.76 |
| **Coinciden comprobante Y importe** | **175 de 175** | 141,038.76 |

Y ningún otro navegador tenía **una sola** línea `DP-`: ni STG, ni Banistmo, ni Banco General, ni Bordados. El propio resumen del Paso 0 ya lo decía: sus 21 partidas de Super vienen rotuladas `"Deposito Contable - St. George Deposito / Super"` con comprobantes `DP-00004923` a `DP-00005338`, y los de enero siguen la serie.

Es el mismo criterio que ya decide en el Paso 3, donde la **referencia** (`ME-` de caja, `PAY` de pagos, `RCP` de recibos) manda sobre el texto.

- `fijarComprobantesDeBanco(raws)` arma el mapa `comprobante → cuenta` leyendo los **navegadores de banco**. Solo comprobantes `DP-`, y **un comprobante que aparezca en dos cuentas no se mapea** — ante el empate no se elige, como en todo el resto.
- **El texto siempre gana**: el comprobante es el último recurso y solo actúa cuando el texto no nombró ningún banco. Una línea que diga `BANISTMO` va a Banistmo aunque su `DP-` esté mapeado a otra cuenta.
- Vive en un global por corrida, como `CAL_BANCARIO` y `MES_TRABAJO`, y se fija en `computaPaso`. `clasificarBancoPorTexto` se llama desde **una veintena de lugares** y pasarle los navegadores a cada uno dejaría alguno afuera — el mismo motivo por el que `hojaDelMes` vive dentro de `parseEstadoCuenta`.
- El comprobante se lee **del texto de la descripción**, donde ya viene (`DP-00005410`), así que no hace falta cambiar ninguna firma.

**Lo que protege a las demás empresas**: sin navegadores con comprobantes `DP-` el mapa queda **vacío** y el ruteo es exactamente el de antes. Petty usa `ME-` y `PDN-`; BOUTI, `ME-`. Hay una prueba que congela ese caso.

### Dos preguntas distintas: ¿pasa por la caja, o por Caja General?

Costó una vuelta entera confundirlas, y el error fue mío al leer la respuesta de Diba. Para una cuenta como Super son dos cosas independientes:

| | Super |
|---|---|
| Su **venta** pasa por el informe de cajeras | **No** → sus columnas no van en ese archivo |
| Sus **depósitos** pasan por Caja General | **Sí** → como `DP-… CASH`, B/ 141,038.76 en enero |

Las dos respuestas conviven, y cada una decide algo distinto:

- Por la primera, las 8 columnas de Super salieron del informe (meter sus 280,000 de efectivo al cotejo general llevaba las 25 diferencias del Paso 1 de 127,000 a más de 400,000, todas falsas).
- Por la segunda, el **navegador y el estado de Super sí hacen falta**, y en los tres lados: el Paso 0 los necesita para que sus 21 partidas en tránsito (13,419.58) tengan contra qué compensar —con el estado subido el Paso 0 pasó de 12 a 20 partidas compensadas—, el Paso 2 para cotejar los `DP-`, y el Paso 3 para conciliar la cuenta contra su propio estado.

Al preguntar por una cuenta nueva conviene preguntar las dos cosas por separado.

### El efectivo por cuenta se probó y se midió PEOR: no se implementó

Queda acá para no volver a intentarlo sin leer esto. La idea era correr el bloque de efectivo del Paso 2 **cuenta por cuenta** en vez de contra el banco votado, para que los 175 depósitos `DP-` de Super se buscaran en el estado de Super. Se implementó entero (incluido separar `bancoSoloTexto` de `bancoDeComprobante`, el bucle por grupo, `marcarRedondeosDelEfectivo` por cuenta y la exclusión del efectivo ajeno en la comparación del Paso 1) y el resultado medido fue:

| | Paso 1 | Paso 2 | Suma |
|---|---|---|---|
| v2026.10.48, antes del ruteo por comprobante | 123,115 | 118,849 | 241,964 |
| **v2026.10.49, solo ruteo por comprobante** | **8,059** | 141,806 | **149,865** |
| v2026.10.50, efectivo por cuenta | 8,059 | **203,244** | 211,303 |

**La v49 es la mejor de las tres y la v50 se revirtió.**

El motivo es la **forma del dato**, no el código. El efectivo de Super no es "un día → un ACH" como en Petty:

```
Depósitos DP- en Caja General    175 líneas    B/ 141,038.76     importes con centavos
ACH de Brinks en el estado        22 líneas    B/ 128,946.00     importes REDONDOS (múltiplos de 5)
Líneas "Descripción" (redondeos)  30 líneas    B/      298.58
                                                ──────────────
                                     sin explicar  B/  11,794.18
```

Y el corte no es por día: el ACH del retiro del 7-ene trae 3,890.00 contra 4,155.86 depositados ese día; el del 9-ene trae 3,945.00 contra 1,690.50. Los seis ACH acreditados el 30-ene corresponden a retiros del 22 al 28.

Así que cuadrarlo exigiría **buscar un subconjunto de 175 depósitos que sume cada ACH** — con 175 candidatos eso encuentra *alguna* combinación para casi cualquier importe, que es exactamente el falso positivo contra el que todo el resto de este documento previene. No se hace.

**Lo que sí vale**: el ruteo por comprobante de la v49 (el Paso 1 pasó de 123,115 a 8,059), y que el Paso 3 concilie esa cuenta contra su propio estado, donde ya le va mejor con los mismos datos (51 rojas por 28,849.04 contra las 157 por 129,230.11 del Paso 2). Si algún día hay que cuadrarlo de verdad, el camino es que el asiento **declare el desglose** —qué depósitos entraron en qué retiro—, igual que la columna `Desglose` del resumen resolvió la partida partida entre dos meses.

### Las dos preguntas del efectivo (lo que se intentó y NO está en el código)

Esto es el detalle de lo que se revirtió, por si alguien lo vuelve a pensar. **`bancoSoloTexto()`, `bancoDeComprobante()` y `efDec.bancoPorFila` no existen en el código**: la v49 tiene el comprobante dentro de `clasificarBancoPorTexto` y nada más. Lo único que sobrevivió es `fijarComprobantesDeBanco()`.

La idea era separar dos preguntas que hoy están juntas:

| Pregunta | Para qué serviría |
|---|---|
| ¿El **asiento nombra** un banco? | decidir si la línea es *efectivo sin banco*, y entonces la trabaja la sección de efectivo, que sabe del ciclo del camión |
| ¿De qué **cuenta** es? | decidir contra qué estado de cuenta se cotea |

Juntas, las líneas `DP-` salen de la sección de efectivo y caen al **cotejo general**, que empareja 1:1 o por combinación del **mismo día** — y el banco acredita varios días consolidados en un ACH, así que no cuadran. Separarlas las devolvía a la maquinaria correcta, y además hacía falta:

- correr el bloque de efectivo del Paso 2 **cuenta por cuenta** (hoy corre una sola vez, contra el banco votado);
- soltar `marcarRedondeosDelEfectivo` del banco votado (`efH.banco !== banco`), para apartarle su redondeo a cada cuenta;
- y que el **Paso 1 no comparara** contra el informe de cajeras el efectivo de una cuenta cuya venta no pasa por ahí (inflaba el lado de Caja General: 25 días por B/ 120,631.15).

Todo eso se escribió, se midió y salió **peor** (ver la tabla de arriba), porque el problema no era el ruteo sino la forma del dato. Si se retoma, retomarlo entero y midiendo — y recordar que la propiedad a preservar es que **con una sola cuenta de efectivo el resultado no cambie en nada**, que es el caso de Petty y de BOUTI.

### El informe de VISA viene por afiliado, y el estado dice de cuál es cada remisión

VISA liquida por **comercio afiliado**, y una empresa con varias cuentas de St. Georges tiene un afiliado por cuenta. El informe **consolidado** suma los tres, así que su neto diario no coincide con ninguna remisión individual. Enero de 2026 de Shopping: de los 30 netos del informe `016000317`, **ninguno** aparecía en ningún estado — 37 rojas por B/ 49,827.76 en el Paso 3 — y sin embargo la suma de las tres cuentas daba el total **al centavo**:

| Cuenta | Afiliado | Neto del informe | Remisiones del estado |
|---|---|---|---|
| STG principal | `016005613` | 25,364.66 | 25,364.66 |
| STG Super | `016026729` | 18,333.84 | 18,333.84 |
| STG Bordados | `016030653` | 2,618.24 | 2,618.24 |
| *(consolidado)* | `016000317` | 46,316.74 | = la suma de los tres |

Lo que lo resuelve es que **la remisión del estado nombra el afiliado**, y no solo en Shopping — en Petty también:

```
Remisión V/Mc 016005613 Liq. No. 3768763      STG principal de Shopping
Remisión V/Mc 016026729 Liq. No. 3769613      STG Super
Remisión V/Mc 016030653 Liq. No. 3769578      STG Bordados
Remisión V/Mc 016005605 Liq. No. 3992027      STG de Petty
```

Así que el mapa `afiliado → cuenta` **lo declaran los datos**, no una configuración: se lee de los dos lados y tienen que coincidir.

- `afiliadoDeRemision(desc)` lo saca de la línea del estado; `afiliadoDeHojaVisa(rows, nombre)` de la hoja del informe — por su columna `ID Sucursal`, por su encabezado `Comercio: … (016000317)` o, en último caso, por el nombre de la hoja. Las dos formas hacen falta: el consolidado **no trae** columna `ID Sucursal` y las hojas por cuenta sí.
- `retVisaPorCuenta(rowsVisa, estados)` arma `{cuenta: {fecha: retención}}`. Los guards: la cuenta tiene que nombrar **un solo** afiliado en sus remisiones, el afiliado tiene que mapear a **una sola** cuenta, y **una hoja que ninguna cuenta reclama queda afuera y se reporta** — ese es el consolidado, que sumado a las otras contaría todo dos veces.
- En el Paso 2 la retención ya no está atada a `banco==="STG"`: `retDeBanco(bk)` da la de **la cuenta que se está cotejando**. En el Paso 3 cada `cfg` recibe la suya, incluidas las cuentas adicionales — que antes no recibían ninguna a propósito, porque el informe era uno solo y era de la principal.
- **Compatibilidad**: con una sola hoja reclamada por una sola cuenta, el resultado es el mismo dato en la misma cuenta que antes; y si no se puede mapear nada, se usa el camino viejo (la primera hoja para la principal de St. Georges).

**Pedir el informe separado por afiliado es mejor que pedir el consolidado**, porque el consolidado no se puede repartir: su neto diario es la suma y no hay forma de saber qué parte es de cada cuenta sin inventar el corte.
