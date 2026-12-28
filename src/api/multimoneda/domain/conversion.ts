import {
  EntradaConversion,
  PropuestaMonedaBase,
  ResultadoConversion,
  ValorBase,
} from '../interfaces/conversion.interface';
import { MONEDA_BASE_POR_DEFECTO, MONEDA_POR_PAIS } from './monedas';

const redondear = (n: number): number => Math.round(n * 100) / 100;

/**
 * Convierte un importe a moneda base. Sin tipo de cambio aplicable queda
 * pendiente: no se inventa un 1:1 (AC-10.6). Un TC guardado solo vale si se
 * cotizó contra la base actual (AC-10.7).
 */
export function resolverConversion(e: EntradaConversion): ResultadoConversion {
  if (e.moneda === e.monedaBase) {
    return {
      tcAplicado: 1,
      estado: 'no_requiere',
      importeBase: redondear(e.importe),
    };
  }
  const guardado =
    e.tipoCambioGuardado?.monedaBaseTc === e.monedaBase
      ? e.tipoCambioGuardado.valor
      : null;
  const tc = guardado ?? e.tcTabla?.valor ?? null;
  if (tc === null) {
    return { tcAplicado: null, estado: 'pendiente', importeBase: null };
  }
  return {
    tcAplicado: tc,
    estado: 'convertido',
    importeBase: redondear(e.importe * tc),
  };
}

/**
 * Valor base de la pata de origen menos el de la pata de destino. Positiva =
 * pérdida por conversión; negativa = ganancia. null si falta algún valor.
 */
export function diferenciaCambio(
  origen: ValorBase,
  destino: ValorBase,
): number | null {
  if (origen.importeBase === null || destino.importeBase === null) return null;
  return redondear(origen.importeBase - destino.importeBase);
}

/** Moneda base sugerida según el país; la elige el usuario (nunca se impone). */
export function proponerMonedaBase(
  pais: string | null | undefined,
): PropuestaMonedaBase {
  const moneda = pais ? MONEDA_POR_PAIS[pais.toUpperCase()] : undefined;
  return moneda
    ? { monedaBase: moneda, origen: 'pais' }
    : { monedaBase: MONEDA_BASE_POR_DEFECTO, origen: 'defecto' };
}
