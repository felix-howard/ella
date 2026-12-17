/** The Excel or PDF of one year as the answer to the tech or to staff */
import type { Context } from 'hono'
import type { TipLog } from '@ella/db'
import { tipLogUrl } from '../../services/tip-log/tip-sms-recording'
import { makeTipYearFile, type TipYearFileFormat } from '../../services/tip-log/tip-year-export'

const CONTENT_TYPES: Record<TipYearFileFormat, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
}

const PROBLEMS = {
  INVALID_YEAR: {
    status: 400,
    en: 'This year cannot be downloaded.',
    vi: 'Không tải được năm này.',
  },
  NOTHING_LOGGED: {
    status: 400,
    en: 'Nothing is logged in this year.',
    vi: 'Năm này chưa ghi ngày nào.',
  },
  RATE_LIMITED: {
    status: 429,
    en: 'You downloaded several files just now. Please wait a minute, then try again.',
    vi: 'Bạn vừa tải nhiều lần. Chờ một phút rồi thử lại.',
  },
  FAILED: {
    status: 500,
    en: 'The file could not be made. Please try again, or contact your tax office.',
    vi: 'Chưa tạo được file. Thử lại hoặc liên hệ văn phòng thuế.',
  },
  BUSY: {
    status: 503,
    en: 'Many files are being made right now. Please try again in a minute.',
    vi: 'Đang có nhiều người tải. Một phút nữa thử lại.',
  },
} as const

const RETRY_AFTER_SECONDS = 60

/**
 * Never 404 on the page of a tech, where that means: this link is not valid any more.
 * The phone of a tech opens the address itself, so there the answer is a page to read.
 */
export function sendYearFileProblem(
  c: Context,
  code: keyof typeof PROBLEMS,
  { backTo, retryAfter = RETRY_AFTER_SECONDS }: { backTo?: TipLog; retryAfter?: number } = {}
) {
  const { status, en, vi } = PROBLEMS[code]
  if (status === 429 || status === 503) c.header('Retry-After', String(retryAfter))
  if (!backTo || !c.req.header('accept')?.includes('text/html')) {
    return c.json({ error: code, message: en }, status)
  }
  return c.html(
    `<!doctype html>
<html lang="vi">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tip log / Sổ tip</title>
<body style="font: 18px/1.5 sans-serif; margin: 32px 20px; color: #0f172a">
<p>${vi}</p>
<p lang="en">${en}</p>
<p><a href="${tipLogUrl(backTo.accessToken)}" style="color: #065f46">Về sổ tip / Back to the tip log</a></p>
</body>
</html>`,
    status
  )
}

export async function sendTipYearFile(
  c: Context,
  tipLog: TipLog,
  { backTo, ...target }: { year: number; format: TipYearFileFormat; backTo?: TipLog }
) {
  const result = await makeTipYearFile(tipLog, target).catch((error: unknown) => {
    // Staff get the usual answer; the phone of a tech has left the page already
    if (!backTo) throw error
    console.error(
      '[TipLog] File of a year failed:',
      error instanceof Error ? error.name : 'unknown'
    )
    return { status: 'FAILED' as const }
  })
  if (result.status !== 'OK') return sendYearFileProblem(c, result.status, { backTo })
  return c.body(new Uint8Array(result.file), 200, {
    'Content-Type': CONTENT_TYPES[result.format],
    'Content-Disposition': `attachment; filename="${result.fileName}"`,
  })
}
