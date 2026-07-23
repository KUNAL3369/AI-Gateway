import { randomUUID } from "node:crypto";

export interface RequestContext<
  TMetadata extends RequestMetadata = RequestMetadata
> {
  requestId: string;
  timestamp: string;
  client?: string;
  workspace?: string;
  provider?: string;
  account?: string;
  model?: string;
  requestedModel?: string;
  resolvedModel?: string;
  stream: boolean;
  attempt: number;
  metadata: TMetadata;
  abortSignal: AbortSignal;
  trace: RequestTrace;
}

export type RequestMetadata = Record<string, unknown>;

export interface RequestTrace {
  readonly entries: RequestTraceEntry[];
}

export interface RequestTraceEntry {
  readonly name: string;
  readonly timestamp: string;
  readonly metadata?: RequestMetadata;
}

export interface CreateRequestContextOptions<
  TMetadata extends RequestMetadata = RequestMetadata
> {
  readonly requestId?: string;
  readonly timestamp?: string;
  readonly client?: string;
  readonly workspace?: string;
  readonly provider?: string;
  readonly account?: string;
  readonly model?: string;
  readonly requestedModel?: string;
  readonly resolvedModel?: string;
  readonly stream?: boolean;
  readonly attempt?: number;
  readonly metadata?: TMetadata;
  readonly abortSignal?: AbortSignal;
  readonly trace?: RequestTrace;
}

export function createRequestContext<
  TMetadata extends RequestMetadata = RequestMetadata
>(
  options: CreateRequestContextOptions<TMetadata> = {}
): RequestContext<TMetadata> {
  const controller = options.abortSignal === undefined ? new AbortController() : undefined;

  return {
    requestId: options.requestId ?? randomUUID(),
    timestamp: options.timestamp ?? new Date().toISOString(),
    ...(options.client === undefined ? {} : { client: options.client }),
    ...(options.workspace === undefined ? {} : { workspace: options.workspace }),
    ...(options.provider === undefined ? {} : { provider: options.provider }),
    ...(options.account === undefined ? {} : { account: options.account }),
    ...(options.model === undefined ? {} : { model: options.model }),
    ...(options.requestedModel === undefined
      ? {}
      : { requestedModel: options.requestedModel }),
    ...(options.resolvedModel === undefined
      ? {}
      : { resolvedModel: options.resolvedModel }),
    stream: options.stream ?? false,
    attempt: options.attempt ?? 1,
    metadata: options.metadata ?? ({} as TMetadata),
    abortSignal: options.abortSignal ?? controller!.signal,
    trace: options.trace ?? { entries: [] }
  };
}

export function addTrace(
  context: RequestContext,
  name: string,
  metadata?: RequestMetadata
): void {
  context.trace.entries.push({
    name,
    timestamp: new Date().toISOString(),
    ...(metadata === undefined ? {} : { metadata })
  });
}
