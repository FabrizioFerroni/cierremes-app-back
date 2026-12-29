import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { AjusteDto } from './ajuste.dto';

// FR-16 (issue #39): validación del DTO de ajustes de saldo. Escritas antes del código.
// Reglas: importe > 0, dirección aumentar|disminuir, motivo obligatorio (no vacío),
// nota opcional, fecha obligatoria.

const base = {
  cuenta_id: '2b8a1f5e-7c3d-4e2a-9f10-5d6c7b8a9e01',
  importe: 50,
  direccion: 'disminuir',
  fecha: new Date('2026-03-10'),
  motivo: 'Corrección por arqueo',
};

const validar = (extra: object = {}): Promise<ValidationError[]> =>
  validate(plainToInstance(AjusteDto, { ...base, ...extra }), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

describe('AjusteDto (FR-16)', () => {
  it('acepta un ajuste válido con motivo', async () => {
    expect(await validar()).toHaveLength(0);
  });

  it('acepta una nota opcional', async () => {
    expect(await validar({ nota: 'según extracto' })).toHaveLength(0);
  });

  it('AC-16.4: rechaza un ajuste sin motivo', async () => {
    expect((await validar({ motivo: undefined })).length).toBeGreaterThan(0);
  });

  it.each([[''], ['   ']])(
    'AC-16.4: rechaza un motivo vacío o solo espacios ("%s")',
    async (motivo) => {
      expect((await validar({ motivo })).length).toBeGreaterThan(0);
    },
  );

  it.each([[0], [-50]])(
    'rechaza un importe que no es positivo (%s)',
    async (importe) => {
      expect((await validar({ importe })).length).toBeGreaterThan(0);
    },
  );

  it.each([['subir'], ['']])(
    'rechaza una dirección distinta de aumentar o disminuir ("%s")',
    async (direccion) => {
      expect((await validar({ direccion })).length).toBeGreaterThan(0);
    },
  );

  it('rechaza una cuenta que no es un UUID', async () => {
    expect((await validar({ cuenta_id: 'no-es-uuid' })).length).toBeGreaterThan(
      0,
    );
  });

  it('rechaza campos fuera del contrato, como categoria_id', async () => {
    expect(
      (await validar({ categoria_id: '6f9619ff-8b86-4d11-b0d4-0c2bf1a4d3e1' }))
        .length,
    ).toBeGreaterThan(0);
  });
});
