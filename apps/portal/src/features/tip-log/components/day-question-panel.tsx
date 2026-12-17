/** Shows what is recorded and what it would become, before anything is replaced or removed */
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { DayEditor } from '../hooks/use-day-editors'
import type { TipDayValues } from '../lib/tip-api'
import { dayTotal } from '../lib/tip-day-draft'
import type { DayQuestion } from '../lib/tip-day-state'
import { formatMoney } from '../lib/tip-money'
import { TipButton } from './tip-button'

function ValuesLine({ label, values }: { label: string; values: TipDayValues | null }) {
  const { t } = useTranslation()
  return (
    <div className="rounded-xl bg-white px-3 py-2">
      <dt className="text-sm font-medium text-slate-600">{label}</dt>
      <dd className="text-base font-semibold tabular-nums text-slate-900 [overflow-wrap:anywhere]">
        {!values && t('tips.nothingLogged')}
        {values?.isDayOff && t('tips.dayOff')}
        {values && !values.isDayOff && (
          <>
            {t('tips.cashAndCard', {
              cash: formatMoney(values.cashAmount),
              card: formatMoney(values.cardAmount),
            })}
          </>
        )}
        {values?.note && (
          <span className="block whitespace-pre-line break-words text-sm font-normal text-slate-700">
            {values.note}
          </span>
        )}
      </dd>
    </div>
  )
}

interface DayQuestionPanelProps {
  question: DayQuestion
  editor: Pick<DayEditor, 'confirm' | 'confirmAdded' | 'decline'>
}

export function DayQuestionPanel({ question, editor }: DayQuestionPanelProps) {
  const { t } = useTranslation()
  const { reason, expected: current, change: wanted, added } = question
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => headingRef.current?.focus(), [])

  const total = (values: TipDayValues) => formatMoney(dayTotal(values))
  const confirmLabel = () => {
    if (!wanted) return t('tips.question.delete')
    if (wanted.isDayOff) return t('tips.question.setDayOff')
    return t(current ? 'tips.question.replace' : 'tips.saveTotal', { total: total(wanted) })
  }

  return (
    <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
      <h3
        ref={headingRef}
        tabIndex={-1}
        className="text-base font-bold text-slate-900 outline-none"
      >
        {t(`tips.question.${reason}Title`)}
      </h3>
      <dl className="mt-3 grid gap-2">
        <ValuesLine label={t('tips.question.now')} values={current} />
        <ValuesLine label={t('tips.question.yours')} values={wanted} />
      </dl>
      <div className="mt-4 grid gap-3">
        <TipButton
          variant={reason === 'delete' ? 'danger' : 'primary'}
          className="w-full"
          onClick={editor.confirm}
        >
          {confirmLabel()}
        </TipButton>
        {added && (
          <TipButton variant="secondary" className="w-full" onClick={editor.confirmAdded}>
            {t('tips.question.add', { total: total(added) })}
          </TipButton>
        )}
        <TipButton variant="secondary" className="w-full" onClick={editor.decline}>
          {t(reason === 'changed' ? 'tips.question.keep' : 'common.cancel')}
        </TipButton>
      </div>
    </div>
  )
}
