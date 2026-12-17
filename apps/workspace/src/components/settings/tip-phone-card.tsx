/** The number techs text their tips to. Administrators only; others see it. */
import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { HandCoins, Loader2, Lock, Pencil } from 'lucide-react'
import { Button, Card, Input } from '@ella/ui'
import { useOrgRole } from '../../hooks/use-org-role'
import { api, ApiError } from '../../lib/api-client'
import { formatPhone } from '../../lib/formatters'
import { usPhoneInput } from '../tip-log/tip-log-labels'
import { toast } from '../../stores/toast-store'

const QUERY_KEY = ['org-settings']
const KNOWN_PROBLEMS = ['INVALID_TIP_PHONE', 'TIP_PHONE_IS_OFFICE_NUMBER', 'TIP_PHONE_TAKEN']

/** "+18786789996" -> "(878) 678-9996", as it is typed */
const toInput = (phone: string | null) => usPhoneInput(phone ?? '')

export function TipPhoneCard() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { canManageOrganizationSettings } = useOrgRole()
  /** What is being typed; undefined while only shown */
  const [phone, setPhone] = useState<string>()
  const { data } = useQuery({ queryKey: QUERY_KEY, queryFn: () => api.orgSettings.get() })
  const saved = data?.tipPhoneNumber ?? null

  const save = useMutation({
    mutationFn: (tipPhoneNumber: string | null) => api.orgSettings.update({ tipPhoneNumber }),
    onSuccess: (settings) => {
      queryClient.setQueryData(QUERY_KEY, settings)
      toast.success(
        t(settings.tipPhoneNumber ? 'settings.tipPhoneSaved' : 'settings.tipPhoneRemoved')
      )
      setPhone(undefined)
    },
    onError: (error) => {
      const code = error instanceof ApiError ? error.code : ''
      const problem = KNOWN_PROBLEMS.includes(code) ? code : 'UNKNOWN'
      toast.error(t(`settings.tipPhoneProblem.${problem}`))
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (save.isPending) return
    if (phone === toInput(saved)) return setPhone(undefined)
    save.mutate(phone?.trim() || null)
  }

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted">
            <HandCoins className="h-4 w-4 text-primary" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-medium text-foreground">{t('settings.tipPhone')}</h3>
            <p className="text-xs text-muted-foreground">{t('settings.tipPhoneDescription')}</p>
          </div>
        </div>
        {phone === undefined ? (
          <div className="flex shrink-0 items-center gap-3">
            <span className="text-sm tabular-nums text-foreground">
              {saved ? formatPhone(saved) : data ? t('settings.tipPhoneNone') : ''}
            </span>
            {canManageOrganizationSettings ? (
              <Button
                size="sm"
                variant="outline"
                disabled={!data}
                onClick={() => setPhone(toInput(saved))}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                {t('common.edit')}
              </Button>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                <Lock className="h-3 w-3" aria-hidden="true" />
                {t('settings.adminOnly')}
              </span>
            )}
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
            <Input
              type="tel"
              autoFocus
              className="w-44"
              aria-label={t('settings.tipPhone')}
              placeholder="(878) 555-0100"
              value={phone}
              disabled={save.isPending}
              onChange={(event) => setPhone(usPhoneInput(event.target.value))}
            />
            <Button type="submit" size="sm" disabled={save.isPending}>
              {save.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {t('common.save')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={save.isPending}
              onClick={() => setPhone(undefined)}
            >
              {t('common.cancel')}
            </Button>
          </form>
        )}
      </div>
    </Card>
  )
}
