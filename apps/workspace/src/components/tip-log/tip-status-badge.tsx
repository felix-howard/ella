import { useTranslation } from 'react-i18next'
import { Badge, cn, type BadgeProps } from '@ella/ui'
import type { TipLogStatus } from '../../lib/tip-log-api'

const VARIANTS: Record<TipLogStatus, BadgeProps['variant']> = {
  ACTIVE: 'success',
  INVITED: 'secondary',
  QUIET: 'warning',
  STOPPED: 'error',
  PAUSED: 'outline',
}

export function TipStatusBadge({ status }: { status: TipLogStatus }) {
  const { t } = useTranslation()
  return (
    // The shared colors of these two are hard to read on their background
    <Badge
      variant={VARIANTS[status]}
      className={cn(
        'whitespace-nowrap',
        status === 'QUIET' && 'text-amber-800',
        status === 'ACTIVE' && 'dark:text-emerald-200'
      )}
    >
      {t(`tipLog.status.${status}`)}
    </Badge>
  )
}
