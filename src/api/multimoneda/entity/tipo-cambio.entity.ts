import { numericTransformer } from '@/config/database/transformers';
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Tipo de cambio diario cargado por el usuario: moneda_origen -> moneda_destino (FR-10). */
@Entity({ name: 'tipos_cambio' })
export class TipoCambioEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'usuario_id', type: 'uuid' })
  usuarioId: string;

  @Column({ name: 'moneda_origen', type: 'char', length: 3 })
  monedaOrigen: string;

  @Column({ name: 'moneda_destino', type: 'char', length: 3 })
  monedaDestino: string;

  /** 'YYYY-MM-DD' tal cual lo entrega la base. */
  @Column({ type: 'date' })
  fecha: string;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 8,
    transformer: numericTransformer,
  })
  valor: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz', select: false })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz', select: false })
  updatedAt!: Date;
}
