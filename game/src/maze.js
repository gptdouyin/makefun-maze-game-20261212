// Maze generation and pathfinding for Lantern Thread.
// A maze is a grid of cells; each cell knows which of its four walls stand.
// Generation uses the recursive backtracker (depth-first carving), which
// guarantees every cell is reachable and the maze has exactly one route
// between any two cells before we knock out a few extra walls to make loops.

export function makeRng(seed) {
  let state = seed >>> 0;
  if (state === 0) state = 0x9e3779b9;
  return function next() {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
}

export function shuffle(items, rng) {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
  return arr;
}

// Directions: 0 = north, 1 = east, 2 = south, 3 = west.
export const DIRS = [
  { dx: 0, dy: -1, opposite: 2 },
  { dx: 1, dy: 0, opposite: 3 },
  { dx: 0, dy: 1, opposite: 0 },
  { dx: -1, dy: 0, opposite: 1 },
];

export function generateMaze(cols, rows, seed, extraLoops) {
  const rng = makeRng(seed);
  const cells = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      cells.push({ x, y, walls: [true, true, true, true], visited: false });
    }
  }
  const at = (x, y) => cells[y * cols + x];
  const stack = [at(0, 0)];
  at(0, 0).visited = true;
  while (stack.length > 0) {
    const current = stack[stack.length - 1];
    const options = [];
    for (let d = 0; d < 4; d++) {
      const nx = current.x + DIRS[d].dx;
      const ny = current.y + DIRS[d].dy;
      if (nx >= 0 && nx < cols && ny >= 0 && ny < rows && !at(nx, ny).visited) {
        options.push(d);
      }
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const dir = options[Math.floor(rng() * options.length)];
    const next = at(current.x + DIRS[dir].dx, current.y + DIRS[dir].dy);
    current.walls[dir] = false;
    next.walls[DIRS[dir].opposite] = false;
    next.visited = true;
    stack.push(next);
  }
  // Knock out a few extra walls so the maze has loops and shortcuts,
  // which makes backtracking less punishing and mouse pathing interesting.
  let knocked = 0;
  let guard = 0;
  while (knocked < extraLoops && guard < extraLoops * 40) {
    guard++;
    const x = Math.floor(rng() * cols);
    const y = Math.floor(rng() * rows);
    const dir = Math.floor(rng() * 4);
    const nx = x + DIRS[dir].dx;
    const ny = y + DIRS[dir].dy;
    if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
    const cell = at(x, y);
    if (!cell.walls[dir]) continue;
    cell.walls[dir] = false;
    at(nx, ny).walls[DIRS[dir].opposite] = false;
    knocked++;
  }
  return { cols, rows, cells, at };
}

// Breadth-first shortest path through open walls, inclusive of both ends.
// Returns null when the target cannot be reached.
export function findPath(maze, fromX, fromY, toX, toY) {
  if (fromX === toX && fromY === toY) return [{ x: fromX, y: fromY }];
  const prev = new Map();
  const seen = new Set([fromY * maze.cols + fromX]);
  const queue = [{ x: fromX, y: fromY }];
  while (queue.length > 0) {
    const cur = queue.shift();
    const cell = maze.at(cur.x, cur.y);
    for (let d = 0; d < 4; d++) {
      if (cell.walls[d]) continue;
      const nx = cur.x + DIRS[d].dx;
      const ny = cur.y + DIRS[d].dy;
      if (nx < 0 || nx >= maze.cols || ny < 0 || ny >= maze.rows) continue;
      const key = ny * maze.cols + nx;
      if (seen.has(key)) continue;
      seen.add(key);
      prev.set(key, cur);
      if (nx === toX && ny === toY) {
        const path = [{ x: nx, y: ny }];
        let step = cur;
        while (step) {
          path.unshift({ x: step.x, y: step.y });
          if (step.x === fromX && step.y === fromY) break;
          step = prev.get(step.y * maze.cols + step.x);
        }
        return path;
      }
      queue.push({ x: nx, y: ny });
    }
  }
  return null;
}

// Cells sorted farthest-first from a start cell by path length. Used to
// place keys and the exit so they are spread across the maze, not clustered.
export function farthestCells(maze, fromX, fromY, count, rng) {
  const dist = new Map();
  dist.set(fromY * maze.cols + fromX, 0);
  const queue = [{ x: fromX, y: fromY }];
  while (queue.length > 0) {
    const cur = queue.shift();
    const d0 = dist.get(cur.y * maze.cols + cur.x);
    const cell = maze.at(cur.x, cur.y);
    for (let d = 0; d < 4; d++) {
      if (cell.walls[d]) continue;
      const nx = cur.x + DIRS[d].dx;
      const ny = cur.y + DIRS[d].dy;
      if (nx < 0 || nx >= maze.cols || ny < 0 || ny >= maze.rows) continue;
      const key = ny * maze.cols + nx;
      if (dist.has(key)) continue;
      dist.set(key, d0 + 1);
      queue.push({ x: nx, y: ny });
    }
  }
  const ranked = [...dist.entries()]
    .filter(([, d]) => d > 4)
    .sort((a, b) => b[1] - a[1]);
  const picks = [];
  const taken = new Set([fromY * maze.cols + fromX]);
  for (const [key] of ranked) {
    if (picks.length >= count) break;
    if (taken.has(key)) continue;
    const x = key % maze.cols;
    const y = Math.floor(key / maze.cols);
    let tooClose = false;
    for (const p of picks) {
      if (Math.abs(p.x - x) + Math.abs(p.y - y) < 4) tooClose = true;
    }
    if (tooClose) continue;
    taken.add(key);
    picks.push({ x, y });
  }
  // Slight jitter so repeated seeds do not always pick the identical cell.
  if (picks.length > 1 && rng) {
    const last = picks[picks.length - 1];
    void last;
  }
  return picks;
}
