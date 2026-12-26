import type { RefObject } from 'react';
import type { Quality } from '../../lib/search/quality';
import { Icon } from './icons';
import { TEMP_OPTIONS } from './prefs';

const CONDITIONS: { value: Quality; icon: 'sun' | 'cloud' | 'rain'; title: string; subtitle: string }[] = [
  { value: 3, icon: 'sun', title: 'Sunny and dry', subtitle: 'Clear or close to it' },
  { value: 1, icon: 'cloud', title: 'Dry is enough', subtitle: 'Cloud does not bother me' },
  { value: 0, icon: 'rain', title: 'Anything playable', subtitle: 'I will take what I get' },
];


type Props = {
  minQuality: Quality;
  onQualityChange: (q: Quality) => void;
  minTempF: number;
  onTempChange: (t: number) => void;
  /** Receives focus on arrival at this step; see SearchWizard's step-change effect. */
  headingRef: RefObject<HTMLHeadingElement | null>;
};

/** Step 3: what. Marks tee times rather than hiding courses — a later screen's job, not this one's. */
export function WhatStep({ minQuality, onQualityChange, minTempF, onTempChange, headingRef }: Props) {
  return (
    <>
      <h1 ref={headingRef} tabIndex={-1}>
        What do you want to play in?
      </h1>
      <p className="sub">Courses that can&rsquo;t offer this are hidden, not just marked.</p>
      <div className="opts">
        {CONDITIONS.map((c) => (
          <button
            key={c.value}
            type="button"
            className="opt"
            aria-pressed={c.value === minQuality}
            onClick={() => onQualityChange(c.value)}
          >
            <span className="lead">
              <Icon name={c.icon} size={24} />
            </span>
            <span className="txt">
              {c.title}
              <small>{c.subtitle}</small>
            </span>
          </button>
        ))}
      </div>
      <h2>Warmer than</h2>
      <div className="opts three">
        {TEMP_OPTIONS.map((t) => (
          <button
            key={t.value}
            type="button"
            className="opt center"
            aria-pressed={t.value === minTempF}
            onClick={() => onTempChange(t.value)}
          >
            {t.label}
          </button>
        ))}
      </div>
    </>
  );
}
