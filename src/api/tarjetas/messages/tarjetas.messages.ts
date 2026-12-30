export enum TarjetaMensaje {
  PURCHASE_OK = 'Compra con tarjeta registrada con éxito',
  SUBSCRIPTION_OK = 'Suscripción con tarjeta registrada con éxito',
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
  PERIOD_INVALID = 'El período debe tener el formato AAAA-MM',
  CLOSING_OUT_OF_PERIOD = 'La fecha de cierre debe estar dentro del mes del período',
  DUE_BEFORE_CLOSING = 'La fecha de vencimiento debe ser posterior a la de cierre',
}
