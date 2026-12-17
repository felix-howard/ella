/** Signing a year that is over, or the running one by a tech who no longer works */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, PenLine } from 'lucide-react'
import { formatDay, yearOfDate } from '@ella/shared/tip-log'
import type { TipPageState } from '../hooks/use-tip-page'
import { goToSection } from '../lib/go-to-section'
import type { TipPageData, TipYearSignature } from '../lib/tip-api'
import {
  isSigned,
  SIGNATURE_SECTION_ID,
  signaturesInOrder,
  yearToAskFor,
} from '../lib/year-signatures'
import { TipButton, TipCard, TipNotice } from './tip-button'
import { YearSignatureForm } from './year-signature-form'

interface YearSignatureSectionProps {
  token: string
  data: TipPageData
  page: TipPageState
  openYear: number | null
  onOpenYear: (year: number | null) => void
}

export function YearSignatureSection({
  token,
  data,
  page,
  openYear,
  onOpenYear,
}: YearSignatureSectionProps) {
  const { t, i18n } = useTranslation()
  const [justSigned, setJustSigned] = useState<number | null>(null)
  const signatures = signaturesInOrder(data)
  // Nothing to sign before the first tips
  if (signatures.length === 0) return null

  const signedText = ({ signedOn, signedName }: TipYearSignature) =>
    t('tips.sign.signed', {
      name: signedName,
      date: `${formatDay(signedOn!, i18n.language)}, ${yearOfDate(signedOn!)}`,
    })
  const open = (year: number) => {
    setJustSigned(null)
    onOpenYear(year)
  }
  const close = () => {
    onOpenYear(null)
    goToSection(SIGNATURE_SECTION_ID)
  }

  return (
    <TipCard id={SIGNATURE_SECTION_ID} title={t('tips.sign.title')}>
      <div className="divide-y divide-slate-200">
        {signatures.map((signature) => {
          const { year, isYearOver, isOutdated } = signature
          return (
            <div key={year} className="py-4 first:pt-0 last:pb-0">
              {isSigned(signature) ? (
                <div className="flex items-start gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white">
                    <Check className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 text-base">
                    <p className="font-bold">{t('tips.yearTitle', { year })}</p>
                    <p className="text-slate-700 [overflow-wrap:anywhere]">
                      {signedText(signature)}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">{t('tips.sign.changeHint')}</p>
                  </div>
                </div>
              ) : openYear === year ? (
                <YearSignatureForm
                  token={token}
                  data={data}
                  page={page}
                  signature={signature}
                  onSigned={() => {
                    setJustSigned(year)
                    close()
                  }}
                  onCancel={close}
                />
              ) : (
                <>
                  <p className="text-base font-bold">{t('tips.yearTitle', { year })}</p>
                  <p className="mt-1 text-base text-slate-700">
                    {t(
                      isOutdated
                        ? 'tips.sign.outdated'
                        : isYearOver
                          ? 'tips.sign.over'
                          : 'tips.sign.notOver',
                      { year }
                    )}
                  </p>
                  <TipButton
                    variant={isYearOver || isOutdated ? 'primary' : 'secondary'}
                    className="mt-3 w-full"
                    onClick={() => open(year)}
                  >
                    <PenLine className="h-5 w-5" aria-hidden="true" />
                    {t(isYearOver || isOutdated ? 'tips.sign.open' : 'tips.sign.openEarly', {
                      year,
                    })}
                  </TipButton>
                </>
              )}
            </div>
          )
        })}
      </div>
      <p role="status" className="text-base font-medium text-emerald-800 not-empty:mt-3">
        {justSigned !== null && t('tips.sign.done', { year: justSigned })}
      </p>
    </TipCard>
  )
}

/** At the top of the page, as long as a finished year is not signed */
export function YearToSignNotice({
  data,
  onOpen,
}: {
  data: TipPageData
  onOpen: (year: number) => void
}) {
  const { t } = useTranslation()
  const toSign = yearToAskFor(data)
  if (!toSign) return null
  const { year, isOutdated } = toSign
  return (
    <TipNotice tone="warning">
      <p className="font-medium">
        {t(isOutdated ? 'tips.sign.outdated' : 'tips.sign.over', { year })}
      </p>
      <TipButton variant="secondary" className="mt-3 w-full" onClick={() => onOpen(year)}>
        <PenLine className="h-5 w-5" aria-hidden="true" />
        {t('tips.sign.open', { year })}
      </TipButton>
    </TipNotice>
  )
}
