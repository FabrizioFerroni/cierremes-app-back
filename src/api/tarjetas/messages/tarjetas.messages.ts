export enum TarjetaMensaje {
  PURCHASE_OK = 'Compra con tarjeta registrada con éxito',
  SUBSCRIPTION_OK = 'Suscripción con tarjeta registrada con éxito',
  PAYMENT_OK = 'Pago de la tarjeta registrado con éxito',
  PURCHASE_CANCELED = 'Compra anulada con éxito',
  CALENDAR_SAVED = 'Calendario de la tarjeta guardado con éxito',
}

export enum TarjetaErrorMensaje {
  CARD_NOT_FOUND = 'No se ha encontrado la tarjeta.',
  NOT_CREDIT_CARD = 'La cuenta indicada no es una tarjeta de crédito',
  CATEGORY_NOT_EXPENSE = 'La categoría debe ser una categoría de egreso propia',
  USD_SINGLE_PAYMENT = 'Una compra en USD solo admite pago único (1 cuota)',
  PURCHASE_NOT_FOUND = 'No se ha encontrado la compra.',
  PURCHASE_ALREADY_CANCELED = 'La compra ya está anulada',
  PURCHASE_HAS_PAID_INSTALLMENTS = 'No se puede anular una compra con cuotas pagadas: registrá una nota de crédito',
  SUBSCRIPTION_NOT_FOUND = 'No se ha encontrado la suscripción.',
  STATEMENT_NOT_FOUND = 'No se ha encontrado el resumen.',
  STATEMENT_ALREADY_PAID = 'El resumen ya está pagado',
  ORIGIN_ACCOUNT_NOT_FOUND = 'No se ha encontrado la cuenta de origen.',
  ORIGIN_IS_CARD = 'La cuenta de origen no puede ser una tarjeta de crédito',
  PAYMENT_DATE_FUTURE = 'La fecha del pago no puede ser futura: no hay pagos programados',
  PAYMENT_NEEDS_EXCHANGE_RATE = 'Un pago en USD desde una cuenta en ARS requiere tipo_cambio',
  PAYMENT_EXCHANGE_RATE_NOT_ALLOWED = 'El tipo_cambio solo corresponde a un pago en USD desde una cuenta en ARS',
  PAYMENT_CURRENCY_UNSUPPORTED = 'La cuenta de origen y la moneda del pago no son compatibles',
  PERIOD_INVALID = 'El período debe tener el formato AAAA-MM',
  CLOSING_OUT_OF_PERIOD = 'La fecha de cierre debe estar dentro del mes del período',
  DUE_BEFORE_CLOSING = 'La fecha de vencimiento debe ser posterior a la de cierre',
}
