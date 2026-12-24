import {
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { esFechaReal } from '../domain/fechas';
import {
  diaEjecucionValido,
  esFrecuencia,
  vigenciaValida,
} from '../domain/plantilla';

// Datos crudos del request: se estrechan antes de usarse.
type Cuerpo = {
  frecuencia?: unknown;
  fecha_inicio?: unknown;
  dia_ejecucion?: unknown;
};

/**
 * dia_ejecucion según la frecuencia. Si en una edición parcial falta la
 * frecuencia (o la fecha de inicio en anual), el servicio valida el resultado
 * completo.
 */
@ValidatorConstraint({ name: 'diaEjecucionPorFrecuencia', async: false })
export class DiaEjecucionPorFrecuencia implements ValidatorConstraintInterface {
  validate(dia: unknown, args: ValidationArguments) {
    const { frecuencia, fecha_inicio } = args.object as Cuerpo;
    if (frecuencia === undefined) return true;
    if (frecuencia === 'anual' && fecha_inicio === undefined) return true;
    if (!esFrecuencia(frecuencia) || typeof dia !== 'number') return false;
    return diaEjecucionValido(
      frecuencia,
      dia,
      typeof fecha_inicio === 'string' ? fecha_inicio : undefined,
    );
  }
  defaultMessage(args: ValidationArguments) {
    const { frecuencia } = args.object as Cuerpo;
    if (frecuencia === 'semanal')
      return 'dia_ejecucion debe estar entre 1 (lunes) y 7 (domingo)';
    if (frecuencia === 'anual')
      return 'dia_ejecucion debe coincidir con el día de fecha_inicio';
    return 'dia_ejecucion debe estar entre 1 y 31';
  }
}

/** fecha_fin igual o posterior a fecha_inicio. */
@ValidatorConstraint({ name: 'vigenciaRecurrente', async: false })
export class VigenciaRecurrente implements ValidatorConstraintInterface {
  validate(fin: unknown, args: ValidationArguments) {
    const { fecha_inicio } = args.object as Cuerpo;
    if (fin === null || fin === undefined) return true;
    if (typeof fin !== 'string') return false;
    return vigenciaValida(
      typeof fecha_inicio === 'string' ? fecha_inicio : undefined,
      fin,
    );
  }
  defaultMessage() {
    return 'fecha_fin no puede ser anterior a fecha_inicio';
  }
}

/** Fecha de calendario AAAA-MM-DD real (rechaza 2027-13-01 y 2027-02-30). */
@ValidatorConstraint({ name: 'fechaReal', async: false })
export class FechaReal implements ValidatorConstraintInterface {
  validate(valor: unknown) {
    return esFechaReal(valor);
  }
  defaultMessage(args: ValidationArguments) {
    return `${args.property} debe ser una fecha real con formato AAAA-MM-DD`;
  }
}
