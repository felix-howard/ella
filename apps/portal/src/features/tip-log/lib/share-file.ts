/** Handing a file to another app of the phone: texts, Zalo, email */

export type ShareResult =
  /** The tech chose an app. Whether anything was sent from there is unknown. */
  | 'opened'
  /** Closed without choosing one */
  | 'closed'
  | 'failed'

export function canShareFile(file: File): boolean {
  return typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] }) === true
}

/** Call directly from a tap: phones refuse to share after waiting for something else */
export async function shareFile(file: File): Promise<ShareResult> {
  try {
    await navigator.share({ files: [file], title: file.name })
    return 'opened'
  } catch (error) {
    return error instanceof DOMException && error.name === 'AbortError' ? 'closed' : 'failed'
  }
}

/**
 * The browser downloads it itself: that also works inside other apps, where links to data
 * do not. It leaves the page when the answer is no file, so make sure that there is one.
 */
export function downloadFrom(url: string): void {
  const link = document.createElement('a')
  link.href = url
  link.rel = 'noreferrer'
  document.body.append(link)
  link.click()
  link.remove()
}
