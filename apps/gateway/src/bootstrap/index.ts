import type {
  AccountManager,
  AccountReadModel,
  SchedulingStrategy,
  EventBus,
  GatewayEventMap,
  CircuitBreaker,
  RetryEngine,
  Scheduler,
  GatewayConfig,
  RuntimeStateEventMap
} from "@aigateway/core";
import {
  createInProcessEventBus,
  createRuntimeState,
  PriorityStrategy,
  AccountManager as CoreAccountManager,
  CircuitBreaker as CoreCircuitBreaker,
  CircuitBreakerPolicy,
  Scheduler as CoreScheduler,
  RetryEngine as CoreRetryEngine,
  RetryPolicy,
  SystemClock
} from "@aigateway/core";
import {
  DefaultProviderRegistry,
  OpenAIProvider,
  AnthropicProvider,
  GoogleProvider,
  OpenRouterProvider,
  GenericOpenAIProvider
} from "@aigateway/provider";
import type { GatewayServer } from "../server/index.js";
import { GatewayOrchestrator } from "../orchestrator/index.js";
import { createStorage, type StorageContainer } from "../storage/factory.js";
import { loadStorageConfig } from "../storage/config.js";

/**
 * Result of a successful bootstrap.
 */
export interface BootstrapResult {
  readonly config: GatewayConfig;
  readonly eventBus: EventBus<GatewayEventMap>;
  readonly runtimeState: ReturnType<typeof createRuntimeState>;
  readonly accountManager: AccountManager;
  readonly circuitBreaker: CircuitBreaker;
  readonly retryEngine: RetryEngine;
  readonly scheduler: Scheduler;
  readonly registry: DefaultProviderRegistry;
  readonly orchestrator: GatewayOrchestrator;
  readonly storage: StorageContainer;
  readonly server: GatewayServer;
  readonly shutdown: () => Promise<void>;
}

/**
 * Bootstrap the gateway application.
 *
 * Creates and wires all dependencies in the correct order:
 * 1. EventBus
 * 2. RuntimeState (seeded with the config)
 * 3. AccountManager (loads accounts from runtime state config)
 * 4. CircuitBreaker
 * 5. RetryEngine
 * 6. Scheduler
 * 7. ProviderRegistry (load adapters)
 * 8. GatewayOrchestrator
 * 9. GatewayServer (Fastify)
 *
 * @param config - Loaded gateway configuration
 * @param _configPath - Path to config file (for display)
 * @returns BootstrapResult with all wired dependencies and shutdown function
 */
export async function bootstrap(
  config: GatewayConfig,
  _configPath?: string
): Promise<BootstrapResult> {
  // 1. EventBus
  const eventBus = createInProcessEventBus<RuntimeStateEventMap>();

  // 2. RuntimeState — seed with the loaded config
  const runtimeState = createRuntimeState({
    eventBus,
    initialState: { configuration: config }
  });

  // 3. AccountManager — loads accounts from the config held by runtime state
  const accountManager = new CoreAccountManager({
    runtimeState,
    eventBus
  });
  accountManager.loadAccounts();

  // 4. CircuitBreaker
  const circuitBreakerPolicy = config.circuitBreaker !== undefined
    ? CircuitBreakerPolicy.fromConfig(config.circuitBreaker)
    : CircuitBreakerPolicy.fromConfig(undefined);
  const circuitBreaker = new CoreCircuitBreaker({
    accountManager,
    eventBus,
    policy: circuitBreakerPolicy
  });

  // 5. RetryEngine
  const retryPolicy = config.retry !== undefined
    ? RetryPolicy.fromConfig(config.retry)
    : RetryPolicy.fromConfig(undefined);
  const retryEngine = new CoreRetryEngine({
    policy: retryPolicy,
    clock: new SystemClock(),
    eventBus,
    circuitBreaker
  });

  // 6. Scheduler
  const strategy: SchedulingStrategy = new PriorityStrategy();
  const scheduler = new CoreScheduler({
    accountManager,
    eventBus,
    strategy
  });

  // 7. ProviderRegistry — register adapters based on config
  const registry = new DefaultProviderRegistry();

  for (const [providerId, providerConfig] of Object.entries(config.providers)) {
    if (!providerConfig.enabled) {
      continue;
    }

    const baseUrl = providerConfig.baseUrl;
    const provider = createProviderAdapter(providerId, baseUrl);
    if (provider !== undefined) {
      registry.register(provider);
    }
  }

  // 8. GatewayOrchestrator
  const orchestrator = new GatewayOrchestrator({
    registry,
    scheduler,
    circuitBreaker,
    retryEngine,
    config
  });

  // 9. Storage backends (production-grade persistence)
  const storageConfig = loadStorageConfig();
  const storage = await createStorage(storageConfig);

  // 10. GatewayServer
  const { GatewayServer: CoreGatewayServer } = await import("../server/index.js");
  const server = new CoreGatewayServer({
    host: config.server.host,
    port: config.server.port,
    eventBus,
    config,
    orchestrator,
    registry,
    apiKeyStore: storage.apiKeyStore,
    metricsStore: storage.metricsStore,
    providerStateStore: storage.providerStateStore,
    configurationStore: storage.configurationStore,
    storageCleanup: storage.cleanup
  });

  // Shutdown function
  const shutdown = async () => {
    await server.stop();
    await storage.cleanup();
  };

  return {
    config,
    eventBus,
    runtimeState,
    accountManager,
    circuitBreaker,
    retryEngine,
    scheduler,
    registry,
    orchestrator,
    storage,
    server,
    shutdown
  };
}

/**
 * Create a provider adapter from a config provider entry.
 */
function createProviderAdapter(
  providerId: string,
  baseUrl?: string
): import("@aigateway/core").ProviderPlugin | undefined {
  // Match provider types
  if (providerId === "openai") {
    return new OpenAIProvider("${OPENAI_API_KEY}", baseUrl);
  }

  if (providerId === "anthropic") {
    return new AnthropicProvider("${ANTHROPIC_API_KEY}", baseUrl);
  }

  if (providerId === "google" || providerId === "gemini") {
    return new GoogleProvider("${GOOGLE_API_KEY}", baseUrl);
  }

  if (providerId === "openrouter") {
    return new OpenRouterProvider("${OPENROUTER_API_KEY}", {
      ...(baseUrl !== undefined ? { baseUrl } : {})
    });
  }

  // Generic OpenAI-compatible — requires baseUrl to be set
  if (baseUrl !== undefined && baseUrl.length > 0) {
    return new GenericOpenAIProvider(providerId, `${providerId.toUpperCase()}_API_KEY`, baseUrl);
  }

  return undefined;
}
