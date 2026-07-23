export const cliCommandNames = [
  "start",
  "stop",
  "status",
  "logs",
  "doctor",
  "account:add",
  "account:list",
  "account:remove",
  "account:enable",
  "account:disable",
  "account:test",
  "provider:list",
  "provider:test",
  "models:list",
  "config:validate",
  "config:reload"
] as const;

export type CliCommandName = (typeof cliCommandNames)[number];
