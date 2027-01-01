import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';

export class ArchivoResumenInvalidoError extends BadRequestException {}

export class ArchivoResumenTamanoError extends PayloadTooLargeException {}
