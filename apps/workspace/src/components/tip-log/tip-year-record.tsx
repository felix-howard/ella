/** Whether the tech signed the shown year, which signatures no longer count, and the year as a file */
import { useTranslation } from 'react-i18next'
import { useMutation } from '@tanstack/react-query'
import { FileSpreadsheet, FileText, Loader2, PenLine } from 'lucide-react'
import { formatDay, yearOfDate } from '@ella/shared/tip-log'
import { Button } from '@ella/ui'
import { saveFile } from '../../lib/save-file'
import {
  tipLogApi,
  type TipFormerSignature,
  type TipStaffLog,
  type TipYearFileFormat,
} from '../../lib/tip-log-api'
import { toast } from '../../stores/toast-store'
import { tipLogErrorText } from './tip-log-errors'

const FORMATS = [
  { format: 'xlsx', label: 'Excel', Icon: FileSpreadsheet },
  { format: 'pdf', label: 'PDF', Icon: FileText },
] as const

export function TipYearRecord({ tipLog }: { tipLog: TipStaffLog }) {
  const { t, i18n } = useTranslation()
  const { year } = tipLog.year
  const { current, former, hasDays, fileName } = tipLog.yearRecord
  /** Only for the years the tech can still sign */
  const open = tipLog.signatures.find((item) => item.year === year)
  const day = (date: string) => `${formatDay(date, i18n.language)}, ${yearOfDate(date)}`

  const download = useMutation({
    mutationFn: async (format: TipYearFileFormat) =>
      saveFile(await tipLogApi.yearFile(tipLog.id, year, format), `${fileName}.${format}`),
    onError: (error) => toast.error(tipLogErrorText(error)),
  })

  const stateText = () => {
    if (current) {
      return t('tipLog.signature.signed', {
        name: current.signedName,
        date: day(current.signedOn),
      })
    }
    if (former.length > 0) {
      return t(open ? 'tipLog.signature.outdated' : 'tipLog.signature.noLongerCounts')
    }
    if (!open) return null
    return t(open.isYearOver ? 'tipLog.signature.missing' : 'tipLog.signature.notOver')
  }
  const clearedText = ({ clearedSource, clearedByName, clearedOn }: TipFormerSignature) =>
    t('tipLog.signature.cleared', {
      date: day(clearedOn),
      who: clearedByName ?? t(`tipLog.signature.by.${clearedSource}`),
    })
  const state = stateText()
  if (!state && !hasDays) return null

  return (
    <div className="mt-4 space-y-3 border-t border-border pt-4 text-sm">
      {state && (
        <div className="flex items-start gap-2">
          <PenLine className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <p
              className={
                !current && (open?.isYearOver || former.length > 0)
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-foreground'
              }
            >
              {state}
            </p>
            {former.length > 0 && (
              <details className="mt-1 text-xs text-muted-foreground">
                <summary className="cursor-pointer">
                  {t('tipLog.signature.former', { count: former.length })}
                </summary>
                <ul className="mt-1 space-y-1">
                  {former.map((item, index) => (
                    <li key={index}>
                      {t('tipLog.signature.signed', {
                        name: item.signedName,
                        date: day(item.signedOn),
                      })}{' '}
                      {clearedText(item)}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </div>
      )}
      {hasDays && (
        <div className="flex flex-wrap gap-2">
          {FORMATS.map(({ format, label, Icon }) => (
            <Button
              key={format}
              size="sm"
              variant="outline"
              aria-label={t('tipLog.year.download', { format: label, year })}
              disabled={download.isPending}
              onClick={() => download.mutate(format)}
            >
              {download.isPending && download.variables === format ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Icon className="h-4 w-4" aria-hidden="true" />
              )}
              {label}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
