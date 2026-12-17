import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { BUSINESS_WIDE_ROLES } from "@/domain/roles";
import {
  AppText,
  Card,
  Divider,
  EmptyState,
  ErrorState,
  Grid,
  Icon,
  ListRow,
  LoadingRows,
  MoneyText,
  Screen,
  Section,
  ShareBar,
  Skeleton,
  StatTile,
  IconBadge,
  type IconName,
} from "@/components";
import { businessDayKey, businessTime, dayLabel, formatDayKey, formatRelative } from "@/lib/dates";
import { formatMoney, toDecimal } from "@/lib/money";
import { usePrefs } from "@/state/prefs";
import { useTheme, type ColorTokens } from "@/theme";

import {
  BranchScopePicker,
  KybBanner,
  NotificationsBell,
} from "../business/shared";
import {
  useMe,
  useMerchant,
  usePermissions,
} from "../me/hooks";
import { ContactlessIcon } from "../accept/ContactlessIllustration";
import { PaymentStatusBadge } from "../payments/components";
import { useRecentPayments } from "../payments/hooks";
import { channelLabel, METHOD_ICON, methodLabel } from "../payments/names";
import { presentPayment } from "../payments/status";
import { useDashboard } from "./hooks";
import { SalesLineChart } from "./SalesLineChart";

function greetingKey(now = Date.now()) {
  const h = new Date(now + 180 * 60_000).getUTCHours();
  return h < 12
    ? "dashboard.morning"
    : h < 17
      ? "dashboard.afternoon"
      : "dashboard.evening";
}

const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });

/** Quick action as in the reference: icon above a centred label. Static; pressed state only. */
function QuickAction({ icon, label, onPress }: { icon: IconName | "contactless"; label: string; onPress: () => void }) {
  const { colors, radius, space } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flexGrow: 1,
        alignItems: "center",
        justifyContent: "flex-start",
        gap: space[2],
        minHeight: 112,
        paddingHorizontal: space[1],
        paddingVertical: space[4],
        borderRadius: radius.surface,
        borderWidth: 1,
        borderColor: colors.line,
        backgroundColor: pressed ? colors.primarySoft : colors.surface,
      })}
    >
      {icon === "contactless" ? <ContactlessIcon size={34} /> : <Icon name={icon} size={34} color="primary" />}
      <AppText variant="meta" weight="semibold" align="center">
        {label}
      </AppText>
    </Pressable>
  );
}

/** One of the three money states under the overview: coloured icon disc, label, amount (never colour alone). */
function StatusTile({ label, icon, accent, glyph = "onPrimary", amount, currency }: { label: string; icon: IconName; accent: keyof ColorTokens; glyph?: keyof ColorTokens; amount: string; currency: string }) {
  const { colors, space, radius } = useTheme();
  return (
    <View
      style={{
        flexGrow: 1,
        alignItems: "center",
        gap: space[2],
        paddingHorizontal: space[2],
        paddingVertical: space[4],
        borderRadius: radius.surface,
        borderWidth: 1,
        borderColor: colors.line,
        backgroundColor: colors.surface,
      }}
    >
      <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors[accent], alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={18} color={glyph} />
      </View>
      <AppText variant="meta" weight="medium" align="center">
        {label}
      </AppText>
      <MoneyText amount={amount} currency={currency} variant="body" weight="bold" respectHide />
    </View>
  );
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
  const recent = useRecentPayments(5, effectiveScope);
  const [refreshing, setRefreshing] = useState(false);

  const d = dash.data;
  const currency = d?.currency ?? merchant.data?.currency ?? "KES";
  const isCashier = role === "CASHIER";

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([dash.refetch(), recent.refetch(), merchant.refetch()]);
    } finally {
      setRefreshing(false);
    }
  };

  const chart = useMemo(
    () =>
      (d?.daily ?? []).map((x) => ({
        key: x.date,
        label: WEEKDAY.format(new Date(`${x.date}T12:00:00Z`)),
        full: d && x.date === businessDayKey(d.asOf) ? t("time.today") : formatDayKey(x.date, t),
        value: x.gross,
        count: x.count,
      })),
    [d, t],
  );

  // Today vs yesterday, from the confirmed daily totals. Hidden when there's nothing to compare.
  const change = useMemo(() => {
    const days = d?.daily ?? [];
    const today = days[days.length - 1];
    const yesterday = days[days.length - 2];
    if (!d || !today || !yesterday || toDecimal(yesterday.gross).lte(0)) return null;
    const pct = toDecimal(d.today.grossSales).minus(yesterday.gross).div(yesterday.gross).times(100);
    return { up: pct.gte(0), pct: pct.abs().toFixed(0) };
  }, [d]);

  const payActions: { icon: IconName | "contactless"; label: string; go: () => void; show: boolean }[] = [
    { icon: "calculator-outline", label: t("dashboard.quick.accept"), go: () => router.push("/accept"), show: perms.can("ACCEPT_PAYMENTS") },
    { icon: "contactless", label: t("dashboard.quick.tapToPay"), go: () => router.push("/accept/card"), show: perms.can("ACCEPT_PAYMENTS") },
    { icon: "qr-code-outline", label: t("dashboard.quick.qr"), go: () => router.push("/qr"), show: perms.can("ACCEPT_PAYMENTS") },
    { icon: "link-outline", label: t("dashboard.quick.link"), go: () => router.push("/links/new"), show: perms.can("MANAGE_PAYMENT_LINKS") },
  ];
  // People who can't take payments (e.g. accountants) get their own shortcuts instead.
  const otherActions: { icon: IconName | "contactless"; label: string; go: () => void; show: boolean }[] = [
    { icon: "receipt-outline", label: t("actions.transactions"), go: () => router.push("/transactions"), show: perms.seesTransactions },
    { icon: "bar-chart-outline", label: t("actions.reports"), go: () => router.push("/reports"), show: perms.can("VIEW_REPORTS") },
    { icon: "git-compare-outline", label: t("actions.reconcile"), go: () => router.push("/reconciliation"), show: perms.can("RECONCILE") },
  ];
  const visiblePay = payActions.filter((a) => a.show);
  const actions = (visiblePay.length ? visiblePay : otherActions.filter((a) => a.show)).slice(0, 4);

  const name = me.data?.employee.firstName;
  const tradingName = merchant.data?.tradingName ?? "";
  const todayChip = d
    ? new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Nairobi" }).format(new Date(d.asOf))
    : "";

  const money = (amount: string) => (
    <MoneyText amount={amount} currency={currency} variant="subheading" weight="bold" respectHide />
  );
  const tileSkeleton = <Skeleton width={110} height={22} />;

  const header = (
    <View style={{ gap: space[3] }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space[3] }}>
        <View
          aria-hidden
          style={{ width: 56, height: 56, borderRadius: radius.surface, backgroundColor: colors.heroTop, alignItems: "center", justifyContent: "center" }}
        >
          <AppText variant="title" weight="bold" color="onHero" allowFontScaling={false}>
            W
          </AppText>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText variant="heading" weight="bold">
            {t("dashboard.brand")}
          </AppText>
          {tradingName ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("dashboard.businessA11y", { name: tradingName })}
              onPress={() => router.push("/business-profile")}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "flex-start", gap: space[1], alignSelf: "flex-start", maxWidth: "100%", opacity: pressed ? 0.6 : 1 })}
            >
              <AppText color="muted" style={{ flexShrink: 1 }}>
                {tradingName}
              </AppText>
              <View style={{ height: 24, justifyContent: "center" }}>
                <Icon name="chevron-down" size={16} color="ink" />
              </View>
            </Pressable>
          ) : null}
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
            backgroundColor: pressed ? colors.line : colors.primarySoft,
          })}
        >
          <AppText weight="bold" color="primary">
            {(name ?? "").slice(0, 1).toUpperCase() || "·"}
          </AppText>
        </Pressable>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space[2], rowGap: space[2] }}>
        <BranchScopePicker value={effectiveScope} onChange={setScope} allowAll={wide} />
        {todayChip ? (
          <View
            accessible
            accessibilityLabel={t("dashboard.todayChipA11y", { date: todayChip })}
            style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, paddingVertical: space[1], paddingHorizontal: space[3], borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }}
          >
            <Icon name="calendar-outline" size={16} color="primary" />
            <AppText variant="meta" weight="semibold">
              {t("dashboard.todayChip", { date: todayChip })}
            </AppText>
          </View>
        ) : null}
      </View>
    </View>
  );

  const trend = change ? `${change.up ? "+" : "−"}${change.pct}%` : null;
  const overview = (
    <View key="overview" style={{ gap: space[3], flexGrow: 1 }}>
      <View style={{ borderRadius: radius.surface, backgroundColor: colors.primarySoft, padding: space[6], flexDirection: "row", alignItems: "flex-start", gap: space[3] }}>
        <View style={{ flex: 1, minWidth: 0, gap: space[2] }}>
          <AppText variant="subheading" weight="medium" color="muted">
            {isCashier ? t("dashboard.yourPayments") : t("dashboard.todayPayments")}
          </AppText>
          {d ? (
            <MoneyText amount={d.today.grossSales} currency={currency} variant="display" respectHide style={{ fontSize: 40, lineHeight: 48 }} />
          ) : (
            <View style={{ height: 48, justifyContent: "center" }}>
              <Skeleton width={200} height={32} />
            </View>
          )}
          {d ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: space[2] }}>
              <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: change && !change.up ? colors.danger : colors.success, alignItems: "center", justifyContent: "center" }}>
                <Icon name={change ? (change.up ? "arrow-up" : "arrow-down") : "refresh"} size={16} color="onPrimary" />
              </View>
              <View style={{ flexShrink: 1 }}>
                <AppText weight="medium">{t("dashboard.updated", { time: formatRelative(d.asOf, t) })}</AppText>
                {trend ? (
                  <AppText variant="meta" color="muted" tabular>
                    {t("dashboard.updatedTrend", { change: trend })}
                  </AppText>
                ) : null}
              </View>
            </View>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hide ? t("dashboard.show") : t("dashboard.hide")}
          onPress={toggleHide}
          style={({ pressed }) => ({
            width: touch,
            height: touch,
            borderRadius: radius.pill,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: pressed ? colors.line : colors.surface,
          })}
        >
          <Icon name={hide ? "eye-off-outline" : "eye-outline"} size={22} color="primary" />
        </Pressable>
      </View>
      {d ? (
        <Grid minItemWidth={96} maxColumns={3} gap={space[3]}>
          <StatusTile key="ok" label={t("dashboard.successfulLabel")} icon="checkmark" accent="success" amount={d.today.grossSales} currency={currency} />
          <StatusTile key="pending" label={t("dashboard.pendingLabel")} icon="time-outline" accent="heroWarning" glyph="receiptInk" amount={d.today.pendingAmount} currency={currency} />
          <StatusTile key="failed" label={t("dashboard.failedLabel")} icon="close" accent="danger" amount={d.today.failedAmount ?? "0"} currency={currency} />
        </Grid>
      ) : null}
    </View>
  );

  const quick =
    actions.length > 0 ? (
      <Section key="quick" title={t("dashboard.quickActions")} actionLabel={perms.can("ACCEPT_PAYMENTS") ? t("dashboard.seeAll") : undefined} onAction={() => router.navigate("/payments")}>
        <Grid minItemWidth={74} maxColumns={4} gap={space[2]}>
          {actions.map((a) => (
            <QuickAction key={a.label} icon={a.icon} label={a.label} onPress={a.go} />
          ))}
        </Grid>
      </Section>
    ) : null;

  const settlementTiles = [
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
          d?.lastSettlement ? money(d.lastSettlement.amount) : d ? (
            <AppText variant="subheading" weight="bold" color="muted">
              —
            </AppText>
          ) : tileSkeleton
        }
        caption={
          d?.lastSettlement
            ? t("dashboard.settledTo", { destination: d.lastSettlement.destination, when: formatRelative(d.lastSettlement.settledAt, t) })
            : t("dashboard.noSettlementAccess")
        }
        onPress={() => router.push("/settlements")}
      />
    ) : null,
    <StatTile
      key="refunds"
      icon="return-down-back-outline"
      tone="neutral"
      label={t("dashboard.refunds")}
      value={d ? money(d.today.refunds) : tileSkeleton}
      caption={d ? t("dashboard.refundsCaption", { count: d.today.refundCount }) : undefined}
    />,
  ].filter(Boolean);

  const analytics = (
    <Section
      key="analytics"
      title={t("dashboard.salesAnalytics")}
      actionLabel={perms.can("VIEW_REPORTS") ? t("dashboard.fullReport") : undefined}
      onAction={() => router.push("/reports")}
    >
      <Card style={{ gap: space[4], flexGrow: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between", gap: space[2] }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space[2] }}>
            <Icon name="bar-chart" size={20} color="primary" />
            <AppText weight="semibold">{t("dashboard.confirmedSales")}</AppText>
          </View>
          <AppText variant="meta" color="muted">
            {t("dashboard.last7")}
          </AppText>
        </View>
        {d ? (
          <>
            <SalesLineChart data={chart} currency={currency} label={t("dashboard.chartA11y")} />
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
                  <MoneyText amount={v.gross} currency={currency} variant="body" weight="bold" respectHide />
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
  );

  const byMethod =
    d && d.byMethod.length > 0 ? (
      <Section key="byMethod" title={t("dashboard.byMethod")}>
        <Card style={{ flexGrow: 1 }}>
          <ShareBar
            currency={currency}
            label={t("dashboard.byMethodA11y")}
            items={d.byMethod.map((m) => ({ key: m.key, label: methodLabel(m.key, t), value: m.gross, count: m.count }))}
          />
        </Card>
      </Section>
    ) : null;

  const recentList = perms.seesTransactions ? (
    <Section key="recent" title={t("dashboard.recentTransactions")} actionLabel={t("dashboard.viewAll")} onAction={() => router.push("/transactions")}>
      <Card padded={false} style={{ flexGrow: 1 }}>
        {recent.isPending ? (
          <LoadingRows rows={3} />
        ) : recent.isError ? (
          <ErrorState onRetry={() => void recent.refetch()} />
        ) : (recent.data?.items.length ?? 0) === 0 ? (
          <EmptyState icon="receipt-outline" title={t("dashboard.noRecent")} body={t("dashboard.noRecentBody")} />
        ) : (
          recent.data?.items.map((p, i) => {
            const pres = presentPayment(p);
            const struck = pres.key === "failed" || pres.key === "cancelled" || pres.key === "expired" || pres.key === "reversed";
            const when = `${dayLabel(p.createdAt, t)}, ${businessTime(p.createdAt)}`;
            return (
              <View key={p.id}>
                {i > 0 ? <Divider inset={space[4]} /> : null}
                <ListRow
                  leading={<IconBadge icon={METHOD_ICON[p.method]} tone={pres.moneyReceived ? "success" : pres.tone === "success" ? "primary" : pres.tone} size={44} />}
                  title={t("dashboard.paymentTitle", { method: channelLabel(p, t) })}
                  accessibilityLabel={`${t("dashboard.paymentTitle", { method: channelLabel(p, t) })}, ${formatMoney(p.amount, p.currency)}, ${t(`pstatus.${pres.key}`)}, ${when}`}
                  onPress={() => router.push(`/transactions/${p.id}`)}
                  subtitle={
                    <View style={{ gap: 6 }}>
                      <AppText variant="meta" color="muted" tabular>
                        {`#${p.reference}`}
                      </AppText>
                      {pres.moneyReceived ? null : <PaymentStatusBadge payment={p} />}
                    </View>
                  }
                  trailing={
                    <View style={{ alignItems: "flex-end", gap: 2 }}>
                      <MoneyText
                        amount={p.amount}
                        currency={p.currency}
                        variant="body"
                        weight="bold"
                        signed={pres.moneyReceived}
                        color={pres.moneyReceived ? "success" : struck ? "muted" : "ink"}
                        respectHide
                        style={struck ? { textDecorationLine: "line-through" } : undefined}
                      />
                      <AppText variant="meta" color="muted" tabular>
                        {when}
                      </AppText>
                    </View>
                  }
                />
              </View>
            );
          })
        )}
      </Card>
    </Section>
  ) : null;

  const money2 = settlementTiles.length ? (
    <Section key="money" title={t("dashboard.moneyStatus")}>
      <Grid minItemWidth={150} maxColumns={settlementTiles.length > 2 ? 3 : 2}>
        {settlementTiles}
      </Grid>
    </Section>
  ) : null;

  return (
    <Screen width="wide" header={header} onRefresh={onRefresh} refreshing={refreshing}>
      <View style={{ gap: space[1] }}>
        <AppText variant="display" accessibilityRole="header" style={{ fontSize: 30, lineHeight: 38 }}>
          {name ? `${t(greetingKey(), { name })} 👋` : t("dashboard.overview")}
        </AppText>
        <AppText variant="subheading" weight="regular" color="muted">
          {t("dashboard.subtitle")}
        </AppText>
      </View>

      {merchant.data ? <KybBanner merchant={merchant.data} /> : null}
      {dash.isError ? <ErrorState onRetry={() => void dash.refetch()} /> : null}

      {/* Sales panel, then quick payment actions (side by side on wide screens). */}
      <Grid minItemWidth={440} maxColumns={2} gap={layout.sectionGap}>
        {[overview, quick].filter(Boolean)}
      </Grid>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("dashboard.secureA11y")}
        onPress={() => router.navigate("/profile")}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: space[3],
          padding: space[4],
          borderRadius: radius.surface,
          backgroundColor: colors.successSoft,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Icon name="shield-checkmark" size={36} color="success" />
        <View style={{ width: 1, alignSelf: "stretch", backgroundColor: colors.success, opacity: 0.4 }} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <AppText weight="bold" color="success">
            {t("dashboard.secureTitle")}
          </AppText>
          <AppText variant="meta">{t("dashboard.secureBody")}</AppText>
        </View>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.success, alignItems: "center", justifyContent: "center" }}>
          <Icon name="chevron-forward" size={20} color="onPrimary" />
        </View>
      </Pressable>

      {/* Sales analytics */}
      <Grid minItemWidth={440} maxColumns={2} gap={layout.sectionGap}>
        {[analytics, byMethod].filter(Boolean)}
      </Grid>

      {/* Recent transactions, then settlement and refund figures */}
      {recentList || money2 ? (
        <Grid minItemWidth={440} maxColumns={2} gap={layout.sectionGap}>
          {[recentList, money2].filter(Boolean)}
        </Grid>
      ) : null}

      {d ? (
        <AppText variant="meta" color="muted" align="center">
          {t("dashboard.footnote", { currency: formatMoney("0", currency).split(" ")[0] })}
        </AppText>
      ) : null}
    </Screen>
  );
}
