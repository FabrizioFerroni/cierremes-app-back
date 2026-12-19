export enum CuentaMensaje {
  ACCOUNT_UPDATED = 'Cuenta actualizada con éxito',
  ACCOUNT_OK = 'Cuenta creada con éxito',
  ACCOUNT_DELETED = 'Cuenta eliminada con éxito',
  ACCOUNT_DELETED_PERMANENTLY = 'Cuenta eliminada definitivamente',
  ACCOUNT_RESTORED = 'Cuenta restaurada con éxito',
  ACCOUNT_ARCHIVED = 'Cuenta archivada con éxito',
  ACCOUNT_UNARCHIVED = 'Cuenta desarchivada con éxito',
}

export enum CuentaErrorMensaje {
  ACCOUNT_NOT_SAVED = 'Ups... Hubo un error al crear o editar la cuenta. Por favor, inténtelo de nuevo más tarde',
  ACCOUNT_NOT_DELETED = 'Ups... Hubo un error al eliminar la cuenta. Por favor, inténtelo de nuevo más tarde',
  ACCOUNT_NOT_RESTORED = 'Ups... Hubo un error al restaurar la cuenta. Por favor, inténtelo de nuevo más tarde',
  ACCOUNT_MUST_BE_ARCHIVED = 'La cuenta está activa. Archivala antes de eliminarla definitivamente.',
  ACCOUNT_NOT_FOUND = 'No se ha encontrado una cuenta.',
  ACCOUNT_NRO_CUENTA_EXIST = 'La cuenta con ese número de cuenta ya esta registrada, por favor ingrese otra',
  ACCOUNT_HAS_MOVEMENTS = 'No se puede eliminar una cuenta con movimientos. Archivala para conservar su historial.',
  ACCOUNT_CURRENCY_LOCKED = 'No se puede cambiar la moneda de una cuenta con movimientos. Creá otra cuenta en esa moneda.',
  ACCOUNT_LIMIT_ONLY_CREDIT = 'El límite de crédito solo aplica a las tarjetas de crédito',
  ACCOUNT_NOMBRE_EXIST = 'La cuenta con ese nombre ya esta registrada, por favor ingrese otro',
}
