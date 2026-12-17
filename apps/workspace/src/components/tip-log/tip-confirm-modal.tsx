/** Asks before a change that cannot simply be undone */
import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { Button, Modal, ModalDescription, ModalFooter, ModalHeader, ModalTitle } from '@ella/ui'

interface TipConfirmModalProps {
  title: string
  children: ReactNode
  confirmLabel: string
  isPending: boolean
  onConfirm: () => void
  onClose: () => void
}

export function TipConfirmModal({
  title,
  children,
  confirmLabel,
  isPending,
  onConfirm,
  onClose,
}: TipConfirmModalProps) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <Modal
      open
      onClose={onClose}
      closeOnEscape={!isPending}
      closeOnOverlayClick={!isPending}
      showCloseButton={!isPending}
      closeButtonAriaLabel={t('common.close')}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
    >
      <ModalHeader>
        <ModalTitle id={`${id}-title`}>{title}</ModalTitle>
        <ModalDescription id={`${id}-text`} className="text-muted-foreground">
          {children}
        </ModalDescription>
      </ModalHeader>
      <ModalFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
          {t('common.cancel')}
        </Button>
        <Button type="button" onClick={onConfirm} disabled={isPending}>
          {isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {confirmLabel}
        </Button>
      </ModalFooter>
    </Modal>
  )
}
