// Aplica los seeds de desarrollo usando las variables DATABASE_*.
// El esquema NO se aplica aquí: lo hace `npm run db:migrate` (database/migrar.js).
// Uso: npm run db:seeds
const { readFileSync } = require('fs');
const { join } = require('path');
const { hash } = require('bcrypt');
const { Client } = require('pg');
require('dotenv').config({ path: `.env.${process.env.NODE_ENV}.local` });

const env = process.env.NODE_ENV;
const que = process.argv[2];

if (!env) {
  console.error(
    'NODE_ENV no está definido: usa npm run db:seeds (o db:seeds:w en Windows)',
  );
  process.exit(1);
}
const archivos = {
  seeds: ['seeds/002_seed_dev.sql'],
};

async function main() {
  if (!archivos[que])
    throw new Error('Indicar "seeds" (el esquema se aplica con db:migrate)');
  // Los seeds crean usuarios de prueba: solo desarrollo.
  if (que === 'seeds' && env !== 'development') {
    throw new Error('Los seeds solo se aplican con NODE_ENV=development');
  }
  if (!['development', 'stage', 'test'].includes(env)) {
    throw new Error('Producción requiere confirmación y no usa este script');
  } else {
    console.log(`Aplicando ${que} en ${env}...`);
  }
  if (que === 'seeds' && !process.env.SEED_PASSWORD) {
    throw new Error('Definir SEED_PASSWORD: clave de los usuarios de prueba');
  }

  const client = new Client({
    host: process.env.DATABASE_HOST,
    port: Number(process.env.DATABASE_PORT) || 5432,
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
    database: process.env.DATABASE_BASEDATOS,
  });

  console.log(
    `Conectando a ${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}...`,
  );
  await client.connect();
  try {
    if (que === 'seeds') {
      await client.query(
        "SELECT set_config('cierremes.seed_password_hash', $1, false)",
        [await hash(process.env.SEED_PASSWORD, 10)],
      );
    }
    for (const archivo of archivos[que]) {
      await client.query(readFileSync(join(__dirname, archivo), 'utf8'));
      console.log(`Aplicado: ${archivo}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
