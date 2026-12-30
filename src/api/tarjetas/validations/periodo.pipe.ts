import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { TarjetaErrorMensaje } from '../messages/tarjetas.messages';

/** Valida AAAA-MM (mes 01..12) y devuelve el primer día del mes: AAAA-MM-01. */
@Injectable()
export class PeriodoPipe implements PipeTransform<string, string> {
  transform(valor: string): string {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(valor ?? '')) {
      throw new BadRequestException(TarjetaErrorMensaje.PERIOD_INVALID);
    }
    return `${valor}-01`;
  }
}
