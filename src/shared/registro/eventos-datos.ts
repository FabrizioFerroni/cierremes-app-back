import { Logger } from '@nestjs/common';
import { datosActivos, incluirUsuario, nivelLogs } from './nivel-logs';

type Altas = 'creado' | 'actualizado' | 'borrado' | 'restaurado' | 'listado';
type AltasF = 'creada' | 'actualizada' | 'borrada' | 'restaurada' | 'listada';

export type EventoDato =
  | `movimiento_${Altas}`
  | `${'cuenta' | 'categoria'}_${AltasF}`
  | `recurrente_${'creada' | 'actualizada' | 'borrada' | 'listada'}`
  | 'recurrentes_generados'
  | `presupuesto_${'creado' | 'actualizado' | 'borrado' | 'listado'}`
  | 'presupuestos_copiados'
  | `tipo_cambio_${'guardado' | 'actualizado' | 'borrado' | 'listado'}`
  | 'consolidado_consultado'
  | 'perfil_actualizado'
  | 'perfil_borrado'
  | `ajuste_${'creado' | 'actualizado' | 'borrado'}`
  | `compra_tarjeta_${'creada' | 'anulada'}`
  | 'suscripcion_tarjeta_creada'
  | 'pago_tarjeta_creado'
  | 'resumen_tarjeta_creado'
  | 'conciliacion_resumen_creada'
  | 'calendario_tarjeta_guardado'
  | 'transferencia_creada'
  | 'transferencia_borrada'
  | 'categoria_archivada'
  | 'categoria_desarchivada'
  | 'categoria_reasignada'
  | 'cuenta_archivada'
  | 'cuenta_desarchivada'
  | 'cuenta_borrada_definitiva'
  | `usuario_${Exclude<Altas, 'creado' | 'listado'>}`;

/** `cache_omitida`: Redis no respondió y se leyó de PostgreSQL (o no se pudo invalidar). */
export type EventoCache =
  'cache_acierto' | 'cache_fallo' | 'cache_invalidado' | 'cache_omitida';

export type MotivoRechazo = 'validacion' | 'permiso' | 'no_encontrado';

const loggers = {
  Datos: new Logger('Datos'),
  Cache: new Logger('Cache'),
  Rechazo: new Logger('Rechazo'),
};

const conUsuario = (usuario?: string) =>
  usuario && incluirUsuario() ? [`usuario=${usuario}`] : [];

/**
 * Alta, cambio, baja o listado de una entidad. Solo ids: los tipos no dejan
 * pasar montos, conceptos ni descripciones (datos financieros fuera del log).
 */
export function registrarDato(
  evento: EventoDato,
  usuario: string,
  entidad?: string,
) {
  if (!datosActivos()) return;
  loggers.Datos.log(
    [
      `evento=${evento}`,
      ...conUsuario(usuario),
      ...(entidad ? [`entidad=${entidad}`] : []),
    ].join(' '),
  );
}

/** Acierto, fallo o invalidación de la caché de un grupo. Nunca el contenido. */
export function registrarCache(
  evento: EventoCache,
  modulo: 'cuentas' | 'movimientos' | 'categorias',
  usuario: string,
) {
  if (!datosActivos()) return;
  loggers.Cache.log(
    [`evento=${evento}`, `modulo=${modulo}`, ...conUsuario(usuario)].join(' '),
  );
}

/** Rechazo con motivo genérico; también en producción, sin id de usuario. */
export function registrarRechazo(motivo: MotivoRechazo, usuario?: string) {
  if (nivelLogs() === 'off') return;
  loggers.Rechazo.warn(
    ['evento=rechazo', `motivo=${motivo}`, ...conUsuario(usuario)].join(' '),
  );
}
