/** Asked once, when a salon without a name should get a report */
import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { describeFailure } from '../lib/tip-api'
import { TipButton, TipNotice } from './tip-button'

const MAX_NAME_LENGTH = 120
const NAME_PROBLEMS = ['DUPLICATE_NAME', 'INVALID_NAME']

/** `onSave` rejects when the name was not saved */
export function SalonNameForm({ onSave }: { onSave: (name: string) => Promise<void> }) {
  const { t } = useTranslation()
  const id = useId()
  const [name, setName] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (isSaving) return
    if (!name.trim()) {
      setProblem('INVALID_NAME')
      return
    }
    setIsSaving(true)
    setProblem(null)
    try {
      await onSave(name)
    } catch (error) {
      const failure = describeFailure(error)
      if (failure.type !== 'refused') setProblem('settingsNotSaved')
      else setProblem(NAME_PROBLEMS.includes(failure.code) ? failure.code : 'refused')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <p className="mb-3 text-base text-slate-700">{t('tips.report.nameNeeded')}</p>
      <label htmlFor={id} className="mb-1 block text-base font-medium">
        {t('tips.report.salonName')}
      </label>
      <input
        id={id}
        type="text"
        autoComplete="off"
        maxLength={MAX_NAME_LENGTH}
        value={name}
        readOnly={isSaving}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-problem` : undefined}
        onChange={({ target }) => setName(target.value)}
        className="min-h-12 w-full rounded-xl border-2 border-slate-500 bg-white px-3 text-base text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700"
      />
      {problem && (
        <div id={`${id}-problem`} className="mt-3">
          <TipNotice tone="error">{t(`tips.error.${problem}`)}</TipNotice>
        </div>
      )}
      <TipButton type="submit" className="mt-3 w-full" isBusy={isSaving}>
        {t('tips.report.saveName')}
      </TipButton>
    </form>
  )
}
