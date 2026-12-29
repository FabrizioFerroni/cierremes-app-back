export enum AjusteMensaje {
  ADJUSTMENT_OK = 'Ajuste de saldo creado con éxito',
  ADJUSTMENT_UPDATED = 'Ajuste de saldo actualizado con éxito',
  ADJUSTMENT_DELETED = 'Ajuste de saldo eliminado con éxito',
}

export enum AjusteErrorMensaje {
  ADJUSTMENT_NOT_FOUND = 'No se ha encontrado el ajuste de saldo.',
  ADJUSTMENT_NOT_SAVED = 'Ups... Hubo un error al guardar el ajuste de saldo. Por favor, inténtelo de nuevo más tarde',
  ADJUSTMENT_NOT_DELETED = 'Ups... Hubo un error al eliminar el ajuste de saldo. Por favor, inténtelo de nuevo más tarde',
  ADJUSTMENT_REASON_REQUIRED = 'El motivo del ajuste es obligatorio y no puede estar vacío',
}
