# Release Checklist — AIGateway

## Pre-Release

### Code Quality
- [ ] All CI checks pass on `main` branch
- [ ] No open high/critical security advisories
- [ ] All dependencies are up to date (Dependabot)
- [ ] CodeQL analysis clean
- [ ] No failing tests in any suite

### Version Management
- [ ] Update `package.json` version (root + all workspace packages)
- [ ] Update `CHANGELOG.md` with new version entry
- [ ] Verify version consistency across:
  - [ ] Root `package.json`
  - [ ] `apps/gateway/package.json`
  - [ ] `libs/core/package.json`
  - [ ] `libs/provider/package.json`
  - [ ] `libs/shared/package.json`
  - [ ] `sdks/typescript/package.json`
  - [ ] `sdks/python/pyproject.toml`
  - [ ] `sdks/java/pom.xml`
  - [ ] `sdks/dotnet/src/AIGateway/AIGateway.csproj`

### Testing
- [ ] Build succeeds: `npm run build`
- [ ] Type check passes: `npm run typecheck`
- [ ] Core unit tests pass: `npm test`
- [ ] Dashboard unit tests pass: `npm run test:unit`
- [ ] Integration tests pass: `npm run test:integration`
- [ ] E2E tests pass: `npm run test:e2e`
- [ ] Docker image builds: `docker build -t aigateway:vX.Y.Z .`
- [ ] Docker Compose smoke test: `docker compose up -d && curl http://localhost:8787/health/live`

### Documentation
- [ ] README.md updated with new features/changes
- [ ] CHANGELOG.md entry is complete
- [ ] API documentation updated (if API changes)
- [ ] Deployment docs updated (if deployment changes)
- [ ] Migration guide updated (if breaking changes)

## Release

### Git Operations
- [ ] All changes committed to `main`
- [ ] Create and push version tag:
  ```bash
  git tag -a v1.0.0 -m "Release v1.0.0"
  git push origin v1.0.0
  ```

### Automated (triggered by tag push)
- [ ] GitHub Actions Release workflow runs
- [ ] GitHub Release is created with release notes
- [ ] Docker image is built and pushed to GHCR

### Manual (if credentials available)
- [ ] npm publish: `cd sdks/typescript && npm publish`
- [ ] PyPI publish: `cd sdks/python && python -m build && twine upload dist/*`
- [ ] NuGet publish: `cd sdks/dotnet && dotnet pack && dotnet nuget push`
- [ ] Maven publish: `cd sdks/java && mvn deploy`

## Post-Release

### Verification
- [ ] GitHub Release page shows correct release notes
- [ ] Docker image is available: `ghcr.io/kunal3369/ai-gateway:v1.0.0`
- [ ] Docker image runs: `docker run -p 8787:8787 ghcr.io/kunal3369/ai-gateway:v1.0.0`
- [ ] Health endpoint responds: `curl http://localhost:8787/health/live`
- [ ] Version endpoint shows correct version: `curl http://localhost:8787/version`

### Communication
- [ ] Announce release in GitHub Discussions (if enabled)
- [ ] Update documentation site (if applicable)
- [ ] Notify users of breaking changes (if any)

### Monitoring
- [ ] Monitor GitHub Issues for regressions
- [ ] Monitor CI/CD for post-release failures
- [ ] Check container registry for image availability

## Rollback

### If Critical Bug Found
1. **Immediate**: Revert to previous version tag
   ```bash
   git checkout v0.9.0  # Previous stable version
   git tag -d v1.0.0    # Delete broken tag locally
   git push origin :refs/tags/v1.0.0  # Delete broken tag remotely
   ```

2. **Hotfix**: Create hotfix branch from previous version
   ```bash
   git checkout -b hotfix/fix-critical-bug v0.9.0
   # Apply fix
   git commit -m "fix: critical bug description"
   git tag -a v1.0.1 -m "Hotfix v1.0.1"
   git push origin hotfix/fix-critical-bug --tags
   ```

3. **Communication**: Notify users of rollback and hotfix timeline

## Hotfix Process

### For Urgent Fixes
1. Create hotfix branch from latest release tag
   ```bash
   git checkout -b hotfix/urgent-fix v1.0.0
   ```

2. Apply minimal fix
   - Keep changes small and focused
   - Add regression test
   - Update CHANGELOG.md

3. Test thoroughly
   ```bash
   npm run build
   npm test
   npm run test:integration
   ```

4. Create patch release
   ```bash
   git commit -m "fix: urgent description"
   git tag -a v1.0.1 -m "Hotfix v1.0.1"
   git push origin hotfix/urgent-fix --tags
   ```

5. Merge hotfix back to `main`
   ```bash
   git checkout main
   git merge hotfix/urgent-fix
   git push origin main
   ```

## Version Numbering

Follow [Semantic Versioning](https://semver.org/):

- **MAJOR** (X.0.0): Breaking changes
- **MINOR** (0.X.0): New features (backward compatible)
- **PATCH** (0.0.X): Bug fixes (backward compatible)

### Pre-release Identifiers
- `-alpha.N`: Early development
- `-beta.N`: Feature complete, testing
- `-rc.N`: Release candidate

## Release Cadence

- **Patch releases**: As needed for critical fixes
- **Minor releases**: Every 2-4 weeks with new features
- **Major releases**: Every 6-12 months with breaking changes
