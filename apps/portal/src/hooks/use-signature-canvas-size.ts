import { useEffect, type RefObject } from 'react'
import type SignatureCanvas from 'react-signature-canvas'

/**
 * Syncs the canvas's intrinsic resolution to its CSS-rendered size × DPR.
 * Without this, signature_pad maps pointer coordinates into the default
 * 300×150 canvas space, so strokes drift away from the cursor. Runs again on any
 * size change (responsive breakpoints, window resize) and preserves strokes.
 */
export function useSignatureCanvasSize(padRef: RefObject<SignatureCanvas | null>): void {
  useEffect(() => {
    const pad = padRef.current
    if (!pad) return
    const canvas = pad.getCanvas()

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return
      const ratio = Math.max(window.devicePixelRatio || 1, 1)
      const data = pad.toData()
      canvas.width = rect.width * ratio
      canvas.height = rect.height * ratio
      canvas.getContext('2d')?.scale(ratio, ratio)
      pad.clear() // canvas resize resets the drawing surface
      if (data.length) pad.fromData(data)
    }

    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [padRef])
}
