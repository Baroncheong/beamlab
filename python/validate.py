"""Checks the JavaScript solver against a second method.

The website uses the stiffness method. This script solves the same random beams
with Macaulay's method (integrate EI v'' = M four times over, with step
functions), written separately in Python, and compares the two.

Run from the project folder:  python3 python/validate.py
Needs Node.js and NumPy.
"""

import json
import random
import subprocess
import tempfile
from math import factorial
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
N_BEAMS = 1000


def step(x, a, n):
    """Macaulay bracket <x - a>^n."""
    return (x - a) ** n if x >= a else 0.0


def basis(x, a, order, derivative):
    """Effect at x of a unit action at a, on v''..v, after integration.

    order: 1 for an upward force, 0 for a clockwise moment, 2 for an upward UDL.
    derivative: 0 for EI*v, 1 for EI*slope, 2 for moment, 3 for shear.
    """
    n = order + 2 - derivative
    return step(x, a, n) / factorial(n) if n >= 0 else 0.0


def solve(beam):
    """Return reactions and a function giving V, M and v at x."""
    L, EI = beam["L"], beam["EI"]
    known = []  # (size, position, order), upwards and clockwise positive
    for p in beam["loads"]:
        if p["type"] == "point":
            known.append((-p["value"], p["x"], 1))
        elif p["type"] == "moment":
            known.append((p["value"], p["x"], 0))
        else:
            known += [(-p["value"], p["a"], 2), (p["value"], p["b"], 2)]

    unknown = []  # reactions, then two integration constants
    for i, s in enumerate(beam["supports"]):
        unknown.append((i, "force", s["x"], 1))
        if s["type"] == "fixed":
            unknown.append((i, "moment", s["x"], 0))

    def row(x, d):
        constants = {0: [x, 1.0], 1: [1.0, 0.0]}[d]
        coeffs = [basis(x, a, order, d) for _, _, a, order in unknown] + constants
        return coeffs, -sum(q * basis(x, a, order, d) for q, a, order in known)

    rows = []
    for s in beam["supports"]:
        rows.append(row(s["x"], 0))
        if s["type"] == "fixed":
            rows.append(row(s["x"], 1))
    # Equilibrium of the whole beam: vertical forces, then moments about x = L
    def size(q, a, order):
        return q * (L - a if order == 2 else 1 if order == 1 else 0)

    def turn(q, a, order):
        return q * (L - a) ** order / factorial(order)

    for f in (size, turn):
        rows.append(([f(1, a, o) for _, _, a, o in unknown] + [0, 0], -sum(f(*k) for k in known)))

    x = np.linalg.solve(np.array([r[0] for r in rows]), np.array([r[1] for r in rows]))
    actions = known + [(x[i], u[2], u[3]) for i, u in enumerate(unknown)]
    c1, c2 = x[-2:]

    def at(pos):
        total = [sum(q * basis(pos, a, o, d) for q, a, o in actions) for d in (3, 2, 0)]
        return total[0], total[1], (total[2] + c1 * pos + c2) / EI

    forces = [0.0] * len(beam["supports"])
    moments = [0.0] * len(beam["supports"])
    for value, (i, kind, _, _) in zip(x, unknown):
        if kind == "force":
            forces[i] = value
        else:
            moments[i] = -value  # the website reports anticlockwise as positive
    return forces, moments, at


def random_beam(rng):
    L = round(rng.uniform(1, 12), 2)
    grid = [round(L * i / 20, 4) for i in range(21)]
    positions = sorted(rng.sample(grid, rng.randint(1, 4)))
    supports = [{"type": rng.choice(["pinned", "fixed"]), "x": x} for x in positions]
    if len(supports) == 1:
        supports[0]["type"] = "fixed"
    loads = []
    for _ in range(rng.randint(1, 5)):
        kind = rng.choice(["point", "udl", "moment"])
        value = round(rng.uniform(-10e3, 10e3), 1)
        if kind == "udl":
            a, b = sorted(rng.sample(grid, 2))
            loads.append({"type": kind, "a": a, "b": b, "value": value})
        else:
            loads.append({"type": kind, "x": rng.choice(grid), "value": value})
    # Read values between grid points, where shear and moment have no steps
    stations = [L * (i + 0.37) / 20 for i in range(20)]
    return {"L": L, "EI": 10 ** rng.uniform(4, 7), "supports": supports, "loads": loads, "stations": stations}


def main():
    rng = random.Random(1)
    beams = [random_beam(rng) for _ in range(N_BEAMS)]
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "beams.json"
        path.write_text(json.dumps(beams))
        done = subprocess.run(["node", ROOT / "tests" / "export.js", path], capture_output=True, text=True, check=True)
    website = json.loads(done.stdout)

    worst = dict.fromkeys(["Support force", "Support moment", "Shear", "Moment", "Deflection"], 0.0)

    too_big = dict.fromkeys(["Shear", "Moment", "Deflection"], 0.0)
    too_small = dict(too_big)

    def compare(name, a, b, scale):
        difference = np.abs(np.array(a) - np.array(b)).max()
        worst[name] = max(worst[name], float(difference / scale))

    for beam, web in zip(beams, website):
        # Some true answers are exactly zero, so differences are measured against
        # the size of the loads. Deflection is measured against its own maximum.
        force = sum(abs(p["value"]) * {"point": 1, "moment": 1 / beam["L"]}.get(p["type"], p.get("b", 0) - p.get("a", 0))
                    for p in beam["loads"])
        moment = force * beam["L"]
        forces, moments, at = solve(beam)
        here = np.array([at(x) for x in beam["stations"]])
        there = np.array(web["stations"])
        compare("Support force", web["forces"], forces, force)
        compare("Support moment", web["moments"], moments, moment)
        floor = 1e-9 * force * beam["L"] ** 3 / beam["EI"]  # for beams that do not bend at all
        sizes = [force, moment, max(np.abs(here[:, 2]).max(), floor)]
        for i, name in enumerate(["Shear", "Moment", "Deflection"]):
            compare(name, there[:, i], here[:, i], sizes[i])

        # The maxima come from a search, so check them against a fine sweep that
        # also looks just before and after every step in the loading.
        L = beam["L"]
        steps = [s["x"] for s in beam["supports"]]
        for p in beam["loads"]:
            steps += [p["a"], p["b"]] if p["type"] == "udl" else [p["x"]]
        sweep = [L * i / 1000 for i in range(1001)] + [x + d * L for x in [*steps, L] for d in (-1e-7, 1e-7)]
        found = np.abs([at(x) for x in sweep if 0 <= x < L]).max(axis=0)
        for i, name in enumerate(["Shear", "Moment", "Deflection"]):
            missed = float((found[i] - web["maxima"][i]) / sizes[i])
            too_big[name] = max(too_big[name], -missed)
            too_small[name] = max(too_small[name], missed)

    print(f"{N_BEAMS} random beams, stiffness method against Macaulay's method")
    print("Largest difference (forces relative to the total load, deflection to its maximum):")
    for name, value in worst.items():
        print(f"  {name:15} {value:.1e}")
    # A sweep steps over the exact peak, so it may fall slightly short of the
    # website. It should never find anything bigger.
    print("Reported maxima against a 1,000-step sweep (above it, below it):")
    for name in too_big:
        print(f"  {name:15} {too_big[name]:.1e}  {too_small[name]:.1e}")
    if max(worst.values()) > 1e-6 or max(too_small.values()) > 1e-6 or max(too_big.values()) > 1e-3:
        raise SystemExit("FAILED: the two methods disagree")
    print("PASSED")


if __name__ == "__main__":
    main()
