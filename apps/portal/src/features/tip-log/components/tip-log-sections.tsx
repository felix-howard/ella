/**
 * The opened tip log. Made for one hand on a phone: today first, then the month,
 * the year and the settings.
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { monthOfDate } from '@ella/shared/tip-log'
import { useDayEditors } from '../hooks/use-day-editors'
import { useSettingsChange } from '../hooks/use-settings-change'
import type { PageLanguage } from '../hooks/use-tip-language'
import type { TipPageState } from '../hooks/use-tip-page'
import { useYearToSign } from '../hooks/use-year-to-sign'
import { goToDayRow, goToSection } from '../lib/go-to-section'
import type { TipPageData } from '../lib/tip-api'
import { dismissWelcome, isWelcomeDismissed } from '../lib/welcome-dismissed'
import { HelpSection } from './help-section'
import { MONTH_SECTION_ID, MonthSection } from './month-section'
import { REPORT_LINK_HASH, REPORT_SECTION_ID, SalonReportSection } from './salon-report-section'
import { SettingsSection } from './settings-section'
import { TipLanguageSwitch } from './tip-language-switch'
import { TODAY_CARD_ID, TodayCard } from './today-card'
import { UnsavedDaysNotice } from './unsaved-days-notice'
import { WelcomeCard } from './welcome-card'
import { YearSection } from './year-section'
import { YearSignatureSection, YearToSignNotice } from './year-signature-section'

interface TipLogSectionsProps {
  token: string
  data: TipPageData
  page: TipPageState
}

export function TipLogSections({ token, data, page }: TipLogSectionsProps) {
  const { t } = useTranslation()
  const editors = useDayEditors(data, page)
  const [openDates, setOpenDates] = useState<string[]>([])
  const requestedDate = useRef<string | null>(null)
  const languageChange = useSettingsChange()
  const signing = useYearToSign(data)
  const [usedSwitch, setUsedSwitch] = useState<'top' | 'settings'>('top')

  const [isWelcomeHidden, setIsWelcomeHidden] = useState(() => isWelcomeDismissed(token))
  const isWelcomeShown = data.reminders.state === 'NOT_ACCEPTED' && !isWelcomeHidden
  // Who already logs comes to log, not to read the question again. Decided once, so
  // that nothing moves on the screen at the moment the first day is saved.
  const [isWelcomeFirst] = useState(
    () => data.entries.length === 0 && Number(data.year.total) === 0
  )

  const shownMonth = data.month.month
  const isInSight = (date: string) =>
    date === data.logDate || (monthOfDate(date) === shownMonth && openDates.includes(date))

  // The requested day may appear only after its month has arrived
  useEffect(() => {
    if (requestedDate.current && goToDayRow(requestedDate.current)) requestedDate.current = null
  }, [openDates, shownMonth])

  // The text about last month opens the page here
  useEffect(() => {
    if (window.location.hash === REPORT_LINK_HASH) goToSection(REPORT_SECTION_ID)
  }, [])

  const openDay = async (date: string) => {
    requestedDate.current = date
    setOpenDates((dates) => [...new Set([...dates, date])])
    if (monthOfDate(date) === shownMonth || (await page.showMonth(monthOfDate(date)))) return
    requestedDate.current = null
    goToSection(MONTH_SECTION_ID)
  }

  // Two switches for one setting; a failure is shown at the one that was used
  const languageSwitch = (place: 'top' | 'settings') => ({
    hasFailed: languageChange.hasFailed && usedSwitch === place,
    onChange: (language: PageLanguage) => {
      setUsedSwitch(place)
      void languageChange.save(() =>
        page.updateSettings({ language: language === 'en' ? 'EN' : 'VI' })
      )
    },
  })

  const welcome = isWelcomeShown && (
    <WelcomeCard
      data={data}
      page={page}
      onAccepted={() => goToSection(TODAY_CARD_ID)}
      onDecline={() => {
        dismissWelcome(token)
        setIsWelcomeHidden(true)
        goToSection(TODAY_CARD_ID)
      }}
    />
  )

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">{t('tips.title')}</h1>
          <p className="text-base text-slate-700 [overflow-wrap:anywhere]">{data.displayName}</p>
        </div>
        <TipLanguageSwitch isCompact {...languageSwitch('top')} />
      </header>
      <UnsavedDaysNotice
        dates={editors.unfinishedDates.filter((date) => !isInSight(date))}
        isBusy={page.loadingMonth !== null}
        onOpen={(date) => void openDay(date)}
      />

      <YearToSignNotice data={data} onOpen={signing.open} />

      {isWelcomeFirst && welcome}
      <TodayCard data={data} editors={editors} />
      {!isWelcomeFirst && welcome}
      <MonthSection
        data={data}
        page={page}
        editors={editors}
        openDates={openDates}
        onToggleDate={(date) =>
          setOpenDates((dates) =>
            dates.includes(date) ? dates.filter((open) => open !== date) : [...dates, date]
          )
        }
      />
      <SalonReportSection token={token} data={data} page={page} />
      <YearSection token={token} data={data} page={page} />
      <YearSignatureSection
        token={token}
        data={data}
        page={page}
        openYear={signing.openYear}
        onOpenYear={signing.setOpenYear}
      />
      <HelpSection />
      <SettingsSection
        data={data}
        page={page}
        languageSwitch={languageSwitch('settings')}
        isConsentAskedAbove={isWelcomeShown}
      />

      <footer className="pb-6 pt-2 text-center text-sm text-slate-600">{t('tips.footer')}</footer>
    </>
  )
}
