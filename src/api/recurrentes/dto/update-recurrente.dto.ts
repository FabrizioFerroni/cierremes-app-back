import { PartialType } from '@nestjs/swagger';
import { CrearRecurrenteDto } from './create-recurrente.dto';

/** Edición parcial: pausar, reanudar o cambiar cualquier campo de la plantilla. */
export class EditarRecurrenteDto extends PartialType(CrearRecurrenteDto) {}
