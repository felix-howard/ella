/** The salons a tech works at. A closed one keeps its days. */
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Loader2, Pencil, Plus, Store, X } from 'lucide-react'
import { Badge, Button, Card, Input } from '@ella/ui'
import { tipLogApi, type TipStaffLog, type TipWorkplace } from '../../lib/tip-log-api'
import { workplaceLabel } from './tip-log-labels'
import type { TipLogChanges } from './use-tip-log'

const MAX_NAME_LENGTH = 120

interface TipWorkplacesCardProps {
  tipLog: TipStaffLog
  changes: TipLogChanges
}

export function TipWorkplacesCard({ tipLog, changes }: TipWorkplacesCardProps) {
  const { t } = useTranslation()
  const { workplaces } = tipLog
  /** The salon being renamed, or "new" */
  const [editing, setEditing] = useState<string>()
  const canClose = workplaces.filter(({ isActive }) => isActive).length > 1
  const done = () => setEditing(undefined)

  const add = (name: string) =>
    changes.start({
      key: 'salon-new',
      run: (logId, month) => tipLogApi.addWorkplace(logId, name, month),
      onDone: done,
    })
  const update = (salon: TipWorkplace, input: { name?: string; isActive?: boolean }) =>
    changes.start({
      key: `salon-${salon.id}`,
      run: (logId, month) => tipLogApi.updateWorkplace(logId, salon.id, input, month),
      onDone: done,
    })

  return (
    <Card className="p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
          <Store className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          {t('tipLog.salons.title')}
        </h3>
        {editing !== 'new' && (
          <Button
            size="sm"
            variant="outline"
            disabled={changes.isPending}
            onClick={() => setEditing('new')}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t('tipLog.salons.add')}
          </Button>
        )}
      </div>
      <ul className="divide-y divide-border/60">
        {workplaces.map((salon) => {
          const label = workplaceLabel(workplaces, salon.id, t)
          return (
            <li key={salon.id} className="py-2">
              {editing === salon.id ? (
                <SalonNameForm
                  initialName={salon.name ?? ''}
                  isPending={changes.isPending}
                  onSave={(name) => update(salon, { name })}
                  onCancel={done}
                />
              ) : (
                <div className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 break-words text-foreground">
                    {label}{' '}
                    {!salon.isActive && (
                      <Badge variant="secondary" size="sm">
                        {t('tipLog.salons.closed')}
                      </Badge>
                    )}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={t('tipLog.salons.rename', { name: label })}
                    disabled={changes.isPending}
                    onClick={() => setEditing(salon.id)}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  {(canClose || !salon.isActive) && (
                    <Button
                      variant="ghost"
                      className="h-8 px-2 text-xs"
                      disabled={changes.isPending}
                      onClick={() => update(salon, { isActive: !salon.isActive })}
                    >
                      {changes.pendingKey === `salon-${salon.id}` && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      )}
                      {t(salon.isActive ? 'tipLog.salons.close' : 'tipLog.salons.reopen')}
                    </Button>
                  )}
                </div>
              )}
            </li>
          )
        })}
        {editing === 'new' && (
          <li className="py-2">
            <SalonNameForm
              initialName=""
              isPending={changes.isPending}
              onSave={add}
              onCancel={done}
            />
          </li>
        )}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">{t('tipLog.salons.hint')}</p>
    </Card>
  )
}

interface SalonNameFormProps {
  initialName: string
  isPending: boolean
  onSave: (name: string) => void
  onCancel: () => void
}

function SalonNameForm({ initialName, isPending, onSave, onCancel }: SalonNameFormProps) {
  const { t } = useTranslation()
  const [name, setName] = useState(initialName)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (name.trim() && !isPending) onSave(name)
  }
  return (
    <form onSubmit={submit} className="flex items-center gap-1.5">
      <Input
        autoFocus
        value={name}
        maxLength={MAX_NAME_LENGTH}
        disabled={isPending}
        aria-label={t('tipLog.salons.name')}
        placeholder={t('tipLog.salons.name')}
        onChange={(event) => setName(event.target.value)}
      />
      <Button
        type="submit"
        size="icon"
        variant="ghost"
        className="shrink-0"
        aria-label={t('common.save')}
        disabled={isPending || !name.trim()}
      >
        {isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Check className="h-4 w-4" aria-hidden="true" />
        )}
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="shrink-0"
        aria-label={t('common.cancel')}
        disabled={isPending}
        onClick={onCancel}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </Button>
    </form>
  )
}
