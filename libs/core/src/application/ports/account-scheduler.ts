import type { RequestContext } from "../request-context.js";
import type { AccountCandidate, ScheduledAccount } from "../../domain/account/index.js";

export interface AccountScheduler {
  schedule(
    candidates: readonly AccountCandidate[],
    context: RequestContext
  ): Promise<ScheduledAccount>;
}
