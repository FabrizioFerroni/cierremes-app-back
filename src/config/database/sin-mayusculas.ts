import { Raw } from 'typeorm';

/** Igualdad sin distinguir mayúsculas, como comparaba MySQL. */
export const sinMayusculas = (valor: string) =>
  Raw((columna) => `lower(${columna}) = lower(:valor)`, { valor: valor ?? '' });
