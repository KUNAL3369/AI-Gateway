export { AccountManager } from "./account-manager.js";
export type { AccountManagerOptions, UniquenessReport, DuplicateEntry } from "./account-manager.js";
export type { AccountReadModel } from "./read-models.js";
export { createAccountReadModel } from "./read-models.js";
export type { AccountManagerError, AccountManagerErrorCode } from "./errors.js";
export {
  accountNotFound,
  duplicateAccount,
  accountAlreadyEnabled,
  accountAlreadyDisabled
} from "./errors.js";
