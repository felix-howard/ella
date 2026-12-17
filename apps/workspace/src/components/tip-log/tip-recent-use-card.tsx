/** Whether the tip log works out: are days logged, and are texts understood */
import { useTranslation } from 'react-i18next'
import type { TipRecentUse } from '../../lib/tip-log-api'

/** Rounded down: 69.9% has not reached 70% yet */
const percent = (count: number, total: number) => `${Math.floor((count * 100) / total)}%`

export function TipRecentUseCard({ recentUse }: { recentUse: TipRecentUse }) {
  const { t } = useTranslation()
  const { loggedDays, expectedDays, texts, understoodTexts } = recentUse
  const measures = [
    { key: 'loggedDays', count: loggedDays, total: expectedDays },
    { key: 'understoodTexts', count: understoodTexts, total: texts },
  ].filter(({ total }) => total > 0)
  if (measures.length === 0) return null

  return (
    <section
      aria-labelledby="tip-recent-use"
      className="mb-6 rounded-xl border border-border/50 bg-card px-5 py-4 shadow-sm"
    >
      <h2 id="tip-recent-use" className="text-sm font-medium text-foreground">
        {t('tipLog.recent.title')}
      </h2>
      <ul className="mt-2 grid gap-x-8 gap-y-3 sm:grid-cols-2">
        {measures.map(({ key, count, total }) => (
          <li key={key}>
            <p className="text-sm text-foreground">
              <span className="mr-0.5 text-xl font-semibold tabular-nums">
                {percent(count, total)}
              </span>{' '}
              {t(`tipLog.recent.${key}`)}
            </p>
            <p className="text-xs text-muted-foreground">
              {t(`tipLog.recent.${key}Text`, { done: count, total })}
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">{t('tipLog.recent.hint')}</p>
    </section>
  )
}
