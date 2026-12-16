import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { PermissionSchema } from '@/api/schemas';
import { AppText, Card, Divider, Grid, Icon, Screen } from '@/components';
import { ROLE_PERMISSIONS, ROLES } from '@/domain/roles';
import { useTheme } from '@/theme';

/**
 * What each role can do, one section per role (no fixed-width matrix, no horizontal scrolling).
 * Read-only: the backend enforces the same table.
 */
export function RolesScreen() {
  const { t } = useTranslation();
  const { space } = useTheme();
  const perms = PermissionSchema.options;
  return (
    <Screen width="wide" title={t('team.roles')} back>
      <AppText color="muted">{t('team.rolesIntro')}</AppText>
      <Grid minItemWidth={300} maxColumns={3} gap={space[4]}>
        {ROLES.map((r) => (
          <Card key={r} padded={false} style={{ flexGrow: 1 }}>
            <View style={{ padding: space[4], gap: 2 }}>
              <AppText variant="subheading" accessibilityRole="header">
                {t(`roles.${r}`)}
              </AppText>
              <AppText variant="meta" color="muted">
                {t('team.rolesCount', { count: ROLE_PERMISSIONS[r].length, total: perms.length })}
              </AppText>
            </View>
            <Divider />
            <View style={{ paddingHorizontal: space[4], paddingVertical: space[3], gap: space[2] }}>
              {perms.map((p) => {
                const yes = ROLE_PERMISSIONS[r].includes(p);
                return (
                  <View key={p} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[2] }} accessible accessibilityLabel={`${t(`perm.${p}`)}: ${yes ? t('common.yes') : t('common.no')}`}>
                    <Icon name={yes ? 'checkmark-circle' : 'remove-circle-outline'} size={18} color={yes ? 'success' : 'muted'} />
                    <AppText variant="meta" color={yes ? 'ink' : 'muted'} style={{ flex: 1, minWidth: 0 }}>
                      {t(`perm.${p}`)}
                    </AppText>
                  </View>
                );
              })}
            </View>
          </Card>
        ))}
      </Grid>
    </Screen>
  );
}
