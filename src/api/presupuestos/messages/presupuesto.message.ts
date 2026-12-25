export enum PresupuestoMensaje {
  CREADO = 'Presupuesto creado con éxito',
  ACTUALIZADO = 'Presupuesto actualizado con éxito',
  BORRADO = 'Presupuesto eliminado con éxito',
  COPIADOS = 'Presupuestos copiados con éxito',
}

export enum PresupuestoErrorMensaje {
  NO_ENCONTRADO = 'No se ha encontrado el presupuesto.',
  CATEGORIA_NO_ENCONTRADA = 'No se ha encontrado la categoría.',
  CATEGORIA_NO_EGRESO = 'La categoría debe ser de tipo Egreso',
  CATEGORIA_SISTEMA = 'La categoría de transferencia interna no admite presupuesto',
  CATEGORIA_INACTIVA = 'La categoría está archivada o eliminada: no admite presupuesto nuevo',
  MES = 'mes debe ser el primer día de un mes con formato AAAA-MM-01',
  SIN_CAMBIOS = 'Indicá importe_limite o umbral_aviso para editar',
}
