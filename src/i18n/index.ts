import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from './en.json';

/**
 * English first for the Kenya pilot. Kiswahili is planned: add sw.json with the same keys and
 * list it here; screens need no changes.
 */
export type Language = 'en' | 'sw';
export const LANGUAGES: Language[] = ['en'];

export const resources = { en: { translation: en } } as const;

const i18n = createInstance();

void i18n.use(initReactI18next).init({
  resources,
  lng: 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
