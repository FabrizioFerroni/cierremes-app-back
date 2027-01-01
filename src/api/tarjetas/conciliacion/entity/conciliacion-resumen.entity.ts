import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** Mapea conciliaciones_resumen (migración 024); las filas las escribe el repositorio con SQL. */
@Entity({ name: 'conciliaciones_resumen' })
export class ConciliacionResumenEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'usuario_id', type: 'uuid' })
  usuarioId: string;

  @Column({ name: 'tarjeta_id', type: 'uuid' })
  tarjetaId: string;

  @Column({ name: 'resumen_id', type: 'uuid' })
  resumenId: string;

  @Column({ type: 'varchar', length: 4 })
  formato: string;

  @Column({ name: 'nombre_archivo', type: 'text' })
  nombreArchivo: string;

  @Column({ name: 'tamano_bytes', type: 'int' })
  tamanoBytes: number;

  @Column({ name: 'archivo_ruta', type: 'text', nullable: true })
  archivoRuta: string | null;

  @Column({ name: 'archivo_eliminado_en', type: 'timestamptz', nullable: true })
  archivoEliminadoEn: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
