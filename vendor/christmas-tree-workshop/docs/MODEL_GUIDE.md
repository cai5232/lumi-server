# 3D Model Creation Guide — Christmas Tree Workshop

In Christmas Tree Workshop, **original 3D modeling is the soul of the skill**:
- Every **gift** inside a box is a real 3D model that rises out of the unwrapped parcel, spins in the interactive 3D Inspector, and exports cleanly to `.glb`.
- The **Christmas tree itself** (`tree.body`), its **topper** (`tree.topperModel`), and its **plinth/base** (`tree.plinthModel`) can ALSO be 100% originally sculpted from procedural geometry, vertex meshes, array nodes, or imported `.glb` assets! (The built-in pine tree morphologies and preset toppers are purely optional helper tools.)

---

## 1. Coordinate System & Automatic Normalization

- **Axes**: Right-handed Three.js coordinates (`+X` right, `+Y` up, `+Z` toward the viewer).
- **Auto-centering & scaling**:
  - **Gifts**: Centered horizontally around `X = 0, Z = 0`, resting cleanly on `Y = 0`, uniformly scaled so the largest dimension fits the gift box & 3D Inspector. Recommended working box: `[-0.5, +0.5]` on X/Z, `[0, 0.8]` on Y.
  - **Custom `tree.body`**: Centered around `X = 0, Z = 0`, resting on `Y = 0`, uniformly scaled so its vertical height matches `tree.height - 0.15`. After compilation, the engine automatically slices its real 3D vertices to sample a radial `envelopeProfile`, so gifts, fairy lights, and garlands hug your custom sculpture cleanly without clipping!
  - **Custom `tree.topperModel`**: Auto-scaled to ~`1.05` units and mounted directly on top of the tree's true apex.
  - **Custom `tree.plinthModel`**: Auto-scaled across the base footprint (e.g. a glass microscope slide, wooden stage, music-box lid, or stone courtyard) directly beneath `Y = 0`.
- **Rotations**: Always in **radians** (`90° = 1.5708`, `45° = 0.7854`, `30° = 0.5236`).

---

## 2. Procedural Primitives & Array Sculptors (`kind: "procedural"`)

A procedural model contains `parts` (up to 64 top-level parts, 180 total nodes up to depth 7; triangle budget **32,000 triangles per gift**, **120,000 triangles for `tree.body` / `topperModel` / `plinthModel`**):

| `type` | Required Fields | Best For |
| --- | --- | --- |
| `group` | `children` | Articulated sub-assemblies (e.g. tilted roof, microscope optical tube, paired ears) |
| `radialArray` | `count`, `radius`, `children` | **Rings & rosettes**: diatom crowns, spoked wheels, radiolarian spines, flower petals, candelabra rings (`arc`, `tilt`, `yStep`, `faceOutward`) |
| `spiralArray` | `count`, `turns`, `radiusBottom`, `radiusTop`, `height`, `children` | **Full custom Christmas trees**: conical diatom spirals, floating book-stack trees, origami spirals, bioluminescent spore helixes (`scaleStart`, `scaleEnd`, `tiltOutward`) |
| `box` | `width`, `height`, `depth`, `material` | Microscope slides, books, cameras, pianos, crates, frames |
| `sphere` | `radius`, `material` | Snowglobes, lenses, pearls, planets, berries |
| `ellipsoid` | `rx`, `ry`, `rz`, `material` | Organic bodies, pillows, animal heads, clouds |
| `cylinder` | `radiusTop`, `radiusBottom`, `height`, `material` | Coverslips, mugs, candles, vinyl records, microscope barrels, vials |
| `cone` | `radius`, `height`, `material` | Radiolarian spines, mini pines, animal ears, pencils |
| `capsule` | `radius`, `length`, `material` | Marshmallows, limbs, microphones, plush toys |
| `torus` | `radius`, `tube`, `material` | Diatom rims, locket bezels, rings, wreath hoops, horseshoe bases (`arc`) |
| `torusKnot` | `radius`, `tube`, `material` | Sculptural glass twists, ceremonial knots |
| `polyhedron` | `shape` (`icosahedron` / `dodecahedron` / `octahedron` / `tetrahedron`), `radius`, `material` | Faceted gems, opal cores, diatom nuclei, crystals |
| `lathe` | `points` (`[radius, y][]`), `material` | **Turned glass & pottery**: teapots, collection vials, optical barrels, silica stems, goblets |
| `extrude` | `outline` (`[x, y][]`), `depth`, `material` | **Beveled 2D silhouettes with `holes`**: *Triceratium* triangular diatoms, vintage keys, open pages, crescent moons |
| `tube` | `points` (`[x, y, z][]`), `radius`, `material` | **Curved 3D strokes**: microscope arms, brass stage clips, teapot spouts, ribbons, tonearms |
| `mesh` | `vertices` (`number[]`), `material` (+ optional `indices`, `normals`, `colors`) | **Freeform sculpted geometry**: origami cranes, *Navicula* silica needles, folded paper boats, faceted animals |

---

## 3. Sculpting Entire Custom Christmas Trees

Instead of settling for a standard pine, combine **`tree.body` + `tree.topperModel` + `tree.plinthModel` + `tree.giftMount`**:

1. **Conical Spiral Sculpture (`spiralArray`)**: Stack 2–3 interleaved `spiralArray` layers with different `startAngle`, `turns`, and motifs (for instance, wheel diatoms + triangular prism diatoms + crystal needles in `examples/diatom-microscope-tree.json`, inspired by microscopist [@tyo_micro's diatom Christmas tree](https://x.com/tyo_micro/status/2135699880085721587)). Set `scaleStart: 1.0`, `scaleEnd: 0.32` so pieces taper gracefully toward the apex.
2. **Base Framing (`radialArray` + `plinthModel`)**: Add a wide `radialArray` crown near `y = 0.3` and craft a thematic `plinthModel` (e.g., glass microscope slide with twin brass stage clips, stacked leather books, vinyl turntable platter, or ceramic tea tray).
3. **Gift Mounting (`tree.giftMount`)**:
   - `"hanging"`: Classic golden cords hanging along the outer tree surface.
   - `"orbiting"`: Weightless gift boxes ringed by glowing brass halos orbiting cleanly outside the sculpture—ideal for glass, diatom, crystal, or astronomical trees.
   - `"base-ring"`: Gifts arranged neatly in a ring around the base plinth.
4. **Let the sculpture breathe**: Set `decorations.ornamentCount: 0` and `lighting.garland: false` when your custom `tree.body` carries its own luminous detail.

---

## 4. Sculpting Techniques & Patterns

### A. Turned Glass & Pottery (`lathe`)
Provide `[radius, y]` profile points from bottom to top (`radius >= 0`). Set `clearcoat: 0.8–1.0` for glass/ceramic or `metalness: 0.85, roughness: 0.24` for turned brass.

### B. Crisp Silhouettes with Cutouts (`extrude`)
Draw a closed 2D polygon in `outline` (at least 3 `[x, y]` points, non-self-intersecting) and optional `holes`. Enable `bevel` so edges catch studio highlights.

### C. Custom Vertex Meshes (`type: "mesh"`)
Define explicit triangle geometry for origami, diamond spindles, or low-poly creatures:
- `vertices`: flat `[x0, y0, z0, ...]` (up to 6,000 vertices).
- `indices`: optional triangle index triples `[a, b, c, ...]`.
- `normals`: optional (auto-computed if omitted); `colors`: optional per-vertex RGB floats (`0..1`).
- Use `flatShading: true` for crisp facets and `doubleSided: true` for thin folded paper.

---

## 5. Material Recipes (PBR)

The viewer uses an offline `RoomEnvironment` PMREM light probe plus 3-point studio lighting:

- **Dark-Field Iridescent Silica / Glass**: `{"color":"#5eead4","emissive":"#0d9488","emissiveIntensity":0.72,"roughness":0.12,"clearcoat":1.0}`
- **Optical Borosilicate Glass Slide / Dome**: `{"color":"#a8dff5","roughness":0.06,"opacity":0.48,"clearcoat":1.0}`
- **Brushed Brass / Gold**: `{"color":"#e2bc68","roughness":0.26,"metalness":0.88}`
- **Glazed Ceramic / Porcelain**: `{"color":"#f4ece0","roughness":0.22,"metalness":0.04,"clearcoat":0.85}`
- **Warm Wood**: `{"color":"#754b32","roughness":0.66,"metalness":0.05}`
- **Matte Paper / Origami**: `{"color":"#f5ecd6","roughness":0.82,"flatShading":true,"doubleSided":true}`
- **Glowing Opal / Lantern Core**: `{"color":"#fff7d6","emissive":"#fbbf24","emissiveIntensity":0.92,"roughness":0.16}`

---

## 6. Importing Local `.glb` Models (`kind: "glb"`)

Any gift, `tree.body`, `tree.topperModel`, or `tree.plinthModel` can reference a local binary glTF 2.0 `.glb` file next to your recipe:

```json
{
  "kind": "glb",
  "src": "assets/my-keepsake.glb",
  "idleAnimation": "spin",
  "scale": 1.0
}
```

At build time, `craft.cjs` / `craft.py` validates the binary glTF 2.0 header, enforces the **4 MiB per-GLB** budget, embeds the bytes inline as `dataBase64`, and strips `src` so the output HTML runs 100% offline.

---

## 7. Quality Checklist Before Wrapping

1. **Recognizable silhouette from every angle** — ensure custom trees taper gracefully and gifts look solid from front, side, and 3/4 views.
2. **Material contrast** — pair at least 2–3 complementary finishes (e.g. translucent cyan silica + warm brushed brass + glowing amber accents).
3. **No unintentional floating parts** — overlap connected joints by `0.01–0.03` units unless intentionally suspended (e.g. floating spores inside a glass vial).
4. **Watch triangle budgets on arrays** — when nesting nodes inside a `spiralArray` of 25–30 elements, use lean segment counts (`radialSegments: 6–8`, `tubularSegments: 10–14`) so total scene triangles stay crisp and 60fps on mobile!
