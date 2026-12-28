export enum TipoCambioMensaje {
  GUARDADO = 'Tipo de cambio guardado con éxito',
  ACTUALIZADO = 'Tipo de cambio actualizado con éxito',
  ELIMINADO = 'Tipo de cambio eliminado con éxito',
}

export enum MultimonedaErrorMensaje {
  NO_ENCONTRADO = 'No se ha encontrado el tipo de cambio.',
  MONEDA = 'La moneda debe ser un código de 3 letras mayúsculas (ISO 4217)',
  MONEDAS_IGUALES = 'La moneda de origen y la de destino deben ser distintas',
  FECHA = 'La fecha debe tener formato AAAA-MM-DD',
  VALOR = 'El valor debe ser mayor a 0 y tener hasta 8 decimales',
  MES = 'mes debe ser el primer día de un mes con formato AAAA-MM-01',
  PAIS = 'pais debe ser un código de 2 letras (ISO 3166-1)',
}
