import type {
  ActivityEntry,
  AddSettlementAccountRequest,
  AppNotification,
  AuthResult,
  Branch,
  BranchInput,
  Capabilities,
  CreateMerchantRequest,
  CreatePaymentLinkRequest,
  CreatePaymentRequest,
  Dashboard,
  Device,
  Employee,
  InviteEmployeeRequest,
  Kyb,
  KybDocumentUpload,
  LoginRequest,
  Me,
  Merchant,
  NotificationSettings,
  OtpChallenge,
  Payment,
  PaymentFilter,
  PaymentLink,
  ReconActionRequest,
  ReconException,
  ReconSummary,
  RecoveryRequest,
  Refund,
  RefundRequest,
  RegisterRequest,
  Report,
  Settlement,
  SettlementAccount,
  SettlementSummary,
  SoftPosResult,
  StaticQr,
  Tokens,
  UpdateEmployeeRequest,
  UpdateMerchantRequest,
  VerifyPhoneRequest,
} from './schemas';

export type Page<T> = { items: T[]; nextCursor: string | null };

export type ReportQuery = { from: string; to: string; branchId?: string };
export type ExceptionFilter = { status?: 'OPEN' | 'INVESTIGATING' | 'RESOLVED'; type?: string; q?: string };

/**
 * Everything Welipa Business can ask of the Welipa Payment Engine. Screens never call this
 * directly: they use feature hooks, which call `useApi()`.
 *
 * The backend is the source of truth for payment status, permissions, capabilities,
 * fees, settlement and reconciliation. The app never computes or overrides any of them.
 */
export interface ApiClient {
  // Auth
  register(req: RegisterRequest): Promise<OtpChallenge>;
  verifyPhone(req: VerifyPhoneRequest): Promise<AuthResult>;
  login(req: LoginRequest): Promise<OtpChallenge>;
  refresh(refreshToken: string): Promise<Tokens>;
  logout(): Promise<void>;
  startRecovery(req: RecoveryRequest): Promise<OtpChallenge>;

  // Identity, business and onboarding
  getMe(): Promise<Me>;
  setActiveBranch(branchId: string): Promise<Me>;
  getMerchant(): Promise<Merchant>;
  createMerchant(req: CreateMerchantRequest): Promise<Merchant>;
  updateMerchant(req: UpdateMerchantRequest): Promise<Merchant>;
  getKyb(): Promise<Kyb>;
  uploadKybDocument(doc: KybDocumentUpload): Promise<Kyb>;
  submitKyb(): Promise<Kyb>;
  answerKybRequest(id: string, answer: string): Promise<Kyb>;

  // What can be accepted here, now
  getCapabilities(branchId: string | null): Promise<Capabilities>;

  // Payment Engine
  /** Sends `Idempotency-Key`. Repeating a key returns the original payment. */
  createPayment(req: CreatePaymentRequest, idempotencyKey: string): Promise<Payment>;
  getPayment(id: string): Promise<Payment>;
  listPayments(filter?: PaymentFilter): Promise<Page<Payment>>;
  /** Asks the provider for the latest status (for PENDING payments). */
  requeryPayment(id: string): Promise<Payment>;
  cancelPayment(id: string): Promise<Payment>;
  /** Passes the certified SoftPOS SDK's signed result to the backend, which verifies it with the acquirer. */
  submitSoftPosResult(id: string, result: SoftPosResult): Promise<Payment>;
  /** Sends `Idempotency-Key`. */
  refundPayment(id: string, req: RefundRequest, idempotencyKey: string): Promise<Refund>;

  // QR and links
  getStaticQr(branchId: string): Promise<StaticQr>;
  listPaymentLinks(status?: string): Promise<PaymentLink[]>;
  getPaymentLink(id: string): Promise<PaymentLink>;
  createPaymentLink(req: CreatePaymentLinkRequest, idempotencyKey: string): Promise<PaymentLink>;
  cancelPaymentLink(id: string): Promise<PaymentLink>;

  // Branches, team and devices
  listBranches(): Promise<Branch[]>;
  getBranch(id: string): Promise<Branch>;
  createBranch(req: BranchInput): Promise<Branch>;
  updateBranch(id: string, req: BranchInput): Promise<Branch>;
  listEmployees(): Promise<Employee[]>;
  getEmployee(id: string): Promise<Employee>;
  inviteEmployee(req: InviteEmployeeRequest): Promise<Employee>;
  updateEmployee(id: string, req: UpdateEmployeeRequest): Promise<Employee>;
  listActivity(filter?: { employeeId?: string; branchId?: string }): Promise<ActivityEntry[]>;
  listDevices(): Promise<Device[]>;
  updateDevice(id: string, req: { branchId?: string | null; assignedEmployeeId?: string | null }): Promise<Device>;
  /** Registers this device with the SoftPOS partner. Backend decides eligibility from the SDK attestation. */
  activateSoftPos(deviceId: string, attestation: string): Promise<Device>;

  // Money out and reporting
  getDashboard(branchId: string | null): Promise<Dashboard>;
  getReport(q: ReportQuery): Promise<Report>;
  getSettlementSummary(): Promise<SettlementSummary>;
  listSettlements(cursor?: string): Promise<Page<Settlement>>;
  getSettlement(id: string): Promise<Settlement>;
  listSettlementAccounts(): Promise<SettlementAccount[]>;
  addSettlementAccount(req: AddSettlementAccountRequest): Promise<SettlementAccount>;
  setPrimarySettlementAccount(id: string): Promise<SettlementAccount>;

  // Reconciliation
  getReconSummary(): Promise<ReconSummary>;
  listReconExceptions(filter?: ExceptionFilter): Promise<ReconException[]>;
  getReconException(id: string): Promise<ReconException>;
  actOnReconException(id: string, req: ReconActionRequest): Promise<ReconException>;

  // Notifications
  listNotifications(): Promise<AppNotification[]>;
  markNotificationRead(id: string): Promise<void>;
  markAllNotificationsRead(): Promise<void>;
  getNotificationSettings(): Promise<NotificationSettings>;
  updateNotificationSettings(s: Partial<NotificationSettings>): Promise<NotificationSettings>;
}
