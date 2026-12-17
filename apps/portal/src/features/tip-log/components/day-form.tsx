/** Cash, card and an optional note for one day */
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import type { DayEditor } from '../hooks/use-day-editors'
import { draftTotal, MAX_NOTE_LENGTH } from '../lib/tip-day-draft'
import { formatMoney } from '../lib/tip-money'
import { AmountField } from './amount-field'
import { FOCUS_RING, TipButton, TipNotice } from './tip-button'

interface DayFormProps {
  editor: DayEditor
  isToday: boolean
}

export function DayForm({ editor, isToday }: DayFormProps) {
  const { t, i18n } = useTranslation()
  const errorId = useId()
  const noteId = useId()
  const cashRef = useRef<HTMLInputElement>(null)
  const cardRef = useRef<HTMLInputElement>(null)
  const messageRef = useRef<HTMLDivElement>(null)
  const { draft, problem, isSaving, isChangingEntry } = editor
  const [isNoteOpen, setIsNoteOpen] = useState(draft.note !== '')
  const total = draftTotal(draft)
  const wrongField = problem?.type === 'draft' ? problem.code : null

  // "Edit" was tapped: continue in the first field. An empty day does not pull up the keyboard.
  useEffect(() => {
    if (isChangingEntry) cashRef.current?.focus()
  }, [isChangingEntry])

  // On a small phone the message may be outside the screen
  useEffect(() => {
    if (problem) messageRef.current?.scrollIntoView({ block: 'nearest' })
  }, [problem])

  const problemText = () => {
    if (!problem) return null
    if (problem.type === 'notSent') return t('tips.error.notSent')
    const key = `tips.error.${problem.code}`
    return t(i18n.exists(key) ? key : 'tips.error.refused')
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (!isSaving) editor.save()
      }}
    >
      <AmountField
        inputRef={cashRef}
        label={t('tips.cash')}
        value={draft.cash}
        onChange={(cash) => editor.type({ cash })}
        // Enter must not save before the card tips are typed
        onNext={() => cardRef.current?.focus()}
        isInvalid={wrongField === 'INVALID_CASH' || wrongField === 'EMPTY'}
        errorId={errorId}
        isReadOnly={isSaving}
      />
      <AmountField
        inputRef={cardRef}
        label={t('tips.card')}
        value={draft.card}
        onChange={(card) => editor.type({ card })}
        isInvalid={wrongField === 'INVALID_CARD' || wrongField === 'EMPTY'}
        errorId={errorId}
        isReadOnly={isSaving}
      />

      {isNoteOpen ? (
        <div className="py-2">
          <label htmlFor={noteId} className="mb-1 block text-base font-medium">
            {t('tips.note')}
          </label>
          <textarea
            id={noteId}
            rows={2}
            maxLength={MAX_NOTE_LENGTH}
            value={draft.note}
            readOnly={isSaving}
            onChange={(event) => editor.type({ note: event.target.value })}
            className="w-full rounded-xl border-2 border-slate-500 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700"
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setIsNoteOpen(true)}
          className={`min-h-11 rounded text-base font-medium text-emerald-800 underline underline-offset-4 ${FOCUS_RING}`}
        >
          {t('tips.addNote')}
        </button>
      )}

      {problem && (
        <div ref={messageRef} id={errorId} className="mt-2 scroll-my-4">
          <TipNotice tone="error">
            <p>{problemText()}</p>
            {problem.type === 'notSent' && (
              <TipButton className="mt-3 w-full" onClick={editor.retry}>
                {t('common.tryAgain')}
              </TipButton>
            )}
          </TipNotice>
        </div>
      )}

      <div className="mt-4 grid gap-3">
        <TipButton type="submit" isBusy={isSaving} className="min-h-14 w-full text-lg">
          {isSaving && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
          {isSaving
            ? t('tips.saving')
            : total === null
              ? t('tips.save')
              : t('tips.saveTotal', { total: formatMoney(total) })}
        </TipButton>
        {!draft.expected?.isDayOff && (
          <TipButton
            variant="secondary"
            className="w-full"
            isBusy={isSaving}
            onClick={editor.markDayOff}
          >
            {t(isToday ? 'tips.offToday' : 'tips.offThatDay')}
          </TipButton>
        )}
        {isChangingEntry && (
          <div className="flex flex-wrap justify-between gap-x-4">
            <TipButton variant="quiet" className="px-1" isBusy={isSaving} onClick={editor.cancel}>
              {t('common.cancel')}
            </TipButton>
            <TipButton
              variant="quiet"
              className="px-1 text-red-800 hover:text-red-950"
              isBusy={isSaving}
              onClick={editor.askToDelete}
            >
              {t('tips.deleteDay')}
            </TipButton>
          </div>
        )}
      </div>
    </form>
  )
}
