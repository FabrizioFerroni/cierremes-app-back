import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import { CifradoGuard } from './cifrado.guard';
import { CABECERA_CIFRADA, CIFRADO, ModoCifrado } from './cifrado.constants';

const exigir = (modo: ModoCifrado) =>
  applyDecorators(
    SetMetadata(CIFRADO, modo),
    ApiHeader({ name: CABECERA_CIFRADA, description: 'Payload cifrado' }),
    UseGuards(CifradoGuard),
  );

/** Cifrado obligatorio en todos los entornos (autenticación y contraseñas). */
export const Cifrado = () => exigir('siempre');

/** Obligatorio salvo en desarrollo con ENCRYPTION_ENABLED=false. */
export const CifradoAltoImpacto = () => exigir('alto-impacto');
