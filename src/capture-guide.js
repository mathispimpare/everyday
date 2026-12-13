import { covers, inversePoint, transform } from './alignment.js';
import { alignmentSettings } from './settings.js';

export function containRect(box, width, height) {
  if (Math.min(box.width, box.height, width, height) <= 0) return undefined;
  const scale = Math.min(box.width / width, box.height / height);
  const w = width * scale;
  const h = height * scale;
  return { x: box.x + (box.width - w) / 2, y: box.y + (box.height - h) / 2, width: w, height: h };
}

export function guideRect(rect, { guideWidth, guideHeight, guideX, guideY }) {
  const short = Math.min(rect.width, rect.height);
  const width = short * guideWidth / 100;
  const height = short * guideHeight / 100;
  const x = Math.min(rect.width - width, Math.max(0, rect.width * guideX / 100 - width / 2));
  const y = Math.min(rect.height - height, Math.max(0, rect.height * guideY / 100 - height / 2));
  return { x: rect.x + x, y: rect.y + y, width, height };
}

export function displayPoint(point, rect, width, height, mirror = false) {
  const x = point.x / width;
  return { x: rect.x + (mirror ? 1 - x : x) * rect.width, y: rect.y + point.y / height * rect.height };
}

export function estimatePose(matrix) {
  const m = matrix?.data;
  if (matrix?.rows !== 4 || matrix.columns !== 4 || m?.length !== 16
    || !m.every(Number.isFinite) || Math.abs(m[15] - 1) > .01) return;
  const zero = indices => indices.every(index => Math.abs(m[index]) < .001);
  const columnMajor = zero([3, 7, 11]);
  if (!columnMajor && !zero([12, 13, 14])) return;
  const axes = [0, 1, 2].map(axis => [0, 1, 2].map(row => m[columnMajor ? axis * 4 + row : row * 4 + axis]));
  const lengths = axes.map(axis => Math.hypot(...axis));
  const scale = lengths[0];
  if (!(scale > 0) || lengths.some(length => Math.abs(length / scale - 1) > .05)) return;
  const [right, up, forward] = axes.map((axis, i) => axis.map(value => value / lengths[i]));
  const dot = (a, b) => a.reduce((sum, value, index) => sum + value * b[index], 0);
  const normal = [right[1] * up[2] - right[2] * up[1], right[2] * up[0] - right[0] * up[2], right[0] * up[1] - right[1] * up[0]];
  if (dot(normal, forward) < .98 || Math.abs(dot(right, up)) > .05 || forward[2] < .2) return;
  return {
    yaw: Math.atan2(forward[0], forward[2]) * 180 / Math.PI,
    pitch: Math.atan2(forward[1], Math.hypot(forward[0], forward[2])) * 180 / Math.PI,
  };
}

export function analyzeEyes(eyes, width, height, preferences, pose) {
  if (eyes.length !== 2) return { feedback: eyes.length ? 'Un seul visage dans le cadre.' : 'Place ton visage face à la caméra.' };
  const [a, b] = preferences.mirror
    ? [{ x: width - eyes[1].x, y: eyes[1].y }, { x: width - eyes[0].x, y: eyes[0].y }]
    : eyes;
  let matrix;
  try {
    const settings = alignmentSettings(preferences);
    matrix = transform(a, b, 1, settings.eye, settings.x, settings.y);
  } catch {
    return { feedback: 'Les yeux sont mal détectés. Regarde l’objectif.' };
  }
  const valid = covers(matrix, width, height, 1);
  const crop = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => inversePoint(matrix, x, y));
  const roll = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
  const center = { x: (a.x + b.x) / (2 * width), y: (a.y + b.y) / (2 * height) };
  const short = Math.min(width, height);
  const size = Math.hypot(b.x - a.x, b.y - a.y) / short;
  let feedback;
  if (Math.abs(roll) > 10) feedback = 'Redresse légèrement la tête.';
  else if (Math.abs(pose?.yaw ?? 0) > 24) feedback = 'Tourne le visage vers l’objectif.';
  else if (Math.abs(pose?.pitch ?? 0) > 22) feedback = 'Oriente le visage vers l’objectif, menton à l’horizontale.';
  else if (size > .17) feedback = 'Recule un peu pour laisser de la marge.';
  else if (size < .06) feedback = 'Rapproche-toi légèrement.';
  else if (Math.abs(center.x - preferences.guideX / 100) > .17
    || Math.abs(center.y - preferences.guideY / 100) > .21) feedback = 'Replace ton visage dans le guide.';
  else if (!valid) feedback = 'Le futur recadrage dépasse l’image. Recentre ton visage ou recule.';
  return { valid, crop, roll, pose, center, size, stableCandidate: valid && !feedback,
    feedback: feedback ?? 'Alignement prêt. Garde cette position.' };
}

export function stableSince(previous, analysis, time) {
  if (!analysis.stableCandidate) return;
  const close = previous && time - previous.time <= 1000
    && Math.hypot(analysis.center.x - previous.anchor.center.x, analysis.center.y - previous.anchor.center.y) <= .022
    && Math.abs(analysis.roll - previous.anchor.roll) <= 4
    && Math.abs(analysis.size - previous.anchor.size) <= .015;
  return { since: close ? previous.since : time, time, anchor: close ? previous.anchor : analysis };
}

export function captureLoop({ schedule, cancel, getDetector, onFrame, onError, interval = 200 }) {
  let generation = 0;
  let frame;
  let detector;

  function stop() {
    generation++;
    if (frame !== undefined) cancel(frame);
    frame = undefined;
    const active = detector;
    detector = undefined;
    try { active?.close(); } catch { /* Do not block camera shutdown. */ }
  }

  async function start() {
    stop();
    const ticket = generation;
    try {
      const fresh = await getDetector();
      if (ticket !== generation) {
        fresh.close();
        return;
      }
      detector = fresh;
      let last = -Infinity;
      function run(time) {
        if (ticket !== generation) return;
        try {
          if (time - last >= interval) {
            last = time;
            onFrame(detector, time);
          }
          if (ticket === generation) frame = schedule(run);
        } catch (error) {
          stop();
          onError(error);
        }
      }
      frame = schedule(run);
    } catch (error) {
      if (ticket === generation) {
        stop();
        onError(error);
      }
    }
  }
  return { start, stop };
}
