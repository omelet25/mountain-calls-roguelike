// rules.js — the turn engine. One keyboard action is one turn: you act,
// then every foe executes the intent it telegraphed, then new intents are
// declared. Gear gates, the quest, the changed return pass, death and the
// run report all live here; rendering never decides anything.

import { generatePass, GEAR } from './passgen.js';
import {
  FOE_TYPES, tileAt, foeAt, declareAllIntents, strikeDamage, ropeTarget,
  manhattan,
} from './tactics.js';

export function newRun(seed) {
  const pass = generatePass(seed);
  const foes = [];
  for (const region of pass.regions)
    for (const f of region.foes)
      foes.push({ ...f, order: region.order, hp: FOE_TYPES[f.kind].hp,
        alive: true, charge: false, intent: null });
  const state = {
    seed, pass, order: 0,
    px: pass.start.x, py: pass.start.y, facing: { dx: 1, dy: 0 },
    hp: 30, maxHp: 30, stam: 6, maxStam: 6, potions: 3,
    gear: new Set(), phase: 'out', questDone: false,
    turn: 0, kills: 0, braced: false, banner: '',
    visited: new Set([0]), log: [], foes,
    itemsTaken: new Set(), outcome: null,
  };
  log(state, `Seed ${seed}: ${pass.quest.title}. ${pass.clue}`);
  log(state, 'Red tiles are telegraphed hits. Read the intents, then move.');
  declareAllIntents(state);
  return state;
}

export function log(state, text) {
  state.log.push(text);
  if (state.log.length > 40) state.log.shift();
}

const regionOf = state => state.pass.regions[state.order];

function hurt(state, dmg, source) {
  const dealt = state.braced ? Math.ceil(dmg / 2) : dmg;
  state.hp -= dealt;
  log(state, `${source} hits you for ${dealt}${state.braced ? ' (braced)' : ''}. HP ${Math.max(0, state.hp)}/${state.maxHp}.`);
  if (state.hp <= 0) die(state, source);
}

function die(state, source) {
  state.hp = 0;
  state.phase = 'dead';
  state.outcome = { kind: 'death', source };
  log(state, `You died in ${regionOf(state).name}, slain by ${source}.`);
}

function completeQuest(state, how) {
  state.questDone = true;
  state.phase = 'return';
  state.banner = 'QUEST DONE — THE PASS HAS CHANGED. RETURN HOME.';
  log(state, `${how} The mountain answers: cracked stone (x), fresh foes, ` +
    'and every region you crossed is changed. Return to Trailhead Hollow.');
  // The return journey: cracked tiles appear and a fresh foe haunts each
  // region you must re-cross.
  for (const region of state.pass.regions) {
    for (const c of region.cracked)
      if (region.tiles[c.y][c.x] === '.') region.tiles[c.y][c.x] = 'x';
    if (region.returnFoe && !region.returnSpawned) {
      region.returnSpawned = true;
      state.foes.push({ ...region.returnFoe, order: region.order,
        hp: FOE_TYPES[region.returnFoe.kind].hp, alive: true,
        charge: false, intent: null });
    }
  }
}

function damageFoe(state, foe, dmg, how) {
  foe.hp -= dmg;
  const type = FOE_TYPES[foe.kind];
  if (foe.hp > 0) {
    log(state, `${how} ${type.name} for ${dmg} (HP ${foe.hp}).`);
    return;
  }
  foe.alive = false;
  foe.intent = null;
  state.kills++;
  if (state.kills % 3 === 0) {
    state.potions++;
    log(state, 'The foe drops a potion (+). Potions: ' + state.potions + '.');
  }
  log(state, `${how} ${type.name} for ${dmg} — slain. Its telegraphed intent dies with it.`);
  if (foe.kind === 'beast' && state.pass.quest.id === 'beast' && !state.questDone)
    completeQuest(state, 'The Pass Beast is driven out!');
}

function tryMove(state, dx, dy) {
  state.facing = { dx, dy };
  const region = regionOf(state);
  const nx = state.px + dx, ny = state.py + dy;
  const foe = foeAt(state, nx, ny);
  if (foe) {
    const { dmg, high } = strikeDamage(state);
    damageFoe(state, foe, dmg, `You strike${high ? ' from high ground' : ''}`);
    return true;
  }
  if (tileAt(region, nx, ny) === '#') {
    log(state, 'Rock. The pass does not go that way.');
    return false;
  }
  const exit = region.exits.find(e => e.x === nx && e.y === ny);
  if (exit && exit.gate && !state.gear.has(exit.gate.id)) {
    state.banner = `${exit.gate.gateName.toUpperCase()} — NEEDS ${exit.gate.name.toUpperCase()} (${exit.gate.glyph})`;
    log(state, `The ${exit.gate.gateName} bars the way: without the ` +
      `${exit.gate.name} (${exit.gate.glyph}) it cannot be crossed. ` +
      `The clue says it lies in ${state.pass.regions[exit.gate.foundIn].name}.`);
    return false;
  }
  state.px = nx; state.py = ny;
  if (exit) travel(state, exit);
  else pickups(state);
  return true;
}

function travel(state, exit) {
  const dest = state.pass.regions[exit.toOrder];
  const back = dest.exits.find(e => e.toOrder === state.order);
  state.order = exit.toOrder;
  state.visited.add(state.order);
  state.px = back.x - back.dir.dx;
  state.py = back.y - back.dir.dy;
  state.banner = '';
  log(state, `You enter ${dest.name} (region ${state.order + 1}/9)` +
    (state.phase === 'return' ? ' — changed since you crossed it: cracked stone (x), new danger.' : '.'));
  if (state.phase === 'return' && state.order === 0) {
    state.phase = 'won';
    state.outcome = { kind: 'win' };
    log(state, 'You return to Trailhead Hollow. The mountain lets you go.');
  }
  pickups(state);
}

function pickups(state) {
  const region = regionOf(state);
  region.items.forEach((item, i) => {
    const id = state.order + ':' + i;
    if (item.x !== state.px || item.y !== state.py || state.itemsTaken.has(id)) return;
    state.itemsTaken.add(id);
    if (item.kind === 'gear') {
      const gear = GEAR.find(g => g.id === item.gearId);
      state.gear.add(gear.id);
      state.banner = `GOT ${gear.name.toUpperCase()} — OPENS THE ${gear.gateName.toUpperCase()} · KEY ${gear.key}: ${gear.actionName.toUpperCase()}`;
      log(state, `You take the ${gear.name} (${gear.glyph}). It opens the ` +
        `${gear.gateName}, and key ${gear.key} now does ${gear.actionName}: ${gear.actionText}.`);
    } else if (item.kind === 'potion') {
      state.potions++;
      log(state, `You pocket a potion (+). Potions: ${state.potions} (key Q).`);
    } else if (item.kind === 'clue') {
      log(state, `Clue stone (*): ${state.pass.clue}`);
    }
  });
  const qo = region.questObject;
  if (qo && qo.kind === 'relic' && qo.x === state.px && qo.y === state.py && !state.questDone)
    completeQuest(state, 'You lift the Sun Relic (&) from its cairn!');
}

function gearAction(state, gearId) {
  const gear = GEAR.find(g => g.id === gearId);
  if (!state.gear.has(gearId)) {
    log(state, `You do not carry the ${gear.name} yet.`);
    return false;
  }
  const cost = gearId === 'cloak' ? 3 : 2;
  if (state.stam < cost) {
    log(state, `${gear.actionName} needs ${cost} stamina; you have ${state.stam}. Brace (B) or wait (.).`);
    return false;
  }
  state.stam -= cost;
  const region = regionOf(state);
  if (gearId === 'cloak') {
    const targets = state.foes.filter(f => f.alive && f.order === state.order &&
      manhattan(f, { x: state.px, y: state.py }) === 1);
    if (!targets.length) log(state, 'Ember Nova flares at empty air.');
    for (const foe of targets) damageFoe(state, foe, 3, 'Ember Nova scorches');
    return true;
  }
  if (gearId === 'rope') {
    const foe = ropeTarget(state);
    if (!foe) { log(state, 'The Wind Rope finds no foe in line.'); return true; }
    const dx = Math.sign(foe.x - state.px), dy = Math.sign(foe.y - state.py);
    foe.x = state.px + dx; foe.y = state.py + dy;
    damageFoe(state, foe, 2, 'Rope Pull drags in');
    return true;
  }
  // Ice Skate: slide in the facing direction until rock or foe.
  let x = state.px, y = state.py;
  for (let i = 0; i < 6; i++) {
    const nx = x + state.facing.dx, ny = y + state.facing.dy;
    const foe = foeAt(state, nx, ny);
    if (foe) {
      state.px = x; state.py = y;
      damageFoe(state, foe, 3, 'Ice Skate slams');
      pickups(state);
      return true;
    }
    if (tileAt(region, nx, ny) === '#') break;
    if (region.exits.some(e => e.x === nx && e.y === ny)) break;
    x = nx; y = ny;
  }
  state.px = x; state.py = y;
  log(state, 'You skate across the stone to a new position.');
  pickups(state);
  return true;
}

function interact(state) {
  const region = regionOf(state);
  const qo = region.questObject;
  if (qo && qo.kind === 'curse' && !state.questDone &&
      manhattan(qo, { x: state.px, y: state.py }) <= 1) {
    completeQuest(state, 'You speak the unbinding word; the curse breaks!');
    return true;
  }
  log(state, 'Nothing here answers to E. The quest object is in region 9/9.');
  return false;
}

// Foes execute exactly what they telegraphed before your action.
function foePhase(state) {
  const region = regionOf(state);
  for (const foe of state.foes) {
    if (state.phase === 'dead' || state.phase === 'won') return;
    if (!foe.alive || foe.order !== state.order || !foe.intent) continue;
    const intent = foe.intent;
    const type = FOE_TYPES[foe.kind];
    if (intent.kind === 'move' && intent.tiles.length) {
      const to = intent.tiles[0];
      if (tileAt(region, to.x, to.y) !== '#' && !foeAt(state, to.x, to.y) &&
          !(to.x === state.px && to.y === state.py)) {
        foe.x = to.x; foe.y = to.y;
      }
    } else if (intent.kind === 'charge') {
      foe.charge = true;
      log(state, `${type.name} gathers the wind — its blast is telegraphed next.`);
    } else if (intent.dmg) {
      const hit = intent.tiles.some(t => t.x === state.px && t.y === state.py);
      if (foe.kind === 'shaman') foe.charge = false;
      if (hit) {
        hurt(state, intent.dmg, type.name);
        if (foe.kind === 'beast' && state.phase !== 'dead') {
          const kx = state.px + Math.sign(state.px - foe.x);
          const ky = state.py + Math.sign(state.py - foe.y);
          if (tileAt(region, kx, ky) !== '#' && !foeAt(state, kx, ky)) {
            state.px = kx; state.py = ky;
            log(state, 'The smash knocks you back a tile.');
          }
        }
      } else {
        log(state, `${type.name}'s telegraphed ${intent.kind} misses — you read it and moved.`);
      }
    }
  }
  const ground = tileAt(region, state.px, state.py);
  if (ground === 'x' && state.phase !== 'dead')
    hurt(state, 1, 'Cracked stone');
  else if (ground === '~' && !state.gear.has('cleats') && state.phase !== 'dead') {
    state.stam = Math.max(0, state.stam - 1);
    log(state, 'Ice (~) saps 1 stamina without Ice Cleats.');
  } else if (ground === '%' && !state.gear.has('cloak') && state.phase !== 'dead')
    hurt(state, 1, 'Ember bed');
}

// Apply one player action. Returns true when a turn was spent.
export function act(state, action) {
  if (state.phase === 'dead' || state.phase === 'won') return false;
  state.braced = false;
  let spent = false;
  if (action.type === 'move') spent = tryMove(state, action.dx, action.dy);
  else if (action.type === 'wait') {
    state.stam = Math.min(state.maxStam, state.stam + 1);
    log(state, 'You wait, watching the telegraphs.');
    spent = true;
  } else if (action.type === 'brace') {
    state.braced = true;
    state.stam = Math.min(state.maxStam, state.stam + 2);
    log(state, 'You brace: incoming damage halved, +2 stamina.');
    spent = true;
  } else if (action.type === 'potion') {
    if (state.potions <= 0) { log(state, 'No potions left.'); return false; }
    state.potions--;
    const healed = Math.min(10, state.maxHp - state.hp);
    state.hp += healed;
    log(state, `You drink a potion: +${healed} HP (${state.hp}/${state.maxHp}).`);
    spent = true;
  } else if (action.type === 'gear') spent = gearAction(state, action.gearId);
  else if (action.type === 'interact') spent = interact(state);
  if (!spent) return false;
  state.turn++;
  if (state.phase !== 'won' && state.phase !== 'dead') foePhase(state);
  state.braced = false;
  declareAllIntents(state);
  return true;
}

export function runReport(state) {
  const region = regionOf(state);
  return [
    `Outcome: ${state.phase === 'dead' ? 'DIED — run ended'
      : state.phase === 'won' ? 'RETURNED — quest complete' : 'in progress'}`,
    `Quest: ${state.pass.quest.title} — ${state.questDone ? 'done' : 'not done'}`,
    `Reached: ${region.name} (region ${state.order + 1}/9), visited ${state.visited.size}/9 regions`,
    `Turns: ${state.turn} · Foes slain: ${state.kills} · HP ${state.hp}/${state.maxHp}`,
    `Gear carried: ${[...state.gear].map(id => GEAR.find(g => g.id === id).name).join(', ') || 'none'}`,
    `Seed: ${state.seed} (same seed rebuilds this exact pass)`,
  ];
}
