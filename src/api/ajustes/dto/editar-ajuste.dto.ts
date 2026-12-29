import { PartialType } from '@nestjs/swagger';
import { AjusteDto } from './ajuste.dto';

/** Edición de un ajuste: los mismos campos y reglas, todos opcionales. */
export class EditarAjusteDto extends PartialType(AjusteDto) {}
