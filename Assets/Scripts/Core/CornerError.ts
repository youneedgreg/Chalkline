// How a small tape slip in a 3-4-5 triangle grows along a line.
//
// For a right triangle with legs a and b and hypotenuse c, the law of cosines gives
// c^2 = a^2 + b^2 - 2ab cos(theta). Differentiating at theta = 90 degrees: dc = (a b / c) dtheta,
// so a slip `delta` on the hypotenuse turns the corner by delta * c / (a b) radians.
// Over a line of length L that puts the far end L * tan(dtheta) out.

export function cornerErrorRad(legA: number, legB: number, slip: number): number {
  const c = Math.hypot(legA, legB);
  return (c * slip) / (legA * legB);
}

export function farEndOffset(lineLength: number, angleRad: number): number {
  return lineLength * Math.tan(angleRad);
}

export interface TriangleRow {
  name: string;
  legA: number;
  legB: number;
}

export const TRIANGLES: TriangleRow[] = [
  { name: "3-4-5 m", legA: 3, legB: 4 },
  { name: "30-40-50 ft", legA: 30 * 0.3048, legB: 40 * 0.3048 },
];
