import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import { Exclude, Expose, Transform } from 'class-transformer';
import { Tipos } from '@/shared/utils/enums/tipos.enum';

export class ResponseCategoriaDto {
  @Expose({ name: 'id' })
  @Transform((value) => value.value.toString(), { toPlainOnly: true })
  id: string;

  @Expose()
  nombre: string;

  @Expose()
  descripcion: string;

  @Expose()
  color: string;

  @Expose()
  icono: string;

  @Expose()
  tipo: Tipos;

  @Expose()
  padreId: string | null;

  @Expose()
  claveSistema: string | null;

  @Expose()
  archivadaEn: Date | null;

  @Exclude()
  usuario: UsuarioEntity;

  @Exclude()
  createdAt: Date;

  @Exclude()
  updatedAt: Date;

  @Exclude()
  deletedAt: Date;
}
