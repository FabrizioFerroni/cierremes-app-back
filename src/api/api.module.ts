import { Module } from '@nestjs/common';
import { StatusController } from './controller/status.controller';
import { StatusService } from './service/status.service';
import { CategoriasModule } from './categorias/categorias.module';
import { CuentasModule } from './cuentas/cuentas.module';
import { UsuarioModule } from './usuario/usuario.module';
import { MovimientosModule } from './movimientos/movimientos.module';
import { RecurrentesModule } from './recurrentes/recurrentes.module';
import { PresupuestosModule } from './presupuestos/presupuestos.module';
import { MultimonedaModule } from './multimoneda/multimoneda.module';
import { PerfilModule } from './perfil/perfil.module';
import { AjustesModule } from './ajustes/ajustes.module';
import { TarjetasModule } from './tarjetas/tarjetas.module';
import { TokenModule } from './token/token.module';

@Module({
  imports: [
    CategoriasModule,
    CuentasModule,
    MovimientosModule,
    AjustesModule,
    TarjetasModule,
    RecurrentesModule,
    PresupuestosModule,
    MultimonedaModule,
    PerfilModule,
    UsuarioModule,
    TokenModule,
  ],
  controllers: [StatusController],
  providers: [StatusService],
  exports: [
    CategoriasModule,
    CuentasModule,
    MovimientosModule,
    AjustesModule,
    TarjetasModule,
    RecurrentesModule,
    PresupuestosModule,
    MultimonedaModule,
    PerfilModule,
    UsuarioModule,
  ],
})
export class ApiModule {}
