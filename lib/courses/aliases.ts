/**
 * Ids this directory used to use, and what they are called now.
 *
 * When the directory was ingested from OpenGolfAPI, nine hand-seeded
 * courses came back under different names — "The Captain's Golf Course"
 * is two records now, "Juniper Hill Golf Course" is three. A round
 * booked before that points at the old id and nothing enforces the
 * reference, so without this map the round simply stops appearing: the
 * home screen filters out rounds whose course it cannot find, and the
 * watcher skips them. No error, no warning.
 *
 * Where a facility was split, the alias points at the course a golfer
 * booking "the" course would most likely have meant.
 */
export const COURSE_ID_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  'franklin-park-devine-golf-course': 'william-j-devine-franklin-park-golf-course',
  'ponkapoag-golf-club': 'ponkapoag-golf-course',
  'gannon-municipal-golf-course': 'larry-gannon-municipal-golf-course',
  'far-corner-golf-course': 'far-corner-golf-hawk-fox-course',
  'green-hill-golf-course': 'green-hill-golf-club',
  'juniper-hill-golf-course': 'lakeside-at-juniper-hill-golf-course',
  'the-captains-golf-course': 'captains-golf-course-port',
  'falmouth-country-club': 'falmouth-country-club-eighteen-hole-course',
});
