export type GatewayErrorClass =
  | "CLIENT_ERROR"
  | "AUTH_ERROR"
  | "RATE_LIMIT"
  | "QUOTA_EXHAUSTED"
  | "TEMPORARY_PROVIDER_ERROR"
  | "PROVIDER_OVERLOADED"
  | "NETWORK_ERROR"
  | "TIMEOUT"
  | "UNSUPPORTED_MODEL"
  | "CONTENT_POLICY"
  | "CONFIGURATION_ERROR"
  | "CIRCUIT_OPEN"
  | "NO_ROUTE_AVAILABLE"
  | "INTERNAL_ERROR";

export interface GatewayError {
  readonly code: string;
  readonly class: GatewayErrorClass;
  readonly message: string;
  readonly providerCode?: string;
  readonly httpStatus: number;
  readonly retryable: boolean;
  readonly accountScoped: boolean;
  readonly providerScoped: boolean;
  readonly opensCircuit: boolean;
  readonly safeForClient: boolean;
}
