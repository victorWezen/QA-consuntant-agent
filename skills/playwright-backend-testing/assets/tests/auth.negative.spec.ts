import { test, expect } from '@playwright/test';

// A fixture `request` padrão NÃO envia credencial (a config não define Authorization),
// então serve para provar que a API protege os recursos.
test.describe('Autenticação e autorização @smoke', () => {
  test('nega acesso sem token', async ({ request }) => {
    const res = await request.get('/users');
    expect(res.status()).toBe(401);
  });

  test('nega acesso com token inválido', async ({ request }) => {
    const res = await request.get('/users', {
      headers: { Authorization: 'Bearer token-invalido' },
    });
    expect(res.status()).toBe(401);
  });

  test('não vaza detalhes internos no erro 401', async ({ request }) => {
    const res = await request.get('/users');
    const text = await res.text();
    expect(text).not.toMatch(/stack|trace|at\s+\S+\s+\(/i);
  });
});
