/**
 * Boundary to a certified SoftPOS (PCI MPoC) SDK supplied through the acquiring partner.
 *
 * Welipa never reads cards itself: no card kernel, no PIN entry, no PAN/CVV in app memory or
 * the Welipa database. The SDK captures the card in its own secure environment and returns an
 * opaque, signed result token that the backend verifies with the acquirer.
 */

export type Eligibility =
  | { eligible: true; nfcEnabled: true }
  | { eligible: false; reason: 'NO_NFC' | 'NFC_OFF' | 'OS_TOO_OLD' | 'ROOTED_OR_TAMPERED' | 'UNSUPPORTED_PLATFORM' | 'NOT_INTEGRATED' | 'DEVICE_NOT_APPROVED' };

export type TapOutcome =
  | { kind: 'card_read'; sdkResultToken: string }
  | { kind: 'cancelled' }
  | { kind: 'timeout' }
  | { kind: 'error'; message: string };

export interface SoftPosSdk {
  /** Human-readable name shown in Settings › Devices. */
  readonly name: string;
  /** True when this is a simulator that cannot read real cards. */
  readonly simulated: boolean;
  /** Local checks only (NFC hardware/state, OS, integrity). The backend has the final say. */
  checkEligibility(): Promise<Eligibility>;
  /** Device attestation for registering this phone with the SoftPOS partner. */
  attest(): Promise<string>;
  /**
   * Hands control to the SDK's own secure card-read UI for the given session.
   * Resolves when a card was read (with an opaque token), or the tap was cancelled or timed out.
   */
  startTap(session: { softposSession: string; amount: string; currency: string }): Promise<TapOutcome>;
}
