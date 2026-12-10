// tactics.js — ordinary-encounter tactics: enemy intent telegraphs and the
// player's forecast choices. Every foe declares its next action before you
// move; the red tiles are exactly where that action will land, and each
// choice card predicts its result with the same numbers the rules apply.

import { DIRS, GEAR } from './passgen.js';

export const FOE_TYPES = {
  wolf:   { glyph: 'w', name: 'Wolf',        hp: 5,  dmg: 3, note: 'bites the red tile' },
  archer: { glyph: 'a', name: 'Scree Archer', hp: 4, dmg: 2, note: 'shoots along the red line' },
  shaman: { glyph: 's', name: 'Gale Shaman',  hp: 6, dmg: 3, note: 'blasts the red 3x3' },
  beast:  { glyph: 'B', name: 'Pass Beast',   hp: 16, dmg: 5, note: 'smashes and knocks you back' },
};

export const tileKey = (x, y) => x + ',' + y;
export const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export function tileAt(region, x, y) {
  if (y < 0 || y >= region.tiles.length || x < 0 || x >= region.tiles[0].length)
    return '#';
  return region.tiles[y][x];
}

export function foeAt(state, x, y) {
  return state.foes.find(f => f.alive && f.order === state.order &&
    f.x === x && f.y === y) || null;
}

function clearLine(region, a, b) {
  const dx = Math.sign(b.x - a.x), dy = Math.sign(b.y - a.y);
  let x = a.x + dx, y = a.y + dy;
  while (x !== b.x || y !== b.y) {
    if (tileAt(region, x, y) === '#') return false;
    x += dx; y += dy;
  }
  return true;
}

// One step toward (or away from) a target, preferring open floor.
function stepToward(state, foe, target, away) {
  const region = state.pass.regions[state.order];
  let best = null, bestScore = away ? -1 : 1e9;
  for (const d of DIRS) {
    const x = foe.x + d.dx, y = foe.y + d.dy;
    if (tileAt(region, x, y) === '#') continue;
    if (foeAt(state, x, y) || (x === state.px && y === state.py)) continue;
    const dist = Math.abs(x - target.x) + Math.abs(y - target.y);
    if (away ? dist > bestScore : dist < bestScore) {
      bestScore = dist; best = { x, y };
    }
  }
  return best;
}

// Declare what a foe will do after your next action. This is the telegraph
// the player reads; rules.js executes this exact intent, unchanged.
export function declareIntent(state, foe) {
  const region = state.pass.regions[state.order];
  const me = { x: state.px, y: state.py };
  const dist = manhattan(foe, me);
  const type = FOE_TYPES[foe.kind];
  const move = (to, label) => ({ kind: 'move', tiles: to ? [to] : [], dmg: 0,
    label: label || `advances toward you` });
  if (foe.kind === 'wolf' || foe.kind === 'beast') {
    if (dist === 1) return { kind: 'bite', tiles: [me], dmg: type.dmg,
      label: `${foe.kind === 'beast' ? 'SMASHES' : 'bites'} the red tile for ${type.dmg}` };
    return move(stepToward(state, foe, me, false));
  }
  if (foe.kind === 'archer') {
    const aligned = foe.x === me.x || foe.y === me.y;
    if (aligned && dist <= 6 && clearLine(region, foe, me)) {
      const tiles = [];
      const dx = Math.sign(me.x - foe.x), dy = Math.sign(me.y - foe.y);
      for (let i = 1; i <= dist; i++) tiles.push({ x: foe.x + dx * i, y: foe.y + dy * i });
      return { kind: 'shot', tiles, dmg: type.dmg,
        label: `shoots the red line for ${type.dmg} — step off it` };
    }
    if (dist < 3) return move(stepToward(state, foe, me, true), 'falls back to keep range');
    return move(stepToward(state, foe, me, false), 'sidesteps for a clear shot');
  }
  // Gale Shaman alternates: gather the wind, then blast where you stood.
  if (foe.charge && dist <= 5) {
    const tiles = [];
    for (let y = me.y - 1; y <= me.y + 1; y++)
      for (let x = me.x - 1; x <= me.x + 1; x++)
        if (tileAt(region, x, y) !== '#') tiles.push({ x, y });
    return { kind: 'blast', tiles, dmg: type.dmg,
      label: `blasts the red 3x3 for ${type.dmg} — leave the square` };
  }
  if (dist <= 5) return { kind: 'charge', tiles: [{ x: foe.x, y: foe.y }], dmg: 0,
    label: 'gathers the wind (blast next turn)' };
  return move(stepToward(state, foe, me, false));
}

export function declareAllIntents(state) {
  for (const foe of state.foes) {
    if (!foe.alive || foe.order !== state.order) { foe.intent = null; continue; }
    foe.intent = declareIntent(state, foe);
  }
}

// Total telegraphed damage waiting on each tile this turn.
export function dangerMap(state) {
  const danger = new Map();
  for (const foe of state.foes) {
    if (!foe.alive || foe.order !== state.order || !foe.intent) continue;
    if (!foe.intent.dmg) continue;
    for (const t of foe.intent.tiles) {
      const k = tileKey(t.x, t.y);
      danger.set(k, (danger.get(k) || 0) + foe.intent.dmg);
    }
  }
  return danger;
}

export function strikeDamage(state) {
  const region = state.pass.regions[state.order];
  const high = tileAt(region, state.px, state.py) === '^';
  return { dmg: high ? 6 : 5, high };
}

// The choice cards: real options this turn, each with its predicted result.
export function forecastChoices(state) {
  const choices = [];
  const danger = dangerMap(state);
  const here = danger.get(tileKey(state.px, state.py)) || 0;
  const { dmg, high } = strikeDamage(state);
  const region = state.pass.regions[state.order];

  for (const d of DIRS) {
    const foe = foeAt(state, state.px + d.dx, state.py + d.dy);
    if (!foe) continue;
    const type = FOE_TYPES[foe.kind];
    const kills = dmg >= foe.hp;
    choices.push({ key: 'Arrows/WASD', title: `Strike ${type.glyph} ${type.name}`,
      predict: `deal ${dmg}${high ? ' (high ground ^)' : ''} — ` +
        (kills ? 'KILLS it, cancelling its intent' : `leaves it at ${foe.hp - dmg} HP`) +
        `; you then take ${kills ? Math.max(0, here - (foe.intent?.dmg || 0)) : here} telegraphed dmg` });
  }

  let safest = null;
  for (const d of DIRS) {
    const x = state.px + d.dx, y = state.py + d.dy;
    if (tileAt(region, x, y) === '#' || foeAt(state, x, y)) continue;
    const incoming = danger.get(tileKey(x, y)) || 0;
    if (!safest || incoming < safest.incoming) safest = { d, incoming, x, y };
  }
  if (safest) choices.push({ key: 'Arrows/WASD',
    title: safest.incoming === 0
      ? `Move ${safest.d.name} to safety`
      : `Move ${safest.d.name} (least danger)`,
    predict: safest.incoming === 0
      ? `no telegraphed hit lands there (staying costs ${here} HP)`
      : `every step is red: takes ${safest.incoming} dmg (staying costs ${here})` });

  choices.push({ key: 'B', title: 'Brace',
    predict: `halve incoming ${here} -> ${Math.ceil(here / 2)} dmg, regain 2 stamina` });

  for (const gear of GEAR) {
    if (!state.gear.has(gear.id)) continue;
    const cost = gear.id === 'cloak' ? 3 : 2;
    let effect = gear.actionText;
    if (gear.id === 'cloak') {
      const n = state.foes.filter(f => f.alive && f.order === state.order &&
        manhattan(f, { x: state.px, y: state.py }) === 1).length;
      effect = n ? `hit ${n} adjacent foe${n > 1 ? 's' : ''} for 3 each`
                 : 'no adjacent foe — would waste stamina';
    }
    if (gear.id === 'rope') {
      const target = ropeTarget(state);
      effect = target ? `drag ${FOE_TYPES[target.kind].name} beside you, 2 dmg`
                      : 'no foe in a clear line within 4';
    }
    choices.push({ key: gear.key, title: `${gear.actionName} (${gear.name})`,
      predict: `${effect}; costs ${cost} stamina (have ${state.stam})` });
  }

  if (state.potions > 0) choices.push({ key: 'Q', title: 'Drink potion',
    predict: `heal 10 HP (${state.hp} -> ${Math.min(state.maxHp, state.hp + 10)}), ` +
      `${state.potions - 1} left after; telegraphed ${here} dmg still lands` });
  choices.push({ key: '.', title: 'Wait',
    predict: `regain 1 stamina; telegraphed ${here} dmg lands on you` });
  return choices.slice(0, 6);
}

export function ropeTarget(state) {
  const region = state.pass.regions[state.order];
  for (const d of DIRS) {
    for (let i = 2; i <= 4; i++) {
      const x = state.px + d.dx * i, y = state.py + d.dy * i;
      if (tileAt(region, x, y) === '#') break;
      const foe = foeAt(state, x, y);
      if (foe) return foe;
    }
  }
  return null;
}
