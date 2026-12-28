import { CuentaEntity } from '@/api/cuentas/entity/cuenta.entity';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'usuarios' })
export class UsuarioEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 100 })
  nombre: string;

  @Column({ type: 'varchar', length: 100 })
  apellido: string;

  @Column({ type: 'varchar', length: 320 })
  email: string;

  @Column({ name: 'password_hash', type: 'text', select: false })
  password: string;

  @Column({ type: 'varchar', length: 20, default: 'Usuario' })
  rol: string;

  @Column({ default: false, select: true })
  active: boolean;

  @Column({ nullable: true })
  avatar: string;

  @Column({ nullable: true, select: false })
  token: string;

  @Column({ type: 'timestamptz', nullable: true, select: false })
  expiration_token: Date;

  @Column({ nullable: true })
  pais: string;

  @Column({ name: 'localizacion', nullable: true })
  geoLocalizacion: string;

  @Column({
    name: 'configuracion_inicial_at',
    type: 'timestamptz',
    nullable: true,
  })
  configuracionInicialAt?: Date | null;

  @Column({ name: 'intentos_fallidos', type: 'int', default: 0 })
  intentosFallidos?: number;

  @Column({ name: 'bloqueado_hasta', type: 'timestamptz', nullable: true })
  bloqueadoHasta?: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz', select: false })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz', select: false })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', select: false })
  deletedAt?: Date;

  @OneToMany(() => CuentaEntity, (cuenta) => cuenta.usuario)
  cuentas: CuentaEntity[];
}
