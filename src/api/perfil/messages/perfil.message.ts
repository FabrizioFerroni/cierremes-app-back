export enum PerfilMensaje {
  ACTUALIZADO = 'Perfil actualizado con éxito',
  ELIMINADO = 'Cuenta eliminada con éxito',
  CONFIGURACION_INICIAL = 'Configuración inicial guardada con éxito',
}

export enum PerfilErrorMensaje {
  NO_ENCONTRADO = 'No se ha encontrado el perfil.',
  CONFIGURACION_YA_HECHA = 'La configuración inicial ya fue completada',
  NOMBRE = 'El nombre debe ser un texto de hasta 100 caracteres',
  APELLIDO = 'El apellido debe ser un texto de hasta 100 caracteres',
  PAIS = 'pais debe ser un código de 2 letras mayúsculas (ISO 3166-1)',
  MONEDA = 'La moneda debe ser un código de 3 letras mayúsculas (ISO 4217)',
  ZONA_HORARIA = 'La zona horaria debe ser un nombre IANA válido',
  FORMATO_FECHA = 'El formato de fecha debe ser DD/MM/YYYY, MM/DD/YYYY o YYYY-MM-DD',
  DIA_INICIO = 'El día de inicio de mes debe ser un número entero entre 1 y 28',
  CONFIRMACION = 'Para eliminar la cuenta hay que escribir ELIMINAR',
  CAMPOS = 'El cuerpo trae campos que no se pueden enviar',
}
