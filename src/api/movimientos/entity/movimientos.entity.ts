import {
  fechaDiaTransformer,
  numericTransformer,
} from '@/config/database/transformers';
import { CategoriaEntity } from '@/api/categorias/entity/categoria.entyty';
import { CuentaEntity } from '@/api/cuentas/entity/cuenta.entity';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import { Tipos } from '@/shared/utils/enums/tipos.enum';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const ORIGENES_TIPO_CAMBIO = ['manual', 'tabla'] as const;
export type OrigenTipoCambio = (typeof ORIGENES_TIPO_CAMBIO)[number];

export const TRANSFERENCIAS = ['interna', 'externa'] as const;
export type TransferenciaTipo = (typeof TRANSFERENCIAS)[number];

@Entity({ name: 'movimientos' })
export class MovimientoEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 10 })
  tipo: Tipos;

  @Column({
    type: 'smallint',
    nullable: false,
  })
  estado: number;

  @Column({ type: 'date', nullable: false, transformer: fechaDiaTransformer })
  fecha: Date;

  @Column({ type: 'text', nullable: false })
  concepto: string;

  @Column({
    name: 'importe',
    type: 'numeric',
    precision: 18,
    scale: 2,
    transformer: numericTransformer,
  })
  movimiento: number;

  @Column({ type: 'text', nullable: true })
  contraparte?: string | null;

  @Column({ type: 'text', nullable: true })
  nota?: string | null;

  /** Alias o CBU de la contraparte (transferencia externa); opcional. */
  @Column({ name: 'alias_cbu', type: 'text', nullable: true })
  aliasCbu?: string | null;

  /** Mismo valor en las dos patas de una transferencia interna. */
  @Column({ name: 'transferencia_id', type: 'uuid', nullable: true })
  transferenciaId?: string | null;

  /** Plantilla que generó este movimiento (FR-06); null si es común. */
  @Column({ name: 'recurrente_id', type: 'uuid', nullable: true })
  recurrenteId?: string | null;

  /** Fecha de la ocurrencia programada; no cambia aunque se mueva `fecha`. */
  @Column({ name: 'recurrente_fecha', type: 'date', nullable: true })
  recurrenteFecha?: string | null;

  /** null: movimiento común. interna: pata entre cuentas propias. externa: a un tercero. */
  @Column({
    name: 'transferencia_tipo',
    type: 'varchar',
    length: 8,
    nullable: true,
  })
  transferenciaTipo?: TransferenciaTipo | null;

  /** Moneda original: la de la cuenta (FR-10). Se completa sola si falta. */
  @Column({ type: 'char', length: 3, select: false })
  moneda?: string;

  /** Tipo de cambio congelado al registrar; null si no hace falta o falta cargarlo. */
  @Column({
    name: 'tipo_cambio',
    type: 'numeric',
    precision: 18,
    scale: 8,
    nullable: true,
    select: false,
    transformer: numericTransformer,
  })
  tipoCambio?: number | null;

  @Column({
    name: 'fecha_tipo_cambio',
    type: 'date',
    nullable: true,
    select: false,
  })
  fechaTipoCambio?: string | null;

  /** Moneda base a la que se cotizó el tipo de cambio guardado. */
  @Column({
    name: 'moneda_base_tc',
    type: 'char',
    length: 3,
    nullable: true,
    select: false,
  })
  monedaBaseTc?: string | null;

  @Column({
    name: 'tipo_cambio_origen',
    type: 'varchar',
    length: 8,
    nullable: true,
    select: false,
  })
  tipoCambioOrigen?: OrigenTipoCambio | null;

  @ManyToOne(() => CategoriaEntity, {
    cascade: ['soft-remove'],
    nullable: false,
  })
  @JoinColumn({ name: 'categoria_id' })
  categoria: CategoriaEntity;

  @ManyToOne(() => CuentaEntity, {
    cascade: ['soft-remove'],
    nullable: false,
  })
  @JoinColumn({ name: 'cuenta_id' })
  cuenta: CuentaEntity;

  @ManyToOne(() => UsuarioEntity, {
    cascade: ['soft-remove'],
    nullable: false,
  })
  @JoinColumn({ name: 'usuario_id' })
  usuario: UsuarioEntity;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz', select: false })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz', select: false })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', select: false })
  deletedAt!: Date;
}
