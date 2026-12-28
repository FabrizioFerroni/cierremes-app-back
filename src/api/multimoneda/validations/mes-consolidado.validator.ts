import {
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { esFechaReal } from '@/api/recurrentes/domain/fechas';
import { MultimonedaErrorMensaje } from '../messages/multimoneda.message';

/** mes: primer día de un mes calendario real (AAAA-MM-01). */
@ValidatorConstraint({ name: 'mesConsolidado', async: false })
export class MesConsolidado implements ValidatorConstraintInterface {
  validate(valor: unknown) {
    return esFechaReal(valor) && valor.endsWith('-01');
  }
  defaultMessage() {
    return MultimonedaErrorMensaje.MES;
  }
}
