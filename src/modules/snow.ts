const STEP = 4;
const MAX_BALLS = 12;
const random = (min: number, max: number): number => min + Math.random() * (max - min);
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

interface Drift {
  left: number;
  top: number;
  depth: number[];
  zone: HTMLElement;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
}

interface Ball extends Particle {
  zone: HTMLElement;
  thrown: boolean;
  angle: number;
}

/**
 * Рисует снег над видимыми постами. Координаты хранятся относительно окна.
 * @param parent Колонка ленты.
 * @returns Остановка анимации и наблюдателей.
 */
export function mountSnowbank(parent: HTMLElement): () => void {
  const layer = document.createElement("div");
  layer.className = "feed-snow";
  layer.setAttribute("aria-hidden", "true");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) {
    return () => {};
  }
  const ctx = context;
  layer.append(canvas);
  parent.append(layer);
  const events = new AbortController();
  const { signal } = events;
  const flakes: Particle[] = [];
  const balls = new Set<Ball>();
  const visible = new Map<Element, Drift>();
  const depths = new WeakMap<Element, number[]>();
  let drag: { ball: Ball; id: number; time: number } | undefined;
  let width = 0;
  let height = 0;
  let previousScroll = scrollY;
  let lastTime = performance.now();
  let credit = 0;
  let frame = 0;

  function resize(): void {
    width = document.documentElement.clientWidth;
    height = innerHeight;
    const scale = Math.min(devicePixelRatio, 2);
    canvas.width = width * scale;
    canvas.height = height * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
  }

  function zone(): HTMLElement {
    const target = document.createElement("div");
    layer.append(target);
    return target;
  }

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const post = entry.target;
      if (entry.isIntersecting && parent.contains(post)) {
        if (!visible.has(post)) {
          visible.set(post, { left: 0, top: 0, depth: depths.get(post) ?? [], zone: zone() });
        }
      } else {
        visible.get(post)?.zone.remove();
        visible.delete(post);
      }
    }
  }, { rootMargin: "24px" });

  const posts = parent.querySelector(".post-list__items")!;
  const changes = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.removedNodes) {
        if (node instanceof Element) {
          observer.unobserve(node);
          visible.get(node)?.zone.remove();
          visible.delete(node);
        }
      }
      for (const node of record.addedNodes) {
        if (node instanceof Element && node.matches(".post")) {
          observer.observe(node);
        }
      }
    }
  });
  changes.observe(posts, { childList: true });
  posts.querySelectorAll(".post").forEach((post) => observer.observe(post));

  function updateSurfaces(scroll: number): void {
    for (const [post, drift] of visible) {
      const rect = post.getBoundingClientRect();
      drift.left = rect.left + 10;
      drift.top = rect.top + 1;
      const count = Math.max(1, Math.floor((rect.width - 20) / STEP));
      if (drift.depth.length !== count) {
        const previous = drift.depth;
        drift.depth = Array.from({ length: count }, (_, i) =>
          previous[Math.floor(i * previous.length / count)] ?? 4 + Math.sin(i * 0.22) + random(0, 1));
        depths.set(post, drift.depth);
      }
      if (Math.abs(scroll) > 30) {
        drift.depth.forEach((value, i) => {
          const loose = Math.min(value, Math.abs(scroll) * random(0.018, 0.06));
          drift.depth[i] -= loose;
          if (loose > 0.5 && Math.random() < 0.26 && flakes.length < 500) {
            flakes.push({ x: drift.left + i * STEP, y: drift.top + 4, radius: random(1, 2.5),
              vx: random(-60, 60), vy: random(100, 220) });
          }
        });
      }
    }
  }

  function collect(ball: Ball): void {
    for (const drift of visible.values()) {
      if (Math.abs(ball.y - drift.top) > ball.radius + 10) {
        continue;
      }
      const center = Math.round((ball.x - drift.left) / STEP);
      for (let i = Math.max(0, center - 4); i <= Math.min(center + 4, drift.depth.length - 1); i++) {
        const take = Math.min(2.7, drift.depth[i]);
        drift.depth[i] -= take;
        ball.radius = Math.min(22, Math.sqrt(ball.radius ** 2 + take * STEP / Math.PI));
      }
    }
  }

  function discard(ball: Ball): void {
    ball.zone.remove();
    balls.delete(ball);
  }

  layer.addEventListener("pointerdown", (event) => {
    if (drag || event.button !== 0) {
      return;
    }
    const x = event.clientX;
    const y = event.clientY;
    let ball = Array.from(balls).find((item) => item.zone === event.target);
    if (!ball) {
      const surface = Array.from(visible.values()).find((item) => item.zone === event.target);
      if (!surface || balls.size >= MAX_BALLS || !(surface.depth[Math.round((x - surface.left) / STEP)] > 0.4)) {
        return;
      }
      ball = { x, y, vx: 0, vy: 0, radius: 4, angle: 0, thrown: false, zone: zone() };
      ball.zone.className = "feed-snow__ball";
      balls.add(ball);
      collect(ball);
    }
    event.preventDefault();
    ball.vx = ball.vy = 0;
    drag = { ball, id: event.pointerId, time: performance.now() };
    layer.setPointerCapture(event.pointerId);
  }, { signal });

  layer.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId) {
      return;
    }
    const { ball } = drag;
    const dx = event.clientX - ball.x;
    const dy = event.clientY - ball.y;
    const now = performance.now();
    const dt = Math.max(0.008, (now - drag.time) / 1000);
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 5));
    for (let i = 0; i < steps; i++) {
      ball.x += dx / steps;
      ball.y += dy / steps;
      collect(ball);
    }
    ball.angle += dx / ball.radius;
    ball.vx = clamp(dx / dt, -1100, 1100);
    ball.vy = clamp(dy / dt, -1100, 1100);
    drag.time = now;
  }, { signal });

  function release(event: PointerEvent): void {
    if (!drag || drag.id !== event.pointerId) {
      return;
    }
    const { ball, time } = drag;
    drag = undefined;
    if (event.type !== "pointerup" || performance.now() - time > 85) {
      ball.vx = ball.vy = 0;
    }
    ball.thrown = Math.abs(ball.vx) > 440 || ball.vy > 400;
    if (ball.x < 6 || ball.x > width - 6 || ball.y > height - 6) {
      discard(ball);
    } else if (!ball.thrown) {
      for (const drift of visible.values()) {
        const index = Math.round((ball.x - drift.left) / STEP);
        const surface = drift.top - drift.depth[index];
        if (ball.y <= surface + 5 && ball.y + ball.radius > surface) {
          ball.y = surface - ball.radius;
          break;
        }
      }
    }
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    layer.addEventListener(type, release, { signal });
  }

  function ground(item: Particle, oldY: number): { drift: Drift; index: number; y: number } | undefined {
    let hit;
    for (const drift of visible.values()) {
      const index = Math.round((item.x - drift.left) / STEP);
      const y = drift.top - drift.depth[index];
      if (oldY + item.radius <= y + 3 && item.y + item.radius >= y && (!hit || y < hit.y)) {
        hit = { drift, index, y };
      }
    }
    return hit;
  }

  function drawBalls(dt: number, scroll: number): void {
    for (const ball of balls) {
      if (drag?.ball !== ball) {
        ball.y -= scroll;
        const old = ball.y;
        ball.vy += 850 * dt;
        ball.y += ball.vy * dt;
        ball.x += ball.vx * dt;
        ball.angle += ball.vx * dt / ball.radius;
        const hit = !ball.thrown && ground(ball, old);
        if (hit && ball.vy >= 0) {
          ball.y = hit.y - ball.radius;
          ball.vy = ball.vy > 100 ? -ball.vy * 0.16 : 0;
          ball.vx *= Math.exp(-3.8 * dt);
          if (Math.abs(ball.vx) > 10) {
            collect(ball);
          }
        }
        if (!ball.thrown) {
          for (const other of balls) {
            if (other === ball || other.thrown || other.y <= ball.y) {
              continue;
            }
            const dx = ball.x - other.x;
            const distance = Math.hypot(dx, ball.y - other.y);
            const overlap = ball.radius + other.radius - distance;
            if (overlap > 0) {
              ball.x += dx / distance * overlap;
              ball.y -= (other.y - ball.y) / distance * overlap;
              ball.vy = Math.min(0, ball.vy);
              ball.vx += dx / distance * 240 * dt;
            }
          }
        }
        if (ball.x < -ball.radius || ball.x > width + ball.radius ||
            ball.y > height + ball.radius || ball.y < -100) {
          discard(ball);
          continue;
        }
      }
      const { x, y, radius } = ball;
      ball.zone.hidden = ball.thrown;
      ball.zone.style.transform = `translate(${x - radius - 4}px, ${y - radius - 4}px)`;
      ball.zone.style.width = ball.zone.style.height = `${2 * radius + 8}px`;
      const shade = ctx.createRadialGradient(x - radius / 3, y - radius / 3, 0, x, y, radius);
      shade.addColorStop(0, "#fff");
      shade.addColorStop(0.65, "#e5f1ff");
      shade.addColorStop(1, "#91acca");
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(110,146,185,.3)";
      for (let i = 1; i <= 10; i++) {
        const angle = ball.angle + i * 2.4;
        const distance = radius * Math.sqrt(i / 16);
        ctx.fillRect(x + Math.cos(angle) * distance, y + Math.sin(angle) * distance, 1.4, 1.4);
      }
    }
  }

  function spawn(y: number): void {
    flakes.push({ x: random(0, width), y, radius: random(0.7, 1.9), vx: random(-16, 16), vy: random(32, 90) });
  }

  function draw(now: number): void {
    const dt = Math.min(0.04, (now - lastTime) / 1000);
    lastTime = now;
    const scroll = scrollY - previousScroll;
    previousScroll = scrollY;
    updateSurfaces(scroll);
    credit += dt * 50;
    while (credit >= 1) {
      if (flakes.length < 420) {
        spawn(-3);
      }
      credit--;
    }
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "rgba(255,255,255,.82)";
    ctx.beginPath();
    for (let i = flakes.length - 1; i >= 0; i--) {
      const flake = flakes[i];
      const old = flake.y;
      flake.y += flake.vy * dt;
      flake.x += (flake.vx + Math.sin(now / 1100 + flake.radius * 8) * 14) * dt;
      const hit = ground(flake, old);
      if (hit) {
        const depth = hit.drift.depth;
        for (let j = Math.max(0, hit.index - 2); j <= Math.min(depth.length - 1, hit.index + 2); j++) {
          depth[j] = Math.min(11, depth[j] + flake.radius * 0.21 * (3 - Math.abs(j - hit.index)));
        }
      }
      if (hit || flake.y > height || flake.x < 0 || flake.x > width) {
        flakes.splice(i, 1);
        continue;
      }
      ctx.moveTo(flake.x + flake.radius, flake.y);
      ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
    }
    ctx.shadowColor = "#8eaac5";
    ctx.shadowBlur = 2;
    ctx.fill();
    ctx.shadowBlur = 0;
    for (const { left, top, depth, zone: target } of visible.values()) {
      const max = Math.max(...depth);
      target.hidden = max < 0.5;
      target.style.transform = `translate(${left}px, ${top - max - 3}px)`;
      target.style.width = `${depth.length * STEP}px`;
      target.style.height = `${max + 4}px`;
      const shade = ctx.createLinearGradient(0, top - max - 1, 0, top + 1);
      shade.addColorStop(0, "#fff");
      shade.addColorStop(1, "#b8d2ea");
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.moveTo(left, top);
      depth.forEach((value, i) => ctx.lineTo(left + i * STEP, top - value));
      ctx.lineTo(left + depth.length * STEP, top);
      ctx.fill();
    }
    drawBalls(dt, scroll);
    frame = requestAnimationFrame(draw);
  }

  resize();
  window.addEventListener("resize", resize, { signal });
  for (let i = 0; i < 160; i++) {
    spawn(random(0, height));
  }
  frame = requestAnimationFrame(draw);
  return () => {
    cancelAnimationFrame(frame);
    changes.disconnect();
    observer.disconnect();
    events.abort();
    layer.remove();
  };
}
