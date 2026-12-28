// PostgreSQL entrega numeric como texto; sin esto las sumas concatenan.
export const numericTransformer = {
  to: (v?: number | null) => v,
  from: (v?: string | null) => (v === null || v === undefined ? v : Number(v)),
};

/**
 * Columna `date`: un día calendario, sin zona. El DTO entrega medianoche UTC
 * ('2026-06-10' -> 2026-06-10T00:00Z); con la hora local de Córdoba el día
 * se corría uno atrás. Un Date se escribe con sus componentes UTC.
 */
export const fechaDiaTransformer = {
  to: (v?: Date | string | null) =>
    v instanceof Date ? v.toISOString().slice(0, 10) : v,
  from: (v?: string | null) => v,
};
