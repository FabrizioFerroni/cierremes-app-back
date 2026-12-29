import {
  fechaDiaTransformer,
  numericTransformer,
} from '@/config/database/transformers';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { DireccionAjuste } from '../types/ajuste.type';

@Entity({ name: 'ajustes_saldo' })
export class AjusteEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'usuario_id', type: 'uuid' })
  usuarioId: string;

  @Column({ name: 'cuenta_id', type: 'uuid' })
  cuentaId: string;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    transformer: numericTransformer,
  })
  importe: number;

  @Column({ type: 'varchar', length: 10 })
  direccion: DireccionAjuste;

  @Column({ type: 'date', transformer: fechaDiaTransformer })
  fecha: Date;

  @Column({ type: 'text' })
  motivo: string;

  @Column({ type: 'text', nullable: true })
  nota?: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deletedAt?: Date | null;
}
