import {
  CuentaErrorMensaje,
  CuentaMensaje,
} from './../messages/cuenta.message';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { CuentaInterfaceRepository } from '../repository/cuenta.interface.repository';
import { TransformDto } from '@/shared/utils';
import { CuentaEntity } from '../entity/cuenta.entity';
import { ResponseCuentaDto } from '../dto/response/response.cuenta.dto';
import { AgregarCuentaDto } from '../dto/create.cuenta.dto';
import { plainToInstance } from 'class-transformer';
import { UsuarioService } from '@/api/usuario/service/usuario.service';
import { EditarCuentaDto } from '../dto/update.cuenta.dto';
import { BusquedaCuentaDto } from '../dto/busqueda.cuenta.dto';
import { EstadoListadoCuenta, TipoCuenta } from '../utils/cuentas.enum';
import { PaginationService } from '@/core/services/pagination.service';
import { DefaultPageSize } from '@/shared/utils/constants/querying';
import { OnEvent } from '@nestjs/event-emitter';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { registrarDato } from '@/shared/registro/eventos-datos';

/** De un número de cuenta solo se guardan los últimos 4 dígitos (FR-01). */
const ultimosCuatro = (numero?: string) =>
  numero?.replace(/\D/g, '').slice(-4) || null;

/** AC-01.7: disponible = límite - deuda; la deuda es el saldo negativo. */
const disponibleTarjeta = (c: ResponseCuentaDto): number | null => {
  if (c.tipo !== TipoCuenta.TARJETA_CREDITO) return null;
  if (c.limiteCredito === null || c.limiteCredito === undefined) return null;
  const deuda = Math.max(0, -Number(c.saldo));
  return Math.round((Number(c.limiteCredito) - deuda) * 100) / 100;
};

@Injectable()
export class CuentaService {
  private readonly logger = new Logger(CuentaService.name, { timestamp: true });

  constructor(
    @Inject(CuentaInterfaceRepository)
    private readonly cuentaRepository: CuentaInterfaceRepository,
    @Inject(TransformDto)
    private readonly transform: TransformDto<CuentaEntity, ResponseCuentaDto>,
    @Inject(UsuarioService)
    private readonly usuarioServicio: UsuarioService,
    private readonly paginationService: PaginationService,
    private readonly cache: CacheLecturaService,
  ) {}

  async findAllByUser(usuario_id: string, param: BusquedaCuentaDto) {
    const { page, limit } = param;
    const q = param.q ?? '';
    const estado = param.estado ?? EstadoListadoCuenta.ACTIVAS;

    const take = limit ?? DefaultPageSize.ACCOUNT;
    const skip = this.paginationService.calculateOffset(take, page);

    const usuario = await this.usuarioServicio.findOne(usuario_id);

    const listado = await this.cache.leer(
      'cuentas',
      usuario_id,
      `lista:${estado}:${page}:${take}:${q.toLowerCase()}`,
      async () => {
        const [data, count] =
          await this.cuentaRepository.obtenerTodosPorUsuario(
            usuario,
            skip,
            take,
            q,
            estado,
          );

        const cuentas = this.aRespuesta(data);

        const meta = this.paginationService.createMetaTotal(take, page, count);

        return { cuentas, meta };
      },
    );
    registrarDato('cuenta_listada', usuario_id);
    return listado;
  }

  async getById(id: string, usuario_id: string) {
    const usuario = await this.usuarioServicio.findOne(usuario_id);
    return this.cache.leer('cuentas', usuario_id, `id:${id}`, async () => {
      const cuenta = await this.cuentaRepository.obtenerPorIdYUsuarioId(
        id,
        usuario,
      );

      if (!cuenta) {
        this.logger.warn(
          `No se ha encontrado una cuenta con el id: ${id} en nuestra base de datos`,
        );
        throw new NotFoundException('Cuenta no encontrado');
      }

      return this.aRespuesta([cuenta])[0];
    });
  }

  @OnEvent('user.created')
  async create(dto: AgregarCuentaDto) {
    const {
      nombre,
      descripcion,
      saldo,
      icono,
      color,
      limite_credito,
      moneda,
      tipo,
      nro_cuenta,
      usuario_id,
    } = dto;

    this.validarLimite(tipo, limite_credito);

    const nroCuenta = ultimosCuatro(nro_cuenta);

    await this.validateNombreBD(nombre, null, usuario_id);
    if (nroCuenta) {
      await this.validateNroCuentaBD(nroCuenta, null, usuario_id);
    }

    const newAccount = {
      nombre,
      descripcion,
      saldoInicial: saldo,
      saldo,
      icono,
      color,
      limiteCredito: limite_credito ?? null,
      moneda,
      tipo,
      nroCuenta,
      usuario: usuario_id,
    };

    const data = plainToInstance(CuentaEntity, newAccount);

    const accountSaved = await this.cuentaRepository.guardar(data);

    if (!accountSaved) {
      throw new BadRequestException(CuentaErrorMensaje.ACCOUNT_NOT_SAVED);
    }
    await this.invalidarCache(usuario_id);
    registrarDato('cuenta_creada', usuario_id, accountSaved.id);
    return CuentaMensaje.ACCOUNT_OK;
  }

  async update(id: string, dto: EditarCuentaDto) {
    const { nombre, nro_cuenta } = dto;

    const cuenta = await this.cuentaRepository.existeRegistro(
      id,
      dto.usuario_id,
    );

    if (!cuenta)
      throw new NotFoundException(CuentaErrorMensaje.ACCOUNT_NOT_FOUND);

    const nroCuenta = ultimosCuatro(nro_cuenta);

    const actual = await this.cuentaRepository.obtenerPorId(id);
    await this.validarMoneda(actual, dto.moneda);
    // Un límite nuevo solo vale en tarjeta de crédito; al pasar a otro tipo
    // o enviar limite_credito null, el límite se limpia.
    const tipoFinal = dto.tipo ?? actual.tipo;
    this.validarLimite(tipoFinal, dto.limite_credito);
    const limpiarLimite =
      dto.limite_credito === null ||
      (tipoFinal !== TipoCuenta.TARJETA_CREDITO &&
        actual.limiteCredito != null);
    await this.validateNombreBD(nombre, id, dto.usuario_id);
    if (nroCuenta) {
      await this.validateNroCuentaBD(nroCuenta, id, dto.usuario_id);
    }

    const cuentaToUpdate: Partial<CuentaEntity> = {};

    for (const key in dto) {
      if (dto[key] !== undefined && dto[key] !== null) {
        cuentaToUpdate[key] = dto[key];
      }
    }

    // TODO: Ver como editar usuario
    delete cuentaToUpdate['usuario_id'];
    // El saldo se calcula desde los movimientos: no se edita a mano.
    delete cuentaToUpdate['saldo'];
    delete cuentaToUpdate['nro_cuenta'];
    delete cuentaToUpdate['limite_credito'];
    if (dto.limite_credito != null)
      cuentaToUpdate.limiteCredito = dto.limite_credito;
    if (limpiarLimite) cuentaToUpdate.limiteCredito = null;
    if (nroCuenta) cuentaToUpdate.nroCuenta = nroCuenta;

    const cuentaUpdated = await this.cuentaRepository.actualizar(
      id,
      cuentaToUpdate as CuentaEntity,
    );

    if (!cuentaUpdated) {
      return CuentaErrorMensaje.ACCOUNT_NOT_SAVED;
    }
    await this.invalidarCache(dto.usuario_id);
    registrarDato('cuenta_actualizada', dto.usuario_id, id);
    return CuentaMensaje.ACCOUNT_UPDATED;
  }

  async remove(id: string, usuario_id: string) {
    const cuenta = await this.cuentaRepository.existeRegistro(id, usuario_id);

    if (!cuenta)
      throw new NotFoundException(CuentaErrorMensaje.ACCOUNT_NOT_FOUND);

    if (await this.cuentaRepository.tieneMovimientos(id)) {
      throw new ConflictException(CuentaErrorMensaje.ACCOUNT_HAS_MOVEMENTS);
    }

    const deleted = await this.cuentaRepository.borrar(id);

    if (!deleted.affected) {
      throw new BadRequestException(CuentaErrorMensaje.ACCOUNT_NOT_DELETED);
    }
    await this.invalidarCache(usuario_id);
    registrarDato('cuenta_borrada', usuario_id, id);
    return CuentaMensaje.ACCOUNT_DELETED;
  }

  /** Borrado manual e irreversible de una cuenta archivada y sus movimientos. */
  async removePermanently(id: string, usuario_id: string) {
    const resultado = await this.cuentaRepository.borrarDefinitivo(
      id,
      usuario_id,
    );

    if (resultado.estado === 'no_encontrada') {
      throw new NotFoundException(CuentaErrorMensaje.ACCOUNT_NOT_FOUND);
    }
    if (resultado.estado === 'activa') {
      throw new BadRequestException(
        CuentaErrorMensaje.ACCOUNT_MUST_BE_ARCHIVED,
      );
    }
    await this.invalidarCache(usuario_id);
    registrarDato('cuenta_borrada_definitiva', usuario_id, id);
    return {
      message: CuentaMensaje.ACCOUNT_DELETED_PERMANENTLY,
      movimientos_borrados: resultado.movimientos,
    };
  }

  async recover(id: string, usuario_id: string) {
    const userExist = await this.cuentaRepository.existeRegistro(
      id,
      usuario_id,
      true,
    );

    if (!userExist)
      throw new NotFoundException(CuentaErrorMensaje.ACCOUNT_NOT_FOUND);

    const restore = await this.cuentaRepository.restaurar(id);

    if (!restore.affected) {
      throw new BadRequestException(CuentaErrorMensaje.ACCOUNT_NOT_RESTORED);
    }
    await this.invalidarCache(usuario_id);
    registrarDato('cuenta_restaurada', usuario_id, id);
    return CuentaMensaje.ACCOUNT_RESTORED;
  }

  /** Respuesta de la API: agrega número enmascarado y disponible de la tarjeta. */
  private aRespuesta(cuentas: CuentaEntity[]): ResponseCuentaDto[] {
    return this.transform
      .transformDtoArray(cuentas, ResponseCuentaDto)
      .map((dto) => {
        dto.nroCuentaEnmascarado = dto.nroCuenta
          ? `**** ${dto.nroCuenta}`
          : null;
        dto.disponible = disponibleTarjeta(dto);
        return dto;
      });
  }

  async archivar(id: string, usuario_id: string, archivar: boolean) {
    const existe = await this.cuentaRepository.existeRegistro(id, usuario_id);
    if (!existe)
      throw new NotFoundException(CuentaErrorMensaje.ACCOUNT_NOT_FOUND);

    const resultado = await this.cuentaRepository.archivar(id, archivar);
    if (!resultado.affected) {
      throw new BadRequestException(CuentaErrorMensaje.ACCOUNT_NOT_SAVED);
    }
    await this.invalidarCache(usuario_id);
    registrarDato(
      archivar ? 'cuenta_archivada' : 'cuenta_desarchivada',
      usuario_id,
      id,
    );
    return archivar
      ? CuentaMensaje.ACCOUNT_ARCHIVED
      : CuentaMensaje.ACCOUNT_UNARCHIVED;
  }

  /** El listado de movimientos también muestra datos de la cuenta. */
  private invalidarCache(usuario_id: string) {
    return this.cache.invalidar(usuario_id, 'cuentas', 'movimientos');
  }

  // validations
  /** El límite de crédito solo existe en las tarjetas de crédito. */
  private validarLimite(tipo: TipoCuenta, limite?: number | null) {
    if (limite != null && tipo !== TipoCuenta.TARJETA_CREDITO) {
      throw new BadRequestException(
        CuentaErrorMensaje.ACCOUNT_LIMIT_ONLY_CREDIT,
      );
    }
  }

  /** AC-01.6: la moneda solo cambia mientras la cuenta no tiene movimientos. */
  private async validarMoneda(actual: CuentaEntity, moneda?: string) {
    if (!moneda || actual.moneda === moneda) return;
    if (await this.cuentaRepository.tieneMovimientos(actual.id)) {
      throw new BadRequestException(CuentaErrorMensaje.ACCOUNT_CURRENCY_LOCKED);
    }
  }

  async validateNombreBD(nombre: string, id?: string, usuario_id?: string) {
    const usuario = await this.usuarioServicio.findOneNewUser(usuario_id);

    const existInBD = await this.cuentaRepository.cuentaYaExiste(
      nombre,
      id,
      usuario,
    );

    if (existInBD) {
      this.logger.error(CuentaErrorMensaje.ACCOUNT_NOMBRE_EXIST);
      throw new BadRequestException(CuentaErrorMensaje.ACCOUNT_NOMBRE_EXIST);
    }
  }

  async validateNroCuentaBD(
    nroCuenta: string,
    id?: string,
    usuario_id?: string,
  ) {
    const usuario = await this.usuarioServicio.findOneNewUser(usuario_id);
    const existInBD = await this.cuentaRepository.nroCuentaYaExiste(
      nroCuenta,
      id,
      usuario,
    );

    if (existInBD) {
      throw new BadRequestException(
        CuentaErrorMensaje.ACCOUNT_NRO_CUENTA_EXIST,
      );
    }
  }
}
