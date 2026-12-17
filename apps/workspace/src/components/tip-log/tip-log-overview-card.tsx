/** Who the log belongs to, how texts are going, and the personal link */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, Link2, Loader2, Pause, Pencil, Play, Send } from 'lucide-react'
import { formatTime } from '@ella/shared/tip-log'
import { Button, Card } from '@ella/ui'
import { copyToClipboard } from '../../lib/clipboard'
import { formatPhone } from '../../lib/formatters'
import { tipLogApi, type TipStaffLog } from '../../lib/tip-log-api'
import { toast } from '../../stores/toast-store'
import { TipConfirmModal } from './tip-confirm-modal'
import { formatMoment, timezoneLabel } from './tip-log-labels'
import { TipLogNotices } from './tip-log-notices'
import { TipSettingsModal } from './tip-settings-modal'
import { TipStatusBadge } from './tip-status-badge'
import type { TipLogChanges } from './use-tip-log'

interface TipLogOverviewCardProps {
  tipLog: TipStaffLog
  changes: TipLogChanges
}

export function TipLogOverviewCard({ tipLog, changes }: TipLogOverviewCardProps) {
  const { t, i18n } = useTranslation()
  const [dialog, setDialog] = useState<'settings' | 'replace-link'>()
  const { invitation, isPaused, reminders, timezone, status } = tipLog
  const language = i18n.language
  const moment = (iso: string) => formatMoment(iso, language)

  const canText = tipLog.canSendTexts && !isPaused && status !== 'STOPPED'
  const sendLabel = tipLog.consentAt
    ? 'tipLog.action.sendLink'
    : invitation
      ? 'tipLog.action.inviteAgain'
      : 'tipLog.action.invite'

  const send = () =>
    changes.start({
      key: 'invite',
      run: tipLogApi.invite,
      onDone: () => toast.success(t('tipLog.invitation.justSent')),
    })
  const togglePause = () =>
    changes.start({ key: 'pause', run: isPaused ? tipLogApi.resume : tipLogApi.pause })
  const replaceLink = () =>
    changes.start({
      key: 'replace-link',
      run: tipLogApi.replaceLink,
      onDone: () => {
        toast.success(t('tipLog.replaceLink.done'))
        setDialog(undefined)
      },
    })
  const icon = (key: string, Icon: typeof Send) =>
    changes.pendingKey === key ? (
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
    ) : (
      <Icon className="h-4 w-4" aria-hidden="true" />
    )

  const details: [string, string][] = [
    [t('tipLog.field.phone'), formatPhone(tipLog.phone)],
    [
      t('tipLog.field.reminder'),
      `${formatTime(reminders.time)} · ${t(`tipLog.reminders.${reminders.state}`)}`,
    ],
    [t('tipLog.field.language'), t(`tipLog.language.${tipLog.language}`)],
    [t('tipLog.field.timezone'), timezoneLabel(timezone, language)],
    [
      t('tipLog.field.consent'),
      tipLog.consentAt ? moment(tipLog.consentAt) : t('tipLog.field.consentMissing'),
    ],
    [
      t('tipLog.field.invitation'),
      invitation
        ? t(`tipLog.invitation.${invitation.status}`, { time: moment(invitation.sentAt) })
        : t('tipLog.invitation.none'),
    ],
  ]

  return (
    <Card className="space-y-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <h2 className="break-words text-base font-semibold text-foreground">
            {t('tipLog.title', { name: tipLog.displayName })}
          </h2>
          <TipStatusBadge status={status} />
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={changes.isPending}
          onClick={() => setDialog('settings')}
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          {t('tipLog.action.settings')}
        </Button>
      </div>

      <TipLogNotices tipLog={tipLog} changes={changes} />

      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {details.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 break-words text-foreground">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        {canText && (
          <Button
            size="sm"
            disabled={changes.isPending || Boolean(invitation?.retryAt)}
            onClick={send}
          >
            {icon('invite', Send)}
            {t(sendLabel)}
          </Button>
        )}
        <Button
          size="sm"
          variant={canText ? 'outline' : 'default'}
          onClick={() => void copyToClipboard(tipLog.link)}
        >
          <Copy className="h-4 w-4" aria-hidden="true" />
          {t('tipLog.action.copyLink')}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={changes.isPending}
          onClick={() => setDialog('replace-link')}
        >
          <Link2 className="h-4 w-4" aria-hidden="true" />
          {t('tipLog.action.replaceLink')}
        </Button>
        <Button size="sm" variant="outline" disabled={changes.isPending} onClick={togglePause}>
          {icon('pause', isPaused ? Play : Pause)}
          {t(isPaused ? 'tipLog.action.resume' : 'tipLog.action.pause')}
        </Button>
        {canText && invitation?.retryAt && (
          <p className="text-xs text-muted-foreground">
            {t('tipLog.invitation.retryAt', { time: moment(invitation.retryAt) })}
          </p>
        )}
      </div>

      {dialog === 'settings' && (
        <TipSettingsModal tipLog={tipLog} changes={changes} onClose={() => setDialog(undefined)} />
      )}
      {dialog === 'replace-link' && (
        <TipConfirmModal
          title={t('tipLog.replaceLink.title')}
          confirmLabel={t('tipLog.action.replaceLink')}
          isPending={changes.pendingKey === 'replace-link'}
          onConfirm={replaceLink}
          onClose={() => setDialog(undefined)}
        >
          {t('tipLog.replaceLink.text')}
        </TipConfirmModal>
      )}
    </Card>
  )
}
