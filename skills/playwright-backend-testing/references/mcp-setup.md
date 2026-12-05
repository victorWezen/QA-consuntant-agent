# Configuração do MCP de API do Playwright

Pacote: `@executeautomation/playwright-mcp-server` (comunitário, licença MIT).
Repositório: https://github.com/executeautomation/mcp-playwright
Documentação das ferramentas de API: https://executeautomation.github.io/mcp-playwright/docs/playwright-api/Supported-Tools

Observação: este **não** é o servidor oficial da Microsoft (`@playwright/mcp`, usado na skill de front). É um servidor de terceiros: confira o repositório e **fixe uma versão** antes de usar em ambiente corporativo.

Requisito: Node.js no computador do usuário.

## Conteúdo

- Configuração
- Ferramentas de API
- Autenticação nas chamadas
- Limitações
- Dois servidores Playwright ao mesmo tempo

## Configuração

```json
{
  "mcpServers": {
    "playwright-api": {
      "command": "npx",
      "args": ["-y", "@executeautomation/playwright-mcp-server"]
    }
  }
}
```

- **Claude Code**: `claude mcp add --transport stdio playwright-api npx @executeautomation/playwright-mcp-server`
- **Claude Desktop**: cole o JSON em *Settings → Developer → Edit Config* e reinicie.
- **Docker**: imagem `mcp/mcp-playwright` (catálogo do Docker MCP Toolkit).

## Ferramentas de API

| Ferramenta | Uso |
|---|---|
| `playwright_get` | GET; devolve status e corpo. |
| `playwright_post` | POST; corpo em `value` (string JSON). |
| `playwright_put` | PUT; corpo em `value`. |
| `playwright_patch` | PATCH; corpo em `value`. |
| `playwright_delete` | DELETE. |

Parâmetros opcionais que o servidor documenta: `headers` (objeto) e `token` (Bearer). O schema exato muda entre versões; leia o que o cliente MCP expõe.

O mesmo servidor também traz ferramentas de navegador (`playwright_navigate`, `playwright_click`...). **Não as use na skill de back-end.** Chamadas de API não precisam abrir navegador.

## Autenticação nas chamadas

- Bearer/JWT: parâmetro `token` (o servidor injeta `Authorization: Bearer ...`).
- API key ou outro esquema: parâmetro `headers`, por exemplo `{"X-API-Key": "..."}`.
- Cookie de sessão: envie em `headers` (`Cookie`) se necessário.

Tokens passados ao MCP aparecem no histórico da conversa. Use credencial de teste, de curta duração e com o mínimo de permissão.

## Limitações

A documentação do servidor informa que ele ainda não é maduro para OAuth, multipart, entrada binária e requisições complexas. Nesses casos:

1. Obtenha o token por outro caminho (ex.: o usuário cola um token de teste; ou o login simples por `playwright_post`).
2. Explore com o MCP o que ele alcança.
3. Valide o restante rodando o spec com `npx playwright test`; o `APIRequestContext` do Playwright suporta multipart, cookies, redirecionamentos e tudo mais (ver `api-patterns.md`).

## Dois servidores Playwright ao mesmo tempo

Se o usuário também usa a skill `playwright-frontend-testing`, mantenha dois servidores com nomes distintos:

- `playwright`: `@playwright/mcp` (navegador, front).
- `playwright-api`: este (HTTP, back).

Os nomes de ferramentas ficam prefixados pelo nome do servidor, então não colidem.
