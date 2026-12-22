import { solveBeam, at, sample, BeamError } from "./beam.js";
import { SECTIONS, MATERIALS, sectionProperties } from "./section.js";
import { solveColumn, parseTests, END_CONDITIONS } from "./column.js";
import { runCases } from "./cases.js";
import { drawBeam, drawColumn, beamScale } from "./draw.js";

const $ = (id) => document.getElementById(id);
const STORE = "beamlab-v1";

// What the page remembers. Units here are the ones on screen: m, kN, kN/m, kN m, mm.
const START = {
  L: 6,
  supports: [{ type: "pinned", x: 0 }, { type: "pinned", x: 4.5 }],
  loads: [{ type: "udl", a: 0, b: 4.5, value: 4 }, { type: "point", x: 6, value: 5 }],
  self: false,
  flip: false,
  material: "steel",
  E: 210,
  fy: 275,
  rho: 7850,
  section: "ibeam",
  dims: { b: 80, h: 160, tf: 8, tw: 5, t: 5 },
  colL: 3000,
  ends: "pp",
  tests: "",
};

const PRESETS = {
  "Overhanging beam": (L) => ({ supports: [["pinned", 0], ["pinned", 0.75 * L]], loads: [{ type: "udl", a: 0, b: 0.75 * L, value: 4 }, { type: "point", x: L, value: 5 }] }),
  "Simply supported": (L) => ({ supports: [["pinned", 0], ["pinned", L]], loads: [{ type: "point", x: L / 2, value: 10 }] }),
  Cantilever: (L) => ({ supports: [["fixed", 0]], loads: [{ type: "point", x: L, value: 3 }] }),
  "Propped cantilever": (L) => ({ supports: [["fixed", 0], ["pinned", L]], loads: [{ type: "udl", a: 0, b: L, value: 5 }] }),
  "Fixed at both ends": (L) => ({ supports: [["fixed", 0], ["fixed", L]], loads: [{ type: "udl", a: 0, b: L, value: 5 }] }),
  "Two spans": (L) => ({ supports: [["pinned", 0], ["pinned", L / 2], ["pinned", L]], loads: [{ type: "udl", a: 0, b: L, value: 5 }] }),
};

const round = (x) => Math.round(x * 1000) / 1000;
const clone = (o) => JSON.parse(JSON.stringify(o));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Three significant figures without exponent notation for everyday sizes. */
function fmt(x) {
  if (!Number.isFinite(x)) return "–";
  const size = Math.abs(x);
  if (size < 5e-7) return "0";
  if (size >= 1000) return Math.round(x).toLocaleString("en-GB").replace("-", "−");
  return String(Number(x.toPrecision(3))).replace("-", "−");
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (saved && Array.isArray(saved.loads) && Array.isArray(saved.supports) && saved.dims) return { ...clone(START), ...saved };
  } catch {
    // Storage can be blocked or hold something unreadable. The default beam is fine.
  }
  return clone(START);
}

let state;
let result = null;
const history = [];

function change(edit, { redrawForm = true } = {}) {
  history.push(clone(state));
  if (history.length > 100) history.shift();
  edit(state);
  if (redrawForm) fillForm();
  update();
}

// ---------- Form ----------

const number = (label, path, value, step = "any") =>
  `<label>${label} <input type="number" step="${step}" data-path="${path}" id="f-${path.replaceAll(".", "-")}" value="${esc(value ?? "")}"></label>`;
const remove = (list, i, what) => `<button type="button" data-remove="${list}.${i}" aria-label="Remove ${what}">✕</button>`;

function fillForm() {
  $("L").value = state.L;
  $("self").checked = state.self;
  $("flip").checked = state.flip;
  $("supports").innerHTML = state.supports
    .map(
      (s, i) => `<div class="item">
        <label>Type <select data-path="supports.${i}.type" id="f-supports-${i}-type">
          <option value="pinned"${s.type === "pinned" ? " selected" : ""}>Pinned</option>
          <option value="fixed"${s.type === "fixed" ? " selected" : ""}>Fixed</option></select></label>
        ${number("Position (m)", `supports.${i}.x`, s.x, 0.1)}${remove("supports", i, "support")}</div>`,
    )
    .join("");
  $("loads").innerHTML = state.loads
    .map((p, i) => {
      const at = `loads.${i}`;
      if (p.type === "udl") {
        return `<div class="item udl"><strong>Distributed load</strong>${number("kN/m", `${at}.value`, p.value)}${number("From (m)", `${at}.a`, p.a, 0.1)}${number("To (m)", `${at}.b`, p.b, 0.1)}${remove("loads", i, "distributed load")}</div>`;
      }
      const [name, unit] = p.type === "point" ? ["Point load", "kN"] : ["Moment", "kN m"];
      return `<div class="item"><strong>${name}</strong>${number(`Size (${unit})`, `${at}.value`, p.value)}${number("Position (m)", `${at}.x`, p.x, 0.1)}${remove("loads", i, name.toLowerCase())}</div>`;
    })
    .join("");
  for (const id of ["material", "E", "fy", "rho", "section", "colL", "ends", "tests"]) $(id).value = state[id];
  $("dims").innerHTML = Object.entries(SECTIONS[state.section].dims)
    .map(([key, label]) => number(`${label} (mm)`, `dims.${key}`, state.dims[key]))
    .join("");
  $("undo").disabled = !history.length;
}

const readValue = (el) => (el.type === "checkbox" ? el.checked : el.type === "number" ? (el.value === "" ? NaN : Number(el.value)) : el.value);

function setPath(target, path, value) {
  const keys = path.split(".");
  const last = keys.pop();
  keys.reduce((o, k) => o[k], target)[last] = value;
}

function onInput(event) {
  const el = event.target;
  const path = el.dataset.path ?? el.id;
  const value = readValue(el);
  const whole = path === "material" || path === "section";
  change(
    (s) => {
      setPath(s, path, value);
      if (path === "material" && MATERIALS[value]) Object.assign(s, pick(MATERIALS[value]));
      if (["E", "fy", "rho"].includes(path)) s.material = "custom";
      if (path === "section") Object.assign(s.dims, SECTIONS[value].defaults);
    },
    { redrawForm: whole },
  );
  $("material").value = state.material;
  $("undo").disabled = false;
}
const pick = ({ E, fy, rho }) => ({ E, fy, rho });

function addItem(kind) {
  change((s) => {
    const used = s.loads.map((p) => p.x);
    const x = [0.5, 0.25, 0.75, 1, 0.1, 0.6, 0.35, 0.9].map((f) => round(f * s.L)).find((v) => !used.includes(v)) ?? round(s.L / 2);
    if (kind === "support") s.supports.push({ type: "pinned", x: freeSpot(s) });
    if (kind === "point") s.loads.push({ type: "point", x, value: 5 });
    if (kind === "moment") s.loads.push({ type: "moment", x, value: 5 });
    if (kind === "udl") s.loads.push({ type: "udl", a: 0, b: s.L, value: 2 });
  });
}

// Middle of the widest gap, so a new support never lands on an old one.
function freeSpot({ L, supports }) {
  const xs = [0, ...supports.map((s) => s.x).sort((a, b) => a - b), L];
  if (!supports.some((s) => s.x === 0)) return 0;
  if (!supports.some((s) => s.x === L)) return L;
  let best = 1;
  for (let i = 2; i < xs.length; i++) if (xs[i] - xs[i - 1] > xs[best] - xs[best - 1]) best = i;
  return round((xs[best] + xs[best - 1]) / 2);
}

// ---------- Calculation ----------

function getSection() {
  const mm = Object.fromEntries(Object.entries(state.dims).map(([k, v]) => [k, v / 1000]));
  const p = sectionProperties(state.section, mm);
  if (!p) throw new BeamError("Check the section sizes. They must be above zero, and the walls must fit inside the section.");
  return p;
}

function calculate() {
  const section = getSection();
  if (!(state.E > 0) || !(state.fy > 0) || !(state.rho >= 0)) throw new BeamError("Check the material values. They must be above zero.");
  const loads = state.loads.map((p) => ({ ...p, value: p.value * 1000 }));
  const weight = section.A * state.rho * 9.81;
  if (state.self) loads.push({ type: "udl", a: 0, b: state.L, value: weight });
  const solved = solveBeam({ L: state.L, EI: state.E * 1e9 * section.Ix, supports: state.supports, loads });
  const stress = (Math.abs(solved.maxMoment.value) * section.y) / section.Ix;
  return { ...solved, section, stress, weight };
}

const figure = (label, value, detail) => `<div><dt>${label}</dt><dd><b>${value}</b><span>${detail}</span></dd></div>`;

function showBeam() {
  const r = result;
  const ratio = (state.fy * 1e6) / r.stress;
  $("results").innerHTML = [
    ...[...r.reactions]
      .sort((a, b) => a.x - b.x)
      .map((q) => figure(`Reaction at ${fmt(q.x)} m`, `${fmt(q.force / 1000)} kN`, q.type === "fixed" ? `moment ${fmt(q.moment / 1000)} kN m anticlockwise` : "upwards")),
    figure("Largest shear", `${fmt(Math.abs(r.maxShear.value) / 1000)} kN`, `at ${fmt(r.maxShear.x)} m`),
    figure("Largest moment", `${fmt(Math.abs(r.maxMoment.value) / 1000)} kN m`, `${r.maxMoment.value < 0 ? "hogging" : "sagging"}, at ${fmt(r.maxMoment.x)} m`),
    figure("Largest deflection", `${fmt(Math.abs(r.maxDeflection.value) * 1000)} mm`, `${r.maxDeflection.value > 0 ? "up" : "down"}, at ${fmt(r.maxDeflection.x)} m`),
    figure("Bending stress", `${fmt(r.stress / 1e6)} MPa`, Number.isFinite(ratio) ? (ratio < 1 ? `above yield, ${fmt(1 / ratio)} times over` : `yield is ${fmt(ratio)} times higher`) : "no bending"),
  ].join("");
  $("stations").tBodies[0].innerHTML = Array.from({ length: 11 }, (_, i) => {
    const p = at(r, (state.L * i) / 10, i === 10 ? "left" : "right");
    return `<tr><td>${fmt(p.x)}</td><td>${fmt(p.V / 1000)}</td><td>${fmt(p.M / 1000)}</td><td>${fmt(p.v * 1000)}</td></tr>`;
  }).join("");
}

function columnInput(section, L) {
  return { L, E: state.E * 1e9, fy: state.fy * 1e6, A: section.A, Imin: section.Imin, K: END_CONDITIONS[state.ends].K };
}

function showColumn(section) {
  const L = state.colL / 1000;
  const { rows, bad } = parseTests(state.tests);
  if (!(L > 0)) {
    $("columnResults").innerHTML = "";
    $("columnNote").textContent = "Enter a column length above zero.";
    $("buckle").innerHTML = "";
    return;
  }
  const c = solveColumn(columnInput(section, L));
  $("columnResults").innerHTML = [
    figure("Fails at", `${fmt(c.failure / 1000)} kN`, c.mode === "buckling" ? "by buckling" : "by yielding"),
    figure("Euler load", `${fmt(c.euler / 1000)} kN`, `effective length ${fmt(c.Le * 1000)} mm`),
    figure("Yield load", `${fmt(c.squash / 1000)} kN`, "yield stress × area"),
    figure("Slenderness", fmt(c.slenderness), `Euler governs above ${fmt(c.limitSlenderness)}`),
  ].join("");
  const near = c.slenderness > 0.5 * c.limitSlenderness && c.slenderness < 1.5 * c.limitSlenderness;
  $("columnNote").textContent = near ? "This column is near the change between yielding and buckling. Real columns fail noticeably below both lines here, so treat this load as an upper limit." : "";

  const compared = rows.map((t) => ({ ...t, theory: solveColumn(columnInput(section, t.length / 1000)).failure }));
  const gap = compared.reduce((sum, t) => sum + (t.load / t.theory - 1), 0) / compared.length;
  $("testNote").textContent = [
    rows.length ? `${rows.length} ${rows.length === 1 ? "test" : "tests"} plotted. On average ${fmt(Math.abs(gap) * 100)}% ${gap < 0 ? "below" : "above"} theory.` : "Your tests appear on the chart as circles.",
    bad.length ? `Couldn't read line ${bad.join(", ")}.` : "",
  ].join(" ").trim();
  drawColumn($("buckle"), { L, tests: rows, result: c, fmt, solve: (x) => solveColumn(columnInput(section, x)) });
}

function update() {
  $("error").hidden = true;
  try {
    const s = getSection();
    $("props").textContent = `Area ${fmt(s.A * 1e6)} mm². I = ${fmt(s.Ix * 1e12)} mm⁴ about the bending axis, ${fmt(s.Iy * 1e12)} mm⁴ sideways.`;
    result = calculate();
    showBeam();
    showColumn(s);
  } catch (e) {
    if (!(e instanceof BeamError)) throw e;
    result = null;
    $("error").textContent = e.message;
    $("error").hidden = false;
    $("results").innerHTML = "";
    $("stations").tBodies[0].innerHTML = "";
  }
  $("copy").disabled = !result;
  draw();
  try {
    localStorage.setItem(STORE, JSON.stringify(state));
  } catch {
    // Nothing is lost for this visit if the browser blocks storage.
  }
}

const draw = (cursor) => drawBeam($("plot"), { state, result, points: result && sample(result), fmt, cursor });

// ---------- Moving things on the drawing ----------

const HINT = $("readout").textContent;
let drag = null;

function toBeam(event) {
  const { x0, width } = beamScale($("plot").clientWidth);
  return ((event.clientX - $("plot").getBoundingClientRect().left - x0) / width) * state.L;
}

function moveTo(item, x) {
  const snap = state.L > 2 ? 0.05 : 0.01;
  const put = (v) => round(Math.min(Math.max(Math.round(v / snap) * snap, 0), state.L));
  const [list, i] = item.name.split(".");
  const target = state[list][i];
  if (target.type !== "udl") {
    target.x = put(x);
    return;
  }
  const length = item.b - item.a;
  target.a = Math.min(put(item.a + x - item.from), round(state.L - length));
  target.b = round(target.a + length);
}

$("plot").addEventListener("pointerdown", (event) => {
  const grab = event.target.closest("[data-item]");
  if (!grab) return;
  event.preventDefault();
  const name = grab.dataset.item;
  const [list, i] = name.split(".");
  history.push(clone(state));
  drag = { name, from: toBeam(event), ...state[list][i] };
  $("plot").setPointerCapture(event.pointerId);
});
$("plot").addEventListener("pointermove", (event) => {
  if (drag) {
    moveTo(drag, toBeam(event));
    fillForm();
    update();
    return;
  }
  const x = toBeam(event);
  if (!result || x < 0 || x > state.L) return;
  const p = at(result, x);
  draw(p);
  $("readout").textContent = `At ${x.toFixed(2)} m: shear ${fmt(p.V / 1000)} kN, moment ${fmt(p.M / 1000)} kN m, deflection ${fmt(p.v * 1000)} mm`;
});
const drop = () => (drag = null);
$("plot").addEventListener("pointerup", drop);
$("plot").addEventListener("pointercancel", drop);
$("plot").addEventListener("pointerleave", () => {
  if (drag) return;
  draw();
  $("readout").textContent = HINT;
});

// ---------- Buttons ----------

document.addEventListener("click", (event) => {
  const { add, remove: gone } = event.target.closest("button")?.dataset ?? {};
  if (add) addItem(add);
  if (gone) {
    const [list, i] = gone.split(".");
    change((s) => s[list].splice(i, 1));
  }
});
$("preset").addEventListener("change", (event) => {
  const make = PRESETS[event.target.value];
  if (!make) return;
  const L = state.L > 0 ? state.L : START.L;
  const p = make(L);
  change((s) => {
    s.L = L;
    s.supports = p.supports.map(([type, x]) => ({ type, x: round(x) }));
    s.loads = p.loads.map((q) => (q.type === "udl" ? { ...q, b: round(q.b) } : { ...q, x: round(q.x) }));
  });
  event.target.value = "";
});
$("undo").addEventListener("click", () => {
  if (history.length) state = history.pop();
  fillForm();
  update();
});
$("copy").addEventListener("click", async () => {
  const figures = [...$("results").children].map((d) => `${d.querySelector("dt").textContent}: ${d.querySelector("b").textContent} (${d.querySelector("span").textContent})`);
  const table = [...$("stations").rows].map((r) => [...r.cells].map((c) => c.textContent).join("\t"));
  try {
    await navigator.clipboard.writeText([...figures, "", ...table].join("\n"));
    $("copied").textContent = "Copied";
  } catch {
    $("copied").textContent = "Your browser blocked copying.";
  }
  setTimeout(() => ($("copied").textContent = ""), 3000);
});
for (const id of ["form", "columnForm"]) $(id).addEventListener("input", onInput);

// ---------- Start ----------

const options = (o) => Object.entries(o).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join("");
$("preset").innerHTML = `<option value="">Choose a beam</option>${Object.keys(PRESETS).map((k) => `<option>${k}</option>`).join("")}`;
$("material").innerHTML = `${options(MATERIALS)}<option value="custom">Custom</option>`;
$("section").innerHTML = options(SECTIONS);
$("ends").innerHTML = options(END_CONDITIONS);

function showCases() {
  const rows = runCases();
  const heads = [...$("cases").tHead.rows[0].cells].map((c) => c.textContent);
  $("cases").tBodies[0].innerHTML = rows
    .map((c) => {
      const cells = [c.name, c.what, c.formula, ...[c.expected, c.got].map((v) => `${(v * c.scale).toFixed(3)} ${c.unit}`), c.error < 1e-9 ? "&lt; 0.0000001%" : `${(c.error * 100).toPrecision(2)}%`];
      return `<tr>${cells.map((t, i) => `<td data-label="${heads[i]}">${t}</td>`).join("")}</tr>`;
    })
    .join("");
  const passed = rows.filter((c) => c.error < 1e-6).length;
  $("caseNote").textContent = `${passed} of ${rows.length} match their formula.`;
}

function start() {
  state = load();
  fillForm();
  update();
  showCases();
  let width = 0;
  new ResizeObserver(() => {
    if ($("plot").clientWidth === width) return;
    width = $("plot").clientWidth;
    update();
  }).observe($("plot"));
}
start();
