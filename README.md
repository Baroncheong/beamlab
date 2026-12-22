# BeamLab

A beam and column calculator that runs in the browser. Put supports and loads on a beam, drag them around, and read the reactions, shear force, bending moment, deflection and bending stress as they change. A second tool finds the Euler buckling load of a strut and plots your own test results against it.

It is plain JavaScript with no libraries and no build step.

## Run it

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Opening `index.html` directly from disk will not work, because browsers block JavaScript modules on `file://` pages.

## How it solves a beam

BeamLab uses the direct stiffness method with Euler-Bernoulli beam elements:

1. Put a node at every support, every load and both ends of each distributed load.
2. Build a 4 × 4 stiffness matrix for each element and add them into one matrix, K.
3. Remove the rows and columns held still by supports, then solve K d = F for the movements and rotations.
4. Get each element's end forces from d, and integrate along the element for shear, moment and deflection.

Each element carries a constant distributed load, so the curves inside it are exact for this theory. Adding more elements would not change the answer. Beams with more supports than equilibrium alone can solve need no special treatment.

## How it is checked

| Check | Command | What it does |
|---|---|---|
| Textbook cases | `npm test` | Compares 20 results with standard formulas, and tests equilibrium, section properties and bad input |
| Second method | `python3 python/validate.py` | Solves 1,000 random beams with Macaulay's method in Python and compares every reaction and curve |

The tests need Node.js 20 or later. The Python script also needs NumPy. The textbook cases are shown live on the page too.

The checks caught one real bug. The search for the largest deflection looked for a change of sign in the slope, so it missed a turning point where the slope was exactly zero at a search step. A 6 m beam fixed at both ends then reported no deflection. There is now a test for it.

## What it leaves out

Shear deformation, yielding, large deflections, lateral torsional buckling, shear stress, and imperfections in columns. It is a study project and should not be used to approve a real structure.

## Files

| File | Contents |
|---|---|
| `js/beam.js` | The beam solver |
| `js/section.js` | Section properties and materials |
| `js/column.js` | Euler buckling |
| `js/cases.js` | Textbook cases, used by the page and the tests |
| `js/draw.js` | SVG drawings |
| `js/app.js` | Form, dragging, undo and saving |
