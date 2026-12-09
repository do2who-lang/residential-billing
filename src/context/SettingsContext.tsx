import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/context/I18nContext';
import { authSettingsRef, settingsDocRef } from '@/firebase/collections';
import { isFirebaseConfigured } from '@/firebase/config';
import { errorKey } from '@/lib/errors';
import type { TranslationKey } from '@/lib/i18n';
import type { BuildingSettings } from '@/types/models';

export const DEFAULT_SETTINGS: BuildingSettings = {
  name: 'My Building',
  address: '',
  currency: 'JOD',
  defaultLang: 'en',
  cashOnHandMinor: 0,
  cashCountedAt: null,
  residentPasswordRequired: false,
};

interface SettingsValue {
  settings: BuildingSettings;
  loading: boolean;
  error: TranslationKey | null;
  saveSettings: (next: BuildingSettings) => Promise<void>;
}

const SettingsContext = createContext<SettingsValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const { firebaseUser, phonePortal, hasAccess } = useAuth();
  const i18n = useI18n();
  const applyDefaultLang = i18n?.applyDefaultLang;
  const uid = firebaseUser?.uid ?? null;
  const [settings, setSettings] = useState<BuildingSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(isFirebaseConfigured);
  const [error, setError] = useState<TranslationKey | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    if (!uid && phonePortal) {
      setSettings(phonePortal.settings);
      applyDefaultLang?.(phonePortal.settings.defaultLang);
      setLoading(false);
      setError(null);
      return;
    }
    // Settings are only readable by an active profile. Subscribing while signed
    // out fails permanently, so wait for access and resubscribe per account.
    if (!uid || !hasAccess) {
      setSettings(DEFAULT_SETTINGS);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    const unsubscribe = onSnapshot(
      settingsDocRef(),
      (snapshot) => {
        if (snapshot.exists()) {
          const loaded = snapshot.data();
          setSettings(loaded);
          applyDefaultLang?.(loaded.defaultLang);
        } else {
          setSettings(DEFAULT_SETTINGS);
        }
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(errorKey(err));
        setLoading(false);
      },
    );
    return unsubscribe;
  }, [uid, phonePortal, hasAccess, applyDefaultLang]);

  const saveSettings = useCallback(async (next: BuildingSettings) => {
    await setDoc(settingsDocRef(), next, { merge: true });
    // Immediately lock settings/auth when password login is enabled; when disabled,
    // ResidentPortalPublisher writes settings/auth right after resident portal docs are ready.
    if (next.residentPasswordRequired) {
      await setDoc(authSettingsRef(), {
        residentPasswordRequired: true,
        updatedAt: serverTimestamp(),
      });
    }
  }, []);

  const value = useMemo<SettingsValue>(
    () => ({ settings, loading, error, saveSettings }),
    [settings, loading, error, saveSettings],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside <SettingsProvider>');
  return ctx;
}
