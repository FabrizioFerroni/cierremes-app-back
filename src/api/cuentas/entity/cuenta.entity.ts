import { numericTransformer } from '@/config/database/transformers';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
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
import { TipoCuenta } from '../utils/cuentas.enum';

@Entity({ name: 'cuentas' })
export class CuentaEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 80 })
  nombre: string;

  @Column('text', { nullable: true })
  descripcion: string;

  @Column({
    name: 'saldo_inicial',
    type: 'numeric',
    precision: 18,
    scale: 2,
    default: 0,
    transformer: numericTransformer,
  })
  saldoInicial: number;

  /** Caché que mantiene un disparador de la base: la API no lo escribe. */
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    default: 0,
    transformer: numericTransformer,
  })
  saldo: number;

  @Column({ nullable: true })
  icono: string;

  @Column({ type: 'text', nullable: true })
  color: string;

  /** Solo tarjetas de crédito: disponible = límite - deuda. */
  @Column({
    name: 'limite_credito',
    type: 'numeric',
    precision: 18,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  limiteCredito: number | null;

  /** Archivada: no sale en selectores nuevos, conserva historial. */
  @Column({ name: 'archivada_en', type: 'timestamptz', nullable: true })
  archivadaEn: Date | null;

  @Column({ type: 'char', length: 3 })
  moneda: string;

  @Column({ type: 'varchar', length: 30, default: TipoCuenta.EFECTIVO })
  tipo: TipoCuenta;

  @Column({ name: 'nro_cuenta', type: 'varchar', length: 4, nullable: true })
  nroCuenta: string;

  @ManyToOne(() => UsuarioEntity, (usuario) => usuario.cuentas, {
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
