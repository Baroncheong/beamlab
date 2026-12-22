// Euler buckling of a straight, centrally loaded column.

export const END_CONDITIONS = {
  pp: { name: "Pinned and pinned", K: 1 },
  fp: { name: "Fixed and pinned", K: 0.6992 },
  ff: { name: "Fixed and fixed", K: 0.5 },
  cf: { name: "Fixed and free", K: 2 },
};

/** SI units in, SI units out. The column buckles about its weaker axis. */
export function solveColumn({ L, E, fy, A, Imin, K }) {
  const Le = K * L;
  const euler = (Math.PI ** 2 * E * Imin) / Le ** 2;
  const squash = fy * A;
  const r = Math.sqrt(Imin / A);
  return {
    Le,
    euler,
    squash,
    r,
    slenderness: Le / r,
    limitSlenderness: Math.PI * Math.sqrt(E / fy), // where the two loads are equal
    failure: Math.min(euler, squash),
    mode: euler < squash ? "buckling" : "yield",
  };
}

/** Reads "length mm, load N" lines. Returns the good rows and the bad line numbers. */
export function parseTests(text) {
  const rows = [];
  const bad = [];
  text.split("\n").forEach((line, i) => {
    if (!line.trim()) return;
    const [length, load, ...rest] = line.trim().split(/[\s,;]+/).map(Number);
    if (length > 0 && load > 0 && !rest.length) rows.push({ length, load });
    else bad.push(i + 1);
  });
  return { rows, bad };
}
