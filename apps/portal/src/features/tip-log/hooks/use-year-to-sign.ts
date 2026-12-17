/** Which year is open for signing; the January text opens the page with it */
import { useEffect, useState } from 'react'
import { goToSection } from '../lib/go-to-section'
import type { TipPageData } from '../lib/tip-api'
import { SIGNATURE_SECTION_ID, yearToAskFor } from '../lib/year-signatures'

/** End of the link in the January text */
const SIGNATURE_LINK_HASH = '#y'

export function useYearToSign(data: TipPageData) {
  const [openYear, setOpenYear] = useState<number | null>(() =>
    window.location.hash === SIGNATURE_LINK_HASH ? (yearToAskFor(data)?.year ?? null) : null
  )
  useEffect(() => {
    if (window.location.hash === SIGNATURE_LINK_HASH) goToSection(SIGNATURE_SECTION_ID)
  }, [])
  const open = (year: number) => {
    setOpenYear(year)
    goToSection(SIGNATURE_SECTION_ID)
  }
  return { openYear, setOpenYear, open }
}
