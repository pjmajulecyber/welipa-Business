import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useApi } from '@/api/ApiProvider';
import type { ExceptionFilter, ReportQuery } from '@/api/client';
import type {
  AddSettlementAccountRequest,
  BranchInput,
  CreateMerchantRequest,
  InviteEmployeeRequest,
  KybDocumentUpload,
  ReconActionRequest,
  UpdateEmployeeRequest,
  UpdateMerchantRequest,
} from '@/api/schemas';

import { qk } from '../queryKeys';

// Branches
export function useBranch(id: string | undefined) {
  const api = useApi();
  return useQuery({ queryKey: qk.branch(id ?? ''), queryFn: () => api.getBranch(id as string), enabled: !!id });
}
export function useSaveBranch(id?: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: BranchInput) => (id ? api.updateBranch(id, req) : api.createBranch(req)),
    onSuccess: (b) => {
      qc.setQueryData(qk.branch(b.id), b);
      void qc.invalidateQueries({ queryKey: qk.branches });
      void qc.invalidateQueries({ queryKey: ['capabilities'] });
    },
  });
}

// Team
export function useEmployee(id: string | undefined) {
  const api = useApi();
  return useQuery({ queryKey: qk.employee(id ?? ''), queryFn: () => api.getEmployee(id as string), enabled: !!id });
}
export function useInvite() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({ mutationFn: (req: InviteEmployeeRequest) => api.inviteEmployee(req), onSuccess: () => void qc.invalidateQueries({ queryKey: qk.employees }) });
}
export function useUpdateEmployee(id: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: UpdateEmployeeRequest) => api.updateEmployee(id, req),
    onSuccess: (e) => {
      qc.setQueryData(qk.employee(id), e);
      void qc.invalidateQueries({ queryKey: qk.employees });
      void qc.invalidateQueries({ queryKey: ['activity'] });
    },
  });
}
export function useActivity(filter?: { employeeId?: string; branchId?: string }, enabled = true) {
  const api = useApi();
  return useQuery({ queryKey: qk.activity(filter), queryFn: () => api.listActivity(filter), enabled });
}
export function useDevices(enabled = true) {
  const api = useApi();
  return useQuery({ queryKey: qk.devices, queryFn: () => api.listDevices(), enabled });
}
export function useUpdateDevice() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, req }: { id: string; req: { branchId?: string | null; assignedEmployeeId?: string | null } }) => api.updateDevice(id, req),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.devices }),
  });
}

// Business profile & verification
export function useCreateMerchant() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: CreateMerchantRequest) => api.createMerchant(req),
    onSuccess: (m) => {
      qc.setQueryData(qk.merchant, m);
      void qc.invalidateQueries();
    },
  });
}
export function useUpdateMerchant() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({ mutationFn: (req: UpdateMerchantRequest) => api.updateMerchant(req), onSuccess: (m) => qc.setQueryData(qk.merchant, m) });
}
export function useKyb() {
  const api = useApi();
  return useQuery({ queryKey: qk.kyb, queryFn: () => api.getKyb(), refetchInterval: (q) => (q.state.data?.status === 'UNDER_REVIEW' ? 5000 : false) });
}
function useKybMutation<A>(fn: (a: A) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.kyb });
      void qc.invalidateQueries({ queryKey: qk.merchant });
      void qc.invalidateQueries({ queryKey: ['capabilities'] });
    },
  });
}
export function useUploadKybDoc() {
  const api = useApi();
  return useKybMutation((d: KybDocumentUpload) => api.uploadKybDocument(d));
}
export function useSubmitKyb() {
  const api = useApi();
  return useKybMutation((_: void) => api.submitKyb());
}
export function useAnswerKyb() {
  const api = useApi();
  return useKybMutation(({ id, answer }: { id: string; answer: string }) => api.answerKybRequest(id, answer));
}

// Money out
export function useReport(q: ReportQuery, enabled = true) {
  const api = useApi();
  return useQuery({ queryKey: qk.report(q), queryFn: () => api.getReport(q), enabled, placeholderData: (prev) => prev });
}
export function useSettlementSummary(enabled = true) {
  const api = useApi();
  return useQuery({ queryKey: qk.settlementSummary, queryFn: () => api.getSettlementSummary(), enabled });
}
export function useSettlements(enabled = true) {
  const api = useApi();
  return useQuery({ queryKey: qk.settlements, queryFn: () => api.listSettlements(), enabled });
}
export function useSettlement(id: string | undefined) {
  const api = useApi();
  return useQuery({ queryKey: qk.settlement(id ?? ''), queryFn: () => api.getSettlement(id as string), enabled: !!id });
}
export function useSettlementAccounts(enabled = true) {
  const api = useApi();
  return useQuery({ queryKey: qk.settlementAccounts, queryFn: () => api.listSettlementAccounts(), enabled });
}
export function useAddSettlementAccount() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({ mutationFn: (req: AddSettlementAccountRequest) => api.addSettlementAccount(req), onSuccess: () => void qc.invalidateQueries({ queryKey: qk.settlementAccounts }) });
}
export function useSetPrimaryAccount() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => api.setPrimarySettlementAccount(id), onSuccess: () => void qc.invalidateQueries({ queryKey: qk.settlementAccounts }) });
}

// Reconciliation
export function useReconSummary(enabled = true) {
  const api = useApi();
  return useQuery({ queryKey: qk.reconSummary, queryFn: () => api.getReconSummary(), enabled });
}
export function useReconExceptions(f: ExceptionFilter, enabled = true) {
  const api = useApi();
  return useQuery({ queryKey: qk.reconExceptions(f), queryFn: () => api.listReconExceptions(f), enabled });
}
export function useReconException(id: string | undefined) {
  const api = useApi();
  return useQuery({ queryKey: qk.reconException(id ?? ''), queryFn: () => api.getReconException(id as string), enabled: !!id });
}
export function useReconAction(id: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: ReconActionRequest) => api.actOnReconException(id, req),
    onSuccess: (x) => {
      qc.setQueryData(qk.reconException(id), x);
      void qc.invalidateQueries({ queryKey: ['recon'] });
    },
  });
}
