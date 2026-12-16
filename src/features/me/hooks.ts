import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import type { Branch, Employee, Permission } from '@/api/schemas';
import { can, canSeeTransactions } from '@/domain/roles';
import { marketOf } from '@/domain/markets';

import { qk } from '../queryKeys';

export function useMe() {
  const api = useApi();
  return useQuery({ queryKey: qk.me, queryFn: () => api.getMe(), staleTime: 60_000 });
}

export function useMerchant() {
  const api = useApi();
  return useQuery({
    queryKey: qk.merchant,
    queryFn: () => api.getMerchant(),
    staleTime: 60_000,
    retry: (count, e) => !(isApiError(e) && e.code === 'NOT_FOUND') && count < 2,
  });
}

/** Market settings (currency, time zone) for the signed-in business. Defaults to Kenya. */
export function useMarket() {
  const m = useMerchant();
  return marketOf(m.data?.country);
}

/** UI-side permission checks. The backend enforces the same rules on every request. */
export function usePermissions() {
  const me = useMe();
  const perms = me.data?.employee.permissions;
  return useMemo(
    () => ({
      loaded: !!perms,
      role: me.data?.employee.role,
      can: (p: Permission) => can(perms, p),
      seesTransactions: canSeeTransactions(perms),
    }),
    [perms, me.data?.employee.role],
  );
}

export function useBranches() {
  const api = useApi();
  const q = useQuery({ queryKey: qk.branches, queryFn: () => api.listBranches(), staleTime: 60_000 });
  const byId = useMemo(() => new Map<string, Branch>((q.data ?? []).map((b) => [b.id, b])), [q.data]);
  return { ...q, byId };
}

/** Employees for name lookups. Only fetched for roles that may manage the team. */
export function useEmployees(enabled = true) {
  const api = useApi();
  const q = useQuery({ queryKey: qk.employees, queryFn: () => api.listEmployees(), enabled, staleTime: 60_000 });
  const byId = useMemo(() => new Map<string, Employee>((q.data ?? []).map((e) => [e.id, e])), [q.data]);
  return { ...q, byId };
}

export function useActiveBranch() {
  const me = useMe();
  const branches = useBranches();
  const id = me.data?.activeBranchId ?? null;
  return { id, branch: id ? branches.byId.get(id) : undefined, branches };
}

export function useSetActiveBranch() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (branchId: string) => api.setActiveBranch(branchId),
    onSuccess: (me) => {
      qc.setQueryData(qk.me, me);
      void qc.invalidateQueries({ queryKey: ['capabilities'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useCapabilities(branchId: string | null | undefined) {
  const api = useApi();
  return useQuery({ queryKey: qk.capabilities(branchId ?? null), queryFn: () => api.getCapabilities(branchId ?? null), enabled: branchId !== undefined, staleTime: 15_000 });
}

export function employeeName(e: Pick<Employee, 'firstName' | 'lastName' | 'phone'> | undefined | null): string {
  if (!e) return '';
  const n = `${e.firstName} ${e.lastName}`.trim();
  return n || e.phone;
}
