/**
 * The outcome of a scheduling decision.
 *
 * When a suitable candidate is found `account` is the selected account id.
 * When no candidate exists `account` is the empty string.
 */
export interface SelectionResult {
  readonly account: string;
  readonly strategy: string;
  readonly score: number;
  readonly reason: string;
  readonly metadata: Readonly<Record<string, unknown>>;
}

/**
 * Metadata about the selection process attached to result metadata.
 */
export interface SelectionMetadata {
  readonly candidateCount: number;
  readonly filteredCount: number;
  readonly requiredCapabilities?: readonly string[];
}
