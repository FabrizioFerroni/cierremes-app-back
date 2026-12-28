import {
  OrigenTipoCambio,
  TransferenciaTipo,
} from '../entity/movimientos.entity';
import { Tipos } from '@/shared/utils/enums/tipos.enum';

export interface DatosMovimiento {
  tipo: Tipos;
  estado: number;
  fecha: Date;
  concepto: string;
  movimiento: number;
  categoriaId: string;
  cuentaId: string;
  contraparte?: string | null;
  aliasCbu?: string | null;
  nota?: string | null;
  transferenciaTipo?: TransferenciaTipo | null;
  transferenciaId?: string | null;
  /** Moneda original; sin ella la base usa la de la cuenta. */
  moneda?: string | null;
  tipoCambio?: number | null;
  fechaTipoCambio?: string | null;
  monedaBaseTc?: string | null;
  tipoCambioOrigen?: OrigenTipoCambio | null;
}

/** Tipo de cambio de la tabla diaria elegido para una fecha. */
export interface TipoCambioDeTabla {
  valor: number;
  fecha: string;
}

export interface MovimientoRegistrado extends DatosMovimiento {
  borrado: boolean;
}

/**
 * Operaciones que comparten una misma transacción. El saldo de las cuentas lo
 * mantiene un disparador de la base (database/001_init.sql).
 */
export abstract class TransaccionMovimientos {
  /** Incluye los borrados y bloquea la fila hasta el fin de la transacción. */
  abstract bloquearMovimiento(
    id: string,
    usuarioId: string,
  ): Promise<MovimientoRegistrado | null>;
  abstract existeCuenta(
    id: string,
    usuarioId: string,
    incluirBorradas: boolean,
  ): Promise<boolean>;
  abstract tipoDeCategoria(
    id: string,
    usuarioId: string,
    incluirBorradas: boolean,
  ): Promise<Tipos | null>;
  /** Moneda de una cuenta vigente del usuario, o null si no existe. */
  abstract monedaDeCuenta(
    id: string,
    usuarioId: string,
  ): Promise<string | null>;
  /** Moneda base vigente del usuario. */
  abstract monedaBaseDe(usuarioId: string): Promise<string>;
  /** Último tipo de cambio de la tabla del par con fecha <= la indicada. */
  abstract tipoCambioDeTabla(
    usuarioId: string,
    monedaOrigen: string,
    monedaDestino: string,
    fecha: string,
  ): Promise<TipoCambioDeTabla | null>;
  /** Categoría de sistema (010) del usuario por clave y tipo; la crea si falta. */
  abstract categoriaSistema(
    usuarioId: string,
    clave: string,
    tipo: Tipos,
  ): Promise<string>;
  /** Patas activas de una transferencia interna, con la fila bloqueada. */
  abstract bloquearTransferencia(
    transferenciaId: string,
    usuarioId: string,
  ): Promise<string[]>;
  abstract crear(usuarioId: string, datos: DatosMovimiento): Promise<string>;
  abstract actualizar(id: string, datos: DatosMovimiento): Promise<void>;
  abstract borrar(id: string): Promise<void>;
  abstract restaurar(id: string): Promise<void>;
}

export abstract class UnidadDeTrabajoMovimientos {
  abstract ejecutar<T>(
    trabajo: (tx: TransaccionMovimientos) => Promise<T>,
  ): Promise<T>;
}
