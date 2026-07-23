# Test Infrastructure

Comprehensive testing suite for the AIGateway monorepo.

## Directory Structure

```
tests/
├── fixtures/
│   ├── factories.ts          # Data factory functions for test data
│   └── mocks.ts              # Mock implementations (DashboardState, EventBus, etc.)
├── integration/
│   ├── vitest.config.ts      # Vitest config for integration tests
│   ├── package.json           # Standalone deps for integration tests
│   ├── stubs/
│   │   ├── core.ts           # Minimal stubs for @aigateway/core
│   │   └── provider.ts       # Minimal stubs for @aigateway/provider
│   └── enterprise-api.test.ts  # Enterprise API integration tests
├── e2e/
│   ├── playwright.config.ts  # Playwright configuration
│   ├── fixtures/
│   │   └── mock-api.ts       # API mocking for E2E tests
│   ├── pages/                # Page-specific E2E tests
│   │   ├── dashboard.spec.ts
│   │   ├── health.spec.ts
│   │   ├── providers.spec.ts
│   │   ├── config.spec.ts
│   │   ├── api-keys.spec.ts
│   │   ├── audit-log.spec.ts
│   │   ├── live-requests.spec.ts
│   │   ├── traces.spec.ts
│   │   ├── alerts.spec.ts
│   │   ├── metrics.spec.ts
│   │   └── accounts.spec.ts
│   └── cross-cutting/        # Cross-cutting concerns
│       ├── responsive.spec.ts     # Viewport/responsive tests
│       ├── accessibility.spec.ts  # Accessibility (ARIA, keyboard nav)
│       └── performance.spec.ts    # Performance (load time, CLS, DOM size)
└── README.md                 # This file
```

## Running Tests

### Dashboard Unit Tests
```bash
cd apps/dashboard
npm test                    # Run all tests
npm run test:watch          # Watch mode
npm run test:coverage       # With coverage report
```

### Backend Integration Tests
```bash
cd tests/integration
npm install                 # First time only
npx vitest run              # Run all integration tests
npx vitest run --reporter=verbose  # Verbose output
```

### Playwright E2E Tests
```bash
cd tests/e2e
npx playwright install --with-deps  # First time only
npx playwright test                    # Run all browsers
npx playwright test --project=chromium  # Single browser
npx playwright test --ui               # Interactive UI mode
```

### All Tests
```bash
npm run test:integration    # Integration tests (from root)
npm run test:e2e            # E2E tests (from root)
```

## Architecture

### Unit Tests (apps/dashboard/)
- **Framework**: vitest 3.x + jsdom + @testing-library/react
- **Scope**: Individual components and pages
- **Mocking**: vi.mock() for hooks and external modules
- **Coverage**: v8 provider, 60% lines/branches/statements threshold

### Integration Tests (tests/integration/)
- **Framework**: vitest 3.x with Fastify .inject()
- **Scope**: API endpoint behavior via HTTP
- **Stubbing**: @aigateway/core and @aigateway/provider are stubbed to avoid broken monorepo build
- **State**: In-memory EnterpriseState and DashboardState mocks

### E2E Tests (tests/e2e/)
- **Framework**: Playwright
- **Scope**: Full browser rendering of all pages
- **Mocking**: page.route() intercepts all /api/** calls
- **Browsers**: Chromium, Firefox, WebKit, Mobile Chrome, Mobile Safari
- **Responsive**: 4 viewports (375, 768, 1280, 1920px)
- **Accessibility**: Heading hierarchy, duplicate IDs, keyboard navigation, ARIA labels
- **Performance**: Load times, DOM node count, CLS, JavaScript errors

## Test Data

### Factories (tests/fixtures/factories.ts)
All factory functions accept optional `Partial<T>` overrides and use internal counters for deterministic IDs:

| Factory | Description |
|---------|-------------|
| `createGatewayConfig()` | Full GatewayConfig with 3 providers |
| `createAuditLogEntry()` | Audit log entry with timestamps |
| `createStoredApiKey()` | API key with scopes and metadata |
| `createProviderHealthRecord()` | Provider health with latency percentiles |
| `createAlertRule()` | Alert rule with conditions |
| `createAlertEntry()` | Triggered alert instance |
| `createConfigVersion()` | Configuration version with diff |
| `createRecentRequest()` | Recent API request with token counts |

### Mocks (tests/fixtures/mocks.ts)
| Mock | Description |
|------|-------------|
| `createMockDashboardState()` | DashboardStateProvider with 10 audit entries, 5 API keys |
| `createMockRegistry()` | ProviderRegistry with configurable providers |
| `createEnterpriseState()` | Mutable EnterpriseState with alerts, history, versions |
| `MockEventEmitter` | SSE event stream mock with subscribe/emit/cleanup |

## CI/CD

The GitHub Actions workflow (`.github/workflows/test.yml`) runs three parallel jobs:

1. **Unit Tests**: TypeScript check, ESLint, vitest with coverage
2. **Integration Tests**: Build gateway (best-effort), vitest integration suite
3. **E2E Tests**: Playwright across all browsers with artifact upload on failure

All three must pass for the `all-checks-pass` gate job to succeed.
