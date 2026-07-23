"""
Python SDK Example: Management APIs

Demonstrates provider, account, and API key management.

Usage:
    python examples/python/management-apis.py
"""

import os
from aigateway_client import AIGatewayClient

def main():
    client = AIGatewayClient(
        base_url=os.environ.get('AIGATEWAY_URL', 'http://localhost:8787'),
        api_key=os.environ.get('AIGATEWAY_API_KEY')
    )

    # Provider Management
    print('=== Provider Management ===\n')

    providers = client.list_providers()
    print(f"Total providers: {providers['total']}")
    for provider in providers['providers']:
        status = 'enabled' if provider['enabled'] else 'disabled'
        print(f"- {provider['id']}: {provider['type']} ({status})")
    print()

    # Account Management
    print('=== Account Management ===\n')

    accounts = client.list_accounts()
    print(f"Total accounts: {accounts['total']}")
    for account in accounts['accounts']:
        status = 'enabled' if account['enabled'] else 'disabled'
        print(f"- {account['id']}: provider={account['providerId']} ({status})")
    print()

    # API Key Management
    print('=== API Key Management ===\n')

    keys = client.list_api_keys()
    print(f"Total API keys: {keys['total']}")
    for key in keys['keys']:
        print(f"- {key['id']}: {key['name']} ({key['keyType']})")
    print()

    # Create a new API key
    print('Creating new API key...')
    new_key = client.create_api_key('test-key')
    print(f"Created: {new_key['id']}")
    print(f"Key: {new_key['key']}")
    print('⚠️  Store this key securely - it will not be shown again\n')

    # Health Check
    print('=== Health Check ===\n')

    health = client.health()
    print(f"Healthy: {health['healthy']}")
    print(f"Version: {health['version']}")
    print(f"Uptime: {health['uptime']}")
    print()

    # Metrics
    print('=== Metrics ===\n')

    metrics = client.metrics()
    if 'requests' in metrics:
        print(f"Total requests: {metrics['requests']['total']}")
        print(f"Success: {metrics['requests']['success']}")
        print(f"Errors: {metrics['requests']['errors']}")
    if 'latency' in metrics:
        print(f"P50 latency: {metrics['latency']['p50']} ms")
        print(f"P95 latency: {metrics['latency']['p95']} ms")
        print(f"P99 latency: {metrics['latency']['p99']} ms")
    print()

    # Audit Log
    print('=== Audit Log ===\n')

    audit = client.audit()
    print(f"Recent entries: {len(audit['entries'])}")
    for entry in audit['entries'][:5]:
        print(f"- {entry['timestamp']}: {entry['action']} on {entry['resource']} ({entry['result']})")

if __name__ == '__main__':
    main()
