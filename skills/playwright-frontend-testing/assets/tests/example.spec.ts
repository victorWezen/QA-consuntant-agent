import { test, expect } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';

// Estes testes cobrem o próprio login, então começam SEM sessão salva.
test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Login @smoke', () => {
  test('entra no painel com credenciais válidas', async ({ page }) => {
    const login = new LoginPage(page);

    await test.step('abrir a tela de login', async () => {
      await login.goto();
      await expect(login.submit).toBeVisible();
    });

    await test.step('enviar credenciais', async () => {
      await login.login(process.env.E2E_USER!, process.env.E2E_PASSWORD!);
    });

    await test.step('ver o painel', async () => {
      await expect(page).toHaveURL(/dashboard|painel/);
      await expect(page.getByRole('heading', { name: 'Painel' })).toBeVisible();
    });
  });

  test('exibe erro com senha incorreta', async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.login(process.env.E2E_USER!, 'senha-errada-' + Date.now());

    await expect(login.error).toContainText(/inválid|incorret/i);
    await expect(page).toHaveURL(/login/);
  });

  test('bloqueia envio com e-mail vazio', async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.submit.click();

    await expect(login.email).toBeFocused();
    await expect(page).toHaveURL(/login/);
  });
});
