export type AccountManagerErrorCode =
  | "ACCOUNT_NOT_FOUND"
  | "DUPLICATE_ACCOUNT"
  | "ACCOUNT_ALREADY_ENABLED"
  | "ACCOUNT_ALREADY_DISABLED"
  | "INVALID_STATUS_TRANSITION";

export interface AccountManagerError {
  readonly code: AccountManagerErrorCode;
  readonly message: string;
}

export function accountNotFound(accountId: string): AccountManagerError {
  return { code: "ACCOUNT_NOT_FOUND", message: `Account not found: ${accountId}` };
}

export function duplicateAccount(accountId: string, conflictingWith: string): AccountManagerError {
  return {
    code: "DUPLICATE_ACCOUNT",
    message: `Duplicate account: ${accountId} conflicts with ${conflictingWith}`
  };
}

export function accountAlreadyEnabled(accountId: string): AccountManagerError {
  return { code: "ACCOUNT_ALREADY_ENABLED", message: `Account already enabled: ${accountId}` };
}

export function accountAlreadyDisabled(accountId: string): AccountManagerError {
  return { code: "ACCOUNT_ALREADY_DISABLED", message: `Account already disabled: ${accountId}` };
}
