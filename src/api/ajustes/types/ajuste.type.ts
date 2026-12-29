export const DIRECCIONES_AJUSTE = ['aumentar', 'disminuir'] as const;
export type DireccionAjuste = (typeof DIRECCIONES_AJUSTE)[number];
