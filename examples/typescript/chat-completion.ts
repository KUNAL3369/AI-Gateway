/**
 * TypeScript SDK Example: Chat Completion
 *
 * Demonstrates basic chat completion with the AIGateway TypeScript SDK.
 *
 * Usage:
 *   npx tsx examples/typescript/chat-completion.ts
 */

import { AIGatewayClient } from '@aigateway/sdk';

async function main() {
  // Create client
  const client = new AIGatewayClient(
    process.env.AIGATEWAY_URL || 'http://localhost:8787',
    process.env.AIGATEWAY_API_KEY
  );

  // Non-streaming chat completion
  console.log('=== Non-Streaming Chat Completion ===\n');

  const response = await client.chat.complete({
    model: 'gpt-4',
    messages: [
      { role: 'system', content: 'You are a helpful assistant.' },
      { role: 'user', content: 'What is the capital of France?' }
    ],
    max_tokens: 100,
    temperature: 0.7
  });

  console.log('Response ID:', response.id);
  console.log('Model:', response.model);
  console.log('Content:', response.choices[0].message.content);
  console.log('Tokens:', response.usage.total_tokens);
  console.log();

  // List available models
  console.log('=== Available Models ===\n');

  const models = await client.chat.listModels();
  for (const model of models.data) {
    console.log(`- ${model.id} (${model.owned_by})`);
  }
}

main().catch(console.error);
