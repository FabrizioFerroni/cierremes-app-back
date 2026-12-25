import { numericTransformer } from '@/config/database/transformers';
import { Tipos } from '@/shared/utils/enums/tipos.enum';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Frecuencia } from '../domain/ocurrencias';
import { EstadoRecurrente } from '../domain/plantilla';

/** Plantilla de ingreso o egreso recurrente (FR-06). */
@Entity({ name: 'recurrentes' })
export class RecurrenteEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'usuario_id', type: 'uuid' })
  usuarioId: string;

  @Column({ name: 'cuenta_id', type: 'uuid' })
  cuentaId: string;

  @Column({ name: 'categoria_id', type: 'uuid' })
  categoriaId: string;

  @Column({ type: 'varchar', length: 10 })
  tipo: Tipos;

  @Column({ type: 'text' })
  concepto: string;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    transformer: numericTransformer,
  })
  importe: number;

  @Column({ type: 'varchar', length: 10 })
  frecuencia: Frecuencia;

  @Column({ name: 'dia_ejecucion', type: 'smallint' })
  diaEjecucion: number;

  /** 'YYYY-MM-DD' tal cual lo entrega la base (sin zona horaria). */
  @Column({ name: 'fecha_inicio', type: 'date' })
  fechaInicio: string;

  @Column({ name: 'fecha_fin', type: 'date', nullable: true })
  fechaFin: string | null;

  @Column({ type: 'varchar', length: 10, default: 'activa' })
  estado: EstadoRecurrente;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz', select: false })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz', select: false })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', select: false })
  deletedAt!: Date;
}
