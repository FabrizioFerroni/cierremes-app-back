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
import { Tipos } from '@/shared/utils/enums/tipos.enum';

@Entity({ name: 'categorias' })
export class CategoriaEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 80 })
  nombre: string;

  @Column('text', { nullable: true })
  descripcion: string;

  @Column({ nullable: true })
  color: string;

  @Column({ nullable: true })
  icono: string;

  @Column({ type: 'varchar', length: 10, default: Tipos.EGRESO })
  tipo: Tipos;

  /** Un solo nivel; la base exige mismo usuario y tipo (006). */
  @Column({ name: 'padre_id', type: 'uuid', nullable: true })
  padreId: string | null;

  /** null: común. 'transferencia_interna' | 'transferencia_terceros': de sistema (010). */
  @Column({
    name: 'clave_sistema',
    type: 'varchar',
    length: 40,
    nullable: true,
  })
  claveSistema: string | null;

  @Column({ name: 'archivada_en', type: 'timestamptz', nullable: true })
  archivadaEn: Date | null;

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
