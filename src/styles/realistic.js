// realistic.js: the Realistic look. Ground, sky, light and haze are Classic's own objects; `materials` will hold the
// colours of the walls, roofs and doors.
import classic from './classic.js';

export default { ...classic, id: 'realistic', name: 'Realistic', materials: { stone: '#9b948a', slate: '#4a505a', trim: '#c6bca3', door: '#4a3626' } };
