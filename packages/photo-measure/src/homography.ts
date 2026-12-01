/** 3x3 homography maths (ported from the prototype's solveH / applyH / inv3). Pure. */

export type Pt = readonly [number, number];
export type Mat3 = [[number, number, number], [number, number, number], [number, number, number]];

/** Homography mapping 4 source points onto 4 destination points, or null if degenerate. */
export function solveH(src: readonly Pt[], dst: readonly Pt[]): Mat3 | null {
  if (src.length !== 4 || dst.length !== 4) return null;
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i]!;
    const [X, Y] = dst[i]!;
    A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]);
    b.push(X);
    A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]);
    b.push(Y);
  }
  // Gauss-Jordan with partial pivoting
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[p]![c]!)) p = r;
    if (Math.abs(A[p]![c]!) < 1e-9) return null;
    [A[c], A[p]] = [A[p]!, A[c]!];
    [b[c], b[p]] = [b[p]!, b[c]!];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r]![c]! / A[c]![c]!;
      if (!f) continue;
      for (let q = c; q < 8; q++) A[r]![q]! -= f * A[c]![q]!;
      b[r]! -= f * b[c]!;
    }
  }
  const h = b.map((v, i) => v / A[i]![i]!);
  return [
    [h[0]!, h[1]!, h[2]!],
    [h[3]!, h[4]!, h[5]!],
    [h[6]!, h[7]!, 1],
  ];
}

/** Apply H to a point. Returns [x, y, w]; w's sign tells which side of the horizon the point is. */
export function applyH(H: Mat3, p: Pt): [number, number, number] {
  const w = H[2][0] * p[0] + H[2][1] * p[1] + H[2][2];
  return [
    (H[0][0] * p[0] + H[0][1] * p[1] + H[0][2]) / w,
    (H[1][0] * p[0] + H[1][1] * p[1] + H[1][2]) / w,
    w,
  ];
}

export function inv3(m: Mat3): Mat3 | null {
  const [a, b, c] = m[0];
  const [d, e, f] = m[1];
  const [g, h, i] = m[2];
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
}
