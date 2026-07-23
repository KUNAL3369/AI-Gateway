export type SchedulerErrorCode =
  | "NO_CANDIDATE"
  | "STRATEGY_FAILED"
  | "NOT_IMPLEMENTED";

export interface SchedulerError {
  readonly code: SchedulerErrorCode;
  readonly message: string;
}

export function noCandidateFound(capabilities?: readonly string[]): SchedulerError {
  return {
    code: "NO_CANDIDATE",
    message:
      capabilities !== undefined && capabilities.length > 0
        ? `No account available for capabilities: ${capabilities.join(", ")}`
        : "No account available"
  };
}

export function strategyFailed(strategy: string, detail: string): SchedulerError {
  return {
    code: "STRATEGY_FAILED",
    message: `Strategy "${strategy}" failed: ${detail}`
  };
}

export function notImplemented(name: string): SchedulerError {
  return {
    code: "NOT_IMPLEMENTED",
    message: `Strategy "${name}" is not implemented yet`
  };
}
