/** Cleaning of names, notes and reasons typed by people, before they reach Postgres */

/** Trims and removes what Postgres cannot store: NUL and broken emoji halves */
export function cleanText(value: string): string {
  return value
    .replaceAll('\u0000', '')
    .replace(/\p{Surrogate}/gu, '')
    .trim()
}

/** Length as Postgres counts it: an emoji is one character */
export function textLength(value: string): number {
  return [...value].length
}

export function truncateText(value: string, maxLength: number): string {
  return [...value].slice(0, maxLength).join('')
}
