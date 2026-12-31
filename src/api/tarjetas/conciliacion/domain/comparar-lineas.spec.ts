import { compararLineas } from './comparar-lineas';
import { LineaResumen, LineaSistema } from '../types/conciliacion.type';

// FR-15.4 (issue #74, sub-issue de #41). TDD: estos tests se escriben antes de la implementación.
// AC-15.13: la conciliación marca cada diferencia detectada.
//
// Contrato:
//  - compararLineas(resumen, sistema) devuelve una Diferencia por cada problema.
//  - Clave de cruce: comercio normalizado (sin espacios de más, minúsculas) + ocurrencia
//    (la 1.ª línea del resumen con ese comercio cruza con la 1.ª de sistema, la 2.ª con la 2.ª, etc.).
//  - Tolerancia 0 en ARS: monto y fecha deben ser exactamente iguales.
//  - Tipos: faltante_en_sistema | faltante_en_resumen | monto_distinto | fecha_distinta.

const linea = (over: Partial<LineaResumen> = {}): LineaResumen => ({
  fecha: '2027-01-05',
  comercio: 'Super Norte',
  monto: 1000,
  ...over,
});

const consumo = (over: Partial<LineaSistema> = {}): LineaSistema => ({
  id: 'mov-1',
  fecha: '2027-01-05',
  comercio: 'Super Norte',
  monto: 1000,
  origen: 'consumo',
  ...over,
});

describe('FR-15.4 comparar líneas del resumen con el sistema', () => {
  it('no marca diferencias cuando todas las líneas coinciden (AC-15.13)', () => {
    const resumen = [linea(), linea({ comercio: 'Farmacia', monto: 250 })];
    const sistema = [
      consumo(),
      consumo({ id: 'mov-2', comercio: 'Farmacia', monto: 250 }),
    ];

    expect(compararLineas(resumen, sistema)).toEqual([]);
  });

  it('marca faltante_en_sistema cuando una línea del resumen no tiene consumo en el sistema', () => {
    const resumen = [linea({ comercio: 'Farmacia', monto: 250 })];

    expect(compararLineas(resumen, [])).toEqual([
      {
        tipo: 'faltante_en_sistema',
        linea_resumen: {
          fecha: '2027-01-05',
          comercio: 'Farmacia',
          monto: 250,
        },
      },
    ]);
  });

  it('marca faltante_en_resumen cuando hay consumo en el sistema sin línea en el resumen', () => {
    const sistema = [
      consumo({ id: 'mov-9', comercio: 'Librería', monto: 800 }),
    ];

    expect(compararLineas([], sistema)).toEqual([
      { tipo: 'faltante_en_resumen', linea_sistema_id: 'mov-9' },
    ]);
  });

  it('marca monto_distinto con tolerancia 0: un centavo de diferencia ya cuenta', () => {
    const resumen = [linea({ monto: 100 })];
    const sistema = [consumo({ id: 'mov-3', monto: 100.01 })];

    expect(compararLineas(resumen, sistema)).toEqual([
      {
        tipo: 'monto_distinto',
        linea_resumen: {
          fecha: '2027-01-05',
          comercio: 'Super Norte',
          monto: 100,
        },
        linea_sistema_id: 'mov-3',
        monto_resumen: 100,
        monto_sistema: 100.01,
      },
    ]);
  });

  it('marca fecha_distinta cuando la fecha de la línea y la del consumo no coinciden', () => {
    const resumen = [linea({ fecha: '2027-01-06' })];
    const sistema = [consumo({ id: 'mov-4', fecha: '2027-01-05' })];

    expect(compararLineas(resumen, sistema)).toEqual([
      {
        tipo: 'fecha_distinta',
        linea_resumen: {
          fecha: '2027-01-06',
          comercio: 'Super Norte',
          monto: 1000,
        },
        linea_sistema_id: 'mov-4',
        fecha_resumen: '2027-01-06',
        fecha_sistema: '2027-01-05',
      },
    ]);
  });

  it('informa por separado monto distinto y fecha distinta de una misma línea', () => {
    const resumen = [linea({ fecha: '2027-01-06', monto: 500 })];
    const sistema = [consumo({ id: 'mov-5', fecha: '2027-01-05', monto: 510 })];

    const diferencias = compararLineas(resumen, sistema);

    expect(diferencias.map((d) => d.tipo).sort()).toEqual([
      'fecha_distinta',
      'monto_distinto',
    ]);
  });

  it('cruza comercios iguales por ocurrencia y normaliza espacios y mayúsculas', () => {
    const resumen = [
      linea({ comercio: '  SUPER   norte ', monto: 100 }),
      linea({ comercio: 'Super Norte', monto: 200 }),
    ];
    const sistema = [
      consumo({ id: 'a', comercio: 'Super Norte', monto: 100 }),
      consumo({ id: 'b', comercio: 'super norte', monto: 200 }),
    ];

    expect(compararLineas(resumen, sistema)).toEqual([]);
  });

  it('si el resumen repite un comercio que el sistema tiene una sola vez, marca la línea sobrante como faltante', () => {
    const resumen = [linea({ monto: 100 }), linea({ monto: 100 })];
    const sistema = [consumo({ id: 'unico', monto: 100 })];

    expect(compararLineas(resumen, sistema)).toEqual([
      {
        tipo: 'faltante_en_sistema',
        linea_resumen: {
          fecha: '2027-01-05',
          comercio: 'Super Norte',
          monto: 100,
        },
      },
    ]);
  });

  it('un cargo de cuota del sistema se cruza con la línea del resumen del mismo comercio', () => {
    const resumen = [linea({ comercio: 'Heladera 1/3', monto: 1000 })];
    const sistema = [
      consumo({
        id: 'cuota-1',
        comercio: 'Heladera 1/3',
        monto: 1000,
        origen: 'cuota',
      }),
    ];

    expect(compararLineas(resumen, sistema)).toEqual([]);
  });
});
