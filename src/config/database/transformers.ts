// PostgreSQL entrega numeric como texto; sin esto las sumas concatenan.
export const numericTransformer = {
  to: (v?: number | null) => v,
  from: (v?: string | null) => (v === null || v === undefined ? v : Number(v)),
};
