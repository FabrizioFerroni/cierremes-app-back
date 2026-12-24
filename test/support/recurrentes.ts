import { DataSource } from 'typeorm';
import { RecurrenteMensaje } from '@/api/recurrentes/messages/recurrente.message';

type Cliente = {
  id: string;
  post: (
    url: string,
    cuerpo?: object,
  ) => PromiseLike<{
    status: number;
    body: { data: unknown };
  }>;
};

/**
 * Crea una plantilla por HTTP. POST /recurrentes solo responde el mensaje (como
 * cuentas y categorías), así que el id se lee del repositorio: la última
 * plantilla creada por el usuario.
 */
export async function crearRecurrente(
  db: DataSource,
  p: Cliente,
  cuerpo: object,
): Promise<string> {
  const res = await p.post('/recurrentes', cuerpo);
  expect(res.status).toBe(201);
  expect(res.body.data).toBe(RecurrenteMensaje.CREADA);
  const [fila]: { id: string }[] = await db.query(
    `SELECT id FROM recurrentes WHERE usuario_id = $1
      ORDER BY created_at DESC, id DESC LIMIT 1`,
    [p.id],
  );
  return fila.id;
}
