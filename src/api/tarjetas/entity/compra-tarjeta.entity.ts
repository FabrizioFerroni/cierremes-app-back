import { numericTransformer } from '@/config/database/transformers';
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Mapea compras_tarjeta (migración 021); las filas las escribe el repositorio con SQL. */
@Entity({ name: 'compras_tarjeta' })
export class CompraTarjetaEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'usuario_id', type: 'uuid' })
  usuarioId: string;

  @Column({ name: 'tarjeta_id', type: 'uuid' })
  tarjetaId: string;

  @Column({ name: 'categoria_id', type: 'uuid' })
  categoriaId: string;

  @Column({ type: 'text' })
  comercio: string;

  @Column({ type: 'char', length: 3 })
  moneda: string;

  @Column({
    name: 'importe_total',
    type: 'numeric',
    precision: 18,
    scale: 2,
    transformer: numericTransformer,
  })
  importeTotal: number;

  @Column({ name: 'cantidad_cuotas', type: 'smallint' })
  cantidadCuotas: number;

  @Column({ type: 'varchar', length: 10 })
  estado: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
