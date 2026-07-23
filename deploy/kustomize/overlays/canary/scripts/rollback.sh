#!/usr/bin/env bash
# =============================================================================
# Canary Rollback — delete canary, restore stable
#
# Usage:
#   ./scripts/rollback.sh [namespace]
# =============================================================================

set -euo pipefail

NAMESPACE="${1:-aigateway}"

echo "=== Canary Rollback ==="
echo "Namespace: ${NAMESPACE}"

# Check if stable deployment exists
echo ""
echo "Checking stable deployment..."
if kubectl get deployment aigateway -n "${NAMESPACE}" &>/dev/null; then
  echo "Stable deployment exists ✓"
else
  echo "WARNING: No stable deployment found."
  echo "The canary may have already been promoted."
  echo "To restore, redeploy the base overlay."
  exit 1
fi

# Delete canary
echo ""
echo "Deleting canary deployment..."
kubectl delete deployment aigateway-canary -n "${NAMESPACE}" --ignore-not-found

# Delete Istio resources if present
echo ""
echo "Cleaning up Istio resources..."
kubectl delete virtualservice aigateway -n "${NAMESPACE}" --ignore-not-found
kubectl delete destinationrule aigateway -n "${NAMESPACE}" --ignore-not-found

echo ""
echo "=== Rollback complete ==="
echo "Traffic is routed to stable deployment only."
