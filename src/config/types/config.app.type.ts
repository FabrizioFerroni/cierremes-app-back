export type ConfigApp = {
  env: string;
  apiPort: number;
  redis: ConfigAppRedis;
  ttl: number;
  limit: number;
  max_pass_failures: number;
  login_lock_seconds: number;
  secret_jwt: string;
  secret_jwt_refresh: string;
  secret_jwt_register: string;
  jwt_expires_in: string;
  jwt_refresh_expires_in: string;
  jwt_register_expires_in: string;
  jwt_recovery_expires_in: string;
  mailServiceUrl: string;
  passPrivateKey: string;
  pathPrivateKey: string;
  tz: string;
  database: DbConfig;
  frontHost: string;
  hostMethod: string;
  hostAllowedHeader: string;
  hostCredentials: boolean;
  exchange: string;
  appHost: string;
  appMail: string;
  appImg: string;
};

export type ConfigAppRedis = {
  host: string;
  port: number;
  username: string;
  password: string;
};

export type DbConfig = {
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
};
