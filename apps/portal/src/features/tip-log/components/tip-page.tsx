/** Personal tip page of a nail tech, opened from a text */
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { useTipLanguage } from '../hooks/use-tip-language'
import { useTipPage } from '../hooks/use-tip-page'
import { TipButton, TipCard } from './tip-button'
import { TipLanguageSwitch } from './tip-language-switch'
import { TipLogSections } from './tip-log-sections'

export function TipPage({ token }: { token: string }) {
  const { t } = useTranslation()
  const page = useTipPage(token)
  const { data } = page
  useTipLanguage(data?.language)
  // A replaced link shows nothing more, also when the page was already open
  const isOpen = data && !page.isLinkDead

  return (
    <main className="mx-auto flex w-full max-w-lg flex-col gap-4 py-4 font-['Be_Vietnam_Pro',system-ui,sans-serif] text-slate-900">
      {isOpen ? (
        <TipLogSections token={token} data={data} page={page} />
      ) : (
        <>
          <div className="flex justify-end">
            <TipLanguageSwitch isCompact />
          </div>
          {page.isLinkDead ? (
            <div role="alert">
              <TipCard title={t('tips.deadLink.title')}>
                <p className="text-base leading-relaxed">{t('tips.deadLink.message')}</p>
              </TipCard>
            </div>
          ) : page.loadError && !page.isLoading ? (
            <div role="alert">
              <TipCard title={t('tips.loadError.title')}>
                <p className="text-base leading-relaxed">{t('tips.loadError.message')}</p>
                <TipButton className="mt-4 w-full" onClick={page.reload}>
                  {t('common.tryAgain')}
                </TipButton>
              </TipCard>
            </div>
          ) : (
            <p role="status" className="flex items-center justify-center gap-3 py-16 text-base">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-700" aria-hidden="true" />
              {t('tips.loading')}
            </p>
          )}
        </>
      )}
    </main>
  )
}
