export const FORMATOS_FECHA = [
  'DD/MM/YYYY',
  'MM/DD/YYYY',
  'YYYY-MM-DD',
] as const;

export type FormatoFecha = (typeof FORMATOS_FECHA)[number];
