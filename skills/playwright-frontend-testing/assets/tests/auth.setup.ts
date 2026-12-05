import { test as setup, expect } from '@playwright/test';

const authFile = '.auth/user.json';

// Ajuste os locators à tela real (descubra-os com browser_snapshot no MCP).
setup('autenticar usuário de teste', async ({ page }) => {
  const user = process.env.E2E_USER;
  const password = process.env.E2E_PASSWORD;
  if (!user || !password) {
    throw new Error('Defina E2E_USER e E2E_PASSWORD no .env (ou nos secrets do CI).');
  }

  await page.goto('/login');
  await page.getByLabel('E-mail').fill(user);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();

  // Prova de que o login terminou antes de salvar a sessão.
  await expect(page.getByRole('heading', { name: 'Painel' })).toBeVisible();

  await page.context().storageState({ path: authFile });
});
