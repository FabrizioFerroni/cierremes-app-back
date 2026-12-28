import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import { Exclude, Expose, Transform, Type } from 'class-transformer';
import { Tipos } from '@/shared/utils/enums/tipos.enum';
import { CategoriaEntity } from '@/api/categorias/entity/categoria.entyty';
import { TransferenciaTipo } from '../../entity/movimientos.entity';
import { ResponseCuentaDto } from '@/api/cuentas/dto/response/response.cuenta.dto';

export class ResponseMovimientoDto {
  @Expose({ name: 'id' })
  @Transform((value) => value.value.toString(), { toPlainOnly: true })
  id: string;

  @Expose()
  tipo: Tipos;

  @Expose()
  estado: number;

  @Expose()
  fecha: Date;

  @Expose()
  concepto: string;

  @Expose()
  movimiento: number;

  @Expose()
  contraparte?: string | null;

  @Expose()
  aliasCbu?: string | null;

  @Expose()
  nota?: string | null;

  @Expose()
  transferenciaTipo?: TransferenciaTipo | null;

  @Expose()
  recurrenteId?: string | null;

  @Expose()
  categoria: CategoriaEntity;

  @Expose()
  @Type(() => ResponseCuentaDto)
  cuenta: ResponseCuentaDto;

  @Exclude()
  usuario: UsuarioEntity;

  @Exclude()
  createdAt: Date;

  @Exclude()
  updatedAt: Date;

  @Exclude()
  deletedAt: Date;
}
