import { Icon } from '../wizard/icons';
import type { ScoredCourse } from '../../lib/search/sort';
import { qualityOf, type Quality } from '../../lib/search/quality';
import { formatFitWindow } from '../../lib/search/fit-window';
import type { ResultsPrefs } from './ResultsView';
import { NO_TEMP_FLOOR } from '../wizard/prefs';

/** Icon's own name union isn't exported from components/wizard/icons.tsx,
 * which this results feature doesn't modify; this local alias is just the
 * subset of that union this card actually uses. */
type ConditionIcon = 'sun' | 'cloud' | 'rain';

type Props = {
  row: ScoredCourse;
  /** The day, condition and holes this search asked for. Carried into
   * the course link's query string so /course/[id] can compute "Fits
   * what you asked" against the same day and thresholds this card is
   * showing, and build its tee-time grid for the number of holes
   * actually requested, rather than silently substituting today,
   * generic defaults and 18 holes (see A4 in the fix-wave report).
   * Origin and radius don't affect anything the course page shows, so
   * they aren't carried. */
  prefs: Pick<ResultsPrefs, 'date' | 'minQuality' | 'minTempF' | 'holes' | 'players'>;
  /** Takes this course out of future searches. Absent when the card is
   *  rendered somewhere hiding makes no sense. */
  onHide?: (courseId: string) => void;
};

/** Builds the course link's query string from the search's day,
 * condition thresholds and requested holes — read back by
 * app/course/[id]/page.tsx the same way app/results/page.tsx reads its
 * own query string, with the same per-field DEFAULT_PREFS fallback
 * discipline on that end. `holes` defaults to 18 here (matching
 * DEFAULT_PREFS.holes) on the rare path where it wasn't carried this
 * far — the card's own quality/temp fields have the same kind of
 * fallback already, just applied further upstream. */
function courseHref(courseId: string, prefs: Props['prefs']): string {
  const params = new URLSearchParams({
    date: prefs.date,
    minQuality: String(prefs.minQuality),
    minTempF: String(prefs.minTempF),
    holes: String(prefs.holes ?? 18),
    players: String(prefs.players ?? 4),
  });
  return `/course/${courseId}?${params.toString()}`;
}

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

export function CourseCard({ row, prefs, onHide }: Props) {
  // `row.status` is this course's own forecast-fetch outcome, not the
  // search-wide aggregate — see B5 in the fix-wave report. Trusting the
  // aggregate instead used to mislabel a row whose own fetch genuinely
  // failed ('unavailable') as merely "not yet known" (the horizon-limit
  // wording) whenever other courses in the same search had succeeded.
  const forecast = row.status === 'ok' ? row.forecast : null;
  const teeSheetOk = row.course.platform !== 'none';

  const weatherUnknownLabel = row.status === 'unavailable' ? 'Weather unavailable' : 'Weather not yet known';
  const fitUnknownLabel = row.status === 'unavailable' ? 'Weather unavailable' : 'Not yet known';

  // A course can be warm overall and still fail the search's own
  // temperature floor — the filter marks it rather than hiding it (see
  // B2 / the spec's "a course whose high is 61° but which is 49° at
  // 8am should not vanish from a 55° search"). `cold` only describes
  // the whole-day high; a per-slot version of the same idea lives in
  // CourseView/teeTimes for the hour-by-hour grid.
  // A golfer who chose "Any" temperature has no floor to fall below, so
  // nothing should be marked cold against one.
  const cold =
    forecast !== null && prefs.minTempF > NO_TEMP_FLOOR && forecast.highF < prefs.minTempF;

  return (
    <article className="ccard clickable">
      <div className="crow1">
        <span className="cnm">
          <a href={courseHref(row.course.id, prefs)}>{row.course.name}</a>
        </span>
        <span className="cmi">{formatMiles(row.miles)} mi</span>
      </div>
      <div className="ctags">
        <span className={`tag${forecast && !cold ? ' ok' : ''}`}>
          {forecast ? (
            <>
              <Icon name={CONDITION_ICON[representativeQuality(forecast)]} size={15} />
              {Math.round(forecast.highF)}°
              {cold && ` · under ${prefs.minTempF}°`}
            </>
          ) : (
            weatherUnknownLabel
          )}
        </span>
        <span className="tag">{forecast ? formatFitWindow(row.fit) : fitUnknownLabel}</span>
        <span className={`tag${teeSheetOk ? ' ok' : ' none'}`}>
          {teeSheetOk ? 'Tee times' : 'No tee sheet'}
        </span>
        {onHide && (
          <button
            type="button"
            className="tag"
            aria-label={`Hide ${row.course.name}`}
            onClick={(e) => {
              // The whole card is a link to the course page; hiding is
              // the one thing on it that is not "go there".
              e.preventDefault();
              e.stopPropagation();
              onHide(row.course.id);
            }}
          >
            Hide
          </button>
        )}
      </div>
    </article>
  );
}
