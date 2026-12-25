// The street fronts downtown, one entry for each, pure data: what fronts.js builds. A public file says of a front only
// where it is (address and map id).
//
//   id      the building's map id
//   at      its address
//   walls   [[leftX, leftZ, rightX, rightZ]] as seen from the street, listed left to right; each the whole of a run of
//           the outline, to 0.6 m. A front of two or three walls (a stepped one) is measured along them laid end to
//           end: every share below is of that whole length, and the gap or step between two walls does not count
//   from    'photo' | 'part' | 'record' | 'rule': what it was made from
//   filled  the names of the fields below that no source shows
//   wall    [key of LAYER (rules.js), key of styles/realistic.js fronts], or null: what Realistic gives the building
//   trim    a colour key, or null: cornices, copings, casings, arches
//   face    [layer, colour], if the front is of another material than the rest of the building (`wall`)
//   windows 'dark' and the like: the window type of the rest of the building, where the rule's would look wrong
//   ground  the shop storey, m over the pavement at mid front: where the generated wall ends
//   top     the flat top, m over that pavement: the drawn wall is lowered or screened to it; null keeps the drawn roof line
//   upper   groups of windows, or null for none:
//           { type: 'sash' | 'dark' | 'hall' | 'tall' | 'blank', floor (m between rows), from (the floor line of the first
//             row, m over the pavement: a sash sill is 0.28 floor over it and 0.52 floor high, a dark one 0.24 and 0.56,
//             a hall one 0.22 and 0.62), bay (m from window to window), wide, count (null: as many as fit), at (where the
//             group's middle is, a share of the front's length), rows (null: as many as fit), arch (round heads),
//             awning: { kind: 'flat' | 'dome', colour } over each window, wall: [layer, colour] of the group's own panel }
//           One group with rows null is drawn in the wall itself; otherwise each group is a panel 2 cm proud of it.
//   piers   [n]: a pier stands after the n-th window, counted left to right over all groups
//   pierTrim  true: the piers are in the trim colour, as light strips on the wall
//   cornice 'none' | 'band' | 'deep' | 'bracket' | 'pent' | 'mansard' (a shingle slope 1.5 m down from a flat top)
//   corniceAt  m over the pavement: the cornice stands there, below a flat top
//   back    { count, wide (m) }: the building keeps its height 3 m behind the flat top. That face is carried up to its
//           parapets and given a row of windows
//   flat    true: the scan's roof is left off; the building is a flat block whose parapets end at `top`
//   pediment   { span: [shares], from, peak (m over the pavement), colour, rake (colour key), pilasters: [shares], vents }: one
//           clean triangle over the drawn gable, flat on the rearmost wall of its span, an entablature 1 m high under `from`
//           on each wall, pilasters down to the pavement. A bay forward of the rearmost wall ends at `from`
//   roof    a plain roof instead of the scan's: { top (m over the pavement: the whole building comes down to it), colour,
//           layer, low: [{ s: [from, to], top }] stretches brought lower, gables: [{ ridge: 'across' (a gable faces the
//           street) | 'along', s: [from, to], o: [front, back] (m out), from, eave, peak (heights), windows: [s] }] }: a
//           block from `from` to `eave` under its gable. s and o are metres from the left end and the plane of the first
//           wall, not shares
//   porch   { out (m, 1.2 at most), colour (the roof's), rail (colour key), posts: [shares] }: a porch roof along the
//           whole front on posts against the wall, a rail between them except at the door in the middle
//   stair   { at: [share at its foot, share at its head], rise (m), colour }: an outside stair drawn flat on the wall
//   deck    { at: [shares], y (m over the pavement, 2.7 or more), out (m, 1.2 at most), colour, roof: { y, colour } }: a
//           railed deck; with a roof, a porch: posts under the deck against the wall, posts on it and a roof on those
//   units   the ground floor, left to right: [{ w (share of the length), shop: 'recess' | 'panes' | 'mansard' | 'wall' |
//             'boarded' | 'arches' | 'porch', door: -1 left, 0 middle, 1 right, null none,
//             transom: 'bar' | 'grid' (small panes), bulkhead, band (colour keys or null),
//             awning: null | { kind: 'flat' | 'dome' | 'wrap' | 'pent', colour, stripe (key or null), side (-1 or 1, the
//             end a wrap turns), reach (m along the side wall) },
//             wall: [layer, colour] where this unit differs }]
//           On an arches unit: count (windows in the run, 0 none), wide, sill and head (m over the pavement), flat (square
//           heads), bars (glazing bars, Detailed only). On a wall or arches unit, bulkhead is a stone base 0.9 m high.
//           On a wall unit with a door: wide and high (m) of the door, casing (colour key), plaque (colour key of a stone
//           over it). A door over 2.6 m high has a light over its leaves.
//           A passage through the building that reaches the front is left open: the units are drawn beside it.
//           A unit is one over however many walls it lies on: one door (in the wall its place falls on), one awning run,
//           one band, one porch step (at the door). An end that would fall within 0.3 m of a wall's end moves onto it.
//           Neighbours with the same band share one board; each unit keeps its own awning.
//   An upper group is drawn on the one wall its middle falls on: give a stepped front at least one group to a wall
//   (or one group with rows null, which runs over all of them).
//   extras  'theatre' | 'balcony' (under the first arched group) | 'gable' | 'fins'
//   gable   with the extra: { at, wide (shares of the length), rise (m), eave (m over the pavement: the gable stands there
//           on a false front, not on the drawn top), door: { wide, from, to } in that false front }, all optional
//
// To add a front: write its entry in the list of its street (fronts-data/), nothing else. With no source, use
// ruleFront(id, at, walls, over) (fronts-data/rule.js). A top lowers the roof and side walls 3 m back with the front.
// tests/unit/fronts-data.test.js then checks the walls, the keys, the shares (they sum to 1), the reach over the paving
// and the triangles: at most 900 a front (the theatre 1600), all together 30,000 Detailed and 18,000 Smooth. No two
// entries may share a wall.
import college from './fronts-data/college.js';
import mainNe from './fronts-data/main-ne.js';
import mainSw from './fronts-data/main-sw.js';

export const FRONTS = [...college, ...mainNe, ...mainSw];
