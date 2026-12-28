export const MAX_PAGE_SIZE = 100;
export const MAX_PAGE_NUMBER = 25;

export const DefaultPageSize = {
  USERS: 10,
  ACCOUNT: 20,
  CATEGORY: 20,
  MOVEMENT: 10,
  RECURRENTE: 20,
  PRESUPUESTO: 20,
  TIPO_CAMBIO: 20,
} as const satisfies Record<string, number>;

/** Listados con búsqueda (cuentas y categorías). */
export const BUSQUEDA_LIMITE_DEFECTO = 20;
export const BUSQUEDA_LIMITE_MAXIMO = 50;
export const BUSQUEDA_PAGINA_MAXIMA = MAX_PAGE_NUMBER;
export const BUSQUEDA_TEXTO_MAXIMO = 100;
