/* Atmospheric craft: 5 page-specific interactive canvases, live quiet greeting, card spotlight, and scroll reveal */

type SceneKind = 'landscape' | 'blueprint' | 'arc' | 'rain' | 'orbit';

interface Pulse {
  x: number;
  y: number;
  born: number;
  strength: number;
}

interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  phase: number;
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
}

interface ArcShot {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  apex: number;
  born: number;
  duration: number;
}

interface NodeDot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
}

function isDarkTheme(): boolean {
  return document.documentElement.dataset.theme === 'dark';
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/* ---------- 1. Quiet live time-of-day greeting ---------- */

function initLiveGreeting() {
  const el = document.querySelector<HTMLElement>('[data-live-greeting]');
  if (!el) return;

  const update = () => {
    const now = new Date();
    const h = now.getHours();
    const m = String(now.getMinutes()).padStart(2, '0');
    const hh = String(h).padStart(2, '0');
    const greeting = h < 6 ? 'Quiet night'
      : h < 12 ? 'Good morning'
      : h < 18 ? 'Good afternoon'
      : h < 23 ? 'Good evening'
      : 'Quiet night';
    el.textContent = `${greeting} · ${hh}:${m}`;
  };

  update();
  window.setInterval(update, 30_000);
}

/* ---------- 2. Multi-scene interactive living canvases ---------- */

function initAmbientCanvas() {
  const canvas = document.querySelector<HTMLCanvasElement>('[data-ambient-canvas]');
  const stage = canvas?.closest<HTMLElement>('[data-hero-stage]');
  if (!canvas || !stage) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const rawScene = canvas.dataset.scene;
  const scene: SceneKind = (rawScene === 'blueprint' || rawScene === 'arc' || rawScene === 'rain' || rawScene === 'orbit')
    ? rawScene
    : 'landscape';

  const hint = stage.querySelector<HTMLElement>('[data-canvas-hint]');
  let width = 0;
  let height = 0;
  let dpr = 1;
  let raf = 0;
  let visible = true;
  const reduced = prefersReducedMotion();

  const pointer = { x: 0.72, y: 0.45, tx: 0.72, ty: 0.45, active: false, energy: 0 };
  const pulses: Pulse[] = [];
  const motes: Mote[] = [];
  const drops: RainDrop[] = [];
  const arcs: ArcShot[] = [];
  const nodes: NodeDot[] = [];

  function seedScene() {
    motes.length = 0;
    drops.length = 0;
    nodes.length = 0;

    if (scene === 'landscape') {
      const count = Math.max(18, Math.min(44, Math.floor((width * height) / 22000)));
      for (let i = 0; i < count; i++) {
        motes.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.16,
          vy: -0.05 - Math.random() * 0.14,
          r: 0.7 + Math.random() * 1.45,
          alpha: 0.18 + Math.random() * 0.45,
          phase: Math.random() * Math.PI * 2,
        });
      }
    } else if (scene === 'blueprint') {
      const count = Math.max(16, Math.min(34, Math.floor(width / 42)));
      for (let i = 0; i < count; i++) {
        nodes.push({
          x: width * (0.34 + Math.random() * 0.64),
          y: height * (0.12 + Math.random() * 0.76),
          vx: (Math.random() - 0.5) * 0.24,
          vy: (Math.random() - 0.5) * 0.18,
          r: 1.4 + Math.random() * 1.8,
          phase: Math.random() * Math.PI * 2,
        });
      }
    } else if (scene === 'rain') {
      const count = Math.max(24, Math.min(60, Math.floor(width / 24)));
      for (let i = 0; i < count; i++) {
        drops.push({
          x: Math.random() * (width + 140) - 60,
          y: Math.random() * height,
          len: 18 + Math.random() * 34,
          speed: 1.2 + Math.random() * 1.8,
          alpha: 0.12 + Math.random() * 0.24,
        });
      }
    } else if (scene === 'arc') {
      const count = Math.max(12, Math.min(24, Math.floor(width / 64)));
      for (let i = 0; i < count; i++) {
        motes.push({
          x: width * (0.42 + Math.random() * 0.56),
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.12,
          vy: -0.08 - Math.random() * 0.12,
          r: 2.2 + Math.random() * 2.8,
          alpha: 0.12 + Math.random() * 0.2,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }
  }

  function resize() {
    const rect = stage!.getBoundingClientRect();
    width = Math.max(320, Math.round(rect.width));
    height = Math.max(220, Math.round(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas!.width = Math.round(width * dpr);
    canvas!.height = Math.round(height * dpr);
    canvas!.style.width = `${width}px`;
    canvas!.style.height = `${height}px`;
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    seedScene();
    if (reduced) draw(performance.now());
  }

  function dismissHint() {
    if (hint && !hint.dataset.dismissed) {
      hint.dataset.dismissed = 'true';
    }
  }

  stage.addEventListener('pointermove', (e) => {
    const rect = stage.getBoundingClientRect();
    pointer.tx = (e.clientX - rect.left) / Math.max(1, width);
    pointer.ty = (e.clientY - rect.top) / Math.max(1, height);
    pointer.active = true;
    dismissHint();
  });

  stage.addEventListener('pointerleave', () => {
    pointer.active = false;
  });

  stage.addEventListener('pointerdown', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('a, button, input, dialog')) return;
    const rect = stage.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;

    pulses.push({ x: cx, y: cy, born: performance.now(), strength: 1.15 });
    if (pulses.length > 6) pulses.shift();

    if (scene === 'arc') {
      const dir = cx < width * 0.65 ? 1 : -1;
      const span = Math.min(340, Math.max(170, width * 0.24));
      arcs.push({
        x0: cx,
        y0: cy,
        x1: Math.max(30, Math.min(width - 30, cx + dir * span)),
        y1: Math.min(height - 20, cy + 28 + Math.random() * 44),
        apex: Math.max(18, cy - 80 - Math.random() * 55),
        born: performance.now(),
        duration: 1.55,
      });
      if (arcs.length > 5) arcs.shift();
    }
    dismissHint();
  });

  function drawAmbientWash(t: number, dark: boolean, px: number, py: number) {
    const lightX = width * (0.76 + Math.sin(t * 0.45) * 0.04);
    const lightY = height * (0.28 + Math.cos(t * 0.35) * 0.06);
    const wash = ctx!.createRadialGradient(lightX, lightY, 10, lightX, lightY, Math.max(width, height) * 0.58);
    if (dark) {
      wash.addColorStop(0, 'rgba(130, 168, 150, 0.13)');
      wash.addColorStop(0.45, 'rgba(104, 134, 128, 0.05)');
      wash.addColorStop(1, 'rgba(22, 23, 22, 0)');
    } else {
      wash.addColorStop(0, 'rgba(74, 107, 93, 0.10)');
      wash.addColorStop(0.45, 'rgba(196, 174, 138, 0.075)');
      wash.addColorStop(1, 'rgba(250, 248, 244, 0)');
    }
    ctx!.fillStyle = wash;
    ctx!.fillRect(0, 0, width, height);

    if (pointer.energy > 0.01) {
      const haloR = Math.min(width, height) * 0.42;
      const halo = ctx!.createRadialGradient(px, py, 0, px, py, haloR);
      if (dark) {
        halo.addColorStop(0, `rgba(146, 186, 166, ${0.11 * pointer.energy})`);
        halo.addColorStop(1, 'rgba(146, 186, 166, 0)');
      } else {
        halo.addColorStop(0, `rgba(74, 107, 93, ${0.085 * pointer.energy})`);
        halo.addColorStop(1, 'rgba(74, 107, 93, 0)');
      }
      ctx!.fillStyle = halo;
      ctx!.fillRect(0, 0, width, height);
    }
  }

  /* ---- Scene A: Home — Silk ink-mountain contours + ripples ---- */
  function drawLandscape(now: number, t: number, dark: boolean, px: number, py: number) {
    const lines = width < 640 ? 12 : 19;
    const stepX = width < 640 ? 16 : 12;
    const baseTop = height * 0.14;
    const baseSpan = height * 0.78;

    for (let i = 0; i < lines; i++) {
      const progress = i / (lines - 1);
      const yAnchor = baseTop + progress * baseSpan;
      const distFromCenter = Math.abs(progress - 0.5);
      const emphasis = Math.max(0.22, 1 - distFromCenter * 1.25);
      const isAccent = i % 3 === 1;
      const isRidge = i === 5 || i === 10 || i === 14;

      const cols = Math.ceil(width / stepX) + 1;
      const pts: { x: number; y: number }[] = [];

      for (let c = 0; c <= cols; c++) {
        const x = c * stepX;
        const nx = x / width;
        const rightFocus = Math.exp(-Math.pow((nx - 0.74) / 0.28, 2));
        const swell = (26 + rightFocus * 54) * Math.sin(nx * 3.6 + t * (0.9 + progress * 0.32) + progress * 2.7);
        const rippleHarmonic = (8 + rightFocus * 16) * Math.cos(nx * 8.4 - t * 0.7 + progress * 4.8);
        const ridgeLift = -rightFocus * (22 + Math.sin(progress * Math.PI) * 34);
        const tilt = (nx - 0.5) * (height * 0.09) * (0.55 - progress);
        let y = yAnchor + swell * 0.55 + rippleHarmonic * 0.5 + ridgeLift + tilt;

        if (pointer.energy > 0.01) {
          const dx = x - px;
          const dy = y - py;
          const dist2 = dx * dx + dy * dy;
          const radius = 210;
          if (dist2 < radius * radius) {
            const dist = Math.sqrt(dist2);
            const falloff = Math.cos((dist / radius) * Math.PI * 0.5);
            const push = falloff * falloff * 34 * pointer.energy;
            y += (dy >= 0 ? 1 : -1) * push * 0.75 - falloff * 10 * pointer.energy;
          }
        }

        for (let r = 0; r < pulses.length; r++) {
          const rp = pulses[r];
          const age = (now - rp.born) / 1000;
          if (age > 2.6) continue;
          const ringRadius = age * 270;
          const dx = x - rp.x;
          const dy = y - rp.y;
          const d = Math.sqrt(dx * dx + dy * dy);
          const band = Math.abs(d - ringRadius);
          if (band < 82) {
            const decay = (1 - age / 2.6) * rp.strength;
            const wave = Math.sin((1 - band / 82) * Math.PI) * 20 * decay;
            y += (dy >= 0 ? 1 : -1) * wave;
          }
        }
        pts.push({ x, y });
      }

      ctx!.beginPath();
      ctx!.moveTo(pts[0].x, pts[0].y);
      for (let c = 1; c < pts.length - 1; c++) {
        const mx = (pts[c].x + pts[c + 1].x) * 0.5;
        const my = (pts[c].y + pts[c + 1].y) * 0.5;
        ctx!.quadraticCurveTo(pts[c].x, pts[c].y, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx!.lineTo(last.x, last.y);

      const alpha = (isAccent ? 0.34 : 0.16) * emphasis;
      ctx!.strokeStyle = dark
        ? (isAccent ? `rgba(130, 168, 150, ${alpha.toFixed(3)})` : `rgba(224, 220, 210, ${alpha.toFixed(3)})`)
        : (isAccent ? `rgba(74, 107, 93, ${alpha.toFixed(3)})` : `rgba(108, 98, 82, ${alpha.toFixed(3)})`);
      ctx!.lineWidth = isRidge ? 1.45 : isAccent ? 1.15 : 0.8;
      ctx!.stroke();

      if (isRidge && pts.length > 1) {
        ctx!.lineTo(width, height);
        ctx!.lineTo(0, height);
        ctx!.closePath();
        const veil = ctx!.createLinearGradient(0, yAnchor - 45, 0, Math.min(height, yAnchor + 140));
        if (dark) {
          veil.addColorStop(0, 'rgba(130, 168, 150, 0.065)');
          veil.addColorStop(1, 'rgba(22, 23, 22, 0)');
        } else {
          veil.addColorStop(0, 'rgba(74, 107, 93, 0.055)');
          veil.addColorStop(1, 'rgba(250, 248, 244, 0)');
        }
        ctx!.fillStyle = veil;
        ctx!.fill();
      }
    }

    drawRipples(now, dark);

    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      if (!reduced) {
        m.x += m.vx + Math.sin(t + m.phase) * 0.08;
        m.y += m.vy;
        if (m.y < -10) { m.y = height + 10; m.x = Math.random() * width; }
        if (m.x < -10) m.x = width + 10;
        if (m.x > width + 10) m.x = -10;
      }
      const twinkle = 0.65 + 0.35 * Math.sin(t * 2.4 + m.phase);
      const a = m.alpha * twinkle * (dark ? 0.78 : 0.42);
      ctx!.beginPath();
      ctx!.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx!.fillStyle = dark ? `rgba(188, 212, 198, ${a.toFixed(3)})` : `rgba(74, 107, 93, ${a.toFixed(3)})`;
      ctx!.fill();
    }
  }

  /* ---- Scene B: Projects — Architectural blueprint dot grid + connected nodes ---- */
  function drawBlueprint(now: number, t: number, dark: boolean, px: number, py: number) {
    const gap = 36;
    const cols = Math.ceil(width / gap);
    const rows = Math.ceil(height / gap);

    // Subtle engineering coordinate dots & crosshairs
    for (let r = 1; r < rows; r++) {
      for (let c = 1; c < cols; c++) {
        const x = c * gap;
        const y = r * gap;
        const nx = x / width;
        const rightBias = 0.25 + 0.75 * Math.min(1, Math.max(0, (nx - 0.15) / 0.75));
        let boost = 0;

        if (pointer.energy > 0.01) {
          const d = Math.hypot(x - px, y - py);
          if (d < 150) boost = Math.max(boost, (1 - d / 150) * pointer.energy);
        }
        for (const p of pulses) {
          const age = (now - p.born) / 1000;
          if (age > 2.2) continue;
          const d = Math.hypot(x - p.x, y - p.y);
          const band = Math.abs(d - age * 290);
          if (band < 48) boost = Math.max(boost, (1 - band / 48) * (1 - age / 2.2));
        }

        const alpha = (0.09 + boost * 0.42) * rightBias;
        ctx!.fillStyle = dark
          ? (boost > 0.15 ? `rgba(130, 168, 150, ${alpha.toFixed(3)})` : `rgba(210, 206, 196, ${alpha.toFixed(3)})`)
          : (boost > 0.15 ? `rgba(74, 107, 93, ${alpha.toFixed(3)})` : `rgba(110, 100, 86, ${alpha.toFixed(3)})`);

        if ((r + c) % 7 === 0 || boost > 0.45) {
          const s = 3 + boost * 2.5;
          ctx!.strokeStyle = ctx!.fillStyle;
          ctx!.lineWidth = 0.85;
          ctx!.beginPath();
          ctx!.moveTo(x - s, y); ctx!.lineTo(x + s, y);
          ctx!.moveTo(x, y - s); ctx!.lineTo(x, y + s);
          ctx!.stroke();
        } else {
          ctx!.beginPath();
          ctx!.arc(x, y, 1 + boost * 1.1, 0, Math.PI * 2);
          ctx!.fill();
        }
      }
    }

    // Floating geometric constellation nodes on right half
    const minX = width * 0.3;
    for (const n of nodes) {
      if (!reduced) {
        n.x += n.vx + Math.sin(t + n.phase) * 0.06;
        n.y += n.vy + Math.cos(t * 0.8 + n.phase) * 0.05;
        if (n.x < minX) { n.x = minX; n.vx = Math.abs(n.vx); }
        if (n.x > width - 16) { n.x = width - 16; n.vx = -Math.abs(n.vx); }
        if (n.y < 16) { n.y = 16; n.vy = Math.abs(n.vy); }
        if (n.y > height - 16) { n.y = height - 16; n.vy = -Math.abs(n.vy); }
      }
    }

    const linkDist = 135;
    ctx!.lineWidth = 0.85;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < linkDist) {
          const alpha = (1 - d / linkDist) * (dark ? 0.28 : 0.24);
          ctx!.strokeStyle = dark ? `rgba(130, 168, 150, ${alpha.toFixed(3)})` : `rgba(74, 107, 93, ${alpha.toFixed(3)})`;
          ctx!.beginPath();
          ctx!.moveTo(a.x, a.y);
          ctx!.lineTo(b.x, b.y);
          ctx!.stroke();
        }
      }
      if (pointer.energy > 0.02) {
        const dp = Math.hypot(a.x - px, a.y - py);
        if (dp < 170) {
          const alpha = (1 - dp / 170) * 0.45 * pointer.energy;
          ctx!.strokeStyle = dark ? `rgba(130, 168, 150, ${alpha.toFixed(3)})` : `rgba(74, 107, 93, ${alpha.toFixed(3)})`;
          ctx!.beginPath();
          ctx!.moveTo(a.x, a.y);
          ctx!.lineTo(px, py);
          ctx!.stroke();
        }
      }
    }

    for (const n of nodes) {
      const glow = 0.55 + 0.45 * Math.sin(t * 2 + n.phase);
      ctx!.beginPath();
      ctx!.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx!.fillStyle = dark
        ? `rgba(154, 194, 174, ${(0.45 * glow).toFixed(3)})`
        : `rgba(74, 107, 93, ${(0.42 * glow).toFixed(3)})`;
      ctx!.fill();
    }

    drawRipples(now, dark);
  }

  /* ---- Scene C: Shelf — Graceful badminton shuttlecock arcs & floating book-diamond motes ---- */
  function drawArcs(now: number, t: number, dark: boolean, px: number, py: number) {
    // 5 poetic ambient shuttlecock / page-turn parabolic arcs sweeping across the right canvas
    const ambientCount = 5;
    for (let i = 0; i < ambientCount; i++) {
      const k = i / (ambientCount - 1);
      const x0 = width * (0.36 + k * 0.12);
      const y0 = height * (0.86 - k * 0.08);
      const x1 = width * (0.76 + k * 0.22);
      const y1 = height * (0.78 - k * 0.12);
      const swayX = Math.sin(t * 0.9 + i * 1.4) * 28 + (pointer.active ? (px - width * 0.7) * 0.14 * pointer.energy : 0);
      const swayY = Math.cos(t * 0.75 + i * 1.1) * 16 + (pointer.active ? (py - height * 0.4) * 0.18 * pointer.energy : 0);
      const cx = (x0 + x1) * 0.5 + swayX;
      const cy = height * (0.04 + k * 0.24) - 42 + swayY;

      ctx!.beginPath();
      ctx!.moveTo(x0, y0);
      ctx!.quadraticCurveTo(cx, cy, x1, y1);
      const isMain = i === 1 || i === 3;
      const alpha = isMain ? (dark ? 0.34 : 0.32) : (dark ? 0.16 : 0.15);
      ctx!.strokeStyle = isMain
        ? (dark ? `rgba(130, 168, 150, ${alpha})` : `rgba(74, 107, 93, ${alpha})`)
        : (dark ? `rgba(220, 215, 205, ${alpha})` : `rgba(120, 108, 90, ${alpha})`);
      ctx!.lineWidth = isMain ? 1.25 : 0.85;
      ctx!.setLineDash(isMain ? [] : [4, 6]);
      ctx!.stroke();
      ctx!.setLineDash([]);

      // Moving shuttlecock / light bead gliding gently along the main arcs
      if (isMain) {
        const u = ((t * 0.32 + i * 0.37) % 1);
        const inv = 1 - u;
        const bx = inv * inv * x0 + 2 * inv * u * cx + u * u * x1;
        const by = inv * inv * y0 + 2 * inv * u * cy + u * u * y1;
        const beadAlpha = Math.sin(u * Math.PI) * (dark ? 0.85 : 0.72);
        ctx!.beginPath();
        ctx!.arc(bx, by, 2.8, 0, Math.PI * 2);
        ctx!.fillStyle = dark
          ? `rgba(164, 204, 184, ${beadAlpha.toFixed(3)})`
          : `rgba(74, 107, 93, ${beadAlpha.toFixed(3)})`;
        ctx!.fill();
      }
    }

    // Click-launched interactive shuttlecock flight arcs
    for (let i = arcs.length - 1; i >= 0; i--) {
      const a = arcs[i];
      const age = (now - a.born) / 1000;
      if (age > a.duration + 0.8) {
        arcs.splice(i, 1);
        continue;
      }
      const p = Math.min(1, age / a.duration);
      const fade = age > a.duration ? Math.max(0, 1 - (age - a.duration) / 0.8) : 1;
      const cx = (a.x0 + a.x1) * 0.5;
      const cy = a.apex;

      ctx!.beginPath();
      const steps = 28;
      const limit = Math.max(1, Math.floor(steps * p));
      for (let s = 0; s <= limit; s++) {
        const u = s / steps;
        const inv = 1 - u;
        const x = inv * inv * a.x0 + 2 * inv * u * cx + u * u * a.x1;
        const y = inv * inv * a.y0 + 2 * inv * u * cy + u * u * a.y1;
        if (s === 0) ctx!.moveTo(x, y);
        else ctx!.lineTo(x, y);
      }
      ctx!.strokeStyle = dark
        ? `rgba(130, 168, 150, ${(0.55 * fade).toFixed(3)})`
        : `rgba(74, 107, 93, ${(0.52 * fade).toFixed(3)})`;
      ctx!.lineWidth = 1.4;
      ctx!.stroke();

      const inv = 1 - p;
      const hx = inv * inv * a.x0 + 2 * inv * p * cx + p * p * a.x1;
      const hy = inv * inv * a.y0 + 2 * inv * p * cy + p * p * a.y1;
      ctx!.beginPath();
      ctx!.arc(hx, hy, 3.4, 0, Math.PI * 2);
      ctx!.fillStyle = dark
        ? `rgba(182, 218, 198, ${(0.9 * fade).toFixed(3)})`
        : `rgba(74, 107, 93, ${(0.85 * fade).toFixed(3)})`;
      ctx!.fill();
    }

    // Subtle floating book-page diamond motes
    for (const m of motes) {
      if (!reduced) {
        m.y += m.vy;
        m.x += Math.sin(t + m.phase) * 0.12;
        if (m.y < -12) { m.y = height + 12; m.x = width * (0.42 + Math.random() * 0.56); }
      }
      ctx!.save();
      ctx!.translate(m.x, m.y);
      ctx!.rotate(Math.PI / 4 + Math.sin(t + m.phase) * 0.25);
      ctx!.strokeStyle = dark
        ? `rgba(130, 168, 150, ${(m.alpha * 1.1).toFixed(3)})`
        : `rgba(74, 107, 93, ${(m.alpha * 1.05).toFixed(3)})`;
      ctx!.lineWidth = 0.85;
      ctx!.strokeRect(-m.r, -m.r, m.r * 2, m.r * 2);
      ctx!.restore();
    }
  }

  /* ---- Scene D: Log — Quiet window rain & notebook ruling lines + ink bloom ---- */
  function drawRain(now: number, dark: boolean, px: number, py: number) {
    // Faint letter-paper horizontal guide lines
    const lineStep = 34;
    ctx!.lineWidth = 0.7;
    ctx!.strokeStyle = dark ? 'rgba(220, 216, 206, 0.045)' : 'rgba(118, 108, 92, 0.06)';
    for (let y = lineStep; y < height; y += lineStep) {
      ctx!.beginPath();
      ctx!.moveTo(0, y);
      ctx!.lineTo(width, y);
      ctx!.stroke();
    }

    // Slanted calm window rain threads gently deflecting around cursor
    const slant = -0.22;
    for (const d of drops) {
      if (!reduced) {
        d.y += d.speed;
        d.x += d.speed * slant;
        if (d.y - d.len > height) {
          d.y = -d.len - Math.random() * 40;
          d.x = Math.random() * (width + 140) - 40;
        }
      }
      let deflectX = 0;
      if (pointer.energy > 0.02) {
        const dx = d.x - px;
        const dy = d.y - py;
        const dist = Math.hypot(dx, dy);
        if (dist < 130 && dist > 1) {
          const push = (1 - dist / 130) * 26 * pointer.energy;
          deflectX = (dx / dist) * push;
        }
      }
      const nx = d.x / width;
      const rightWeight = 0.35 + 0.65 * Math.min(1, Math.max(0, (nx - 0.1) / 0.85));
      const a = d.alpha * rightWeight * (dark ? 1.1 : 1);
      ctx!.beginPath();
      ctx!.moveTo(d.x + deflectX, d.y);
      ctx!.lineTo(d.x + deflectX + d.len * slant, d.y + d.len);
      ctx!.strokeStyle = dark
        ? `rgba(146, 184, 166, ${a.toFixed(3)})`
        : `rgba(74, 107, 93, ${a.toFixed(3)})`;
      ctx!.lineWidth = 0.95;
      ctx!.stroke();
    }

    // Soft ink-drop bloom on click
    for (let r = pulses.length - 1; r >= 0; r--) {
      const rp = pulses[r];
      const age = (now - rp.born) / 1000;
      if (age > 2.6) { pulses.splice(r, 1); continue; }
      const fade = (1 - age / 2.6) * (1 - age / 2.6);
      const radius = 14 + age * 115;
      const bloom = ctx!.createRadialGradient(rp.x, rp.y, 0, rp.x, rp.y, radius);
      if (dark) {
        bloom.addColorStop(0, `rgba(130, 168, 150, ${(0.18 * fade).toFixed(3)})`);
        bloom.addColorStop(0.7, `rgba(130, 168, 150, ${(0.06 * fade).toFixed(3)})`);
        bloom.addColorStop(1, 'rgba(22, 23, 22, 0)');
      } else {
        bloom.addColorStop(0, `rgba(74, 107, 93, ${(0.14 * fade).toFixed(3)})`);
        bloom.addColorStop(0.7, `rgba(74, 107, 93, ${(0.05 * fade).toFixed(3)})`);
        bloom.addColorStop(1, 'rgba(250, 248, 244, 0)');
      }
      ctx!.fillStyle = bloom;
      ctx!.beginPath();
      ctx!.arc(rp.x, rp.y, radius, 0, Math.PI * 2);
      ctx!.fill();

      ctx!.beginPath();
      ctx!.arc(rp.x, rp.y, radius * 0.92, 0, Math.PI * 2);
      ctx!.strokeStyle = dark
        ? `rgba(130, 168, 150, ${(0.28 * fade).toFixed(3)})`
        : `rgba(74, 107, 93, ${(0.24 * fade).toFixed(3)})`;
      ctx!.lineWidth = 0.9;
      ctx!.stroke();
    }
  }

  /* ---- Scene E: About — Quiet concentric growth rings / orbital arcs ---- */
  function drawOrbit(now: number, t: number, dark: boolean, px: number, py: number) {
    const shiftX = pointer.energy * (px - width * 0.72) * 0.08;
    const shiftY = pointer.energy * (py - height * 0.5) * 0.08;
    const cx = width * 0.78 + shiftX;
    const cy = height * 0.52 + shiftY;
    const maxR = Math.min(width * 0.34, height * 0.92);

    let pulseBoost = 0;
    for (let r = pulses.length - 1; r >= 0; r--) {
      const age = (now - pulses[r].born) / 1000;
      if (age > 2.2) { pulses.splice(r, 1); continue; }
      pulseBoost += Math.sin((age / 2.2) * Math.PI) * (1 - age / 2.2) * 14;
    }

    const rings = 6;
    for (let i = 1; i <= rings; i++) {
      const k = i / rings;
      const r = maxR * k + pulseBoost * k;
      const isAccent = i === 2 || i === 4;
      const alpha = isAccent ? (dark ? 0.32 : 0.28) : (dark ? 0.14 : 0.13);

      ctx!.beginPath();
      ctx!.arc(cx, cy, Math.max(8, r), 0, Math.PI * 2);
      ctx!.strokeStyle = isAccent
        ? (dark ? `rgba(130, 168, 150, ${alpha})` : `rgba(74, 107, 93, ${alpha})`)
        : (dark ? `rgba(220, 215, 205, ${alpha})` : `rgba(116, 106, 90, ${alpha})`);
      ctx!.lineWidth = isAccent ? 1.15 : 0.8;
      if (i % 2 === 1) ctx!.setLineDash([3, 7]);
      ctx!.stroke();
      ctx!.setLineDash([]);

      // 4 quiet orbiting satellites symbolizing Code, Badminton, Reading, English
      if (i >= 2 && i <= 5) {
        const angle = t * (0.45 - k * 0.18) * (i % 2 === 0 ? 1 : -1) + i * 1.7;
        const sx = cx + Math.cos(angle) * r;
        const sy = cy + Math.sin(angle) * r;

        // Delicate arc trail behind satellite
        ctx!.beginPath();
        ctx!.arc(cx, cy, Math.max(8, r), angle - 0.32 * (i % 2 === 0 ? 1 : -1), angle, i % 2 !== 0);
        ctx!.strokeStyle = dark ? 'rgba(154, 194, 174, 0.5)' : 'rgba(74, 107, 93, 0.45)';
        ctx!.lineWidth = 1.5;
        ctx!.stroke();

        ctx!.beginPath();
        ctx!.arc(sx, sy, i === 2 || i === 4 ? 3 : 2.2, 0, Math.PI * 2);
        ctx!.fillStyle = dark ? 'rgba(176, 212, 194, 0.85)' : 'rgba(74, 107, 93, 0.78)';
        ctx!.fill();
      }
    }

    // Center quiet sun/star core
    ctx!.beginPath();
    ctx!.arc(cx, cy, 3.5, 0, Math.PI * 2);
    ctx!.fillStyle = dark ? 'rgba(130, 168, 150, 0.65)' : 'rgba(74, 107, 93, 0.55)';
    ctx!.fill();
  }

  function drawRipples(now: number, dark: boolean) {
    for (let r = pulses.length - 1; r >= 0; r--) {
      const rp = pulses[r];
      const age = (now - rp.born) / 1000;
      if (age > 2.6) { pulses.splice(r, 1); continue; }
      const fade = (1 - age / 2.6) * (1 - age / 2.6);
      for (const offset of [0, 0.18]) {
        const subAge = age - offset;
        if (subAge <= 0) continue;
        const radius = 10 + subAge * 245;
        const alpha = fade * (offset === 0 ? 0.42 : 0.22) * (dark ? 1.1 : 1);
        ctx!.beginPath();
        ctx!.arc(rp.x, rp.y, radius, 0, Math.PI * 2);
        ctx!.strokeStyle = dark
          ? `rgba(130, 168, 150, ${alpha.toFixed(3)})`
          : `rgba(74, 107, 93, ${alpha.toFixed(3)})`;
        ctx!.lineWidth = offset === 0 ? 1.15 : 0.8;
        ctx!.stroke();
      }
    }
  }

  function draw(now: number) {
    const t = now * 0.00042;
    const dark = isDarkTheme();

    const ease = 0.055;
    pointer.x += (pointer.tx - pointer.x) * ease;
    pointer.y += (pointer.ty - pointer.y) * ease;
    pointer.energy += ((pointer.active ? 1 : 0) - pointer.energy) * 0.04;

    const px = pointer.x * width;
    const py = pointer.y * height;

    ctx!.clearRect(0, 0, width, height);
    drawAmbientWash(t, dark, px, py);

    if (scene === 'landscape') drawLandscape(now, t, dark, px, py);
    else if (scene === 'blueprint') drawBlueprint(now, t, dark, px, py);
    else if (scene === 'arc') drawArcs(now, t, dark, px, py);
    else if (scene === 'rain') drawRain(now, dark, px, py);
    else drawOrbit(now, t, dark, px, py);
  }

  function loop(now: number) {
    if (!visible || reduced) return;
    draw(now);
    raf = window.requestAnimationFrame(loop);
  }

  function start() {
    if (reduced) { draw(performance.now()); return; }
    if (!raf && visible) raf = window.requestAnimationFrame(loop);
  }

  function stop() {
    if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
  }

  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(stage);

  const io = new IntersectionObserver((entries) => {
    visible = entries[0]?.isIntersecting ?? true;
    if (visible) start();
    else stop();
  }, { threshold: 0.02 });
  io.observe(stage);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else if (visible) start();
  });

  const mo = new MutationObserver(() => {
    if (reduced) draw(performance.now());
  });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  start();
}

/* ---------- 3. Tactile card cursor spotlight ---------- */

function initCardSpotlight() {
  if (window.matchMedia('(hover: none)').matches) return;
  const selector = '.card, .entry-grid > li, .log-timeline-card';

  document.addEventListener('pointermove', (e) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(selector);
    if (!target) return;
    const rect = target.getBoundingClientRect();
    target.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    target.style.setProperty('--my', `${e.clientY - rect.top}px`);
  }, { passive: true });
}

/* ---------- 4. Gentle staggered scroll reveal ---------- */

function initScrollReveal() {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
  if (!nodes.length || prefersReducedMotion()) return;

  document.documentElement.classList.add('has-reveal');
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        io.unobserve(entry.target);
      }
    }
  }, { rootMargin: '0px 0px -36px 0px', threshold: 0.06 });

  for (const node of nodes) io.observe(node);
}

initLiveGreeting();
initAmbientCanvas();
initCardSpotlight();
initScrollReveal();
