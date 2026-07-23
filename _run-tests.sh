#!/bin/bash
cd "/d/Claude Project/OnGoing TASK/AIGateway"
node --test apps/gateway/dist/orchestrator/orchestrator.test.js apps/gateway/dist/bootstrap/bootstrap.test.js apps/gateway/dist/server/server.test.js apps/gateway/dist/server/streaming.test.js apps/gateway/dist/server/schemas.test.js apps/gateway/dist/server/plugins.test.js apps/gateway/dist/server/openapi.test.js apps/gateway/dist/server/metrics.test.js apps/gateway/dist/server/routes/enterprise.test.js apps/gateway/dist/cache/cache.test.js apps/gateway/dist/storage/sqlite/sqlite.test.js apps/gateway/dist/storage/redis/redis.test.js apps/gateway/dist/cli/cli.test.js
echo "=== Test run complete ==="
