import {
  Diferencia,
  LineaResumen,
  LineaSistema,
} from '../types/conciliacion.type';

const normalizar = (comercio: string): string =>
  comercio.trim().replace(/\s+/g, ' ').toLowerCase();

const centavos = (monto: number): number => Math.round(monto * 100);

export function compararLineas(
  resumen: LineaResumen[],
  sistema: LineaSistema[],
): Diferencia[] {
  const pendientes = new Map<string, LineaSistema[]>();
  for (const linea of sistema) {
    const clave = normalizar(linea.comercio);
    pendientes.set(clave, [...(pendientes.get(clave) ?? []), linea]);
  }

  const diferencias: Diferencia[] = [];
  for (const linea of resumen) {
    const par = pendientes.get(normalizar(linea.comercio))?.shift();
    if (!par) {
      diferencias.push({ tipo: 'faltante_en_sistema', linea_resumen: linea });
      continue;
    }
    if (centavos(linea.monto) !== centavos(par.monto)) {
      diferencias.push({
        tipo: 'monto_distinto',
        linea_resumen: linea,
        linea_sistema_id: par.id,
        monto_resumen: linea.monto,
        monto_sistema: par.monto,
      });
    }
    if (linea.fecha !== par.fecha) {
      diferencias.push({
        tipo: 'fecha_distinta',
        linea_resumen: linea,
        linea_sistema_id: par.id,
        fecha_resumen: linea.fecha,
        fecha_sistema: par.fecha,
      });
    }
  }

  for (const cola of pendientes.values()) {
    for (const restante of cola) {
      diferencias.push({
        tipo: 'faltante_en_resumen',
        linea_sistema_id: restante.id,
      });
    }
  }
  return diferencias;
}
