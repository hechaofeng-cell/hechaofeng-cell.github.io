type Point = [number, number];
type Curve = [Point, Point, Point];

const root: Point = [47, 85];
const fork: Point = [50, 49];
const trunk: Curve = [[47, 73], [58, 61], fork];
const branches = new Map<string, Curve>([
  ['english', [[44, 47], [40, 39], [27, 39]]],
  ['projects', [[51, 38], [62, 35], [70, 29]]],
  ['reading', [[57, 50], [68, 60], [77, 55]]],
  ['life', [[43, 54], [40, 58], [34, 67]]],
]);

function sampleCurve(start: Point, [first, second, end]: Curve): Point[] {
  return Array.from({ length: 25 }, (_, index) => {
    const t = index / 24;
    const rest = 1 - t;
    const a = rest ** 3;
    const b = 3 * rest ** 2 * t;
    const c = 3 * rest * t ** 2;
    const d = t ** 3;
    return [
      a * start[0] + b * first[0] + c * second[0] + d * end[0],
      a * start[1] + b * first[1] + c * second[1] + d * end[1],
    ];
  });
}

const trunkPoints = sampleCurve(root, trunk);
const paths = new Map([...branches].map(([topic, curve]) => [
  topic, [...trunkPoints, ...sampleCurve(fork, curve).slice(1)],
]));

export function initMemoryLight(disclosure: HTMLDetailsElement, reducedMotion: MediaQueryList) {
  const scene = disclosure.querySelector<HTMLElement>('[data-memory-scene]');
  const canvas = scene?.querySelector<HTMLCanvasElement>('[data-memory-light]');
  const context = canvas?.getContext('2d');
  if (!scene || !canvas || !context) return;

  const art = scene.querySelector<HTMLImageElement>('img');
  const context2d = context;
  const surface = canvas;
  let width = 0;
  let height = 0;
  let frame = 0;
  let started = 0;
  let activePaths: Point[][] = [];

  function position([x, y]: Point): Point {
    return [x * width / 100, y * height / 100];
  }

  function draw(now: number) {
    frame = 0;
    context2d.clearRect(0, 0, width, height);
    if (!disclosure.open || !width || !height || !art?.complete || !art.naturalWidth) return;
    const elapsed = reducedMotion.matches ? 1600 : now - started;
    const dark = document.documentElement.dataset.theme === 'dark';
    const [rootX, rootY] = position(root);

    for (const delay of [0, 180, 360]) {
      const age = (elapsed - delay) / 1070;
      if (age < 0 || age >= 1) continue;
      context2d.beginPath();
      context2d.ellipse(rootX, rootY, width * (.035 + .28 * age), height * (.009 + .048 * age), 0, 0, Math.PI * 2);
      context2d.strokeStyle = dark ? `rgba(230, 222, 167, ${.58 * (1 - age)})` : `rgba(89, 119, 99, ${.62 * (1 - age)})`;
      context2d.lineWidth = 1.15;
      context2d.stroke();
    }

    for (const path of activePaths) {
      const lastIndex = path.length - 1;
      const head = Math.min(elapsed / 880, 1) * lastIndex;
      const highlight = Math.max(0, 1 - Math.max(0, elapsed - 660) / 940);
      context2d.beginPath();
      context2d.moveTo(rootX, rootY);
      for (const point of path.slice(1, Math.floor(head) + 1)) {
        context2d.lineTo(...position(point));
      }
      context2d.lineCap = 'round';
      context2d.lineWidth = 1.5 + highlight * 1.6;
      context2d.shadowColor = '#ffc662';
      context2d.shadowBlur = highlight * 11;
      context2d.strokeStyle = dark
        ? `rgba(255, 214, 133, ${.52 + highlight * .44})`
        : `rgba(183, 117, 30, ${.58 + highlight * .38})`;
      context2d.stroke();
      context2d.shadowBlur = 0;

      if (highlight > 0) {
        for (const offset of [7, 4, 0]) {
          const progress = Math.max(0, head - offset);
          const index = Math.floor(progress);
          const [x, y] = path[index];
          const [nx, ny] = path[Math.min(index + 1, lastIndex)];
          const [px, py] = position([x + (nx - x) * (progress - index), y + (ny - y) * (progress - index)]);
          const glow = context2d.createRadialGradient(px, py, 0, px, py, 14 - offset);
          glow.addColorStop(0, `rgba(255, 251, 211, ${highlight})`);
          glow.addColorStop(.24, `rgba(255, 209, 107, ${highlight * .92})`);
          glow.addColorStop(1, 'rgba(255, 174, 50, 0)');
          context2d.fillStyle = glow;
          context2d.fillRect(px - 14, py - 14, 28, 28);
        }
      }
    }

    if (elapsed < 1600) frame = requestAnimationFrame(draw);
  }

  function redraw() {
    cancelAnimationFrame(frame);
    if (disclosure.open) frame = requestAnimationFrame(draw);
  }

  function illuminate(topics: string[]) {
    activePaths = topics.flatMap((topic) => {
      const path = paths.get(topic);
      return path ? [path] : [];
    });
    started = performance.now();
    redraw();
  }

  new ResizeObserver(([entry]) => {
    ({ width, height } = entry.contentRect);
    const density = Math.min(window.devicePixelRatio || 1, 2);
    surface.width = Math.round(width * density);
    surface.height = Math.round(height * density);
    context2d.setTransform(density, 0, 0, density, 0, 0);
    redraw();
  }).observe(scene);

  art?.addEventListener('load', () => {
    started = performance.now();
    redraw();
  });
  disclosure.addEventListener('toggle', () => {
    started = performance.now();
    redraw();
  });
  scene.addEventListener('pointerup', (event) => {
    if (event.target instanceof Element && !event.target.closest('button')) {
      started = performance.now();
      redraw();
    }
  });
  reducedMotion.addEventListener('change', redraw);
  new MutationObserver(redraw).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  const hint = disclosure.querySelector<HTMLElement>('[data-memory-hint]');
  if (hint) hint.hidden = false;

  return { illuminate };
}
