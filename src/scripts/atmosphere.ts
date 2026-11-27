/* Atmospheric craft: interactive living silk-contour landscape, live quiet greeting, card spotlight, and scroll reveal */

interface Ripple {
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

/* ---------- 2. Interactive living silk-contour landscape ---------- */

function initAmbientLandscape() {
  const canvas = document.querySelector<HTMLCanvasElement>('[data-ambient-canvas]');
  const stage = canvas?.closest<HTMLElement>('[data-hero-stage]');
  if (!canvas || !stage) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const hint = stage.querySelector<HTMLElement>('[data-canvas-hint]');
  let width = 0;
  let height = 0;
  let dpr = 1;
  let raf = 0;
  let visible = true;
  let reduced = prefersReducedMotion();

  // Smooth spring-damped cursor tracking
  const pointer = { x: 0.65, y: 0.45, tx: 0.65, ty: 0.45, active: false, energy: 0 };
  const ripples: Ripple[] = [];
  const motes: Mote[] = [];

  function seedMotes() {
    motes.length = 0;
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
  }

  function resize() {
    const rect = stage!.getBoundingClientRect();
    width = Math.max(320, Math.round(rect.width));
    height = Math.max(340, Math.round(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas!.width = Math.round(width * dpr);
    canvas!.height = Math.round(height * dpr);
    canvas!.style.width = `${width}px`;
    canvas!.style.height = `${height}px`;
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    seedMotes();
    if (reduced) draw(performance.now());
  }

  function dismissHint() {
    if (hint && !hint.dataset.dismissed) {
      hint.dataset.dismissed = 'true';
    }
  }

  function spawnRipple(clientX: number, clientY: number, strength = 1) {
    const rect = stage!.getBoundingClientRect();
    ripples.push({
      x: clientX - rect.left,
      y: clientY - rect.top,
      born: performance.now(),
      strength,
    });
    if (ripples.length > 6) ripples.shift();
    dismissHint();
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
    spawnRipple(e.clientX, e.clientY, 1.15);
  });

  function draw(now: number) {
    const t = now * 0.00042;
    const dark = isDarkTheme();

    // Smoothly ease pointer & energy
    const ease = 0.055;
    pointer.x += (pointer.tx - pointer.x) * ease;
    pointer.y += (pointer.ty - pointer.y) * ease;
    const targetEnergy = pointer.active ? 1 : 0;
    pointer.energy += (targetEnergy - pointer.energy) * 0.04;

    const px = pointer.x * width;
    const py = pointer.y * height;

    ctx!.clearRect(0, 0, width, height);

    // 1. Ambient atmospheric window light / moonlight washes
    const lightX = width * (0.74 + Math.sin(t * 0.45) * 0.05);
    const lightY = height * (0.24 + Math.cos(t * 0.35) * 0.06);
    const wash = ctx!.createRadialGradient(lightX, lightY, 10, lightX, lightY, Math.max(width, height) * 0.62);
    if (dark) {
      wash.addColorStop(0, 'rgba(130, 168, 150, 0.13)');
      wash.addColorStop(0.45, 'rgba(104, 134, 128, 0.05)');
      wash.addColorStop(1, 'rgba(22, 23, 22, 0)');
    } else {
      wash.addColorStop(0, 'rgba(74, 107, 93, 0.10)');
      wash.addColorStop(0.45, 'rgba(196, 174, 138, 0.08)');
      wash.addColorStop(1, 'rgba(250, 248, 244, 0)');
    }
    ctx!.fillStyle = wash;
    ctx!.fillRect(0, 0, width, height);

    // Subtle cursor-following soft halo
    if (pointer.energy > 0.01) {
      const haloR = Math.min(width, height) * 0.38;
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

    // 2. Flowing layered silk topographic contours (poetic ink-mountain swell concentrated on the open right canvas)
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

        // Concentrate visual drama on the open right half so left text remains effortlessly readable
        const rightFocus = Math.exp(-Math.pow((nx - 0.74) / 0.28, 2));
        const swell = (26 + rightFocus * 54) * Math.sin(nx * 3.6 + t * (0.9 + progress * 0.32) + progress * 2.7);
        const rippleHarmonic = (8 + rightFocus * 16) * Math.cos(nx * 8.4 - t * 0.7 + progress * 4.8);
        const ridgeLift = -rightFocus * (22 + Math.sin(progress * Math.PI) * 34);
        const tilt = (nx - 0.5) * (height * 0.09) * (0.55 - progress);
        let y = yAnchor + swell * 0.55 + rippleHarmonic * 0.5 + ridgeLift + tilt;

        // Gentle cursor silk parting / wave lift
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

        // Click concentric ripples distorting the silk lines
        for (let r = 0; r < ripples.length; r++) {
          const rp = ripples[r];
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

      // Draw silk-smooth quadratic spline through sampled points
      ctx!.beginPath();
      ctx!.moveTo(pts[0].x, pts[0].y);
      for (let c = 1; c < pts.length - 1; c++) {
        const mx = (pts[c].x + pts[c + 1].x) * 0.5;
        const my = (pts[c].y + pts[c + 1].y) * 0.5;
        ctx!.quadraticCurveTo(pts[c].x, pts[c].y, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx!.lineTo(last.x, last.y);

      if (dark) {
        const alpha = (isAccent ? 0.34 : 0.16) * emphasis;
        ctx!.strokeStyle = isAccent
          ? `rgba(130, 168, 150, ${alpha.toFixed(3)})`
          : `rgba(224, 220, 210, ${alpha.toFixed(3)})`;
      } else {
        const alpha = (isAccent ? 0.34 : 0.16) * emphasis;
        ctx!.strokeStyle = isAccent
          ? `rgba(74, 107, 93, ${alpha.toFixed(3)})`
          : `rgba(108, 98, 82, ${alpha.toFixed(3)})`;
      }
      ctx!.lineWidth = isRidge ? 1.45 : isAccent ? 1.15 : 0.8;
      ctx!.stroke();

      // Subtle translucent ink-wash veil beneath key ridge contours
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

    // 3. Click twin-ring ink/water ripples
    for (let r = ripples.length - 1; r >= 0; r--) {
      const rp = ripples[r];
      const age = (now - rp.born) / 1000;
      if (age > 2.6) {
        ripples.splice(r, 1);
        continue;
      }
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

    // 4. Subtle drifting dust motes (warm dust in light mode, moonlit stardust in dark mode)
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      if (!reduced) {
        m.x += m.vx + Math.sin(t + m.phase) * 0.08;
        m.y += m.vy;
        if (m.y < -10) {
          m.y = height + 10;
          m.x = Math.random() * width;
        }
        if (m.x < -10) m.x = width + 10;
        if (m.x > width + 10) m.x = -10;
      }
      const twinkle = 0.65 + 0.35 * Math.sin(t * 2.4 + m.phase);
      const a = m.alpha * twinkle * (dark ? 0.78 : 0.42);
      ctx!.beginPath();
      ctx!.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx!.fillStyle = dark
        ? `rgba(188, 212, 198, ${a.toFixed(3)})`
        : `rgba(74, 107, 93, ${a.toFixed(3)})`;
      ctx!.fill();
    }
  }

  function loop(now: number) {
    if (!visible || reduced) return;
    draw(now);
    raf = window.requestAnimationFrame(loop);
  }

  function start() {
    if (reduced) {
      draw(performance.now());
      return;
    }
    if (!raf && visible) raf = window.requestAnimationFrame(loop);
  }

  function stop() {
    if (raf) {
      window.cancelAnimationFrame(raf);
      raf = 0;
    }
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

  // Immediately re-render if theme changes while static
  const mo = new MutationObserver(() => {
    if (reduced) draw(performance.now());
  });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  start();
}

/* ---------- 3. Tactile card cursor spotlight ---------- */

function initCardSpotlight() {
  if (window.matchMedia('(hover: none)').matches) return;
  const selector = '.card, .entry-grid > li';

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
initAmbientLandscape();
initCardSpotlight();
initScrollReveal();
