import { armar, diaSemanaIso, diasDelMes, partes, sumarDias } from './fechas';

export type Frecuencia = 'mensual' | 'semanal' | 'anual';

export interface PlantillaOcurrencias {
  frecuencia: Frecuencia;
  diaEjecucion: number;
  fechaInicio: string;
  fechaFin: string | null;
}

/**
 * Fechas de ocurrencia de una plantilla dentro de [desde, hasta], ordenadas y
 * con ambos extremos incluidos. Respeta la vigencia (fecha_inicio, fecha_fin).
 * Un día inexistente (31 en abril, 29/02 en año no bisiesto) cae el último
 * día del mes.
 */
export function calcularOcurrencias(
  plantilla: PlantillaOcurrencias,
  desde: string,
  hasta: string,
): string[] {
  const inicio = desde > plantilla.fechaInicio ? desde : plantilla.fechaInicio;
  const fin =
    plantilla.fechaFin && plantilla.fechaFin < hasta
      ? plantilla.fechaFin
      : hasta;
  if (inicio > fin) return [];

  switch (plantilla.frecuencia) {
    case 'semanal':
      return semanales(plantilla.diaEjecucion, inicio, fin);
    case 'anual': {
      const [, mes, dia] = partes(plantilla.fechaInicio);
      return mensuales(inicio, fin, dia, mes);
    }
    default:
      return mensuales(inicio, fin, plantilla.diaEjecucion);
  }
}

function semanales(diaIso: number, inicio: string, fin: string): string[] {
  const salida: string[] = [];
  let actual = sumarDias(inicio, (diaIso - diaSemanaIso(inicio) + 7) % 7);
  for (; actual <= fin; actual = sumarDias(actual, 7)) salida.push(actual);
  return salida;
}

/** Mensual (sin mesFijo) o anual (un solo mes por año). */
function mensuales(
  inicio: string,
  fin: string,
  dia: number,
  mesFijo?: number,
): string[] {
  const salida: string[] = [];
  const [anioIni, mesIni] = partes(inicio);
  const [anioFin, mesFin] = partes(fin);
  for (let n = anioIni * 12 + mesIni - 1; n <= anioFin * 12 + mesFin - 1; n++) {
    const anio = Math.floor(n / 12);
    const mes = (n % 12) + 1;
    if (mesFijo !== undefined && mes !== mesFijo) continue;
    const fecha = armar(anio, mes, Math.min(dia, diasDelMes(anio, mes)));
    if (fecha >= inicio && fecha <= fin) salida.push(fecha);
  }
  return salida;
}
