/** The settings of a tip log, for setting it up and for changing it later */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatTime, reminderTimes } from '@ella/shared/tip-log'
import { InputField, SelectField } from '@ella/ui'
import type { Language } from '../../lib/api-client'
import { formatPhone } from '../../lib/formatters'
import { timezoneOptions, usPhoneInput } from './tip-log-labels'

const MAX_NAME_LENGTH = 120

export interface TipSettingsDraft {
  displayName: string
  /** Empty: keep the current number */
  newPhone: string
  language: Language
  timezone: string
  reminderTime: string
}

interface TipSettingsFieldsProps {
  draft: TipSettingsDraft
  onChange: (change: Partial<TipSettingsDraft>) => void
  currentPhone: string
  /** Where the current number comes from, or what changing it does */
  phoneHint: string
  isDisabled: boolean
}

export function TipSettingsFields({
  draft,
  onChange,
  currentPhone,
  phoneHint,
  isDisabled,
}: TipSettingsFieldsProps) {
  const { t, i18n } = useTranslation()
  const [isOtherPhone, setIsOtherPhone] = useState(false)

  return (
    <fieldset disabled={isDisabled} className="grid gap-4 sm:grid-cols-2">
      <InputField
        label={t('tipLog.field.name')}
        value={draft.displayName}
        maxLength={MAX_NAME_LENGTH}
        required
        onChange={(event) => onChange({ displayName: event.target.value })}
      />
      <div className="flex flex-col gap-1.5">
        {isOtherPhone ? (
          <InputField
            label={t('tipLog.field.newPhone')}
            type="tel"
            inputMode="tel"
            autoComplete="off"
            autoFocus
            placeholder="(713) 555-0147"
            value={draft.newPhone}
            onChange={(event) => onChange({ newPhone: usPhoneInput(event.target.value) })}
          />
        ) : (
          <>
            <span className="text-xs font-medium text-foreground">{t('tipLog.field.phone')}</span>
            <span className="flex h-10 items-center text-sm text-foreground">
              {formatPhone(currentPhone)}
            </span>
          </>
        )}
        <span className="text-xs text-muted-foreground">
          {phoneHint}{' '}
          <button
            type="button"
            className="font-medium text-primary-dark underline-offset-2 hover:underline dark:text-primary"
            onClick={() => {
              setIsOtherPhone(!isOtherPhone)
              onChange({ newPhone: '' })
            }}
          >
            {t(isOtherPhone ? 'tipLog.field.keepPhone' : 'tipLog.field.otherPhone')}
          </button>
        </span>
      </div>
      <SelectField
        label={t('tipLog.field.language')}
        hint={t('tipLog.field.languageHint')}
        value={draft.language}
        options={(['VI', 'EN'] as const).map((value) => ({
          value,
          label: t(`tipLog.language.${value}`),
        }))}
        onChange={(event) => onChange({ language: event.target.value as Language })}
      />
      <SelectField
        label={t('tipLog.field.reminderTime')}
        hint={t('tipLog.field.reminderTimeHint')}
        value={draft.reminderTime}
        options={reminderTimes(draft.reminderTime).map((value) => ({
          value,
          label: formatTime(value),
        }))}
        onChange={(event) => onChange({ reminderTime: event.target.value })}
      />
      <SelectField
        label={t('tipLog.field.timezone')}
        hint={t('tipLog.field.timezoneHint')}
        value={draft.timezone}
        options={timezoneOptions(draft.timezone, i18n.language)}
        onChange={(event) => onChange({ timezone: event.target.value })}
      />
    </fieldset>
  )
}
