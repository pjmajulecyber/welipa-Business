import { useTranslation } from 'react-i18next';

import type { SettlementStatusValue } from '@/api/schemas';
import { Pill, type IconName } from '@/components';
import type { Tone } from '@/components/Tiles';

export const SETTLEMENT_PRESENT: Record<SettlementStatusValue, { tone: Tone; icon: IconName }> = {
  PENDING: { tone: 'checking', icon: 'calendar-outline' },
  PROCESSING: { tone: 'pending', icon: 'sync-outline' },
  SETTLED: { tone: 'success', icon: 'business-outline' },
  FAILED: { tone: 'danger', icon: 'alert-circle-outline' },
  ON_HOLD: { tone: 'pending', icon: 'pause-circle-outline' },
};

export function SettlementStatusPill({ status }: { status: SettlementStatusValue }) {
  const { t } = useTranslation();
  const p = SETTLEMENT_PRESENT[status];
  return <Pill label={t(`settlements.status.${status}`)} tone={p.tone} icon={p.icon} />;
}
