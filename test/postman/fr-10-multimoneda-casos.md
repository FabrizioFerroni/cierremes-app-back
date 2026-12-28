# FR-10 Multimoneda: casos de la colección Postman y criterio OK / NO OK

Colección: `fr-10-multimoneda.postman_collection.json` (47 requests en 9 carpetas, 00 a 08). En el repo está en `test/postman/`.
Rama validada: `feature/fr-10-implementacion` en `bd97e54` (implementación de Larry).

## Cómo correrla

- Variables: `baseUrl` (por defecto `http://localhost:3000/api`) y `token` (Bearer de un usuario de prueba nuevo).
- Usuario nuevo en cada corrida: los nombres de cuentas y categorías se crean con nombres fijos.
- Comando: `newman run fr-10-multimoneda.postman_collection.json --env-var "baseUrl=<url>" --env-var "token=<token>"`.
- Las respuestas de error llegan con `messageException`. La colección comprueba el código y la presencia de ese campo, no el texto del mensaje.

## Contrato que prueba la colección

| Método | Ruta | Respuesta OK |
|---|---|---|
| POST | `/tipos-cambio` | 201, `data` = mensaje (string) |
| GET | `/tipos-cambio?moneda_origen=&moneda_destino=` | 200, `data.tiposCambio[]` (`id`, `fecha`, `valor`) y `meta` |
| PUT | `/tipos-cambio/:id` | 200, `data` = mensaje |
| DELETE | `/tipos-cambio/:id` | 200, `data` = mensaje (no está en la colección, ver abajo) |
| GET | `/multimoneda/moneda-base-propuesta?pais=` | 200, `data` = `{ monedaBase, origen: 'pais' \| 'defecto' }` |
| GET | `/consolidado?mes=YYYY-MM-01` | 200, `data` = `{ monedaBase, ingresos, egresos, saldo, pendientes }` |
| GET | `/consolidado/movimientos?mes=` | 200, `data` = `{ items[], meta: { total, monedaBase } }` |
| GET | `/consolidado/transferencias?mes=` | 200, `data` = `{ items[], meta }` |
| POST | `/movimientos` | 201 (+ `tipo_cambio`, `moneda`, `usar_tipo_cambio_tabla`) |
| PUT | `/movimientos/:id` | 200 (+ `tipo_cambio`) |
| POST | `/transferencias` | 201 (+ `importe_destino`, `tipo_cambio_origen`, `tipo_cambio_destino`) |

Regla de respuesta: crear, editar y borrar devuelven el mensaje del servicio en `data`. Los listados van como `{ items, meta }`, salvo el de tipos de cambio, que va como `{ tiposCambio, meta }` (decisión de Jensen).

## Casos por carpeta

### 00 Preparación (8 requests)

Crea cuentas ARS, USD y EUR y la categoría Comida, y guarda sus ids. Si falla aquí, el resto no tiene sentido.

| Caso | OK si | NO OK si |
|---|---|---|
| P1, P3, P5 | Crear cuenta: 201 | Otro código |
| P2, P4, P6 | Listado 200 y aparece la cuenta por nombre | Falta la cuenta |
| P7 | Crear categoría: 201 | Otro código |
| P8 | Listado 200 y aparece Comida | Falta la categoría |

### 01 AC-10.1 Conversión a moneda base (4 requests)

| Caso | OK si | NO OK si |
|---|---|---|
| 01.1 | Gasto en USD de 100 con TC 1,1: 201 | Otro código |
| 01.3 | Consolidado: `monedaBase` = ARS, `egresos` = 110 | Otro valor |
| 01.4 | En el detalle: `moneda` USD, `importeOriginal` 100, `tipoCambioAplicado` 1,1, `importeBase` 110, `estadoConversion` `convertido` | Cualquier campo distinto |

### 02 AC-10.2 TC por movimiento y tabla diaria (7 requests)

| Caso | OK si | NO OK si |
|---|---|---|
| 02.1 | PUT del TC a 1,5: 200 | Otro código |
| 02.2 | Solo ese gasto pasa a 150 ARS; `importeOriginal` sigue en 100 | El importe original cambia o el valor no es 150 |
| 02.3 | Tabla USD→ARS 1000 del 05/06: 201, `data` = mensaje | Otro código o `data` no es string |
| 02.5 | PUT de la tabla a 1050: 200, `data` = mensaje | Otro código o `data` no es string |
| 02.6 | Gasto en USD de 10 con `usar_tipo_cambio_tabla`: 201 | Otro código |

### 03 AC-10.3 Transferencias entre monedas (3 requests)

EUR 100 a USD 108 con TC 1100 (EUR) y 1000 (USD).

| Caso | OK si | NO OK si |
|---|---|---|
| 03.1 | 201 | Otro código |
| 03.2 | Fila EUR→USD: `importeOrigen` 100, `importeDestino` 108, `valorBaseOrigen` 110000, `valorBaseDestino` 108000, `diferenciaCambio` 2000 | Cualquier valor distinto |
| 03.3 | Consolidado con `ingresos` 0 (la transferencia no suma operativo) | `ingresos` distinto de 0 |

### 04 AC-10.4 Detalle con moneda base y TC aplicado (3 requests)

| Caso | OK si | NO OK si |
|---|---|---|
| 04.1 | `meta.monedaBase` = ARS y `meta.total` = 2 | Otro valor |
| 04.2 | Gasto manual: `tipoCambioAplicado` 1,5, `fechaTipoCambio` 2026-06-10, `tipoCambioOrigen` `manual` | La fecha no es 2026-06-10 |
| 04.3 | Gasto con tabla: `tipoCambioAplicado` 1050, `fechaTipoCambio` 2026-06-05, `tipoCambioOrigen` `tabla` | Cualquier campo distinto |

### 05 AC-10.5 Moneda base propuesta (4 requests)

| Caso | OK si | NO OK si |
|---|---|---|
| 05.1 | 200, `{ monedaBase: 'ARS', origen: 'defecto' }` | Otro valor |
| 05.2 | 200, `{ monedaBase: 'UYU', origen: 'pais' }` | Otro valor |
| 05.3 | 200, país desconocido cae en ARS | Otro valor |
| 05.4 | `pais=argentina` (formato inválido): 400 con `messageException` | 200 o cualquier otro código |

### 06 AC-10.6 Pendiente sin TC (4 requests)

Gasto en EUR sin TC y sin tabla EUR→ARS. Un gasto en USD sí se convertiría con la tabla del 05/06 (paso 3 de la vista).

| Caso | OK si | NO OK si |
|---|---|---|
| 06.1 | 201 | Otro código |
| 06.3 | `estadoConversion` `pendiente`, `importeBase` null, `tipoCambioAplicado` null | Cualquier valor distinto |
| 06.4 | Consolidado: `egresos` 10650 (150 + 10500), `pendientes` 1 | Otro valor (p. ej. 63150 significa que el gasto EUR se convirtió por error) |

### 07 AC-10.7 Cambio de moneda base (3 requests)

Cambiar la base (ARS→EUR) es FR-11, así que la colección no lo hace. Esta carpeta prepara la tabla USD→EUR 0,9 y comprueba que los datos siguen en ARS. El caso completo (consolidar en EUR con la tabla y volver a ARS) lo cubre el e2e `test/multimoneda-fr10.e2e-spec.ts`.

| Caso | OK si | NO OK si |
|---|---|---|
| 07.1 | 201, `data` = mensaje | Otro código o `data` no es string |
| 07.2 | Fila USD→EUR con `valor` 0,9 | Otro valor |
| 07.3 | El gasto USD sigue con `importeOriginal` 100, `importeBase` 150, `tipoCambioAplicado` 1,5 | Algún importe o TC cambia |

### 08 Errores y validaciones (11 requests)

Cada caso NO OK debe responder 400 con `messageException`, salvo 08.11 (401).

| Caso | Regla | OK si |
|---|---|---|
| 08.1 | Moneda en minúsculas | 400 |
| 08.2 | Monedas iguales | 400 |
| 08.3 | TC cero | 400 |
| 08.4 | Fecha que no es YYYY-MM-DD | 400 |
| 08.5 | Moneda distinta de la de la cuenta (CM020) | 400 |
| 08.6 | TC sobre moneda base (CM021) | 400 |
| 08.7 | TC manual y tabla a la vez | 400 |
| 08.8 | Tabla sin fila anterior a la fecha | 400 |
| 08.9 | Transferencia en monedas distintas sin `importe_destino` | 400 |
| 08.10 | Misma moneda con importes distintos (CM011) | 400 |
| 08.11 | Sin token | 401 |

Limitación: 08.5 y 08.6 solo comprueban el 400. Que el motivo sea CM020 o CM021 se prueba en el e2e y en la integración, no aquí.

## Resultado de la última corrida (newman)

Corrida sobre el commit `5afd798` de `feature/fr-10-implementacion`, con la API sobre la base temporal y la zona horaria del proyecto (Córdoba).

| Métrica | Resultado |
|---|---|
| Requests | 47 (0 fallidos) |
| Assertions | 122 (3 fallidas) |

Fallos:

1. **Transferencias (03.1): `data` no es un mensaje.** `POST /transferencias` devuelve `data: { id }`. Ese comportamiento viene de FR-05 (commit `d60dfa9`), no de FR-10, pero contradice la regla de respuesta de FR-10. Se deja en rojo a propósito; lo revisa Jensen con Fabrizio.
2. **Fecha del TC desplazada un día (04.2).** Devuelve `2026-06-09` en vez de `2026-06-10`. Con `TZ=UTC` pasa. Con `TZ=America/Argentina/Cordoba` (la del proyecto) falla, igual que los e2e de AC-10.4 y AC-10.7. Causa probable: la fecha se convierte desde un `Date` en UTC y se muestra en la zona local (`fechaComoTexto` en `tipo-cambio-movimiento.ts`); falta confirmarlo en el código. Larry tiene la corrección pedida.
3. **Listado de tipos de cambio (07.2).** El commit `5afd798` cambió la clave del listado a `tiposCambio`. Decisión de Jensen: ese es el contrato. La colección y este documento ya lo usan.

## Pendientes y lo que no cubre la colección

- DELETE de `/tipos-cambio/:id` no está en la colección. Su caso (ajeno = 404) necesita un segundo usuario.
- AC-10.7 con cambio real de base: FR-11, cubierto por el e2e.
- Los tests de migraciones ya se actualizaron a 014 en la rama.
