# Debugging and flaky tests

## Contents

- Triage by symptom
- Reproduce with MCP
- Trace Viewer
- Flaky test checklist

## Triage by symptom

| Symptom | Likely cause | What to do |
|---|---|---|
| `strict mode violation ... resolved to N elements` | Ambiguous locator | Refine with `filter`, `exact: true` or container (see `locators-and-assertions.md`). |
| `Timeout ... waiting for locator` | Name/role changed, element in iframe, page didn't load, request failed | `browser_snapshot` at failure point; check `browser_network_requests` for 4xx/5xx. |
| `element intercepts pointer events` / "not clickable" | Cookie banner, modal, loading overlay | Treat banner in a fixture or `beforeEach`; wait for overlay to disappear with `expect(...).toBeHidden()`. |
| Passes locally and fails in CI | Viewport, locale, timezone, speed, data | Pin `locale`, `timezoneId` and `viewport` in config; run headless locally; compare trace. |
| Passes sometimes | Race between click and handler, animation, shared data between tests | Web-first assertion before acting; isolate data; `--repeat-each=10` to reproduce. |
| Falls back to login screen mid-test | `storageState` expired or invalidated by another test | Regenerate in project `setup`; avoid logout in tests that share session. |
| Text doesn't match | Language, currency/date formatting | Pin `locale`; use RegExp or `getByTestId` for formatted values. |
| Test changes data and breaks next one | Lack of isolation | Unique data per test and cleanup in fixture; don't depend on order. |
| `Target page, context or browser has been closed` | Test finished before a pending promise | Missing `await` on some call. |

## Reproduce with MCP

1. `browser_navigate` to the same URL/state at failure point (use `--storage-state` to already be logged in).
2. `browser_snapshot` and compare with what the locator expected.
3. `browser_console_messages` and `browser_network_requests` for JS errors and failed calls.
4. Fix locator or flow, redo the step in MCP to confirm, and only then change the spec.

## Trace Viewer

```bash
npx playwright test --trace on
npx playwright show-trace test-results/<folder>/trace.zip
```

Shows each action, DOM before/after, network and console. It's the fastest way to understand a CI failure. With `trace: 'on-first-retry'` in config, trace is generated only when needed.

## Flaky test checklist

- [ ] No `waitForTimeout` nor `networkidle` as crutch.
- [ ] Every assertion is web-first (`await expect(locator)...`).
- [ ] Unique data per execution and per test.
- [ ] No order dependency between tests.
- [ ] Third-party services mocked.
- [ ] `locale`, `timezoneId`, `viewport` pinned.
- [ ] Passed 5 times in a row with `--repeat-each=5` and in parallel.
