# Overlap and layout findings

Measured before the classic redesign (branch `design/classic-ui`, based on `main` at f96a88e).
The measurements come from `scripts/qa/layout-audit.js`: a Playwright script that opens every
screen of the web build, grows the viewport until nothing scrolls, and compares the bounding boxes
of every visible element (text, icons, SVG, anything with a background, border or shadow). Two
boxes that intersect by more than 1px and are not ancestor and descendant count as an overlap.
The script also checks horizontal scrolling, clipped text, SVG wider than its parent, and
interactive elements covered by another element.

## Baseline at 390px (light)

| Check | Count |
| --- | --- |
| Overlapping elements | 144 |
| Horizontal overflow | 3 |
| Clipped text | 71 |
| Charts wider than their container | 0 |
| Covered buttons and text | 4 |

All widths, light mode, 38 screens each (before the redesign):

| Width | Overlaps | Horizontal overflow | Clipped text | Charts too wide | Covered | Screens with issues |
| --- | --- | --- | --- | --- | --- | --- |
| 360 | 136 | 5 | 113 | 0 | 4 | 20 / 38 |
| 390 | 144 | 3 | 71 | 0 | 4 | 19 / 38 |
| 430 | 140 | 3 | 66 | 0 | 4 | 19 / 38 |
| 768 | 147 | 0 | 1 | 0 | 4 | 18 / 38 |
| 1024 | 147 | 0 | 1 | 0 | 4 | 18 / 38 |
| 1440 | 147 | 0 | 1 | 0 | 4 | 18 / 38 |
| 1920 | 147 | 0 | 1 | 0 | 4 | 18 / 38 |

## Root causes

Each cause lists the code that produced it and the screens where the audit measured it.

### 1. Decorative layer absolutely positioned behind content (`HeroSurface`)
`src/components/HeroSurface.tsx` draws a full-size `<Svg style={StyleSheet.absoluteFill}>` holding
a linear gradient, a radial glow and a decorative circle, then lays the real content on top. Every
text, pill and button in a hero sits on top of that SVG, so each hero contributes 4–40 overlaps.
The parent also needs `overflow: 'hidden'` to keep the circle inside the rounded corners.
Screens: welcome, dashboard, business, transaction-detail, link-detail, branch-detail, settlements,
settlement-detail, reconciliation, reports, verification. This is about 110 of the 144 overlaps.

### 2. Absolutely positioned selection indicator (`Segmented`)
`src/components/Segmented.tsx` puts an `Animated.View` with `position: 'absolute'` under the
options and slides it with `translateX`. The selected label always sits on top of a separate box.
Its width is computed from a measured width divided by the number of options. Each option is
`flex: 1` with `numberOfLines={1}`, so five options squeeze and truncate on 360px.
Screens: transactions, profile, links, team, reconciliation, reports.

### 3. Native switch internals (`ToggleRow` → react-native-web `Switch`)
react-native-web renders `Switch` as an absolutely positioned track with an absolutely
positioned thumb shifted outside it, so every toggle row overlaps itself.
Screens: notification-settings (7), branch-new (4).

### 4. Absolutely positioned badge (`NotificationsBell`)
`src/features/business/shared.tsx` places the unread count at `position: 'absolute', top: 8, right: 8`
over the bell icon. The badge covers the icon (the audit reports the count as covered), and its
2px "cut-out" border depends on the page colour behind it.
Screens: every tab screen header (dashboard, payments, transactions, business).

### 5. Absolutely positioned chart labels and hit targets (`ColumnChart`)
`src/components/Charts.tsx` draws bars and grid lines in one SVG, then places the y-axis labels
absolutely at computed `top` values, and stacks an absolutely positioned row of pressables on top
of the SVG for hit targets. The tick labels use `left: '50%', width: 44, marginLeft: -22`. The
y-axis labels overlap the plot SVG, and the x labels can exceed their column.
Screens: reports, dashboard.

### 6. Fixed minimum widths in ad-hoc wrap rows (`StatTile`, `ActionTile`, `DetailRow`)
`StatTile` is `flex: 1, minWidth: 150`, and screens drop it into whatever
`flexDirection: 'row', flexWrap: 'wrap'` row they build themselves. Three tiles at 150px plus gaps
need 474px. On phones the third tile is pushed past the edge (reconciliation: 3 horizontal
overflows, the "Resolved" tile at x=340, width 150, on a 390 screen) or wraps alone at full width.
`ActionTile` uses `flexBasis: '30%'` plus `flexGrow`, so the last row stretches to different widths
from the rows above. `DetailRow` forces `minWidth: 110` and `120` on label and value. Every screen
invented its own grid, so gaps, columns and heights differ from screen to screen.

### 7. Truncation instead of wrapping (`numberOfLines`)
`ListRow`, `PaymentRow`, `StatTile` and several screens set `numberOfLines={1|2}` on labels and
subtitles. On react-native-web this also sets `maxWidth: 100%` with an ellipsis, so branch, cashier
and method names are cut ("QR code · M‑Pesa · CBD · Moi Avenue · Am…"). These are the
`clipped` findings on transactions (7) and reconciliation (9).

### 8. Fixed-width table in a horizontal scroller (`RolesScreen`)
`src/features/team/RolesScreen.tsx` builds the role/permission matrix as a horizontal
`ScrollView` with 200px label columns and fixed role columns (620px of content in a 356px box).
At every phone width, 54 cells sit outside the visible area.

### 9. One content width for every device, no breakpoints (`Screen`)
`Screen` caps content at `MAX_WIDTH = 760` with a fixed 16px margin and no breakpoints. At 1024–1920
the app is a narrow column in the middle of the screen. Nothing changes columns with the width,
so a phone layout is simply stretched, and squeezed rows (the dashboard hero's three mini tiles
plus a sparkline in one row) never get more room.

### 10. Squeezed rows inside the dashboard hero
The hero puts three mini stat boxes and an 88px sparkline in one row, each with `numberOfLines={1}`
and `fontSize: 12`. At 360 each box is about 70px wide, so labels truncate and the type is below the
14px floor used everywhere else.

### 11. Header badge competing with the title (`Screen` header)
The title and the "Demo data" badge share one wrapping row next to the back button and the header
actions. Long titles push the badge to a second line at an unpredictable spot.

## What will not be used as a fix

- No `overflow: 'hidden'` to hide content that does not fit. `Card` loses its `overflow: 'hidden'`.
- No `zIndex` changes.
- No absolute positioning for normal layout. The only remaining absolute elements are the
  invisible text input that captures OTP digits (`OtpInput`, an input technique, not a visual
  layer) and the contactless animation rings on the Tap to Pay screen (decoration inside a
  dedicated, fixed-size, non-card area).

## Fix plan

1. Flat brand surface: `HeroSurface` becomes a plain brand-coloured block, with no SVG layer and no
   gradient.
2. `Segmented` marks the selected option with that option's own background. Labels may wrap.
3. A flow-layout `Switch` component (track contains thumb) replaces the native web switch.
4. The unread count sits next to the bell inside the same button, in normal flow.
5. `ColumnChart` becomes flow layout: a y-axis column beside the plot, bars as views inside equal
   flex columns (each column is its own hit target), and x labels in a row below.
6. A reusable `Grid` (flex-wrap, columns computed from the measured width and a minimum item
   width, equal gaps, equal row heights) replaces every ad-hoc tile row. `StatTile` and
   `ActionTile` fill their grid cell.
7. Lists wrap text instead of truncating it.
8. The roles matrix becomes one section per role, in a `Grid`.
9. `useLayout()` breakpoints: compact < 600, medium 600–1023, expanded ≥ 1024. Page margin
   16 / 24 / 32. Content width up to 1200 (wide pages) or 720 (forms and details).
10. The dashboard follows a fixed order: header, title and date, primary overview, metric grid,
    quick actions, analytics, recent transactions.
11. The screen header puts the eyebrow and the demo badge on their own line above the title.

## Result after the redesign

Same audit, same 38 screens, final build of `design/classic-ui`. Every cell is
overlaps / horizontal overflow / clipped text / charts too wide / covered elements.

| Width | Light | Dark | Light, text × 1.5 |
| --- | --- | --- | --- |
| 360 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 |
| 390 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 |
| 430 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 |
| 768 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 |
| 1024 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 |
| 1440 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 |
| 1920 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 |

The large-text run multiplies the font size and line height of every text element by 1.5 after
render. It skips icon glyphs and text marked `allowFontScaling={false}` (chart axis labels, tab
labels), because those do not scale on a device either.

Large text exposed four more causes, now fixed:
- `Segmented` options had equal fixed widths, so a long label overflowed into its neighbour.
  Options now take their label's width and wrap onto a second row when they do not fit.
- `Pill` and the demo badge could not shrink, so a pill overflowed its slot. They now cap at the
  parent's width.
- `DetailRow` right-aligned an unbreakable value (a phone number) inside a narrower box. Label and
  value now take their natural widths, and the value moves under the label when both do not fit.
- `ListRow` squeezed the trailing pill or amount beside the title. It now wraps under the title.

Screenshots are in `docs/design/screenshots/`.

## Still not perfect

- The web build cannot test native Dynamic Type or Android font scale. Text × 1.5 is an emulation.
  `AppText` allows up to 2×.
- Native (iOS and Android) builds were not run. Layout uses only flexbox and `onLayout`, which
  behave the same on native, but that has not been checked on a device.
- Two absolutely positioned elements remain, by design: the invisible input that captures OTP
  digits, and the contactless rings animation on Tap to Pay. The rings only show on a supported
  device, so this audit never sees them.
- Screens pushed on top of the tabs (Reports, Roles, details) show a back button and no side rail
  on desktop.
- On desktop, list rows stretch to 1200px, which leaves a wide gap between a name and its amount.
  A real table layout for ≥ 1024 would read better.
- The audit cannot detect a word broken mid-word ("settleme / nt"). Two such cases were found in
  the screenshots and fixed by changing the layout.
