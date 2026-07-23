export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface CircuitBreakerSnapshot {
  readonly subjectId: string;
  readonly state: CircuitState;
  readonly openedAt?: Date;
  readonly nextProbeAt?: Date;
  readonly failureCount: number;
}
