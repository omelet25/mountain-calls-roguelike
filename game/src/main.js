// main.js — boot, keyboard/mouse input, and the screenshot driver.
// Shot mode (?seed=N&shot=cover|map|return|death) reaches each scene by
// playing the real rules with a pathfinding driver, never by faking state,
// so every screenshot is a state a player can actually reach.

import { DIRS, GEAR } from './passgen.js';
import { tileAt, foeAt, dangerMap, tileKey, manhattan } from './tactics.js';
import { newRun, act } from './rules.js';
import { render } from './render.js';

const params = new URLSearchParams(location.search);
let seed = Number.parseInt(params.get('seed') || '7', 10) || 7;
let state = newRun(seed);
const ui = { showMap: false };

function draw() { render(state, ui); }
draw();

const MOVE_KEYS = {
  ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
};

addEventListener('keydown', event => {
  const code = event.code;
  if (code === 'KeyM') { ui.showMap = !ui.showMap; draw(); return; }
  if (code === 'KeyR') { state = newRun(seed); ui.showMap = false; draw(); return; }
  if (code === 'Enter' && (state.phase === 'dead' || state.phase === 'won')) {
    seed += 1; state = newRun(seed); ui.showMap = false; draw(); return;
  }
  let action = null;
  if (MOVE_KEYS[code]) {
    const [dx, dy] = MOVE_KEYS[code];
    action = { type: 'move', dx, dy };
  } else if (code === 'Period' || code === 'Space') action = { type: 'wait' };
  else if (code === 'KeyB') action = { type: 'brace' };
  else if (code === 'KeyQ') action = { type: 'potion' };
  else if (code === 'KeyE') action = { type: 'interact' };
  else if (code === 'Digit1') action = { type: 'gear', gearId: 'cleats' };
  else if (code === 'Digit2') action = { type: 'gear', gearId: 'cloak' };
  else if (code === 'Digit3') action = { type: 'gear', gearId: 'rope' };
  if (action) {
    event.preventDefault();
    ui.showMap = false;
    act(state, action);
    draw();
  }
});

// Mouse is a supplement only: clicking an adjacent tile moves or strikes.
document.getElementById('map').addEventListener('click', event => {
  const rect = event.target.getBoundingClientRect();
  const tx = Math.floor((event.clientX - rect.left) / 34);
  const ty = Math.floor((event.clientY - rect.top) / 34);
  const dx = tx - state.px, dy = ty - state.py;
  if (Math.abs(dx) + Math.abs(dy) === 1) {
    ui.showMap = false;
    act(state, { type: 'move', dx, dy });
    draw();
  }
});

// ---- Screenshot driver: plays the real rules toward a scene. ----

function bfsStep(tx, ty) {
  const region = state.pass.regions[state.order];
  const start = tileKey(state.px, state.py);
  const prev = new Map([[start, null]]);
  const queue = [[state.px, state.py]];
  while (queue.length) {
    const [x, y] = queue.shift();
    if (x === tx && y === ty) break;
    for (const d of DIRS) {
      const nx = x + d.dx, ny = y + d.dy;
      const k = tileKey(nx, ny);
      if (prev.has(k) || tileAt(region, nx, ny) === '#') continue;
      prev.set(k, [x, y]);
      queue.push([nx, ny]);
    }
  }
  if (!prev.has(tileKey(tx, ty))) return null;
  let cur = [tx, ty];
  while (prev.get(tileKey(cur[0], cur[1])) &&
         prev.get(tileKey(cur[0], cur[1])).join() !== [state.px, state.py].join())
    cur = prev.get(tileKey(cur[0], cur[1]));
  if (cur[0] === state.px && cur[1] === state.py) return null;
  return { dx: cur[0] - state.px, dy: cur[1] - state.py };
}

function adjacentFoes() {
  return state.foes.filter(f => f.alive && f.order === state.order &&
    manhattan(f, { x: state.px, y: state.py }) === 1);
}

function driverStep(tx, ty, opts = {}) {
  if (state.phase === 'dead' || state.phase === 'won') return false;
  const danger = dangerMap(state).get(tileKey(state.px, state.py)) || 0;
  if (!opts.noHeal && state.hp <= 14 && state.potions > 0 && danger > 0)
    return act(state, { type: 'potion' });
  const adj = adjacentFoes();
  if (adj.length >= 2 && state.gear.has('cloak') && state.stam >= 3)
    return act(state, { type: 'gear', gearId: 'cloak' });
  // A competent traveller finishes adjacent foes instead of walking past
  // them and eating telegraphed hits; cover/death scenes opt out.
  if (adj.length && !opts.passive) {
    const weakest = adj.slice().sort((a, b) => a.hp - b.hp)[0];
    return act(state, { type: 'move', dx: weakest.x - state.px, dy: weakest.y - state.py });
  }
  if (!opts.standInDanger && danger >= 3) {
    const region = state.pass.regions[state.order];
    const dangerAll = dangerMap(state);
    const safe = DIRS
      .map(d => ({ d, x: state.px + d.dx, y: state.py + d.dy }))
      .filter(s => tileAt(region, s.x, s.y) !== '#' && !foeAt(state, s.x, s.y))
      .sort((a, b) => (dangerAll.get(tileKey(a.x, a.y)) || 0) -
                      (dangerAll.get(tileKey(b.x, b.y)) || 0))[0];
    if (safe && (dangerAll.get(tileKey(safe.x, safe.y)) || 0) === 0)
      return act(state, { type: 'move', dx: safe.d.dx, dy: safe.d.dy });
    if (danger >= 6) return act(state, { type: 'brace' });
  }
  if (state.px === tx && state.py === ty) return false;
  const step = bfsStep(tx, ty);
  if (!step) {
    if (adj.length)
      return act(state, { type: 'move', dx: adj[0].x - state.px, dy: adj[0].y - state.py });
    return act(state, { type: 'wait' });
  }
  const before = [state.order, state.px, state.py, state.turn].join();
  const spent = act(state, { type: 'move', dx: step.dx, dy: step.dy });
  if (!spent || before === [state.order, state.px, state.py, state.turn].join()) {
    if (adj.length)
      return act(state, { type: 'move', dx: adj[0].x - state.px, dy: adj[0].y - state.py });
    return act(state, { type: 'wait' });
  }
  return true;
}

// Walk region by region toward a target order; returns when arrived.
function gotoOrder(targetOrder, opts = {}, cap = 600) {
  let guard = 0;
  while (state.order !== targetOrder && guard++ < cap &&
         state.phase !== 'dead' && state.phase !== 'won') {
    const next = state.order + Math.sign(targetOrder - state.order);
    const exit = state.pass.regions[state.order].exits.find(e => e.toOrder === next);
    if (!driverStep(exit.x, exit.y, opts)) break;
  }
  return state.order === targetOrder;
}

function gotoTile(order, tx, ty, opts = {}, cap = 400) {
  if (!gotoOrder(order, opts)) return false;
  let guard = 0;
  while ((state.px !== tx || state.py !== ty) && guard++ < cap &&
         state.phase !== 'dead' && state.phase !== 'won') {
    if (!driverStep(tx, ty, opts)) break;
  }
  return state.px === tx && state.py === ty;
}

function takeGear(gearId) {
  const gear = GEAR.find(g => g.id === gearId);
  const item = state.pass.regions[gear.foundIn].items
    .find(i => i.kind === 'gear' && i.gearId === gearId);
  gotoTile(gear.foundIn, item.x, item.y);
  return state.gear.has(gearId);
}

function finishQuest() {
  takeGear('cleats'); takeGear('cloak'); takeGear('rope');
  gotoOrder(8);
  const region = state.pass.regions[8];
  let guard = 0;
  while (!state.questDone && guard++ < 400 && state.phase !== 'dead') {
    if (state.pass.quest.id === 'beast') {
      const beast = state.foes.find(f => f.kind === 'beast' && f.alive);
      if (!beast) break;
      driverStep(beast.x, beast.y);
    } else if (state.pass.quest.id === 'relic') {
      driverStep(region.questObject.x, region.questObject.y);
    } else {
      const qo = region.questObject;
      if (manhattan(qo, { x: state.px, y: state.py }) <= 1)
        act(state, { type: 'interact' });
      else driverStep(qo.x, qo.y);
    }
  }
  return state.questDone;
}

const shot = params.get('shot');
if (shot === 'cover') {
  takeGear('cleats');
  gotoOrder(2);
  let guard = 0;
  while (guard++ < 120 && state.phase !== 'dead') {
    const near = state.foes.filter(f => f.alive && f.order === state.order &&
      manhattan(f, { x: state.px, y: state.py }) <= 6);
    const telegraphed = near.some(f => f.intent && f.intent.dmg > 0);
    const adjacent = near.some(f =>
      manhattan(f, { x: state.px, y: state.py }) === 1);
    if (near.length >= 2 && telegraphed && adjacent && state.turn > 12) break;
    const target = near[0] || state.foes.find(f => f.alive && f.order === state.order);
    if (!target) break;
    driverStep(target.x, target.y, { standInDanger: true, passive: true });
  }
} else if (shot === 'map') {
  takeGear('cleats');
  gotoOrder(5);
  const exit = state.pass.regions[5].exits.find(e => e.toOrder === 6);
  let guard = 0;
  while (guard++ < 200 && state.phase !== 'dead') {
    const before = state.turn;
    driverStep(exit.x, exit.y);
    if (state.banner.includes('EMBER GATE')) break;
    if (state.turn === before) break;
  }
  ui.showMap = true;
} else if (shot === 'return') {
  finishQuest();
  gotoOrder(6);
  let guard = 0;
  while (guard++ < 60 && state.phase !== 'dead') {
    const near = state.foes.filter(f => f.alive && f.order === state.order &&
      manhattan(f, { x: state.px, y: state.py }) <= 2);
    if (near.length >= 1 && state.turn > 30) break;
    const target = state.foes
      .filter(f => f.alive && f.order === state.order)
      .sort((a, b) => manhattan(a, { x: state.px, y: state.py }) -
                      manhattan(b, { x: state.px, y: state.py }))[0];
    if (!target) break;
    driverStep(target.x, target.y, { standInDanger: true, passive: true });
  }
} else if (shot === 'death') {
  gotoOrder(2);
  let guard = 0;
  while (guard++ < 300 && state.phase !== 'dead') {
    const adj = adjacentFoes();
    if (adj.length) act(state, { type: 'wait' });
    else {
      const target = state.foes.find(f => f.alive && f.order === state.order);
      if (!target) break;
      driverStep(target.x, target.y, { noHeal: true, standInDanger: true, passive: true });
    }
  }
}
if (shot) draw();
window.__game = { get state() { return state; }, act, newRun };
window.__shotReady = true;
