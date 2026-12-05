# Padrões de código para testes de API com Playwright

## Conteúdo

- Autenticação (Bearer por login, API key, cookie, client credentials)
- Validação de schema com zod
- Paginação
- Multipart / upload
- Polling de processamento assíncrono
- Orçamento de tempo de resposta
- Ler OpenAPI para gerar casos
- Variáveis de ambiente

## Autenticação

**Bearer por login** (já implementado em `assets/fixtures/api.ts`): faz login uma vez por worker e injeta `Authorization` num `APIRequestContext`.

**API key** (sem login):

```ts
const ctx = await playwright.request.newContext({
  baseURL: process.env.API_BASE_URL,
  extraHTTPHeaders: { 'X-API-Key': process.env.API_KEY! },
});
```

**Cookie de sessão**: o `APIRequestContext` guarda cookies de respostas `Set-Cookie` automaticamente. Faça o login com `ctx.post('/login', ...)` e reutilize o mesmo `ctx`. Para persistir: `await ctx.storageState({ path: '.auth/api.json' })`.

**OAuth2 client credentials**:

```ts
const res = await request.post(process.env.TOKEN_URL!, {
  form: {
    grant_type: 'client_credentials',
    client_id: process.env.CLIENT_ID!,
    client_secret: process.env.CLIENT_SECRET!,
  },
});
expect(res.ok()).toBeTruthy();
const { access_token } = await res.json();
```

## Validação de schema com zod

```ts
import { z } from 'zod';

const Pedido = z.object({
  id: z.union([z.string(), z.number()]),
  status: z.enum(['ABERTO', 'PAGO', 'CANCELADO']),
  total: z.number().nonnegative(),
  itens: z.array(z.object({ sku: z.string(), qtd: z.number().int().positive() })),
});

const body = Pedido.parse(await res.json()); // lança com o caminho do campo inválido
```

Use `.strict()` apenas se o contrato proíbe campos extras. `z.infer<typeof Pedido>` dá o tipo TypeScript de graça. Alternativa sem dependência extra: `expect(body).toMatchObject({...})` com `expect.any(String)`.

## Paginação

```ts
test('percorre todas as páginas sem repetir itens', async ({ api }) => {
  const ids = new Set<string>();
  let page = 1;
  for (;;) {
    const res = await api.get('/pedidos', { params: { page, limit: 50 } });
    expect(res.status(), await res.text()).toBe(200);
    const { data, hasNext } = await res.json();
    for (const item of data) {
      expect(ids.has(item.id), `id repetido: ${item.id}`).toBe(false);
      ids.add(item.id);
    }
    if (!hasNext || page >= 100) break; // trava de segurança
    page++;
  }
  expect(ids.size).toBeGreaterThan(0);
});
```

Adapte aos nomes reais (`page/limit`, `cursor`, `offset`) observados via MCP.

## Multipart / upload

```ts
import fs from 'node:fs';

const res = await api.post('/anexos', {
  multipart: {
    descricao: 'Contrato assinado',
    arquivo: { name: 'contrato.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync('fixtures/contrato.pdf') },
  },
});
expect(res.status()).toBe(201);
```

## Polling de processamento assíncrono

```ts
const criado = await (await api.post('/relatorios', { data: { tipo: 'mensal' } })).json();

await expect
  .poll(async () => (await (await api.get(`/relatorios/${criado.id}`)).json()).status, {
    timeout: 30_000,
    intervals: [500, 1000, 2000],
    message: 'relatório não concluiu a tempo',
  })
  .toBe('CONCLUIDO');
```

## Orçamento de tempo de resposta

Meça, mas não deixe um pico de rede quebrar o teste funcional: use `expect.soft` com folga e rode o teste de tempo num projeto/tag à parte.

```ts
const t0 = Date.now();
const res = await api.get('/produtos');
expect.soft(Date.now() - t0, 'GET /produtos lento').toBeLessThan(1500);
```

Teste de carga de verdade é outro escopo (k6, Artillery).

## Ler OpenAPI para gerar casos

`python scripts/openapi_to_matrix.py openapi.json` lista cada operação com parâmetros, exigência de autenticação, respostas documentadas e casos sugeridos. Use a saída como esqueleto e **confirme cada status contra a API real** com o MCP antes de afirmá-lo no teste.

## Variáveis de ambiente

| Variável | Uso |
|---|---|
| `API_BASE_URL` | URL base (ex.: `https://staging.api.exemplo.com`) |
| `API_USER`, `API_PASSWORD` | credenciais de teste para o login |
| `AUTH_PATH` | rota de login (padrão `/auth/login`) |
| `API_KEY` | quando a API usa chave |

No CI, injete como secrets. Nunca versione o `.env`.
