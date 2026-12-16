import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useApi } from '@/api/ApiProvider';
import type { CreatePaymentRequest, Payment, PaymentFilter, RefundRequest } from '@/api/schemas';
import { uuid } from '@/lib/id';

import { qk } from '../queryKeys';
import { pollInterval } from './status';

export function usePayments(filter: PaymentFilter, enabled = true) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: qk.payments(filter),
    queryFn: ({ pageParam }) => api.listPayments({ ...filter, cursor: pageParam ?? undefined }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  });
}

export function useRecentPayments(limit = 6, branchId?: string | null) {
  const api = useApi();
  const filter: PaymentFilter = { limit, branchId: branchId ?? undefined };
  return useQuery({ queryKey: qk.payments(filter), queryFn: () => api.listPayments(filter), refetchInterval: 15_000 });
}

/** A single payment, polled while it is still moving. */
export function usePayment(id: string | undefined) {
  const api = useApi();
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.payment(id ?? ''),
    queryFn: async () => {
      const p = await api.getPayment(id as string);
      if (pollInterval(p) === false) {
        void qc.invalidateQueries({ queryKey: ['dashboard'] });
        void qc.invalidateQueries({ queryKey: qk.paymentsAll, refetchType: 'none' });
      }
      return p;
    },
    enabled: !!id,
    refetchInterval: (q) => pollInterval(q.state.data),
  });
}

/**
 * One intent = one payment. The key is derived for the exact request and reused on every retry
 * (after a timeout or lost connection), so the engine returns the original payment instead of
 * charging the customer twice. A changed request gets a new key.
 */
export function useIdempotencyKey(fingerprint: string) {
  const [state, setState] = useState(() => ({ fp: fingerprint, key: uuid() }));
  if (state.fp !== fingerprint) {
    // Adjusting state during render (React's documented pattern) so the new key is used at once.
    const next = { fp: fingerprint, key: uuid() };
    setState(next);
    return next.key;
  }
  return state.key;
}

export function useCreatePayment() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ req, key }: { req: CreatePaymentRequest; key: string }) => api.createPayment(req, key),
    onSuccess: (p) => {
      qc.setQueryData(qk.payment(p.id), p);
      void qc.invalidateQueries({ queryKey: qk.paymentsAll, refetchType: 'none' });
    },
  });
}

function usePaymentMutation<A>(fn: (id: string, a: A) => Promise<Payment>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, arg }: { id: string; arg: A }) => fn(id, arg),
    onSuccess: (p) => qc.setQueryData(qk.payment(p.id), p),
  });
}

export function useRequery() {
  const api = useApi();
  return usePaymentMutation<void>((id) => api.requeryPayment(id));
}

export function useCancelPayment() {
  const api = useApi();
  return usePaymentMutation<void>((id) => api.cancelPayment(id));
}

export function useSubmitSoftPos() {
  const api = useApi();
  return usePaymentMutation<string>((id, token) => api.submitSoftPosResult(id, { sdkResultToken: token }));
}

export function useRefund(paymentId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ req, key }: { req: RefundRequest; key: string }) => api.refundPayment(paymentId, req, key),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.payment(paymentId) });
      void qc.invalidateQueries({ queryKey: qk.paymentsAll });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
