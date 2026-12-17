/** Vietnamese or English, for this page and for the texts */
import { useTranslation } from 'react-i18next'
import { switchPageLanguage, type PageLanguage } from '../hooks/use-tip-language'
import { FOCUS_RING, TipNotice } from './tip-button'

const LANGUAGES: { code: PageLanguage; short: string; name: string }[] = [
  { code: 'vi', short: 'VI', name: 'Tiếng Việt' },
  { code: 'en', short: 'EN', name: 'English' },
]

export interface TipLanguageSwitchProps {
  /** Also saves the choice with the tip log; missing while there is none */
  onChange?: (language: PageLanguage) => void
  /** The last choice here was not saved */
  hasFailed?: boolean
  isCompact?: boolean
}

export function TipLanguageSwitch({
  onChange,
  hasFailed = false,
  isCompact = false,
}: TipLanguageSwitchProps) {
  const { t, i18n } = useTranslation()
  return (
    <>
      <div
        role="group"
        aria-label={t('tips.language')}
        className={`inline-flex rounded-3xl border border-slate-500 bg-white p-0.5 ${isCompact ? 'shrink-0' : 'w-full flex-wrap'}`}
      >
        {LANGUAGES.map(({ code, short, name }) => {
          const isActive = i18n.language === code
          return (
            <button
              key={code}
              type="button"
              lang={code}
              aria-pressed={isActive}
              aria-label={name}
              onClick={() => {
                switchPageLanguage(code)
                onChange?.(code)
              }}
              className={`min-h-11 min-w-11 rounded-full px-3 text-sm font-bold ${FOCUS_RING} ${isCompact ? '' : 'flex-1 text-base'} ${
                isActive ? 'bg-emerald-700 text-white' : 'text-slate-700'
              }`}
            >
              {isCompact ? short : name}
            </button>
          )
        })}
      </div>
      {hasFailed && (
        <div className="basis-full">
          <TipNotice tone="error">{t('tips.error.languageNotSaved')}</TipNotice>
        </div>
      )}
    </>
  )
}
