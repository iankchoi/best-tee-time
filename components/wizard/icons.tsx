/**
 * The wizard's icon set, ported from the symbol definitions in
 * docs/mockups/tee-flow.html. Render <IconSprite /> once per page and
 * reference a glyph with <Icon name="pin" />.
 */
export function IconSprite() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <symbol id="i-pin" viewBox="0 0 24 24">
        <path
          d="M12 22s7-7.1 7-12a7 7 0 1 0-14 0c0 4.9 7 12 7 12z"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="10" r="2.6" fill="currentColor" />
      </symbol>
      <symbol id="i-back" viewBox="0 0 24 24">
        <path
          d="M15 5l-7 7 7 7"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </symbol>
      <symbol id="i-home" viewBox="0 0 24 24">
        <path
          d="M4 10.4 12 3.6l8 6.8V20a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </symbol>
      <symbol id="i-cal" viewBox="0 0 24 24">
        <rect x="3" y="5" width="18" height="16" rx="3" fill="none" stroke="currentColor" strokeWidth="2.2" />
        <path d="M3 10h18M8 2.6v4M16 2.6v4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </symbol>
      <symbol id="i-sun" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="4.6" fill="currentColor" />
        <g stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
          <path d="M12 1.8v2.6M12 19.6v2.6M1.8 12h2.6M19.6 12h2.6M4.8 4.8l1.9 1.9M17.3 17.3l1.9 1.9M19.2 4.8l-1.9 1.9M6.7 17.3l-1.9 1.9" />
        </g>
      </symbol>
      <symbol id="i-cloud" viewBox="0 0 24 24">
        <path
          d="M6.6 19.5a4.6 4.6 0 0 1 .3-9.2 6.3 6.3 0 0 1 11.9 1.2 4 4 0 0 1-.8 8z"
          fill="currentColor"
        />
      </symbol>
      <symbol id="i-rain" viewBox="0 0 24 24">
        <path
          d="M6.6 15.4a4.4 4.4 0 0 1 .3-8.8 6 6 0 0 1 11.3 1.1 3.8 3.8 0 0 1-.7 7.7z"
          fill="currentColor"
        />
        <g stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
          <path d="M8 18l-1 3.2M12.4 18l-1 3.2M16.8 18l-1 3.2" />
        </g>
      </symbol>
      <symbol id="i-people" viewBox="0 0 24 24">
        <circle cx="9" cy="8" r="3.6" fill="currentColor" />
        <path d="M2.6 20.5a6.4 6.4 0 0 1 12.8 0z" fill="currentColor" />
        <circle cx="17.4" cy="9" r="2.8" fill="currentColor" opacity=".55" />
        <path d="M14.6 20.5a5 5 0 0 1 8.8-3.2v3.2z" fill="currentColor" opacity=".55" />
      </symbol>
      <symbol id="i-temp" viewBox="0 0 24 24">
        <path
          d="M14 13.6V5a2 2 0 1 0-4 0v8.6a4.5 4.5 0 1 0 4 0z"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
        />
        <circle cx="12" cy="17.6" r="2.2" fill="currentColor" />
      </symbol>
      <symbol id="i-dusk" viewBox="0 0 24 24">
        <circle cx="12" cy="14" r="4.2" fill="currentColor" />
        <g stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
          <path d="M12 4.6v2.4M4.4 14H2M22 14h-2.4M5.6 7.6l1.7 1.7M18.4 7.6l-1.7 1.7" />
        </g>
        <path d="M2.4 20.4h19.2" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </symbol>
      <symbol id="i-check" viewBox="0 0 24 24">
        <path
          d="M4.5 12.8l5 5 10-10.6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </symbol>
    </svg>
  );
}

type IconName =
  | 'pin' | 'back' | 'home' | 'cal' | 'sun' | 'cloud' | 'rain' | 'people'
  | 'temp' | 'dusk' | 'check';

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} aria-hidden="true">
      <use href={`#i-${name}`} />
    </svg>
  );
}

/**
 * The way back to the rounds screen, which is the app's front door.
 * Sits at the right-hand end of every topbar: without it the only way
 * out of the wizard, the results or a course page is the browser's own
 * back button.
 *
 * Shares `.back`'s shape so the two ends of the topbar match, and
 * `.homelink` pushes it to the right.
 */
export function HomeLink() {
  // A plain anchor, not next/link: this renders directly in tests with no
  // App Router context, the same reason SearchWizard's finish() uses
  // window.location.assign.
  return (
    /* eslint-disable-next-line @next/next/no-html-link-for-pages */
    <a className="back homelink" href="/" aria-label="Home">
      <Icon name="home" size={22} />
    </a>
  );
}
