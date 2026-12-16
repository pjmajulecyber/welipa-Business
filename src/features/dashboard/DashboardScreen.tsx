import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { BUSINESS_WIDE_ROLES } from "@/domain/roles";
import {
  ActionTile,
  AppText,
  Card,
  ColumnChart,
  Divider,
  EmptyState,
  ErrorState,
  HeroSurface,
  Icon,
  LoadingRows,
  MoneyText,
  Reveal,
  Screen,
  SectionHeader,
  ShareBar,
  Skeleton,
  Sparkline,
  StatTile,
  type IconName,
} from "@/components";
import { businessDayKey, formatDayKey, formatRelative } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { usePrefs } from "@/state/prefs";
import { useTheme } from "@/theme";

import {
  BranchScopePicker,
  KybBanner,
  NotificationsBell,
} from "../business/shared";
import {
  employeeName,
  useBranches,
  useEmployees,
  useMe,
  useMerchant,
  usePermissions,
} from "../me/hooks";
import { PaymentRow } from "../payments/components";
import { useRecentPayments } from "../payments/hooks";
import { methodLabel } from "../payments/names";
import { useDashboard } from "./hooks";

function greetingKey(now = Date.now()) {
  const h = new Date(now + 180 * 60_000).getUTCHours();
  return h < 12
    ? "dashboard.morning"
    : h < 17
      ? "dashboard.afternoon"
      : "dashboard.evening";
}

export function DashboardScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { space, colors, radius } = useTheme();
  const hide = usePrefs((s) => s.hideBalances);
  const toggleHide = usePrefs((s) => s.toggleHideBalances);
  const me = useMe();
  const merchant = useMerchant();
  const perms = usePermissions();
  const branches = useBranches();
  const employees = useEmployees(perms.can("MANAGE_TEAM"));
  const role = me.data?.employee.role;
  const wide = !!role && BUSINESS_WIDE_ROLES.includes(role);
  const [scope, setScope] = useState<string | null | undefined>(undefined);
  // Business-wide roles start on "All branches"; others on their own branch.
  const effectiveScope =
    scope !== undefined
      ? scope
      : wide
        ? null
        : (me.data?.employee.branchIds[0] ?? null);
  const dash = useDashboard(effectiveScope, !!me.data);
  const recent = useRecentPayments(6, effectiveScope);
  const [refreshing, setRefreshing] = useState(false);

  const d = dash.data;
  const currency = d?.currency ?? merchant.data?.currency ?? "KES";
  const isCashier = role === "CASHIER";

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([
        dash.refetch(),
        recent.refetch(),
        merchant.refetch(),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const chart = useMemo(
    () =>
      (d?.daily ?? []).map((x) => ({
        key: x.date,
        label:
          d && x.date === businessDayKey(d.asOf)
            ? t("time.today")
            : formatDayKey(x.date, t),
        value: x.gross,
        count: x.count,
      })),
    [d, t],
  );

  const allActions: {
    icon: IconName;
    label: string;
    go: () => void;
    show: boolean;
  }[] = [
    {
      icon: "add-circle-outline",
      label: t("actions.accept"),
      go: () => router.push("/accept"),
      show: perms.can("ACCEPT_PAYMENTS"),
    },
    {
      icon: "card-outline",
      label: t("actions.tapToPay"),
      go: () =>
        router.push({
          pathname: "/accept",
          params: { method: "CARD_SOFTPOS" },
        }),
      show: perms.can("ACCEPT_PAYMENTS"),
    },
    {
      icon: "qr-code-outline",
      label: t("actions.showQr"),
      go: () => router.push("/qr"),
      show: perms.can("ACCEPT_PAYMENTS"),
    },
    {
      icon: "link-outline",
      label: t("actions.createLink"),
      go: () => router.push("/links/new"),
      show: perms.can("MANAGE_PAYMENT_LINKS"),
    },
    {
      icon: "receipt-outline",
      label: t("actions.transactions"),
      go: () => router.push("/transactions"),
      show: perms.seesTransactions,
    },
    {
      icon: "storefront-outline",
      label: t("actions.branches"),
      go: () => router.push("/branches"),
      show: perms.can("MANAGE_BRANCHES"),
    },
    {
      icon: "bar-chart-outline",
      label: t("actions.reports"),
      go: () => router.push("/reports"),
      show: perms.can("VIEW_REPORTS") && !perms.can("MANAGE_BRANCHES"),
    },
    {
      icon: "git-compare-outline",
      label: t("actions.reconcile"),
      go: () => router.push("/reconciliation"),
      show: perms.can("RECONCILE") && !perms.can("ACCEPT_PAYMENTS"),
    },
  ];
  const actions = allActions.filter((a) => a.show);

  const name = me.data?.employee.firstName;

  return (
    <Screen
      eyebrow={merchant.data?.tradingName}
      title={name ? t(greetingKey(), { name }) : t("tabs.home")}
      headerRight={<NotificationsBell />}
      onRefresh={onRefresh}
      refreshing={refreshing}
    >
      {merchant.data ? <KybBanner merchant={merchant.data} /> : null}

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: space[2],
        }}
      >
        <BranchScopePicker
          value={effectiveScope}
          onChange={setScope}
          allowAll={wide}
        />
        {isCashier ? (
          <AppText variant="meta" color="muted">
            {t("dashboard.yourSales")}
          </AppText>
        ) : null}
      </View>

      {/* Today */}
      <Reveal>
        <HeroSurface>
          <View
            style={{
              flexDirection: "row",
              alignItems: "flex-start",
              gap: space[3],
            }}
          >
            <View style={{ flex: 1, gap: space[1] }}>
              <AppText variant="meta" weight="semibold" color="onHeroMuted">
                {t("dashboard.todaySales")}
              </AppText>
              {d ? (
                <MoneyText
                  amount={d.today.grossSales}
                  currency={currency}
                  variant="display"
                  color="onHero"
                  respectHide
                />
              ) : (
                <View style={{ height: 40, justifyContent: "center" }}>
                  <View
                    style={{
                      width: 180,
                      height: 28,
                      borderRadius: 8,
                      backgroundColor: "rgba(255,255,255,0.15)",
                    }}
                  />
                </View>
              )}
              <AppText variant="meta" color="onHeroMuted">
                {d
                  ? t("dashboard.todayMeta", {
                      count: d.today.successful,
                      time: formatRelative(d.asOf, t),
                    })
                  : " "}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                hide ? t("dashboard.show") : t("dashboard.hide")
              }
              onPress={toggleHide}
              hitSlop={8}
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: "rgba(255,255,255,0.12)",
              }}
            >
              <Icon
                name={hide ? "eye-off-outline" : "eye-outline"}
                size={20}
                color="onHero"
              />
            </Pressable>
          </View>
          {d ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "flex-end",
                gap: space[3],
              }}
            >
              <View style={{ flex: 1, flexDirection: "row", gap: space[2] }}>
                {(
                  [
                    [
                      "checkmark-circle",
                      t("dashboard.successful"),
                      d.today.successful,
                    ],
                    ["time-outline", t("dashboard.pending"), d.today.pending],
                    [
                      "close-circle-outline",
                      t("dashboard.failed"),
                      d.today.failed,
                    ],
                  ] as const
                ).map(([icon, label, value]) => (
                  <View
                    key={label}
                    style={{
                      flex: 1,
                      paddingVertical: space[2],
                      paddingHorizontal: space[2],
                      borderRadius: radius.control,
                      backgroundColor: "rgba(255,255,255,0.09)",
                      gap: 2,
                    }}
                    accessible
                    accessibilityLabel={`${label}: ${value}`}
                  >
                    <Icon name={icon} size={16} color="onHeroMuted" />
                    <AppText
                      variant="subheading"
                      weight="bold"
                      color="onHero"
                      tabular
                    >
                      {value}
                    </AppText>
                    <AppText
                      variant="meta"
                      color="onHeroMuted"
                      numberOfLines={1}
                      style={{ fontSize: 12 }}
                    >
                      {label}
                    </AppText>
                  </View>
                ))}
              </View>
              <View
                accessible={false}
                style={{ display: chart.length > 1 ? "flex" : "none" }}
              >
                <Sparkline
                  values={chart.map((c) => c.value)}
                  width={88}
                  height={44}
                  color={colors.heroAccent}
                />
              </View>
            </View>
          ) : null}
          {perms.can("ACCEPT_PAYMENTS") ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push("/accept")}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: space[2],
                minHeight: 50,
                borderRadius: radius.control + 2,
                backgroundColor: colors.onHero,
                opacity: pressed ? 0.88 : 1,
              })}
            >
              <Icon name="add-circle" size={22} color="heroBottom" />
              <AppText weight="bold" color="heroBottom">
                {t("actions.accept")}
              </AppText>
            </Pressable>
          ) : null}
        </HeroSurface>
      </Reveal>

      {dash.isError ? <ErrorState onRetry={() => void dash.refetch()} /> : null}

      {/* Money states: deliberately separate so pending, unsettled and settled are never confused. */}
      <Reveal index={1}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space[3] }}>
          {perms.can("VIEW_SETTLEMENTS") ? (
            <>
              <StatTile
                icon="hourglass-outline"
                tone="checking"
                label={t("dashboard.awaitingSettlement")}
                value={
                  d ? (
                    <MoneyText
                      amount={d.awaitingSettlement}
                      currency={currency}
                      variant="subheading"
                      weight="bold"
                      respectHide
                    />
                  ) : (
                    <Skeleton width={110} height={22} />
                  )
                }
                caption={t("dashboard.awaitingCaption")}
                onPress={
                  perms.can("VIEW_SETTLEMENTS")
                    ? () => router.push("/settlements")
                    : undefined
                }
              />
              <StatTile
                icon="business-outline"
                tone="success"
                label={t("dashboard.lastSettlement")}
                value={
                  d?.lastSettlement ? (
                    <MoneyText
                      amount={d.lastSettlement.amount}
                      currency={currency}
                      variant="subheading"
                      weight="bold"
                      respectHide
                    />
                  ) : d ? (
                    <AppText variant="subheading" weight="bold" color="muted">
                      —
                    </AppText>
                  ) : (
                    <Skeleton width={110} height={22} />
                  )
                }
                caption={
                  d?.lastSettlement
                    ? t("dashboard.settledTo", {
                        destination: d.lastSettlement.destination,
                        when: formatRelative(d.lastSettlement.settledAt, t),
                      })
                    : t("dashboard.noSettlementAccess")
                }
                onPress={
                  perms.can("VIEW_SETTLEMENTS")
                    ? () => router.push("/settlements")
                    : undefined
                }
              />
            </>
          ) : null}
          <StatTile
            icon="time-outline"
            tone="pending"
            label={t("dashboard.pendingPayments")}
            value={
              d ? (
                <MoneyText
                  amount={d.today.pendingAmount}
                  currency={currency}
                  variant="subheading"
                  weight="bold"
                  respectHide
                />
              ) : (
                <Skeleton width={110} height={22} />
              )
            }
            caption={
              d
                ? t("dashboard.pendingCaption", { count: d.today.pending })
                : undefined
            }
            onPress={
              perms.seesTransactions
                ? () =>
                    router.push({
                      pathname: "/transactions",
                      params: { status: "pending", period: "today" },
                    })
                : undefined
            }
          />
          <StatTile
            icon="return-down-back-outline"
            tone="neutral"
            label={t("dashboard.refunds")}
            value={
              d ? (
                <MoneyText
                  amount={d.today.refunds}
                  currency={currency}
                  variant="subheading"
                  weight="bold"
                  respectHide
                />
              ) : (
                <Skeleton width={110} height={22} />
              )
            }
            caption={
              d
                ? t("dashboard.refundsCaption", { count: d.today.refundCount })
                : undefined
            }
          />
        </View>
      </Reveal>

      {actions.length > 0 ? (
        <Reveal index={2}>
          <SectionHeader title={t("dashboard.quickActions")} />
          <View
            style={{ flexDirection: "row", flexWrap: "wrap", gap: space[3] }}
          >
            {actions.slice(0, 6).map((a) => (
              <ActionTile
                key={a.label}
                icon={a.icon}
                label={a.label}
                onPress={a.go}
              />
            ))}
          </View>
        </Reveal>
      ) : null}

      <Reveal index={3}>
        <SectionHeader
          title={t("dashboard.salesTrend")}
          actionLabel={
            perms.can("VIEW_REPORTS") ? t("dashboard.fullReport") : undefined
          }
          onAction={() => router.push("/reports")}
        />
        <Card style={{ gap: space[4] }}>
          {d ? (
            <>
              <ColumnChart
                data={chart}
                currency={currency}
                label={t("dashboard.chartA11y")}
              />
              <Divider />
              <View style={{ flexDirection: "row", gap: space[4] }}>
                {(
                  [
                    [t("dashboard.last7"), d.week],
                    [t("dashboard.last30"), d.month],
                  ] as const
                ).map(([label, v]) => (
                  <View key={label} style={{ flex: 1, gap: 2 }}>
                    <AppText variant="meta" color="muted">
                      {label}
                    </AppText>
                    <MoneyText
                      amount={v.gross}
                      currency={currency}
                      variant="body"
                      weight="bold"
                      respectHide
                    />
                    <AppText variant="meta" color="muted">
                      {t("dashboard.paymentsCount", { count: v.count })}
                    </AppText>
                  </View>
                ))}
              </View>
            </>
          ) : (
            <LoadingRows rows={2} />
          )}
        </Card>
      </Reveal>

      {d && d.byMethod.length > 0 ? (
        <Reveal index={4}>
          <SectionHeader title={t("dashboard.byMethod")} />
          <Card>
            <ShareBar
              currency={currency}
              label={t("dashboard.byMethodA11y")}
              items={d.byMethod.map((m) => ({
                key: m.key,
                label: methodLabel(m.key, t),
                value: m.gross,
                count: m.count,
              }))}
            />
          </Card>
        </Reveal>
      ) : null}

      {perms.seesTransactions ? (
        <Reveal index={5}>
          <SectionHeader
            title={t("dashboard.recent")}
            actionLabel={t("common.seeAll")}
            onAction={() => router.push("/transactions")}
          />
          <Card padded={false}>
            {recent.isPending ? (
              <LoadingRows rows={3} />
            ) : recent.isError ? (
              <ErrorState onRetry={() => void recent.refetch()} />
            ) : (recent.data?.items.length ?? 0) === 0 ? (
              <EmptyState
                icon="receipt-outline"
                title={t("dashboard.noRecent")}
                body={t("dashboard.noRecentBody")}
              />
            ) : (
              recent.data?.items.map((p, i) => (
                <View key={p.id}>
                  {i > 0 ? <Divider inset={space[4]} /> : null}
                  <PaymentRow
                    payment={p}
                    branchName={
                      effectiveScope
                        ? undefined
                        : branches.byId.get(p.branchId)?.name
                    }
                    cashierName={
                      employeeName(employees.byId.get(p.cashierId)) || undefined
                    }
                    onPress={() => router.push(`/transactions/${p.id}`)}
                    showDay
                  />
                </View>
              ))
            )}
          </Card>
        </Reveal>
      ) : null}
      {d ? (
        <AppText variant="meta" color="muted" align="center">
          {t("dashboard.footnote", {
            currency: formatMoney("0", currency).split(" ")[0],
          })}
        </AppText>
      ) : null}
    </Screen>
  );
}
