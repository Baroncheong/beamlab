// Textbook cases with known answers. The Checks table on the page and the
// automated tests both run these, so the page shows live results.

import { solveBeam, at } from "./beam.js";

const L = 4; // m
const P = 5000; // N
const w = 2000; // N/m
const Mo = 3000; // N m
const EI = 4e5; // N m^2

const pin = (x) => ({ type: "pinned", x });
const fix = (x) => ({ type: "fixed", x });
const point = (x) => ({ type: "point", x, value: P });
const udl = (b = L) => ({ type: "udl", a: 0, b, value: w });
const maxM = (r) => Math.abs(r.maxMoment.value);
const maxD = (r) => Math.abs(r.maxDeflection.value);

const define = (name, beam, checks) => ({ name, beam: { L, EI, ...beam }, checks });
const M = (formula, expected) => ({ what: "Max moment", unit: "kN m", scale: 1e-3, formula, expected, get: maxM });
const D = (formula, expected) => ({ what: "Max deflection", unit: "mm", scale: 1e3, formula, expected, get: maxD });

const b = 1; // distance from an off-centre load to the right support
const a = 1; // overhang length
const span = L - a;

export const CASES = [
  define("Simply supported, central load", { supports: [pin(0), pin(L)], loads: [point(L / 2)] }, [
    M("PL/4", (P * L) / 4),
    D("PL³/48EI", (P * L ** 3) / (48 * EI)),
  ]),
  define("Simply supported, off-centre load", { supports: [pin(0), pin(L)], loads: [point(L - b)] }, [
    M("Pab/L", (P * (L - b) * b) / L),
    D("Pb(L²−b²)^1.5 / 9√3LEI", (P * b * (L * L - b * b) ** 1.5) / (9 * Math.sqrt(3) * L * EI)),
  ]),
  define("Simply supported, uniform load", { supports: [pin(0), pin(L)], loads: [udl()] }, [
    M("wL²/8", (w * L * L) / 8),
    D("5wL⁴/384EI", (5 * w * L ** 4) / (384 * EI)),
  ]),
  define("Simply supported, moment at one end", { supports: [pin(0), pin(L)], loads: [{ type: "moment", x: 0, value: Mo }] }, [
    D("ML²/9√3EI", (Mo * L * L) / (9 * Math.sqrt(3) * EI)),
  ]),
  define("Cantilever, load at the tip", { supports: [fix(0)], loads: [point(L)] }, [
    M("PL", P * L),
    D("PL³/3EI", (P * L ** 3) / (3 * EI)),
  ]),
  define("Cantilever, uniform load", { supports: [fix(0)], loads: [udl()] }, [
    M("wL²/2", (w * L * L) / 2),
    D("wL⁴/8EI", (w * L ** 4) / (8 * EI)),
  ]),
  define("Fixed at both ends, central load", { supports: [fix(0), fix(L)], loads: [point(L / 2)] }, [
    M("PL/8", (P * L) / 8),
    D("PL³/192EI", (P * L ** 3) / (192 * EI)),
  ]),
  define("Fixed at both ends, uniform load", { supports: [fix(0), fix(L)], loads: [udl()] }, [
    M("wL²/12", (w * L * L) / 12),
    D("wL⁴/384EI", (w * L ** 4) / (384 * EI)),
  ]),
  define("Propped cantilever, uniform load", { supports: [fix(0), pin(L)], loads: [udl()] }, [
    M("wL²/8", (w * L * L) / 8),
    { what: "Prop reaction", unit: "kN", scale: 1e-3, formula: "3wL/8", expected: (3 * w * L) / 8, get: (r) => r.reactions[1].force },
  ]),
  define("Two equal spans, uniform load", { supports: [pin(0), pin(L / 2), pin(L)], loads: [udl()] }, [
    M("w(L/2)²/8", (w * (L / 2) ** 2) / 8),
    { what: "Middle reaction", unit: "kN", scale: 1e-3, formula: "5w(L/2)/4", expected: (5 * w * (L / 2)) / 4, get: (r) => r.reactions[1].force },
  ]),
  define("Overhang, load at the tip", { supports: [pin(0), pin(span)], loads: [point(L)] }, [
    { what: "Tip deflection", unit: "mm", scale: 1e3, formula: "Pa²(s+a)/3EI", expected: (P * a * a * L) / (3 * EI), get: (r) => -at(r, L).v },
  ]),
];

export function runCases() {
  return CASES.flatMap(({ name, beam, checks }) => {
    const result = solveBeam(beam);
    return checks.map((c) => {
      const got = c.get(result);
      return { name, ...c, got, error: Math.abs(got / c.expected - 1) };
    });
  });
}
