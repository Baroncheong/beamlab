// Euler-Bernoulli beam solver using the direct stiffness method.
//
// Sign convention: loads are positive downwards, reactions and deflection v are
// positive upwards, bending moment is positive when sagging, applied moments
// are positive clockwise, reaction moments are positive anticlockwise.
//
// The stiffness matrix is assembled with EI = 1. Reactions, shear and moment do
// not depend on EI for a uniform beam, and deflection is divided by EI at the end.

const TOL = 1e-9;

export class BeamError extends Error {}

function check(beam) {
  const { L, EI, supports, loads } = beam;
  if (!(L > 0) || !Number.isFinite(L)) throw new BeamError("The beam length must be more than zero.");
  if (!(EI > 0) || !Number.isFinite(EI)) throw new BeamError("The material and section must give a stiffness above zero.");
  const inside = (x) => Number.isFinite(x) && x >= -TOL && x <= L + TOL;
  for (const s of supports) if (!inside(s.x)) throw new BeamError("A support is off the end of the beam.");
  for (const p of loads) {
    if (!Number.isFinite(p.value)) throw new BeamError("A load has no value.");
    const ends = p.type === "udl" ? [p.a, p.b] : [p.x];
    if (!ends.every(inside)) throw new BeamError("A load is off the end of the beam.");
    if (p.type === "udl" && !(p.b > p.a)) throw new BeamError("A distributed load must end after it starts.");
  }
  const xs = supports.map((s) => s.x).sort((a, b) => a - b);
  if (xs.some((x, i) => i && x - xs[i - 1] < L * 1e-6)) throw new BeamError("Two supports are in the same place.");
  if (!supports.some((s) => s.type === "fixed") && supports.length < 2) {
    throw new BeamError("This beam would fall or spin. Use one fixed support, or at least two pinned ones.");
  }
}

/** Solve A x = b by Gaussian elimination with partial pivoting. */
export function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) throw new BeamError("This beam is not stable.");
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = M[r][n];
    for (let k = r + 1; k < n; k++) sum -= M[r][k] * x[k];
    x[r] = sum / M[r][r];
  }
  return x;
}

const elementStiffness = (l) => [
  [12 / l ** 3, 6 / l ** 2, -12 / l ** 3, 6 / l ** 2],
  [6 / l ** 2, 4 / l, -6 / l ** 2, 2 / l],
  [-12 / l ** 3, -6 / l ** 2, 12 / l ** 3, -6 / l ** 2],
  [6 / l ** 2, 2 / l, -6 / l ** 2, 4 / l],
];

// Fixed-end forces that replace a distributed load w (downwards) on an element.
const equivalentLoads = (w, l) => [(-w * l) / 2, (-w * l * l) / 12, (-w * l) / 2, (w * l * l) / 12];

/**
 * beam = {
 *   L, EI,
 *   supports: [{ type: "pinned" | "fixed", x }],
 *   loads: [{ type: "point" | "moment", x, value } | { type: "udl", a, b, value }],
 * }
 * All values in SI units (m, N, N/m, N m, N m^2).
 */
export function solveBeam(beam) {
  check(beam);
  const { L, EI, supports, loads } = beam;

  // A node goes wherever the loading or support changes, so each element
  // carries one constant w and the cubic/quartic solution inside it is exact.
  const raw = [0, L, ...supports.map((s) => s.x), ...loads.flatMap((p) => (p.type === "udl" ? [p.a, p.b] : [p.x]))];
  const nodes = raw.sort((a, b) => a - b).filter((x, i, all) => i === 0 || x - all[i - 1] > L * 1e-7);
  const nodeAt = (x) => nodes.reduce((best, n, i) => (Math.abs(n - x) < Math.abs(nodes[best] - x) ? i : best), 0);

  const n = nodes.length * 2; // two unknowns per node: deflection and slope
  const K = Array.from({ length: n }, () => new Array(n).fill(0));
  const F = new Array(n).fill(0);

  const elements = nodes.slice(1).map((x2, i) => {
    const x1 = nodes[i];
    const l = x2 - x1;
    const mid = (x1 + x2) / 2;
    const w = loads.reduce((sum, p) => (p.type === "udl" && p.a < mid && mid < p.b ? sum + p.value : sum), 0);
    const k = elementStiffness(l);
    const fe = equivalentLoads(w, l);
    const dof = [2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 3];
    dof.forEach((r, a) => {
      F[r] += fe[a];
      dof.forEach((c, b) => (K[r][c] += k[a][b]));
    });
    return { x1, x2, l, w, k, fe, dof };
  });
  for (const p of loads) {
    if (p.type === "point") F[2 * nodeAt(p.x)] -= p.value;
    if (p.type === "moment") F[2 * nodeAt(p.x) + 1] -= p.value;
  }

  const held = new Set();
  for (const s of supports) {
    const i = nodeAt(s.x);
    held.add(2 * i);
    if (s.type === "fixed") held.add(2 * i + 1);
  }
  const free = [...Array(n).keys()].filter((i) => !held.has(i));
  const d = new Array(n).fill(0);
  solveLinear(free.map((r) => free.map((c) => K[r][c])), free.map((r) => F[r])).forEach((v, i) => (d[free[i]] = v));

  const residual = (i) => K[i].reduce((sum, k, j) => sum + k * d[j], 0) - F[i];
  const reactions = supports.map((s) => {
    const i = nodeAt(s.x);
    return { type: s.type, x: s.x, force: residual(2 * i), moment: s.type === "fixed" ? residual(2 * i + 1) : 0 };
  });

  // Start values for each element. V and M come from its own end forces.
  const spans = elements.map(({ x1, x2, l, w, k, fe, dof }) => {
    const end = (a) => k[a].reduce((sum, kab, b) => sum + kab * d[dof[b]], 0) - fe[a];
    return { x1, x2, l, w, v: d[dof[0]], slope: d[dof[1]], V: end(0), M: -end(1) };
  });

  return { L, EI, nodes, spans, reactions, ...extremes(spans, EI) };
}

const shear = (e, s) => e.V - e.w * s;
const moment = (e, s) => e.M + e.V * s - (e.w * s * s) / 2;
const slope = (e, s) => e.slope + e.M * s + (e.V * s * s) / 2 - (e.w * s ** 3) / 6;
const deflection = (e, s) => e.v + e.slope * s + (e.M * s * s) / 2 + (e.V * s ** 3) / 6 - (e.w * s ** 4) / 24;

/** Values at x. At a step, side "left" gives the value just before it. */
export function at(result, x, side = "right") {
  const { spans, EI } = result;
  const hit = side === "left" ? spans.find((e) => x <= e.x2) : spans.findLast((e) => x >= e.x1);
  const e = hit ?? (side === "left" ? spans.at(-1) : spans[0]);
  const s = Math.min(Math.max(x - e.x1, 0), e.l);
  return { x, V: shear(e, s), M: moment(e, s), slope: slope(e, s) / EI, v: deflection(e, s) / EI };
}

/** Points for plotting, with both sides of every step included. */
export function sample(result, perSpan = 40) {
  return result.spans.flatMap((e) =>
    Array.from({ length: perSpan + 1 }, (_, i) => {
      const s = (e.l * i) / perSpan;
      return { x: e.x1 + s, V: shear(e, s), M: moment(e, s), v: deflection(e, s) / result.EI };
    }),
  );
}

function bisect(f, a, b) {
  let fa = f(a);
  for (let i = 0; i < 60; i++) {
    const m = (a + b) / 2;
    const fm = f(m);
    if (fa * fm <= 0) b = m;
    else [a, fa] = [m, fm];
  }
  return (a + b) / 2;
}

// Largest absolute shear, moment and deflection. A maximum is either at the end
// of a span or where the derivative is zero: V = 0 for moment, slope = 0 for deflection.
function extremes(spans, EI) {
  const best = { V: { x: 0, value: 0 }, M: { x: 0, value: 0 }, v: { x: 0, value: 0 } };
  const keep = (key, x, value) => {
    if (Math.abs(value) > Math.abs(best[key].value) * (1 + 1e-9)) best[key] = { x, value };
  };
  for (const e of spans) {
    for (const s of [0, e.l]) {
      keep("V", e.x1 + s, shear(e, s));
      keep("M", e.x1 + s, moment(e, s));
      keep("v", e.x1 + s, deflection(e, s) / EI);
    }
    const turn = e.w ? e.V / e.w : -1;
    if (turn > 0 && turn < e.l) keep("M", e.x1 + turn, moment(e, turn));
    const steps = 24;
    for (let i = 0; i < steps; i++) {
      const [a, b] = [(e.l * i) / steps, (e.l * (i + 1)) / steps];
      if (slope(e, a) * slope(e, b) <= 0) {
        const s = bisect((t) => slope(e, t), a, b);
        keep("v", e.x1 + s, deflection(e, s) / EI);
      }
    }
  }
  return { maxShear: best.V, maxMoment: best.M, maxDeflection: best.v };
}
