/** Techs who texted TIP but could not be matched with one client */
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { UserRoundSearch } from 'lucide-react'
import { Card } from '@ella/ui'
import { useOrgRole } from '../../hooks/use-org-role'
import { formatPhone } from '../../lib/formatters'
import { tipLogApi } from '../../lib/tip-log-api'
import { TIP_LOG_LIST_KEY } from './use-tip-log'

const LINK_CLASS = 'font-medium text-primary-dark hover:underline dark:text-primary'

export function TipSignUpRequestsCard() {
  const { t, i18n } = useTranslation()
  const { canViewPhone } = useOrgRole()
  // Below the key of the list, so that a new tip log also refreshes the requests
  const { data: requests, isError } = useQuery({
    queryKey: [...TIP_LOG_LIST_KEY, 'sign-ups'],
    queryFn: tipLogApi.signUps,
  })
  if (isError) return <p className="mb-6 text-sm text-error">{t('tipLog.signUps.loadFailed')}</p>
  if (!requests?.length) return null

  const day = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language === 'vi' ? 'vi-VN' : 'en-US', {
      dateStyle: 'medium',
    }).format(new Date(iso))

  return (
    <Card className="mb-6 border border-amber-500/30 p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <UserRoundSearch
          className="h-4 w-4 text-amber-600 dark:text-amber-400"
          aria-hidden="true"
        />
        {t('tipLog.signUps.title', { count: requests.length })}
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">{t('tipLog.signUps.text')}</p>
      <ul className="mt-3 max-h-72 divide-y divide-border/60 overflow-y-auto text-sm">
        {requests.map((request) => (
          <li key={request.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2">
            <span className="font-medium tabular-nums text-foreground">
              {formatPhone(request.phone)}
            </span>
            <span className="text-xs text-muted-foreground">{day(request.requestedAt)}</span>
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              {request.clients.map((client) => (
                <Link
                  key={client.id}
                  to="/clients/$clientId"
                  params={{ clientId: client.id }}
                  search={{ tab: 'tips' }}
                  className={LINK_CLASS}
                >
                  {client.name}
                  {client.hasTipLog && ` (${t('tipLog.signUps.otherPhone')})`}
                  {!client.isIdentified && ` (${t('tipLog.signUps.nameFirst')})`}
                </Link>
              ))}
              {request.clients.length === 0 && (
                <>
                  <span className="text-muted-foreground">{t('tipLog.signUps.unknown')}</span>
                  {/* A new client needs the full number */}
                  {canViewPhone ? (
                    <Link to="/clients/new" className={LINK_CLASS}>
                      {t('tipLog.signUps.addClient')}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">{t('tipLog.signUps.askAdmin')}</span>
                  )}
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}
