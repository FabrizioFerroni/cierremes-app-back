import {
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { PerfilErrorMensaje } from '../messages/perfil.message';

/**
 * Rechaza cualquier propiedad que el DTO no declara. El ValidationPipe global
 * ya lo hace por HTTP; esto lo deja dentro del propio DTO.
 */
@ValidatorConstraint({ name: 'sinCamposDesconocidos', async: false })
export class SinCamposDesconocidos implements ValidatorConstraintInterface {
  validate(_valor: unknown, args: ValidationArguments): boolean {
    const permitidos = args.constraints[0] as readonly string[];
    return Object.keys(args.object as object).every((campo) =>
      permitidos.includes(campo),
    );
  }

  defaultMessage(): string {
    return PerfilErrorMensaje.CAMPOS;
  }
}

/** Se pone en una propiedad auxiliar del DTO, con los campos permitidos. */
export const SoloCampos = (permitidos: readonly string[]) =>
  Validate(SinCamposDesconocidos, [permitidos]);
