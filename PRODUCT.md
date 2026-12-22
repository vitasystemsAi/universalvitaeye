# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Hostel operators (owners, supervisors, and staff) run day-to-day PG work: rooms, tenants, rent, visitors, complaints, and staff. Super admins provision hostels and plans. Seekers search listings, save them, and request a bed. Confirmed for this visual system: the whole product, operators and seekers together.

## Product Purpose

Vita Stay is a PG and hostel management ERP that is growing into an online PG and hostel booking platform. Success is an operator finishing daily work and a seeker finding a PG and requesting a bed, on the same product.

## Positioning

One hostel record serves both the operator ERP and the public listing, including categorised photos and a 360° view when a seeker opens a PG to book. Confirmed from the product docs, not a new claim.

## Operating Context

Operators work in the authenticated dashboard (rent, rooms, tenants, notices, attendance, reports). Seekers use public search, listing, booking, and account pages. Auth is JWT with roles `super_admin`, `owner`, `supervisor`, `tenant`, `staff`, and seeker account routes. The shipped stack is React 18, Vite, MUI, and Redux on the frontend, and Express, Sequelize, and MySQL on the backend.

## Capabilities and Constraints

This pass keeps routes, roles, copy, and behavior. It changes the visual system and adds Playwright checks. Do not invent prices, occupancy, testimonials, or customers.

## Brand Commitments

The name is Vita Stay. The user pinned this palette and its jobs: navy `#0B1D3A` for the canvas, navigation, and heroes; elevated navy `#132B52` for sidebars and cards on dark; cream `#F7F2E2` for light panels, modals, and forms; parrot green `#77D626` for primary actions, active navigation, and progress, with hover `#5CB816`; accessible green `#2E7D1B` for green text on cream; cream text on dark surfaces; ink `#0F172A` on cream and on parrot buttons. Focus is a 2px parrot ring with a 2px offset. Spacing stays on an 8px grid. Future landing pages and showcases are code-first; app screens are code-first either way.

## Evidence on Hand

Product docs in `docs/`, especially `docs/README.md` and `docs/01-prd-product-requirements.md`. The running UI is `frontend`. No customer proof assets were supplied for this pass.

## Product Principles

- One visual system for the ERP and the public listing.
- Behavior and wording stay put while color, contrast, and focus change.
- Primary actions are parrot with ink text, never white text on green.
- Green text on cream uses the accessible green, not the button fill.
- Keyboard focus is always visible.

## Accessibility & Inclusion

WCAG 2.1 AA for color contrast and ARIA on the surfaces this pass restyles. Keyboard focus rings are required.
