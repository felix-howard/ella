/** The year to look at, the statement, the name and the drawn signature */
import { useEffect, useId, useRef, useState } from 'react'
import SignatureCanvas from 'react-signature-canvas'
import { useTranslation } from 'react-i18next'
import { Eraser, Loader2, PenLine } from 'lucide-react'
import {
  formatDay,
  formatMoney,
  formatShortDay,
  groupDays,
  MAX_SIGNED_NAME_LENGTH,
  MIN_SIGNED_NAME_LENGTH,
  monthOfDate,
  TIP_YEAR_STATEMENT,
} from '@ella/shared/tip-log'
import { useSignatureCanvasSize } from '../../../hooks/use-signature-canvas-size'
import type { TipPageState } from '../hooks/use-tip-page'
import { useYearSigning } from '../hooks/use-year-signing'
import type { TipPageData, TipYearSignature } from '../lib/tip-api'
import { FOCUS_RING, TipButton, TipNotice } from './tip-button'
import { YearTotalsTable } from './year-totals-table'

const MAX_SHOWN_RANGES = 12

interface YearSignatureFormProps {
  token: string
  data: TipPageData
  page: TipPageState
  signature: TipYearSignature
  onSigned: () => void
  onCancel: () => void
}

type Incomplete = 'confirm' | 'name' | 'drawing'

export function YearSignatureForm({
  token,
  data,
  page,
  signature: { year, isYearOver },
  onSigned,
  onCancel,
}: YearSignatureFormProps) {
  const { t, i18n } = useTranslation()
  const nameId = useId()
  const { review, problem, isSigning, ...signing } = useYearSigning(token, year, page)
  const [name, setName] = useState('')
  /** The version that was confirmed: with other numbers the tick is gone */
  const [confirmedVersion, setConfirmedVersion] = useState<string | null>(null)
  const [incomplete, setIncomplete] = useState<Incomplete | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  // The button that opened this is gone
  useEffect(() => headingRef.current?.focus({ preventScroll: true }), [])
  const isVietnamese = i18n.language === 'vi'
  const [statement, secondStatement] = isVietnamese
    ? [TIP_YEAR_STATEMENT.vi, TIP_YEAR_STATEMENT.en]
    : [TIP_YEAR_STATEMENT.en, TIP_YEAR_STATEMENT.vi]

  const padRef = useRef<SignatureCanvas>(null)

  const submit = async () => {
    const pad = padRef.current
    const signedName = name.trim()
    const missing =
      !review || confirmedVersion !== review.version
        ? 'confirm'
        : signedName.length < MIN_SIGNED_NAME_LENGTH
          ? 'name'
          : !pad || pad.isEmpty()
            ? 'drawing'
            : null
    setIncomplete(missing)
    if (missing || !pad) return
    const isDone = await signing.sign({
      signedName,
      signaturePngDataUrl: pad.toDataURL('image/png'),
      hasStoppedWorking: !isYearOver,
    })
    if (isDone) onSigned()
  }

  const heading = (
    <h3 ref={headingRef} tabIndex={-1} className="text-base font-bold outline-none">
      {t('tips.sign.checkTitle', { year })}
    </h3>
  )
  if (!review) {
    return (
      <div className="grid grid-cols-1 gap-5">
        {/* Like below, so that the heading keeps the focus */}
        <div>
          {heading}
          {signing.loadProblem ? (
            <div className="mt-3">
              <TipNotice tone="error">
                <p>
                  {t(
                    signing.loadProblem === 'refused'
                      ? 'tips.sign.problem.refused'
                      : 'tips.error.yearNotLoaded'
                  )}
                </p>
                <TipButton
                  className="mt-3 w-full"
                  isBusy={signing.isLoading}
                  onClick={signing.loadAgain}
                >
                  {t('common.tryAgain')}
                </TipButton>
              </TipNotice>
            </div>
          ) : (
            <p role="status" className="mt-3 flex items-center gap-2 text-base text-slate-700">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              {t('tips.sign.loading')}
            </p>
          )}
        </div>
      </div>
    )
  }

  const missingRanges = groupDays(review.missingDays)
  const dayText = (date: string) => formatShortDay(date, i18n.language)
  const message = incomplete
    ? t(`tips.sign.incomplete.${incomplete}`)
    : problem && t(`tips.sign.problem.${problem}`)

  return (
    <div className="grid grid-cols-1 gap-5">
      <div>
        {heading}
        {!isYearOver && (
          <p className="mt-1 text-base text-slate-700">{t('tips.sign.earlyText', { year })}</p>
        )}
        <div className="mt-2">
          <YearTotalsTable year={review} currentMonth={monthOfDate(data.today)} />
        </div>
        {review.startsOn && (
          <p className="mt-2 text-base text-slate-700">
            {t('tips.sign.startsOn', { date: formatDay(review.startsOn, i18n.language), year })}
          </p>
        )}
        {review.missingDays.length > 0 ? (
          <div className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-base text-amber-950">
            <p className="font-medium">
              {t('tips.sign.missing', { count: review.missingDays.length })}
            </p>
            <p className="mt-1">
              {missingRanges
                .slice(0, MAX_SHOWN_RANGES)
                .map(({ from, to }) =>
                  from === to ? dayText(from) : `${dayText(from)} – ${dayText(to)}`
                )
                .join('; ')}
              {missingRanges.length > MAX_SHOWN_RANGES && '; ...'}
            </p>
            <p className="mt-1">
              {t(
                data.lockedYears.includes(year) ? 'tips.error.YEAR_LOCKED' : 'tips.sign.missingHint'
              )}
            </p>
          </div>
        ) : (
          <p className="mt-2 text-base font-medium text-emerald-800">
            {t(review.startsOn ? 'tips.sign.completeSince' : 'tips.sign.complete')}
          </p>
        )}
      </div>

      <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-slate-500 p-3">
        <input
          type="checkbox"
          checked={confirmedVersion === review.version}
          disabled={isSigning}
          onChange={({ target }) => setConfirmedVersion(target.checked ? review.version : null)}
          className={`mt-0.5 h-6 w-6 shrink-0 accent-emerald-700 ${FOCUS_RING}`}
        />
        <span className="text-base leading-snug">
          <span className="font-semibold">{statement}</span>
          <span className="mt-1 block text-sm text-slate-600" lang={isVietnamese ? 'en' : 'vi'}>
            {secondStatement}
          </span>
          <span className="mt-1 block font-semibold tabular-nums">
            {t('tips.sign.total', { year, total: formatMoney(review.total) })}
          </span>
        </span>
      </label>

      <div>
        <label htmlFor={nameId} className="mb-1 block text-base font-medium">
          {t('tips.sign.name')}
        </label>
        <input
          id={nameId}
          value={name}
          maxLength={MAX_SIGNED_NAME_LENGTH}
          autoComplete="name"
          readOnly={isSigning}
          onChange={({ target }) => setName(target.value)}
          className="min-h-12 w-full rounded-xl border-2 border-slate-500 bg-white px-3 text-base text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700"
        />
      </div>

      <SignaturePad padRef={padRef} isLocked={isSigning} />

      {message && <TipNotice tone="error">{message}</TipNotice>}
      <div className="grid gap-2">
        <TipButton className="w-full" isBusy={isSigning} onClick={() => void submit()}>
          {isSigning ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          ) : (
            <PenLine className="h-5 w-5" aria-hidden="true" />
          )}
          {t(isSigning ? 'tips.sign.signing' : 'tips.sign.submit', { year })}
        </TipButton>
        <TipButton variant="quiet" className="w-full" isBusy={isSigning} onClick={onCancel}>
          {t('tips.sign.later')}
        </TipButton>
      </div>
    </div>
  )
}

interface SignaturePadProps {
  padRef: React.RefObject<SignatureCanvas | null>
  isLocked: boolean
}

function SignaturePad({ padRef, isLocked }: SignaturePadProps) {
  const { t } = useTranslation()
  const labelId = useId()
  useSignatureCanvasSize(padRef)
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-3">
        <p id={labelId} className="text-base font-medium">
          {t('tips.sign.draw')}
        </p>
        <TipButton
          variant="quiet"
          className="shrink-0 whitespace-nowrap px-1"
          isBusy={isLocked}
          onClick={() => padRef.current?.clear()}
        >
          <Eraser className="h-4 w-4" aria-hidden="true" />
          {t('tips.sign.clear')}
        </TipButton>
      </div>
      <div
        className={`overflow-hidden rounded-xl border-2 border-dashed border-slate-500 bg-white ${isLocked ? 'pointer-events-none opacity-60' : ''}`}
      >
        <SignatureCanvas
          ref={padRef}
          penColor="#111827"
          backgroundColor="#ffffff"
          clearOnResize={false}
          canvasProps={{
            // Drawing must not scroll the page
            className: 'block h-40 w-full touch-none',
            role: 'img',
            'aria-labelledby': labelId,
          }}
        />
      </div>
    </div>
  )
}
