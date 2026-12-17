/** All tip logs of the office: who logs, who stopped, and the totals */
import { lazy, Suspense, useEffect, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  QrCode,
  RefreshCw,
  Search,
} from 'lucide-react'
import { Button, cn } from '@ella/ui'
import { PageContainer } from '../../components/layout'
import { TipLogTable } from '../../components/tip-log/tip-log-table'
import { TipRecentUseCard } from '../../components/tip-log/tip-recent-use-card'
import { TipSignUpRequestsCard } from '../../components/tip-log/tip-sign-up-requests-card'
import { TIP_LOG_LIST_KEY } from '../../components/tip-log/use-tip-log'
import { useDebouncedValue } from '../../hooks'
import { useOrgRole } from '../../hooks/use-org-role'
import { api } from '../../lib/api-client'
import { tipLogApi } from '../../lib/tip-log-api'
import {
  parseTipLogListSearch,
  TIP_LOG_STATUSES,
  type TipLogListSearch,
} from './-tip-log-list-search'

// The PDF library is large and rarely needed
const TipQrModal = lazy(() =>
  import('../../components/tip-log/tip-qr-modal').then((module) => ({ default: module.TipQrModal }))
)

export const Route = createFileRoute('/tip-logs/')({
  component: TipLogListPage,
  validateSearch: parseTipLogListSearch,
})

const PAGE_SIZE = 50

function TipLogListPage() {
  const { t } = useTranslation()
  const { canManageClients } = useOrgRole()
  // In the address, so that "back" from a client returns to the same list
  const { q = '', status, page = 1 } = Route.useSearch()
  const navigate = Route.useNavigate()
  const [typed, setTyped] = useState(q)
  const [search, isTyping] = useDebouncedValue(typed.trim(), 300)
  const [shownSearch, setShownSearch] = useState(q)
  if (q !== shownSearch) {
    setShownSearch(q)
    // Changed from outside, such as by the menu: the box follows
    if (q !== search) setTyped(q)
  }
  const [isQrOpen, setIsQrOpen] = useState(false)

  const show = (change: TipLogListSearch) =>
    void navigate({
      search: (current) => ({ ...current, page: undefined, ...change }),
      replace: true,
    })

  useEffect(() => {
    if (search !== q) {
      void navigate({
        search: (current) => ({ ...current, q: search || undefined, page: undefined }),
        replace: true,
      })
    }
    // Only when typing pauses; `q` follows from it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  const { data: settings } = useQuery({
    queryKey: ['org-settings'],
    queryFn: () => api.orgSettings.get(),
  })
  const { data, isError, isFetching, isPlaceholderData, refetch } = useQuery({
    queryKey: [...TIP_LOG_LIST_KEY, { q, status, page }],
    queryFn: () => tipLogApi.list({ page, limit: PAGE_SIZE, search: q || undefined, status }),
    placeholderData: keepPreviousData,
  })
  const counts = data?.counts
  const all = counts && Object.values(counts).reduce((sum, count) => sum + count, 0)
  const pagination = data?.pagination
  const isFiltered = Boolean(q || status)

  return (
    <PageContainer>
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">{t('nav.tipLogs')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('tipLog.list.text')}</p>
        </div>
        {settings?.tipPhoneNumber && (
          <Button className="self-start sm:self-auto" onClick={() => setIsQrOpen(true)}>
            <QrCode className="h-4 w-4" aria-hidden="true" />
            {t('tipLog.qr.open')}
          </Button>
        )}
      </div>

      {canManageClients && <TipSignUpRequestsCard />}
      {data && <TipRecentUseCard recentUse={data.recentUse} />}

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[200px] max-w-md flex-1">
          {isTyping || (isFetching && isPlaceholderData) ? (
            <Loader2
              className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-primary"
              aria-hidden="true"
            />
          ) : (
            <Search
              className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
          )}
          <input
            type="search"
            value={typed}
            maxLength={100}
            aria-label={t('tipLog.list.search')}
            placeholder={t('tipLog.list.search')}
            onChange={(event) => setTyped(event.target.value)}
            className="w-full rounded-full border-none bg-card py-2.5 pl-10 pr-4 text-base text-foreground shadow-sm transition-colors placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {[undefined, ...TIP_LOG_STATUSES].map((value) => {
            const isChosen = status === value
            const count = value ? counts?.[value] : all
            return (
              <button
                key={value ?? 'ALL'}
                type="button"
                aria-pressed={isChosen}
                onClick={() => show({ status: value })}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium shadow-sm transition-colors',
                  isChosen
                    ? 'bg-primary-dark text-white'
                    : 'bg-card text-muted-foreground hover:bg-muted'
                )}
              >
                {value ? t(`tipLog.status.${value}`) : t('common.all')}
                {count !== undefined && (
                  <span className={cn('text-xs tabular-nums', !isChosen && 'text-foreground')}>
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {!data ? (
        isError ? (
          <div className="flex flex-col items-center gap-4 py-16 text-center">
            <AlertCircle className="h-10 w-10 text-destructive" aria-hidden="true" />
            <p className="text-sm text-foreground">{t('tipLog.list.loadFailed')}</p>
            <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              {t('common.retry')}
            </Button>
          </div>
        ) : (
          <div className="flex justify-center py-16" role="status" aria-label={t('common.loading')}>
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
          </div>
        )
      ) : data.data.length === 0 ? (
        <div className="rounded-xl border border-border/50 bg-card px-6 py-14 text-center">
          <p className="text-sm text-foreground">
            {t(isFiltered ? 'tipLog.list.noMatch' : 'tipLog.list.empty')}
          </p>
          {!isFiltered && (
            <Link
              to="/clients"
              className="mt-3 inline-block text-sm font-medium text-primary-dark hover:underline dark:text-primary"
            >
              {t('nav.clients')}
            </Link>
          )}
        </div>
      ) : (
        <TipLogTable rows={data.data} isOutdated={isPlaceholderData} />
      )}

      {pagination && (pagination.totalPages > 1 || page > 1) && (
        <nav
          aria-label={t('tipLog.list.pages')}
          className="mt-4 flex items-center justify-center gap-3 text-sm text-muted-foreground"
        >
          <Button
            variant="outline"
            size="icon"
            aria-label={t('common.previous')}
            disabled={page <= 1}
            onClick={() => show({ page: Math.min(page - 1, pagination.totalPages) || undefined })}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          {t('tipLog.list.pageOf', { page, total: pagination.totalPages })}
          <Button
            variant="outline"
            size="icon"
            aria-label={t('common.next')}
            disabled={page >= pagination.totalPages}
            onClick={() => show({ page: page + 1 })}
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </nav>
      )}

      {isQrOpen && settings?.tipPhoneNumber && (
        <Suspense fallback={null}>
          <TipQrModal
            officeName={settings.name}
            tipPhoneNumber={settings.tipPhoneNumber}
            onClose={() => setIsQrOpen(false)}
          />
        </Suspense>
      )}
    </PageContainer>
  )
}
