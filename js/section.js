// Cross-section properties. Dimensions in, properties out, both in metres.
// Ix resists bending in the vertical plane; Iy is the sideways value.

const rect = (b, h) => ({ A: b * h, Ix: (b * h ** 3) / 12, Iy: (h * b ** 3) / 12 });
const minus = (p, q) => ({ A: p.A - q.A, Ix: p.Ix - q.Ix, Iy: p.Iy - q.Iy });
const disc = (d) => ({ A: (Math.PI * d ** 2) / 4, Ix: (Math.PI * d ** 4) / 64, Iy: (Math.PI * d ** 4) / 64 });

export const SECTIONS = {
  rect: {
    name: "Rectangle",
    dims: { b: "Width b", h: "Height h" },
    defaults: { b: 50, h: 100 },
    calc: ({ b, h }) => rect(b, h),
  },
  round: {
    name: "Round bar",
    dims: { h: "Diameter d" },
    defaults: { h: 40 },
    calc: ({ h }) => disc(h),
  },
  tube: {
    name: "Round tube",
    dims: { h: "Outside diameter D", t: "Wall t" },
    defaults: { h: 60, t: 4 },
    ok: ({ h, t }) => 2 * t < h,
    calc: ({ h, t }) => minus(disc(h), disc(h - 2 * t)),
  },
  box: {
    name: "Box section",
    dims: { b: "Width b", h: "Height h", t: "Wall t" },
    defaults: { b: 60, h: 100, t: 5 },
    ok: ({ b, h, t }) => 2 * t < Math.min(b, h),
    calc: ({ b, h, t }) => minus(rect(b, h), rect(b - 2 * t, h - 2 * t)),
  },
  ibeam: {
    name: "I-beam",
    dims: { b: "Flange width b", h: "Height h", tf: "Flange tf", tw: "Web tw" },
    defaults: { b: 80, h: 160, tf: 8, tw: 5 },
    ok: ({ b, h, tf, tw }) => 2 * tf < h && tw < b,
    calc: ({ b, h, tf, tw }) => {
      const web = rect(tw, h - 2 * tf);
      const flange = rect(b, tf);
      const arm = (h - tf) / 2; // parallel axis theorem moves each flange out to here
      return {
        A: web.A + 2 * flange.A,
        Ix: web.Ix + 2 * (flange.Ix + flange.A * arm ** 2),
        Iy: web.Iy + 2 * flange.Iy,
      };
    },
  },
};

export function sectionProperties(type, dims) {
  const def = SECTIONS[type];
  const used = Object.keys(def.dims);
  if (!used.every((k) => dims[k] > 0) || (def.ok && !def.ok(dims))) return null;
  const p = def.calc(dims);
  return { ...p, y: dims.h / 2, Imin: Math.min(p.Ix, p.Iy) };
}

// Typical textbook values. Real values depend on the grade and thickness.
export const MATERIALS = {
  steel: { name: "Steel S275", E: 210, fy: 275, rho: 7850 },
  aluminium: { name: "Aluminium 6082-T6", E: 70, fy: 250, rho: 2700 },
  titanium: { name: "Titanium Ti-6Al-4V", E: 114, fy: 880, rho: 4430 },
};
