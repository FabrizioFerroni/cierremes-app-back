import { numericTransformer } from '@/config/database/transformers';
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Mapea diferencias_conciliacion_resumen (migración 024); una fila por diferencia. */
@Entity({ name: 'diferencias_conciliacion_resumen' })
export class DiferenciaConciliacionResumenEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'conciliacion_id', type: 'uuid' })
  conciliacionId: string;

  @Column({ type: 'int' })
  orden: number;

  @Column({ type: 'varchar', length: 24 })
  tipo: string;

  @Column({ name: 'linea_fecha', type: 'date', nullable: true })
  lineaFecha: string | null;

  @Column({ name: 'linea_comercio', type: 'text', nullable: true })
  lineaComercio: string | null;

  @Column({
    name: 'linea_monto',
    type: 'numeric',
    precision: 18,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  lineaMonto: number | null;

  @Column({ name: 'linea_sistema_id', type: 'uuid', nullable: true })
  lineaSistemaId: string | null;

  @Column({
    name: 'monto_resumen',
    type: 'numeric',
    precision: 18,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  montoResumen: number | null;

  @Column({
    name: 'monto_sistema',
    type: 'numeric',
    precision: 18,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  montoSistema: number | null;

  @Column({ name: 'fecha_resumen', type: 'date', nullable: true })
  fechaResumen: string | null;

  @Column({ name: 'fecha_sistema', type: 'date', nullable: true })
  fechaSistema: string | null;
}
