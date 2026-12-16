import NetInfo from '@react-native-community/netinfo';
import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/** Wire TanStack Query's online state to NetInfo once at startup. */
export function setupOnlineManager() {
  if (Platform.OS === 'web') {
    // WEB PREVIEW ONLY: NetInfo's web reachability check fetches the site root, which fails when the
    // preview is served from a sub-path (for example a hosted link) and would mark the app offline.
    // On web, trust the browser's own online flag instead. Native builds keep the NetInfo check.
    NetInfo.configure({ reachabilityShouldRun: () => false });
    onlineManager.setEventListener((setOnline) =>
      NetInfo.addEventListener((state) => setOnline(state.isConnected !== false)),
    );
    return;
  }
  onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((state) => {
      setOnline(state.isConnected !== false && state.isInternetReachable !== false);
    }),
  );
}

export function useIsOnline(): boolean {
  return useSyncExternalStore(
    (cb) => onlineManager.subscribe(cb),
    () => onlineManager.isOnline(),
    () => true,
  );
}
