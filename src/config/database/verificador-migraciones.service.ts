import { Injectable, OnModuleInit } from '@nestjs/common';
import { join } from 'path';
import { DataSource } from 'typeorm';

/**
 * Al arrancar comprueba que la base esté migrada (schema_migrations al día y
 * sin archivos modificados). Nunca migra: si falta algo, aborta con un mensaje
 * que indica ejecutar `npm run db:migrate`. No tiene forma de saltarse.
 */
@Injectable()
export class VerificadorMigraciones implements OnModuleInit {
  constructor(private readonly dataSource: DataSource) {}

  async onModuleInit() {
    // La carpeta database/ viaja en la imagen (COPY . ./) y no se compila.
    const dir = join(process.cwd(), 'database');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { verificar } = require(join(dir, 'migrar.js'));
    await verificar(
      {
        query: async (sql: string, params?: unknown[]) => ({
          rows: await this.dataSource.query(sql, params),
        }),
      },
      { dir },
    );
  }
}
