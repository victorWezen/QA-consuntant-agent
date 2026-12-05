import { test as base, expect, type APIRequestContext } from '@playwright/test';

type Cleanup = () => Promise<void>;

type TestFixtures = {
  /** Cliente HTTP já autenticado (Bearer). */
  api: APIRequestContext;
  /** Registra uma limpeza; roda ao final do teste, mesmo se ele falhar, na ordem inversa. */
  track: (cleanup: Cleanup) => void;
};

type WorkerFixtures = {
  /** Token obtido uma vez por worker. */
  token: string;
};

export const test = base.extend<TestFixtures, WorkerFixtures>({
  token: [
    async ({ playwright }, use) => {
      // Ajuste a rota e os nomes dos campos ao que a API realmente usa (descubra com o MCP).
      const ctx = await playwright.request.newContext({ baseURL: process.env.API_BASE_URL });
      const res = await ctx.post(process.env.AUTH_PATH ?? '/auth/login', {
        data: { email: process.env.API_USER, password: process.env.API_PASSWORD },
      });
      // Não imprime o corpo inteiro: pode conter dados sensíveis.
      expect(res.ok(), `login falhou com status ${res.status()}`).toBeTruthy();
      const body = await res.json();
      const token = body.token ?? body.access_token;
      expect(token, 'resposta de login sem token').toBeTruthy();
      await ctx.dispose();
      await use(token);
    },
    { scope: 'worker' },
  ],

  api: async ({ playwright, token }, use) => {
    const ctx = await playwright.request.newContext({
      baseURL: process.env.API_BASE_URL,
      extraHTTPHeaders: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    await use(ctx);
    await ctx.dispose();
  },

  track: async ({}, use) => {
    const cleanups: Cleanup[] = [];
    await use((fn) => {
      cleanups.push(fn);
    });
    for (const fn of cleanups.reverse()) {
      await fn().catch(() => {
        /* limpeza é "melhor esforço"; não mascara a falha original do teste */
      });
    }
  },
});

export { expect };
