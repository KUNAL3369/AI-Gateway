"""
Python SDK Example: Chat Completion

Demonstrates basic chat completion with the AIGateway Python SDK.

Usage:
    python examples/python/chat-completion.py
"""

import os
from aigateway_client import AIGatewayClient

def main():
    # Create client
    client = AIGatewayClient(
        base_url=os.environ.get('AIGATEWAY_URL', 'http://localhost:8787'),
        api_key=os.environ.get('AIGATEWAY_API_KEY')
    )

    # Non-streaming chat completion
    print('=== Non-Streaming Chat Completion ===\n')

    response = client.complete(
        model='gpt-4',
        messages=[
            {'role': 'system', 'content': 'You are a helpful assistant.'},
            {'role': 'user', 'content': 'What is the capital of France?'}
        ],
        max_tokens=100,
        temperature=0.7
    )

    print('Response ID:', response['id'])
    print('Model:', response['model'])
    print('Content:', response['choices'][0]['message']['content'])
    print('Tokens:', response['usage']['total_tokens'])
    print()

    # List available models
    print('=== Available Models ===\n')

    models = client.list_models()
    for model in models['data']:
        print(f"- {model['id']} ({model['owned_by']})")

if __name__ == '__main__':
    main()
