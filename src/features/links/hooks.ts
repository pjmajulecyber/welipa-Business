import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useApi } from '@/api/ApiProvider';
import type { CreatePaymentLinkRequest } from '@/api/schemas';

import { qk } from '../queryKeys';

export function useLinks(status?: string, enabled = true) {
  const api = useApi();
  return useQuery({ queryKey: qk.links(status), queryFn: () => api.listPaymentLinks(status), enabled });
}

export function useLink(id: string) {
  const api = useApi();
  return useQuery({ queryKey: qk.link(id), queryFn: () => api.getPaymentLink(id), refetchInterval: (q) => (q.state.data?.status === 'ACTIVE' ? 5000 : false) });
}

export function useCreateLink() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ req, key }: { req: CreatePaymentLinkRequest; key: string }) => api.createPaymentLink(req, key),
    onSuccess: (l) => {
      qc.setQueryData(qk.link(l.id), l);
      void qc.invalidateQueries({ queryKey: qk.linksAll });
    },
  });
}

export function useCancelLink() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.cancelPaymentLink(id),
    onSuccess: (l) => {
      qc.setQueryData(qk.link(l.id), l);
      void qc.invalidateQueries({ queryKey: qk.linksAll });
    },
  });
}
