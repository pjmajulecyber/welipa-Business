import { useQuery } from '@tanstack/react-query';

import { useApi } from '@/api/ApiProvider';

import { qk } from '../queryKeys';

export function useDashboard(branchId: string | null, enabled = true) {
  const api = useApi();
  return useQuery({ queryKey: qk.dashboard(branchId), queryFn: () => api.getDashboard(branchId), enabled, refetchInterval: 30_000 });
}
