import { registerDecorator, ValidationOptions } from 'class-validator';

/** Entero entre `min` y `max` (ambos incluidos); un solo mensaje claro si falla. */
export const IsEnteroEnRango =
  (min: number, max: number, opciones?: ValidationOptions): PropertyDecorator =>
  (objeto, propiedad) =>
    registerDecorator({
      name: 'isEnteroEnRango',
      target: objeto.constructor,
      propertyName: propiedad as string,
      options: {
        message: `${String(propiedad)} debe estar entre ${min} y ${max}`,
        ...opciones,
      },
      validator: {
        validate: (valor: unknown) =>
          typeof valor === 'number' &&
          Number.isInteger(valor) &&
          valor >= min &&
          valor <= max,
      },
    });
