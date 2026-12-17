import { toPlainName } from './tip-sms-format'

const MAX_NAME_LENGTH = 40

/** "tip-log-2027-lan-nguyen", in letters that every phone and header can carry */
export function tipFileName(start: string, displayName: string): string {
  const name = toPlainName(displayName, MAX_NAME_LENGTH)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return name ? `${start}-${name}` : start
}
