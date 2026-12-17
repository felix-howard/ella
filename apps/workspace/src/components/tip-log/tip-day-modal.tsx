/** Staff correct, add or delete one day. The reason stays in the history of the day. */
import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2, Trash2 } from 'lucide-react'
import {
  draftFromValues,
  draftTotal,
  formatDay,
  formatMoney,
  MAX_NOTE_LENGTH,
  readDraft,
  toDayValues,
  yearOfDate,
  type TipDayValues,
} from '@ella/shared/tip-log'
import {
  Button,
  cn,
  InputField,
  inputVariants,
  Modal,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  SelectField,
  Switch,
} from '@ella/ui'
import { tipLogApi, type TipStaffLog } from '../../lib/tip-log-api'
import { toast } from '../../stores/toast-store'
import { canChangeDay, dayToAdd, type TipDayRow } from './tip-day-rows'
import { TipDayValuesText } from './tip-day-values-text'
import { changedDay, tipLogErrorText } from './tip-log-errors'
import { workplaceLabel } from './tip-log-labels'
import type { TipLogChanges } from './use-tip-log'

const MAX_REASON_LENGTH = 500
const NO_AMOUNTS = { cashAmount: '0.00', cardAmount: '0.00' }

interface TipDayModalProps {
  tipLog: TipStaffLog
  /** Null: staff choose the date */
  day: TipDayRow | null
  changes: TipLogChanges
  onClose: () => void
}

export function TipDayModal({ tipLog, day, changes, onClose }: TipDayModalProps) {
  const { t, i18n } = useTranslation()
  const noteId = useId()
  const { workplaces } = tipLog
  const activeSalons = workplaces.filter(({ isActive }) => isActive)
  const opened = toDayValues(day?.entry ?? undefined)

  const [date, setDate] = useState(() => day?.date ?? dayToAdd(tipLog))
  const [workplaceId, setWorkplaceId] = useState(day?.entry?.workplaceId ?? activeSalons[0]?.id)
  const [draft, setDraft] = useState(() => draftFromValues(opened))
  const [isDayOff, setIsDayOff] = useState(opened?.isDayOff ?? false)
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState<string>()
  /** What the server has for this day, after it refused to overwrite something unseen */
  const [found, setFound] = useState<TipDayValues | null>()

  // The day as staff see it now; only this can be replaced or deleted
  const listed = tipLog.entries.find(
    (entry) => entry.date === date && entry.workplaceId === workplaceId
  )
  const current = found !== undefined ? found : day?.entry ? opened : toDayValues(listed)
  const isReplacingOther = current !== null && current !== opened
  const total = isDayOff ? null : draftTotal(draft)
  const year = yearOfDate(date)
  const isYearSigned = tipLog.signatures.some((item) => item.year === year && item.signedName)
  const isPending = changes.pendingKey === 'day' || changes.pendingKey === 'delete-day'

  const chooseDay = (choice: { date?: string; workplaceId?: string }) => {
    if (choice.date !== undefined) setDate(choice.date)
    if (choice.workplaceId !== undefined) setWorkplaceId(choice.workplaceId)
    setFound(undefined)
    setProblem(undefined)
  }

  const readValues = (): TipDayValues | string => {
    if (!canChangeDay(tipLog, date)) return t('tipLog.day.dateProblem')
    if (!reason.trim()) return t('tipLog.error.INVALID_REASON')
    const note = draft.note.trim() || null
    if (isDayOff) return { ...NO_AMOUNTS, isDayOff, note }
    const read = readDraft(draft)
    return read.ok ? read.values : t(`tipLog.day.${read.problem}`)
  }
  const onProblem = (error: unknown) => {
    const changed = changedDay(error)
    if (changed !== undefined) setFound(changed)
    setProblem(tipLogErrorText(error))
    return true
  }
  const getTarget = () => ({ workplaceId: workplaceId!, expected: current, reason })

  const save = (event: FormEvent) => {
    event.preventDefault()
    const values = readValues()
    if (typeof values === 'string') return setProblem(values)
    setProblem(undefined)
    changes.start({
      key: 'day',
      run: (logId, month) => tipLogApi.saveDay(logId, date, { target: getTarget(), values }, month),
      onDone: () => {
        toast.success(t('tipLog.day.saved'))
        onClose()
      },
      onProblem,
    })
  }
  const remove = () => {
    if (!reason.trim()) return setProblem(t('tipLog.error.INVALID_REASON'))
    setProblem(undefined)
    changes.start({
      key: 'delete-day',
      run: (logId, month) => tipLogApi.deleteDay(logId, date, getTarget(), month),
      onDone: () => {
        toast.success(t('tipLog.day.deleted'))
        onClose()
      },
      onProblem,
    })
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      closeOnOverlayClick={false}
      closeOnEscape={!isPending}
      showCloseButton={!isPending}
      closeButtonAriaLabel={t('common.close')}
      aria-labelledby="tip-day-title"
    >
      <form onSubmit={save} noValidate>
        <ModalHeader>
          <ModalTitle id="tip-day-title">
            {day ? formatDay(day.date, i18n.language) : t('tipLog.month.addDay')}
          </ModalTitle>
          {day?.entry && workplaces.length > 1 && (
            <p className="mt-1 text-sm text-muted-foreground">
              {workplaceLabel(workplaces, day.entry.workplaceId, t)}
            </p>
          )}
        </ModalHeader>

        <fieldset disabled={isPending} className="space-y-4">
          {!day && (
            <InputField
              type="date"
              label={t('tipLog.day.date')}
              value={date}
              min={tipLog.editableFrom}
              max={tipLog.today}
              onChange={(event) => chooseDay({ date: event.target.value })}
            />
          )}
          {!day?.entry && activeSalons.length > 1 && (
            <SelectField
              label={t('tipLog.day.salon')}
              value={workplaceId}
              options={activeSalons.map(({ id }) => ({
                value: id,
                label: workplaceLabel(workplaces, id, t),
              }))}
              onChange={(event) => chooseDay({ workplaceId: event.target.value })}
            />
          )}
          {isReplacingOther && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-foreground">
              {t('tipLog.day.alreadyLogged')} <TipDayValuesText values={current} />
            </p>
          )}

          {isYearSigned && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-foreground">
              {t('tipLog.day.signedYear', { year })}
            </p>
          )}

          <label className="flex items-center gap-2.5 text-sm text-foreground">
            <Switch
              size="sm"
              checked={isDayOff}
              disabled={isPending}
              onCheckedChange={setIsDayOff}
            />
            {t('tipLog.day.off')}
          </label>
          {!isDayOff && (
            <>
              <div className="grid grid-cols-2 gap-4">
                {(['cash', 'card'] as const).map((field) => (
                  <InputField
                    key={field}
                    label={`${t(`tipLog.amount.${field}`)} ($)`}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0"
                    value={draft[field]}
                    onChange={(event) => setDraft({ ...draft, [field]: event.target.value })}
                  />
                ))}
              </div>
              <p className="text-sm text-muted-foreground">
                {t('tipLog.amount.total')}:{' '}
                <span className="font-semibold tabular-nums text-foreground">
                  {total === null ? '–' : formatMoney(total)}
                </span>
              </p>
            </>
          )}
          {/* Notes of techs can have several lines, which a one-line field would join */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={noteId} className="text-xs font-medium text-foreground">
              {t('tipLog.day.note')}
            </label>
            <textarea
              id={noteId}
              rows={2}
              value={draft.note}
              maxLength={MAX_NOTE_LENGTH}
              aria-describedby={`${noteId}-hint`}
              onChange={(event) => setDraft({ ...draft, note: event.target.value })}
              className={cn(inputVariants(), 'h-auto resize-y py-2')}
            />
            <span id={`${noteId}-hint`} className="text-xs text-muted-foreground">
              {t('tipLog.day.noteHint')}
            </span>
          </div>
          <InputField
            label={t('tipLog.day.reason')}
            hint={t('tipLog.day.reasonHint')}
            value={reason}
            maxLength={MAX_REASON_LENGTH}
            required
            onChange={(event) => setReason(event.target.value)}
          />
        </fieldset>
        {problem && (
          <p role="alert" className="mt-4 text-sm text-error">
            {problem}
          </p>
        )}

        <ModalFooter className="flex-wrap">
          {current && (
            <Button
              type="button"
              variant="ghost"
              className="mr-auto text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={isPending}
              onClick={remove}
            >
              {changes.pendingKey === 'delete-day' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              )}
              {t('tipLog.day.delete')}
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={isPending}>
            {changes.pendingKey === 'day' && (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            )}
            {t('common.save')}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
