import { NotFoundException } from '@nestjs/common';
import { TarjetaErrorMensaje } from '../messages/tarjetas.messages';
import { TarjetaInterfaceRepository } from '../repository/tarjeta.interface.repository';
import { ResumenTarjetaService } from './resumen-tarjeta.service';

// FR-15.3 (issue #73): lectura de resúmenes. TDD: falla hasta implementar.
describe('ResumenTarjetaService lectura (unit)', () => {
  const repo = {
    tarjetaDelUsuario: jest.fn(),
    resumenesDeTarjeta: jest.fn(),
    detalleResumen: jest.fn(),
  };
  const servicio = new ResumenTarjetaService(
    repo as unknown as TarjetaInterfaceRepository,
  );
  const resumen = { id: 'r1', periodo: '2027-01', saldo_cierre_usd: 50 };

  beforeEach(() => jest.resetAllMocks());

  it('listar devuelve los resúmenes de una tarjeta propia', async () => {
    repo.tarjetaDelUsuario.mockResolvedValue({ tipo: 'Tarjeta de crédito' });
    repo.resumenesDeTarjeta.mockResolvedValue([resumen]);
    await expect(servicio.listar('u', 't')).resolves.toEqual({
      resumenes: [resumen],
    });
  });

  it('listar responde 404 si la tarjeta no es del usuario', async () => {
    repo.tarjetaDelUsuario.mockResolvedValue(null);
    await expect(servicio.listar('u', 't')).rejects.toThrow(
      TarjetaErrorMensaje.CARD_NOT_FOUND,
    );
    expect(repo.resumenesDeTarjeta).not.toHaveBeenCalled();
  });

  it('obtener devuelve el resumen de la tarjeta', async () => {
    repo.tarjetaDelUsuario.mockResolvedValue({ tipo: 'Tarjeta de crédito' });
    repo.detalleResumen.mockResolvedValue(resumen);
    await expect(servicio.obtener('u', 't', 'r1')).resolves.toEqual({
      resumen,
    });
  });

  it('obtener responde 404 si el resumen no existe en la tarjeta', async () => {
    repo.tarjetaDelUsuario.mockResolvedValue({ tipo: 'Tarjeta de crédito' });
    repo.detalleResumen.mockResolvedValue(null);
    await expect(servicio.obtener('u', 't', 'r1')).rejects.toThrow(
      new NotFoundException(TarjetaErrorMensaje.STATEMENT_NOT_FOUND),
    );
  });
});
