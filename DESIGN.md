---
name: Military Asset Management System
description: Auditable multi-base inventory and logistics console with a forward-leaning, optimistic interface.
colors:
  ink: "#1b1f1c"
  ink-secondary: "#4a544d"
  ink-muted: "#66716a"
  paper: "#f7f3ea"
  surface: "#fffdf8"
  surface-sunken: "#efeae0"
  line: "#ddd6c9"
  line-strong: "#b9b1a1"
  field: "#0f6657"
  field-deep: "#0a4c41"
  field-soft: "#e2efe9"
  signal: "#b45309"
  signal-soft: "#fbefdc"
  ok: "#1f7a4a"
  ok-soft: "#e6f3ea"
  warn: "#a16207"
  warn-soft: "#fdf3d8"
  danger: "#b42318"
  danger-soft: "#fbe9e7"
  info: "#1d4ed8"
  info-soft: "#e8eefc"
typography:
  display:
    fontFamily: "Instrument Serif, Georgia, serif"
    fontSize: "2.25rem"
    fontWeight: 400
    lineHeight: 1.05
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "Instrument Serif, Georgia, serif"
    fontSize: "1.75rem"
    fontWeight: 400
    lineHeight: 1.15
  title:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.35
  body:
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "0.06em"
  mono:
    fontFamily: "IBM Plex Mono, ui-monospace, Cascadia Mono, monospace"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  sm: "6px"
  md: "10px"
  lg: "16px"
  pill: "999px"
spacing:
  1: "4px"
  2: "8px"
  3: "12px"
  4: "16px"
  5: "20px"
  6: "24px"
  8: "32px"
  10: "40px"
  12: "48px"
components:
  button-primary:
    backgroundColor: "{colors.field}"
    textColor: "{colors.surface}"
    rounded: "{rounded.md}"
    padding: "10px 18px"
  button-primary-hover:
    backgroundColor: "{colors.field-deep}"
    textColor: "{colors.surface}"
    rounded: "{rounded.md}"
    padding: "10px 18px"
  button-signal:
    backgroundColor: "{colors.signal}"
    textColor: "{colors.surface}"
    rounded: "{rounded.md}"
    padding: "10px 18px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
  chip-status:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.pill}"
    padding: "3px 10px"
  kpi-tile:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "20px 24px"
---

# Design System: Military Asset Management System

**Mode: Operate.** Internal software for completing logistics tasks: commanders and officers read dense records, record stock operations and reconcile balances. The system earns trust through clarity, but it should feel forward-moving, not bureaucratic.

## Overview

**Creative North Star: "The Forward Post"**

An operations board with editorial confidence and a sense of momentum. Warm paper instead of clinical grey, ink-black text, a deep field teal for action, and a single signal amber for attention and progress. The interface is precise enough for a ledger and human enough for a long shift: serif headlines orient you, mono figures keep columns honest, and Inter does the working voice in between.

Every screen answers three questions without being asked: where am I, what is the state, and what moves this forward? Primary actions are unmistakable; empty states propose the next step; committed changes land with a quiet, satisfying confirmation instead of a silent table refresh. Optimistic feedback is used generously where it is safe - selection, filters, drafts, navigation - and never for the authoritative stock, balance or transfer status, which change only after the server confirms.

Structure is soft but not flat. Cards carry a warm ambient lift, inputs and tables rely on hairline borders, and overlays rise clearly above the page. The system avoids military costume entirely; authority comes from accurate language, tabular figures, disciplined alignment and a palette that feels like a field notebook rather than a bunker.

**Key Characteristics:**
- Warm paper field, ink text, deep field teal, one signal amber.
- Editorial serif for orientation, Inter for work, mono for every figure.
- Soft structural lift on cards; borders on inputs and tables; strong overlay depth.
- Momentum cues: progress, next-step empty states, success confirmation, undo where safe.
- Status colour always paired with text; never colour alone.
- Keyboard-first, dense but breathable, responsive down to 320px.

## Colors

A warm, sunlit field-notebook palette: paper and ink neutrals, one deep green-teal for action, one amber for signal and progress, and a disciplined semantic set.

### Primary
- **Field Teal** (`field`): primary actions, active navigation, links and focus rings. It is the colour of "do the thing".
- **Field Deep** (`field-deep`): pressed and hover states.
- **Field Soft** (`field-soft`): selected rows, active filters, quiet emphasis.

### Secondary
- **Signal Amber** (`signal`): progress accents, attention markers, "next step" emphasis, and the one warm highlight per screen.
- **Signal Soft** (`signal-soft`): progress tracks, highlight backgrounds, optimistic pending states.

### Neutral
- **Ink** (`ink`): primary text and figures.
- **Ink Secondary** (`ink-secondary`): labels, table headers, secondary values.
- **Ink Muted** (`ink-muted`): metadata, timestamps, helper text; still AA on surface.
- **Paper** (`paper`): application background.
- **Surface** (`surface`): cards, tables, forms and dialogs.
- **Surface Sunken** (`surface-sunken`): table headers, inset areas, inactive chips.
- **Line / Line Strong** (`line`, `line-strong`): dividers and control borders.

### Semantic
- **Ok** (`ok` / `ok-soft`): received, returned, in stock, completed.
- **Warn** (`warn` / `warn-soft`): dispatched, pending, needs attention.
- **Danger** (`danger` / `danger-soft`): cancelled, reversed, errors, destructive actions.
- **Info** (`info` / `info-soft`): neutral system messages.

### Named Rules

**The Signal Scarcity Rule.** Field teal covers at most a tenth of a screen and amber less than that. Rarity is what makes them signals.

**The No Camouflage Rule.** No camouflage, rank insignia, flags, stencil lettering or military ornament. The domain is carried by terminology and order, not costume.

**The State-Is-Not-Colour Rule.** Every status has a text label; colour is always the second channel.

## Typography

**Display Font:** Instrument Serif (with Georgia fallback)
**Body Font:** Inter (with system UI fallbacks)
**Label/Mono Font:** IBM Plex Mono

**Character:** An editorial pairing with a technical spine. Instrument Serif gives page titles and hero figures a human, forward-looking voice; Inter keeps forms and dense tables neutral and legible; IBM Plex Mono turns quantities, balances, serial numbers and references into a ledger that aligns vertically.

### Hierarchy
- **Display** (400, large, very tight leading): the page's one orientation line or hero metric.
- **Headline** (400): section, dialog and empty-state titles.
- **Title** (600, Inter): card and table-group titles.
- **Body** (400, Inter): prose, values, cells; long text capped near 70 characters.
- **Label** (600, uppercase, tracked): field labels, table headers, status text.
- **Mono** (400, tabular): all quantities, balances, dates, serials and reference IDs.

### Named Rules

**The Tabular Ledger Rule.** Every number that could be compared down a column uses tabular figures. Proportional digits in a ledger are a defect.

**The One Display Rule.** One Display line per screen. The serif is orientation, not decoration sprinkled on every card.

**The Human Number Rule.** Large figures (KPI values, balances) are set in Display serif with tabular figures; small inline numbers stay in Mono. Both must align in columns.

## Layout

**Application shell.** A 64px top bar carries the product mark, base and role context, global search and the account menu. A 248px sidebar lists modules; it collapses to a 72px rail on tablet and becomes a sheet on mobile. Content uses 24px padding (16px mobile) with no marketing max-width; dense lists are full-bleed, forms cap at 760px, and detail pages use a two-thirds record / one-third context rail split on wide screens.

**Grid and rhythm.** 12-column grid on desktop, 8 on tablet, single column on mobile, with 24px gutters. Spacing follows the 4px scale with a 8/16/24 rhythm and 32-40px between major sections. Page headers are left-aligned with the action cluster right-aligned; the asymmetry is intentional and consistent.

**Density.** Tables are compact (12px vertical cell padding) but row height never drops below 44px on touch. Forms and detail panes are comfortable (16-24px between groups). The dashboard opens with a command strip: one hero metric in Display serif plus three supporting KPI tiles, then the ledger.

**Responsive behaviour.** Breakpoints: 640, 768, 1024, 1280, 1536. Tables become stacked record cards below 768px, retaining identifier, status, quantity and base; secondary fields move into a detail sheet. Filter bars collapse into sheets. Primary actions stay in a sticky bottom bar on mobile. Touch targets are at least 44px. Portrait and landscape both supported; landscape restores the rail.

**Named Rules**

**The One Job Rule.** Each screen answers one question or completes one operation. Unrelated modules are links, not panels.

**The Sticky Frame Rule.** Table headers and the page action bar stay visible during long scrolls.

**The Forward Edge Rule.** The most likely next action sits at the reading edge of the content - header right on desktop, sticky bottom on mobile - never buried.

## Elevation & Depth

Soft structural depth. Cards lift from the paper with a warm ambient shadow and no border; inputs, tables and chips stay flat with hairline borders. Overlays rise decisively. Focus is a 2px field-teal ring with 2px offset, never a shadow.

### Shadow Vocabulary
- **Card Lift** (`0 1px 2px rgba(27,31,28,0.04), 0 10px 28px rgba(27,31,28,0.06)`): KPI tiles, panels and the command strip.
- **Overlay Low** (`0 2px 6px rgba(27,31,28,0.10), 0 1px 2px rgba(27,31,28,0.06)`): dropdowns, popovers, tooltips.
- **Overlay High** (`0 16px 40px rgba(27,31,28,0.18), 0 4px 12px rgba(27,31,28,0.08)`): dialogs, sheets, command palette.

### Named Rules

**The Soft Structure Rule.** Lift means "this is a container you can act in"; borders mean "this is a field you can type in". Never both on the same element.

**The Overlay Only Rule.** If it does not float, it does not cast a hard shadow.

## Shapes

A warm, confident geometry: 6px for chips and small tags, 10px for buttons, inputs and selects, 16px for cards, dialogs and sheets, and a full pill for status chips and count badges. Borders are 1px and always present on inputs and tables. Icons are outline, 1.75px stroke at 16/20px. Corners are soft enough to feel optimistic, never so round that containers look like toys; the serif display supplies the personality, so geometry stays disciplined.

## Components

### Buttons
- **Shape:** 10px radius, 1px transparent border for stable sizing.
- **Primary:** field teal, white text, 10px/18px padding; one primary per screen region.
- **Hover / Focus:** deepen on hover; 2px focus ring with offset. Disabled uses surface-sunken and a tooltip explaining why.
- **Signal:** amber fill reserved for "advance the workflow" actions (dispatch, receive) when they are the single next step. **Secondary:** surface with 1px line border. **Ghost:** transparent until hover. **Destructive:** danger text until the final confirmation, then filled danger.

### Inputs and Fields
- **Style:** surface background, 1px line-strong border, 10px radius, 10px/12px padding, 16px font on mobile.
- **Focus:** border shifts to field teal plus the 2px ring.
- **Error / Disabled:** danger border with a message tied to the field; disabled uses surface-sunken and muted text.
- Labels sit above; required marks are explicit; helper text is short and muted.

### Tables (signature component)
- Sticky header on surface-sunken, uppercase label type.
- 1px row separators, no zebra. Hover tints field-soft at low opacity; selection uses field-soft with a left 3px field bar.
- Numeric columns right-aligned, tabular mono; status as pill chips with text; row actions in a trailing menu.
- Empty state is a lifted panel with a plain explanation and one primary next step.
- Server-side pagination; count and page controls below.

### Status Chips
- **Style:** pill, 3px/10px padding, label type, soft semantic background with strong matching text.
- **Mapping:** DRAFT neutral, DISPATCHED warn, RECEIVED ok, CANCELLED muted neutral, REVERSED danger; assignment OPEN info, PARTIALLY_RETURNED warn, RETURNED ok; asset IN_STOCK neutral, IN_TRANSIT warn, ASSIGNED info, EXPENDED danger, RETIRED muted.
- Text label always present.

### KPI Tiles and Command Strip
- Lifted surface cards, 16px radius, 20-24px padding: label, large tabular figure (Display serif), one line of context, optional delta with direction text and arrow.
- The command strip pairs one hero metric with three supporting tiles; every tile is clickable through to its filtered ledger.
- No decorative sparklines unless the data is real and labeled.

### Dialogs and Sheets
- 16px radius, overlay-high shadow, serif headline, one sentence stating the consequence, actions right-aligned with the destructive action last. Irreversible stock actions restate base, equipment and quantity and require explicit confirmation.

### Navigation
- Sidebar items: 14px Inter, 8px/12px padding, 10px radius; active item is field-soft with a 3px field left bar and ink text. Section labels use uppercase Label style. The rail shows icons with tooltips.
- Top bar carries context (base, role) and global search; breadcrumbs only on detail pages deeper than one level.

### Progress and Momentum
- Pending operations show an amber-soft pill with a short label ("Recording…", "Dispatching…") and a determinate bar when progress is known.
- Success shows a 320ms check confirmation in the button or a toast, then settles into the updated record.
- Reversible actions offer Undo in the toast for a short window; irreversible ones never do.

## Do's and Don'ts

### Do:
- **Do** lead each page with one serif Display line and a clear next action.
- **Do** use tabular figures for every quantity, balance, date and identifier.
- **Do** pair every status colour with a text label.
- **Do** give immediate optimistic feedback for safe things (selection, filters, drafts, navigation) and reserve authoritative stock changes for server confirmation.
- **Do** design the empty, loading, pending, success and error states of every list and form.
- **Do** confirm irreversible actions with the exact quantities and base affected.
- **Do** keep one primary action per screen region.
- **Do** preserve user input on validation errors and attach the message to the field.
- **Do** use 44px touch targets on mobile and visible focus everywhere.

### Don't:
- **Don't** use camouflage, insignia, flags, stencil type or military costume.
- **Don't** use colour as the only status channel.
- **Don't** show an optimistic stock, balance or transfer status that the server has not confirmed.
- **Don't** put serif display type on every card; it is orientation, not ornament.
- **Don't** add gradients, hero imagery or decorative charts to operational screens.
- **Don't** hide the primary action below the fold on mobile.
- **Don't** truncate critical identifiers without a copy affordance.
- **Don't** animate anything that a keyboard user did not initiate without a reduced-motion path.

## Design Engineering Parameters

The fifteen-parameter framework applied to MAMS. These are acceptance-level decisions, not aspirations.

### 1. Business and Product Requirements
- **Objective:** trustworthy, auditable stock visibility across bases.
- **Audience:** Admins, Base Commanders, Logistics Officers; auditors read exports.
- **Primary goal / conversion:** correct task completion (record, dispatch, receive, assign, expend, reconcile).
- **Value proposition:** one ledger, one truth, full traceability from balance to document to actor.
- **Brand identity:** forward-leaning authority - precise, human, accountable.
- **Success metrics:** task completion rate, form error rate, time on task, transfer cycle time, zero unresolved reconciliation drift, zero cross-base access incidents.

### 2. User Experience
- **Usability:** standard admin grammar, one job per screen, no hidden gestures.
- **Learnability:** consistent modules, inline domain help, guided empty states.
- **Navigation:** sidebar by module; URL carries filters; breadcrumbs only when depth needs them.
- **Information architecture:** dashboard → modules → records → actions; admin separated from operations.
- **Journeys:** receive a shipment, record a purchase, assign and return kit, record an expenditure, run month-end.
- **Cognitive load:** sensible defaults, progressive disclosure, quantities restated at confirmation.
- **Consistency:** one verb per operation across UI, API and audit.
- **Feedback:** instant field validation, amber pending states, success confirmation, toasts, no silent refreshes.
- **Error prevention:** disable impossible actions with a reason, validate server-side, confirm irreversible ones.
- **Optimistic policy:** optimistic for selection, filters, drafts, navigation and non-authoritative counters; authoritative stock, balances and transfer status update only from the server response, with rollback messaging on failure.

### 3. UI and Visual Design
Warm paper field; editorial serif display; Inter working voice; Plex Mono ledger; field teal action; signal amber progress; semantic state colours only; soft card lift; hairline borders; 6/10/16px geometry; 4px spacing rhythm; outline icons; no operational imagery.

### 4. Responsive Design
Breakpoints 640/768/1024/1280/1536; fluid widths and `clamp()` headings; CSS Grid page structure, Flexbox rows; tables to cards below 768px; filter bars to sheets; 44px touch targets; both orientations; sidebar → rail → sheet.

### 5. Design System
CSS custom properties mirrored into Tailwind; colour, type, spacing, radius and shadow scales; shadcn/ui primitives with CVA variants; documented default/hover/focus/active/disabled/loading/empty/error states. This file is the visual source of truth; `LLD/` is the behaviour source.

### 6. Interaction Design
All controls define default, hover, focus-visible, active, disabled and loading states. Motion: 140ms micro, 220ms overlays with ease-out entry and ease-in exit, 320ms success confirmation; list rows stagger 20ms up to six; reduced motion removes transforms. Validate on blur and submit, not per keystroke. Debounce search. URL-driven sorting/filtering. Focus trapped in modals and restored on close. Shortcuts: `/` search, `g d` dashboard, `?` help. Skeletons match final geometry; pending and success states are explicit.

### 7. Accessibility
WCAG 2.2 AA target: landmarks, one `h1`, labelled controls, fieldsets, announced errors, meaningful alt text, visible focus, complete keyboard operation, no colour-only meaning, reduced motion, 200% zoom. Verify with axe, a keyboard-only pass and one screen-reader smoke test per release.

### 8. Performance and Loading
LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1 on a mid-range machine and throttled connection. Server components for reads; small client islands; route-level splitting; font subsetting with `font-display: swap`; few images; server-side pagination; reserved skeleton space.

### 9. Content Design
Sentence case; specific labels; correct domain terms (on-hand, assigned, available, expended, dispatched, received). Actions name outcomes ("Record purchase", "Dispatch transfer", "Receive 20 units"). Errors say what happened, why, and what to do, and keep input. Tone: direct, calm, impersonal. English only for now; short strings without concatenation so localization stays possible.

### 10. SEO and Discoverability
Authenticated app is `noindex`; SEO means metadata hygiene: page titles, heading hierarchy, a minimal indexable sign-in page, useful 404/500 pages. No public content pages in scope.

### 11. Technical Architecture
Next.js App Router with React server components; Tailwind + shadcn/ui; REST under `/api/v1`; server state read in server components, local client state, URL search params for filters; no global client store without a concrete need. Design tokens are the only visual values shared between design and code.

### 12. Security and Privacy
Email/password sign-in, password visibility toggle, no credentials kept in client state beyond the form, clear session-expiry re-auth, server-validated forms, framework-handled CSRF/XSS, masked sensitive values where appropriate, permission-aware UI that never replaces server checks, no analytics on record contents. Cookie consent only if non-essential analytics are added.

### 13. Trust and Credibility
Consistent identity; visible role and base context; actor and timestamp on auditable records; audit link from detail pages; honest empty and error states; confirmations that restate consequences. Trust comes from accuracy and clear reversibility, not marketing.

### 14. Analytics and Experimentation
If enabled: privacy-respecting event analytics with no names, serials or free text - `purchase_recorded`, `transfer_dispatched`, `transfer_received`, `assignment_created`, `expenditure_recorded`, `validation_failed` (field only), with module and duration. Metrics: completion, form error rate, time on task, transfer cycle time, active-user retention. A/B testing limited to internal low-risk layout changes, never gating operational flows.

### 15. Maintainability and Scalability
Reusable variants, tokens as single source, design-to-code parity reviewed in PRs, version control, unit/integration tests plus accessibility checks, optional visual regression on critical screens, light theme first with dark mode as a token extension, no CMS, and module boundaries mirroring `LLD/` so new equipment families or bases add configuration rather than new UI patterns.

### Priority Hierarchy
| Priority | Focus | MAMS question |
|---|---|---|
| P0 | Business and user needs | Does this screen support a real logistics decision? |
| P1 | UX and accessibility | Can every authorized user complete it, keyboard included? |
| P2 | Visual design and responsive behaviour | Is it distinctive, clear and consistent on any device? |
| P3 | Performance and technical quality | Is it fast, secure and maintainable? |
| P4 | Optimization | What do completion, error and cycle-time metrics say? |
