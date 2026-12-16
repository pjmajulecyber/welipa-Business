import { createContext, useContext, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { usePrefs } from '@/state/prefs';

import { darkTheme, lightTheme, type Theme } from './tokens';

const ThemeContext = createContext<Theme>(lightTheme);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const override = usePrefs((s) => s.themeMode);
  const mode = override === 'system' ? (system === 'dark' ? 'dark' : 'light') : override;
  return <ThemeContext.Provider value={mode === 'dark' ? darkTheme : lightTheme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
