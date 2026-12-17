/**
 * Request log lines without secrets. The link to a tip log is valid for years and
 * opens it without a login, so it must never end up in the logs.
 */
const TIP_LINK_PATTERN = /(\/tips\/)[^/?\s]+/gi

export function hideLinkTokens(line: string): string {
  return line.replace(TIP_LINK_PATTERN, '$1[hidden]')
}

/** Print function for Hono's logger */
export function printRequestLog(line: string, ...rest: string[]): void {
  console.log(hideLinkTokens(line), ...rest)
}
