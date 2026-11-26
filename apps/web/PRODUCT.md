# Product

<!-- impeccable:product-schema 1 -->

Full specification: [../../SPEC.md](../../SPEC.md). This file holds the durable product facts that design work must respect.

## Platform

web

## Users

- **Creators (primary, internal):** NGG's learning team (instructional designers) build, test and publish simulations on behalf of NGG's client organisations. Clients do not use the creator workspace during the pilot; they receive participant links and results. Confirmed by the product owner, 2026-11-26.
- **Participants:** employees of NGG's client organisations (for example managers practising a feedback conversation). They use a focused participant workspace, often once or a few times, on desktop, tablet or phone, sometimes inside a facilitated workshop.
- **Facilitators and analysts:** NGG staff who run workshops and review results.

## Product Purpose

A no-code platform for creating, testing, publishing and running AI-powered conversation simulations for workplace learning. A participant practises a difficult conversation with a simulated character and receives structured, evidence-based feedback from an independent evaluator. Success: NGG designers can produce a credible simulation without engineering help, and participants leave with specific, actionable feedback.

## Positioning

The character and the evaluator are separate: the character reacts to how the conversation is conducted, and the feedback is produced independently against a rubric with quoted evidence. Built Hebrew-first for the Israeli market rather than translated.

## Operating Context

- Creators work at desktop workstations, building and iterating on simulations for named client organisations.
- Participants may join from a workshop room, the office or home, on any device.
- The pilot runs at zero additional budget on free tiers, with fictional content only. Demo mode (scripted, deterministic replies) must always be visibly distinguished from real AI output.

## Capabilities and Constraints

- Current capabilities and limits: see ../../docs/PROGRESS.md and ../../docs/KNOWN_LIMITATIONS.md.
- Hebrew-first, native right-to-left; English available. Copy addressed to users is gender-neutral.
- Participants must never see creator controls or hidden simulation instructions.
- Free AI tiers limit concurrency; workshop features must make capacity visible rather than hide it.

## Brand Commitments

- Name: **NGG Simulation Studio**.
- The participant workspace is **NGG-branded only** (no per-client theming during the pilot). Confirmed 2026-11-26.
- Brand colour tokens supplied by the product owner: primary #EC008C, deep plum #241C35, neutral #71717A, surface #F5F5F7, white #FFFFFF.
- Typography: Heebo or Assistant, properly licensed.
- **Logo supplied 2026-11-26** as a raster PNG (`apps/web/brand/`). Use it as supplied, on a dark ground only; a vector master is still requested.

## Evidence on Hand

- Two fictional demo simulations (managerial feedback, customer service) in apps/api/src/demo.
- No real client names, testimonials, metrics or participant data exist. Do not fabricate them; sample data must be fictional and labelled.

## Product Principles

1. Credible practice over spectacle: the conversation and the feedback are the product.
2. Honesty about what is simulated, sampled or not yet built.
3. Participants get focus; creators get control and density.
4. Native Hebrew experience, not a mirrored English one.
5. Zero-cost and privacy constraints are visible product facts, not hidden caveats.

## Accessibility & Inclusion

Target WCAG 2.1 AA, full keyboard operation, and no serious or critical axe-core violations. Gender-neutral Hebrew copy.
