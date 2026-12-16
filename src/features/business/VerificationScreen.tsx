import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { Kyb, KybDocumentType } from '@/api/schemas';
import { AppText, Banner, Button, Card, Divider, ErrorState, HeroSurface, IconBadge, ListRow, LoadingRows, Pill, Reveal, Screen, SectionHeader, TextField } from '@/components';
import type { Tone } from '@/components/Tiles';
import { formatRelative } from '@/lib/dates';
import { errorMessage } from '@/lib/errorMessage';
import { useTheme } from '@/theme';

import { useMerchant } from '../me/hooks';
import { KYB_ICON, KYB_TONE } from './BusinessHubScreen';
import { useAnswerKyb, useKyb, useSubmitKyb, useUploadKybDoc } from './hooks';

const DOC_TONE: Record<Kyb['documents'][number]['status'], Tone> = { MISSING: 'neutral', SUBMITTED: 'checking', ACCEPTED: 'success', REJECTED: 'danger' };
const STEPS = ['UNVERIFIED', 'UNDER_REVIEW', 'VERIFIED'] as const;

function Answer({ id }: { id: string }) {
  const { t } = useTranslation();
  const { space } = useTheme();
  const [text, setText] = useState('');
  const answer = useAnswerKyb();
  return (
    <View style={{ gap: space[2] }}>
      <TextField label={t('kyb.yourAnswer')} value={text} onChangeText={setText} multiline style={{ minHeight: 72, textAlignVertical: 'top' }} />
      <Button label={t('kyb.sendAnswer')} compact loading={answer.isPending} disabled={text.trim().length < 2} onPress={() => answer.mutate({ id, answer: text.trim() })} />
      {answer.isError ? <Banner tone="danger" body={errorMessage(answer.error, t)} /> : null}
    </View>
  );
}

export function VerificationScreen() {
  const { t } = useTranslation();
  const { space, colors } = useTheme();
  const merchant = useMerchant();
  const kyb = useKyb();
  const upload = useUploadKybDoc();
  const submit = useSubmitKyb();
  const [uploading, setUploading] = useState<KybDocumentType | null>(null);
  const k = kyb.data;

  const pick = async (type: KybDocumentType) => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
    if (res.canceled || !res.assets[0]) return;
    setUploading(type);
    await upload.mutateAsync({ type, uri: res.assets[0].uri, fileName: res.assets[0].fileName ?? null }).catch(() => null);
    setUploading(null);
  };

  if (!k) {
    return (
      <Screen title={t('business.verification')} back>
        {kyb.isError ? <ErrorState onRetry={() => void kyb.refetch()} /> : <LoadingRows rows={5} />}
      </Screen>
    );
  }
  const ready = k.documents.every((d) => d.status === 'SUBMITTED' || d.status === 'ACCEPTED');
  const canEdit = k.status === 'UNVERIFIED' || k.status === 'RESTRICTED';
  const stepIdx = k.status === 'VERIFIED' ? 2 : k.status === 'UNDER_REVIEW' ? 1 : 0;

  return (
    <Screen
      title={t('business.verification')}
      back
      onRefresh={() => void kyb.refetch()}
      footer={canEdit ? <Button label={t('kyb.submit')} icon="paper-plane-outline" disabled={!ready} loading={submit.isPending} onPress={() => submit.mutate()} /> : undefined}>
      <Reveal>
        <HeroSurface>
          <View style={{ gap: space[3] }}>
            <Pill label={t(`kyb.status.${k.status}`)} tone={KYB_TONE[k.status]} icon={KYB_ICON[k.status]} />
            <AppText color="onHero">{merchant.data?.kybNote ?? t(`kyb.explain.${k.status}`)}</AppText>
            <View style={{ flexDirection: 'row', gap: space[2] }} accessibilityLabel={t('kyb.progressA11y', { step: stepIdx + 1, total: STEPS.length })}>
              {STEPS.map((s, i) => (
                <View key={s} style={{ flex: 1, minWidth: 0, gap: 6 }}>
                  <View style={{ height: 4, borderRadius: 2, backgroundColor: i <= stepIdx ? colors.heroAccent : colors.heroLine }} />
                  <AppText variant="meta" color={i <= stepIdx ? 'onHero' : 'onHeroMuted'}>
                    {t(`kyb.step.${s}`)}
                  </AppText>
                </View>
              ))}
            </View>
          </View>
        </HeroSurface>
      </Reveal>
      {k.requests.filter((r) => !r.answered).map((r) => (
        <Card key={r.id} style={{ gap: space[3] }}>
          <Banner tone="pending" title={t('kyb.requestTitle')} body={r.message} />
          <Answer id={r.id} />
        </Card>
      ))}
      <SectionHeader title={t('kyb.documents')} />
      <Card padded={false}>
        {k.documents.map((d, i) => (
          <View key={d.type}>
            {i > 0 ? <Divider inset={space[4]} /> : null}
            <ListRow
              leading={<IconBadge icon={d.status === 'ACCEPTED' ? 'checkmark-circle' : 'document-outline'} tone={DOC_TONE[d.status]} />}
              title={t(`kyb.doc.${d.type}`)}
              subtitle={
                <View style={{ gap: 6 }}>
                  <Pill label={t(`kyb.docStatus.${d.status}`)} tone={DOC_TONE[d.status]} />
                  {d.note ? (
                    <AppText variant="meta" color="danger">
                      {d.note}
                    </AppText>
                  ) : d.submittedAt ? (
                    <AppText variant="meta" color="muted">
                      {formatRelative(d.submittedAt, t)}
                    </AppText>
                  ) : null}
                </View>
              }
              trailing={
                canEdit && d.status !== 'ACCEPTED' ? (
                  <Button label={d.status === 'MISSING' ? t('kyb.upload') : t('kyb.replace')} compact variant="secondary" block={false} loading={uploading === d.type} onPress={() => void pick(d.type)} />
                ) : undefined
              }
            />
          </View>
        ))}
      </Card>
      <AppText variant="meta" color="muted">
        {t('kyb.privacy')}
      </AppText>
      {upload.isError ? <Banner tone="danger" body={errorMessage(upload.error, t)} /> : null}
      {submit.isError ? <Banner tone="danger" body={errorMessage(submit.error, t)} /> : null}
    </Screen>
  );
}
