import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

import { PermissionSchema } from '@/api/schemas';
import { AppText, Card, Icon, Screen } from '@/components';
import { ROLE_PERMISSIONS, ROLES } from '@/domain/roles';
import { useTheme } from '@/theme';

/** Read-only matrix of what each role can do. The backend enforces the same table. */
export function RolesScreen() {
  const { t } = useTranslation();
  const { space, colors } = useTheme();
  const perms = PermissionSchema.options;
  const COL = 84;
  return (
    <Screen title={t('team.roles')} back>
      <AppText color="muted">{t('team.rolesIntro')}</AppText>
      <Card padded={false}>
        <ScrollView horizontal showsHorizontalScrollIndicator>
          <View>
            <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: colors.line }}>
              <View style={{ width: 200, padding: space[3] }} />
              {ROLES.map((r) => (
                <View key={r} style={{ width: COL, padding: space[2], justifyContent: 'flex-end' }}>
                  <AppText variant="meta" weight="bold" align="center">
                    {t(`roles.${r}`)}
                  </AppText>
                </View>
              ))}
            </View>
            {perms.map((p, i) => (
              <View key={p} style={{ flexDirection: 'row', backgroundColor: i % 2 ? colors.surfaceAlt : 'transparent' }}>
                <View style={{ width: 200, paddingHorizontal: space[3], paddingVertical: space[2] }}>
                  <AppText variant="meta">{t(`perm.${p}`)}</AppText>
                </View>
                {ROLES.map((r) => {
                  const yes = ROLE_PERMISSIONS[r].includes(p);
                  return (
                    <View key={r} style={{ width: COL, alignItems: 'center', justifyContent: 'center' }} accessible accessibilityLabel={`${t(`roles.${r}`)}: ${t(`perm.${p}`)}: ${yes ? t('common.yes') : t('common.no')}`}>
                      {yes ? <Icon name="checkmark-circle" size={18} color="success" /> : <Icon name="remove" size={16} color="muted" />}
                    </View>
                  );
                })}
              </View>
            ))}
          </View>
        </ScrollView>
      </Card>
    </Screen>
  );
}
