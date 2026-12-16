import { useQuery } from '@tanstack/react-query';
import qrGenerator from 'qrcode-generator';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useApi } from '@/api/ApiProvider';
import { AppText, Banner, BrandMark, Button, ErrorState, Icon, LoadingRows, QrCode, Reveal, Screen } from '@/components';
import { documentHtml, sharePdf } from '@/lib/documents';
import { errorMessage } from '@/lib/errorMessage';
import { useTheme } from '@/theme';

import { BranchScopePicker } from '../business/shared';
import { useActiveBranch } from '../me/hooks';
import { qk } from '../queryKeys';

/** Permanent counter QR for a branch. The customer scans it and enters the amount in their own app. */
export function StaticQrScreen() {
  const { t } = useTranslation();
  const api = useApi();
  const { space, colors, radius } = useTheme();
  const active = useActiveBranch();
  const [branchId, setBranchId] = useState<string | null>(null);
  const id = branchId ?? active.id;
  const q = useQuery({ queryKey: qk.staticQr(id ?? ''), queryFn: () => api.getStaticQr(id as string), enabled: !!id });
  const [err, setErr] = useState<string | null>(null);

  const print = async () => {
    if (!q.data) return;
    setErr(null);
    try {
      const qr = qrGenerator(0, 'M');
      qr.addData(q.data.payload);
      qr.make();
      const svg = qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
      const html = documentHtml({ title: q.data.merchantName, subtitle: t('qr.posterLine'), sections: [], footer: t('qr.posterFooter'), demoLabel: t('receipt.demo') }).replace(
        '<p class="f">',
        `<div style="text-align:center;margin:28px auto;width:320px">${svg}<p style="font-size:18px;font-weight:700;margin:12px 0 0">${t('qr.scanToPay')}</p><p style="color:#5C5664;margin:4px 0">${q.data.tillLabel ?? ''}</p></div><p class="f">`,
      );
      await sharePdf(html, q.data.merchantName);
    } catch (e) {
      setErr(errorMessage(e, t));
    }
  };

  return (
    <Screen title={t('qr.counterTitle')} back footer={q.data ? <Button label={t('qr.print')} icon="print-outline" onPress={() => void print()} /> : undefined}>
      <BranchScopePicker value={id} onChange={(b) => setBranchId(b)} allowAll={false} />
      {q.isPending ? (
        <LoadingRows rows={3} />
      ) : q.isError ? (
        <ErrorState body={errorMessage(q.error, t)} onRetry={() => void q.refetch()} />
      ) : q.data ? (
        <Reveal>
          <View style={{ borderRadius: radius.hero, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }}>
            <View style={{ backgroundColor: colors.heroTop, borderTopLeftRadius: radius.hero - 1, borderTopRightRadius: radius.hero - 1, padding: space[5], flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
              <BrandMark size={40} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText variant="subheading" color="onHero">
                  {q.data.merchantName}
                </AppText>
                {q.data.tillLabel ? (
                  <AppText variant="meta" color="onHeroMuted">
                    {q.data.tillLabel}
                  </AppText>
                ) : null}
              </View>
            </View>
            <View style={{ alignItems: 'center', padding: space[6], gap: space[3], backgroundColor: '#FFFFFF', borderBottomLeftRadius: radius.hero - 1, borderBottomRightRadius: radius.hero - 1 }}>
              <QrCode value={q.data.payload} size={248} label={t('qr.a11y', { name: q.data.merchantName })} />
              <AppText variant="heading" align="center" style={{ color: '#17131C' }}>
                {t('qr.scanToPay')}
              </AppText>
              <AppText align="center" style={{ color: '#5C5664' }}>
                {t('qr.enterAmount')}
              </AppText>
            </View>
          </View>
        </Reveal>
      ) : null}
      {q.data?.sandbox ? <Banner tone="pending" icon="flask-outline" body={t('qr.demo')} /> : null}
      <View style={{ flexDirection: 'row', gap: space[3], alignItems: 'flex-start' }}>
        <Icon name="information-circle-outline" color="muted" />
        <AppText variant="meta" color="muted" style={{ flex: 1 }}>
          {t('qr.staticNote')}
        </AppText>
      </View>
      {err ? <Banner tone="danger" body={err} /> : null}
    </Screen>
  );
}
