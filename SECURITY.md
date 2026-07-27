# Security Policy

## Supported Versions

| Version | Supported          |
|---------|--------------------|
| 1.0.x   | :white_check_mark: |
| < 1.0   | :x:                |

## Reporting a Vulnerability

If you discover a security vulnerability in AIGateway, please report it responsibly.

**DO NOT** open a public GitHub issue for security vulnerabilities.

### How to Report

1. **Email**: Send a report to the maintainers (see [CODEOWNERS](.github/CODEOWNERS))
2. **GitHub Security Advisories**: Use the [Security Advisories](https://github.com/KUNAL3369/AI-Gateway/security/advisories/new) feature

### What to Include

- Description of the vulnerability
- Steps to reproduce
- Potential impact assessment
- Suggested fix (if any)

### Response Timeline

- **Acknowledgment**: Within 48 hours
- **Initial assessment**: Within 5 business days
- **Fix timeline**: Depends on severity, typically 1-2 weeks
- **Disclosure**: Coordinated disclosure after fix is available

### Scope

The following are in scope:
- Authentication and authorization bypasses
- SQL injection, command injection, XSS
- Remote code execution
- Path traversal
- CSRF vulnerabilities
- Security-relevant misconfigurations
- Supply chain vulnerabilities in dependencies

### Out of Scope

- Denial of service (DoS) attacks
- Social engineering
- Physical attacks
- Issues in third-party dependencies (report upstream)

## Security Best Practices

When deploying AIGateway:

1. **Always use HTTPS** in production
2. **Rotate API keys** regularly
3. **Use environment variables** for secrets (never hardcode)
4. **Enable rate limiting** to prevent abuse
5. **Keep dependencies updated** (enable Dependabot)
6. **Run security audits**: `npm audit` and `pip audit`
7. **Use non-root containers** (Docker image runs as uid 1001)
8. **Enable audit logging** for compliance

## Authentication

AIGateway supports multiple authentication methods:
- API Key (SHA-256 hashed, timing-safe comparison)
- JWT tokens
- OAuth2 (extension point)
- SSO (SAML/OIDC)

All authentication uses constant-time comparison to prevent timing attacks.

## Dependency Security

- Dependabot is configured for automated dependency updates
- CodeQL analysis runs on pull requests
- `npm audit` is run as part of CI
- Container scanning is recommended in CI/CD
