import type { ReactNode } from 'react';

/**
 * The app's icon set. One grid (16 × 16), one stroke weight, round caps and
 * joins, and `currentColor` throughout, so a glyph always takes its button's
 * ink. Size comes from CSS. Icons are decorative: the button carries the name.
 */
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function IconMenu() {
  return (
    <Icon>
      <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
    </Icon>
  );
}

export function IconSidebar() {
  return (
    <Icon>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" />
      <path d="M6 2.75v10.5" />
    </Icon>
  );
}

export function IconSearch() {
  return (
    <Icon>
      <circle cx="7" cy="7" r="4.25" />
      <path d="m10.25 10.25 3.25 3.25" />
    </Icon>
  );
}

export function IconSettings() {
  return (
    <Icon>
      <path d="M2 5h5.5M11.5 5H14M2 11h2.5M8.5 11H14" />
      <circle cx="9.5" cy="5" r="1.9" />
      <circle cx="6.5" cy="11" r="1.9" />
    </Icon>
  );
}

export function IconShield() {
  return (
    <Icon>
      <path d="M8 1.75 13.25 3.6v3.6c0 3.3-2.2 5.8-5.25 7.05C4.95 13 2.75 10.5 2.75 7.2V3.6z" />
    </Icon>
  );
}

export function IconFile() {
  return (
    <Icon>
      <path d="M9.25 1.75h-4.5a1.5 1.5 0 0 0-1.5 1.5v9.5a1.5 1.5 0 0 0 1.5 1.5h6.5a1.5 1.5 0 0 0 1.5-1.5v-7.5z" />
      <path d="M9.25 1.75v3.5h3.5" />
    </Icon>
  );
}

export function IconNewFile() {
  return (
    <Icon>
      <path d="M9.25 1.75h-4.5a1.5 1.5 0 0 0-1.5 1.5v9.5a1.5 1.5 0 0 0 1.5 1.5h6.5a1.5 1.5 0 0 0 1.5-1.5v-7.5z" />
      <path d="M9.25 1.75v3.5h3.5M8 7.75v3.5M6.25 9.5h3.5" />
    </Icon>
  );
}

export function IconHtml() {
  return (
    <Icon>
      <path d="M5 4.5 1.75 8 5 11.5M11 4.5 14.25 8 11 11.5M9.25 3l-2.5 10" />
    </Icon>
  );
}

const FOLDER =
  'M1.75 4.25a1.5 1.5 0 0 1 1.5-1.5h2.4c.4 0 .78.16 1.06.44l1.06 1.06h4.98a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-9.5a1.5 1.5 0 0 1-1.5-1.5z';

/** Filled, so folders stand out from files in the tree by shape and weight. */
export function IconFolder() {
  return (
    <Icon>
      <path d={FOLDER} fill="currentColor" />
    </Icon>
  );
}

export function IconNewFolder() {
  return (
    <Icon>
      <path d={FOLDER} />
      <path d="M8 7v3.5M6.25 8.75h3.5" />
    </Icon>
  );
}

export function IconRename() {
  return (
    <Icon>
      <path d="M10.75 2.6a1.4 1.4 0 0 1 2 0l.65.65a1.4 1.4 0 0 1 0 2L6 12.65l-3.5.85.85-3.5z" />
      <path d="m9.5 3.85 2.65 2.65" />
    </Icon>
  );
}

export function IconTrash() {
  return (
    <Icon>
      <path d="M2.5 4.25h11M6 4.25V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.25" />
      <path d="m3.75 4.25.6 8.35a1.5 1.5 0 0 0 1.5 1.4h4.3a1.5 1.5 0 0 0 1.5-1.4l.6-8.35M6.75 7.25v3.5M9.25 7.25v3.5" />
    </Icon>
  );
}

/** Points right; the tree rotates it for an expanded folder. */
export function IconChevron() {
  return (
    <Icon>
      <path d="m6.25 4 4 4-4 4" />
    </Icon>
  );
}

export function IconArrowLeft() {
  return (
    <Icon>
      <path d="M13 8H3M7 4 3 8l4 4" />
    </Icon>
  );
}

export function IconCheck() {
  return (
    <Icon>
      <path d="m3.25 8.5 3.25 3.25 6.25-7" />
    </Icon>
  );
}

export function IconClose() {
  return (
    <Icon>
      <path d="m4 4 8 8M12 4l-8 8" />
    </Icon>
  );
}

export function IconAlert() {
  return (
    <Icon>
      <path d="M8 3.5v5.25M8 12h.01" />
    </Icon>
  );
}

export function IconPlus() {
  return (
    <Icon>
      <path d="M8 3.25v9.5M3.25 8h9.5" />
    </Icon>
  );
}

export function IconMinus() {
  return (
    <Icon>
      <path d="M3.25 8h9.5" />
    </Icon>
  );
}

/** Corner brackets: fit the whole graph back in view. */
export function IconFit() {
  return (
    <Icon>
      <path d="M2.5 5.75V4A1.5 1.5 0 0 1 4 2.5h1.75M10.25 2.5H12A1.5 1.5 0 0 1 13.5 4v1.75M13.5 10.25V12a1.5 1.5 0 0 1-1.5 1.5h-1.75M5.75 13.5H4A1.5 1.5 0 0 1 2.5 12v-1.75" />
    </Icon>
  );
}

export function IconInlineCode() {
  return (
    <Icon>
      <path d="M5.25 4.5 1.75 8l3.5 3.5M10.75 4.5l3.5 3.5-3.5 3.5" />
    </Icon>
  );
}

export function IconCodeBlock() {
  return (
    <Icon>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" />
      <path d="M6.5 6 4.5 8l2 2M9.5 6l2 2-2 2" />
    </Icon>
  );
}

export function IconList() {
  return (
    <Icon>
      <path d="M6 4.25h7.5M6 8h7.5M6 11.75h7.5M2.75 4.25h.01M2.75 8h.01M2.75 11.75h.01" />
    </Icon>
  );
}

export function IconQuote() {
  return (
    <Icon>
      <path d="M2.75 3.5v9M6 4.75h7.25M6 8h7.25M6 11.25h4.5" />
    </Icon>
  );
}

export function IconLink() {
  return (
    <Icon>
      <path d="M6.75 9.25a2.75 2.75 0 0 0 4 .1l2-2a2.75 2.75 0 0 0-3.9-3.9l-.85.85" />
      <path d="M9.25 6.75a2.75 2.75 0 0 0-4-.1l-2 2a2.75 2.75 0 0 0 3.9 3.9l.85-.85" />
    </Icon>
  );
}

export function IconSparkle() {
  return (
    <Icon>
      <path d="M7 3c.5 3 1.75 4.25 4.75 4.75C8.75 8.25 7.5 9.5 7 12.5 6.5 9.5 5.25 8.25 2.25 7.75 5.25 7.25 6.5 6 7 3zM12.5 2v2.5M11.25 3.25h2.5" />
    </Icon>
  );
}
