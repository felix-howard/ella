/** Language and reminder texts */
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatTime, reminderTimes } from '@ella/shared/tip-log'
import { useSettingsChange } from '../hooks/use-settings-change'
import type { TipPageState } from '../hooks/use-tip-page'
import type { TipPageData } from '../lib/tip-api'
import { goToSection } from '../lib/go-to-section'
import { FOCUS_RING, TipButton, TipCard, TipNotice } from './tip-button'
import { TipLanguageSwitch, type TipLanguageSwitchProps } from './tip-language-switch'

const SETTINGS_ID = 'tip-settings'

interface SettingsSectionProps {
  data: TipPageData
  page: TipPageState
  languageSwitch: TipLanguageSwitchProps
  /** The welcome at the top is asking the same right now */
  isConsentAskedAbove: boolean
}

export function SettingsSection({
  data,
  page,
  languageSwitch,
  isConsentAskedAbove,
}: SettingsSectionProps) {
  const { t } = useTranslation()
  const timeId = useId()
  const reminderId = useId()
  const { save, isSaving, hasFailed } = useSettingsChange()
  const { state, time } = data.reminders
  const isOn = state === 'ON'
  // The chosen time stays visible while it is being saved
  const [chosenTime, setChosenTime] = useState<string | null>(null)

  const saveTime = async (reminderTime: string) => {
    setChosenTime(reminderTime)
    await save(() => page.updateSettings({ reminderTime }))
    setChosenTime((chosen) => (chosen === reminderTime ? null : chosen))
  }

  return (
    <TipCard id={SETTINGS_ID} title={t('tips.settings')}>
      <p className="mb-2 text-base font-medium">{t('tips.language')}</p>
      <div className="grid gap-3">
        <TipLanguageSwitch {...languageSwitch} />
      </div>

      <div
        hidden={state === 'NOT_ACCEPTED' && isConsentAskedAbove}
        className="mt-5 border-t border-slate-200 pt-4"
      >
        {(state === 'ON' || state === 'OFF') && (
          <>
            <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3">
              <span id={reminderId} className="text-base font-medium">
                {t('tips.reminders')}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={isOn}
                aria-labelledby={reminderId}
                aria-disabled={isSaving || undefined}
                onClick={() => {
                  if (!isSaving) void save(() => page.updateSettings({ reminderEnabled: !isOn }))
                }}
                className={`flex min-h-11 items-center gap-2 rounded-full px-1 ${FOCUS_RING}`}
              >
                <span aria-hidden="true" className="text-sm font-semibold text-slate-700">
                  {t(isOn ? 'tips.on' : 'tips.off')}
                </span>
                <span
                  aria-hidden="true"
                  className={`flex h-8 w-14 items-center rounded-full p-1 transition-colors ${isOn ? 'justify-end bg-emerald-700' : 'bg-slate-500'}`}
                >
                  <span className="h-6 w-6 rounded-full bg-white shadow" />
                </span>
              </button>
            </div>
            {isOn && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3">
                <label htmlFor={timeId} className="text-base font-medium">
                  {t('tips.reminderTime')}
                </label>
                <select
                  id={timeId}
                  value={chosenTime ?? time}
                  onChange={({ target }) => void saveTime(target.value)}
                  className="min-h-12 rounded-xl border-2 border-slate-500 bg-white px-3 text-base font-semibold text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700"
                >
                  {reminderTimes(time).map((option) => (
                    <option key={option} value={option}>
                      {formatTime(option)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </>
        )}

        {state === 'NOT_ACCEPTED' && (
          <>
            <p className="text-base font-medium">
              {t('tips.remindersNotAccepted', { time: formatTime(time) })}
            </p>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              {t('tips.consentDetails')}
            </p>
            <TipButton
              className="mt-3 w-full"
              isBusy={isSaving}
              onClick={() =>
                void save(page.acceptReminders).then(
                  (isSaved) => isSaved && goToSection(SETTINGS_ID)
                )
              }
            >
              {t('tips.acceptReminders')}
            </TipButton>
          </>
        )}
        {state === 'STOPPED' && <TipNotice tone="info">{t('tips.remindersStopped')}</TipNotice>}
        {state === 'PAUSED_BY_OFFICE' && (
          <TipNotice tone="info">{t('tips.remindersPaused')}</TipNotice>
        )}
        {hasFailed && (
          <div className="mt-3">
            <TipNotice tone="error">{t('tips.error.settingsNotSaved')}</TipNotice>
          </div>
        )}
      </div>
    </TipCard>
  )
}
