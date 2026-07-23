<#
.SYNOPSIS
    AIGateway Docker smoke test. Builds the image, starts a container,
    verifies /health and /metrics endpoints, then cleans up.

.DESCRIPTION
    Use this script to verify the Docker image builds and the gateway
    starts correctly inside a container.

    Exit codes:
        0 - All checks passed
        1 - Build failed
        2 - Container failed to start
        3 - Health check failed
        4 - Metrics check failed

.EXAMPLE
    .\test\docker-smoke.ps1
#>

$ErrorActionPreference = "Stop"
$CONTAINER_NAME = "aigateway-smoke-$(Get-Random -Maximum 99999)"
$IMAGE_TAG = "aigateway:smoke-test"
$PORT = 18787  # Use non-standard port to avoid conflicts

Write-Host "=== AIGateway Docker Smoke Test ===" -ForegroundColor Cyan
Write-Host ""

# ---------------------------------------------------------------------------
# Step 1: Build the Docker image
# ---------------------------------------------------------------------------
Write-Host "► Building Docker image..." -ForegroundColor Yellow
$buildOutput = docker build -t $IMAGE_TAG -f Dockerfile . 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "✘ Build failed:" -ForegroundColor Red
    Write-Host $buildOutput
    exit 1
}
Write-Host "✔ Build successful" -ForegroundColor Green
Write-Host ""

# ---------------------------------------------------------------------------
# Step 2: Start the container
# ---------------------------------------------------------------------------
Write-Host "► Starting container..." -ForegroundColor Yellow
$runOutput = docker run -d `
    --name $CONTAINER_NAME `
    -p ${PORT}:8787 `
    $IMAGE_TAG 2>&1

if ($LASTEXITCODE -ne 0) {
    Write-Host "✘ Container failed to start:" -ForegroundColor Red
    Write-Host $runOutput
    docker rm -f $CONTAINER_NAME 2>$null
    exit 2
}

Write-Host "✔ Container started ($CONTAINER_NAME)" -ForegroundColor Green
Write-Host ""

# ---------------------------------------------------------------------------
# Step 3: Wait for container to be ready (up to 30 seconds)
# ---------------------------------------------------------------------------
Write-Host "► Waiting for gateway to be ready..." -ForegroundColor Yellow
$ready = $false
for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 1
    try {
        $response = Invoke-WebRequest -Uri "http://localhost:${PORT}/health" -UseBasicParsing -TimeoutSec 2
        if ($response.StatusCode -eq 200) {
            $ready = $true
            Write-Host "✔ Gateway is ready (${i}s)" -ForegroundColor Green
            break
        }
    } catch {
        # Not ready yet
    }
}

if (-not $ready) {
    Write-Host "✘ Health check timed out" -ForegroundColor Red
    docker logs $CONTAINER_NAME 2>&1
    docker rm -f $CONTAINER_NAME 2>$null
    exit 3
}
Write-Host ""

# ---------------------------------------------------------------------------
# Step 4: Check /health endpoint
# ---------------------------------------------------------------------------
Write-Host "► Checking /health endpoint..." -ForegroundColor Yellow
try {
    $health = Invoke-WebRequest -Uri "http://localhost:${PORT}/health" -UseBasicParsing
    $healthContent = $health.Content | ConvertFrom-Json
    if ($healthContent.status -eq "ok") {
        Write-Host "✔ /health returned status=ok" -ForegroundColor Green
    } else {
        Write-Host "✘ /health returned unexpected status: $($healthContent.status)" -ForegroundColor Red
        docker rm -f $CONTAINER_NAME 2>$null
        exit 3
    }
} catch {
    Write-Host "✘ /health request failed: $_" -ForegroundColor Red
    docker rm -f $CONTAINER_NAME 2>$null
    exit 3
}
Write-Host ""

# ---------------------------------------------------------------------------
# Step 5: Check /metrics endpoint
# ---------------------------------------------------------------------------
Write-Host "► Checking /metrics endpoint..." -ForegroundColor Yellow
try {
    $metrics = Invoke-WebRequest -Uri "http://localhost:${PORT}/metrics" -UseBasicParsing
    $metricsText = $metrics.Content
    if ($metricsText -match "aigateway_up") {
        Write-Host "✔ /metrics returned Prometheus data with aigateway_up" -ForegroundColor Green
    } else {
        Write-Host "⚠ /metrics returned data but aigateway_up not found" -ForegroundColor Yellow
    }
} catch {
    Write-Host "✘ /metrics request failed: $_" -ForegroundColor Red
    docker rm -f $CONTAINER_NAME 2>$null
    exit 4
}
Write-Host ""

# ---------------------------------------------------------------------------
# Step 6: Cleanup
# ---------------------------------------------------------------------------
Write-Host "► Cleaning up..." -ForegroundColor Yellow
docker rm -f $CONTAINER_NAME 2>$null
docker rmi $IMAGE_TAG 2>$null
Write-Host "✔ Cleanup complete" -ForegroundColor Green
Write-Host ""

Write-Host "=== All smoke tests passed! ===" -ForegroundColor Cyan
exit 0
