import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Card, Divider, IconBadge, ListRow, Pill, Section } from '@/components';
import { formatMoney } from '@/lib/money';
import { useTheme } from '@/theme';

import { receiptDate, receiptTime } from '../receipt/model';
import { useTapDemo } from './store';

/**
 * Demo Tap to Pay results, listed apart from real transactions and never mixed into their
 * totals, filters, exports or reports. Every row says DEMO.
 */
export function DemoHistory() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space } = useTheme();
  const items = useTapDemo((s) => s.items);
  const clear = useTapDemo((s) => s.clear);
  if (items.length === 0) return null;
  return (
    <Section title={t('tapDemo.historyTitle')} description={t('tapDemo.historyBody')} actionLabel={t('tapDemo.clear')} onAction={clear}>
      <View testID="demo-history">
        <Card padded={false}>
          {items.map((d, i) => (
            <View key={d.id}>
              {i > 0 ? <Divider inset={space[4]} /> : null}
              <ListRow
                leading={<IconBadge icon="card-outline" tone="neutral" />}
                title={formatMoney(d.amount, d.currency)}
                subtitle={`${d.reference} · ${receiptDate(d.createdAt)} ${receiptTime(d.createdAt)}`}
                trailing={<Pill label={t(`tapDemo.status.${d.status}`)} tone={d.status === 'APPROVED' ? 'pending' : 'danger'} icon="flask-outline" />}
                onPress={d.status === 'APPROVED' ? () => router.push(`/tap-demo/receipt/${d.id}`) : undefined}
                chevron={d.status === 'APPROVED'}
              />
            </View>
          ))}
        </Card>
      </View>
    </Section>
  );
}
