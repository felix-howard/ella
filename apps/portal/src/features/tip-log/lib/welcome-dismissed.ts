/**
 * Remembers on this phone that the tech declined reminder texts, so the question
 * does not come back on every visit. Only a part of the link is stored, enough to
 * tell two techs on one phone apart.
 */
const storageKey = (token: string) => `ella-tips-welcome-${token.slice(0, 8)}`

export function isWelcomeDismissed(token: string): boolean {
  try {
    return localStorage.getItem(storageKey(token)) !== null
  } catch {
    return false
  }
}

export function dismissWelcome(token: string): void {
  try {
    localStorage.setItem(storageKey(token), '1')
  } catch {
    // Private browsing: the question comes back next time
  }
}
