---
name: Vita Stay
description: Navy night desk with one cream form slab, shared by the operator desk and the public listing.
colors:
  navy: "#0B1D3A"
  elevated: "#132B52"
  cream: "#F7F2E2"
  parrot: "#77D626"
  parrot-hover: "#5CB816"
  green-text: "#2E7D1B"
  ink: "#0F172A"
  border-on-dark: "rgba(247, 242, 226, 0.12)"
  border-on-light: "rgba(11, 29, 58, 0.12)"
typography:
  display:
    fontFamily: '"Syne", sans-serif'
    fontSize: "5rem"
    fontWeight: 800
    lineHeight: 0.92
    letterSpacing: "-0.03em"
  headline:
    fontFamily: '"Syne", "DM Sans", sans-serif'
    fontSize: "1.75rem"
    fontWeight: 700
    letterSpacing: "-0.03em"
  title:
    fontFamily: '"Syne", "DM Sans", sans-serif'
    fontSize: "1.05rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.03em"
  body:
    fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  supporting:
    fontFamily: '"DM Sans", sans-serif'
    fontSize: "0.9rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    fontSize: "0.875rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.01em"
rounded:
  control-sm: "8px"
  control: "10px"
  surface: "16px"
  nav: "18px"
  field: "24px"
  slab: "36px"
spacing:
  "1": "8px"
  "2": "16px"
  "3": "24px"
  "4": "32px"
  "5": "48px"
components:
  button-primary:
    backgroundColor: "{colors.parrot}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "8px 18px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.parrot-hover}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
  button-primary-large:
    backgroundColor: "{colors.parrot}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "12px 22px"
    height: "48px"
  button-outlined:
    backgroundColor: "{colors.cream}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "8px 18px"
    height: "40px"
  button-text:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    padding: "8px 18px"
    height: "40px"
  input-field:
    backgroundColor: "{colors.cream}"
    textColor: "{colors.ink}"
    typography: "{typography.supporting}"
    rounded: "{rounded.field}"
  card:
    backgroundColor: "{colors.cream}"
    textColor: "{colors.ink}"
    rounded: "{rounded.surface}"
  nav-item-active:
    backgroundColor: "{colors.parrot}"
    textColor: "{colors.ink}"
    rounded: "{rounded.nav}"
    padding: "3.2px 8px"
    height: "34px"
  form-slab:
    backgroundColor: "{colors.cream}"
    textColor: "{colors.ink}"
    rounded: "{rounded.slab}"
    padding: "36px"
    width: "420px"
---

# Design System: Vita Stay

## Overview

**Creative North Star: "The Navy Night Desk"**

Vita Stay is a night desk. The field is night navy. Work sits on cream. One parrot green is reserved for the thing a person can press, the place they are, the progress of a task, and the keyboard focus ring. Operators and seekers share this system: the dashboard, the public listing, and sign-in use the same colors and the same jobs for those colors.

Sign-in is the desk seen head-on. From the large breakpoint it is two columns, brand on the night field and one cream form slab beside it. Below that breakpoint the columns stack. The operator shell keeps night navy in the bar and the drawer, and cream in the main area. Public listing pages are cream under a night navy bar. The operator shell can switch to a dark main; sign-in and the public listing stay on the light theme.

Chrome is flat and dense. Corners are short on controls and softer on the form slab. Buttons are sentence case and heavy. Press feedback is a one-pixel lift, then a small press-in.

**Key Characteristics:**

- Night navy canvas, elevated navy panels, cream work surfaces
- Parrot for primary actions, active navigation, progress, and focus, with ink text on the button
- Accessible green for green text, links, and checked controls on cream
- Cream text on night navy and elevated navy
- Spacing on an 8px grid
- A 2px parrot focus ring with a 2px offset

## Colors

Night navy, cream, and one green. The green has two jobs, and they do not share a hex.

### Primary

- **Parrot** (`colors.parrot`): Fill for primary buttons, the active dashboard nav item, tab and progress indicators, and the focus outline. Hover darkens to **Parrot Press** (`colors.parrot-hover`). Text on this fill is ink.
- **Accessible Green** (`colors.green-text`): Green text, links, and checked checkboxes, radios, and switches on cream. Focused field labels on light surfaces use this green.

### Neutral

- **Night Navy** (`colors.navy`): Canvas, app bars, the auth brand column, and hero chrome. In the theme palette this is `primary.main`; the primary button fill is still parrot, because the button override assigns that job.
- **Elevated Navy** (`colors.elevated`): Drawers, dark cards, and the small plaque on the auth brand column. One step lighter than the canvas.
- **Desk Cream** (`colors.cream`): Forms, dialogs, the dashboard main, public pages, and text on night navy. Body default on a light page is cream with ink text.
- **Ink** (`colors.ink`): Text on cream, text on parrot, and the fill of contained error, warning, and success-adjacent destructive buttons that the theme maps to ink with cream text.
- **Cream Hairline** (`colors.border-on-dark`): Border on night navy and elevated navy (app bars, drawers, dark paper).
- **Navy Hairline** (`colors.border-on-light`): Border on cream paper, cards, and outlined controls. About 12% night navy.

The previous teal accent is gone. Tokens still named teal are aliases: fills and indicators point at parrot, and text on cream points at accessible green.

### Named Rules

**The Parrot Job Rule.** Parrot is the action, the active item, the progress bar, and the focus ring. It is not body text on cream.

**The Ink on Parrot Rule.** Primary buttons and the active nav item use ink text. Cream is the text color on navy, not on parrot.

**The Accessible Green Rule.** Any green that is read as text or as a link on cream is accessible green.

## Typography

**Display Font:** Syne (with sans-serif)
**Body Font:** Inter (with system sans-serif)
**Supporting Font:** DM Sans (with sans-serif)

**Character:** Syne is the name and the title. DM Sans is the sentence on auth. Inter is the operator UI, including buttons, tables, and nav labels. The three faces are loaded together. Buttons do not go uppercase.

### Hierarchy

- **Display** (Syne, weight 800, line-height 0.92, tracking tight): The auth wordmark. 3rem below 600px, 4rem from 600px, 5rem from 1200px. The second line is parrot.
- **Headline** (Syne, weight 700, 1.75rem, tracking tight): Form titles such as Sign In, in ink on the cream slab.
- **Title** (Syne, weight 700, 1.05rem, line-height 1, tracking tight): The wordmark beside the logo mark in the bars. At a mark shorter than 36px the size is 0.95rem.
- **Body** (Inter, weight 400, 1rem, line-height 1.5): Dashboard and public UI text. Headings in the theme keep Inter and tighten tracking slightly (h1–h2 weight 700 at -0.02em, h3–h6 weight 600).
- **Supporting** (DM Sans, weight 400, 0.9rem, line-height 1.5): The sentence under a form title. The auth brand tagline is the same face, italic, at 1.05rem / 1.15rem / 1.3rem and line-height 1.65.
- **Label** (Inter, weight 700, 0.875rem, line-height 1.2, tracking 0.01em): Buttons, sentence case. Small buttons are 0.8125rem; large buttons are 0.95rem. Dashboard nav labels are 0.8125rem, weight 400 at rest and 600 when active.

### Named Rules

**The Three Faces Rule.** Syne names and titles. DM Sans speaks on auth. Inter runs the app. Buttons stay sentence case at weight 700.

## Layout

The spacing unit is 8px. The scale in use is 8, 16, 24, 32, and 48. Theme spacing follows that unit, so layout padding lands on the grid.

Sign-in is a full-viewport grid. Below 1200px it is one column. From 1200px the columns are `minmax(0, 1.1fr)` and `minmax(0, 0.9fr)`. The form slab is at most 420px wide, centered in the second column. Page padding around it is 20px on the smallest screens, 32px from 600px, and 48px from 1200px.

The operator shell is a row. The drawer is persistent from 900px: 56px collapsed, and 148–188px expanded, sized from the longest label. Below 900px the drawer is temporary. The top bar is 52px tall and fixed. The main area is cream, with 12px padding below 600px and 16px from 600px, offset by the bar.

Public listing pages use a sticky night navy bar at 64px and a cream page. Content is capped at 1280px except search and listing routes, which run full width. The footer is a cream band with a navy hairline.

## Elevation & Depth

Depth on the night field is a tone step, not a drop shadow. The canvas is night navy. Panels that sit on it are elevated navy with a cream hairline. App bars are flat: no shadow, hairline along the bottom. A fixed atmosphere layer behind auth is flat night navy. It does not scroll, animate, or carry a grid or radial wash.

Cream surfaces that lift off the desk use a soft shadow. Cards on a light page use a short contact shadow plus a wider navy wash. The auth form slab uses one navy wash, `0 8px 24px`, because it is the one object on the night field. Dialogs are cream with ink text and the paper radius.

Pressable controls lift 1px on a fine pointer and press in on active (`translateY(1px) scale(0.97)`), over 160ms with a quick ease-out. Color changes run about 180ms. `prefers-reduced-motion` collapses animation and transition duration.

### Shadow Vocabulary

- **Card, light** (`0 1px 2px rgba(11, 29, 58, 0.04), 0 8px 20px rgba(11, 29, 58, 0.06)`): Cream cards on a light page.
- **Card, dark** (`0 1px 2px rgba(0, 0, 0, 0.24), 0 8px 20px rgba(11, 29, 58, 0.28)`): Cards on the night field.
- **Form slab** (`inset 0 1px 0 rgba(255, 255, 255, 0.6), 0 32px 64px rgba(0, 0, 0, 0.28), 0 8px 24px rgba(11, 29, 58, 0.2)`): The auth form slab only.
- **Field focus** (`0 0 0 3px rgba(119, 214, 38, 0.28)`): The glow on a focused auth field, with a 1.5px parrot border. The global focus treatment remains the 2px outline.

### Named Rules

**The Flat Chrome Rule.** Bars do not float. On navy, depth is elevated navy plus the cream hairline. Shadows belong to cream surfaces that sit above the desk.

**The Focus Ring Rule.** Keyboard focus is a 2px parrot outline, offset 2px, including buttons and links.

## Shapes

The theme’s radius multiplier is 12px, so a spacing-style radius of 1 renders at 12px, 1.5 at 18px, 2 at 24px, and 3 at 36px. Component overrides that set pixels directly do not use that multiplier.

Controls are gently rounded: buttons 10px, small buttons and chips 8px, theme inputs 10px. Auth fields use 24px. Operator nav items use 18px. Cards, paper, and dialogs use 16px. The auth form slab uses 36px. The drawer is square. The logo mark in the bar is an 8px cream tile.

Borders are 1px hairlines. Outlined buttons on cream use a slightly stronger navy edge, about 18–22% night navy, and hover toward 28%.

### Named Rules

**The Short Corner Rule.** Controls stay in the 8–10px range. Cards stay at 16px. The 36px slab is the auth form, not the default card.

## Components

### Buttons

Sentence case, weight 700, no elevation, no ripple. Radius 10px. Medium padding 8px 18px, height 40px. Large, as on Sign In, is 12px 22px and 48px tall at 0.95rem. Small is 5px 14px, 32px tall, 8px radius.

- **Primary:** Parrot fill, ink text, no border. Hover and the primary FAB hover use Parrot Press and keep ink text. Focus uses the parrot ring.
- **Outlined:** Cream fill, ink text, 1px navy hairline (about 18% night navy). Hover stays cream and darkens the border.
- **Text:** Transparent, ink text. Hover lays down about 6% night navy. No shadow.
- **On the night bar:** Inherit/contained actions that must read as a light button use the cream fill, ink text, and a 1px navy edge.

### Cards / Containers

- **Corner style:** 16px for paper, cards, and dialogs. The auth slab is 36px.
- **Background:** Cream on light, elevated navy on dark. Dialogs stay cream with ink text in both contexts.
- **Shadow strategy:** See Elevation. App bars stay flat.
- **Border:** Navy hairline on cream, cream hairline on navy.
- **Internal padding:** The auth slab is 28px below 600px and 36px from 600px. Dialog actions use 16px 24px with an 8px gap.

### Inputs / Fields

Auth fields are outlined, 24px radius, fill about 2% night navy, 1px navy hairline. Hover shifts the fill slightly and the border toward 28% navy. Focus turns the fill cream, the border 1.5px parrot, the label accessible green, and adds the 3px parrot glow. Theme inputs that do not use the auth field style still focus to a parrot border, with the label parrot on dark surfaces and accessible green on light. Placeholders on the auth field are ink. Checked boxes and switches on cream are accessible green; on dark they are parrot.

### Navigation

The operator drawer is elevated navy, cream text, cream hairline on the right edge. Section groups stack with 8px of side padding. An item is 34px tall, 18px radius, label 0.8125rem. Rest color is cream. Hover is about 8% cream. The active item is a parrot fill with ink text and ink icon, and hover darkens to Parrot Press. Collapsed width shows the icon only, with the label in a tooltip.

The public bar is night navy, 64px, cream text, cream hairline. The current area takes a 12% white wash. Sign in is a parrot contained button. Find a PG is a text button, hidden below 600px in favor of an icon button.

### Auth form slab

One cream slab, max 420px, 36px radius, ink text, the form-slab shadow. It holds the headline, the supporting sentence, the fields, and a full-width large primary button. The brand column beside it is night navy, centered, with the icon crop, the Syne wordmark, and the DM Sans tagline. Field focus is a 2px parrot outline, 2px offset.

## Do's and Don'ts

### Do:

- **Do** paint chrome, heroes, and the auth brand column night navy, and paint forms, dialogs, the dashboard main, and public pages desk cream.
- **Do** use parrot for primary actions, active navigation, progress, and the focus ring, with ink text on parrot.
- **Do** use accessible green for green text, links, and checked controls on cream.
- **Do** space layout on 8, 16, 24, 32, and 48.
- **Do** keep the 2px parrot focus ring with a 2px offset.
- **Do** keep buttons in sentence case.

### Don't:

- **Don't** put cream or white text on parrot buttons or on the active nav item.
- **Don't** use parrot as text on cream.
- **Don't** add a separate teal accent. Teal-named tokens alias parrot for fills and accessible green for text on cream.
- **Don't** put a drop shadow on the app bar.
- **Don't** use the 36px slab radius on ordinary cards.
