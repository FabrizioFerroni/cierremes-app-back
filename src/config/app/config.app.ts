import { ConfigApp } from '@/config/types/config.app.type';

export const configApp = (): ConfigApp => {
  return {
    env: process.env.NODE_ENV || 'development',
    apiPort: Number(process.env.API_PORT) || 8080,
    limit: Number(process.env.THROTTLE_LIMIT) || 10,
    ttl: Number(process.env.THROTTLE_TTL) || 6000,
    max_pass_failures: Number(process.env.MAX_PASS_FAILURES) || 5,
    login_lock_seconds: Number(process.env.LOGIN_LOCK_SECONDS) || 900,
    passPrivateKey: process.env.PASSWORD_PRIVATE_KEY,
    pathPrivateKey: process.env.PATH_PRIVATE_KEY,
    exchange: process.env.APP_EXCHANGE || 'mis-gastos-app',
    appHost: process.env.APP_FRONT_HOST || 'http://localhost:4200',
    appMail: process.env.APP_MAIL || 'http://localhost:4200',
    appImg: process.env.APP_IMG || 'http://localhost:4200',
    tz: process.env.TZ || 'Europe/Madrid',
    secret_jwt: process.env.SECRET_JWT || '',
    secret_jwt_refresh: process.env.SECRET_JWT_REFRESH || '',
    secret_jwt_register: process.env.SECRET_JWT_REGISTER || '',
    jwt_expires_in: process.env.JWT_EXPIRES_IN || '10m',
    jwt_refresh_expires_in: process.env.JWT_REFRESH_EXPIRES_IN || '1h',
    jwt_register_expires_in: process.env.JWT_REGISTER_EXPIRES_IN || '24h',
    jwt_recovery_expires_in: process.env.JWT_RECOVERY_EXPIRES_IN || '1h',
    mailServiceUrl: process.env.URL_MAIL_SERVICE || '',
    redis: {
      host: process.env.REDIS_HOST || 'localhost',
      port: Number(process.env.REDIS_PORT) || 6379,
      username: process.env.REDIS_USERNAME || '',
      password: process.env.REDIS_PASSWORD || '',
    },
    database: {
      host: process.env.DATABASE_HOST || 'localhost',
      port: Number(process.env.DATABASE_PORT) || 5432,
      username: process.env.DATABASE_USER || 'postgres',
      password: process.env.DATABASE_PASSWORD || '',
      database: process.env.DATABASE_BASEDATOS || '',
    },
    frontHost: process.env.FRONT_HOST,
    hostMethod: process.env.HOST_METHODS,
    hostAllowedHeader: process.env.HOST_ALLOWED_HEADERS,
    hostCredentials:
      (process.env.HOST_CREDENTIALS ?? '').trim().toLowerCase() === 'true',
  };
};
