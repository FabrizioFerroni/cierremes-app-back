export enum RecurrenteMensaje {
  CREADA = 'Plantilla recurrente creada con éxito',
  ACTUALIZADA = 'Plantilla recurrente actualizada con éxito',
  BORRADA = 'Plantilla recurrente eliminada con éxito',
}

export enum RecurrenteErrorMensaje {
  NO_ENCONTRADA = 'No se ha encontrado la plantilla recurrente.',
  DIA_MENSUAL = 'dia_ejecucion debe estar entre 1 y 31',
  DIA_SEMANAL = 'dia_ejecucion debe estar entre 1 (lunes) y 7 (domingo)',
  DIA_ANUAL = 'dia_ejecucion debe coincidir con el día de fecha_inicio',
  FECHA_FIN = 'fecha_fin no puede ser anterior a fecha_inicio',
  CUENTA_INVALIDA = 'cuenta_id no corresponde a una cuenta activa del usuario',
  CATEGORIA_INVALIDA = 'categoria_id no corresponde a una categoría activa del usuario para ese tipo',
}
