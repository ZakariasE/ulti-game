import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import en from './en'
import hu from './hu'

// UI language. Hungarian is the source language: strings in the code ARE the
// Hungarian text and double as keys. `en` maps them to English; `hu` maps the
// few English server messages to Hungarian. Missing entries fall back to the
// key itself. Ulti's own vocabulary (Parti, Betli, Kontra, Buli…) is never
// translated. Interpolation: tr('{name} passzolt', { name }).
export const LANGS = ['hu', 'en']
const KEY = 'ulti:lang'
const DICTS = { en, hu }

let currentLang = 'hu' // for code outside React (reducer, lib helpers)

export function getLang() {
  return currentLang
}

export function tr(key, vars, lang = currentLang) {
  if (key == null) return ''
  let s = DICTS[lang] && DICTS[lang][key] != null ? DICTS[lang][key] : key
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m))
  return s
}

const I18nContext = createContext({ lang: 'hu', setLang: () => {} })

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState('hu')
  useEffect(() => {
    const saved = localStorage.getItem(KEY)
    if (LANGS.includes(saved)) setLangState(saved)
  }, [])
  currentLang = lang
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  const setLang = useCallback((l) => {
    if (!LANGS.includes(l)) return
    localStorage.setItem(KEY, l)
    setLangState(l)
  }, [])
  return <I18nContext.Provider value={{ lang, setLang }}>{children}</I18nContext.Provider>
}

export function useLang() {
  return useContext(I18nContext)
}

// t(key, vars) bound to the current language; re-renders on a language switch.
export function useT() {
  const { lang } = useContext(I18nContext)
  return useCallback((key, vars) => tr(key, vars, lang), [lang])
}
