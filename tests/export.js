// Solves the beams in a JSON file and prints results for python/validate.py.
import { readFileSync } from "node:fs";
import { solveBeam, at } from "../js/beam.js";

const beams = JSON.parse(readFileSync(process.argv[2], "utf8"));
const out = beams.map((beam) => {
  const r = solveBeam(beam);
  return {
    forces: r.reactions.map((q) => q.force),
    moments: r.reactions.map((q) => q.moment),
    maxima: [r.maxShear, r.maxMoment, r.maxDeflection].map((m) => Math.abs(m.value)),
    stations: beam.stations.map((x) => {
      const p = at(r, x);
      return [p.V, p.M, p.v];
    }),
  };
});
console.log(JSON.stringify(out));
