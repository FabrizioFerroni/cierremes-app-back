/** Fechas 'YYYY-MM-DD' sin zona horaria: toda la aritmética es en UTC. */

const FORMATO = /^(\d{4})-(\d{2})-(\d{2})$/;

export const diasDelMes = (anio: number, mes: number): number =>
  new Date(Date.UTC(anio, mes, 0)).getUTCDate();

export const esFechaReal = (valor: unknown): valor is string => {
  if (typeof valor !== 'string') return false;
  const m = FORMATO.exec(valor);
  if (!m) return false;
  const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return mes >= 1 && mes <= 12 && dia >= 1 && dia <= diasDelMes(anio, mes);
};

export const partes = (fecha: string): [number, number, number] => {
  const [a, m, d] = fecha.split('-').map(Number);
  return [a, m, d];
};

export const armar = (anio: number, mes: number, dia: number): string =>
  `${String(anio).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;

export const sumarDias = (fecha: string, dias: number): string => {
  const [a, m, d] = partes(fecha);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
};

/** 1 = lunes ... 7 = domingo (ISO). */
export const diaSemanaIso = (fecha: string): number => {
  const [a, m, d] = partes(fecha);
  const dia = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return dia === 0 ? 7 : dia;
};

/** Hoy en la zona de la app (America/Argentina/Cordoba). */
export const hoyCordoba = (ahora: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Cordoba',
  }).format(ahora);
