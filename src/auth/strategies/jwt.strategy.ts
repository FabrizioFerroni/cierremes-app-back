import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { InjectRepository } from '@nestjs/typeorm';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Repository } from 'typeorm';
import { configApp } from '@/config/app/config.app';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import { PayloadDto } from '../dto/payload.dto';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    @InjectRepository(UsuarioEntity)
    private readonly usuarios: Repository<UsuarioEntity>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: configApp().secret_jwt,
      ignoreExpiration: false,
    });
  }

  /**
   * Un token firmado sigue vigente hasta que vence, así que se confirma que
   * la cuenta todavía existe: tras eliminarla (FR-11) el token deja de servir.
   * No se guarda en caché: es la única forma de que el borrado corte la sesión.
   */
  async validate(payload: PayloadDto) {
    const { id } = payload;
    const existe =
      typeof id === 'string' &&
      (await this.usuarios.exist({ where: { id }, withDeleted: true }));
    if (!existe) throw new UnauthorizedException();
    return payload;
  }
}
