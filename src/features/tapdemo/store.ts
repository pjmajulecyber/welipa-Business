import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { DemoTransaction } from './engine';

/**
 * Demo Tap to Pay history, kept on this device only and entirely apart from real payments.
 * Nothing here is ever sent to the backend or added to sales, settlements or reports.
 */
type DemoState = {
  items: DemoTransaction[];
  add: (tx: DemoTransaction) => void;
  clear: () => void;
  /** The one-time Demo Mode notice has been acknowledged on this device. */
  noticeSeen: boolean;
  ackNotice: () => void;
};

const MAX_ITEMS = 50;

export const useTapDemo = create<DemoState>()(
  persist(
    (set) => ({
      items: [],
      add: (tx) => set((s) => ({ items: [tx, ...s.items.filter((i) => i.id !== tx.id)].slice(0, MAX_ITEMS) })),
      clear: () => set({ items: [] }),
      noticeSeen: false,
      ackNotice: () => set({ noticeSeen: true }),
    }),
    { name: 'welipa.tapdemo', storage: createJSONStorage(() => AsyncStorage) },
  ),
);

export function useDemoTransaction(id: string | undefined) {
  return useTapDemo((s) => s.items.find((i) => i.id === id));
}

/** True once the stored demo state has loaded, so the one-time notice never flashes for returning users. */
export function useTapDemoHydrated() {
  return useSyncExternalStore(
    (notify) => useTapDemo.persist.onFinishHydration(notify),
    () => useTapDemo.persist.hasHydrated(),
    () => false,
  );
}
