---
name: NGG Simulation Studio
description: Conversation-practice simulations whose feedback cites the numbered turns it is based on.
colors:
  magenta: '#ec008c'
  accent: '#c4006f'
  accent-hover: '#a3005d'
  accent-pressed: '#7a0046'
  rail-accent: '#ff66b8'
  highlight: '#fdf0f7'
  highlight-rule: '#f6a8d1'
  magenta-tint: '#fbd9eb'
  plum: '#241c35'
  rail-hover: '#2e2542'
  rail-active: '#3a2f52'
  rail-muted: '#c9c2d6'
  data: '#5e4b8b'
  plum-quiet: '#a79db8'
  data-track: '#e8e4f0'
  plum-wash: '#f6f4f9'
  canvas: '#f5f5f7'
  sheet: '#ffffff'
  ink-muted: '#52525b'
  ink-subtle: '#71717a'
  ink-on-canvas: '#5f5f68'
  field: '#8e8e96'
  rule-strong: '#d4d4d8'
  rule: '#e4e4e7'
  success: '#166534'
  success-bg: '#ecfdf3'
  success-rule: '#bbe5c8'
  warning: '#92400e'
  warning-bg: '#fff7e6'
  warning-rule: '#f5d48a'
  danger: '#991b1b'
  danger-bg: '#fef2f2'
  danger-rule: '#f5c2c2'
typography:
  figure:
    fontFamily: 'Heebo Variable, Heebo, Noto Sans Hebrew, Arial Hebrew, Segoe UI, Arial, sans-serif'
    fontSize: '3rem'
    fontWeight: 600
    lineHeight: '56px'
    fontFeature: 'tnum'
  headline:
    fontFamily: 'Heebo Variable, Heebo, Noto Sans Hebrew, Arial Hebrew, Segoe UI, Arial, sans-serif'
    fontSize: '1.5rem'
    fontWeight: 600
    lineHeight: '36px'
    letterSpacing: '-0.01em'
  title:
    fontFamily: 'Heebo Variable, Heebo, Noto Sans Hebrew, Arial Hebrew, Segoe UI, Arial, sans-serif'
    fontSize: '1.25rem'
    fontWeight: 600
    lineHeight: '32px'
    letterSpacing: '-0.01em'
  section:
    fontFamily: 'Heebo Variable, Heebo, Noto Sans Hebrew, Arial Hebrew, Segoe UI, Arial, sans-serif'
    fontSize: '15px'
    fontWeight: 600
    lineHeight: '24px'
  reading:
    fontFamily: 'Heebo Variable, Heebo, Noto Sans Hebrew, Arial Hebrew, Segoe UI, Arial, sans-serif'
    fontSize: '15px'
    fontWeight: 400
    lineHeight: '28px'
  body:
    fontFamily: 'Heebo Variable, Heebo, Noto Sans Hebrew, Arial Hebrew, Segoe UI, Arial, sans-serif'
    fontSize: '0.875rem'
    fontWeight: 400
    lineHeight: '20px'
  label:
    fontFamily: 'Heebo Variable, Heebo, Noto Sans Hebrew, Arial Hebrew, Segoe UI, Arial, sans-serif'
    fontSize: '0.8125rem'
    fontWeight: 500
    lineHeight: '20px'
  micro:
    fontFamily: 'Heebo Variable, Heebo, Noto Sans Hebrew, Arial Hebrew, Segoe UI, Arial, sans-serif'
    fontSize: '11px'
    fontWeight: 500
    lineHeight: '16px'
    fontFeature: 'tnum'
rounded:
  control: '6px'
  sheet: '10px'
  dialog: '14px'
  pill: '9999px'
spacing:
  '1': '4px'
  '1.5': '6px'
  '2': '8px'
  '3': '12px'
  '4': '16px'
  '5': '20px'
  '6': '24px'
  '8': '32px'
components:
  button-primary:
    backgroundColor: '{colors.accent}'
    textColor: '{colors.sheet}'
    typography: '{typography.body}'
    rounded: '{rounded.control}'
    padding: '0 16px'
    height: '40px'
  button-primary-hover:
    backgroundColor: '{colors.accent-hover}'
  button-primary-active:
    backgroundColor: '{colors.accent-pressed}'
  button-primary-sm:
    backgroundColor: '{colors.accent}'
    textColor: '{colors.sheet}'
    typography: '{typography.label}'
    rounded: '{rounded.control}'
    padding: '0 12px'
    height: '32px'
  button-secondary:
    backgroundColor: '{colors.sheet}'
    textColor: '{colors.plum}'
    rounded: '{rounded.control}'
    padding: '0 16px'
    height: '40px'
  button-secondary-hover:
    backgroundColor: '{colors.plum-wash}'
  button-ghost:
    textColor: '{colors.plum}'
    rounded: '{rounded.control}'
    padding: '0 16px'
    height: '40px'
  button-ghost-hover:
    backgroundColor: '{colors.plum-wash}'
  button-danger:
    backgroundColor: '{colors.sheet}'
    textColor: '{colors.danger}'
    rounded: '{rounded.control}'
    padding: '0 16px'
    height: '40px'
  button-danger-hover:
    backgroundColor: '{colors.danger-bg}'
  input:
    backgroundColor: '{colors.sheet}'
    textColor: '{colors.plum}'
    typography: '{typography.body}'
    rounded: '{rounded.control}'
    padding: '0 12px'
    height: '40px'
  sheet:
    backgroundColor: '{colors.sheet}'
    rounded: '{rounded.sheet}'
  sheet-header:
    typography: '{typography.section}'
    padding: '10px 16px'
    height: '48px'
  badge:
    typography: '{typography.label}'
    rounded: '{rounded.pill}'
    padding: '0 10px'
    height: '24px'
  citation:
    backgroundColor: '{colors.highlight}'
    textColor: '{colors.accent-hover}'
    typography: '{typography.label}'
    rounded: '{rounded.pill}'
    padding: '0 8px'
    height: '24px'
  citation-active:
    backgroundColor: '{colors.accent}'
    textColor: '{colors.sheet}'
  rail:
    backgroundColor: '{colors.plum}'
    textColor: '{colors.rail-muted}'
    width: '240px'
  rail-item:
    textColor: '{colors.rail-muted}'
    typography: '{typography.body}'
    rounded: '{rounded.control}'
    padding: '0 12px'
    height: '36px'
  rail-item-active:
    backgroundColor: '{colors.rail-active}'
    textColor: '{colors.sheet}'
  tab:
    textColor: '{colors.ink-muted}'
    typography: '{typography.body}'
    padding: '0 12px'
    height: '44px'
  tab-active:
    textColor: '{colors.plum}'
  turn-number:
    textColor: '{colors.ink-subtle}'
    typography: '{typography.label}'
    rounded: '{rounded.pill}'
    size: '24px'
  turn-number-current:
    backgroundColor: '{colors.accent}'
    textColor: '{colors.sheet}'
---

# Design System: NGG Simulation Studio

## Overview

**Creative North Star: "The Evidence Sheet"**

The product reads like an assessment-centre observation form. Feedback is trusted because every judgement points at what was said: turns are numbered in a gutter, criteria are anchored to observable behaviour, and each criterion cites the turn numbers that support it. Records are kept in ruled registers on white sheets, not in tiles or cards, and the conversation is a numbered transcript, not a stream of chat bubbles.

Two workspaces share one system. The creator workspace (NGG's learning team, desktop-first, dense) puts a deep plum navigation rail at the reading start and lays white sheets on a cool grey canvas. The participant workspace (client employees, any device, often a single visit) drops the rail entirely: a white ground, a three-step indicator (briefing, conversation, feedback) in the header and a single reading column. Magenta behaves like a highlighter pen: it marks cited evidence, the current turn, the one primary action on a screen and keyboard focus, and almost nothing else.

The build rejects KPI-card dashboards, chat-toy bubbles, gradients, oversized headings and decorative imagery. The app ships no raster images; icons are line icons from Lucide, used as labels beside text, not as decoration.

**Key Characteristics:**

- Ruled registers and hairline-divided sheets instead of cards.
- A turn-number gutter that feedback can cite and jump to.
- Plum as structure (rail, headings, data); magenta only as a marker.
- Heebo throughout, with tabular numerals for every figure, count and reference code.
- Native right-to-left layout built on logical properties, with Latin codes kept left-to-right.
- Motion limited to 150-200 ms state changes.

## Colors

Five brand primitives supplied by the product owner on 2026-11-26 (magenta #EC008C, deep plum #241C35, neutral #71717A, surface #F5F5F7, white). Every other value is either a derived step that exists because a brand value fails WCAG AA for a specific job, or a semantic status colour. Ratios below were measured against WCAG 2.1 relative luminance.

### Primary

- **Brand Magenta** (magenta): the brand value. Used where it does not carry body text: the 2px focus outline, the active tab underline, the focused field border and the emphasised data mark. It measures 4.25:1 on white and 3.9:1 on canvas, so it never sets text or fills a text button.
- **Accessible Magenta** (accent): the derived step for magenta text and filled buttons, 5.87:1 against white in both directions. Carries the primary button, the current-turn number, the active citation and link hover.
- **Magenta Hover / Pressed** (accent-hover, accent-pressed): button hover and pressed fills. accent-hover also sets citation text on the highlight tint (6.99:1).
- **Rail Magenta** (rail-accent): the active marker on the plum field (the current nav item's icon, rail focus outline), 6.07:1 on plum.
- **Highlighter Tint** (highlight, highlight-rule): the background and inset ring of cited evidence and the evidence row in the transcript. magenta-tint is the selection colour, the 2px focus ring around fields and the opening frame of the evidence flash.

### Secondary

- **Deep Plum** (plum): the navigation field and the ink for headings and body text, 16.25:1 on white and 14.92:1 on canvas.
- **Rail Steps** (rail-hover, rail-active, rail-muted): hover and active fills inside the rail, and secondary rail text (#C9C2D6 at 9.42:1 on plum). Active items set white text on rail-active (12.29:1).
- **Data Plum** (data): the single data series in every chart and meter, 7.36:1 on white. data-track is the unfilled meter track; plum-quiet is used for the typing indicator dots and chart cursor rule only.
- **Plum Wash** (plum-wash): hover fill for rows, ghost buttons and back links; at 60% it bands the participant's own turns in the transcript.

### Neutral

- **Canvas** (canvas, brand surface): the ground of the creator workspace. Sheets sit on it.
- **Sheet** (sheet, white): sheets, the participant ground, inputs, dialogs.
- **Muted Ink** (ink-muted): secondary text on any light ground, 7.73:1 on white, 7.1:1 on canvas.
- **Brand Neutral** (ink-subtle): meta text, table headers, turn numbers and placeholders on white only (4.83:1). On canvas it drops to 4.44:1 and fails AA.
- **Canvas Meta** (ink-on-canvas): secondary text placed directly on canvas, such as page descriptions (5.80:1).
- **Field Border** (field): borders of text inputs, selects and the composer, 3.25:1 on white, meeting the 3:1 non-text minimum. Also the data context colour in charts.
- **Hairlines** (rule, rule-strong): sheet borders, row dividers and header rules; rule-strong for secondary-button borders and step connectors. These are decorative separators and are not relied on for meaning.

### Status

- **Success, Warning, Danger** (success / warning / danger, each with -bg and -rule): text, tint and inset ring for badges and notices. Text on its own tint measures 6.76:1, 6.65:1 and 7.6:1. Warning also marks sample and demo content.

### Named Rules

**The Highlighter Rule.** Magenta marks; it does not decorate. Its only jobs are cited evidence, the current turn, the single primary action, the active tab or nav item, and focus. One filled magenta button per screen.

**The Derived Step Rule.** A colour beyond the five brand primitives exists only because a brand value failed AA for a named job, and its ratio is recorded. Do not add a step without a measured reason.

**The Canvas Meta Rule.** #71717A is for meta text on white. Any secondary text that sits directly on #F5F5F7 uses ink-on-canvas.

### Organisation Branding (Phase 10)

Participant screens can carry a client's identity; creator screens never do. The participant shell (`ParticipantLayout`) replaces the NGG wordmark with the organisation's logo and display name, names NGG in a small footer line ("Runs on NGG Simulation Studio"), and overrides only `accent`, `accent-hover`, `accent-pressed`, `focus`, `highlight` and `highlight-rule` on its own root (`features/participant/branding.ts`). The accent it receives is the organisation's colour already darkened by the API to at least 4.5:1 on white; hover, pressed and highlight shades are mixed from it with `color-mix`. Components keep using the semantic tokens; a client colour never appears as a raw value in a component. Logos sit on white at about 32px high, contained, never stretched. Welcome and completion messages are plain text (line breaks kept), set like body copy, without decoration.

## Typography

**Body Font:** Heebo Variable (SIL Open Font License 1.1, self-hosted via @fontsource-variable/heebo), with Noto Sans Hebrew, Arial Hebrew, Segoe UI, Arial, sans-serif.
**Display and Label Font:** the same family. There is no second typeface.

**Character:** a single sans with native Hebrew and Latin, set at modest sizes with weight carrying the hierarchy. Every number (scores, counts, turn numbers, versions, reference codes, axis labels) uses tabular figures so registers and meters align.

### Hierarchy

- **Figure** (600, 48px, 56px line): the overall score on the participant report. The only large type in the product.
- **Headline** (600, 24px, 36px line, -0.01em): the participant page title (briefing, report).
- **Title** (600, 20px, 32px line, -0.01em): the creator page title in the page header.
- **Section** (600, 15px, 24px line): sheet headers, chart captions, criteria headings.
- **Reading** (400, 15px, 28px line): transcript utterances, evaluation summary, composer text. Long prose is capped at 65ch.
- **Body** (400, 14px, 20px line): the base size for tables, forms, buttons and navigation.
- **Label / Meta** (500, 13px, 20px line): field hints, table headers, speaker labels, badges, citations, small buttons.
- **Micro** (500, 11px, tabular): chart axis labels, tab counters, the version line in the rail.

### Named Rules

**The Weight Not Size Rule.** Hierarchy comes from weight (400, 500, 600) and the ruled structure, not from scale. Headings do not exceed 24px; the 48px figure is reserved for the report score.

**The Tabular Rule.** Any numeral that can be compared with another sits in tabular figures.

**The Logo Rule.** The NGG logo (supplied 2026-11-26, raster only; provenance in `apps/web/brand/README.md`) is used exactly as supplied, followed by "Simulation Studio" in semibold 14px, set left-to-right. Its triangle is light grey, so it always sits on a dark ground: 40px tall directly on the plum rail, and 28px tall on a 36px plum tile (`rounded-control`) on white surfaces. Never redraw, trace, recolour or stretch it; never place it directly on white or canvas.

## Layout

- **Creator workspace:** from 1024px a two-column grid with a 240px plum rail at the inline start (the right in Hebrew) and the content column. A 56px sticky header, solid white with a hairline bottom rule, carries connection status, language switch and the user. Content is padded 16px, 24px from 640px and 32px from 1024px, and capped at 72rem. Below 1024px the rail becomes a drawer opened from the header.
- **Participant workspace:** white ground, no rail. A 56px header holds the wordmark, the three-step indicator (from 768px) and the language switch. Content is a single column capped at 64rem with 16px or 24px side padding. On the report, criteria sit beside a 22rem transcript from 1024px and stack below it on smaller screens.
- **Page header:** title and description at the reading start; actions, including the single primary action, at the end on wide screens, stacked below on phones.
- **Spacing rhythm:** a 4px base. Inside components 6, 8 and 12px; table cells 16px by 12px; sheet bodies 16 or 20px; 24px between page sections; 32px between report columns.
- **Breakpoints:** 640px, 768px, 1024px.
- **Overflow:** wide registers scroll inside a focusable region; the page itself never scrolls sideways at 320px.

## Elevation & Depth

The system is flat. Sheets separate from the canvas by a 1px hairline (rule) and the change from grey to white, never by shadow. Rows and sections separate with hairline dividers. The one shadow belongs to surfaces that float above the page: dialogs, drawers, popovers, menus and chart tooltips. Modal surfaces sit over a plum scrim at 45%.

### Shadow Vocabulary

- **Overlay** (`box-shadow: 0 16px 40px -12px rgb(36 28 53 / 0.28), 0 2px 8px rgb(36 28 53 / 0.08)`): dialogs, drawers, popovers, menus, chart tooltips. Plum-tinted, never neutral black.

### Named Rules

**The Flat Sheet Rule.** A shadow means the surface is floating above the page. Anything that sits in the layout uses a hairline instead.

## Shapes

Gentle, restrained corners in three steps: controls (buttons, inputs, nav items, tooltips) at 6px, sheets and notices at 10px, dialogs at 14px (top corners only when the dialog docks to the bottom on phones). Pills are reserved for small status forms: badges, citations, turn numbers and tab counters. Borders are 1px; the only 2px strokes are focus outlines, the active tab underline and data lines. Sheets are never nested inside sheets.

## Components

### Buttons

Quiet and compact; one strong action per screen.

- **Shape:** gently rounded (6px). Medium (40px tall, 16px padding, 14px) and small (32px, 12px padding, 13px).
- **Primary:** accessible magenta fill with white text. Hover steps to accent-hover, press to accent-pressed with a 1px downward nudge.
- **Secondary:** white with a rule-strong border and plum text; hover tints with plum-wash. This is the default variant.
- **Ghost:** text only, plum-wash on hover; used for toolbar and in-sheet actions.
- **Danger:** white with danger text and a danger-rule border; hover takes danger-bg. Destructive actions are never filled red.
- **Icon buttons:** 40px or 32px squares with an 18px icon, always with an accessible name and tooltip.
- **Loading:** a 16px spinner appears before the label, the button is disabled and sets aria-busy.

### Badges and Tags

- **Status badge:** 24px pill, 13px medium text, a 6px dot and an inset 1px ring in the tone's rule colour. Status is always text plus dot, never colour alone. Live and processing states use the same static dot; badges do not pulse.
- **Sample tag:** warning-toned pill with a flask icon that marks illustrative data. A page with sample data carries one tag beside its title, which opens the explanation in a popover; the editor carries one browser-only storage tag in its header in the same form. Together with the global demo banner, this replaces page-level sample notices in the creator workspace.
- **Reference code:** codes such as SIM-001 and versions such as v3, medium weight, tabular, muted, always left-to-right.

### Sheets

- **Corner Style:** 10px.
- **Background:** white on canvas, 1px rule border, no shadow.
- **Header:** 48px minimum, 16px inline padding, a section-weight title and actions at the end, ruled off from the body.
- **Body:** registers run edge to edge with hairline rows; forms and prose take 16 or 20px padding.

### Registers (tables)

- Header cells in 13px medium brand-neutral text, cells padded 16px by 12px, hairline between rows.
- Row hover and keyboard focus take plum-wash at 70%. The primary link stretches over the whole row; other controls in the row sit above it.
- Records lead with a reference code and version, then title with a meta line (turns, criteria count), then client, category, status and date.

### Inputs / Fields

- **Style:** white, 1px field border, 6px radius, 40px tall (search 36px), 12px inline padding, 14px text, brand-neutral placeholder.
- **Hover:** border moves to data plum.
- **Focus:** border becomes brand magenta with a 2px magenta-tint ring; the caret is accessible magenta.
- **Error:** danger border and a danger message with an alert icon below the control, wired to the control by aria-describedby.
- **Disabled:** canvas fill, rule border, muted text.
- **Field layout:** label (14px medium) with optional marker and an end-aligned aside such as a character counter, hint in 13px muted, control, then error. The counter turns warning-coloured past 90% of the limit.

### Navigation

- **Rail:** 240px plum field with the logo and product name in a 56px band, grouped items under 13px rail-muted group names, and the design-system link and version at the foot.
- **Rail item:** 36px, 12px padding, 6px radius, 14px medium rail-muted text with an 18px icon. Hover lifts to rail-hover with white text. Active sits on rail-active with white text and a rail-magenta icon.
- **Tabs:** 44px triggers in 14px medium muted text; the active tab turns plum and takes a 2px brand-magenta underline. Counters sit in small plum pills, or danger pills for validation errors. The active tab is always scrolled into view. Below 640px the row scrolls horizontally with 12px inline padding and faded edges.
- **Back link:** full-screen pages leave by a back link (arrow pointing toward the reading start), not an X.
- **Participant steps:** three numbered steps joined by short rules; completed steps show a check, the current step is set in semibold ink.

### Notices

Full-width 10px-radius bars with a 1px tone border, a 16px tone icon and muted body text; used for service status, capacity warnings, errors and unavailable actions. Creator pages do not use notices to disclose sample data (see Sample tag). The participant report keeps a single simulated-feedback notice, because the participant workspace has no global demo banner.

### Dialogs and Drawers

Dialogs are centred, 448px or 576px wide, with a ruled header (16px semibold title), scrolling body and a ruled footer with actions at the end; on phones they dock to the bottom. Drawers are 320px, slide from the inline start or end, and close with a back control. Both use the overlay shadow over a 45% plum scrim.

### Transcript (signature)

The numbered transcript is the system's spine.

- Each turn is a row on a two-column grid: a 2.25rem gutter holding the turn number, then the speaker label (13px semibold) and the utterance in Reading type.
- Speakers are told apart by label and a quiet band (the participant's turns on plum-wash at 60%), never by colour alone.
- The current or cited turn fills its number with accessible magenta, takes the highlight background, and opens with a 200 ms evidence flash from magenta-tint.
- The composer is a 10px-radius field-bordered box with the send button inside it; focus mirrors the input focus treatment.

### Evidence Citations (signature)

- Under each criterion, the assessor's explanation is followed by its verified quotations: each quotation in typographic quotes after a plum-300 quote mark, ending with one citation pill for its turn (highlight tint, accent-hover text, highlight-rule ring). Quotations are the participant's own words, checked by the server; nothing is paraphrased inside quotes.
- Selecting a citation fills it with accessible magenta and highlights the cited turn in the transcript. The highlight holds until another citation is chosen.
- From 1024px, where the transcript sits beside the criteria, the citation scrolls that turn into view in the side transcript.
- Below 1024px the page does not jump: the cited turn is shown in place under its criterion (magenta number disc, speaker label, full text, highlight tint and highlight-rule ring), and the transcript further down still highlights it.

### Feedback Report (Phase 8)

- The report reads top to bottom as an observation form: overall result, criteria on the rubric's scale ("4 of 5", isolated left to right), critical mistakes in a danger-tinted ruled box, strengths and areas to improve, alternative formulations (what was said beside what could be said), numbered next steps, limitations and the learning-and-development disclaimer, then the practise-again prompt.
- A criterion that could not be assessed has no bar: a neutral "not assessable" badge and the reason, never a zero.
- Without enough evidence the overall figure is replaced by a short statement and the coverage line ("2 of 4 criteria assessed"). Qualitative reports show a badge instead of a figure.
- While the feedback is prepared, the page shows a calm pending state (heading, explanation, spinner with the next check); a failure says the conversation is saved and offers a retry. No report is ever invented.
- The creator's review screen shows the same report inside a sheet (the embedded variant uses rules instead of boxes, so sheets never nest), a review form in its own sheet, and the review history as a ruled list.

### Criteria Meters and Charts

- **Meter row:** criterion label, an 8px pill track in data-track with a data-plum fill (accessible magenta when its citation is active), a 2px plum target tick and the score in tabular semibold. Fill changes animate over 200 ms.
- **Charts:** a single data-plum series with a 10% area fill, hairline grid in rule, a plum target reference line with its value labelled, axis labels in 11px tabular brand-neutral. Magenta marks only the emphasised point. Time axes run left to right in both languages. Tooltips use the overlay shadow, and every chart has a "show table" toggle that reveals the same numbers as a ruled table.

### Summary Line
Key figures for a page sit in one ruled line, not in tiles. Each figure has a 13px muted label, a 20px semibold value and, where relevant, a change marked with a direction icon. From 640px the figures run in a row separated by vertical hairlines. On phones they form a two-column grid: each change shows as a bare signed value, and one caption under the strip names the comparison. Screen readers always receive the full phrase.

### Loading and Empty States

Skeletons are plum-100 blocks at 70% with a 4px radius; inline loading uses a small spinner with text. The participant typing indicator is three plum-quiet dots in the next numbered row.

### Builder Controls (Phase 4)

- **Progressive disclosure:** settings a beginner can skip sit behind a quiet accent text button that names what it reveals ("הצגת פרטים נוספים על הדמות"), with a chevron that turns over 150 ms. It opens by itself when a field inside has an error. Never a nested sheet or an accordion of cards.
- **Audience marker:** every builder field says who sees it, aligned to the end of the label row: an eye with "מוצג למשתתפים" or a crossed eye with "לא מוצג למשתתפים", in 13px muted text.
- **Choice row:** a small set of options (difficulty, 1-5 scales, evaluation mode, response length) as 36px bordered radio chips; the selected chip is plum-900 with white text. Native radios keep keyboard behaviour.
- **List field:** numbered rows of single-line inputs with a remove icon button and a ghost "הוספת …" button. Item numbers are tabular and muted.
- **Rule and stage items:** numbered items separated by hairlines inside one sheet, each with a semibold title and a remove action; a rule pairs "מצב" with "תגובת הדמות".
- **Cover gallery:** six built-in artworks drawn from the plum and magenta tokens, as radio tiles with a caption; the selected tile has a 2px plum ring and a check. Artwork is decorative; the name is always text.
- **Avatar tones:** initials on plum-900, accent, plum-500 or ink-muted (white text 5.9:1 to 16.3:1).
- **Save status:** one polite live region in the editor header ("שומר…", "כל השינויים נשמרו", "יש שינויים שטרם נשמרו"); visually hidden on phones, where a copy sits under the title. Conflicts and read-only states are full-width notices with their actions.

## Do's and Don'ts

### Do:

- **Do** lay records out as ruled registers on a white sheet with a 1px rule border on the canvas.
- **Do** give every transcript turn a number in the gutter and let every criterion cite turn numbers.
- **Do** use accessible magenta (#C4006F) for any magenta text or filled button, and brand magenta (#EC008C) only for focus, underlines, field focus borders and data emphasis.
- **Do** keep one filled primary button per screen, placed in the page header's action group.
- **Do** use ink-on-canvas (#5F5F68) for secondary text that sits directly on the canvas.
- **Do** set every comparable number in tabular figures.
- **Do** build layout with logical properties (start, end, ps, pe, ms, me) so Hebrew right-to-left is native, and mirror direction-bearing icons (back arrows, send) with the reading direction.
- **Do** keep reference codes, versions, URLs and chart time axes left-to-right inside Hebrew layouts.
- **Do** wrap signed numbers and units that are interpolated into right-to-left text in Unicode left-to-right isolates (LRI ... PDI) so "+9" never renders as "9+".
- **Do** write Hebrew interface copy in gender-neutral form, addressing the user without gendered verb or adjective endings.
- **Do** disclose sample data with one sample tag beside the page title, opening its explanation in a popover; demo mode is carried by the global demo banner.
- **Do** limit motion to 150-200 ms colour, border, width and position changes on the standard easing (cubic-bezier(0.2, 0, 0, 1)), and honour reduced motion.
- **Do** pair every chart with a table view and a target reference line.
- **Do** use the overlay shadow only on surfaces that float.

### Don't:

- **Don't** build KPI-card dashboards or grids of stat tiles; summaries are a single ruled line or a register.
- **Don't** add page-level amber notice boxes for sample data on creator pages, or make surfaces translucent or blurred.
- **Don't** render the conversation as chat bubbles or distinguish speakers by colour alone.
- **Don't** use #EC008C for text or button fills on white (4.25:1), or #71717A on the canvas (4.44:1).
- **Don't** use magenta as decoration, as a second accent for headings, or for more than one filled action per screen.
- **Don't** nest sheets, wrap sheets in cards, or add shadows to in-layout surfaces.
- **Don't** add gradients, raster imagery, illustration or decorative icons.
- **Don't** set headings larger than 24px; the 48px figure is for the report score alone.
- **Don't** redraw, recolour, stretch or add effects to the NGG logo, or place it directly on a white or canvas surface; use the plum tile.
- **Don't** close full-screen pages with an X; use a back link.
- **Don't** plot more than one data series in plum or use magenta for anything but emphasis in a chart.
- **Don't** animate entrances, page transitions or decoration; continuous motion is limited to progress indicators (spinner, skeleton, typing dots).
