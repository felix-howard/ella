/** The QR code that opens a text "TIP" to the tip number. Made here, nothing is sent anywhere. */
import qrcode from 'qrcode-generator'

/** White border the standard asks for, in modules */
const QUIET_ZONE = 4

/** iPhones need the "?&" form, Android accepts it too */
export function tipSignUpLink(tipPhoneNumber: string): string {
  return `sms:${tipPhoneNumber}?&body=TIP`
}

/** One SVG path of all dark squares, for the screen and the PDF alike */
export function qrPath(text: string): { path: string; size: number } {
  // "M" still scans when a tenth of a sheet on a salon wall is dirty or torn
  const code = qrcode(0, 'M')
  code.addData(text)
  code.make()
  const count = code.getModuleCount()
  let path = ''
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) {
      if (!code.isDark(row, column)) continue
      let width = 1
      while (column + width < count && code.isDark(row, column + width)) width += 1
      path += `M${column + QUIET_ZONE} ${row + QUIET_ZONE}h${width}v1h-${width}z`
      column += width
    }
  }
  return { path, size: count + 2 * QUIET_ZONE }
}
