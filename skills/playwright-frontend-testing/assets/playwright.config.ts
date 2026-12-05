import { defineConfig, devices } from '@playwright/test';
import 'dotenv/config';

// URL da aplicação sob teste. Defina BASE_URL no .env ou no CI.
const baseURL = process.env.BASE_URL ?? 'http://localhost:3000';
const authFile = '.auth/user.json';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI, // impede test.only esquecido no CI
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: [['list'], ['html', { open: 'never' }]],

  use: {
    baseURL,
    // Fixe o ambiente para o teste não variar entre máquinas.
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    viewport: { width: 1280, height: 720 },
    // Atributo usado por getByTestId (troque se o projeto usa data-cy, data-test...).
    testIdAttribute: 'data-testid',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [
    // Faz login uma vez e salva a sessão em .auth/user.json
    { name: 'setup', testMatch: /.*\.setup\.ts/ },

    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], storageState: authFile },
      dependencies: ['setup'],
    },
    // Descomente para multi-navegador / mobile:
    // { name: 'firefox', use: { ...devices['Desktop Firefox'], storageState: authFile }, dependencies: ['setup'] },
    // { name: 'webkit',  use: { ...devices['Desktop Safari'],  storageState: authFile }, dependencies: ['setup'] },
    // { name: 'mobile',  use: { ...devices['Pixel 7'],         storageState: authFile }, dependencies: ['setup'] },
  ],

  // Sobe a aplicação local automaticamente (opcional):
  // webServer: { command: 'npm run dev', url: baseURL, reuseExistingServer: !process.env.CI },
});
