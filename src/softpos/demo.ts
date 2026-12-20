import type { SoftPosSdk } from './types';

/**
 * DEMO ONLY (mock API mode). Simulates the SDK's tap so the flow can be reviewed. It reads no
 * card and produces a fake token the mock backend understands. Never shipped in http mode.
 */
export function createDemoSdk(opts: { delayMs?: number } = {}): SoftPosSdk & { nextCard: { scheme: 'VISA' | 'MASTERCARD'; last4: string } } {
  const sdk = {
    name: 'SoftPOS simulator (demo)',
    simulated: true,
    nextCard: { scheme: 'VISA' as 'VISA' | 'MASTERCARD', last4: '4242' },
    checkEligibility: async () => ({ eligible: true as const, nfcEnabled: true as const }),
    attest: async () => 'demo-attestation.eligible',
    startTap: async () => {
      await new Promise((r) => setTimeout(r, opts.delayMs ?? 2600));
      const c = sdk.nextCard;
      sdk.nextCard = c.scheme === 'VISA' ? { scheme: 'MASTERCARD', last4: '5100' } : { scheme: 'VISA', last4: '4242' };
      // Like a real SDK result, every tap yields a distinct token (the backend refuses a replayed one).
      const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      return { kind: 'card_read' as const, sdkResultToken: `demo-sdk.${c.scheme}.${c.last4}.${nonce}` };
    },
  };
  return sdk;
}
