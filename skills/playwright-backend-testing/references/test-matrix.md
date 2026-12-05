# Matriz de casos de teste para APIs

Use como checklist por endpoint; marque só o que faz sentido. Priorize por risco (dinheiro, permissão, dados de terceiros).

## Conteúdo

- Todos os endpoints
- Leitura (GET)
- Criação (POST)
- Atualização (PUT/PATCH)
- Remoção (DELETE)
- Transversais

## Todos os endpoints

| Categoria | Casos |
|---|---|
| Autenticação | sem credencial → 401; credencial inválida/expirada → 401; formato errado do header → 401 |
| Autorização | usuário sem permissão → 403; recurso de **outro** usuário/tenant → 403 ou 404 (veja qual a API usa) |
| Contrato | status documentado; `Content-Type`; campos obrigatórios presentes e com o tipo certo; nenhum campo sensível vazando (senha, hash, token) |
| Formato de erro | corpo de erro consistente (código, mensagem, detalhes por campo) |

## Leitura (GET)

- Recurso existente → 200 e schema.
- Id inexistente → 404; id malformado (texto onde era número) → 400 ou 404, conforme a API.
- Lista: vazia, com um item, com vários; **paginação** (primeira página, última, além do fim, `limit` no teto e acima dele); **ordenação** e **filtros** (um, combinados, sem resultado).
- Campos por `fields`/`expand` se existirem.
- Cache: `ETag`/`Cache-Control`, se fizer parte do contrato.

## Criação (POST)

- Payload mínimo válido → 201 (ou o status real), `Location` se houver, corpo com id.
- Persistência: GET do recurso criado devolve os mesmos dados.
- Campo obrigatório ausente (um por vez) → erro com indicação do campo.
- Tipo errado, string vazia, só espaços, valor acima do máximo, abaixo do mínimo, caracteres especiais/unicode.
- Duplicidade de campo único → 409 (ou o status real).
- Campos desconhecidos: ignorados ou rejeitados? Fixe o comportamento.
- Idempotência: repetir a mesma requisição com `Idempotency-Key`, se a API suporta.

## Atualização (PUT/PATCH)

- Alteração válida → 200/204 e GET confirma.
- PATCH altera só o que foi enviado; PUT substitui (campos omitidos voltam ao padrão?).
- Campos somente leitura (`id`, `createdAt`) não mudam.
- Id inexistente → 404; payload inválido → erro de validação.
- Concorrência otimista (`If-Match`/versão), se existir.

## Remoção (DELETE)

- Existente → 200/204 e GET seguinte → 404.
- Repetir o DELETE → 404 ou 204 (idempotente); fixe qual.
- Recurso com dependências (pedido com itens) → regra de bloqueio ou cascata.

## Transversais

- Tempo de resposta dentro de um orçamento folgado (alerta, não gate rígido; ver `api-patterns.md`).
- Limite de taxa: 429 e `Retry-After` (só se for requisito; cuidado para não derrubar o ambiente).
- Cabeçalhos de segurança relevantes para a API (CORS esperado, `X-Content-Type-Options`).
- Fluxos compostos: criar → ler → atualizar → apagar na ordem de negócio, num único teste, quando o fluxo é o requisito.
