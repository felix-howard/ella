/** Saves a setting and says when that did not work */
import { useState } from 'react'

export function useSettingsChange() {
  const [isSaving, setIsSaving] = useState(false)
  const [hasFailed, setHasFailed] = useState(false)

  /** Tells whether it is saved now */
  async function save(change: () => Promise<void>): Promise<boolean> {
    setIsSaving(true)
    setHasFailed(false)
    try {
      await change()
      return true
    } catch {
      setHasFailed(true)
      return false
    } finally {
      setIsSaving(false)
    }
  }

  return { save, isSaving, hasFailed }
}
