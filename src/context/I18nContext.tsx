import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { dirOf, isLang, translate, type Lang, type TranslationKey } from '@/lib/i18n';

const STORAGE_KEY = 'building-ledger.lang';

interface I18nValue {
  lang: Lang;
  dir: 'ltr' | 'rtl';
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  applyDefaultLang: (defaultLang: Lang) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

function readStoredLang(): Lang | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isLang(stored) ? stored : null;
  } catch {
    return null;
  }
}

function writeStoredLang(lang: Lang): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* ignore storage errors */
  }
}

function initialLang(): Lang {
  if (typeof window === 'undefined') return 'en';
  const stored = readStoredLang();
  if (stored) return stored;
  const browser = window.navigator.language?.toLowerCase() ?? '';
  return browser.startsWith('ar') ? 'ar' : 'en';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  useEffect(() => {
    const dir = dirOf(lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    writeStoredLang(next);
    setLangState(next);
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((current) => {
      const next = current === 'en' ? 'ar' : 'en';
      writeStoredLang(next);
      return next;
    });
  }, []);

  const applyDefaultLang = useCallback((defaultLang: Lang) => {
    if (readStoredLang() !== null) return;
    setLangState(defaultLang);
  }, []);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(lang, key, vars),
    [lang],
  );

  const value = useMemo<I18nValue>(
    () => ({ lang, dir: dirOf(lang), setLang, toggleLang, applyDefaultLang, t }),
    [lang, setLang, toggleLang, applyDefaultLang, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside <I18nProvider>');
  return ctx;
}
