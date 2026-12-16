import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppText, Banner, Button, ChoiceList, Screen } from '@/components';
import { useTheme } from '@/theme';

import { DEV_TOOLS_ENABLED } from './flags';
import { devControl, devScenarios, type Scenario } from './mockBridge';

type Person = { id: string; name: string; role: string };

/** Development builds in mock mode only: scenarios, demo data reset and "act as" a role. */
export function DevToolsScreen() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const qc = useQueryClient();
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!DEV_TOOLS_ENABLED) return;
    void devControl().getScenario().then(setScenario);
    void devControl().listEmployees().then(setPeople);
    void devControl().currentEmployeeId().then(setCurrent);
  }, []);

  if (!DEV_TOOLS_ENABLED) return null;

  const pick = async (s: Scenario) => {
    setScenario(s);
    await devControl().setScenario(s);
    await qc.invalidateQueries();
    setMessage(t('dev.scenarioSet', { name: t(`dev.scenarios.${s}.label`) }));
  };
  const actAs = async (id: string) => {
    setCurrent(id);
    await devControl().actAs(id);
    await qc.resetQueries();
    setMessage(t('dev.actingAs', { name: people.find((p) => p.id === id)?.name ?? id }));
  };
  const reset = async (kind: 'seeded' | 'empty') => {
    await devControl().reset(kind);
    await qc.resetQueries();
    setMessage(t('dev.resetDone'));
  };

  return (
    <Screen title={t('dev.title')} back>
      <AppText color="muted">{t('dev.subtitle')}</AppText>
      {message ? <Banner tone="success" body={message} /> : null}
      <AppText variant="subheading" accessibilityRole="header">
        {t('dev.actAs')}
      </AppText>
      <AppText variant="meta" color="muted">
        {t('dev.actAsHint')}
      </AppText>
      <ChoiceList label={t('dev.actAs')} value={current} onChange={(id) => void actAs(id)} choices={people.map((p) => ({ value: p.id, label: p.name, description: t(`roles.${p.role as 'OWNER'}`) }))} />
      <AppText variant="subheading" accessibilityRole="header">
        {t('dev.scenario')}
      </AppText>
      <ChoiceList<Scenario> label={t('dev.scenario')} value={scenario} onChange={(s) => void pick(s)} choices={devScenarios().map((s) => ({ value: s, label: t(`dev.scenarios.${s}.label`), description: t(`dev.scenarios.${s}.hint`) }))} />
      <View style={{ gap: space[2] }}>
        <AppText variant="subheading" accessibilityRole="header">
          {t('dev.data')}
        </AppText>
        <Button variant="secondary" label={t('dev.resetSeeded')} onPress={() => void reset('seeded')} />
        <Button variant="secondary" label={t('dev.resetEmpty')} onPress={() => void reset('empty')} />
      </View>
    </Screen>
  );
}
