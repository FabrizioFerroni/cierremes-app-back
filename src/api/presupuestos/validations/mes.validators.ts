import {
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { validarMesPresupuesto } from '../domain/progreso';
import { PresupuestoErrorMensaje } from '../messages/presupuesto.message';

/** mes: primer día de un mes calendario real (AAAA-MM-01). */
@ValidatorConstraint({ name: 'mesPresupuesto', async: false })
export class MesPresupuesto implements ValidatorConstraintInterface {
  validate(valor: unknown) {
    return validarMesPresupuesto(valor);
  }
  defaultMessage() {
    return PresupuestoErrorMensaje.MES;
  }
}
