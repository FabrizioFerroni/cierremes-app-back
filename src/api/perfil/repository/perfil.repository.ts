import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import {
  CambiosPerfil,
  DatosConfiguracionInicial,
  FilaPerfil,
} from '../interfaces/perfil.interface';
import { PerfilInterfaceRepository } from './perfil.interface.repository';

export class PerfilRepository
  extends BaseAbstractRepository<UsuarioEntity>
  implements PerfilInterfaceRepository
{
  constructor(
    @InjectRepository(UsuarioEntity)
    public repository: Repository<UsuarioEntity>,
  ) {
    super(repository);
  }

  async obtenerPerfil(usuarioId: string): Promise<FilaPerfil | null> {
    const filas: FilaPerfil[] = await this.repository.query(
      `
       SELECT
	        US.nombre,
	        US.apellido,
	        US.email,
	        US.pais,
	        US.moneda_base AS "monedaBase",
	        US.zona_horaria AS "zonaHoraria",
	        US.formato_fecha AS "formatoFecha",
	        US.dia_inicio_mes::INT AS "diaInicioMes"
       FROM usuarios AS US
       WHERE US.id = $1::UUID
	        AND US.deleted_at IS NULL
      `,
      [usuarioId],
    );
    return filas[0] ?? null;
  }

  async actualizarPerfil(
    usuarioId: string,
    cambios: CambiosPerfil,
  ): Promise<boolean> {
    const [filas]: [{ id: string }[], number] = await this.repository.query(
      `
       UPDATE usuarios AS US
       SET
	        nombre = COALESCE($2::TEXT, US.nombre),
	        apellido = COALESCE($3::TEXT, US.apellido),
	        pais = COALESCE($4::TEXT, US.pais),
	        moneda_base = COALESCE($5::TEXT, US.moneda_base),
	        zona_horaria = COALESCE($6::TEXT, US.zona_horaria),
	        formato_fecha = COALESCE($7::TEXT, US.formato_fecha),
	        dia_inicio_mes = COALESCE($8::SMALLINT, US.dia_inicio_mes),
	        updated_at = now()
       WHERE US.id = $1::UUID
	        AND US.deleted_at IS NULL
       RETURNING US.id
      `,
      [
        usuarioId,
        cambios.nombre ?? null,
        cambios.apellido ?? null,
        cambios.pais ?? null,
        cambios.monedaBase ?? null,
        cambios.zonaHoraria ?? null,
        cambios.formatoFecha ?? null,
        cambios.diaInicioMes ?? null,
      ],
    );
    return filas.length > 0;
  }

  async configuracionInicialPendiente(
    usuarioId: string,
  ): Promise<boolean | null> {
    const filas: { pendiente: boolean }[] = await this.repository.query(
      `
       SELECT
	        US.configuracion_inicial_at IS NULL AS pendiente
       FROM usuarios AS US
       WHERE US.id = $1::UUID
	        AND US.deleted_at IS NULL
      `,
      [usuarioId],
    );
    return filas[0]?.pendiente ?? null;
  }

  async reclamarConfiguracionInicial(
    usuarioId: string,
    datos: DatosConfiguracionInicial,
  ): Promise<boolean> {
    const [filas]: [{ id: string }[], number] = await this.repository.query(
      `
       UPDATE usuarios AS US
       SET
	        configuracion_inicial_at = NOW(),
	        moneda_base = $2::TEXT,
	        zona_horaria = COALESCE($3::TEXT, US.zona_horaria),
	        formato_fecha = COALESCE($4::TEXT, US.formato_fecha),
	        dia_inicio_mes = COALESCE($5::SMALLINT, US.dia_inicio_mes),
	        updated_at = NOW()
       WHERE US.id = $1::UUID
	        AND US.deleted_at IS NULL
	        AND US.configuracion_inicial_at IS NULL
       RETURNING US.id
      `,
      [
        usuarioId,
        datos.monedaBase,
        datos.zonaHoraria ?? null,
        datos.formatoFecha ?? null,
        datos.diaInicioMes ?? null,
      ],
    );
    return filas.length > 0;
  }

  async liberarConfiguracionInicial(usuarioId: string): Promise<void> {
    await this.repository.query(
      `
       UPDATE usuarios AS US
       SET
	        configuracion_inicial_at = NULL,
	        updated_at = NOW()
       WHERE US.id = $1::UUID
      `,
      [usuarioId],
    );
  }

  async eliminarCuentaDefinitiva(usuarioId: string): Promise<boolean> {
    return this.repository.manager.transaction(async (manager) => {
      // Habilita en esta transacción el borrado de las categorías de sistema
      // de este usuario; cualquier otro borrado sigue bloqueado.
      await manager.query(
        "SELECT set_config('cierremes.eliminando_cuenta', $1::TEXT, true)",
        [usuarioId],
      );
      const borrados: Array<[string, string]> = [
        ['ajustes_saldo', 'usuario_id'],
        // La nota referencia a compras_tarjeta y a movimientos: va antes.
        ['notas_credito_tarjeta', 'usuario_id'],
        ['movimientos', 'usuario_id'],
        ['recurrentes', 'usuario_id'],
        ['presupuestos', 'usuario_id'],
        ['tipos_cambio', 'usuario_id'],
      ];
      // Los tokens de recuperación se buscan por email: se borran antes que el usuario.
      await manager.query(
        `
       DELETE FROM tokens AS TK
       WHERE LOWER(TK.email) = (
       SELECT LOWER(US.email)
       FROM usuarios AS US
       WHERE US.id = $1::UUID
	        )
        `,
        [usuarioId],
      );
      for (const [tabla, columna] of borrados) {
        await manager.query(
          `DELETE FROM ${tabla} WHERE ${columna} = $1::UUID`,
          [usuarioId],
        );
      }
      // Las subcategorías primero: la clave del padre es RESTRICT.
      await manager.query(
        'DELETE FROM categorias WHERE usuario_id = $1::UUID AND padre_id IS NOT NULL',
        [usuarioId],
      );
      await manager.query(
        'DELETE FROM categorias WHERE usuario_id = $1::UUID',
        [usuarioId],
      );
      await manager.query('DELETE FROM cuentas WHERE usuario_id = $1::UUID', [
        usuarioId,
      ]);
      const [usuarios]: [{ id: string }[], number] = await manager.query(
        'DELETE FROM usuarios WHERE id = $1::UUID RETURNING id',
        [usuarioId],
      );
      return usuarios.length > 0;
    });
  }
}
