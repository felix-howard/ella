/** The PDF of a report as the answer to the tech or to staff */
import type { Context } from 'hono'
import type { TipReportFile } from '../../services/tip-log/tip-salon-report-service'

export function sendTipReportFile(c: Context, file: TipReportFile) {
  if (file.status === 'OK') {
    return c.body(new Uint8Array(file.pdf), 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${file.fileName}"`,
    })
  }
  return sendTipReportProblem(c, file.status)
}

/** Never 404 on the page of a tech, where that means: this link is not valid any more */
export function sendTipReportProblem(c: Context, status: Exclude<TipReportFile['status'], 'OK'>) {
  if (status === 'CHANGED') {
    return c.json({ error: 'TIP_REPORT_CHANGED', message: 'The numbers changed meanwhile' }, 409)
  }
  const error = status === 'NOT_FOUND' ? 'TIP_REPORT_NOT_FOUND' : status
  return c.json({ error, message: 'There is no such report' }, 400)
}
