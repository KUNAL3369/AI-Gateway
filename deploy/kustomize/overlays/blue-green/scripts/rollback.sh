#!/usr/bin/env bash
# =============================================================================
# Blue/Green Rollback — swap traffic from green back to blue
#
# Usage:
#   ./scripts/rollback.sh [namespace]
# =============================================================================

set -euo pipefail

NAMESPACE="${1:-aigateway}"
SERVICE="aigateway"

echo "=== Blue/Green Rollback ==="
echo "Namespace: ${NAMESPACE}"

# Verify blue pods are ready
echo ""
echo "Checking blue deployment readiness..."
READY=$(kubectl get deployment aigateway-blue -n "${NAMESPACE}" -o jsonpath='{.status.readyReplicas}' 2>/dev/null || echo "0")
DESIRED=$(kubectl get deployment aigateway-blue -n "${NAMESPACE}" -o jsonpath='{.spec.replicas}' 2>/dev/null || echo "0")

if [ "${READY}" != "${DESIRED}" ] || [ "${READY}" = "0" ]; then
  echo "ERROR: Blue deployment not ready (${READY}/${DESIRED} pods ready)"
  echo "Cannot rollback — blue deployment is not healthy."
  exit 1
fi

echo "Blue deployment: ${READY}/${DESIRED} pods ready ✓"

# Swap service selector
echo ""
echo "Swapping service selector from green → blue..."
kubectl patch service "${SERVICE}" -n "${NAMESPACE}" \
  -p '{"spec":{"selector":{"slot":"blue"}}}'

echo ""
echo "=== Rollback complete ==="
echo "Traffic is now routed to blue deployment."
