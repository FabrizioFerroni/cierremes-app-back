export enum MessagesError {
  INTERNAL_EXCEPTION = 'Error interno del servidor, vuelva a intentarlo mas tarde',
  DUPLICATE = 'Ya existe un registro con esos datos',
  TOO_MANY_REQUESTS = 'Ha excedido el máximo permitido de solicitudes por minuto. Inténtalo de nuevo en 1 minuto.',
}
