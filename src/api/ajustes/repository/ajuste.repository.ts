import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { AjusteEntity } from '../entity/ajuste.entity';
import { AjusteResponseDto } from '../dto/response/ajuste.response.dto';
import { DatosAjuste } from '../interfaces/ajuste.interface';
import { AjusteInterfaceRepository } from './ajuste.interface.repository';

@Injectable()
export class AjusteRepository
  extends BaseAbstractRepository<AjusteEntity>
  implements AjusteInterfaceRepository
{
  constructor(
    @InjectRepository(AjusteEntity)
    private readonly repository: Repository<AjusteEntity>,
  ) {
    super(repository);
  }

  async cuentaDelUsuario(
    cuentaId: string,
    usuarioId: string,
  ): Promise<boolean> {
    const filas: unknown[] = await this.repository.query(
      `
       SELECT
	        1
       FROM cuentas AS CU
       WHERE CU.id = $1::UUID
	        AND CU.usuario_id = $2::UUID
	        AND CU.deleted_at IS NULL
       LIMIT 1
      `,
      [cuentaId, usuarioId],
    );
    return filas.length > 0;
  }

  async existeDelUsuario(id: string, usuarioId: string): Promise<boolean> {
    const filas: unknown[] = await this.repository.query(
      `
       SELECT
	        1
       FROM ajustes_saldo AS AJ
       WHERE AJ.id = $1::UUID
	        AND AJ.usuario_id = $2::UUID
	        AND AJ.deleted_at IS NULL
       LIMIT 1
      `,
      [id, usuarioId],
    );
    return filas.length > 0;
  }

  async crear(usuarioId: string, datos: DatosAjuste): Promise<string> {
    const filas: { id: string }[] = await this.repository.query(
      `
       INSERT INTO ajustes_saldo (
	        usuario_id,
	        cuenta_id,
	        importe,
	        direccion,
	        fecha,
	        motivo,
	        nota
       )
       VALUES ($1::UUID, $2::UUID, $3::NUMERIC, $4, $5::DATE, $6, $7)
       RETURNING id
      `,
      [
        usuarioId,
        datos.cuentaId,
        datos.importe,
        datos.direccion,
        datos.fecha,
        datos.motivo.trim(),
        datos.nota ?? null,
      ],
    );
    return filas[0]?.id;
  }

  async editar(
    id: string,
    usuarioId: string,
    cambios: Partial<DatosAjuste>,
  ): Promise<boolean> {
    // UPDATE ... RETURNING devuelve [filas, cantidad] en el driver.
    const [filas]: [unknown[], number] = await this.repository.query(
      `
       UPDATE ajustes_saldo AS AJ
       SET
	        cuenta_id = COALESCE($3::UUID, AJ.cuenta_id),
	        importe = COALESCE($4::NUMERIC, AJ.importe),
	        direccion = COALESCE($5, AJ.direccion),
	        fecha = COALESCE($6::DATE, AJ.fecha),
	        motivo = COALESCE($7, AJ.motivo),
	        nota = COALESCE($8, AJ.nota),
	        updated_at = NOW()
       WHERE AJ.id = $1::UUID
	        AND AJ.usuario_id = $2::UUID
	        AND AJ.deleted_at IS NULL
       RETURNING AJ.id
      `,
      [
        id,
        usuarioId,
        cambios.cuentaId ?? null,
        cambios.importe ?? null,
        cambios.direccion ?? null,
        cambios.fecha ?? null,
        cambios.motivo?.trim() ?? null,
        cambios.nota ?? null,
      ],
    );
    return filas.length > 0;
  }

  async borrar(id: string, usuarioId: string): Promise<boolean> {
    // UPDATE ... RETURNING devuelve [filas, cantidad] en el driver.
    const [filas]: [unknown[], number] = await this.repository.query(
      `
       UPDATE ajustes_saldo AS AJ
       SET
	        deleted_at = NOW(),
	        updated_at = NOW()
       WHERE AJ.id = $1::UUID
	        AND AJ.usuario_id = $2::UUID
	        AND AJ.deleted_at IS NULL
       RETURNING AJ.id
      `,
      [id, usuarioId],
    );
    return filas.length > 0;
  }

  async listarPorCuenta(
    cuentaId: string,
    usuarioId: string,
  ): Promise<AjusteResponseDto[]> {
    return await this.repository.query(
      `
       SELECT
	        AJ.id,
	        JSON_BUILD_OBJECT(
	          'id', US.id,
	          'nombre', US.nombre,
	          'apellido', US.apellido,
	          'email', US.email
	        ) AS usuario,
	        JSON_BUILD_OBJECT(
	          'id', CU.id,
	          'nombre', CU.nombre,
	          'moneda', CU.moneda,
	          'tipo', CU.tipo
	        ) AS cuenta,
	        AJ.importe::FLOAT8 AS importe,
	        AJ.direccion,
	        TO_CHAR(AJ.fecha, 'YYYY-MM-DD') AS fecha,
	        AJ.motivo,
	        AJ.nota
       FROM ajustes_saldo AS AJ
       INNER JOIN usuarios AS US ON US.id = AJ.usuario_id
       INNER JOIN cuentas AS CU ON CU.id = AJ.cuenta_id
       WHERE AJ.cuenta_id = $1::UUID
	        AND AJ.usuario_id = $2::UUID
	        AND AJ.deleted_at IS NULL
       ORDER BY AJ.fecha DESC, AJ.created_at DESC
      `,
      [cuentaId, usuarioId],
    );
  }
}
