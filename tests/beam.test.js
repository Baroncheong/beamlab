import test from "node:test";
import assert from "node:assert/strict";
import { solveBeam, at, sample, BeamError } from "../js/beam.js";
import { runCases } from "../js/cases.js";
import { sectionProperties } from "../js/section.js";
import { solveColumn, parseTests, END_CONDITIONS } from "../js/column.js";

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} is not close to ${b}`);
const pin = (x) => ({ type: "pinned", x });

for (const c of runCases()) {
  test(`${c.name}: ${c.what.toLowerCase()} = ${c.formula}`, () => near(c.got / c.expected, 1));
}

const mixed = {
  L: 6,
  EI: 1e6,
  supports: [pin(0.5), pin(3), { type: "fixed", x: 6 }],
  loads: [
    { type: "point", x: 1.7, value: 8000 },
    { type: "point", x: 0, value: -1500 },
    { type: "udl", a: 2, b: 5, value: 3000 },
    { type: "moment", x: 4, value: 2500 },
  ],
};

test("reactions balance the loads", () => {
  const r = solveBeam(mixed);
  near(r.reactions.reduce((s, q) => s + q.force, 0), 8000 - 1500 + 9000);
  // Anticlockwise moments about x = 0
  const support = r.reactions.reduce((s, q) => s + q.force * q.x + q.moment, 0);
  near(support, 8000 * 1.7 + 9000 * 3.5 + 2500);
});

test("the beam does not move at its supports, and shear and moment close to zero", () => {
  const r = solveBeam({ ...mixed, supports: [pin(0.5), pin(5)] });
  near(at(r, 0.5).v, 0);
  near(at(r, 5).v, 0);
  near(at(r, 6, "left").M, 0, 1e-6);
  near(at(r, 6, "left").V, 0, 1e-6);
});

test("shear steps by the size of a point load", () => {
  const r = solveBeam({ L: 4, EI: 1, supports: [pin(0), pin(4)], loads: [{ type: "point", x: 1, value: 100 }] });
  near(at(r, 1, "left").V - at(r, 1).V, 100);
});

test("no sampled point beats the reported maximum", () => {
  const r = solveBeam(mixed);
  for (const p of sample(r, 500)) {
    assert.ok(Math.abs(p.M) <= Math.abs(r.maxMoment.value) * (1 + 1e-9));
    assert.ok(Math.abs(p.v) <= Math.abs(r.maxDeflection.value) * (1 + 1e-9));
  }
});

test("a turning point exactly on a search step is still found", () => {
  // The slope is exactly zero at midspan here, which a sign-change search can miss
  for (const L of [1, 2, 3, 5, 6, 8, 10]) {
    const ends = [0, L].map((x) => ({ type: "fixed", x }));
    const r = solveBeam({ L, EI: 1e6, supports: ends, loads: [{ type: "udl", a: 0, b: L, value: 5000 }] });
    near(Math.abs(r.maxDeflection.value) / ((5000 * L ** 4) / 384e6), 1);
  }
});

test("impossible beams are refused", () => {
  const load = [{ type: "point", x: 1, value: 1 }];
  const beam = (o) => () => solveBeam({ L: 2, EI: 1, supports: [pin(0), pin(2)], loads: load, ...o });
  assert.throws(beam({ supports: [pin(0)] }), BeamError);
  assert.throws(beam({ supports: [pin(1), pin(1)] }), BeamError);
  assert.throws(beam({ L: 0 }), BeamError);
  assert.throws(beam({ loads: [{ type: "point", x: 3, value: 1 }] }), BeamError);
  assert.throws(beam({ loads: [{ type: "udl", a: 1, b: 1, value: 1 }] }), BeamError);
});

test("section properties", () => {
  near(sectionProperties("rect", { b: 2, h: 3 }).Ix, 4.5);
  near(sectionProperties("round", { h: 2 }).Ix, Math.PI / 4);
  // An I-beam is a rectangle with two side rectangles removed
  const i = sectionProperties("ibeam", { b: 80, h: 160, tf: 8, tw: 5 });
  near(i.Ix, (80 * 160 ** 3 - 75 * 144 ** 3) / 12);
  assert.equal(sectionProperties("tube", { h: 10, t: 5 }), null);
});

test("column loads and end conditions", () => {
  const c = solveColumn({ L: 2, E: 210e9, fy: 275e6, A: 1e-4, Imin: 1e-9, K: 1 });
  near(c.euler, (Math.PI ** 2 * 210) / 4);
  assert.equal(c.mode, "buckling");
  // Fixed-pinned: the critical kL is the first root of tan(x) = x
  let x = 4.5;
  for (let i = 0; i < 50; i++) x -= (Math.tan(x) - x) / Math.tan(x) ** 2;
  near(END_CONDITIONS.fp.K, Math.PI / x, 1e-4);
});

test("test data is read line by line", () => {
  const { rows, bad } = parseTests("500, 120\n\n600 90\nhello\n700, -4");
  assert.deepEqual(rows, [{ length: 500, load: 120 }, { length: 600, load: 90 }]);
  assert.deepEqual(bad, [4, 5]);
});
