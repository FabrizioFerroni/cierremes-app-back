import {
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { Tipos } from '@/shared/utils/enums/tipos.enum';

/** La transferencia externa es siempre un egreso (FR-05). */
@ValidatorConstraint({ name: 'externaSoloEgreso', async: false })
export class ExternaSoloEgreso implements ValidatorConstraintInterface {
  validate(valor: unknown, args: ValidationArguments) {
    const { tipo } = args.object as { tipo?: Tipos };
    return valor !== 'externa' || tipo === Tipos.EGRESO;
  }
  defaultMessage() {
    return 'transferencia_tipo "externa" solo se admite con tipo Egreso';
  }
}
