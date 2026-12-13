/**
 * Draws the prescription slip that travels through the story.
 * One canvas, several layered states blended by the scroll position:
 * handwriting (written stroke by stroke), the doctor's own reading of it,
 * the patient's view (the strokes flatten into plain lines), the chemist's
 * wrong guess, and the clean Parchi prescription (unverified draft, then approved).
 * All patient and medicine details are made up.
 */

export const SLIP_W = 768;
export const SLIP_H = 1024;

export type SlipState = {
  write: number;       // 0..1 handwriting progress
  ghost: number;       // 0..1 the doctor's legible reading over the scrawl
  flatten: number;     // 0..1 strokes collapse into plain lines (patient's view)
  guess: number;       // 0..1 chemist's red-pencil misreading
  clean: number;       // 0..1 Parchi prescription replaces the scrawl
  approved: number;    // 0..1 doctor approval stamp
};

export type SlipFonts = { text: string; sign: string };

const INK = "#26357d";
const PAPER = "#fffdf6";
const ENAMEL = "#2a1b2d";
const PARCHI = "#087569";
const SIGNAL = "#a8301c";
const LED = "#b07a00";

function rand(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

type Stroke = { pts: [number, number][]; amp: number };

/** A hurried cursive run: trochoid loops with word gaps, deterministic per seed. */
function scrawl(x0: number, y: number, width: number, seed: number): Stroke[] {
  const r = rand(seed);
  const words: Stroke[] = [];
  let x = x0;
  while (x < x0 + width - 30) {
    const len = 50 + r() * 110;
    const pts: [number, number][] = [];
    const amp = 9 + r() * 9;
    const freq = 0.5 + r() * 0.25;
    for (let t = 0; t <= len; t += 1.6) {
      const k = t * freq;
      pts.push([x + t + Math.cos(k) * amp * 0.9, y + Math.sin(k) * amp + (r() - 0.5) * 2.2 - t * 0.04]);
    }
    words.push({ pts, amp });
    x += len + 16 + r() * 18;
  }
  return words;
}

const LINES = [
  { y: 352, w: 520, seed: 11, read: "Tab. Paracetamol 650 mg" },
  { y: 446, w: 360, seed: 23, read: "1 – 0 – 1  ·  5 days" },
  { y: 540, w: 330, seed: 37, read: "After food (khane ke baad)" },
  { y: 634, w: 420, seed: 41, read: "Review after 5 days" },
];
const NAME = scrawl(200, 250, 170, 5);
const SIGN = scrawl(470, 900, 200, 77);
const STROKES = LINES.map((l) => scrawl(110, l.y, l.w, l.seed));

function drawStrokes(ctx: CanvasRenderingContext2D, words: Stroke[], upTo: number, flatten: number) {
  const total = words.reduce((n, w) => n + w.pts.length, 0);
  let budget = Math.floor(total * upTo);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const w of words) {
    if (budget <= 0) return;
    const n = Math.min(budget, w.pts.length);
    budget -= n;
    const [bx, by] = w.pts[0];
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const [px, py] = w.pts[i];
      // flatten: loops collapse onto the baseline, leaving only lines
      const fx = bx + (px - bx) * (1 - flatten) + (i * 1.6) * flatten;
      const fy = py + (by - py) * flatten;
      if (i === 0) ctx.moveTo(fx, fy); else ctx.lineTo(fx, fy);
    }
    ctx.stroke();
  }
}

function printedHeader(ctx: CanvasRenderingContext2D, f: SlipFonts) {
  ctx.fillStyle = ENAMEL;
  ctx.font = `700 34px ${f.sign}`;
  ctx.fillText("PRIMARY HEALTH CENTRE", 56, 86);
  ctx.font = `500 22px ${f.text}`;
  ctx.fillStyle = "#6f5a6d";
  ctx.fillText("OPD 3  ·  Token 118", 56, 122);
  ctx.strokeStyle = "#d9d2c0";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(56, 150); ctx.lineTo(SLIP_W - 56, 150); ctx.stroke();
}

export function drawSlip(ctx: CanvasRenderingContext2D, s: SlipState, f: SlipFonts) {
  ctx.save();
  ctx.clearRect(0, 0, SLIP_W, SLIP_H);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, SLIP_W, SLIP_H);
  // faint ruled lines of a cheap OPD pad
  ctx.strokeStyle = "rgba(42,98,216,0.10)";
  ctx.lineWidth = 1.5;
  for (let y = 300; y < 960; y += 94) { ctx.beginPath(); ctx.moveTo(40, y + 22); ctx.lineTo(SLIP_W - 40, y + 22); ctx.stroke(); }

  printedHeader(ctx, f);

  // --- handwritten layer ------------------------------------------------
  const hw = 1 - s.clean;
  if (hw > 0.001) {
    ctx.globalAlpha = hw;
    ctx.fillStyle = "#6f5a6d";
    ctx.font = `500 22px ${f.text}`;
    ctx.fillText("Name", 56, 256);
    drawStrokes(ctx, NAME, Math.min(1, s.write * 4), s.flatten);
    ctx.fillStyle = INK;
    ctx.font = `700 64px ${f.sign}`;
    ctx.fillText("℞", 52, 330);
    const per = 1 / STROKES.length;
    STROKES.forEach((w, i) => drawStrokes(ctx, w, Math.max(0, Math.min(1, (s.write - 0.12 - i * per * 0.8) / (per * 0.9))), s.flatten));
    drawStrokes(ctx, SIGN, Math.max(0, (s.write - 0.9) * 10), s.flatten);

    // the doctor's own reading: perfectly clear, to him
    if (s.ghost > 0.001) {
      ctx.globalAlpha = hw * s.ghost;
      ctx.fillStyle = PARCHI;
      ctx.font = `600 30px ${f.text}`;
      LINES.forEach((l, i) => {
        const shown = Math.max(0, Math.min(1, (s.write - 0.12 - i * 0.2) / 0.2));
        if (shown > 0) ctx.fillText(l.read.slice(0, Math.ceil(l.read.length * shown)), 112, l.y - 30);
      });
      ctx.font = `600 24px ${f.text}`;
      ctx.fillText("Sunita, 42", 260, 228);
    }

    // the chemist's guess, in red pencil
    if (s.guess > 0.001) {
      ctx.globalAlpha = hw * s.guess;
      ctx.strokeStyle = SIGNAL;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(370, 350, 300, 52, -0.03, 0, Math.PI * 2 * Math.min(1, s.guess * 1.4));
      ctx.stroke();
      ctx.fillStyle = SIGNAL;
      ctx.font = `700 40px ${f.sign}`;
      const g = "Para…zol 500?";
      ctx.fillText(g.slice(0, Math.ceil(g.length * Math.min(1, s.guess * 1.6))), 300, 282);
      ctx.font = `700 30px ${f.sign}`;
      ctx.fillText("?", 560, 452); ctx.fillText("?", 460, 546);
    }
    ctx.globalAlpha = 1;
  }

  // --- Parchi layer -------------------------------------------------------
  if (s.clean > 0.001) {
    ctx.globalAlpha = s.clean;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 160, SLIP_W, SLIP_H - 160);
    ctx.fillStyle = ENAMEL;
    ctx.font = `600 26px ${f.text}`;
    ctx.fillText("Sunita  ·  42  ·  F  ·  मराठी", 56, 214);

    // status band: dashed amber while unverified, solid green once approved (line grammar)
    const a = s.approved;
    ctx.lineWidth = 4;
    if (a < 0.5) {
      ctx.setLineDash([16, 10]);
      ctx.strokeStyle = LED;
      ctx.fillStyle = "rgba(242,169,0,0.12)";
    } else {
      ctx.setLineDash([]);
      ctx.strokeStyle = PARCHI;
      ctx.fillStyle = "rgba(31,164,99,0.14)";
    }
    ctx.fillRect(56, 244, SLIP_W - 112, 64);
    ctx.strokeRect(56, 244, SLIP_W - 112, 64);
    ctx.setLineDash([]);
    ctx.fillStyle = a < 0.5 ? "#6b4a00" : PARCHI;
    ctx.font = `700 26px ${f.sign}`;
    ctx.fillText(a < 0.5 ? "UNVERIFIED DRAFT · DOCTOR TO REVIEW" : "APPROVED BY THE DOCTOR", 78, 286);

    ctx.fillStyle = ENAMEL;
    ctx.font = `700 42px ${f.sign}`;
    ctx.fillText("Paracetamol 650 mg tablet", 56, 390);
    ctx.font = `500 30px ${f.text}`;
    ctx.fillStyle = "#6f5a6d";
    ctx.fillText("1 – 0 – 1  ·  after food  ·  5 days", 56, 440);
    ctx.fillStyle = ENAMEL;
    ctx.font = `600 32px ${f.text}`;
    ctx.fillText("सुबह 1, रात 1  ·  खाने के बाद  ·  5 दिन", 56, 492);
    ctx.strokeStyle = "#e8e2d4"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(56, 540); ctx.lineTo(SLIP_W - 56, 540); ctx.stroke();
    ctx.font = `600 30px ${f.text}`;
    ctx.fillText("Review after 5 days", 56, 600);
    ctx.fillStyle = "#6f5a6d";
    ctx.font = `500 22px ${f.text}`;
    ctx.fillText("Patient audio: Marathi  ·  Printed A5", 56, 650);

    // approval interchange ring
    if (a > 0.001) {
      ctx.globalAlpha = s.clean * a;
      const cx = 600, cy = 860, R = 74 + (1 - a) * 40;
      ctx.lineWidth = 12; ctx.strokeStyle = PARCHI;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = ENAMEL;
      ctx.beginPath(); ctx.arc(cx, cy, 20, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = PARCHI;
      ctx.font = `700 22px ${f.sign}`;
      ctx.fillText("DOCTOR", cx - 44, cy - 34 - (R - 74));
      ctx.fillText("APPROVED", cx - 56, cy + 56 + (R - 74));
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/** The strip the chemist hands over: a medicine the doctor never prescribed (fictional name). */
export function drawStrip(ctx: CanvasRenderingContext2D, stamp: number, f: SlipFonts, w = 640, h = 240) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#d9dde2"); g.addColorStop(0.5, "#f4f6f8"); g.addColorStop(1, "#c3c8cf");
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // blister bumps
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.ellipse(90 + i * 115, 175, 34, 26, 0, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = "#c8321e"; ctx.fillRect(0, 0, w, 14);
  ctx.fillStyle = "#1d1d1b";
  ctx.font = `800 54px ${f.sign}`;
  ctx.fillText("PARAZOL-D 500", 32, 82);
  ctx.font = `500 20px ${f.text}`;
  ctx.fillText("Made-up name  ·  10 tablets", 34, 114);
  if (stamp > 0.001) {
    ctx.save();
    ctx.globalAlpha = stamp;
    ctx.translate(w / 2 + 40, h / 2 + 8);
    ctx.rotate(-0.16);
    ctx.strokeStyle = SIGNAL; ctx.lineWidth = 7;
    ctx.strokeRect(-200, -42, 400, 84);
    ctx.fillStyle = SIGNAL;
    ctx.font = `800 46px ${f.sign}`;
    ctx.textAlign = "center";
    ctx.fillText("NOT PRESCRIBED", 0, 16);
    ctx.restore();
  }
}
