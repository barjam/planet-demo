import { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';

// ─────────────────────────────────────────────────────────────────────────────
// Seeded 3D simplex noise
// ─────────────────────────────────────────────────────────────────────────────

function createNoise3D(seed) {
  let s = (seed | 0) || 1;
  const tmp = new Uint8Array(256);
  for (let i = 0; i < 256; i++) tmp[i] = i;
  for (let i = 255; i > 0; i--) {
    s = Math.imul(1664525, s) + 1013904223 | 0;
    const j = (s >>> 0) % (i + 1);
    const t = tmp[i]; tmp[i] = tmp[j]; tmp[j] = t;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = tmp[i & 255];

  const G3 = 1 / 6;
  // 12 gradient vectors for 3D simplex, packed as flat Float32Array
  const g3 = new Float32Array([
     1, 1, 0,  -1, 1, 0,   1,-1, 0,  -1,-1, 0,
     1, 0, 1,  -1, 0, 1,   1, 0,-1,  -1, 0,-1,
     0, 1, 1,   0,-1, 1,   0, 1,-1,   0,-1,-1,
  ]);

  return function noise3(xin, yin, zin) {
    const F3 = 1 / 3;
    const ss = (xin + yin + zin) * F3;
    const i = Math.floor(xin + ss);
    const j = Math.floor(yin + ss);
    const k = Math.floor(zin + ss);
    const t = (i + j + k) * G3;

    const x0 = xin - (i - t), y0 = yin - (j - t), z0 = zin - (k - t);

    let i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) {
      if      (y0 >= z0) { i1=1;j1=0;k1=0;i2=1;j2=1;k2=0; }
      else if (x0 >= z0) { i1=1;j1=0;k1=0;i2=1;j2=0;k2=1; }
      else               { i1=0;j1=0;k1=1;i2=1;j2=0;k2=1; }
    } else {
      if      (y0 < z0)  { i1=0;j1=0;k1=1;i2=0;j2=1;k2=1; }
      else if (x0 < z0)  { i1=0;j1=1;k1=0;i2=0;j2=1;k2=1; }
      else               { i1=0;j1=1;k1=0;i2=1;j2=1;k2=0; }
    }

    const x1 = x0-i1+G3,   y1 = y0-j1+G3,   z1 = z0-k1+G3;
    const x2 = x0-i2+2*G3, y2 = y0-j2+2*G3, z2 = z0-k2+2*G3;
    const x3 = x0-1+3*G3,  y3 = y0-1+3*G3,  z3 = z0-1+3*G3;

    const ii = i & 255, jj = j & 255, kk = k & 255;
    const gi0 = (perm[ii   + perm[jj   + perm[kk      ]]] % 12) * 3;
    const gi1 = (perm[ii+i1+ perm[jj+j1+ perm[kk+k1   ]]] % 12) * 3;
    const gi2 = (perm[ii+i2+ perm[jj+j2+ perm[kk+k2   ]]] % 12) * 3;
    const gi3 = (perm[ii+1 + perm[jj+1 + perm[kk+1    ]]] % 12) * 3;

    let n0=0, n1=0, n2=0, n3=0, tt;
    tt = 0.6 - x0*x0 - y0*y0 - z0*z0;
    if (tt > 0) { tt *= tt; n0 = tt*tt*(g3[gi0]*x0 + g3[gi0+1]*y0 + g3[gi0+2]*z0); }
    tt = 0.6 - x1*x1 - y1*y1 - z1*z1;
    if (tt > 0) { tt *= tt; n1 = tt*tt*(g3[gi1]*x1 + g3[gi1+1]*y1 + g3[gi1+2]*z1); }
    tt = 0.6 - x2*x2 - y2*y2 - z2*z2;
    if (tt > 0) { tt *= tt; n2 = tt*tt*(g3[gi2]*x2 + g3[gi2+1]*y2 + g3[gi2+2]*z2); }
    tt = 0.6 - x3*x3 - y3*y3 - z3*z3;
    if (tt > 0) { tt *= tt; n3 = tt*tt*(g3[gi3]*x3 + g3[gi3+1]*y3 + g3[gi3+2]*z3); }

    return 32 * (n0 + n1 + n2 + n3); // roughly in [-1, 1]
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Cube sphere geometry
// Each of 6 faces is a SUBS×SUBS quad grid projected onto the unit sphere.
// Using 3D sphere position as noise input gives seamless wrapping with no seams.
// ─────────────────────────────────────────────────────────────────────────────

const SUBS = 128;

// [rightAxis, upAxis, forwardAxis] for each cube face.
// Each definition is chosen so that right × up = -fwd, giving outward-facing
// triangle normals with the (a,c,b) CCW winding used in the index loop.
const FACE_DEFS = [
  [[ 0, 0, 1], [ 0, 1, 0], [ 1, 0, 0]],  // +X
  [[ 0, 0,-1], [ 0, 1, 0], [-1, 0, 0]],  // -X
  [[ 1, 0, 0], [ 0, 0, 1], [ 0, 1, 0]],  // +Y (top)
  [[ 1, 0, 0], [ 0, 0,-1], [ 0,-1, 0]],  // -Y (bottom)
  [[ 0, 1, 0], [ 1, 0, 0], [ 0, 0, 1]],  // +Z (front)
  [[ 0, 1, 0], [-1, 0, 0], [ 0, 0,-1]],  // -Z (back)
];

function buildCubeSphere() {
  const N = SUBS;
  const vPerFace = (N + 1) * (N + 1);
  const totalV   = 6 * vPerFace;

  // base: normalized sphere positions (never mutated after build)
  const base = new Float32Array(totalV * 3);
  const pos  = new Float32Array(totalV * 3);
  const col  = new Float32Array(totalV * 3);

  let vi = 0;
  for (const [right, up, fwd] of FACE_DEFS) {
    for (let j = 0; j <= N; j++) {
      const b = j / N * 2 - 1;
      for (let i = 0; i <= N; i++) {
        const a = i / N * 2 - 1;
        const rx = a*right[0] + b*up[0] + fwd[0];
        const ry = a*right[1] + b*up[1] + fwd[1];
        const rz = a*right[2] + b*up[2] + fwd[2];
        const len = Math.sqrt(rx*rx + ry*ry + rz*rz);
        base[vi] = rx/len;  base[vi+1] = ry/len;  base[vi+2] = rz/len;
        vi += 3;
      }
    }
  }

  // Triangle indices (32-bit — totalV exceeds Uint16 range)
  const idx = new Uint32Array(6 * N * N * 6);
  let ii = 0;
  for (let f = 0; f < 6; f++) {
    const off = f * vPerFace;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const a = off + j*(N+1) + i;
        const b = a + 1, c = a + (N+1), d = c + 1;
        idx[ii++]=a; idx[ii++]=c; idx[ii++]=b;
        idx[ii++]=b; idx[ii++]=c; idx[ii++]=d;
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color',    new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));

  return { geo, base };
}

// ─────────────────────────────────────────────────────────────────────────────
// fBm (fractal Brownian motion)
// ─────────────────────────────────────────────────────────────────────────────

function fbm(n3, x, y, z, octaves) {
  let v = 0, a = 0.5, f = 1, m = 0;
  for (let o = 0; o < octaves; o++) {
    v += a * n3(x*f, y*f, z*f);
    m += a;
    a *= 0.5;
    f *= 2.0;
  }
  return v / m; // normalized to ~[-1, 1]
}

// ─────────────────────────────────────────────────────────────────────────────
// Biome color — writes directly into colArr at offset vi
// ─────────────────────────────────────────────────────────────────────────────

function biomeColor(height, absY, oceanLevel, snowLine, moisture, colArr, vi) {
  // Polar ice caps — latitude based, scaled by snow line
  if (absY > 0.78 + snowLine * 0.12) {
    colArr[vi]=0.88; colArr[vi+1]=0.93; colArr[vi+2]=1.00; return;
  }

  // Ocean: deep blue → shallow teal
  if (height < oceanLevel) {
    const depth = Math.min(1, (oceanLevel - height) / Math.max(0.001, oceanLevel));
    const t = 1 - depth;
    colArr[vi]   = 0.02 + 0.06*t;
    colArr[vi+1] = 0.06 + 0.32*t;
    colArr[vi+2] = 0.28 + 0.28*t;
    return;
  }

  const landH = (height - oceanLevel) / Math.max(0.001, 1 - oceanLevel);

  // Snow cap
  if (landH > snowLine * 0.85) {
    colArr[vi]=0.92; colArr[vi+1]=0.94; colArr[vi+2]=1.00; return;
  }
  // High rock
  if (landH > snowLine * 0.55) {
    colArr[vi]=0.42; colArr[vi+1]=0.38; colArr[vi+2]=0.34; return;
  }
  // Mid elevation — grey rock blending to grey-green
  if (landH > snowLine * 0.3) {
    const t = (landH - snowLine*0.3) / (snowLine*0.25);
    colArr[vi]   = 0.32 + 0.10*t;
    colArr[vi+1] = 0.40 - 0.02*t;
    colArr[vi+2] = 0.25 + 0.09*t;
    return;
  }
  // Low land — arid (tan) ↔ lush (green) via moisture
  if (landH > 0.06) {
    colArr[vi]   = 0.72 - 0.50*moisture;
    colArr[vi+1] = 0.55 - 0.07*moisture;
    colArr[vi+2] = 0.38 - 0.20*moisture;
    return;
  }
  // Beach / sand
  colArr[vi]=0.80; colArr[vi+1]=0.72; colArr[vi+2]=0.50;
}

// ─────────────────────────────────────────────────────────────────────────────
// Planet generation — updates geometry in place (no reallocation)
// Noise pipeline: continent mask → domain warp → terrain fBm → ocean softening
// ─────────────────────────────────────────────────────────────────────────────

function generatePlanet(geo, base, params) {
  const { seed, oceanLevel, terrainScale, terrainRoughness,
          warpStrength, warpScale, snowLine, moisture, planetRadius } = params;

  const n3     = createNoise3D(seed);
  const posArr = geo.attributes.position.array;
  const colArr = geo.attributes.color.array;
  const count  = base.length / 3;

  for (let i = 0; i < count; i++) {
    const vi = i * 3;
    const nx = base[vi], ny = base[vi+1], nz = base[vi+2];

    // 1. Continent mask [0..1] — low frequency, defines land/ocean regions
    const cont = (n3(nx*1.8, ny*1.8, nz*1.8) + 1) * 0.5;

    // 2. Domain warp — offset coordinates using separate noise per axis
    //    Different offsets per axis prevent correlated warping
    const wx = nx + warpStrength * n3(nx*warpScale+1.7, ny*warpScale+9.2, nz*warpScale+3.4);
    const wy = ny + warpStrength * n3(nx*warpScale+8.3, ny*warpScale+2.8, nz*warpScale+5.1);
    const wz = nz + warpStrength * n3(nx*warpScale+4.1, ny*warpScale+6.5, nz*warpScale+1.9);

    // 3. Terrain fBm on warped coordinates [0..1]
    const terrain = fbm(n3, wx*terrainScale, wy*terrainScale, wz*terrainScale, terrainRoughness) * 0.5 + 0.5;

    // 4. Combine — continent mask biases toward ocean/land
    let h = terrain * 0.65 + cont * 0.35;

    // 5. Ocean floor softening — compress height range below sea level for flatter ocean beds
    if (h < oceanLevel) {
      h = oceanLevel * (0.85 + 0.15 * (h / Math.max(0.001, oceanLevel)));
    }

    // Displace vertex along sphere normal (±7.5% of radius for terrain relief)
    const disp = planetRadius * (1 + (h - 0.5) * 0.15);
    posArr[vi]   = nx * disp;
    posArr[vi+1] = ny * disp;
    posArr[vi+2] = nz * disp;

    biomeColor(h, Math.abs(ny), oceanLevel, snowLine, moisture, colArr, vi);
  }

  geo.attributes.position.needsUpdate = true;
  geo.attributes.color.needsUpdate    = true;
  geo.computeVertexNormals();
}

// ─────────────────────────────────────────────────────────────────────────────
// Star field — 2000 points on a large sphere
// ─────────────────────────────────────────────────────────────────────────────

function buildStarField(scene) {
  const N = 2000;
  const pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi   = Math.acos(2 * Math.random() - 1);
    const r     = 90 + Math.random() * 20;
    pos[i*3]   = r * Math.sin(phi) * Math.cos(theta);
    pos[i*3+1] = r * Math.sin(phi) * Math.sin(theta);
    pos[i*3+2] = r * Math.cos(phi);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 0.18, sizeAttenuation: true })));
}

// ─────────────────────────────────────────────────────────────────────────────
// Presets & UI config
// ─────────────────────────────────────────────────────────────────────────────

const DEFAULTS = {
  seed: 42,
  oceanLevel: 0.45,
  terrainScale: 1.5,
  terrainRoughness: 5,
  warpStrength: 0.6,
  warpScale: 1.2,
  snowLine: 0.75,
  moisture: 0.6,
  planetRadius: 2.0,
  rotationSpeed: 0.002,
};

const PRESETS = {
  Earthlike:     { ...DEFAULTS },
  Arid:          { ...DEFAULTS, oceanLevel: 0.12, moisture: 0.08, snowLine: 0.88, terrainScale: 2.2, warpStrength: 0.4 },
  'Ice World':   { ...DEFAULTS, snowLine: 0.52, moisture: 0.15, oceanLevel: 0.55, terrainScale: 1.0, warpStrength: 0.3 },
  'Ocean World': { ...DEFAULTS, oceanLevel: 0.80, moisture: 0.95, terrainScale: 1.2 },
  Barren:        { ...DEFAULTS, oceanLevel: 0.0,  moisture: 0.0,  terrainRoughness: 3, warpStrength: 0.15, snowLine: 0.9 },
};

const SLIDERS = [
  { key: 'seed',             label: 'Seed',             min: 0,   max: 9999, step: 1     },
  { key: 'oceanLevel',       label: 'Ocean Level',       min: 0,   max: 1,    step: 0.01  },
  { key: 'terrainScale',     label: 'Terrain Scale',     min: 0.5, max: 4,    step: 0.1   },
  { key: 'terrainRoughness', label: 'Terrain Roughness', min: 1,   max: 8,    step: 1     },
  { key: 'warpStrength',     label: 'Warp Strength',     min: 0,   max: 2,    step: 0.05  },
  { key: 'warpScale',        label: 'Warp Scale',        min: 0.5, max: 3,    step: 0.1   },
  { key: 'snowLine',         label: 'Snow Line',         min: 0.5, max: 1,    step: 0.01  },
  { key: 'moisture',         label: 'Moisture',          min: 0,   max: 1,    step: 0.01  },
  { key: 'planetRadius',     label: 'Planet Radius',     min: 1,   max: 3,    step: 0.1   },
  { key: 'rotationSpeed',    label: 'Rotation Speed',    min: 0,   max: 0.05, step: 0.001 },
];

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

export default function PlanetGenerator() {
  const canvasRef = useRef(null);
  const sceneRef  = useRef(null);
  const [params, setParams] = useState(DEFAULTS);
  const [preset, setPreset] = useState('Earthlike');

  // Scene setup — runs once on mount
  useEffect(() => {
    const canvas = canvasRef.current;
    const W = canvas.offsetWidth  || window.innerWidth - 260;
    const H = canvas.offsetHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setSize(W, H, false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000008);

    const camera = new THREE.PerspectiveCamera(45, W / H, 0.1, 500);

    scene.add(new THREE.AmbientLight(0xffffff, 0.15));
    const sun = new THREE.DirectionalLight(0xfff5e0, 1.6);
    sun.position.set(5, 3, 5);
    scene.add(sun);

    buildStarField(scene);

    const { geo, base } = buildCubeSphere();
    const planet = new THREE.Mesh(
      geo,
      new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 12 })
    );
    scene.add(planet);

    // Atmosphere — unit sphere scaled dynamically to match planet radius
    const atmMat = new THREE.MeshPhongMaterial({
      color: 0x4488ff,
      transparent: true,
      opacity: 0.13,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const atm = new THREE.Mesh(new THREE.SphereGeometry(1.0, 64, 32), atmMat);
    scene.add(atm);

    // Inline orbit controls
    let rotX = 0.25, rotY = 0.0;
    let tRotX = 0.25, tRotY = 0.0;
    let orbitR = 6.0;
    let dragging = false, lastX = 0, lastY = 0;
    let interacting = false, interactTimer = null;

    const updateCamera = () => {
      camera.position.set(
        orbitR * Math.cos(rotX) * Math.sin(rotY),
        orbitR * Math.sin(rotX),
        orbitR * Math.cos(rotX) * Math.cos(rotY),
      );
      camera.lookAt(0, 0, 0);
    };

    const onDown = e => {
      dragging = true; interacting = true;
      lastX = e.clientX; lastY = e.clientY;
      clearTimeout(interactTimer);
    };
    const onMove = e => {
      if (!dragging) return;
      tRotY += (e.clientX - lastX) * 0.006;
      tRotX += (e.clientY - lastY) * 0.006;
      tRotX  = Math.max(-1.5, Math.min(1.5, tRotX));
      lastX = e.clientX; lastY = e.clientY;
    };
    const onUp = () => {
      dragging = false;
      interactTimer = setTimeout(() => { interacting = false; }, 1500);
    };
    const onWheel = e => {
      orbitR = Math.max(2.5, Math.min(15, orbitR + e.deltaY * 0.005));
      e.preventDefault();
    };

    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    let raf;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      // Smooth interpolation toward target angles
      rotX += (tRotX - rotX) * 0.1;
      rotY += (tRotY - rotY) * 0.1;
      // Auto-rotate when idle
      if (!interacting) {
        tRotY += sceneRef.current?.params?.rotationSpeed ?? DEFAULTS.rotationSpeed;
      }
      updateCamera();
      renderer.render(scene, camera);
    };

    const onResize = () => {
      const w = canvas.offsetWidth, h = canvas.offsetHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', onResize);

    sceneRef.current = { geo, base, atm, atmMat, params: DEFAULTS };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(interactTimer);
      canvas.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
    };
  }, []);

  // Planet regeneration — debounced 200ms, runs whenever params change
  useEffect(() => {
    if (!sceneRef.current) return;
    const { geo, base, atm, atmMat } = sceneRef.current;
    sceneRef.current.params = params;

    const t = setTimeout(() => {
      generatePlanet(geo, base, params);
      atm.scale.setScalar(params.planetRadius * 1.1);
      // Tint atmosphere by planet type
      if (params.oceanLevel > 0.65) {
        atmMat.color.setHex(0x2255ee); atmMat.opacity = 0.20;
      } else if (params.oceanLevel < 0.08) {
        atmMat.color.setHex(0xcc6622); atmMat.opacity = 0.06;
      } else {
        atmMat.color.setHex(0x4488ff); atmMat.opacity = 0.13;
      }
    }, 200);

    return () => clearTimeout(t);
  }, [params]);

  const setParam = useCallback((key, val) => {
    setParams(p => ({ ...p, [key]: val }));
  }, []);

  const randomize = () => {
    setPreset('');
    setParams({
      seed:             Math.floor(Math.random() * 10000),
      oceanLevel:       0.2  + Math.random() * 0.55,
      terrainScale:     0.8  + Math.random() * 2.8,
      terrainRoughness: 2    + Math.floor(Math.random() * 6),
      warpStrength:     Math.random() * 1.6,
      warpScale:        0.5  + Math.random() * 2.2,
      snowLine:         0.55 + Math.random() * 0.40,
      moisture:         Math.random(),
      planetRadius:     1.4  + Math.random() * 1.4,
      rotationSpeed:    0.001 + Math.random() * 0.008,
    });
  };

  const applyPreset = name => {
    setPreset(name);
    setParams({ ...PRESETS[name], seed: Math.floor(Math.random() * 10000) });
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div style={{ width: '100vw', height: '100vh', display: 'flex', background: '#000008', overflow: 'hidden' }}>
      <canvas
        ref={canvasRef}
        style={{ flex: 1, display: 'block', minWidth: 0 }}
      />

      {/* Control panel */}
      <div style={{
        width: 264,
        flexShrink: 0,
        overflowY: 'auto',
        background: 'rgba(4, 8, 18, 0.94)',
        borderLeft: '1px solid rgba(68,136,255,0.22)',
        padding: '18px 14px',
        fontFamily: "'Courier New', monospace",
        color: '#7aaeff',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        userSelect: 'none',
      }}>

        <div style={{ fontSize: 10, letterSpacing: 3, color: '#4488ff', marginBottom: 2 }}>
          ◈ PLANET GENERATOR
        </div>

        {/* Preset selector */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {Object.keys(PRESETS).map(name => (
            <button
              key={name}
              onClick={() => applyPreset(name)}
              style={{
                fontSize: 9,
                padding: '3px 7px',
                cursor: 'pointer',
                borderRadius: 2,
                background: preset === name ? 'rgba(68,136,255,0.22)' : 'rgba(255,255,255,0.04)',
                border: `1px solid ${preset === name ? 'rgba(68,136,255,0.65)' : 'rgba(68,136,255,0.16)'}`,
                color: preset === name ? '#aaccff' : '#4a6080',
                letterSpacing: 0.5,
              }}
            >
              {name.toUpperCase()}
            </button>
          ))}
        </div>

        {/* Randomize */}
        <button
          onClick={randomize}
          style={{
            padding: '7px',
            cursor: 'pointer',
            borderRadius: 2,
            background: 'rgba(68,136,255,0.10)',
            border: '1px solid rgba(68,136,255,0.38)',
            color: '#88aaff',
            fontSize: 10,
            letterSpacing: 1.5,
          }}
        >
          ⟳  RANDOMIZE
        </button>

        <div style={{ height: 1, background: 'rgba(68,136,255,0.10)', margin: '2px 0' }} />

        {/* Sliders */}
        {SLIDERS.map(({ key, label, min, max, step }) => {
          const isInt = step === 1;
          const display = isInt
            ? params[key]
            : params[key].toFixed(step < 0.01 ? 3 : 2);

          return (
            <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, letterSpacing: 0.5 }}>
                <span>{label.toUpperCase()}</span>
                <span style={{ color: '#aaccff' }}>{display}</span>
              </div>
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={params[key]}
                onChange={e => setParam(
                  key,
                  isInt ? parseInt(e.target.value) : parseFloat(e.target.value)
                )}
                style={{ width: '100%', accentColor: '#4488ff', cursor: 'pointer' }}
              />
            </div>
          );
        })}

        <div style={{ height: 1, background: 'rgba(68,136,255,0.10)', margin: '2px 0' }} />

        <div style={{ fontSize: 8, color: '#2a3a5a', lineHeight: 1.6 }}>
          DRAG to orbit · SCROLL to zoom
        </div>
      </div>
    </div>
  );
}
