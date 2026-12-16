import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { Language } from '@/i18n';

/** Small, non-sensitive UI preferences. Nothing secret belongs here. */
type PrefsState = {
  language: Language | null;
  hideBalances: boolean;
  themeMode: 'system' | 'light' | 'dark';
  biometricsEnabled: boolean;
  setLanguage: (l: Language) => void;
  toggleHideBalances: () => void;
  setThemeMode: (m: PrefsState['themeMode']) => void;
  setBiometricsEnabled: (v: boolean) => void;
};

export const usePrefs = create<PrefsState>()(
  persist(
    (set) => ({
      language: null,
      hideBalances: false,
      themeMode: 'system',
      biometricsEnabled: false,
      setLanguage: (language) => set({ language }),
      toggleHideBalances: () => set((s) => ({ hideBalances: !s.hideBalances })),
      setThemeMode: (themeMode) => set({ themeMode }),
      setBiometricsEnabled: (biometricsEnabled) => set({ biometricsEnabled }),
    }),
    { name: 'welipa.prefs', storage: createJSONStorage(() => AsyncStorage) },
  ),
);
