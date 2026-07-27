# Contributing to AIGateway

Thank you for your interest in contributing to AIGateway! This document provides guidelines and instructions for contributing.

## Code of Conduct

This project and everyone participating in it is governed by our [Code of Conduct](CODE_OF_CONDUCT.md). By participating, you are expected to uphold this code.

## How to Contribute

### Reporting Bugs

1. Check [existing issues](https://github.com/KUNAL3369/AI-Gateway/issues) to avoid duplicates
2. Open a new issue using the **Bug Report** template
3. Include:
   - Steps to reproduce
   - Expected behavior
   - Actual behavior
   - Environment details (OS, Node.js version, etc.)

### Suggesting Features

1. Check [existing issues](https://github.com/KUNAL3369/AI-Gateway/issues) and [discussions](https://github.com/KUNAL3369/AI-Gateway/discussions)
2. Open a new issue using the **Feature Request** template
3. Describe the use case and expected behavior

### Pull Requests

1. Fork the repository
2. Create a feature branch from `main`:
   ```bash
   git checkout -b feat/my-feature
   ```
3. Make your changes following the coding standards
4. Write or update tests
5. Ensure all tests pass:
   ```bash
   npm install
   npm run build
   npm test
   ```
6. Commit with a descriptive message:
   ```bash
   git commit -m "feat: add new routing strategy"
   ```
7. Push to your fork:
   ```bash
   git push origin feat/my-feature
   ```
8. Open a Pull Request against `main`

## Development Setup

### Prerequisites

- Node.js >= 22.0.0
- npm >= 10.0.0
- Docker (optional, for container testing)

### Getting Started

```bash
# Clone the repository
git clone https://github.com/KUNAL3369/AI-Gateway.git
cd AI-Gateway

# Install dependencies
npm install

# Build all packages
npm run build

# Run tests
npm test
```

### Project Structure

```
apps/
  gateway/           # Fastify server, CLI
  dashboard/         # React admin dashboard
libs/
  core/              # Domain logic, ports, adapters
  provider/          # Provider SDK (7 adapters)
  shared/            # Shared types (Result, etc.)
sdks/
  typescript/        # @aigateway/client
  python/            # aigateway-client
  go/                # github.com/aigateway/go-client
  java/              # com.aigateway:aigateway-sdk
  dotnet/            # AIGateway.SDK
tests/
  integration/       # API integration tests
  e2e/               # Playwright E2E tests
```

## Coding Standards

### TypeScript

- Use strict TypeScript (`strict: true` in tsconfig)
- Prefer immutable data patterns
- Use meaningful variable and function names
- Keep functions under 50 lines
- Handle errors explicitly

### Commit Messages

Follow [Conventional Commits](https://www.conventionalcommits.org/):

- `feat:` New feature
- `fix:` Bug fix
- `refactor:` Code refactoring
- `docs:` Documentation
- `test:` Adding tests
- `chore:` Maintenance
- `perf:` Performance improvement
- `ci:` CI/CD changes

### Testing

- Write unit tests for new functionality
- Maintain 80%+ test coverage
- Use Arrange-Act-Assert pattern
- Write descriptive test names

## Pull Request Guidelines

### Before Submitting

- [ ] Code builds without errors (`npm run build`)
- [ ] All tests pass (`npm test`)
- [ ] TypeScript types are correct (`npm run typecheck`)
- [ ] No new warnings or errors
- [ ] Tests cover new functionality
- [ ] Documentation is updated (if applicable)

### PR Description

Include:
- Summary of changes
- Motivation and context
- Type of change (bug fix, feature, refactor, etc.)
- Testing performed
- Checklist completion

### Review Process

1. Automated CI checks must pass
2. At least one maintainer review required
3. Address review feedback
4. Squash and merge

## License

By contributing to AIGateway, you agree that your contributions will be licensed under the [MIT License](LICENSE).
