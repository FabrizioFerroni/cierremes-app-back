import {
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { MultimonedaErrorMensaje } from '../messages/multimoneda.message';

/** La moneda de destino no puede ser igual a la de origen. */
@ValidatorConstraint({ name: 'monedaDistinta', async: false })
export class MonedaDistinta implements ValidatorConstraintInterface {
  validate(valor: unknown, args: ValidationArguments) {
    const { moneda_origen } = args.object as { moneda_origen?: unknown };
    return valor !== moneda_origen;
  }
  defaultMessage() {
    return MultimonedaErrorMensaje.MONEDAS_IGUALES;
  }
}

/** Tipo de cambio: positivo, con hasta 8 decimales. */
@ValidatorConstraint({ name: 'valorTipoCambio', async: false })
export class ValorTipoCambio implements ValidatorConstraintInterface {
  validate(valor: unknown) {
    if (typeof valor !== 'number' || !Number.isFinite(valor) || valor <= 0) {
      return false;
    }
    return Math.abs(Math.round(valor * 1e8) / 1e8 - valor) < 1e-12;
  }
  defaultMessage() {
    return MultimonedaErrorMensaje.VALOR;
  }
}
