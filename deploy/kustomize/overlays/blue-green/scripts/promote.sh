#!/usr/bin/env bash
# =============================================================================
# Blue/Green Promote — swap traffic from blue to green
#
# Usage:
#   ./scripts/promote.sh [namespace]
#
# Prerequisites:
#   - Green deployment is running and healthy
#   - kubectl is configured for the target cluster
# =============================================================================

set -euo pipefail

NAMESPACE="${1:-aigateway}"
SERVICE="aigateway"

echo "=== Blue/Green Promote ==="
echo "Namespace: ${NAMESPACE}"

# Verify green pods are ready
echo ""
echo "Checking green deployment readiness..."
READY=$(kubectl get deployment aigateway-green -n "${NAMESPACE}" -o jsonpath='{.status.readyReplicas}' 2>/dev/null || echo "0")
DESIRED=$(kubectl get deployment aigateway-green -n "${NAMESPACE}" -o jsonpath='{.spec.replicas}' 2>/dev/null || echo "0")

if [ "${READY}" != "${DESIRED}" ] || [ "${READY}" = "0" ]; then
  echo "ERROR: Green deployment not ready (${READY}/${DESIRED} pods ready)"
  echo "Wait for green to be healthy before promoting."
  exit 1
fi

echo "Green deployment: ${READY}/${DESIRED} pods ready ✓"

# Swap service selector
echo ""
echo "Swapping service selector from blue → green..."
kubectl patch service "${SERVICE}" -n "${NAMESPACE}" \
  -p '{"spec":{"selector":{"slot":"green"}}}'

echo ""
echo "=== Promote complete ==="
echo "Traffic is now routed to green deployment."
echo ""
echo "To rollback: ./scripts/rollback.sh ${NAMESPACE}"
