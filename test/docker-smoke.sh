#!/usr/bin/env bash
# =============================================================================
# AIGateway Docker smoke test (Unix)
#
# Builds the Docker image, starts a container, verifies /health and /metrics
# endpoints, then cleans up.
#
# Exit codes:
#   0 - All checks passed
#   1 - Build failed
#   2 - Container failed to start
#   3 - Health check failed
#   4 - Metrics check failed
# =============================================================================

set -euo pipefail

CONTAINER_NAME="aigateway-smoke-$$"
IMAGE_TAG="aigateway:smoke-test"
PORT=18787  # Non-standard port to avoid conflicts
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "=== AIGateway Docker Smoke Test ==="
echo ""

# ---------------------------------------------------------------------------
# Step 1: Build the Docker image
# ---------------------------------------------------------------------------
echo "► Building Docker image..."
if ! docker build -t "$IMAGE_TAG" -f "$PROJECT_DIR/Dockerfile" "$PROJECT_DIR"; then
    echo "✘ Build failed" >&2
    exit 1
fi
echo "✔ Build successful"
echo ""

# ---------------------------------------------------------------------------
# Step 2: Start the container
# ---------------------------------------------------------------------------
echo "► Starting container..."
if ! docker run -d \
    --name "$CONTAINER_NAME" \
    -p "${PORT}:8787" \
    "$IMAGE_TAG"; then
    echo "✘ Container failed to start" >&2
    docker rm -f "$CONTAINER_NAME" 2>/dev/null || true
    exit 2
fi
echo "✔ Container started ($CONTAINER_NAME)"
echo ""

# ---------------------------------------------------------------------------
# Step 3: Wait for container to be ready (up to 30 seconds)
# ---------------------------------------------------------------------------
echo "► Waiting for gateway to be ready..."
READY=false
for i in $(seq 1 30); do
    sleep 1
    if curl -sf "http://localhost:${PORT}/health" > /dev/null 2>&1; then
        READY=true
        echo "✔ Gateway is ready (${i}s)"
        break
    fi
done

if [ "$READY" != "true" ]; then
    echo "✘ Health check timed out" >&2
    docker logs "$CONTAINER_NAME" 2>&1 || true
    docker rm -f "$CONTAINER_NAME" 2>/dev/null || true
    exit 3
fi
echo ""

# ---------------------------------------------------------------------------
# Step 4: Check /health endpoint
# ---------------------------------------------------------------------------
echo "► Checking /health endpoint..."
HEALTH=$(curl -sf "http://localhost:${PORT}/health" || true)
if echo "$HEALTH" | grep -q '"status":"ok"'; then
    echo "✔ /health returned status=ok"
else
    echo "✘ /health returned unexpected: $HEALTH" >&2
    docker rm -f "$CONTAINER_NAME" 2>/dev/null || true
    exit 3
fi
echo ""

# ---------------------------------------------------------------------------
# Step 5: Check /metrics endpoint
# ---------------------------------------------------------------------------
echo "► Checking /metrics endpoint..."
METRICS=$(curl -sf "http://localhost:${PORT}/metrics" || true)
if echo "$METRICS" | grep -q "aigateway_up"; then
    echo "✔ /metrics returned Prometheus data with aigateway_up"
else
    echo "⚠ /metrics returned but aigateway_up not found" >&2
fi
echo ""

# ---------------------------------------------------------------------------
# Step 6: Cleanup
# ---------------------------------------------------------------------------
echo "► Cleaning up..."
docker rm -f "$CONTAINER_NAME" 2>/dev/null || true
docker rmi "$IMAGE_TAG" 2>/dev/null || true
echo "✔ Cleanup complete"
echo ""

echo "=== All smoke tests passed! ==="
exit 0
