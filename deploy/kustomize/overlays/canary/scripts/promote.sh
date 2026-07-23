#!/usr/bin/env bash
# =============================================================================
# Canary Promote — scale canary to full, remove stable
#
# Usage:
#   ./scripts/promote.sh [namespace] [replicas]
#
# This promotes the canary version to become the new stable.
# =============================================================================

set -euo pipefail

NAMESPACE="${1:-aigateway}"
REPLICAS="${2:-3}"

echo "=== Canary Promote ==="
echo "Namespace: ${NAMESPACE}"
echo "Target replicas: ${REPLICAS}"

# Verify canary pods are ready
echo ""
echo "Checking canary deployment readiness..."
READY=$(kubectl get deployment aigateway-canary -n "${NAMESPACE}" -o jsonpath='{.status.readyReplicas}' 2>/dev/null || echo "0")

if [ "${READY}" = "0" ]; then
  echo "ERROR: Canary deployment not ready (0 pods ready)"
  echo "Wait for canary to be healthy before promoting."
  exit 1
fi

echo "Canary deployment: ${READY} pods ready ✓"

# Scale canary to full capacity
echo ""
echo "Scaling canary to ${REPLICAS} replicas..."
kubectl scale deployment aigateway-canary -n "${NAMESPACE}" --replicas="${REPLICAS}"

# Wait for canary to be fully ready
echo "Waiting for canary to be ready..."
kubectl rollout status deployment/aigateway-canary -n "${NAMESPACE}" --timeout=300s

# Delete the old stable deployment
echo ""
echo "Removing old stable deployment..."
kubectl delete deployment aigateway -n "${NAMESPACE}" --ignore-not-found

# Rename canary to stable (by updating labels)
echo ""
echo "Updating canary labels to stable..."
kubectl patch deployment aigateway-canary -n "${NAMESPACE}" \
  -p '{"metadata":{"labels":{"app.kubernetes.io/component":"gateway"}},"spec":{"selector":{"matchLabels":{"app.kubernetes.io/component":"gateway"}},"template":{"metadata":{"labels":{"app.kubernetes.io/component":"gateway"}}}}}'

echo ""
echo "=== Promote complete ==="
echo "Canary is now the new stable deployment."
