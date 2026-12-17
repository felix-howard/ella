/** Moving to another part of the tip page, for the eyes, the keyboard and a screen reader */

/** A section with this id has a title with the id `<id>-title` */
export function goToSection(id: string): void {
  document.getElementById(id)?.scrollIntoView({ block: 'start' })
  document.getElementById(`${id}-title`)?.focus({ preventScroll: true })
}

export const dayRowId = (date: string) => `tip-day-${date}`

/** False as long as the day is not on the page */
export function goToDayRow(date: string): boolean {
  const row = document.getElementById(dayRowId(date))
  row?.scrollIntoView({ block: 'start' })
  row?.focus({ preventScroll: true })
  return row !== null
}
