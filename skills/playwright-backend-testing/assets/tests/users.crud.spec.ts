import { z } from 'zod';
import { test, expect } from '../fixtures/api';

// Ajuste ao schema real observado com o MCP (nomes de campos, tipos).
const UserSchema = z.object({
  id: z.union([z.string(), z.number()]),
  name: z.string(),
  email: z.string().email(),
});

const novoUsuario = () => ({
  name: 'Maria Teste',
  email: `maria+${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`,
});

test.describe('API /users', () => {
  test('cria um usuário e consulta o mesmo recurso @smoke', async ({ api, track }) => {
    const payload = novoUsuario();

    const created = await api.post('/users', { data: payload });
    expect(created.status(), await created.text()).toBe(201);

    const user = UserSchema.parse(await created.json());
    track(async () => {
      await api.delete(`/users/${user.id}`);
    });
    expect(user).toMatchObject(payload);

    const fetched = await api.get(`/users/${user.id}`);
    expect(fetched.status(), await fetched.text()).toBe(200);
    expect(await fetched.json()).toMatchObject({ id: user.id, ...payload });
  });

  test('atualiza o nome e mantém o e-mail', async ({ api, track }) => {
    const payload = novoUsuario();
    const created = await api.post('/users', { data: payload });
    expect(created.status(), await created.text()).toBe(201);
    const { id } = UserSchema.parse(await created.json());
    track(async () => {
      await api.delete(`/users/${id}`);
    });

    const updated = await api.patch(`/users/${id}`, { data: { name: 'Maria Atualizada' } });
    expect(updated.status(), await updated.text()).toBe(200);
    expect(await updated.json()).toMatchObject({ name: 'Maria Atualizada', email: payload.email });
  });

  test('remove o usuário e responde 404 depois', async ({ api }) => {
    const created = await api.post('/users', { data: novoUsuario() });
    expect(created.status(), await created.text()).toBe(201);
    const { id } = UserSchema.parse(await created.json());

    const removed = await api.delete(`/users/${id}`);
    expect([200, 204]).toContain(removed.status()); // fixe o status real da sua API

    const after = await api.get(`/users/${id}`);
    expect(after.status()).toBe(404);
  });

  test('rejeita e-mail inválido com erro de validação', async ({ api }) => {
    const res = await api.post('/users', { data: { name: 'Sem Email Valido', email: 'nao-e-email' } });
    // Troque 422 pelo status que a API realmente devolve (400, 422...).
    expect(res.status(), await res.text()).toBe(422);
  });

  test('rejeita e-mail duplicado com conflito', async ({ api, track }) => {
    const payload = novoUsuario();
    const first = await api.post('/users', { data: payload });
    expect(first.status(), await first.text()).toBe(201);
    const { id } = UserSchema.parse(await first.json());
    track(async () => {
      await api.delete(`/users/${id}`);
    });

    const dup = await api.post('/users', { data: payload });
    expect(dup.status(), await dup.text()).toBe(409);
  });

  test('retorna 404 para usuário inexistente', async ({ api }) => {
    const res = await api.get('/users/00000000-0000-0000-0000-000000000000');
    expect(res.status()).toBe(404);
  });
});
