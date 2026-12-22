import { Icon } from '../wizard/icons';
import type { ScoredCourse } from '../../lib/search/sort';
import { qualityOf, type Quality } from '../../lib/search/quality';
import { formatFitWindow } from '../../lib/search/fit-window';
import type { SearchResponse } from '../../app/api/search/search';

/** Icon's own name union isn't exported from components/wizard/icons.tsx,
 * which this results feature doesn't modify; this local alias is just the
 * subset of that union this card actually uses. */
type ConditionIcon = 'sun' | 'cloud' | 'rain';

type Props = {
  row: ScoredCourse;
  /** The search's overall weather status — authoritative over whatever
   * `row.forecast`/`row.fit` happen to hold. In production they agree
   * (a 'beyond-horizon' search always nulls out every row's forecast),
   * but this card never has to trust that: it reads `weather` first. */
  weather: SearchResponse['weather'];
};

/** Quality 0 (rain) through 3 (ideal) to the nearest icon this app has.
 * 1 and 2 share 'cloud' — there's no "partly sunny" glyph — so the
 * distinction this draws is just dry-and-clear vs. any cloud vs. rain. */
const CONDITION_ICON: Record<Quality, ConditionIcon> = { 0: 'rain', 1: 'cloud', 2: 'cloud', 3: 'sun' };

/** The quality of the forecast's warmest hour, as a stand-in for "what
 * kind of day is this" on a card that only has room for one icon. */
function representativeQuality(forecast: NonNullable<ScoredCourse['forecast']>): Quality {
  const peak = forecast.hours.find((h) => h.tempF === forecast.highF) ?? forecast.hours[0];
  return qualityOf(peak);
}

function formatMiles(miles: number): string {
  return miles < 10 ? miles.toFixed(1) : String(Math.round(miles));
}

export function CourseCard({ row, weather }: Props) {
  const forecast = weather === 'ok' ? row.forecast : null;
  const teeSheetOk = row.course.platform !== 'none';

  const weatherUnknownLabel = weather === 'unavailable' ? 'Weather unavailable' : 'Weather not yet known';
  const fitUnknownLabel = weather === 'unavailable' ? 'Weather unavailable' : 'Not yet known';

  return (
    <article className="ccard">
      <div className="crow1">
        <span className="cnm">
          <a href={`/course/${row.course.id}`}>{row.course.name}</a>
        </span>
        <span className="cmi">{formatMiles(row.miles)} mi</span>
      </div>
      <div className="ctags">
        <span className={`tag${forecast ? ' ok' : ''}`}>
          {forecast ? (
            <>
              <Icon name={CONDITION_ICON[representativeQuality(forecast)]} size={15} />
              {Math.round(forecast.highF)}°
            </>
          ) : (
            weatherUnknownLabel
          )}
        </span>
        <span className="tag">{forecast ? formatFitWindow(row.fit) : fitUnknownLabel}</span>
        <span className={`tag${teeSheetOk ? ' ok' : ' none'}`}>
          {teeSheetOk ? 'Tee times' : 'No tee sheet'}
        </span>
      </div>
    </article>
  );
}
