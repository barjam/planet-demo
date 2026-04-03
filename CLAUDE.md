# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm install      # install dependencies (first time)
npm run dev      # start Vite dev server at http://localhost:5173
npm run build    # production build → dist/
npm run preview  # preview production build
```

## Project Overview

This is a **React + Three.js procedural planet generator** — a single self-contained JSX component running entirely in the browser. It serves as a prototype for a space exploration game. No backend, no build system yet; the spec file `procedural-planet-demo.md` describes what needs to be built.

## Planned File Structure

The deliverable is a single `PlanetGenerator.jsx` with no separate CSS file:

```
PlanetGenerator.jsx
  ├── useEffect — Three.js scene setup (runs once)
  ├── useEffect — planet regeneration (watches params, debounced ~200ms)
  ├── generatePlanet(params) — noise pipeline + geometry update
  ├── buildStarField() — background particle system
  ├── <canvas> — Three.js render target
  └── <ControlPanel> — sliders, presets, randomize button
```

## Tech Stack

- **React** functional components + hooks
- **Three.js r128** via CDN: `https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js`
- **simplex-noise** npm package (or inline pure-JS implementation)
- No OrbitControls from CDN — implement orbit controls inline

## Architecture

### Geometry
- **Cube sphere**: generate a grid on each of 6 unit cube faces, normalize vertices to unit sphere, then displace along the normal by noise height. This avoids UV seam/pole distortion of a UV sphere.
- Target ~128×128 subdivisions per face.
- Use `THREE.BufferGeometry` with `THREE.VertexColors` — no textures.
- **On regeneration**: update `BufferAttribute` values in place and set `needsUpdate = true` rather than recreating geometry.

### Noise Pipeline (per vertex, in order)
1. Continent mask — low-frequency simplex noise (land vs ocean)
2. Domain warping — `warpedPos = pos + warpStrength * noise3(pos * warpScale)`, then sample terrain on `warpedPos`. Reference: Inigo Quilez's warping article.
3. Terrain detail — fBm (fractal Brownian motion) with `terrainRoughness` octaves
4. Ocean floor — separate lower-amplitude noise below ocean threshold

Use the 3D sphere position `(x, y, z)` as noise input — this gives seamless wrapping with no poles artifact.

### Biome / Color Mapping
Height + latitude → vertex color (no texture):
- Below ocean level: deep blue → shallow teal
- Just above: sand/tan
- Low elevation: green (high moisture) or tan (low moisture)
- Mid elevation: grey-green → rocky grey
- High elevation: dark grey rock → white above snow line
- Poles (dot product with up vector): ice/snow override

### Atmosphere
- Slightly larger transparent sphere, additive blending, blue-tinted, fresnel brighter at limb
- Simple `MeshPhongMaterial` with low opacity is sufficient

### Lighting
- Single directional light (the "star"), no shadows needed
- Low-intensity ambient fill

### Star Field
- 1000+ `Points` particles randomly distributed on a large sphere
- Background color: `#000008`

## UI Controls

All sliders debounced ~200ms to trigger `generatePlanet`. Include:
- **Randomize** button — picks new random seed + randomizes key params
- **Planet Type** presets: Earthlike, Arid, Ice World, Ocean World, Barren

| Parameter | Range |
|---|---|
| Seed | 0–9999 |
| Ocean Level | 0.0–1.0 |
| Terrain Scale | 0.5–4.0 |
| Terrain Roughness (octaves) | 1–8 |
| Warp Strength | 0.0–2.0 |
| Warp Scale | 0.5–3.0 |
| Snow Line | 0.5–1.0 |
| Moisture | 0.0–1.0 |
| Planet Radius | 1.0–3.0 |
| Rotation Speed | 0.0–0.05 |

## Performance Targets

- Regeneration < 500ms
- Compute noise inline in a tight loop — avoid per-vertex overhead from function call overhead
- If still slow, chunk regeneration across multiple animation frames

## Stretch Goals (if time permits)

- Erosion pass (slope-based, a few hundred iterations)
- Cloud layer (second transparent animated sphere)
- Shareable seed string encoding all params
- Night-side city lights on the terminator's dark side
