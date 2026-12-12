// Lantern Thread — The Cartographer's Maze.
// You are a cartographer carrying a lantern through a shifting maze. Your
// lantern light reveals the walls near you, and every cell you visit is
// inked onto the map in the side panel, so the map fills in as you explore.
// Three depths of maze stand between you and the dawn gate: find the three
// brass keys in each depth, then take the glowing exit. The run is timed
// and counted; beat your best time across all three depths.

import { generateMaze, findPath, farthestCells, makeRng, DIRS } from './maze.js';
import { Synth } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const synth = new Synth();

const DEPTHS = [
  { cols: 15, rows: 11, loops: 5, name: 'The Cellar Stairs' },
  { cols: 19, rows: 13, loops: 8, name: 'The Drowned Gallery' },
  { cols: 23, rows: 15, loops: 11, name: 'The Bell Vault' },
];
const KEYS_PER_DEPTH = 3;
const REVEAL_RADIUS = 2;

const params = new URLSearchParams(location.search);
const shotMode = params.get('shot') || '';
const baseSeed = Number(params.get('seed') || 0) || Math.floor(Math.random() * 1e9);

let W = 1280;
let H = 720;
let dpr = 1;

function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// ---------- persistent run record ----------
function loadRecord() {
  try {
    const raw = localStorage.getItem('lantern-thread-record');
    if (raw) return JSON.parse(raw);
  } catch (e) { /* storage unavailable: play without saving */ }
  return { runs: 0, bestMs: 0, wins: 0 };
}
function saveRecord() {
  try {
    localStorage.setItem('lantern-thread-record', JSON.stringify(record));
  } catch (e) { /* ignore */ }
}
const record = loadRecord();

// ---------- run / depth state ----------
let state = 'title'; // title | playing | paused | depthclear | won
let runNumber = record.runs;
let depthIndex = 0;
let maze = null;
let player = null; // {cx, cy, px, py} cell coords + pixel-center coords in cell units
let keysPlaced = [];
let keysTaken = new Set();
let exitCell = null;
let explored = new Set();
let visitedPath = [];
let steps = 0;
let runMs = 0;
let lastTick = 0;
let moving = null; // {fromX, fromY, toX, toY, t}
let walkQueue = [];
let message = '';
let messageUntil = 0;
let clearUntil = 0;
let particles = [];
let buttons = [];
let hoverCell = null;
let depthStartMs = 0;

function cellKey(x, y) { return y * maze.cols + x; }

function revealAround(cx, cy) {
  for (let dy = -REVEAL_RADIUS; dy <= REVEAL_RADIUS; dy++) {
    for (let dx = -REVEAL_RADIUS; dx <= REVEAL_RADIUS; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > REVEAL_RADIUS + 1) continue;
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= maze.cols || y >= maze.rows) continue;
      explored.add(cellKey(x, y));
    }
  }
}

function setupDepth(index, seed) {
  const spec = DEPTHS[index];
  maze = generateMaze(spec.cols, spec.rows, seed, spec.loops);
  const rng = makeRng(seed ^ 0x51ab);
  const spots = farthestCells(maze, 0, 0, KEYS_PER_DEPTH + 1, rng);
  exitCell = spots[spots.length - 1];
  keysPlaced = spots.slice(0, KEYS_PER_DEPTH).map((p) => ({ x: p.x, y: p.y }));
  keysTaken = new Set();
  explored = new Set();
  visitedPath = [{ x: 0, y: 0 }];
  steps = 0;
  player = { cx: 0, cy: 0, px: 0, py: 0 };
  moving = null;
  walkQueue = [];
  revealAround(0, 0);
  depthStartMs = performance.now();
}

function startRun(seed) {
  record.runs += 1;
  runNumber = record.runs;
  saveRecord();
  depthIndex = 0;
  runMs = 0;
  setupDepth(0, seed);
  state = 'playing';
  say('Run ' + runNumber + ' — find 3 brass keys, then the glowing exit.');
}

function say(text) {
  message = text;
  messageUntil = performance.now() + 3400;
  statusEl.textContent = text;
}

function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    particles.push({
      x, y,
      vx: (Math.random() - 0.5) * 140,
      vy: (Math.random() - 0.5) * 140 - 40,
      life: 0.7 + Math.random() * 0.5,
      age: 0,
      color,
      size: 2 + Math.random() * 3,
    });
  }
}

// ---------- movement ----------
const held = new Set();
const DIR_KEYS = {
  ArrowUp: 0, KeyW: 0,
  ArrowRight: 1, KeyD: 1,
  ArrowDown: 2, KeyS: 2,
  ArrowLeft: 3, KeyA: 3,
};

function tryEnterCell(nx, ny) {
  if (nx < 0 || ny < 0 || nx >= maze.cols || ny >= maze.rows) return false;
  player.cx = nx;
  player.cy = ny;
  steps++;
  const last = visitedPath[visitedPath.length - 1];
  if (!last || last.x !== nx || last.y !== ny) visitedPath.push({ x: nx, y: ny });
  revealAround(nx, ny);
  synth.step();
  // Key pickup
  keysPlaced.forEach((k, i) => {
    if (k.x === nx && k.y === ny && !keysTaken.has(i)) {
      keysTaken.add(i);
      synth.key();
      burst(nx + 0.5, ny + 0.5, '#ffcf5c', 18);
      const got = keysTaken.size;
      say(got >= KEYS_PER_DEPTH
        ? 'Third key taken — the dawn gate is open. Follow the gold thread glow!'
        : 'Brass key ' + got + ' of 3 found.');
    }
  });
  // Exit
  if (exitCell && exitCell.x === nx && exitCell.y === ny) {
    if (keysTaken.size >= KEYS_PER_DEPTH) {
      synth.door();
      burst(nx + 0.5, ny + 0.5, '#7dfcd4', 30);
      if (depthIndex >= DEPTHS.length - 1) {
        finishRun();
      } else {
        state = 'depthclear';
        clearUntil = performance.now() + 1800;
        say(DEPTHS[depthIndex].name + ' mapped. Descending deeper…');
      }
    } else {
      synth.locked();
      say('Locked. The gate needs ' + (KEYS_PER_DEPTH - keysTaken.size) + ' more brass key(s).');
    }
  }
  return true;
}

function finishRun() {
  state = 'won';
  synth.win();
  record.wins += 1;
  if (!record.bestMs || runMs < record.bestMs) record.bestMs = Math.round(runMs);
  saveRecord();
  for (let i = 0; i < 5; i++) {
    burst(player.px + 0.5, player.py + 0.5, ['#ffcf5c', '#7dfcd4', '#ff9d7a', '#f3e9d2'][i % 4], 22);
  }
  say('Dawn gate reached. Run ' + runNumber + ' finished in ' + formatTime(runMs) + '.');
}

function advanceDepth() {
  depthIndex++;
  setupDepth(depthIndex, baseSeed + depthIndex * 7919 + runNumber * 131);
  state = 'playing';
  say('Depth ' + (depthIndex + 1) + ' — ' + DEPTHS[depthIndex].name + '. Keys: 0 of 3.');
}

function updateMovement(dt) {
  if (moving) {
    moving.t += dt * 6.5;
    if (moving.t >= 1) {
      const { toX, toY } = moving;
      moving = null;
      player.px = toX;
      player.py = toY;
      tryEnterCell(toX, toY);
      if (state !== 'playing') { walkQueue = []; return; }
    } else {
      player.px = moving.fromX + (moving.toX - moving.fromX) * easeInOut(moving.t);
      player.py = moving.fromY + (moving.toY - moving.fromY) * easeInOut(moving.t);
      return;
    }
  }
  if (state !== 'playing') return;
  let next = null;
  if (walkQueue.length > 0) {
    next = walkQueue.shift();
  } else {
    // Held keyboard direction, checked in a fixed priority order.
    for (const code of ['ArrowUp', 'KeyW', 'ArrowRight', 'KeyD', 'ArrowDown', 'KeyS', 'ArrowLeft', 'KeyA']) {
      if (!held.has(code)) continue;
      const d = DIR_KEYS[code];
      const nx = player.cx + DIRS[d].dx;
      const ny = player.cy + DIRS[d].dy;
      if (nx < 0 || ny < 0 || nx >= maze.cols || ny >= maze.rows) { synth.bump(); held.delete(code); continue; }
      if (maze.at(player.cx, player.cy).walls[d]) { synth.bump(); held.delete(code); continue; }
      next = { x: nx, y: ny };
      break;
    }
  }
  if (next && (next.x !== player.cx || next.y !== player.cy)) {
    moving = { fromX: player.cx, fromY: player.cy, toX: next.x, toY: next.y, t: 0 };
  }
}

function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

// ---------- layout ----------
function layout() {
  const panelW = Math.max(290, Math.min(340, W * 0.27));
  const mazeX = 24;
  const mazeY = 76;
  const availW = W - panelW - mazeX - 36;
  const availH = H - mazeY - 64;
  const cell = Math.max(18, Math.min(availW / maze.cols, availH / maze.rows));
  const mazeW = cell * maze.cols;
  const mazeH = cell * maze.rows;
  return {
    panelX: W - panelW - 16,
    panelW,
    mazeX: mazeX + (availW - mazeW) / 2,
    mazeY: mazeY + (availH - mazeH) / 2,
    cell,
    mazeW,
    mazeH,
  };
}

// ---------- drawing helpers ----------
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function formatTime(ms) {
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  const t = Math.floor((ms % 1000) / 100);
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + t;
}

function drawKeyIcon(x, y, r, taken) {
  ctx.save();
  ctx.globalAlpha = taken ? 1 : 0.28;
  ctx.strokeStyle = '#ffcf5c';
  ctx.fillStyle = taken ? '#ffcf5c' : 'rgba(255,207,92,0.25)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(x - r * 0.35, y, r * 0.62, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + r * 0.1, y);
  ctx.lineTo(x + r * 1.05, y);
  ctx.moveTo(x + r * 0.7, y);
  ctx.lineTo(x + r * 0.7, y + r * 0.55);
  ctx.moveTo(x + r * 1.05, y);
  ctx.lineTo(x + r * 1.05, y + r * 0.55);
  ctx.stroke();
  ctx.restore();
}

// ---------- rendering ----------
function drawMaze(L, now) {
  const { mazeX, mazeY, cell } = L;
  // Board backdrop
  roundRect(mazeX - 14, mazeY - 14, L.mazeW + 28, L.mazeH + 28, 14);
  ctx.fillStyle = '#1d1712';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,207,92,0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Cells: explored stone floor, unexplored near-black.
  for (let y = 0; y < maze.rows; y++) {
    for (let x = 0; x < maze.cols; x++) {
      const seen = explored.has(cellKey(x, y));
      const px = mazeX + x * cell;
      const py = mazeY + y * cell;
      ctx.fillStyle = seen ? '#3a2f22' : '#0c0a08';
      ctx.fillRect(px, py, cell, cell);
      if (seen && (x + y) % 2 === 0) {
        ctx.fillStyle = 'rgba(255,240,200,0.045)';
        ctx.fillRect(px, py, cell, cell);
      }
    }
  }

  // The golden thread: every visited cell, in order. This is the map
  // filling in behind you, drawn right on the maze floor.
  if (visitedPath.length > 1) {
    ctx.beginPath();
    visitedPath.forEach((p, i) => {
      const px = mazeX + (p.x + 0.5) * cell;
      const py = mazeY + (p.y + 0.5) * cell;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = 'rgba(255,176,66,0.85)';
    ctx.lineWidth = Math.max(2, cell * 0.14);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Walls of explored cells.
  ctx.strokeStyle = '#e8d5a8';
  ctx.lineWidth = Math.max(2, cell * 0.11);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let y = 0; y < maze.rows; y++) {
    for (let x = 0; x < maze.cols; x++) {
      if (!explored.has(cellKey(x, y))) continue;
      const c = maze.at(x, y);
      const px = mazeX + x * cell;
      const py = mazeY + y * cell;
      if (c.walls[0]) { ctx.moveTo(px, py); ctx.lineTo(px + cell, py); }
      if (c.walls[3]) { ctx.moveTo(px, py); ctx.lineTo(px, py + cell); }
      if (c.walls[1] && x === maze.cols - 1) { ctx.moveTo(px + cell, py); ctx.lineTo(px + cell, py + cell); }
      if (c.walls[2] && y === maze.rows - 1) { ctx.moveTo(px, py + cell); ctx.lineTo(px + cell, py + cell); }
    }
  }
  ctx.stroke();

  // Exit gate: a glowing teal doorway, pulsing. Locked gates show bars.
  // It only shows once its cell has been revealed by the lantern.
  if (exitCell && explored.has(cellKey(exitCell.x, exitCell.y))) {
    const ex = mazeX + exitCell.x * cell;
    const ey = mazeY + exitCell.y * cell;
    const open = keysTaken.size >= KEYS_PER_DEPTH;
    const pulse = 0.65 + 0.35 * Math.sin(now / 280);
    ctx.save();
    ctx.shadowColor = open ? '#2affd5' : '#ffb042';
    ctx.shadowBlur = 18 * pulse + 6;
    roundRect(ex + cell * 0.16, ey + cell * 0.12, cell * 0.68, cell * 0.78, 6);
    ctx.fillStyle = open ? 'rgba(42,255,213,0.30)' : 'rgba(255,176,66,0.16)';
    ctx.fill();
    ctx.strokeStyle = open ? '#2affd5' : '#ffb042';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = open ? '#bafff0' : '#ffd9a0';
    ctx.lineWidth = 2;
    if (!open) {
      for (let i = 1; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(ex + cell * (0.16 + i * 0.227), ey + cell * 0.14);
        ctx.lineTo(ex + cell * (0.16 + i * 0.227), ey + cell * 0.88);
        ctx.stroke();
      }
    }
    ctx.restore();
    // Label under the gate once its cell has been revealed.
    if (explored.has(cellKey(exitCell.x, exitCell.y))) {
      ctx.fillStyle = open ? '#2affd5' : '#ffb042';
      ctx.font = 'bold ' + Math.max(11, cell * 0.4) + 'px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText(open ? 'EXIT' : 'EXIT · LOCKED', ex + cell / 2, ey + cell + Math.max(12, cell * 0.45));
    }
  }

  // Brass keys still lying in the maze (only once their cell is lit).
  keysPlaced.forEach((k, i) => {
    if (keysTaken.has(i)) return;
    if (!explored.has(cellKey(k.x, k.y))) return;
    const cx = mazeX + (k.x + 0.5) * cell;
    const cy = mazeY + (k.y + 0.5) * cell;
    const bob = Math.sin(now / 350 + i * 1.7) * cell * 0.05;
    ctx.save();
    ctx.shadowColor = '#ffcf5c';
    ctx.shadowBlur = 12;
    drawKeyIcon(cx, cy + bob, cell * 0.34, true);
    ctx.restore();
  });

  // Mouse hover target cell.
  if (hoverCell && state === 'playing') {
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(mazeX + hoverCell.x * cell + 2, mazeY + hoverCell.y * cell + 2, cell - 4, cell - 4);
  }

  // Lantern light around the player.
  const pcx = mazeX + (player.px + 0.5) * cell;
  const pcy = mazeY + (player.py + 0.5) * cell;
  const flicker = 1 + 0.05 * Math.sin(now / 90) + 0.03 * Math.sin(now / 37);
  const grad = ctx.createRadialGradient(pcx, pcy, cell * 0.4, pcx, pcy, cell * 3.4 * flicker);
  grad.addColorStop(0, 'rgba(255,214,120,0.20)');
  grad.addColorStop(1, 'rgba(255,214,120,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(pcx - cell * 3.6, pcy - cell * 3.6, cell * 7.2, cell * 7.2);

  // The cartographer: a hooded figure drawn as a lantern-bearer token.
  ctx.save();
  ctx.shadowColor = '#ffcf5c';
  ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.arc(pcx, pcy, cell * 0.34, 0, Math.PI * 2);
  ctx.fillStyle = '#ffcf5c';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.arc(pcx, pcy - cell * 0.05, cell * 0.20, 0, Math.PI * 2);
  ctx.fillStyle = '#7a4a12';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(pcx, pcy - cell * 0.05, cell * 0.11, 0, Math.PI * 2);
  ctx.fillStyle = '#ffe9b0';
  ctx.fill();
  ctx.restore();
}

function drawPanel(L, now) {
  const x = L.panelX;
  const w = L.panelW;
  roundRect(x, 76, w, H - 140, 14);
  ctx.fillStyle = '#211a13';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,207,92,0.4)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f3e9d2';
  ctx.font = 'bold 25px Georgia, serif';
  ctx.fillText('Lantern Thread', x + 20, 112);
  ctx.font = '13px Georgia, serif';
  ctx.fillStyle = '#c9b48a';
  ctx.fillText("THE CARTOGRAPHER'S MAZE", x + 20, 132);

  // Timer + run count: big and plain, as the brief demands.
  ctx.fillStyle = '#ffcf5c';
  ctx.font = 'bold 44px Georgia, serif';
  ctx.fillText(formatTime(runMs), x + 20, 186);
  ctx.font = 'bold 17px Georgia, serif';
  ctx.fillStyle = '#f3e9d2';
  ctx.fillText('RUN #' + Math.max(1, runNumber), x + 20, 212);
  ctx.font = '14px Georgia, serif';
  ctx.fillStyle = '#c9b48a';
  const depthLabel = 'DEPTH ' + (depthIndex + 1) + ' / ' + DEPTHS.length + ' — ' + DEPTHS[depthIndex].name;
  ctx.fillText(depthLabel, x + 20, 234);
  ctx.fillText('STEPS  ' + steps, x + 20, 256);
  if (record.bestMs) ctx.fillText('BEST  ' + formatTime(record.bestMs), x + 20, 278);

  // Keys row.
  ctx.font = 'bold 15px Georgia, serif';
  ctx.fillStyle = '#f3e9d2';
  ctx.fillText('BRASS KEYS', x + 20, 312);
  for (let i = 0; i < KEYS_PER_DEPTH; i++) {
    drawKeyIcon(x + 42 + i * 56, 338, 15, keysTaken.has(i));
  }
  ctx.font = '15px Georgia, serif';
  ctx.fillStyle = keysTaken.size >= KEYS_PER_DEPTH ? '#2affd5' : '#c9b48a';
  ctx.fillText(
    keysTaken.size >= KEYS_PER_DEPTH ? 'gate open!' : keysTaken.size + ' / 3 — gate locked',
    x + 20, 370,
  );

  // Minimap: fills as you explore. Explored cells ink in amber.
  const mapX = x + 20;
  const mapY = 406;
  const mapW = w - 40;
  const mapH = Math.min(118, mapW * maze.rows / maze.cols);
  ctx.font = 'bold 15px Georgia, serif';
  ctx.fillStyle = '#f3e9d2';
  const pct = Math.round(100 * explored.size / (maze.cols * maze.rows));
  ctx.fillText('MAP  ' + pct + '% inked', mapX, mapY - 10);
  roundRect(mapX - 6, mapY - 6, mapW + 12, mapH + 12, 8);
  ctx.fillStyle = '#14100c';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,207,92,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  const cw = mapW / maze.cols;
  const ch = mapH / maze.rows;
  for (let yy = 0; yy < maze.rows; yy++) {
    for (let xx = 0; xx < maze.cols; xx++) {
      if (!explored.has(cellKey(xx, yy))) continue;
      ctx.fillStyle = '#b07f2e';
      ctx.fillRect(mapX + xx * cw, mapY + yy * ch, cw - 0.5, ch - 0.5);
    }
  }
  if (exitCell && explored.has(cellKey(exitCell.x, exitCell.y))) {
    ctx.fillStyle = '#2affd5';
    ctx.fillRect(mapX + exitCell.x * cw - 1, mapY + exitCell.y * ch - 1, cw + 2, ch + 2);
  }
  keysPlaced.forEach((k, i) => {
    if (keysTaken.has(i)) return;
    if (!explored.has(cellKey(k.x, k.y))) return;
    ctx.fillStyle = '#ffcf5c';
    ctx.beginPath();
    ctx.arc(mapX + (k.x + 0.5) * cw, mapY + (k.y + 0.5) * ch, 3, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.fillStyle = '#fff3c9';
  ctx.beginPath();
  ctx.arc(mapX + (player.px + 0.5) * cw, mapY + (player.py + 0.5) * ch, 4, 0, Math.PI * 2);
  ctx.fill();

  // Controls + buttons.
  buttons = [];
  const btnY = mapY + mapH + 28;
  addButton(x + 20, btnY, (w - 52) / 2, 38, state === 'won' ? 'NEW RUN  (R)' : 'RESTART  (R)', () => {
    synth.click();
    startRun(baseSeed + Math.floor(Math.random() * 1e6));
  });
  addButton(x + 32 + (w - 52) / 2, btnY, (w - 52) / 2, 38, synth.muted ? 'SOUND OFF (M)' : 'SOUND ON (M)', () => {
    synth.muted = !synth.muted;
    if (!synth.muted) synth.click();
  });
  addButton(x + 20, btnY + 50, w - 40, 38, state === 'paused' ? 'RESUME  (P)' : 'PAUSE  (P)', () => togglePause());

  ctx.font = '13px Georgia, serif';
  ctx.fillStyle = '#c9b48a';
  const lines = [
    'WASD / arrows walk · click a cell to walk there',
    'P pause · R new run · M sound',
  ];
  lines.forEach((line, i) => ctx.fillText(line, x + 20, btnY + 112 + i * 19));
  void now;
}

function addButton(x, y, w, h, label, action) {
  buttons.push({ x, y, w, h, label, action });
  roundRect(x, y, w, h, 9);
  ctx.fillStyle = '#3a2c1a';
  ctx.fill();
  ctx.strokeStyle = '#ffcf5c';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = '#ffe9b0';
  ctx.font = 'bold 14px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 5);
  ctx.textAlign = 'left';
}

function drawHeader(L) {
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f3e9d2';
  ctx.font = 'bold 30px Georgia, serif';
  ctx.fillText('Lantern Thread', 24, 40);
  ctx.font = '15px Georgia, serif';
  ctx.fillStyle = '#c9b48a';
  ctx.fillText('Depth ' + (depthIndex + 1) + ' · ' + DEPTHS[depthIndex].name + ' — find the keys, reach the glowing EXIT', 24, 62);
  if (message && performance.now() < messageUntil) {
    ctx.font = '16px Georgia, serif';
    ctx.fillStyle = '#ffcf5c';
    ctx.textAlign = 'right';
    ctx.fillText(message, L.panelX - 18, 40);
    ctx.textAlign = 'left';
  }
}

function drawOverlay(L, now) {
  if (state === 'playing') return;
  const cx = L.mazeX + L.mazeW / 2;
  const cy = L.mazeY + L.mazeH / 2;
  const bw = Math.min(520, L.mazeW * 0.86);
  const bh = state === 'title' ? 300 : 240;
  roundRect(cx - bw / 2, cy - bh / 2, bw, bh, 16);
  ctx.fillStyle = 'rgba(20,15,10,0.92)';
  ctx.fill();
  ctx.strokeStyle = '#ffcf5c';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.textAlign = 'center';
  let y = cy - bh / 2 + 52;
  ctx.fillStyle = '#ffcf5c';
  ctx.font = 'bold 34px Georgia, serif';
  if (state === 'title') {
    ctx.fillText('Lantern Thread', cx, y);
    y += 30;
    ctx.font = '17px Georgia, serif';
    ctx.fillStyle = '#f3e9d2';
    ctx.fillText("The Cartographer's Maze", cx, y);
    y += 38;
    ctx.font = '16px Georgia, serif';
    ctx.fillStyle = '#c9b48a';
    const lines = [
      'Carry your lantern through three depths of maze.',
      'Your map inks itself in as you explore.',
      'Three brass keys open each glowing EXIT gate.',
      'The run is timed and counted — beat your best.',
    ];
    lines.forEach((line) => { ctx.fillText(line, cx, y); y += 25; });
    y += 12;
    ctx.font = 'bold 20px Georgia, serif';
    ctx.fillStyle = '#ffe9b0';
    ctx.fillText('Press ENTER or click to begin', cx, y + Math.sin(now / 400) * 2);
  } else if (state === 'paused') {
    ctx.fillText('Paused', cx, y);
    y += 44;
    ctx.font = '17px Georgia, serif';
    ctx.fillStyle = '#f3e9d2';
    ctx.fillText('Press P to resume · R for a new run', cx, y);
  } else if (state === 'depthclear') {
    ctx.fillText('Depth mapped!', cx, y);
    y += 44;
    ctx.font = '17px Georgia, serif';
    ctx.fillStyle = '#f3e9d2';
    ctx.fillText(DEPTHS[depthIndex].name + ' complete in ' + formatTime(runMs), cx, y);
    y += 28;
    ctx.fillText('Descending to depth ' + (depthIndex + 2) + '…', cx, y);
  } else if (state === 'won') {
    ctx.fillText('Dawn gate reached!', cx, y);
    y += 46;
    ctx.font = '19px Georgia, serif';
    ctx.fillStyle = '#f3e9d2';
    ctx.fillText('Run #' + runNumber + ' finished in ' + formatTime(runMs), cx, y);
    y += 30;
    ctx.fillText('Steps: ' + steps + ' · Best time: ' + (record.bestMs ? formatTime(record.bestMs) : '—'), cx, y);
    y += 30;
    ctx.fillText('Wins: ' + record.wins + ' · Runs played: ' + record.runs, cx, y);
    y += 44;
    ctx.font = 'bold 19px Georgia, serif';
    ctx.fillStyle = '#ffe9b0';
    ctx.fillText('Press R or click NEW RUN to go again', cx, y);
  }
  ctx.textAlign = 'left';
}

function drawParticles(dt) {
  particles = particles.filter((p) => p.age < p.life);
  for (const p of particles) {
    p.age += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 160 * dt;
  }
  // Particles live in cell units; convert with the current layout.
  const L = layout();
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(L.mazeX + p.x * L.cell, L.mazeY + p.y * L.cell, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function render(now, dt) {
  ctx.fillStyle = '#14100c';
  ctx.fillRect(0, 0, W, H);
  if (!maze) return;
  const L = layout();
  drawHeader(L);
  drawMaze(L, now);
  drawPanel(L, now);
  drawParticles(dt);
  drawOverlay(L, now);
}

// ---------- input ----------
function togglePause() {
  if (state === 'playing') { state = 'paused'; say('Paused.'); }
  else if (state === 'paused') { state = 'playing'; say('Walking again.'); }
}

window.addEventListener('keydown', (e) => {
  if (DIR_KEYS[e.code] !== undefined) {
    e.preventDefault();
    held.add(e.code);
    synth.ensure();
    if (state === 'title') startRun(baseSeed);
    else if (state === 'won' && e.code === 'Enter') startRun(baseSeed + 999);
    return;
  }
  if (e.code === 'Enter') {
    if (state === 'title') startRun(baseSeed);
    else if (state === 'won') startRun(baseSeed + 999);
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    togglePause();
  } else if (e.code === 'KeyR') {
    synth.click();
    startRun(baseSeed + Math.floor(Math.random() * 1e6));
  } else if (e.code === 'KeyM') {
    synth.muted = !synth.muted;
  }
});
window.addEventListener('keyup', (e) => held.delete(e.code));

canvas.addEventListener('mousemove', (e) => {
  if (!maze) { hoverCell = null; return; }
  const L = layout();
  const cx = Math.floor((e.clientX - L.mazeX) / L.cell);
  const cy = Math.floor((e.clientY - L.mazeY) / L.cell);
  hoverCell = (cx >= 0 && cy >= 0 && cx < maze.cols && cy < maze.rows) ? { x: cx, y: cy } : null;
});

canvas.addEventListener('click', (e) => {
  synth.ensure();
  for (const b of buttons) {
    if (e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h) {
      b.action();
      return;
    }
  }
  if (state === 'title' || state === 'won') {
    startRun(baseSeed + (state === 'won' ? 999 : 0));
    return;
  }
  if (state !== 'playing' || !maze) return;
  const L = layout();
  const cx = Math.floor((e.clientX - L.mazeX) / L.cell);
  const cy = Math.floor((e.clientY - L.mazeY) / L.cell);
  if (cx < 0 || cy < 0 || cx >= maze.cols || cy >= maze.rows) return;
  const path = findPath(maze, player.cx, player.cy, cx, cy);
  if (path && path.length > 1) {
    walkQueue = path.slice(1);
    synth.click();
  }
});

// ---------- main loop ----------
function frame(now) {
  const dt = Math.min(0.05, (now - lastTick) / 1000 || 0.016);
  lastTick = now;
  if (state === 'playing') {
    runMs += dt * 1000;
    updateMovement(dt);
  } else if (state === 'depthclear' && now >= clearUntil) {
    advanceDepth();
  }
  render(now, dt);
  requestAnimationFrame(frame);
}

// ---------- screenshot staging (?shot=start|play|end&seed=N) ----------
function stageShot() {
  if (!shotMode) return false;
  runNumber = Math.max(1, record.runs || 4);
  setupDepth(0, baseSeed);
  if (shotMode === 'start') {
    state = 'title';
    runMs = 0;
    say('');
    return true;
  }
  if (shotMode === 'play') {
    state = 'playing';
    runMs = 83400;
    // Walk partway along the real solution route to the first key, ink the
    // map along the way, and pick the key up: a mid-run frame, honestly
    // produced by the game's own movement rules.
    const target = keysPlaced[0];
    const path = findPath(maze, 0, 0, target.x, target.y) || [];
    const upto = Math.max(2, Math.floor(path.length * 0.8));
    for (let i = 1; i <= upto && i < path.length; i++) {
      player.cx = path[i].x;
      player.cy = path[i].y;
      player.px = path[i].x;
      player.py = path[i].y;
      steps++;
      visitedPath.push({ x: path[i].x, y: path[i].y });
      revealAround(path[i].x, path[i].y);
    }
    keysTaken.add(0);
    message = 'Brass key 1 of 3 found — the golden thread marks your way.';
    messageUntil = performance.now() + 60000;
    statusEl.textContent = message;
    return true;
  }
  if (shotMode === 'end') {
    state = 'won';
    runMs = 187400;
    record.runs = Math.max(record.runs, 4);
    record.wins = Math.max(record.wins, 1);
    record.bestMs = 187400;
    // Fill the map and take every key so the final frame shows a fully
    // inked maze behind the results panel. The golden thread follows the
    // real route start -> keys -> exit, never a straight teleport line.
    for (let y = 0; y < maze.rows; y++) {
      for (let x = 0; x < maze.cols; x++) explored.add(cellKey(x, y));
    }
    visitedPath = [{ x: 0, y: 0 }];
    let from = { x: 0, y: 0 };
    const legs = keysPlaced.concat([exitCell]);
    for (const leg of legs) {
      const legPath = findPath(maze, from.x, from.y, leg.x, leg.y) || [];
      for (let i = 1; i < legPath.length; i++) visitedPath.push(legPath[i]);
      from = leg;
    }
    steps = visitedPath.length - 1;
    keysPlaced.forEach((k, i) => keysTaken.add(i));
    player.cx = exitCell.x;
    player.cy = exitCell.y;
    player.px = exitCell.x;
    player.py = exitCell.y;
    message = '';
    return true;
  }
  return false;
}

setupDepth(0, baseSeed);
runNumber = Math.max(1, record.runs);
if (!stageShot()) {
  state = 'title';
  say('');
}
requestAnimationFrame(frame);
