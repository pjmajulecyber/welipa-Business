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
  DemoBadge,
  Divider,
  EmptyState,
  ErrorState,
  Grid,
  HeroSurface,
  Icon,
  LoadingRows,
  MoneyText,
  Reveal,
  Screen,
  Section,
  ShareBar,
  Skeleton,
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
  const { space, colors, radius, touch, layout } = useTheme();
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
  const tradingName = merchant.data?.tradingName ?? "";
  const dateLine = d
    ? new Intl.DateTimeFormat("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Africa/Nairobi",
      }).format(new Date(d.asOf))
    : "";

  const money = (amount: string) => (
    <MoneyText
      amount={amount}
      currency={currency}
      variant="subheading"
      weight="bold"
      respectHide
    />
  );
  const tileSkeleton = <Skeleton width={110} height={22} />;

  const metricTiles = [
    perms.can("VIEW_SETTLEMENTS") ? (
      <StatTile
        key="awaiting"
        icon="hourglass-outline"
        tone="checking"
        label={t("dashboard.awaitingSettlement")}
        value={d ? money(d.awaitingSettlement) : tileSkeleton}
        caption={t("dashboard.awaitingCaption")}
        onPress={() => router.push("/settlements")}
      />
    ) : null,
    perms.can("VIEW_SETTLEMENTS") ? (
      <StatTile
        key="last"
        icon="business-outline"
        tone="success"
        label={t("dashboard.lastSettlement")}
        value={
          d?.lastSettlement ? (
            money(d.lastSettlement.amount)
          ) : d ? (
            <AppText variant="subheading" weight="bold" color="muted">
              —
            </AppText>
          ) : (
            tileSkeleton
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
        onPress={() => router.push("/settlements")}
      />
    ) : null,
    <StatTile
      key="pending"
      icon="time-outline"
      tone="pending"
      label={t("dashboard.pendingPayments")}
      value={d ? money(d.today.pendingAmount) : tileSkeleton}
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
    />,
    <StatTile
      key="refunds"
      icon="return-down-back-outline"
      tone="neutral"
      label={t("dashboard.refunds")}
      value={d ? money(d.today.refunds) : tileSkeleton}
      caption={
        d
          ? t("dashboard.refundsCaption", { count: d.today.refundCount })
          : undefined
      }
    />,
  ].filter(Boolean);

  const header = (
    <View style={{ gap: space[3] }}>
      <View
        style={{ flexDirection: "row", alignItems: "center", gap: space[3] }}
      >
        <View
          aria-hidden
          style={{
            width: 44,
            height: 44,
            borderRadius: radius.control,
            backgroundColor: colors.heroTop,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <AppText variant="subheading" weight="bold" color="onHero">
            {tradingName.slice(0, 1).toUpperCase() || "W"}
          </AppText>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText variant="subheading" weight="bold">
            {tradingName || " "}
          </AppText>
        </View>
        <NotificationsBell />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("dashboard.openProfile")}
          onPress={() => router.navigate("/profile")}
          style={({ pressed }) => ({
            width: touch,
            height: touch,
            borderRadius: radius.pill,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: pressed ? colors.primarySoft : "transparent",
          })}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: radius.pill,
              backgroundColor: colors.primarySoft,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <AppText variant="meta" weight="bold" color="primary">
              {(name ?? "").slice(0, 1).toUpperCase() || "·"}
            </AppText>
          </View>
        </Pressable>
      </View>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          columnGap: space[2],
          rowGap: space[1],
        }}
      >
        <BranchScopePicker
          value={effectiveScope}
          onChange={setScope}
          allowAll={wide}
        />
        <DemoBadge />
      </View>
    </View>
  );

  const overview = (
    <HeroSurface style={{ flexGrow: 1 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-start",
          gap: space[3],
        }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: space[1] }}>
          <AppText variant="meta" weight="semibold" color="onHeroMuted">
            {isCashier ? t("dashboard.yourSales") : t("dashboard.todaySales")}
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
                  maxWidth: "100%",
                  height: 28,
                  borderRadius: radius.control,
                  backgroundColor: colors.heroSoft,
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
          accessibilityLabel={hide ? t("dashboard.show") : t("dashboard.hide")}
          onPress={toggleHide}
          style={({ pressed }) => ({
            width: touch,
            height: touch,
            borderRadius: radius.control,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: pressed ? colors.heroLine : colors.heroSoft,
          })}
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
            borderTopWidth: 1,
            borderTopColor: colors.heroLine,
            paddingTop: space[4],
          }}
        >
          <Grid minItemWidth={84} maxColumns={3} gap={space[3]}>
            {(
              [
                [t("dashboard.successful"), d.today.successful],
                [t("dashboard.pending"), d.today.pending],
                [t("dashboard.failed"), d.today.failed],
              ] as const
            ).map(([label, value]) => (
              <View
                key={label}
                style={{ gap: 2 }}
                accessible
                accessibilityLabel={`${label}: ${value}`}
              >
                <AppText variant="meta" color="onHeroMuted">
                  {label}
                </AppText>
                <AppText variant="heading" weight="bold" color="onHero" tabular>
                  {value}
                </AppText>
              </View>
            ))}
          </Grid>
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
            minHeight: touch,
            paddingHorizontal: space[4],
            borderRadius: radius.control,
            backgroundColor: colors.onHero,
            opacity: pressed ? 0.88 : 1,
          })}
        >
          <Icon name="add-circle" size={22} color="heroTop" />
          <AppText weight="bold" color="heroTop">
            {t("actions.accept")}
          </AppText>
        </Pressable>
      ) : null}
    </HeroSurface>
  );

  return (
    <Screen
      width="wide"
      header={header}
      onRefresh={onRefresh}
      refreshing={refreshing}
    >
      {/* 2. Page title and date range */}
      <View style={{ gap: space[1] }}>
        <AppText variant="title" accessibilityRole="header">
          {t("dashboard.overview")}
        </AppText>
        <AppText color="muted">
          {[
            name ? t(greetingKey(), { name }) : null,
            dateLine ? t("dashboard.range", { date: dateLine }) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </AppText>
      </View>

      {merchant.data ? <KybBanner merchant={merchant.data} /> : null}
      {dash.isError ? <ErrorState onRetry={() => void dash.refetch()} /> : null}

      {/* 3 + 4. Primary overview, then money states in an aligned grid (side by side on desktop). */}
      <Reveal>
        <Grid minItemWidth={440} maxColumns={2} gap={layout.sectionGap}>
          {overview}
          <View style={{ gap: space[3], flexGrow: 1 }}>
            <Grid minItemWidth={150} maxColumns={2}>
              {metricTiles}
            </Grid>
          </View>
        </Grid>
      </Reveal>

      {/* 5. Quick payment actions */}
      {actions.length > 0 ? (
        <Reveal index={1}>
          <Section title={t("dashboard.quickActions")}>
            <Grid minItemWidth={150} maxColumns={6}>
              {actions.slice(0, 6).map((a) => (
                <ActionTile
                  key={a.label}
                  icon={a.icon}
                  label={a.label}
                  onPress={a.go}
                />
              ))}
            </Grid>
          </Section>
        </Reveal>
      ) : null}

      {/* 6. Sales analytics */}
      <Reveal index={2}>
        <Grid minItemWidth={440} maxColumns={2} gap={layout.sectionGap}>
          <Section
            title={t("dashboard.salesTrend")}
            actionLabel={
              perms.can("VIEW_REPORTS") ? t("dashboard.fullReport") : undefined
            }
            onAction={() => router.push("/reports")}
          >
            <Card style={{ gap: space[4], flexGrow: 1 }}>
              {d ? (
                <>
                  <ColumnChart
                    data={chart}
                    currency={currency}
                    label={t("dashboard.chartA11y")}
                  />
                  <Divider />
                  <Grid minItemWidth={120} maxColumns={2} gap={space[4]}>
                    {(
                      [
                        [t("dashboard.last7"), d.week],
                        [t("dashboard.last30"), d.month],
                      ] as const
                    ).map(([label, v]) => (
                      <View key={label} style={{ gap: 2 }}>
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
                  </Grid>
                </>
              ) : (
                <LoadingRows rows={2} />
              )}
            </Card>
          </Section>
          {d && d.byMethod.length > 0 ? (
            <Section title={t("dashboard.byMethod")}>
              <Card style={{ flexGrow: 1 }}>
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
            </Section>
          ) : null}
        </Grid>
      </Reveal>

      {/* 7. Recent transactions */}
      {perms.seesTransactions ? (
        <Reveal index={3}>
          <Section
            title={t("dashboard.recent")}
            actionLabel={t("common.seeAll")}
            onAction={() => router.push("/transactions")}
          >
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
                        employeeName(employees.byId.get(p.cashierId)) ||
                        undefined
                      }
                      onPress={() => router.push(`/transactions/${p.id}`)}
                      showDay
                    />
                  </View>
                ))
              )}
            </Card>
          </Section>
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
