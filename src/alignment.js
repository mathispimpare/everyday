export function eyeCenters(landmarks, width, height) {
  const center = (first, second) => ({
    x: (landmarks[first]?.x + landmarks[second]?.x) * width / 2,
    y: (landmarks[first]?.y + landmarks[second]?.y) * height / 2,
  });
  // MediaPipe Face Mesh's two corner indices for each eye, ordered in image space.
  return [center(33, 133), center(362, 263)].sort((a, b) => a.x - b.x);
}

export function transform(a, b, size, eye, x, y) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  if (!Number.isFinite(distance) || distance <= 1 || ![size, eye, x, y].every(Number.isFinite) || size <= 0 || eye <= 0) {
    throw new Error('Repères des yeux ou réglages invalides.');
  }
  const scale = size * eye / distance;
  const c = scale * dx / distance;
  const s = -scale * dy / distance;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  return [c, s, -s, c, size * x - c * mx + s * my, size * y - s * mx - c * my];
}

export function point(m, x, y) {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

export function inversePoint([a, b, c, d, e, f], x, y) {
  const determinant = a * d - b * c;
  return {
    x: (d * (x - e) - c * (y - f)) / determinant,
    y: (-b * (x - e) + a * (y - f)) / determinant,
  };
}

export function covers(matrix, width, height, size) {
  return [[0, 0], [size, 0], [size, size], [0, size]].every(([x, y]) => {
    const source = inversePoint(matrix, x, y);
    return source.x >= -.01 && source.y >= -.01 && source.x <= width + .01 && source.y <= height + .01;
  });
}
