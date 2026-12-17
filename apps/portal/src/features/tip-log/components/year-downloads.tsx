/** The whole year as Excel or PDF, for the tech's own records */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { yearOfDate } from '@ella/shared/tip-log'
import { FileSpreadsheet, FileText, Loader2 } from 'lucide-react'
import { downloadFrom } from '../lib/share-file'
import { tipApi, type TipYearFileFormat } from '../lib/tip-api'
import { TipButton, TipNotice } from './tip-button'

const FORMATS = [
  { format: 'xlsx', label: 'Excel', Icon: FileSpreadsheet },
  { format: 'pdf', label: 'PDF', Icon: FileText },
] as const

interface YearDownloadsProps {
  token: string
  /** On screen, with tips in its year */
  month: string
}

export function YearDownloads({ token, month }: YearDownloadsProps) {
  const { t } = useTranslation()
  const year = yearOfDate(month)
  const [busyFormat, setBusyFormat] = useState<TipYearFileFormat | null>(null)
  const [hasFailed, setHasFailed] = useState(false)

  const download = async (format: TipYearFileFormat) => {
    setBusyFormat(format)
    setHasFailed(false)
    try {
      // The browser leaves the page when the answer is no file: first see that the
      // connection and the link still work, and that the tips are still there
      const now = await tipApi.getPage(token, month)
      if (Number(now.year.total) > 0) {
        downloadFrom(tipApi.yearDownloadUrl(token, year, format))
      } else setHasFailed(true)
    } catch {
      setHasFailed(true)
    } finally {
      setBusyFormat(null)
    }
  }

  return (
    <div className="mt-4 border-t border-slate-200 pt-4">
      <p className="text-base font-medium">{t('tips.file.title', { year })}</p>
      <div className="mt-2 grid grid-cols-2 gap-3">
        {FORMATS.map(({ format, label, Icon }) => (
          <TipButton
            key={format}
            variant="secondary"
            className="px-3"
            aria-label={t('tips.file.download', { format: label, year })}
            isBusy={busyFormat !== null}
            onClick={() => void download(format)}
          >
            {busyFormat === format ? (
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            ) : (
              <Icon className="h-5 w-5" aria-hidden="true" />
            )}
            {label}
          </TipButton>
        ))}
      </div>
      {hasFailed && (
        <div className="mt-3">
          <TipNotice tone="error">{t('tips.error.fileNotDownloaded')}</TipNotice>
        </div>
      )}
    </div>
  )
}
