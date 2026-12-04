---
name: Aurus
description: Bank customer-retention console that wears the landing page's night - coal ground, graphite panels, volt for action and the live signal.
colors:
  volt: "#b8f14d"
  volt-light: "#d7ff8a"
  volt-ink: "#101502"
  horizon-highlight: "#e7ffa3"
  coal: "#060607"
  rail-coal: "#08090a"
  graphite: "#0e0f11"
  graphite-raised: "#16181c"
  graphite-edge: "#24272c"
  hairline: "rgba(255, 255, 255, 0.08)"
  text-primary: "#ffffff"
  text-secondary: "#e4e4e7"
  text-muted: "#c4c4cb"
  text-subtle: "#a1a1aa"
  text-faint: "#8b8b94"
  risk-critical: "#ff8b9b"
  risk-high: "#f6c578"
  risk-medium: "#9fc4fa"
  risk-low: "#6bdbad"
  chart-blue: "#78a8f4"
typography:
  display:
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "2.6rem"
    fontWeight: 900
    lineHeight: 1.05
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "2rem"
    fontWeight: 900
    lineHeight: 1.25
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.625
    fontFeature: "\"cv11\", \"ss03\", \"tnum\""
  label:
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "0.14em"
rounded:
  lg: "8px"
  xl: "12px"
  2xl: "16px"
  3xl: "24px"
  full: "9999px"
spacing:
  1: "4px"
  2: "8px"
  3: "12px"
  4: "16px"
  5: "20px"
  7: "28px"
components:
  button-primary:
    backgroundColor: "{colors.volt}"
    textColor: "{colors.volt-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.full}"
    padding: "6px 14px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.volt-light}"
    textColor: "{colors.volt-ink}"
  button-ghost:
    backgroundColor: "rgba(255, 255, 255, 0.04)"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.full}"
    padding: "6px 14px"
    height: "36px"
  button-ghost-hover:
    backgroundColor: "rgba(255, 255, 255, 0.08)"
    textColor: "{colors.text-primary}"
  icon-button:
    backgroundColor: "rgba(255, 255, 255, 0.04)"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.full}"
    size: "36px"
  input-field:
    backgroundColor: "rgba(255, 255, 255, 0.03)"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.xl}"
    padding: "0 14px"
    height: "36px"
  nav-link:
    backgroundColor: "transparent"
    textColor: "{colors.text-muted}"
    rounded: "{rounded.full}"
    padding: "6px 12px"
    height: "38px"
  nav-link-active:
    backgroundColor: "{colors.volt}"
    textColor: "{colors.volt-ink}"
    rounded: "{rounded.full}"
  card:
    backgroundColor: "{colors.graphite}"
    rounded: "{rounded.2xl}"
    padding: "20px"
  overlay-panel:
    backgroundColor: "{colors.graphite-raised}"
    rounded: "{rounded.3xl}"
    padding: "28px"
  badge-risk-critical:
    backgroundColor: "rgba(255, 139, 155, 0.15)"
    textColor: "{colors.risk-critical}"
    rounded: "{rounded.full}"
    padding: "2px 10px"
  badge-source:
    backgroundColor: "rgba(255, 255, 255, 0.10)"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.full}"
    padding: "2px 10px"
---

# Design System: Aurus

## Overview

**Creative North Star: "The Night Shift Under the Horizon"**

The console is the landing page's night put to work. The same coal ground, the same graphite panels with hairline edges, the same volt green and the same heavy Inter carry from the public page into the staff workspace, so opening the console reads as the same product rather than a template behind a nice homepage. Where the landing page draws a glowing volt horizon over a globe, the console draws that horizon as a single thin line under the top bar; it brightens and sweeps once when a live event lands, and dims while events are disconnected.

The surface is dense and operational: grouped navigation in a left rail, a sticky blurred top bar, black-weight page titles, then tables, figures and charts on graphite cards. Colour is almost absent. Volt is reserved for what you can press, what is selected, and what is live (the events dot, the pinging dot on real-time figures, the horizon); red, amber, blue and teal appear only where they mean a risk level. Everything else is white, five greys and transparency over coal.

The build rejects the grey admin shell with a sky-blue accent and serif headings that preceded it.

**Key Characteristics:**
- Coal ground, graphite cards, white hairlines at 7 to 12% opacity; depth by tone, not by shadow.
- One family, Inter, set at 900 with tight negative tracking for titles and figures, 400 to 600 for UI.
- Volt as the only brand colour, always solid with dark ink on it when it is a fill.
- Pills for every control: buttons, nav items, badges, segmented toggles, the Ask Aurus trigger.
- Small tracked capitals as the label voice for stats, table headers and nav groups.
- The horizon: a 1px volt line under the top bar that sweeps on live events.

## Colors

A near-black monochrome lit by a single electric yellow-green, with four soft risk tints that carry meaning and nothing else.

### Primary
- **Volt** (volt): the action and live-signal colour. Solid fill on the primary button, the active nav pill, the Ask Aurus trigger and launcher, the skip link and text selection; text colour for links, customer names in tables and the focus outline; the dot that marks anything live. Always paired with Volt Ink when it is a fill.
- **Volt Light** (volt-light): hover and pressed state of every volt fill, and the brand wordmark on hover.
- **Volt Ink** (volt-ink): the near-black green text and glyph colour on volt fills. Never plain black or white on volt.
- **Horizon Highlight** (horizon-highlight): the bright centre of the horizon gradient; it fades through volt at 55% to transparent at both ends. Used nowhere else.

### Tertiary (risk, semantic only)
- **Risk Rose** (risk-critical): critical risk badges and the critical-risk figure on Overview.
- **Risk Amber** (risk-high): high risk, fallback-source tags, the interest share in EMI bars.
- **Risk Sky** (risk-medium): medium risk.
- **Risk Teal** (risk-low): low risk.
- **Chart Blue** (chart-blue): the one non-risk series colour in charts, alongside volt; charts otherwise borrow the risk tints.

Risk badges set the tint at 15% fill with a 20% border and the full tint as text, plus a dot in current colour.

### Neutral
- **Coal** (coal): the page ground and the top bar (at 85% with backdrop blur).
- **Rail Coal** (rail-coal): the left rail and mobile navigation sheet, a half-step lighter than the ground, with a faint volt radial wash (7.5%) in its top-left corner.
- **Graphite** (graphite): every card and stat tile.
- **Graphite Raised** (graphite-raised): floating surfaces - modals, dropdowns, the running tour card, chart tooltips.
- **Graphite Edge** (graphite-edge): solid dividers and tracks where a hairline would vanish.
- **Hairline** (hairline): the card border. Dividers inside cards and the shell use 7%, ghost controls 12%, overlays 10%.
- **Text** ramp: White (text-primary) for titles, figures and table cells; Zinc 300 (text-secondary) for ghost-button text and secondary copy; Zinc 400 (text-muted) for nav links, page subtitles and stat labels; Zinc 500 (text-subtle) for table headers, stat details, placeholders and chart ticks; Zinc 600 (text-faint) for nav group titles only.

### Named Rules
**The Volt Means Go Rule.** Volt appears only on what can be pressed, what is selected, and what is live. A decorative volt border, heading or icon tint on static content breaks the signal. Live is volt, critical is rose: a figure can be both, but the live dot never turns red.

**The Risk Colours Mean Risk Rule.** Rose, amber, sky and teal are risk levels. They are never used for decoration, category colour or branding; a figure turns rose only when it counts critical-risk customers.

## Typography

**Display Font:** Inter (with system-ui, -apple-system, Segoe UI)
**Body Font:** Inter
**Label/Mono Font:** Inter in tracked capitals for labels; ui-monospace only for account numbers, hashes and code-like identifiers.

**Character:** One family doing two jobs. At 900 with negative tracking Inter becomes blunt and poster-like, the voice of the landing hero; at 400 to 600 it recedes into a quiet, legible tool face. Stylistic sets cv11 and ss03 are on globally, and every figure, table cell and stat runs tabular numerals.

### Hierarchy
- **Display** (900, 2rem rising to 2.6rem from 640px, line-height 1.05, -0.035em): page titles only, one per route, text-wrap balanced.
- **Headline** (900, 1.75rem rising to 2rem, -0.03em): stat values and lead figures. Large numbers are the console's second headline.
- **Title** (700, 15px, -0.01em): card and panel headings.
- **Body** (400 to 500, 14px, line-height 1.625): table cells, activity rows, panel copy. Page subtitles step up to 16px from 640px and cap at 48rem.
- **Label** (600, 11px, 0.14em, uppercase): stat labels, nav group titles, panel section labels; table headers use the same face at 0.1em.

### Named Rules
**The Heavy Or Quiet Rule.** Type is either 800 to 900 and tight, or 400 to 600 and neutral. Nothing sits at a timid 700 headline size between them except card titles at 15px.

**The Label Is Not An Eyebrow Rule.** Tracked capitals name a stat, a column or a panel section. They never sit above a page title or card heading as a decorative kicker.

## Layout

A two-column workspace from 1024px: a sticky full-height rail (232px, 248px from 1280px) beside the main column. Below 1024px the rail disappears and a menu button in the top bar opens the same grouped navigation as a sheet (two columns from 640px).

The top bar is sticky, 64px high, coal at 85% with a medium backdrop blur and a hairline bottom edge carrying the horizon. Content sits in a centred column capped at 1540px, padded 16px on phones, 28px from 640px, 32px from 1024px and 44px from 1280px, with 112px of bottom room so the floating tour card and Ask Aurus launcher never cover the last row. The rail ends in a hairline-topped footer that holds quiet secondary actions (the tour start).

Rhythm runs on a 4px base: 12px between stat tiles, 16px between cards (20px from 1280px), 16px card padding rising to 20px from 640px, 24 to 28px under the page heading. Stat tiles form a two-up grid that becomes four-up at 920px; Overview's main grid gains a 15rem side column at 1080px, widening to 20rem at 1280px. Touch targets are 44px on phones and tighten to 36px from 640px.

## Elevation & Depth

Flat at rest; depth is tonal. Cards are graphite on coal with a hairline, never shadowed. Shadows appear in exactly two roles: a volt glow under volt fills (they seem to emit light, like the landing horizon), and a deep, soft, very dark ambient shadow under things that genuinely float above the page (modals, the Ask Aurus panel, the tour). Backdrop blur marks layers that sit over scrolling content: the top bar, the running tour card and the modal backdrop.

### Shadow Vocabulary
- **Volt glow rest** (`0 6px 20px -10px rgb(184 241 77 / 0.8)`): primary button.
- **Volt glow lift** (`0 10px 26px -10px rgb(184 241 77 / 0.9)`): primary button on hover.
- **Volt glow nav** (`0 8px 24px -12px rgb(184 241 77 / 0.85)`): active nav pill.
- **Float** (`0 24px 60px -20px rgb(0 0 0 / 0.85)`): the running tour card.
- **Overlay** (`0 30px 80px -20px rgb(0 0 0 / 0.8)`): modals; the Ask Aurus panel deepens it to `0 30px 90px -20px rgb(0 0 0 / 0.9)`.

### Named Rules
**The Light Not Weight Rule.** A coloured shadow is always volt and always sits under a volt fill. Grey or offset drop shadows on cards are not part of this world.

## Shapes

Two families of curve. Everything you press is a full pill (9999px): buttons, icon buttons, nav items, badges, segmented controls, suggestion chips. Everything that holds content is a soft rectangle that grows rounder as it floats higher: inputs and inner tiles at 12px, cards and the tour card at 16px, modals and the Ask Aurus panel at 24px. Skeletons use 8px. Borders are 1px white hairlines; the only heavier stroke is a 2px risk-coloured top edge on complaint board columns. The WhatsApp preview is the one literal object, a phone at 46px outer and 38px screen radius.

## Components

### Buttons
Pill-shaped and confident, with a one-pixel lift on hover.
- **Shape:** full pill (9999px), 36px high from 640px, 44px on phones, 14px horizontal padding, 14px text.
- **Primary:** Volt fill, Volt Ink text at 700, volt glow underneath.
- **Hover / Focus:** fill shifts to Volt Light, glow deepens, the button rises 1px over 200ms; pressing settles it and scales to 0.98. Focus is a 2px volt outline at 3px offset.
- **Ghost:** white at 4% fill, 12% white border, Zinc 300 text at 500; hover raises fill to 8%, border to 20% and text to white.
- **Disabled:** primary drops to a 7% white fill with Zinc 500 text and no glow; ghost fades to 45%.
- **Icon button:** the ghost recipe as a 36px circle (44px on phones).

### Chips and badges
- **Risk badge:** pill, tint at 15% with 20% border, full tint text at 600, 12px, with a leading dot.
- **Source tag:** pill at white 10% with Zinc 300 text; fallback sources switch to amber at 10%. Every AI or derived number carries one.
- **Segmented control:** pill track at white 3% with a 10% border; the pressed segment fills white 10% with white text.

### Cards / Containers
- **Corner Style:** 16px.
- **Background:** Graphite; floating containers use Graphite Raised.
- **Shadow Strategy:** none at rest (see Elevation).
- **Border:** 8% white hairline; the heading row is divided from the body by a 7% hairline and is at least 58px tall.
- **Internal Padding:** 16px, 20px from 640px.
- **Stat tile:** a card with a tracked-capital label, a 900-weight figure and a small Zinc 500 detail line; a live figure adds a pinging volt dot beside its label, the same dot as the landing page and the top bar's events status.

### Inputs / Fields
- **Style:** 12px radius, white 3% fill, 10% white border, white text, Zinc 500 placeholder, volt caret.
- **Focus:** border turns volt at 70% and fill rises to 5%; the border is the only focus ring.

### Tables
Full-width, separated rows: a 2% white header band with Zinc 500 tracked capitals at 11px, 14px cells with 14px vertical padding, 6% hairlines between rows, a 2.5% white wash on hover and 4% when a row holds focus. Customer names link in volt.

### Navigation
- **Rail:** Rail Coal with a faint volt wash, a brand row (shield mark plus AURUS wordmark at 800) over a hairline, then groups titled in Zinc 600 tracked capitals.
- **Links:** 38px pills (44px on phones) with a 17px line icon at 80% opacity, Zinc 400 text at 500; hover fills white 6% and turns text white.
- **Active:** solid volt pill, Volt Ink text at 600, volt nav glow.
- **Mobile:** the same groups in a sheet under the top bar, opened by a menu icon button.

### The Horizon (signature)
A 1px line along the bottom edge of the top bar: transparent at both ends, volt at 55% through the middle, Horizon Highlight at centre, with a blurred volt glow (45%) beneath its middle 56%. When a live event arrives a short bright highlight sweeps left to right once over 1.1s on `cubic-bezier(0.16, 1, 0.3, 1)` (at most once a second) and the glow swells. While events are disconnected the line drops to 15% and the glow disappears. It is the console's only ambient motion.

### Ask Aurus
The assistant is summoned by a volt pill in the top bar (shield mark plus "Ask Aurus" at 800) or, on phones, a 56px volt launcher in the bottom-right corner. Its panel drops from under the top bar: 420px wide, a 24px-radius Graphite Raised container with the Overlay shadow, entering over 260ms with an 8px drop and 0.98 scale. Staff/Customer and language switches are segmented pills; computed answers sit in a volt-tinted 16px tile (volt at 25% border, 6% fill); typing is three bouncing volt dots.

### Tour
Started from a quiet text pill ("Take the 1-minute tour": Zinc 300 at 600, 14px, a 13px volt play icon, hover to white) that lives in the rail footer and at the foot of the phone menu sheet, never floating over content. Only the running tour floats: a 16px Graphite Raised card at 95% with blur and the Float shadow, bottom-left of the content column.

## Do's and Don'ts

### Do:
- **Do** put Volt Ink on every volt fill and keep volt for action, selection and live state only.
- **Do** set page titles and lead figures in Inter 900 with negative tracking (-0.035em titles, -0.03em figures) and tabular numerals.
- **Do** build containers as Graphite on Coal with an 8% white hairline and 16px corners; reach for Graphite Raised and a dark Overlay shadow only for things that float.
- **Do** make every control a pill: primary volt, ghost at white 4% with a 12% border.
- **Do** label stats, table columns and nav groups in 11px tracked capitals, and tag every derived or AI figure with its source badge.
- **Do** mark anything live with volt (dot, ping, horizon) and keep secondary actions like the tour start in the rail footer rather than floating them over content.
- **Do** let the horizon be the only ambient motion, and keep every animation inside the reduced-motion override.

### Don't:
- **Don't** return to the grey admin shell with a sky-blue accent or serif headings; the console uses Inter only.
- **Don't** use risk rose, amber, sky or teal for anything that is not a risk level or a source warning.
- **Don't** shadow cards, or use grey, offset or hard-edged drop shadows; coloured glow is volt and lives under volt fills.
- **Don't** place tracked-capital labels above page titles or card headings as eyebrows.
- **Don't** introduce a second accent; the landing page's flame orange and its display and script faces stay on the landing page.
- **Don't** add square or slightly rounded buttons; controls are pills, containers are 12 to 24px rectangles.
