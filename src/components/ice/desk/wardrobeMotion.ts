import { paws, waveCloud } from './skinMotion';
import type { Skin } from './petSkin';

type Brush = CanvasRenderingContext2D;
const durations = { cloud: 1750, bear: 1550, penguin: 1350, sakura: 2100, space: 2400 };
const { sin, cos, PI } = Math;

function pivot(c: Brush, x: number, y: number, angle: number, lift = 0) {
  c.translate(x, y - lift);
  c.rotate(angle);
  c.translate(-x, -y);
}

function petals(c: Brush, t: number) {
  for (let i = 0; i < 9; i++) {
    const u = (t - i * .051) / .59;
    if (u <= 0 || u >= 1) continue;
    const side = i % 2 ? 1 : -1;
    c.save();
    c.globalAlpha = Math.min(1, sin(u * PI) * 3);
    c.translate(142 + side * (22 + 121 * sin(u * 2.1) + 13 * sin(10*u + i)),
      246 - (130 + 22 * (i % 4)) * sin(PI * u) + 152 * u * u);
    c.rotate(side * (5*u + i));
    c.scale(.5 + .45 * cos(8*u + i), 1);
    c.beginPath();
    c.moveTo(0, 11);
    c.bezierCurveTo(-13, 0, -7, -15, 0, -8);
    c.bezierCurveTo(7, -15, 13, 0, 0, 11);
    c.fillStyle = i % 3 ? '#ffabc6' : '#ffe0e8';
    c.fill();
    c.restore();
  }
}

export function drawPerformance(c: Brush, img: HTMLImageElement, skin: Skin, t: number) {
  const phase = t * 2 * PI;
  const ease = sin(PI * t) ** 2;
  const wave = Math.min(1, ease * 4);
  c.save();
  switch (skin) {
    case 'cloud':
      pivot(c, 166, 438, -.035 * ease);
      // Back the moving sleeve with the shoulder texture at full preview size.
      c.drawImage(img, 103, 211, 15, 42, 94, 211, 30, 42);
      waveCloud(c, img, .2 * wave * sin(phase * 2.5));
      break;
    case 'bear':
      pivot(c, 154, 464, .034 * wave * sin(phase), 6 * wave * sin(phase) ** 2);
      paws(c, img, t, wave);
      break;
    case 'penguin': {
      // Shift weight onto one foot at a time, then land on both feet.
      const lean = sin(phase) * wave;
      const jump = Math.max(0, 1 - ((t - .5) / .145) ** 2);
      pivot(c, 183 + 40 * lean, 469, .085 * lean, 26 * jump);
      c.drawImage(img, 0, 0);
      break;
    }
    case 'sakura':
      pivot(c, 142, 464, .048 * ease * sin(phase), 5 * ease);
      c.drawImage(img, 0, 0);
      petals(c, t);
      break;
    case 'space':
      c.translate(15 * ease * sin(phase), 0);
      pivot(c, 184, 246, -.16 * ease + .05 * sin(phase) * wave, 42 * ease);
      c.drawImage(img, 0, 0);
      break;
  }
  c.restore();
}

export function perform(canvas: HTMLCanvasElement, { skin, finish }: { skin: Skin; finish: () => void }) {
  const img = canvas.previousElementSibling as HTMLImageElement;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let stopped = false;
  let frame = 0;

  function stop() {
    if (stopped) return;
    stopped = true;
    if (frame) cancelAnimationFrame(frame);
    img.style.visibility = '';
    reduced?.removeEventListener?.('change', end);
  }
  function end() {
    if (stopped) return;
    stop();
    finish();
  }
  async function start() {
    await img.decode();
    if (stopped) return;
    const c = canvas.getContext('2d');
    if (!c || reduced?.matches) return end();
    // Extra transparent space lets the astronaut rise above the original crop.
    canvas.width = img.naturalWidth * 1.25;
    canvas.height = img.naturalHeight * 1.25;
    c.translate(img.naturalWidth / 8, img.naturalHeight / 8);
    const startTime = performance.now();
    function tick(now: number) {
      if (stopped || !c) return;
      const t = Math.max(0, (now - startTime) / durations[skin]);
      if (t >= 1) return end();
      c.clearRect(-canvas.width / 10, -canvas.height / 10, canvas.width, canvas.height);
      drawPerformance(c, img, skin, t);
      img.style.visibility = 'hidden';
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }
  reduced?.addEventListener?.('change', end);
  void start().catch(end);
  return { destroy: stop };
}
