import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { TarjetaErrorMensaje } from '../messages/tarjetas.messages';
import { TarjetaInterfaceRepository } from '../repository/tarjeta.interface.repository';
import { CompraTarjetaService } from './compra-tarjeta.service';

// FR-15.5 (issue #75, AC-15.8): anulación con nota de crédito. TDD: estos
// tests fallan hasta implementar el flujo nuevo.
//
// Contrato asumido (a confirmar con Larry y Andy; los nombres son propuesta):
//  - Sin cuotas pagadas: se llama repository.anularCompra (lógico, sin DELETE)
//    y NO repository.anularCompraConNotaCredito.
//  - Con cuotas pagadas: se llama repository.anularCompraConNotaCredito UNA vez
//    (la misma llamada persiste compra, cuotas y nota) y el servicio responde
//    409. No se llama anularCompra.
//  - Compra ya anulada o inexistente, o tarjeta ajena/inexistente, o cuenta que
//    no es tarjeta: error, y ninguna escritura.
const TIPO_TARJETA = 'Tarjeta de crédito';
const TIPO_BANCARIA = 'Cuenta Bancaria';

describe('CompraTarjetaService.anular con nota de crédito (unit)', () => {
  const repo = {
    tarjetaDelUsuario: jest.fn(),
    estadoCompra: jest.fn(),
    anularCompra: jest.fn(),
    anularCompraConNotaCredito: jest.fn(),
  };
  // El caché se usa solo para invalidar; cualquier método es un no-op.
  const cache = new Proxy({}, { get: () => jest.fn() }) as CacheLecturaService;
  const servicio = new CompraTarjetaService(
    repo as unknown as TarjetaInterfaceRepository,
    cache,
  );

  const usuarioId = 'usuario-1';
  const tarjetaId = 'tarjeta-1';
  const compraId = 'compra-1';

  beforeEach(() => {
    jest.resetAllMocks();
    repo.tarjetaDelUsuario.mockResolvedValue({ tipo: TIPO_TARJETA });
  });

  it('sin cuotas pagadas: anula de forma lógica y no crea nota', async () => {
    repo.estadoCompra.mockResolvedValue({
      estado: 'activa',
      cuotasPagadas: 0,
    });
    repo.anularCompra.mockResolvedValue(undefined);

    await expect(
      servicio.anular(usuarioId, tarjetaId, compraId),
    ).resolves.toBeDefined();

    expect(repo.anularCompra).toHaveBeenCalledTimes(1);
    expect(repo.anularCompraConNotaCredito).not.toHaveBeenCalled();
  });

  it('con cuotas pagadas: persiste la nota en la misma llamada y responde 409', async () => {
    repo.estadoCompra.mockResolvedValue({
      estado: 'activa',
      cuotasPagadas: 2,
    });
    repo.anularCompraConNotaCredito.mockResolvedValue(undefined);

    await expect(
      servicio.anular(usuarioId, tarjetaId, compraId),
    ).rejects.toThrow(ConflictException);

    expect(repo.anularCompraConNotaCredito).toHaveBeenCalledTimes(1);
    expect(repo.anularCompraConNotaCredito.mock.calls[0][0]).toBe(compraId);
    expect(repo.anularCompra).not.toHaveBeenCalled();
  });

  it('con cuotas pagadas: el 409 menciona la nota de crédito', async () => {
    repo.estadoCompra.mockResolvedValue({
      estado: 'activa',
      cuotasPagadas: 1,
    });
    repo.anularCompraConNotaCredito.mockResolvedValue(undefined);

    await expect(
      servicio.anular(usuarioId, tarjetaId, compraId),
    ).rejects.toThrow(/nota de crédito/i);
  });

  it('compra ya anulada: 409 sin ninguna escritura ni nota nueva', async () => {
    repo.estadoCompra.mockResolvedValue({
      estado: 'anulada',
      cuotasPagadas: 1,
    });

    await expect(
      servicio.anular(usuarioId, tarjetaId, compraId),
    ).rejects.toThrow(ConflictException);

    expect(repo.anularCompra).not.toHaveBeenCalled();
    expect(repo.anularCompraConNotaCredito).not.toHaveBeenCalled();
  });

  it('compra inexistente: 404 sin escrituras', async () => {
    repo.estadoCompra.mockResolvedValue(null);

    await expect(
      servicio.anular(usuarioId, tarjetaId, compraId),
    ).rejects.toThrow(NotFoundException);

    expect(repo.anularCompra).not.toHaveBeenCalled();
    expect(repo.anularCompraConNotaCredito).not.toHaveBeenCalled();
  });

  it('tarjeta inexistente o de otro usuario: 404 sin escrituras', async () => {
    repo.tarjetaDelUsuario.mockResolvedValue(null);

    await expect(
      servicio.anular(usuarioId, tarjetaId, compraId),
    ).rejects.toThrow(
      new NotFoundException(TarjetaErrorMensaje.CARD_NOT_FOUND).message,
    );

    expect(repo.estadoCompra).not.toHaveBeenCalled();
    expect(repo.anularCompra).not.toHaveBeenCalled();
    expect(repo.anularCompraConNotaCredito).not.toHaveBeenCalled();
  });

  it('cuenta que no es tarjeta: 400 sin escrituras', async () => {
    repo.tarjetaDelUsuario.mockResolvedValue({ tipo: TIPO_BANCARIA });

    await expect(
      servicio.anular(usuarioId, tarjetaId, compraId),
    ).rejects.toThrow(BadRequestException);

    expect(repo.estadoCompra).not.toHaveBeenCalled();
    expect(repo.anularCompra).not.toHaveBeenCalled();
    expect(repo.anularCompraConNotaCredito).not.toHaveBeenCalled();
  });
});
