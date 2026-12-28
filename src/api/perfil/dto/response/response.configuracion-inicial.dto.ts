import { Expose } from 'class-transformer';

export class ResponseConfiguracionInicialDto {
  @Expose()
  pendiente: boolean;
}
