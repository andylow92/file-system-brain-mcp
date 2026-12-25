# Product

## Register

product

## Users

Developers and AI-agent operators who keep a local markdown vault (notes, skill
playbooks, feedback lessons) and want a GitHub-style file tree plus agent
tooling (MCP) over it. They work at a desk, often in low ambient light, for
long sessions — reading, writing, and reviewing agent-proposed edits. Primary
task on screen: read or edit a note. Secondary: see what agents changed and
approve it.

## Product Purpose

A local-first markdown workspace (a "shared brain") that humans and agents both
read and write, with every agent change legible and human-approved. Success =
the UI disappears: a calm reading/writing surface, obvious review affordances,
nothing competing with the prose.

## Brand Personality

Calm, precise, editorial. A native Mac citizen — graphite window chrome, a
translucent sidebar, and an ink-blue accent. Serif headings keep the editorial
voice. The strongest fill belongs to the primary action, not the file tree.

## Anti-references

- Generic dark dev-tool: flat black planes, neon accents, glow stacks.
- The 2026 "AI cream" light theme (warm beige wash).
- SaaS dashboard chrome: card grids, hero metrics, gradient text, eyebrow
  labels on every panel.
- Palette drift: any hue outside the graphite ramp, ink-blue accent, the
  declared semantic set, and the declared viewer-tab accent set (Design
  Principle 2) is a bug, not variety.

## Design Principles

1. Prose first — typography carries the product; chrome recedes.
2. One accent, spent deliberately — use blue for primary actions, links, focus
   and selection. Selected files and search results share a tint and a narrow
   leading edge. Keep counts neutral. The one declared
   exception is the **viewer-tab accent set**: a restrained, application-owned hue
   per viewer tab (`--color-tab-preview` / `-source` / `-split` / `-edit` /
   `-activity` / `-review` / `-graph`; Preview reuses ink blue, Activity the
   success green), spent only on the active tab's indicator bar — never label
   text, surfaces, or anything else — and always paired with non-colour cues (the
   bar itself, a heavier label, `aria-selected`). Each holds ≥ 3:1 against the
   tab bar in both themes. Document content can never set them: an HTML
   document's own design stays inside its isolated preview.
3. Elevation by light, not lines — layers separate via surface lightness;
   borders stay whisper-quiet.
4. Every color comes from the token ramp — no ad-hoc hex values.
5. Motion is felt, not seen — fast exponential easings; never decorative.

## Accessibility & Inclusion

WCAG AA: body and placeholder text ≥ 4.5:1, large text ≥ 3:1, against their
actual background; non-text state indicators (the active-tab bar) ≥ 3:1. Colour
is never the only cue. Visible focus rings on every interactive element.
`prefers-reduced-motion` honored everywhere. Dark-first; the light theme is
held to the same contrast standard.
