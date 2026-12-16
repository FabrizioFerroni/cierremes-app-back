import { validarEntorno } from '@/config/app/validar-entorno';
import { incluirUsuario, nivelLogs, peticionesActivas } from './nivel-logs';

const SECRETOS = {
  SECRET_JWT: 'a',
  SECRET_JWT_REFRESH: 'b',
  SECRET_JWT_REGISTER: 'c',
};

describe('nivel de logs', () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
  });

  const con = (NODE_ENV: string, LOG_LEVEL?: string) => {
    process.env.NODE_ENV = NODE_ENV;
    if (LOG_LEVEL === undefined) delete process.env.LOG_LEVEL;
    else process.env.LOG_LEVEL = LOG_LEVEL;
  };

  it.each(['dev', 'development'])('en %s por defecto es "todo"', (entorno) => {
    con(entorno);
    expect(nivelLogs()).toBe('todo');
    expect(peticionesActivas()).toBe(true);
    expect(incluirUsuario()).toBe(true);
  });

  it.each(['test', 'stage', 'stg', 'prod', 'production', ''])(
    'en "%s" por defecto no registra nada',
    (entorno) => {
      con(entorno);
      expect(nivelLogs()).toBe('off');
      expect(peticionesActivas()).toBe(false);
    },
  );

  it('LOG_LEVEL manda sobre el valor por defecto', () => {
    con('dev', 'off');
    expect(nivelLogs()).toBe('off');
    con('dev', 'auth');
    expect(nivelLogs()).toBe('auth');
    expect(peticionesActivas()).toBe(false);
    con('stage', ' TODO ');
    expect(nivelLogs()).toBe('todo');
    expect(peticionesActivas()).toBe(true);
  });

  it.each(['prod', 'production'])(
    'en %s nunca hay log de peticiones ni id de usuario',
    (entorno) => {
      con(entorno, 'todo');
      expect(nivelLogs()).toBe('auth');
      expect(peticionesActivas()).toBe(false);
      expect(incluirUsuario()).toBe(false);
    },
  );

  it('un valor desconocido cae en el valor por defecto', () => {
    con('dev', 'verboso');
    expect(nivelLogs()).toBe('todo');
    con('prod', 'verboso');
    expect(nivelLogs()).toBe('off');
  });

  it('el arranque rechaza un LOG_LEVEL inválido', () => {
    expect(() => validarEntorno({ ...SECRETOS, LOG_LEVEL: 'verboso' })).toThrow(
      /LOG_LEVEL debe ser off, auth o todo/,
    );
    expect(() =>
      validarEntorno({ ...SECRETOS, LOG_LEVEL: 'auth' }),
    ).not.toThrow();
    expect(() => validarEntorno({ ...SECRETOS })).not.toThrow();
  });
});
