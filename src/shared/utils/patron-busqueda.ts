/** Patrón ILIKE de coincidencia parcial; `%`, `_` y `\` del texto no son comodines. */
export const patronParcial = (texto: string) =>
  `%${texto.replace(/[\\%_]/g, '\\$&')}%`;
