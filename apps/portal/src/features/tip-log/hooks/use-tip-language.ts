/** The language saved with the tip log decides the page; it is also the one of the texts */
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import i18n from '../../../lib/i18n'
import type { TipLanguage } from '../lib/tip-api'

export type PageLanguage = 'vi' | 'en'

const STORAGE_KEY = 'ella-language'

/** Before the tip log is loaded: the last choice on this phone, otherwise Vietnamese */
export async function applyInitialTipLanguage(): Promise<void> {
  let stored: string | null = null
  try {
    stored = localStorage.getItem(STORAGE_KEY)
  } catch {
    // Private browsing
  }
  if (!stored) await i18n.changeLanguage('vi')
}

/** Changes the page at once and remembers it on this phone */
export function switchPageLanguage(language: PageLanguage): void {
  try {
    localStorage.setItem(STORAGE_KEY, language)
  } catch {
    // Private browsing: lasts for this visit
  }
  void i18n.changeLanguage(language)
}

export function useTipLanguage(saved: TipLanguage | undefined): PageLanguage {
  const { t, i18n: current } = useTranslation()
  const language: PageLanguage = current.language === 'en' ? 'en' : 'vi'

  useEffect(() => {
    if (saved) void i18n.changeLanguage(saved === 'EN' ? 'en' : 'vi')
  }, [saved])

  const title = t('tips.title')
  useEffect(() => {
    const previous = { lang: document.documentElement.lang, title: document.title }
    // Screen readers need the language to pronounce Vietnamese
    document.documentElement.lang = language
    document.title = title
    return () => {
      document.documentElement.lang = previous.lang
      document.title = previous.title
    }
  }, [language, title])

  return language
}
