/**
 * One day, for logging, reading and correcting. With several salons the tech
 * chooses one first, because tips belong to the salon that reports them.
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatMoney, yearOfDate } from '@ella/shared/tip-log'
import type { DayEditor, DayEditors } from '../hooks/use-day-editors'
import type { TipEntry, TipPageData, TipWorkplace } from '../lib/tip-api'
import { isSignedYear } from '../lib/year-signatures'
import { DayForm } from './day-form'
import { DayQuestionPanel } from './day-question-panel'
import { DaySummary } from './day-summary'
import { FOCUS_RING, TipNotice } from './tip-button'

interface DayPanelProps {
  date: string
  data: TipPageData
  editors: DayEditors
}

interface SalonDayProps {
  entry: TipEntry | undefined
  editor: DayEditor
  isToday: boolean
}

function SalonDay({ entry, editor, isToday }: SalonDayProps) {
  const { t } = useTranslation()
  const areaRef = useRef<HTMLDivElement>(null)
  const isFirstRender = useRef(true)
  const { question, justSaved } = editor
  const content = question ? 'question' : editor.isEditing || !entry ? 'form' : 'summary'

  // The button that was just used may be gone: stay at this day instead of the top of
  // the page. Never takes the focus away from something else.
  useEffect(() => {
    if (isFirstRender.current) isFirstRender.current = false
    else if (document.activeElement === document.body) {
      areaRef.current?.focus({ preventScroll: true })
    }
  }, [content, justSaved, editor.problem])

  return (
    <div ref={areaRef} tabIndex={-1} className="outline-none">
      {question && <DayQuestionPanel question={question} editor={editor} />}
      {content === 'form' && <DayForm editor={editor} isToday={isToday} />}
      {content === 'summary' && entry && <DaySummary entry={entry} onEdit={editor.edit} />}
      <p role="status" className="text-base font-medium text-emerald-800 not-empty:mt-3">
        {justSaved === 'saved' && t('tips.saved')}
        {justSaved === 'deleted' && t('tips.deleted')}
      </p>
    </div>
  )
}

export function DayPanel({ date, data, editors }: DayPanelProps) {
  const { t } = useTranslation()
  const [chosenId, setChosenId] = useState<string | null>(null)
  const isLocked = data.lockedYears.includes(yearOfDate(date))

  const entryAt = (workplaceId: string) =>
    data.entries.find((item) => item.date === date && item.workplaceId === workplaceId)
  // Where tips of this day can be logged, or were logged. A salon that was just closed
  // stays as long as it is open or has typed tips.
  const workplaces = data.workplaces.filter(
    ({ id, isActive }) =>
      isActive || id === chosenId || entryAt(id) || editors.isUnfinished(date, id)
  )
  const only = (list: TipWorkplace[]) => (list.length === 1 ? list[0] : undefined)
  // Without a choice: never guess between two salons, tips end up on one salon's 1099
  const shown =
    workplaces.find(({ id }) => id === chosenId) ??
    workplaces.find(({ id }) => editors.isUnfinished(date, id)) ??
    only(workplaces) ??
    only(workplaces.filter(({ id }) => entryAt(id)))
  // From then on it stays: saving or deleting must not switch to another salon
  if (shown && shown.id !== chosenId) setChosenId(shown.id)

  if (workplaces.length === 0) {
    return <TipNotice tone="warning">{t('tips.error.WORKPLACE_NOT_FOUND')}</TipNotice>
  }

  const salonLabel = ({ id, name }: TipWorkplace) =>
    name ??
    t('tips.unnamedSalon', { number: data.workplaces.findIndex((item) => item.id === id) + 1 })
  const salonStatus = ({ id }: TipWorkplace) => {
    if (!isLocked && editors.isUnfinished(date, id)) return t('tips.unsaved')
    const entry = entryAt(id)
    if (!entry) return ''
    return entry.isDayOff ? t('tips.dayOff') : formatMoney(entry.total)
  }
  const entry = shown && entryAt(shown.id)

  return (
    <>
      {workplaces.length > 1 && (
        <div role="group" aria-label={t('tips.whichSalon')} className="mb-3">
          <p aria-hidden="true" className="mb-2 text-base font-medium">
            {t('tips.whichSalon')}
          </p>
          <div className="flex flex-wrap gap-2">
            {workplaces.map((workplace) => {
              const isShown = workplace === shown
              const status = salonStatus(workplace)
              return (
                <button
                  key={workplace.id}
                  type="button"
                  aria-pressed={isShown}
                  onClick={() => setChosenId(workplace.id)}
                  className={`min-h-11 min-w-0 max-w-full rounded-2xl border px-4 py-2 text-left text-base font-medium leading-snug [overflow-wrap:anywhere] ${FOCUS_RING} ${
                    isShown
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-500 bg-white text-slate-800'
                  }`}
                >
                  {salonLabel(workplace)}
                  {status && <span className="block text-sm font-bold tabular-nums">{status}</span>}
                </button>
              )
            })}
          </div>
        </div>
      )}
      {shown && isLocked && (
        <div className="grid gap-3">
          {entry ? <DaySummary entry={entry} /> : <p>{t('tips.nothingLogged')}</p>}
          <TipNotice tone="info">{t('tips.error.YEAR_LOCKED')}</TipNotice>
        </div>
      )}
      {shown && !isLocked && (
        <>
          <SalonDay
            key={shown.id}
            entry={entry}
            editor={editors.editor(date, shown.id)}
            isToday={date === data.today}
          />
          {isSignedYear(data, yearOfDate(date)) && (
            <p className="mt-3 text-base text-slate-700">
              {t('tips.sign.changeWarning', { year: yearOfDate(date) })}
            </p>
          )}
        </>
      )}
    </>
  )
}
