# Locators and assertions

## Contents

- Locator preference order
- From MCP snapshot to code
- Refining when more than one element
- Hard cases: iframes, shadow DOM, canvas
- Most used assertions
- Waits

## Preference order

1. `getByRole('button', { name: 'Salvar' })`: what the user and screen readers perceive.
2. `getByLabel('E-mail')`: form fields.
3. `getByPlaceholder('Buscar...')`: when there is no label.
4. `getByText('Pedido confirmado')`: static text.
5. `getByTestId('checkout-total')`: when there is no stable role/name. Configure `testIdAttribute` if the project uses another attribute (e.g. `data-cy`).
6. `locator('css=...')` / XPath: last resort, and comment why.

## From MCP snapshot to code

```
- link "Produtos" [ref=e4]                  → page.getByRole('link', { name: 'Produtos' })
- textbox "Senha" [ref=e9]                  → page.getByLabel('Senha')
- checkbox "Aceito os termos" [ref=e11]     → page.getByRole('checkbox', { name: 'Aceito os termos' })
- combobox "Estado" [ref=e13]               → page.getByLabel('Estado')   // + selectOption
- row "Maria  maria@x.com" [ref=e20]        → page.getByRole('row', { name: /Maria/ })
- heading "Carrinho" [level=2] [ref=e2]     → page.getByRole('heading', { name: 'Carrinho' })
```

The `ref` never goes into code. The exact name text may vary with language; pin `locale` in config.

## Refining when more than one element

Error `strict mode violation` means the locator matched several elements. Choose the most specific:

```ts
// inside a container
const card = page.getByRole('article').filter({ hasText: 'Notebook X' });
await card.getByRole('button', { name: 'Comprar' }).click();

// exact name instead of substring
page.getByRole('button', { name: 'Salvar', exact: true });

// nth only if order is part of the requirement
page.getByRole('listitem').nth(2);
```

## Hard cases

- **iframe**: `page.frameLocator('iframe[title="Pagamento"]').getByLabel('Cartão')`. The MCP snapshot may list frame content partially; confirm with another `browser_snapshot` after focusing the frame.
- **Shadow DOM**: Playwright locators cross open shadow DOM; no special treatment needed.
- **Canvas / charts**: the accessibility tree doesn't see inside. Test the effect (tooltip text, displayed value, request fired) or use `toHaveScreenshot` with tolerance; `--caps=vision` is for exploration only.
- **New tab**: `const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);`
- **Download**: `const [d] = await Promise.all([page.waitForEvent('download'), btn.click()]);`
- **Upload**: `await page.getByLabel('Anexo').setInputFiles('fixtures/doc.pdf');`
- **Native dialog**: register `page.once('dialog', d => d.accept())` **before** the action that opens it.

## Most used assertions

```ts
await expect(locator).toBeVisible();
await expect(locator).toBeHidden();
await expect(locator).toBeEnabled();
await expect(locator).toHaveText('Total: R$ 10,00');      // string or RegExp
await expect(locator).toContainText('R$');
await expect(locator).toHaveValue('maria@exemplo.com');
await expect(locator).toHaveCount(3);
await expect(locator).toHaveAttribute('aria-expanded', 'true');
await expect(page).toHaveURL(/\/pedido\/\d+/);
await expect(page).toHaveTitle(/Meus pedidos/);
await expect.soft(locator).toBeVisible();                  // does not interrupt the test
```

For values that only become ready later (queue, processing): `await expect.poll(() => lerStatus(), { timeout: 15_000 }).toBe('CONCLUIDO');`

## Waits

- Do not use `page.waitForTimeout`. Wait for a state: `await expect(...)`, `page.waitForURL`, `page.waitForResponse`, `locator.waitFor()`.
- `networkidle` is fragile in apps with polling or analytics; prefer waiting for the element that proves the screen finished loading.
