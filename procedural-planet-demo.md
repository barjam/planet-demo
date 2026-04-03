# Procedural Planet Demo — Claude Code Spec

## Overview

A React + Three.js interactive procedural planet generator running entirely in the browser. The user can tweak parameters in real time and watch the planet regenerate. This serves as a prototype/proof of concept for a larger space exploration game.

---

## Tech Stack

- **React** (functional components, hooks)
- **Three.js** (r128 via CDN) for 3D rendering
- **OpenSimplex or Simplex noise** — use a pure JS implementation (e.g. `simplex-noise` npm package or inline implementation)
- No backend required — everything runs client-side
- Single `.jsx` file artifact (inline all CSS and JS)

---

## Architecture

### Planet Geometry

- Use a **cube sphere** approach — 6 quad faces subdivided and normalized onto a sphere
  - Avoids UV seam/pole distortion issues of a standard UV sphere
  - Each vertex is normalized to unit sphere then displaced by heightmap
- Target ~128x128 subdivision per face for a good detail/performance balance
- Vertex positions computed on CPU, uploaded to Three.js `BufferGeometry`

### Noise Pipeline

Apply noise layers in this order per vertex, using the 3D position `(x, y, z)` as the noise input (this naturally wraps around the sphere with no seams):

1. **Continent mask** — low frequency simplex noise defining land vs ocean regions
2. **Domain warping** — offset the sample coordinates using a second noise function before sampling terrain noise. Creates natural folding and geological variation. Example:
   ```
   warpedPos = pos + warpStrength * noise3(pos * warpScale)
   terrainHeight = noise3(warpedPos * terrainScale)
   ```
3. **Terrain detail** — multiple octaves of fBm (fractal Brownian motion) layered on top for mountain/valley detail
4. **Ocean floor** — separate lower-amplitude noise below the ocean threshold

### Biome / Color Mapping

Color each vertex based on height + latitude:
- Below ocean level → deep blue grading to shallow teal
- Just above ocean → beach/sand tan
- Low elevation → green (temperate) or tan (arid) based on a moisture parameter
- Mid elevation → grey-green to rocky grey
- High elevation → dark grey rock
- Above snow line → white
- Poles (based on dot product with up vector) → ice/snow override

Use `THREE.VertexColors` on the geometry — no texture needed.

### Atmosphere

- Render a slightly larger transparent sphere over the planet
- Additive blending, blue-tinted, slight fresnel effect (brighter at limb)
- Simple shader or just a transparent `MeshPhongMaterial` with low opacity

### Lighting

- Single directional light (the "star") — position controllable via parameter
- Ambient light at low intensity for fill
- No shadows needed for prototype

---

## UI / Parameters Panel

Render a side panel with sliders and controls. All changes trigger planet regeneration in real time (debounced ~200ms).

| Parameter | Description | Range |
|---|---|---|
| Seed | Changes the base noise pattern | 0–9999 |
| Ocean Level | Height threshold for water | 0.0–1.0 |
| Terrain Scale | Frequency of major landmasses | 0.5–4.0 |
| Terrain Roughness | Number of fBm octaves | 1–8 |
| Warp Strength | Domain warp intensity | 0.0–2.0 |
| Warp Scale | Frequency of the warp noise | 0.5–3.0 |
| Snow Line | Elevation threshold for snow | 0.5–1.0 |
| Moisture | Shifts biome coloring arid↔lush | 0.0–1.0 |
| Planet Radius | Visual size | 1.0–3.0 |
| Rotation Speed | Auto-rotate speed | 0.0–0.05 |

Include a **Randomize** button that picks a new random seed and rerandomizes key parameters.

Include a **Planet Type** preset selector:
- **Earthlike** — balanced ocean/land, green biomes
- **Arid** — low ocean, tan/red palette
- **Ice World** — high snow line, low moisture, white/blue palette
- **Ocean World** — very high ocean level, minimal land
- **Barren** — no ocean, grey/brown rocky palette

---

## Camera & Interaction

- **Orbit controls** — click and drag to rotate camera around planet
- **Scroll to zoom** — allows getting close to surface to see terrain detail
- Implement basic orbit controls manually (Three.js OrbitControls aren't available on CDN r128 without extras) or inline a minimal implementation
- Planet auto-rotates slowly on Y axis when not interacting

---

## Performance Considerations

- Regeneration should complete in under ~500ms for a smooth feel
- Reuse the geometry object and just update vertex positions/colors via `BufferAttribute` rather than recreating geometry each time
- Mark attributes as `needsUpdate = true` after modification
- If regeneration is slow, consider doing it in chunks across multiple animation frames

---

## Visual Style

- Dark space background (`#000008`) with a subtle star field (1000+ small `Points` particles randomly distributed on a large sphere)
- UI panel: dark semi-transparent overlay, clean monospace or sci-fi aesthetic font
- Thin glowing border on the atmosphere sphere for visual pop
- Keep UI minimal — sliders and labels only, no heavy chrome

---

## File Structure

Single self-contained `.jsx` React component. All dependencies loaded via import or CDN. No separate CSS file.

```
PlanetGenerator.jsx
  ├── useEffect — Three.js scene setup
  ├── useEffect — planet regeneration (watches params)
  ├── generatePlanet(params) — noise pipeline + geometry update
  ├── buildStarField() — background particle system
  ├── <canvas> — Three.js render target
  └── <ControlPanel> — sliders, presets, randomize button
```

---

## Stretch Goals (if straightforward)

- **Simplified erosion pass** — after height generation, do a few hundred iterations of simple slope-based erosion (move height from high neighbors to low) for more natural ridgelines
- **Cloud layer** — second transparent sphere with animated wispy noise texture
- **Export seed string** — encode all current params as a shareable string that can be pasted back to recreate a planet
- **Night side lights** — on the dark side of the terminator, add faint yellowish point clusters simulating city lights (only on land above ocean level)

---

## Notes for Implementation

- Three.js r128 is available at `https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js`
- For simplex noise, either inline a lightweight implementation or use the `simplex-noise` package
- The cube sphere approach: generate a grid of points on each of 6 faces of a unit cube, normalize each point to the unit sphere, then displace along the normal by the noise height value
- Domain warping reference: [Inigo Quilez — Warping](https://iquilezles.org/articles/warp/) — the key idea is `f(p + f(p))` where f is your noise function
- Keep the noise evaluation fast — avoid per-vertex API calls with heavy overhead; compute noise inline in a tight loop
