import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useApi } from '@/api/ApiProvider';
import type { NotificationSettings } from '@/api/schemas';

import { qk } from '../queryKeys';

export function useNotifications() {
  const api = useApi();
  return useQuery({ queryKey: qk.notifications, queryFn: () => api.listNotifications(), refetchInterval: 30_000 });
}

export function useUnreadCount() {
  const n = useNotifications();
  return (n.data ?? []).filter((x) => !x.read).length;
}

export function useMarkRead() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string | 'all') => (id === 'all' ? api.markAllNotificationsRead() : api.markNotificationRead(id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.notifications }),
  });
}

export function useNotificationSettings() {
  const api = useApi();
  return useQuery({ queryKey: qk.notificationSettings, queryFn: () => api.getNotificationSettings() });
}

export function useUpdateNotificationSettings() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (s: Partial<NotificationSettings>) => api.updateNotificationSettings(s),
    onSuccess: (s) => qc.setQueryData(qk.notificationSettings, s),
  });
}
