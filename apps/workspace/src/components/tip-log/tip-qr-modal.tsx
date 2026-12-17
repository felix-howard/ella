/** Shows the QR code and offers the sheet to print or to send */
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { pdf } from '@react-pdf/renderer'
import { Download, Loader2, Printer } from 'lucide-react'
import {
  Button,
  buttonVariants,
  Modal,
  ModalDescription,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@ella/ui'
import { formatPhone } from '../../lib/formatters'
import { qrPath, tipSignUpLink } from './tip-qr'
import { TipQrSheet } from './tip-qr-sheet-pdf'

interface TipQrModalProps {
  officeName: string
  tipPhoneNumber: string
  onClose: () => void
}

/** The sheet as a local file; null while it is made */
function useSheet(officeName: string, tipPhoneNumber: string) {
  const [sheet, setSheet] = useState<{ url: string | null; isFailed: boolean }>({
    url: null,
    isFailed: false,
  })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let url: string | null = null
    let isClosed = false
    pdf(<TipQrSheet officeName={officeName} tipPhoneNumber={tipPhoneNumber} />)
      .toBlob()
      .then((blob) => {
        if (isClosed) return
        url = URL.createObjectURL(blob)
        setSheet({ url, isFailed: false })
      })
      .catch((error: unknown) => {
        console.error('Tip sheet failed:', error)
        if (!isClosed) setSheet({ url: null, isFailed: true })
      })
    return () => {
      isClosed = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [officeName, tipPhoneNumber, attempt])
  const retry = () => {
    setSheet({ url: null, isFailed: false })
    setAttempt((count) => count + 1)
  }
  return { ...sheet, retry }
}

export function TipQrModal({ officeName, tipPhoneNumber, onClose }: TipQrModalProps) {
  const { t } = useTranslation()
  const { url, isFailed, retry } = useSheet(officeName, tipPhoneNumber)
  const { path, size } = useMemo(() => qrPath(tipSignUpLink(tipPhoneNumber)), [tipPhoneNumber])

  return (
    <Modal
      open
      onClose={onClose}
      closeButtonAriaLabel={t('common.close')}
      aria-labelledby="tip-qr-title"
    >
      <ModalHeader>
        <ModalTitle id="tip-qr-title">{t('tipLog.qr.title')}</ModalTitle>
        <ModalDescription className="text-muted-foreground">{t('tipLog.qr.text')}</ModalDescription>
      </ModalHeader>
      <div className="flex flex-col items-center gap-2">
        {/* Always black on white: many phones cannot read an inverted code */}
        <svg
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label={t('tipLog.qr.alt', { phone: formatPhone(tipPhoneNumber) })}
          className="w-56 rounded-lg bg-white"
          shapeRendering="crispEdges"
        >
          <path d={path} fill="#000000" />
        </svg>
        <p className="text-lg font-semibold tabular-nums text-foreground">
          {formatPhone(tipPhoneNumber)}
        </p>
      </div>
      <ModalFooter className="flex-wrap">
        {isFailed ? (
          <>
            <p role="alert" className="mr-auto self-center text-sm text-error">
              {t('tipLog.qr.failed')}
            </p>
            <Button variant="outline" onClick={retry}>
              {t('common.retry')}
            </Button>
          </>
        ) : !url ? (
          <Button disabled>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            {t('tipLog.qr.preparing')}
          </Button>
        ) : (
          <>
            <a href={url} download="tip-qr.pdf" className={buttonVariants({ variant: 'outline' })}>
              <Download className="h-4 w-4" aria-hidden="true" />
              {t('tipLog.qr.download')}
            </a>
            <a href={url} target="_blank" rel="noreferrer" className={buttonVariants()}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              {t('tipLog.qr.print')}
            </a>
          </>
        )}
      </ModalFooter>
    </Modal>
  )
}
