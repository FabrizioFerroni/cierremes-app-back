export enum TipoCuenta {
  EFECTIVO = 'Efectivo',
  CUENTA_BANCARIA = 'Cuenta Bancaria',
  TARJETA_CREDITO = 'Tarjeta de crédito',
  TARJETA_DEBITO = 'Tarjeta de débito',
  BILLETERA_VIRTUAL = 'Billetera virtual',
}

/** Qué cuentas devuelve el listado: los selectores usan `activas`. */
export enum EstadoListadoCuenta {
  ACTIVAS = 'activas',
  ARCHIVADAS = 'archivadas',
  TODAS = 'todas',
}
