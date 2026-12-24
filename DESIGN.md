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

<!-- impeccable:design-map -->
Name: Vita Stay
Colors: primary: parrot #77D626; neutral: navy #0B1D3A; primary: parrot-hover #5CB816; primary: green-text #2E7D1B; neutral: elevated #132B52; neutral: cream #F7F2E2; neutral: ink #0F172A (+2 more in the sidecar)
Fonts: Syne (display, headline, title); Inter (body, label); DM Sans (supporting)
Spacing: 1 8px, 2 16px, 3 24px, 4 32px, 5 48px
Radius: control-sm 8px, control 10px, surface 16px, nav 18px, field 24px, slab 36px
North Star: "The Navy Night Desk"
Rules:
- The Parrot Job Rule. Parrot is the action, the active item, the progress bar, and the focus ring.
- The Ink on Parrot Rule. Primary buttons and the active nav item use ink text.
- The Accessible Green Rule. Any green that is read as text or as a link on cream is accessible green.
- The Three Faces Rule. Syne names and titles.
- The Flat Chrome Rule. Bars do not float.
- The Focus Ring Rule. Keyboard focus is a 2px parrot outline, offset 2px, including buttons and links.
- The Short Corner Rule. Controls stay in the 8–10px range.
Elevation:
- Card, light: 0 1px 2px rgba(11, 29, 58, 0.04), 0 8px 20px rgba(11, 29, 58, 0.06)
- Card, dark: 0 1px 2px rgba(0, 0, 0, 0.24), 0 8px 20px rgba(11, 29, 58, 0.28)
- Form slab: inset 0 1px 0 rgba(255, 255, 255, 0.6), 0 32px 64px rgba(0, 0, 0, 0.28), 0 8px 24px rgba(11, 29, 58, 0.2)
- Field focus: 0 0 0 3px rgba(119, 214, 38, 0.28)
Don't:
- Don't put cream or white text on parrot buttons or on the active nav item.
- Don't use parrot as text on cream.
- Don't add a separate teal accent.
- Don't put a drop shadow on the app bar.
- Don't use the 36px slab radius on ordinary cards.
Do:
- Do paint chrome, heroes, and the auth brand column night navy, and paint forms, dialogs, the dashboard main, and public pages desk cream.
- Do use parrot for primary actions, active navigation, progress, and the focus ring, with ink text on parrot.
- Do use accessible green for green text, links, and checked controls on cream.
- Do space layout on 8, 16, 24, 32, and 48.
- Do keep the 2px parrot focus ring with a 2px offset.
- Do keep buttons in sentence case.
Full: .impeccable/design-full.md (read a section when you need its detail)
