import 'reflect-metadata';
import {
  TareaRecurrentes,
  tareaRecurrentesHabilitada,
} from './tarea-recurrentes';

// FR-06 (#40): tarea diaria que genera los recurrentes. Pruebas escritas antes
// del código. Metadatos de @nestjs/schedule: 'SCHEDULE_CRON_OPTIONS'.
const opcionesCron = () =>
  Reflect.getMetadata(
    'SCHEDULE_CRON_OPTIONS',
    TareaRecurrentes.prototype.generarHoy,
  );

describe('FR-06 tarea diaria de recurrentes (unitario)', () => {
  it('corre todos los días a las 00:05 en America/Argentina/Cordoba', () => {
    expect(opcionesCron()).toMatchObject({
      cronTime: '5 0 * * *',
      timeZone: 'America/Argentina/Cordoba',
    });
  });

  it('llama a generar con la fecha de hoy en Córdoba', async () => {
    const generar = jest.fn().mockResolvedValue({ generados: 0 });
    // 2027-03-10 02:00 UTC = 2027-03-09 23:00 en Córdoba (UTC-3).
    const tarea = new TareaRecurrentes(
      { generar } as never,
      () => new Date('2027-03-10T02:00:00Z'),
    );

    await tarea.generarHoy();

    expect(generar).toHaveBeenCalledTimes(1);
    expect(generar).toHaveBeenCalledWith('2027-03-09');
  });

  it('un fallo del generador no tira el proceso: se registra y se reintenta al otro día', async () => {
    const generar = jest.fn().mockRejectedValue(new Error('base caída'));
    const tarea = new TareaRecurrentes({ generar } as never);

    await expect(tarea.generarHoy()).resolves.toBeUndefined();
  });

  describe('tareaRecurrentesHabilitada', () => {
    it('no corre en tests', () => {
      expect(tareaRecurrentesHabilitada({ NODE_ENV: 'test' })).toBe(false);
    });
    it('no corre si la base es una temporal de pruebas', () => {
      expect(
        tareaRecurrentesHabilitada({
          NODE_ENV: 'development',
          DATABASE_BASEDATOS: 'cierremes_test',
        }),
      ).toBe(false);
    });
    it('se puede apagar con RECURRENTES_TAREA=off', () => {
      expect(
        tareaRecurrentesHabilitada({
          NODE_ENV: 'production',
          RECURRENTES_TAREA: 'off',
        }),
      ).toBe(false);
    });
    it('corre en development, staging y production', () => {
      for (const NODE_ENV of ['development', 'staging', 'production']) {
        expect(tareaRecurrentesHabilitada({ NODE_ENV })).toBe(true);
      }
    });
  });
});

describe('FR-06 registro de la tarea en Nest (unitario)', () => {
  it('con ScheduleModule queda registrado el cron generar-recurrentes', async () => {
    const { Test } = await import('@nestjs/testing');
    const { ScheduleModule, SchedulerRegistry } =
      await import('@nestjs/schedule');
    const { RecurrentesService } =
      await import('../service/recurrentes.service');
    const modulo = await Test.createTestingModule({
      imports: [ScheduleModule.forRoot()],
      providers: [
        TareaRecurrentes,
        { provide: RecurrentesService, useValue: { generar: jest.fn() } },
      ],
    }).compile();
    const app = modulo.createNestApplication();
    await app.init();

    const job = app.get(SchedulerRegistry).getCronJob('generar-recurrentes');
    expect(job).toBeDefined();
    expect(job.running).toBe(true);

    await app.close();
  });
});
