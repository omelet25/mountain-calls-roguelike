// passgen.js — seeded generation of the nine-region mountain pass.
// One seed fixes the region path, the single quest, the true clue, gear
// placement and the gates that gear opens. Pure data: no DOM, no rendering.

export const REGION_W = 22;
export const REGION_H = 14;

const REGION_NAMES = [
  'Trailhead Hollow', 'Pine Shelf', 'Scree Steps', 'Icefall Terrace',
  'Ember Chimneys', 'Wind Gallery', 'Rime Balcony', 'Ashen Stair',
  'Summit Shrine',
];

export const GEAR = [
  { id: 'cleats', name: 'Ice Cleats', glyph: 'i', foundIn: 1, gateEdge: 2,
    gateName: 'Icefall Gate', actionName: 'Ice Skate', key: '1',
    actionText: 'slide in facing direction, 3 dmg on hit' },
  { id: 'cloak', name: 'Ember Cloak', glyph: 'c', foundIn: 4, gateEdge: 5,
    gateName: 'Ember Gate', actionName: 'Ember Nova', key: '2',
    actionText: '3 dmg to every adjacent foe' },
  { id: 'rope', name: 'Wind Rope', glyph: 'r', foundIn: 6, gateEdge: 7,
    gateName: 'Chasm Gate', actionName: 'Rope Pull', key: '3',
    actionText: 'drag a foe in line to you, 2 dmg' },
];

export const QUESTS = {
  relic: { id: 'relic', title: 'Recover the Relic',
    goal: 'Take the Sun Relic (&) in the Summit Shrine, then return to Trailhead Hollow.' },
  curse: { id: 'curse', title: 'Break the Curse',
    goal: 'Stand by the Cursed Shrine (O) in the Summit Shrine, press E, then return home.' },
  beast: { id: 'beast', title: 'Drive Out the Beast',
    goal: 'Slay the Pass Beast (B) in the Summit Shrine, then return to Trailhead Hollow.' },
};

// Small deterministic PRNG (splitmix-style) so a seed always builds one pass.
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function next() {
    s = (s + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return ((z ^ (z >>> 15)) >>> 0) / 4294967296;
  };
}

const key = (x, y) => x + ',' + y;
export const DIRS = [
  { name: 'north', dx: 0, dy: -1, glyph: '^' },
  { name: 'south', dx: 0, dy: 1, glyph: 'v' },
  { name: 'west', dx: -1, dy: 0, glyph: '<' },
  { name: 'east', dx: 1, dy: 0, glyph: '>' },
];

// A seeded Hamiltonian path over the 3x3 grid: nine regions, one connected
// route, so every gate on the route truly gates progress.
function regionPath(rng) {
  const cells = [];
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) cells.push({ x, y });
  const shuffled = cells.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const path = [];
  const used = new Set();
  function walk(cell) {
    path.push(cell); used.add(key(cell.x, cell.y));
    if (path.length === 9) return true;
    const nexts = shuffled.filter(c =>
      !used.has(key(c.x, c.y)) &&
      Math.abs(c.x - cell.x) + Math.abs(c.y - cell.y) === 1);
    for (const n of nexts) if (walk(n)) return true;
    path.pop(); used.delete(key(cell.x, cell.y));
    return false;
  }
  for (const start of shuffled) if (walk(start)) break;
  return path;
}

function dirBetween(a, b) {
  return DIRS.find(d => a.x + d.dx === b.x && a.y + d.dy === b.y);
}

// Opening in a region wall for a given compass direction.
function openingFor(dir, rng) {
  const along = 4 + Math.floor(rng() * 6);
  if (dir.name === 'north') return { x: 6 + along, y: 0 };
  if (dir.name === 'south') return { x: 6 + along, y: REGION_H - 1 };
  if (dir.name === 'west') return { x: 0, y: 3 + Math.floor(rng() * 7) };
  return { x: REGION_W - 1, y: 3 + Math.floor(rng() * 7) };
}

const ENEMY_PLAN = [
  [], ['wolf', 'wolf'], ['wolf', 'archer', 'shaman'],
  ['wolf', 'archer'], ['shaman', 'wolf', 'archer'],
  ['archer', 'wolf', 'shaman'], ['wolf', 'wolf', 'archer'],
  ['shaman', 'archer', 'wolf'], ['wolf', 'archer'],
];

function buildRegion(order, cell, rng, questId) {
  const tiles = [];
  for (let y = 0; y < REGION_H; y++) {
    const row = [];
    for (let x = 0; x < REGION_W; x++) {
      const border = x === 0 || y === 0 || x === REGION_W - 1 || y === REGION_H - 1;
      row.push(border ? '#' : '.');
    }
    tiles.push(row);
  }
  // Scattered rock and tactical terrain: high ground, ice, ember beds.
  const terrain = order < 3 ? '~' : order < 6 ? '%' : '~';
  for (let i = 0; i < 26; i++) {
    const x = 1 + Math.floor(rng() * (REGION_W - 2));
    const y = 1 + Math.floor(rng() * (REGION_H - 2));
    const roll = rng();
    tiles[y][x] = roll < 0.42 ? '#' : roll < 0.68 ? '^' : terrain;
  }
  return {
    order, cell, name: REGION_NAMES[order], tiles,
    exits: [], items: [], foes: [], cracked: [],
    questObject: null,
  };
}

function reachable(region, sx, sy) {
  const seen = new Set([key(sx, sy)]);
  const queue = [[sx, sy]];
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const d of DIRS) {
      const nx = x + d.dx, ny = y + d.dy;
      if (nx < 0 || ny < 0 || nx >= REGION_W || ny >= REGION_H) continue;
      if (region.tiles[ny][nx] === '#' || seen.has(key(nx, ny))) continue;
      seen.add(key(nx, ny)); queue.push([nx, ny]);
    }
  }
  return seen;
}

// Keep only floor the entry can reach; everything else becomes rock, so no
// region can soft-lock the route.
function sealUnreachable(region, entry) {
  const seen = reachable(region, entry.x, entry.y);
  for (let y = 1; y < REGION_H - 1; y++)
    for (let x = 1; x < REGION_W - 1; x++)
      if (region.tiles[y][x] !== '#' && !seen.has(key(x, y)))
        region.tiles[y][x] = '#';
  return seen;
}

function farTile(region, seen, from, rng, taken) {
  const options = [...seen]
    .map(s => s.split(',').map(Number))
    .filter(([x, y]) => !taken.has(key(x, y)) &&
      Math.abs(x - from.x) + Math.abs(y - from.y) >= 7);
  if (!options.length) return null;
  const [x, y] = options[Math.floor(rng() * options.length)];
  taken.add(key(x, y));
  return { x, y };
}

export function generatePass(seed) {
  const rng = makeRng(seed * 2654435761);
  const path = regionPath(rng);
  const questIds = ['relic', 'curse', 'beast'];
  const quest = QUESTS[questIds[Math.floor(rng() * 3)]];
  const regions = path.map((cell, order) => buildRegion(order, cell, rng, quest.id));

  // Wire exits along the path; three of them are gear gates.
  for (let order = 0; order < 8; order++) {
    const here = regions[order], there = regions[order + 1];
    const dir = dirBetween(path[order], path[order + 1]);
    const back = DIRS.find(d => d.dx === -dir.dx && d.dy === -dir.dy);
    const gate = GEAR.find(g => g.gateEdge === order) || null;
    const outAt = openingFor(dir, rng);
    const inAt = openingFor(back, rng);
    here.tiles[outAt.y][outAt.x] = '.';
    there.tiles[inAt.y][inAt.x] = '.';
    here.exits.push({ ...outAt, dir, toOrder: order + 1, gate });
    there.exits.push({ ...inAt, dir: back, toOrder: order, gate: null });
  }

  const start = { x: 3, y: Math.floor(REGION_H / 2) };
  regions[0].tiles[start.y][start.x] = '.';

  regions.forEach((region, order) => {
    const entryExit = region.exits.find(e => e.toOrder === order - 1);
    const entry = order === 0 ? start
      : { x: entryExit.x - entryExit.dir.dx, y: entryExit.y - entryExit.dir.dy };
    region.entry = entry;
    // Carve a guaranteed corridor entry -> each exit, then seal the rest.
    for (const exit of region.exits) {
      let x = entry.x, y = entry.y;
      const tx = exit.x - exit.dir.dx, ty = exit.y - exit.dir.dy;
      while (x !== tx) { region.tiles[y][x] = '.'; x += Math.sign(tx - x); }
      while (y !== ty) { region.tiles[y][x] = '.'; y += Math.sign(ty - y); }
      region.tiles[y][x] = '.';
    }
    const seen = sealUnreachable(region, entry);
    const taken = new Set([key(entry.x, entry.y),
      ...region.exits.map(e => key(e.x, e.y))]);

    for (const gear of GEAR) {
      if (gear.foundIn !== order) continue;
      const at = farTile(region, seen, entry, rng, taken);
      if (at) region.items.push({ kind: 'gear', gearId: gear.id, ...at });
    }
    if (order === 0) {
      const at = farTile(region, seen, entry, rng, taken) || { x: 5, y: 3 };
      region.items.push({ kind: 'clue', ...at });
    }
    if (order % 2 === 1) {
      const at = farTile(region, seen, entry, rng, taken);
      if (at) region.items.push({ kind: 'potion', ...at });
    }
    const plan = ENEMY_PLAN[order].slice();
    if (order === 8 && quest.id === 'beast') plan.push('beast');
    for (const kind of plan) {
      const at = farTile(region, seen, entry, rng, taken);
      if (at) region.foes.push({ kind, ...at });
    }
    if (order === 8 && quest.id !== 'beast') {
      const at = farTile(region, seen, entry, rng, taken);
      region.questObject = { kind: quest.id, ...at };
    }
    // Return-journey damage, pre-seeded: cracked tiles plus a fresh foe.
    const floors = [...seen].map(s => s.split(',').map(Number))
      .filter(([x, y]) => region.tiles[y][x] === '.' && !taken.has(key(x, y)));
    for (let i = 0; i < 7 && floors.length; i++) {
      const [x, y] = floors.splice(Math.floor(rng() * floors.length), 1)[0];
      region.cracked.push({ x, y });
    }
    if (order > 0 && order < 8) {
      const at = farTile(region, seen, entry, rng, taken);
      if (at) region.returnFoe = { kind: ['wolf', 'archer', 'shaman'][order % 3], ...at };
    }
  });

  const clue =
    `True clue: ${quest.title} waits in ${REGION_NAMES[8]} (region 9/9). ` +
    GEAR.map(g => `${g.name} (${g.glyph}) lies in ${REGION_NAMES[g.foundIn]} ` +
      `(region ${g.foundIn + 1}/9) and opens the ${g.gateName}.`).join(' ') +
    ' Then return home — the pass will have changed behind you.';

  return { seed, path, regions, quest, clue, start };
}
