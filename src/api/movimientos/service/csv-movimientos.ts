/** Cabecera del export de movimientos (FR-03, AC-03.7). */
export const CABECERA_CSV = [
  'fecha',
  'descripción',
  'monto',
  'cuenta',
  'categoría',
  'estado',
  'contraparte',
] as const;

export interface FilaExport {
  fecha: Date | string;
  concepto: string;
  movimiento: number;
  cuenta?: string | null;
  categoria?: string | null;
  estado: number;
  contraparte?: string | null;
}

/**
 * Celda de texto: neutraliza las fórmulas de planilla (=, +, -, @, tab y
 * retorno de carro iniciales) con una comilla simple y aplica RFC 4180
 * (entre comillas si hay coma, comilla o salto de línea; comillas duplicadas).
 */
export function celdaTexto(valor: string | null | undefined): string {
  if (valor === null || valor === undefined) return '';
  let texto = String(valor);
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return /[",\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

const fechaIso = (fecha: Date | string) =>
  typeof fecha === 'string'
    ? fecha.slice(0, 10)
    : fecha.toISOString().slice(0, 10);

/** Arma el CSV completo (líneas separadas por CRLF, como pide RFC 4180). */
export function armarCsv(filas: FilaExport[]): string {
  const lineas = filas.map((f) =>
    [
      fechaIso(f.fecha),
      celdaTexto(f.concepto),
      Number(f.movimiento).toFixed(2),
      celdaTexto(f.cuenta),
      celdaTexto(f.categoria),
      f.estado === 1 ? 'Pagado' : 'Pendiente',
      celdaTexto(f.contraparte),
    ].join(','),
  );
  return [CABECERA_CSV.join(','), ...lineas].join('\r\n') + '\r\n';
}
