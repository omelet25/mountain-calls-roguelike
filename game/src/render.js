// render.js — ASCII canvas plus legible panels. The map is drawn in glyphs
// with telegraphed danger in red; quest, clue, gear gates, enemy intents,
// forecast choices, seed and region stay readable beside it at all times.

import { REGION_W, REGION_H, GEAR } from './passgen.js';
import { FOE_TYPES, dangerMap, forecastChoices, tileKey } from './tactics.js';
import { runReport } from './rules.js';

const TILE = 34;
const COLORS = {
  '#': '#5b6b82', '.': '#8fa3bd', '^': '#ffd479', '~': '#7fd4ff',
  '%': '#ff9a5c', 'x': '#ff6b6b', '@': '#ffffff',
};

const el = id => document.getElementById(id);
const esc = s => s.replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function drawMap(state, ctx) {
  const region = state.pass.regions[state.order];
  const danger = dangerMap(state);
  ctx.fillStyle = '#101826';
  ctx.fillRect(0, 0, REGION_W * TILE, REGION_H * TILE);
  ctx.font = 'bold 24px ui-monospace, Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let y = 0; y < REGION_H; y++) {
    for (let x = 0; x < REGION_W; x++) {
      const ch = region.tiles[y][x];
      const px = x * TILE, py = y * TILE;
      if ((x + y) % 2 === 0) { ctx.fillStyle = '#131e30'; ctx.fillRect(px, py, TILE, TILE); }
      const dmg = danger.get(tileKey(x, y));
      if (dmg) {
        ctx.fillStyle = 'rgba(220,40,40,0.55)';
        ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
        ctx.strokeStyle = '#ff5252';
        ctx.strokeRect(px + 1.5, py + 1.5, TILE - 3, TILE - 3);
      }
      ctx.fillStyle = COLORS[ch] || '#cfe3ff';
      ctx.fillText(ch, px + TILE / 2, py + TILE / 2 + 1);
      if (dmg) {
        ctx.font = 'bold 11px ui-monospace, monospace';
        ctx.fillStyle = '#fff';
        ctx.fillText('-' + dmg, px + TILE - 9, py + 8);
        ctx.font = 'bold 24px ui-monospace, Menlo, Consolas, monospace';
      }
    }
  }
  // Exits with destination labels; gated exits show the gear they need.
  ctx.font = 'bold 22px ui-monospace, monospace';
  for (const exit of region.exits) {
    const locked = exit.gate && !state.gear.has(exit.gate.id);
    ctx.fillStyle = locked ? '#7a2d2d' : '#1d4d33';
    ctx.fillRect(exit.x * TILE + 1, exit.y * TILE + 1, TILE - 2, TILE - 2);
    ctx.fillStyle = locked ? '#ffb3b3' : '#8dffb0';
    ctx.fillText(locked ? exit.gate.glyph.toUpperCase() : exit.dir.glyph,
      exit.x * TILE + TILE / 2, exit.y * TILE + TILE / 2 + 1);
  }
  for (const item of region.items) {
    const id = state.order + ':' + region.items.indexOf(item);
    if (state.itemsTaken.has(id)) continue;
    const glyph = item.kind === 'gear'
      ? GEAR.find(g => g.id === item.gearId).glyph
      : item.kind === 'potion' ? '+' : '*';
    ctx.fillStyle = '#2a2113';
    ctx.fillRect(item.x * TILE + 2, item.y * TILE + 2, TILE - 4, TILE - 4);
    ctx.strokeStyle = '#ffd479';
    ctx.strokeRect(item.x * TILE + 2.5, item.y * TILE + 2.5, TILE - 5, TILE - 5);
    ctx.fillStyle = '#ffd479';
    ctx.fillText(glyph, item.x * TILE + TILE / 2, item.y * TILE + TILE / 2 + 1);
  }
  const qo = region.questObject;
  if (qo && !state.questDone) {
    ctx.fillStyle = '#3a2a5e';
    ctx.fillRect(qo.x * TILE + 1, qo.y * TILE + 1, TILE - 2, TILE - 2);
    ctx.fillStyle = '#d9c2ff';
    ctx.fillText(qo.kind === 'relic' ? '&' : 'O',
      qo.x * TILE + TILE / 2, qo.y * TILE + TILE / 2 + 1);
  }
  for (const foe of state.foes) {
    if (!foe.alive || foe.order !== state.order) continue;
    const type = FOE_TYPES[foe.kind];
    ctx.fillStyle = foe.kind === 'beast' ? '#5e1f1f' : '#3d2430';
    ctx.fillRect(foe.x * TILE + 2, foe.y * TILE + 2, TILE - 4, TILE - 4);
    ctx.strokeStyle = '#ff8fa3';
    ctx.strokeRect(foe.x * TILE + 2.5, foe.y * TILE + 2.5, TILE - 5, TILE - 5);
    ctx.fillStyle = '#ffb3c1';
    ctx.fillText(type.glyph, foe.x * TILE + TILE / 2, foe.y * TILE + TILE / 2 + 1);
    // Intent arrow from foe toward its telegraphed tiles.
    if (foe.intent && foe.intent.dmg && foe.intent.tiles.length) {
      const t = foe.intent.tiles[foe.intent.tiles.length - 1];
      ctx.strokeStyle = 'rgba(255,82,82,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(foe.x * TILE + TILE / 2, foe.y * TILE + TILE / 2);
      ctx.lineTo(t.x * TILE + TILE / 2, t.y * TILE + TILE / 2);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    ctx.font = 'bold 11px ui-monospace, monospace';
    ctx.fillStyle = '#fff';
    ctx.fillText(foe.hp + 'hp', foe.x * TILE + TILE / 2, foe.y * TILE + 7);
    ctx.font = 'bold 22px ui-monospace, monospace';
  }
  ctx.fillStyle = '#f5c542';
  ctx.beginPath();
  ctx.arc(state.px * TILE + TILE / 2, state.py * TILE + TILE / 2, 15, 0, 7);
  ctx.fill();
  ctx.fillStyle = '#101826';
  ctx.font = 'bold 24px ui-monospace, monospace';
  ctx.fillText('@', state.px * TILE + TILE / 2, state.py * TILE + TILE / 2 + 1);
}

function drawPassMap(state, ctx) {
  const W = REGION_W * TILE, H = REGION_H * TILE;
  ctx.fillStyle = '#0d1522';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd479';
  ctx.font = 'bold 26px ui-monospace, monospace';
  ctx.fillText('THE PASS — 9 CONNECTED REGIONS (M: back)', W / 2, 30);
  const cw = 228, ch = 118, ox = 26, oy = 52;
  const center = region => ({
    x: ox + region.cell.x * (cw + 12) + cw / 2,
    y: oy + region.cell.y * (ch + 12) + ch / 2,
  });
  ctx.strokeStyle = '#ffd479';
  ctx.lineWidth = 3;
  ctx.beginPath();
  state.pass.regions.forEach((region, i) => {
    const c = center(region);
    if (i === 0) ctx.moveTo(c.x, c.y); else ctx.lineTo(c.x, c.y);
  });
  ctx.stroke();
  ctx.lineWidth = 1;
  for (const region of state.pass.regions) {
    const x = ox + region.cell.x * (cw + 12);
    const y = oy + region.cell.y * (ch + 12);
    const here = region.order === state.order;
    ctx.fillStyle = here ? '#2c3d5c' : state.visited.has(region.order) ? '#1a2740' : '#141f33';
    ctx.fillRect(x, y, cw, ch);
    ctx.strokeStyle = here ? '#f5c542' : '#43597a';
    ctx.lineWidth = here ? 3 : 1;
    ctx.strokeRect(x, y, cw, ch);
    ctx.lineWidth = 1;
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 19px ui-monospace, monospace';
    ctx.fillText(`${region.order + 1}/9 ${region.name}`, x + cw / 2, y + 26);
    ctx.font = '14px ui-monospace, monospace';
    const marks = [];
    if (here) marks.push('@ YOU ARE HERE');
    if (region.order === 8) marks.push('QUEST TARGET');
    if (region.order === 0) marks.push('HOME — return here');
    for (const gear of GEAR) {
      if (gear.foundIn === region.order)
        marks.push(`${gear.glyph} ${gear.name}${state.gear.has(gear.id) ? ' (carried)' : ''}`);
      if (gear.gateEdge === region.order)
        marks.push(`${gear.gateName}: needs ${gear.glyph}` +
          (state.gear.has(gear.id) ? ' OK' : ' LOCKED'));
    }
    if (state.phase === 'return') marks.push('CHANGED: cracked x');
    marks.slice(0, 4).forEach((m, i) => {
      ctx.fillStyle = m.includes('LOCKED') ? '#ff8fa3' : '#bcd3f2';
      ctx.fillText(m, x + cw / 2, y + 52 + i * 20);
    });
  }
}

function minimap(state) {
  const cells = Array.from({ length: 9 }, () => '<div class="mm empty"></div>');
  for (const region of state.pass.regions) {
    const idx = region.cell.y * 3 + region.cell.x;
    const marks = [];
    if (region.order === state.order) marks.push('@');
    if (region.order === 8) marks.push('QUEST');
    for (const gear of GEAR)
      if (gear.foundIn === region.order) marks.push(gear.glyph);
    cells[idx] = `<div class="mm${region.order === state.order ? ' here' : ''}` +
      `${state.visited.has(region.order) ? ' seen' : ''}">` +
      `<b>${region.order + 1}/9</b> ${esc(marks.join(' '))}</div>`;
  }
  return cells.join('');
}

export function render(state, ui) {
  const canvas = el('map');
  const ctx = canvas.getContext('2d');
  if (ui.showMap) drawPassMap(state, ctx); else drawMap(state, ctx);

  const region = state.pass.regions[state.order];
  const phaseText = state.phase === 'return' ? 'RETURN — changed'
    : state.phase === 'dead' ? 'DEAD' : state.phase === 'won' ? 'RETURNED'
    : 'OUTWARD';
  el('head').innerHTML =
    `<span class="title">WHEN THE MOUNTAIN CALLS</span>` +
    `<span>Seed <b>${state.seed}</b></span>` +
    `<span>Region <b>${state.order + 1}/9</b> ${esc(region.name)}</span>` +
    `<span class="phase">${phaseText}</span>` +
    `<span>HP <b>${state.hp}/${state.maxHp}</b></span>` +
    `<span>Stam <b>${state.stam}/${state.maxStam}</b></span>` +
    `<span>Potions <b>${state.potions}</b></span>` +
    `<span>Turn ${state.turn}</span>`;

  el('banner').textContent = state.banner || '';
  el('banner').style.display = state.banner ? 'block' : 'none';

  const gearRows = GEAR.map(gear => {
    const have = state.gear.has(gear.id);
    return `<div class="gear ${have ? 'have' : 'missing'}">` +
      `<b>${gear.glyph} ${gear.name}</b> ${have ? 'CARRIED' : 'not yet'} — ` +
      `opens ${gear.gateName}; key ${gear.key} ${gear.actionName}` +
      (have ? '' : `; found in region ${gear.foundIn + 1}/9`) + '</div>';
  }).join('');
  const foeRows = state.foes
    .filter(f => f.alive && f.order === state.order)
    .map(f => {
      const t = FOE_TYPES[f.kind];
      return `<div class="foe"><b>${t.glyph} ${t.name}</b> HP ${f.hp} — NEXT: ` +
        `${esc(f.intent ? f.intent.label : 'waits')}</div>`;
    }).join('') || '<div class="foe">No foes here. The pass is quiet — for now.</div>';

  el('side').innerHTML =
    `<div class="box quest"><h2>QUEST — ${esc(state.pass.quest.title)}` +
    `${state.questDone ? ' ✓ DONE, RETURN HOME' : ''}</h2>` +
    `<p>${esc(state.pass.quest.goal)}</p>` +
    `<p class="clue">${esc(state.pass.clue)}</p></div>` +
    `<div class="box"><h2>GEAR GATES DANGER</h2>${gearRows}</div>` +
    `<div class="box"><h2>ENEMY INTENTS (red = where it lands)</h2>${foeRows}</div>` +
    `<div class="box"><h2>PASS MAP — press M for all 9 regions</h2>` +
    `<div class="minimap">${minimap(state)}</div></div>` +
    `<div class="box log"><h2>LOG</h2>` +
    state.log.slice(-3).map(l => `<p>${esc(l)}</p>`).join('') + '</div>';

  el('choices').innerHTML =
    '<div class="choices-head">YOUR MOVE — every ordinary encounter is a choice:</div>' +
    forecastChoices(state).map(c =>
      `<div class="choice"><b>[${esc(c.key)}] ${esc(c.title)}</b>` +
      `<span>${esc(c.predict)}</span></div>`).join('');

  const over = el('overlay');
  if (state.phase === 'dead' || state.phase === 'won') {
    over.style.display = 'flex';
    over.innerHTML = '<div class="report">' +
      `<h1>${state.phase === 'dead' ? 'YOU DIED — THE MOUNTAIN KEEPS YOU'
        : 'YOU RETURNED — THE MOUNTAIN LETS YOU GO'}</h1>` +
      runReport(state).map(l => `<p>${esc(l)}</p>`).join('') +
      '<p class="again">Press <b>Enter</b> for a new seed, <b>R</b> to retry this seed.</p>' +
      '<p class="credits">Credits: original ASCII art and code; no external ' +
      'assets, no libraries. Glyphs only: @ w a s B # ^ ~ % x.</p></div>';
  } else {
    over.style.display = 'none';
    over.innerHTML = '';
  }
}
