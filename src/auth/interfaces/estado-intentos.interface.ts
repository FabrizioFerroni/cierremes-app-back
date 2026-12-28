/** Intentos fallidos de login de un correo y, si corresponde, hasta cuándo está bloqueado. */
export interface EstadoIntentos {
  intentos: number;
  bloqueadoHasta: number | null;
}
