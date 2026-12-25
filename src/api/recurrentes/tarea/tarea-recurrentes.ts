import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { RecurrentesService } from '../service/recurrentes.service';
import { hoyCordoba } from '../domain/fechas';

type Entorno = Record<string, string | undefined>;

/**
 * La tarea solo se registra fuera de tests y con una base que no sea la
 * temporal de pruebas (`*_test`). RECURRENTES_TAREA=off la apaga a mano.
 */
export function tareaRecurrentesHabilitada(env: Entorno = process.env) {
  if (env.NODE_ENV === 'test') return false;
  if (env.DATABASE_BASEDATOS?.endsWith('_test')) return false;
  return env.RECURRENTES_TAREA !== 'off';
}

/** Genera cada día los movimientos pendientes de las plantillas (FR-06). */
@Injectable()
export class TareaRecurrentes {
  private readonly logger = new Logger(TareaRecurrentes.name, {
    timestamp: true,
  });

  constructor(
    private readonly recurrentes: RecurrentesService,
    @Optional() private readonly ahora: () => Date = () => new Date(),
  ) {}

  @Cron('5 0 * * *', {
    name: 'generar-recurrentes',
    timeZone: 'America/Argentina/Cordoba',
  })
  async generarHoy(): Promise<void> {
    try {
      const { generados } = await this.recurrentes.generar(
        hoyCordoba(this.ahora()),
      );
      this.logger.log(`Recurrentes generados: ${generados}`);
    } catch (error) {
      // No se relanza: la corrida siguiente retoma desde el último día procesado.
      this.logger.error(
        `Falló la generación de recurrentes: ${(error as Error).message}`,
      );
    }
  }
}
