// SVG drawings. Nothing here calculates results; it only draws them.

const HEAD = 130; // space above the beam for loads
const PLOT = 92; // height of one diagram
const GAP = 46; // space between diagrams

export const beamScale = (width) => ({ x0: 58, width: Math.max(width - 58 - 26, 50) });

const text = (x, y, s, cls = "", anchor = "middle") => `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor}">${s}</text>`;
const line = (x1, y1, x2, y2, cls = "thin") => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${cls}"/>`;
const path = (points) => points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

/** Vertical arrow from y1 to y2 with its head at y2. */
function arrow(x, y1, y2) {
  const back = y2 > y1 ? -9 : 9;
  return `${line(x, y1, x, y2 + back)}<path class="ink" d="M${x} ${y2}l-5 ${back}h10z"/>`;
}

function support(s, x, y, L) {
  if (s.type === "pinned") {
    const hatch = [-14, -6, 2, 10].map((d) => line(x + d, y + 28, x + d - 5, y + 34)).join("");
    return `<path class="thin" d="M${x} ${y + 8}l-13 20h26z"/>${line(x - 17, y + 28, x + 17, y + 28)}${hatch}`;
  }
  const side = s.x > L / 2 ? 1 : -1;
  const wall = x + side * 2;
  const hatch = [-24, -12, 0, 12, 24].map((d) => line(wall, y + d, wall + side * 8, y + d + 7)).join("");
  return `${line(wall, y - 28, wall, y + 34)}${hatch}`;
}

function load(p, X, y, fmt, others) {
  const down = p.value >= 0;
  const [far, tip] = down ? [y - 62, y - 9] : [y + 62, y + 9];
  if (p.type === "point") {
    return { x: X(p.x), y: far, shape: arrow(X(p.x), far, tip), hit: [X(p.x) - 14, 28], label: `${fmt(Math.abs(p.value))} kN` };
  }
  if (p.type === "moment") {
    const x = X(p.x);
    // Clockwise runs over the top from left to right
    const end = down ? 17 : -17;
    const arc = `<path class="thin" d="M${x - end} ${y + 9}A19 19 0 1 ${down ? 1 : 0} ${x + end} ${y + 9}"/>`;
    const head = `<path class="ink" d="M${x + end} ${y + 16}l${-7} -9h12z"/>`;
    return { x, y: y - 40, shape: arc + head, hit: [x - 22, 44], label: `${fmt(Math.abs(p.value))} kN m` };
  }
  const [x1, x2] = [X(p.a), X(p.b)];
  const edge = down ? y - 38 : y + 38;
  const count = Math.max(2, Math.round((x2 - x1) / 26));
  const arrows = Array.from({ length: count + 1 }, (_, i) => arrow(x1 + ((x2 - x1) * i) / count, edge, tip)).join("");
  // Put the label where it is furthest from the other loads
  const room = (x) => Math.min(999, ...others.map((o) => Math.abs(X(o) - x)));
  const spots = [1 / 2, 3 / 8, 5 / 8, 1 / 4, 3 / 4, 1 / 8, 7 / 8].map((f) => x1 + (x2 - x1) * f);
  const x = spots.find((s) => room(s) > 55) ?? spots.reduce((a, b) => (room(b) > room(a) ? b : a));
  return { x, y: edge, shape: line(x1, edge, x2, edge) + arrows, hit: [x1, x2 - x1], label: `${fmt(Math.abs(p.value))} kN/m` };
}

function loadLayer(state, X, y, fmt, right) {
  const placed = [];
  const others = state.loads.filter((p) => p.type !== "udl").map((p) => p.x);
  return state.loads
    .map((p, i) => ({ ...load(p, X, y, fmt, others), i, up: p.value >= 0 || p.type === "moment", type: p.type }))
    .map((d) => {
      const half = d.label.length * 3.9;
      const x = Math.min(Math.max(d.x, half + 2), right - half);
      let ly = d.up ? d.y - 7 : d.y + 17;
      const hits = (q) => Math.abs(q.x - x) < q.half + half + 6 && Math.abs(q.ly - ly) < 16;
      while (placed.some(hits)) ly += d.up ? -16 : 16;
      placed.push({ x, half, ly });
      const [hx, hw] = d.hit;
      const top = Math.min(d.y, y - 20);
      const bottom = Math.max(d.y, y + 20);
      const kind = { point: "point load", udl: "distributed load", moment: "moment" }[d.type];
      return `<g class="grab" data-item="loads.${d.i}" aria-label="${kind}"><rect class="hit" x="${hx}" y="${top}" width="${hw}" height="${bottom - top}"/>${d.shape}${text(x, ly, d.label, "halo")}</g>`;
    })
    .join("");
}

/** One diagram: filled curve, zero line and a marker on the largest value. */
function diagram({ top, title, unit, points, peak, X, right, sign = 1, fmt }) {
  const values = points.map((p) => p.y * sign);
  const high = Math.max(0, ...values);
  const low = Math.min(0, ...values);
  const range = high - low;
  const flat = range < 1e-9;
  const Y = (v) => (flat ? top + PLOT / 2 : top + ((high - v * sign) / range) * PLOT);
  const zero = Y(0);
  const curve = path(points.map((p) => [X(p.x), Y(p.y)]));
  const mark = () => {
    const [px, py] = [X(peak.x), Y(peak.y)];
    const label = `${fmt(peak.y)} ${unit}`;
    const half = label.length * 3.9;
    const above = py <= zero;
    const inside = Math.min(Math.max(px, 58 + half), right - half);
    return `<circle class="peak" cx="${px}" cy="${py}" r="5"/>${text(inside, above ? py - 10 : py + 20, label, "halo")}`;
  };
  return {
    Y,
    svg: `${text(0, top - 26, title, "title halo", "start")}
      <path class="area" d="${curve}L${X(points.at(-1).x)} ${zero}L${X(0)} ${zero}Z"/>
      ${line(X(0), zero, X(points.at(-1).x), zero, "axis")}
      <path class="line" d="${curve}"/>
      ${text(50, zero + 4, "0", "soft", "end")}${flat ? "" : mark()}`,
  };
}

export function drawBeam(svg, { state, result, points, fmt, cursor }) {
  const W = svg.clientWidth;
  if (!W) return;
  const { x0, width } = beamScale(W);
  const L = state.L > 0 ? state.L : 1;
  const X = (x) => x0 + (x / L) * width;
  const right = W;
  const y = HEAD;
  const firstPlot = HEAD + 112;
  const H = result ? firstPlot + 3 * PLOT + 2 * GAP + 48 : HEAD + 80;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.style.height = `${H}px`;

  const inside = (x) => x >= 0 && x <= L;
  const marks = [...new Set([0, L, ...state.supports.map((s) => s.x), ...state.loads.flatMap((p) => (p.type === "udl" ? [p.a, p.b] : [p.x]))])].filter(inside);
  const parts = [];

  let diagrams = [];
  if (result) {
    parts.push(marks.map((m) => line(X(m), y + 10, X(m), H - 26, "guide")).join(""));
    const spec = [
      ["Shear force", "kN", "V", 1e-3, result.maxShear, 1],
      ["Bending moment", "kN m", "M", 1e-3, result.maxMoment, state.flip ? -1 : 1],
      ["Deflection", "mm", "v", 1e3, result.maxDeflection, 1],
    ];
    diagrams = spec.map(([title, unit, key, scale, peak, sign], i) => ({
      key,
      scale,
      ...diagram({ top: firstPlot + i * (PLOT + GAP), title, unit, X, right, fmt, sign, points: points.map((p) => ({ x: p.x, y: p[key] * scale })), peak: { x: peak.x, y: peak.value * scale } }),
    }));
    parts.push(...diagrams.map((d) => d.svg));

    // Distances along the bottom, skipping any that would touch
    let last = -Infinity;
    const ticks = [...marks].sort((a, b) => a - b).filter((m) => {
      const ok = m === L || (X(m) - last > 40 && X(L) - X(m) > 40) || m === 0;
      if (ok) last = X(m);
      return ok;
    });
    parts.push(ticks.map((m) => text(X(m), H - 8, `${fmt(m)}${m === L ? " m" : ""}`, "soft")).join(""));
  }

  parts.push(
    state.supports
      .map((s, i) => (inside(s.x) ? `<g class="grab" data-item="supports.${i}" aria-label="${s.type} support"><rect class="hit" x="${X(s.x) - 22}" y="${y - 20}" width="44" height="62"/>${support(s, X(s.x), y, L)}</g>` : ""))
      .join(""),
    `<rect class="body" x="${X(0)}" y="${y - 8}" width="${width}" height="16"/>`,
    loadLayer(state, X, y, fmt, right),
  );
  if (result) {
    let last = -Infinity;
    let row = 0;
    parts.push(
      [...result.reactions]
        .sort((a, b) => a.x - b.x)
        .map((q) => {
          const label = `${fmt(q.force / 1000)} kN`;
          const half = label.length * 3.9;
          const x = Math.min(Math.max(X(q.x), half), right - half);
          row = x - half < last + 6 ? 1 - row : 0;
          last = x + half;
          return text(x, y + 52 + row * 15, label, "halo");
        })
        .join(""),
    );
  }
  if (cursor && diagrams.length) {
    const cx = X(cursor.x);
    parts.push(line(cx, y + 10, cx, H - 26, "axis"), ...diagrams.map((d) => `<circle class="ink" cx="${cx}" cy="${d.Y(cursor[d.key] * d.scale)}" r="4"/>`));
  }
  svg.innerHTML = parts.join("");
}

const niceStep = (span, count) => {
  const raw = span / count;
  const base = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * base).find((s) => s >= raw);
};

/** Failure load against length, with the chosen column and any test results. */
export function drawColumn(svg, { L, tests, result, solve, fmt }) {
  const W = svg.clientWidth;
  if (!W) return;
  const H = 360;
  const box = { left: 62, right: W - 14, top: 34, bottom: H - 48 };
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.style.height = `${H}px`;

  const maxL = 1.6 * Math.max(L, ...tests.map((t) => t.length / 1000));
  const measured = Math.max(0, ...tests.map((t) => t.load));
  const maxP = 1.2 * Math.max(result.failure * 1.5 > result.squash ? result.squash : result.failure * 3, measured);
  const X = (l) => box.left + (l / maxL) * (box.right - box.left);
  const Y = (p) => box.bottom - (p / maxP) * (box.bottom - box.top);
  const kN = maxP >= 2000;
  const unit = kN ? 1000 : 1;

  const curve = Array.from({ length: 300 }, (_, i) => ((i + 1) / 300) * maxL)
    .map((l) => ({ l, ...solve(l) }))
    .filter((p) => p.euler <= maxP);
  const failure = Array.from({ length: 301 }, (_, i) => ((i + 0.5) / 301) * maxL).map((l) => [X(l), Y(Math.min(solve(l).failure, maxP))]);

  const stepP = niceStep(maxP / unit, 4);
  const stepL = niceStep(maxL * 1000, W < 500 ? 3 : 6);
  const parts = [text(0, 16, `Failure load (${kN ? "kN" : "N"})`, "title", "start")];
  parts.push(`<path class="area" d="${path(failure)}L${box.right} ${box.bottom}L${box.left} ${box.bottom}Z"/>`);
  for (let p = 0; p * unit <= maxP; p += stepP) parts.push(text(box.left - 8, Y(p * unit) + 4, fmt(p), "soft", "end"));
  for (let l = 0; l <= maxL * 1000; l += stepL) parts.push(text(X(l / 1000), box.bottom + 18, fmt(l), "soft"));
  parts.push(text((box.left + box.right) / 2, H - 8, "Column length (mm)", "soft"));
  parts.push(line(box.left, box.bottom, box.right, box.bottom, "axis"), line(box.left, box.top, box.left, box.bottom, "axis"));
  if (result.squash <= maxP) {
    parts.push(line(box.left, Y(result.squash), box.right, Y(result.squash), "dash"), text(box.right, Y(result.squash) - 8, "Yield", "halo", "end"));
  }
  if (curve.length) parts.push(`<path class="line" d="${path(curve.map((p) => [X(p.l), Y(p.euler)]))}"/>`, text(box.right, Y(solve(maxL * 0.82).failure) - 8, "Euler buckling", "halo", "end"));
  parts.push(...tests.map((t) => `<circle class="thin" cx="${X(t.length / 1000)}" cy="${Y(t.load)}" r="5"><title>${fmt(t.length)} mm, ${fmt(t.load)} N</title></circle>`));

  const [px, py] = [X(L), Y(result.failure)];
  parts.push(line(px, py, px, box.bottom, "guide"), `<circle class="peak" cx="${px}" cy="${py}" r="7"/>`, text(px + 12, py - 10, `${fmt(result.failure / 1000)} kN`, "halo title", "start"));
  svg.innerHTML = parts.join("");
}
