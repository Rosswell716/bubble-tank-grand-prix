// config.js — every tunable of Bubble Tank Grand Prix in one place: the world, the track
// layout, the kart roster, the item table, the hazard zones and the palette. Modules read
// numbers from here so play-feel changes stay in one file.

export const CFG = {
  title: 'Bubble Tank Grand Prix',
  subtitle: 'Tropical Fishbowl Grand Prix',
  laps: 3,
  kartCount: 8,

  // The whole game happens inside one glass tank. World units are pixels at zoom 1.
  world: { w: 3600, h: 2600 },
  // Inner glass wall inset: karts clamp against this.
  tank: { x: 130, y: 130, w: 3340, h: 2340, wall: 34 },

  // Centerline control points of the main circuit, in racing order (y grows downward).
  // Start/finish sits on the bottom straight; the lap runs counter-clockwise on screen.
  control: [
    [900, 2170], [1500, 2210], [1850, 2130], [2220, 2200], [2810, 2110],
    [3160, 1690], [3130, 1140], [2760, 800], [2260, 700], [1960, 870],
    [1660, 690], [1150, 790], [830, 1130], [990, 1410], [860, 1690], [760, 1960],
  ],
  // Where the start/finish line sits on the lap (fraction of its arc length).
  finishFrac: 0.155,
  roadHalfWidth: 115, // main track half-width
  shortcutHalfWidth: 52, // the castle passage is narrow on purpose

  // The castle passage shortcut: branches off the left seaweed slalom, threads the old
  // castle gatehouse (between its two keeps, under the overhead arch) and rejoins the
  // bottom straight before turn 1. Saves ~10% of a lap when nailed; algae at the exit
  // punish a sloppy line.
  shortcutControl: [
    [1010, 1165], [1420, 1300], [1655, 1392], [1890, 1420], [2125, 1452], [2330, 1620], [2520, 1900], [2630, 2110],
  ],
  castle: { x: 1890, y: 1410 },

  // Lap-validity sectors (fractions of one lap) — a lap only counts when both are crossed.
  sectors: [0.32, 0.64],

  // Bubble boost strips: capsule zones {x1,y1,x2,y2,r}. Driving over one shoves you along.
  boostStrips: [
    { x1: 2080, y1: 700, x2: 2360, y2: 702, r: 60 }, // top straight
    { x1: 860, y1: 2010, x2: 980, y2: 2085, r: 52 }, // hairpin exit
    { x1: 3050, y1: 1300, x2: 3090, y2: 1560, r: 55 }, // right side descent
  ],

  // Algae oil-slicks: {x, y, r}. Grip drops hard for a moment — no full spin, just a slide.
  slicks: [
    { x: 2870, y: 1930, r: 78 }, // turn 1 exit
    { x: 1995, y: 935, r: 70 }, // top esses
    { x: 945, y: 1615, r: 66 }, // slalom exit
    { x: 2430, y: 1760, r: 60 }, // shortcut exit A
    { x: 2560, y: 1930, r: 60 }, // shortcut exit B
    { x: 1600, y: 2145, r: 58 }, // bottom straight edge
  ],

  // The filter outflow: a current pushing toward the outside of the top-right corner.
  // It sits off the ideal line: hugging the apex skips it, running wide fights it.
  current: { x: 3030, y: 770, w: 300, h: 310, fx: 330, fy: 300 },

  // Pearl pickup spots, as fractions of one lap (the last is on the shortcut itself).
  pearlSpots: [
    { frac: 0.13, lat: 0 }, { frac: 0.26, lat: 0 }, { frac: 0.42, lat: 0 },
    { frac: 0.55, lat: 0 }, { frac: 0.72, lat: 0 }, { frac: 0.93, lat: 0 },
    { frac: -1, lat: 0 }, // frac -1 marks the shortcut pearl (placed at its midpoint)
  ],
  pearlRespawnSec: 7,

  // Arcade kart physics, tuned at a fixed 60 Hz step.
  physics: {
    maxSpeed: 640,
    accel: 640,
    brake: 1050,
    reverseMax: 230,
    offroadMax: 0.55, // fraction of maxSpeed on tank floor sand
    offroadAccel: 0.62,
    sandRoll: 2.3, // extra rolling drag off the track
    steerRate: 2.75, // rad/s at full lock, low speed
    steerFade: 0.32, // high-speed steering reduction
    gripRoad: 9.0, // lateral velocity damping per second
    gripDrift: 2.1,
    gripSlick: 0.85,
    kartRadius: 25,
    hopTime: 0.13,
    driftTiers: [0.85, 1.7, 2.6], // charge seconds for tier 1/2/3
    driftBoost: [
      { time: 0.55, power: 1.22 },
      { time: 0.9, power: 1.34 },
      { time: 1.3, power: 1.48 },
    ],
    spinTime: 0.95, // one full 360°, exactly
    spinRecover: 0.55,
    spinSpeedKeep: 0.42,
    invulnTime: 2.0,
    boostStripAccel: 1500,
    boostStripMax: 1.22,
  },

  // Rubber-banding for AI karts (keeps 8-kart races close without cheating hard).
  rubber: { ahead: 950, behind: 950, slow: 0.93, fast: 1.06 },

  // The roster. The player drives slot 0 from the back of the grid; stats vary a few percent.
  roster: [
    { name: 'Bubbles', color: '#2fb4ff', dark: '#1272c4', accent: '#dff4ff', fish: 'clown', player: true, stats: { accel: 1.0, top: 1.0, handling: 1.0 }, skill: 0.9 },
    { name: 'Coral', color: '#ff6f91', dark: '#c43e66', accent: '#ffe3ea', fish: 'clown', stats: { accel: 1.02, top: 0.99, handling: 0.99 }, skill: 0.93 },
    { name: 'Mango', color: '#ffa726', dark: '#c77a06', accent: '#fff1d9', fish: 'tang', stats: { accel: 0.98, top: 1.03, handling: 0.99 }, skill: 0.9 },
    { name: 'Pearl', color: '#f7f2e8', dark: '#b9ad8f', accent: '#ffffff', fish: 'tang', stats: { accel: 1.0, top: 1.0, handling: 1.02 }, skill: 0.88 },
    { name: 'Kelp', color: '#66bb6a', dark: '#33853c', accent: '#e4f6e5', fish: 'clown', stats: { accel: 0.99, top: 1.0, handling: 1.0 }, skill: 0.86 },
    { name: 'Splash', color: '#26c6da', dark: '#0a8a9c', accent: '#e0f7fa', fish: 'tang', stats: { accel: 1.01, top: 0.98, handling: 1.01 }, skill: 0.84 },
    { name: 'Fuchsia', color: '#ab47bc', dark: '#712781', accent: '#f6e5f9', fish: 'clown', stats: { accel: 0.99, top: 1.01, handling: 0.98 }, skill: 0.81 },
    { name: 'Rusty', color: '#ef5350', dark: '#b02b28', accent: '#fdecea', fish: 'tang', stats: { accel: 1.0, top: 0.99, handling: 1.0 }, skill: 0.79 },
  ],

  // Power pearls and what they roll. Weights shift with race position (comeback bias).
  items: {
    snail: { label: 'Turbo Snail', hint: 'A speedy boost', minPos: 1 },
    shield: { label: 'Bubble Shield', hint: 'Blocks one hit', minPos: 1 },
    mine: { label: 'Puffer Mine', hint: 'Drops a spiny trap', minPos: 1 },
    star: { label: 'Star Toss', hint: 'Flung at the kart ahead', minPos: 3 },
    ally: { label: 'Angelfish Ally', hint: 'Towed along the line', minPos: 6 },
  },
  rouletteSec: 0.9,
  mineLifetime: 25,
  starLifetime: 3.2,
  starSpeed: 880,
  shieldTime: 10,
  allyTime: 2.4,

  palette: {
    pageBg: '#083049',
    waterTop: '#9adcf8',
    waterBottom: '#5fb7e6',
    waterDeep: '#3e97cc',
    trackFill: '#f4e0b5',
    trackFillDark: '#e8cf9c',
    trackEdge: '#c8a066',
    trackCurbA: '#ff5964',
    trackCurbB: '#fff6ec',
    shortcutFill: '#efdca6',
    slick: '#3f7d3a',
    slickLight: '#5c9b53',
    glassEdge: '#cfeffc',
    glassEdgeDark: '#7fc4e4',
    sandPatch: '#ecd9a4',
    hudPanel: 'rgba(8, 28, 52, 0.62)',
    hudText: '#ffffff',
    hudAccent: '#ffd94d',
  },
};

// Item roulette weights by position (1-based). Farther back rolls stronger help.
export function itemWeights(position, total) {
  const t = (position - 1) / Math.max(1, total - 1); // 0 leader, 1 last
  return {
    snail: 2 + t * 5,
    shield: 1.4 + t * 1.2,
    mine: 2.6 - t * 1.8,
    star: 0.6 + t * 3.4,
    ally: t > 0.62 ? 1 + t * 1.6 : 0,
  };
}
