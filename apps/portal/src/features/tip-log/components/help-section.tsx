/** What counts as tips, from the instructions in the CPA's Excel file */
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { FOCUS_RING } from './tip-button'

const RULES = ['cash', 'card', 'onlyTips', 'daily', 'keepProof'] as const

export function HelpSection() {
  const { t } = useTranslation()
  return (
    <details className="group rounded-2xl border border-slate-200 bg-white px-4 shadow-sm sm:px-6">
      <summary
        className={`flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded text-lg font-bold text-slate-900 [&::-webkit-details-marker]:hidden ${FOCUS_RING}`}
      >
        {t('tips.help.title')}
        <ChevronDown
          aria-hidden="true"
          className="h-5 w-5 shrink-0 text-slate-600 transition-transform group-open:rotate-180"
        />
      </summary>
      <ul className="mb-4 list-disc space-y-2 pl-5 text-base leading-relaxed text-slate-700">
        {RULES.map((rule) => (
          <li key={rule}>{t(`tips.help.${rule}`)}</li>
        ))}
      </ul>
    </details>
  )
}
