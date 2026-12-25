import { numericTransformer } from '@/config/database/transformers';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Límite mensual por categoría de Egreso, o global si categoriaId es null (FR-07). */
@Entity({ name: 'presupuestos' })
export class PresupuestoEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'usuario_id', type: 'uuid' })
  usuarioId: string;

  @Column({ name: 'categoria_id', type: 'uuid', nullable: true })
  categoriaId: string | null;

  /** Primer día del mes, 'YYYY-MM-DD' tal cual lo entrega la base. */
  @Column({ type: 'date' })
  mes: string;

  @Column({
    name: 'importe_limite',
    type: 'numeric',
    precision: 18,
    scale: 2,
    transformer: numericTransformer,
  })
  importeLimite: number;

  @Column({
    name: 'umbral_aviso',
    type: 'numeric',
    precision: 5,
    scale: 2,
    default: 80,
    transformer: numericTransformer,
  })
  umbralAviso: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz', select: false })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz', select: false })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', select: false })
  deletedAt!: Date;
}
