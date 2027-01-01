/** Canvas effects drawn over the popup. Each particle only knows how to move and how to draw itself. */

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  turn: number;
  spin: number;
  age: number;
  life: number;
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)];

const PALETTES: Record<string, string[]> = {
  confetti: ['#ff5d73', '#ffd24a', '#4cc9f0', '#80ed99', '#c77dff'],
  fireworks: ['#ffd24a', '#ff7b54', '#7ae7ff', '#ff8fd8', '#b6ff8a'],
  lanterns: ['#ffb347', '#ff9233', '#ffd27a'],
  petals: ['#ff9f1c', '#ffbf3f', '#ff6b6b', '#ffe29a'],
  colours: ['#ff3d81', '#ffc400', '#19c37d', '#2f9bff', '#a44bff'],
  balloons: ['#ff5d73', '#ffb627', '#3fb8ff', '#62d68b', '#b678ff'],
  snow: ['#ffffff', '#e4f1ff'],
  sparkle: ['#ffffff', '#ffe9a8'],
};

/** How many are on screen at once, and how often a new one may start (per second). */
const DENSITY: Record<string, [number, number]> = {
  confetti: [90, 26],
  fireworks: [320, 1.3],
  lanterns: [16, 2.4],
  petals: [40, 8],
  colours: [26, 5],
  balloons: [16, 2.2],
  snow: [90, 20],
  sparkle: [40, 12],
};

const RISING = new Set(['lanterns', 'balloons']);

function spawn(kind: string, w: number, h: number, palette: string[]): Particle[] {
  const base = { turn: rand(0, 6.28), spin: rand(-3, 3), age: 0, color: pick(palette) };
  if (kind === 'fireworks') {
    const x = rand(w * 0.1, w * 0.9);
    const y = rand(h * 0.08, h * 0.5);
    const count = 46;
    return Array.from({ length: count }, (_, i) => {
      const angle = (i / count) * 6.283;
      const speed = rand(60, 190);
      return { ...base, x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, size: rand(1.4, 2.8), life: rand(0.9, 1.6) };
    });
  }
  if (kind === 'colours') return [{ ...base, x: rand(0, w), y: rand(0, h), vx: 0, vy: 8, size: rand(40, 110), life: rand(1.8, 3) }];
  if (kind === 'sparkle') return [{ ...base, x: rand(0, w), y: rand(0, h), vx: 0, vy: 0, size: rand(3, 9), life: rand(0.8, 1.8) }];
  const size = { confetti: rand(5, 10), lanterns: rand(12, 24), petals: rand(7, 13), balloons: rand(15, 26), snow: rand(1.5, 4.5) }[kind] ?? 6;
  const speed = { confetti: rand(70, 170), lanterns: rand(24, 50), petals: rand(35, 75), balloons: rand(40, 80), snow: rand(25, 60) }[kind] ?? 50;
  const rising = RISING.has(kind);
  return [{ ...base, x: rand(0, w), y: rising ? h + size * 3 : -size * 2, vx: rand(-18, 18), vy: rising ? -speed : speed, size, life: Infinity }];
}

function draw(ctx: CanvasRenderingContext2D, kind: string, p: Particle) {
  const left = p.life === Infinity ? 1 : Math.max(0, 1 - p.age / p.life);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.fillStyle = p.color;
  if (kind === 'confetti') {
    ctx.rotate(p.turn);
    ctx.scale(1, Math.cos(p.turn * 2));
    ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
  } else if (kind === 'petals') {
    ctx.rotate(p.turn);
    ctx.beginPath();
    ctx.moveTo(0, -p.size);
    ctx.quadraticCurveTo(p.size * 0.9, 0, 0, p.size);
    ctx.quadraticCurveTo(-p.size * 0.9, 0, 0, -p.size);
    ctx.fill();
  } else if (kind === 'lanterns') {
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, p.size * 2.4);
    glow.addColorStop(0, `${p.color}88`);
    glow.addColorStop(1, `${p.color}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(-p.size * 2.4, -p.size * 2.4, p.size * 4.8, p.size * 4.8);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.moveTo(-p.size * 0.42, p.size * 0.7);
    ctx.quadraticCurveTo(-p.size * 0.85, -p.size * 0.9, 0, -p.size * 0.9);
    ctx.quadraticCurveTo(p.size * 0.85, -p.size * 0.9, p.size * 0.42, p.size * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff3c9';
    ctx.beginPath();
    ctx.ellipse(0, p.size * 0.4, p.size * 0.2, p.size * 0.32, 0, 0, 6.283);
    ctx.fill();
  } else if (kind === 'balloons') {
    ctx.rotate(Math.sin(p.turn) * 0.12);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.moveTo(0, p.size);
    ctx.quadraticCurveTo(p.size * 0.4, p.size * 1.8, 0, p.size * 2.6);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 0, p.size * 0.82, p.size, 0, 0, 6.283);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath();
    ctx.ellipse(-p.size * 0.3, -p.size * 0.4, p.size * 0.14, p.size * 0.26, 0.5, 0, 6.283);
    ctx.fill();
  } else if (kind === 'colours') {
    const r = p.size * (0.4 + 0.6 * Math.min(1, p.age * 2));
    const puff = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    puff.addColorStop(0, `${p.color}cc`);
    puff.addColorStop(1, `${p.color}00`);
    ctx.globalAlpha = left * 0.7;
    ctx.fillStyle = puff;
    ctx.fillRect(-r, -r, r * 2, r * 2);
  } else if (kind === 'sparkle') {
    const s = p.size * Math.sin(Math.PI * (1 - left));
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const r = i % 2 ? s * 0.22 : s;
      ctx.lineTo(Math.cos((i * Math.PI) / 4) * r, Math.sin((i * Math.PI) / 4) * r);
    }
    ctx.fill();
  } else {
    ctx.globalAlpha = left;
    ctx.beginPath();
    ctx.arc(0, 0, p.size, 0, 6.283);
    ctx.fill();
  }
  ctx.restore();
}

/** Runs until the returned function is called. Draws nothing for people who asked for less motion. */
export function startEffect(canvas: HTMLCanvasElement, kind: string): () => void {
  const ctx = canvas.getContext('2d');
  const density = DENSITY[kind];
  if (!ctx || !density || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  let w = 0;
  let h = 0;
  const resize = () => {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  };
  const watcher = new ResizeObserver(resize);
  watcher.observe(canvas);
  resize();

  const [limit, perSecond] = density;
  let particles: Particle[] = [];
  let due = kind === 'fireworks' ? 1 : limit * 0.3;
  let last = performance.now();
  let frame = 0;
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    // A small area (the preview beside the form) gets fewer particles than a full screen.
    const room = Math.max(8, limit * Math.min(1, (w * h) / 500000));
    due = Math.min(due + dt * perSecond, limit);
    while (due >= 1) {
      due -= 1;
      if (particles.length < room) particles.push(...spawn(kind, w, h, PALETTES[kind]));
    }
    ctx.clearRect(0, 0, w, h);
    particles = particles.filter((p) => {
      p.age += dt;
      p.turn += p.spin * dt;
      if (kind === 'fireworks') {
        p.vx *= 1 - 1.4 * dt;
        p.vy = p.vy * (1 - 1.4 * dt) + 60 * dt;
      }
      p.x += (p.vx + (p.life === Infinity ? Math.sin(p.age * 1.6 + p.size) * 16 : 0)) * dt;
      p.y += p.vy * dt;
      draw(ctx, kind, p);
      if (p.age > p.life) return false;
      return RISING.has(kind) ? p.y > -p.size * 4 : p.y < h + p.size * 2;
    });
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    watcher.disconnect();
  };
}
