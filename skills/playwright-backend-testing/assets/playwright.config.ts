import { defineConfig } from '@playwright/test';
import 'dotenv/config';

// Testes de API não abrem navegador: não é preciso `npx playwright install`.
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0, // retry só para falha de rede; asserção errada não se resolve repetindo
  workers: process.env.CI ? 2 : undefined,
  timeout: 30_000,
  reporter: [['list'], ['html', { open: 'never' }]],

  use: {
    // Todas as chamadas usam caminhos relativos: api.get('/users')
    baseURL: process.env.API_BASE_URL,
    extraHTTPHeaders: { Accept: 'application/json' },
    // NÃO coloque Authorization aqui: a fixture `request` precisa ficar sem credencial
    // para os testes de 401. O token entra na fixture `api` (fixtures/api.ts).
  },

  projects: [{ name: 'api' }],
});
