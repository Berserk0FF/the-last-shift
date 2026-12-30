import * as THREE from 'three';

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function toTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1, isColor = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  return tex;
}

export interface MaterialSet {
  floorTile: THREE.MeshStandardMaterial;
  floorDirty: THREE.MeshStandardMaterial;
  wallPlaster: THREE.MeshStandardMaterial;
  wallLowerTile: THREE.MeshStandardMaterial;
  wallArchive: THREE.MeshStandardMaterial;
  ceiling: THREE.MeshStandardMaterial;
  doorWood: THREE.MeshStandardMaterial;
  doorSteel: THREE.MeshStandardMaterial;
  doorExit: THREE.MeshStandardMaterial;
  lockerMetal: THREE.MeshStandardMaterial;
  deskWood: THREE.MeshStandardMaterial;
  rustMetal: THREE.MeshStandardMaterial;
  mattress: THREE.MeshStandardMaterial;
  paper: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  createSignTexture: (text: string, sub?: string, bg?: string, fg?: string) => THREE.CanvasTexture;
  createWallNoteTexture: (lines: string[], color?: string) => THREE.CanvasTexture;
  createStainTexture: (seed: number, color: string) => THREE.CanvasTexture;
}

export function createHospitalMaterials(): MaterialSet {
  // 1. Grimy hospital floor tiles
  const [fCanvas, fCtx] = makeCanvas(512, 512);
  const [fBump, fBumpCtx] = makeCanvas(512, 512);
  const randF = seededRand(101);

  fCtx.fillStyle = '#313734';
  fCtx.fillRect(0, 0, 512, 512);
  fBumpCtx.fillStyle = '#808080';
  fBumpCtx.fillRect(0, 0, 512, 512);

  const tiles = 4;
  const ts = 512 / tiles;
  for (let gx = 0; gx < tiles; gx++) {
    for (let gy = 0; gy < tiles; gy++) {
      const shade = 48 + Math.floor(randF() * 20);
      const greenBias = (gx + gy) % 2 === 0 ? 5 : 1;
      fCtx.fillStyle = `rgb(${shade}, ${shade + greenBias}, ${shade - 1})`;
      fCtx.fillRect(gx * ts + 3, gy * ts + 3, ts - 6, ts - 6);

      // Grime speckles & cracks
      for (let i = 0; i < 110; i++) {
        const px = gx * ts + 4 + randF() * (ts - 8);
        const py = gy * ts + 4 + randF() * (ts - 8);
        const r = 1 + randF() * 3.5;
        const dark = randF() > 0.35;
        fCtx.fillStyle = dark
          ? `rgba(18, 22, 19, ${0.12 + randF() * 0.2})`
          : `rgba(92, 98, 88, ${0.08 + randF() * 0.12})`;
        fCtx.fillRect(px, py, r, r);
      }

      // Grout lines
      fCtx.strokeStyle = '#171b19';
      fCtx.lineWidth = 4;
      fCtx.strokeRect(gx * ts, gy * ts, ts, ts);

      fBumpCtx.strokeStyle = '#242424';
      fBumpCtx.lineWidth = 5;
      fBumpCtx.strokeRect(gx * ts, gy * ts, ts, ts);

      if (randF() > 0.65) {
        fCtx.strokeStyle = 'rgba(15, 18, 16, 0.55)';
        fCtx.lineWidth = 1.4;
        fCtx.beginPath();
        const cx = gx * ts + randF() * ts;
        const cy = gy * ts + randF() * ts;
        fCtx.moveTo(cx, cy);
        fCtx.lineTo(cx + (randF() - 0.5) * 65, cy + (randF() - 0.5) * 65);
        fCtx.stroke();
      }
    }
  }

  // Water stains
  for (let i = 0; i < 10; i++) {
    const x = randF() * 512;
    const y = randF() * 512;
    const rad = 28 + randF() * 68;
    const g = fCtx.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, 'rgba(18, 22, 16, 0.42)');
    g.addColorStop(1, 'rgba(18, 22, 16, 0)');
    fCtx.fillStyle = g;
    fCtx.beginPath();
    fCtx.arc(x, y, rad, 0, Math.PI * 2);
    fCtx.fill();
  }

  const floorTex = toTexture(fCanvas, 6, 6, true);
  const floorBumpTex = toTexture(fBump, 6, 6, false);

  // 2. Peeling institutional plaster wall (lower dark green dado + upper yellowed plaster)
  const [wCanvas, wCtx] = makeCanvas(512, 512);
  const [wBump, wBumpCtx] = makeCanvas(512, 512);
  const randW = seededRand(202);

  // Upper dirty cream plaster
  wCtx.fillStyle = '#5a5f54';
  wCtx.fillRect(0, 0, 512, 290);
  // Lower institutional hospital green
  wCtx.fillStyle = '#2d4039';
  wCtx.fillRect(0, 290, 512, 222);
  // Trim stripe
  wCtx.fillStyle = '#1c2420';
  wCtx.fillRect(0, 286, 512, 10);
  // Baseboard
  wCtx.fillStyle = '#151917';
  wCtx.fillRect(0, 488, 512, 24);

  wBumpCtx.fillStyle = '#888888';
  wBumpCtx.fillRect(0, 0, 512, 512);

  // Vertical damp streaks from ceiling
  for (let i = 0; i < 42; i++) {
    const sx = randW() * 512;
    const len = 60 + randW() * 240;
    const wid = 4 + randW() * 18;
    const grad = wCtx.createLinearGradient(sx, 0, sx, len);
    grad.addColorStop(0, `rgba(20, 22, 16, ${0.35 + randW() * 0.25})`);
    grad.addColorStop(1, 'rgba(20, 22, 16, 0)');
    wCtx.fillStyle = grad;
    wCtx.fillRect(sx, 0, wid, len);
  }

  // Peeling patches & mold speckles
  for (let i = 0; i < 240; i++) {
    const px = randW() * 512;
    const py = randW() * 512;
    const w = 3 + randW() * 16;
    const h = 2 + randW() * 12;
    wCtx.fillStyle =
      randW() > 0.5
        ? `rgba(22, 25, 20, ${0.08 + randW() * 0.18})`
        : `rgba(110, 114, 100, ${0.06 + randW() * 0.1})`;
    wCtx.fillRect(px, py, w, h);
    wBumpCtx.fillStyle = randW() > 0.5 ? '#5c5c5c' : '#ababab';
    wBumpCtx.fillRect(px, py, w * 0.7, h * 0.7);
  }

  // Exposed plaster chips
  for (let i = 0; i < 16; i++) {
    const px = randW() * 480;
    const py = 290 + randW() * 170;
    wCtx.fillStyle = 'rgba(72, 74, 65, 0.55)';
    wCtx.fillRect(px, py, 8 + randW() * 26, 6 + randW() * 18);
  }

  const wallTex = toTexture(wCanvas, 1, 1, true);
  const wallBumpTex = toTexture(wBump, 1, 1, false);

  // 3. Archive dark concrete/tile wall
  const [waCanvas, waCtx] = makeCanvas(512, 512);
  waCtx.drawImage(wCanvas, 0, 0);
  waCtx.fillStyle = 'rgba(18, 20, 22, 0.38)';
  waCtx.fillRect(0, 0, 512, 512);
  const wallArchiveTex = toTexture(waCanvas, 1, 1, true);

  // 4. Lower subway tile wall (infirmary)
  const [wtCanvas, wtCtx] = makeCanvas(512, 512);
  wtCtx.fillStyle = '#4e564f';
  wtCtx.fillRect(0, 0, 512, 250);
  wtCtx.fillStyle = '#33443f';
  wtCtx.fillRect(0, 250, 512, 262);
  wtCtx.strokeStyle = '#1b221e';
  wtCtx.lineWidth = 2;
  for (let y = 250; y < 512; y += 32) {
    wtCtx.beginPath();
    wtCtx.moveTo(0, y);
    wtCtx.lineTo(512, y);
    wtCtx.stroke();
    const offset = ((y - 250) / 32) % 2 === 0 ? 0 : 32;
    for (let x = offset; x < 512; x += 64) {
      wtCtx.beginPath();
      wtCtx.moveTo(x, y);
      wtCtx.lineTo(x, y + 32);
      wtCtx.stroke();
    }
  }
  const wallTileTex = toTexture(wtCanvas, 1, 1, true);

  // 5. Acoustic stained ceiling grid
  const [cCanvas, cCtx] = makeCanvas(512, 512);
  const randC = seededRand(303);
  cCtx.fillStyle = '#262926';
  cCtx.fillRect(0, 0, 512, 512);
  const cs = 128;
  for (let gx = 0; gx < 4; gx++) {
    for (let gy = 0; gy < 4; gy++) {
      const s = 36 + Math.floor(randC() * 14);
      cCtx.fillStyle = `rgb(${s}, ${s + 2}, ${s - 1})`;
      cCtx.fillRect(gx * cs + 3, gy * cs + 3, cs - 6, cs - 6);
      if (randC() > 0.6) {
        const g = cCtx.createRadialGradient(
          gx * cs + 64,
          gy * cs + 64,
          4,
          gx * cs + 64,
          gy * cs + 64,
          56
        );
        g.addColorStop(0, 'rgba(18, 16, 12, 0.55)');
        g.addColorStop(1, 'rgba(18, 16, 12, 0)');
        cCtx.fillStyle = g;
        cCtx.fillRect(gx * cs, gy * cs, cs, cs);
      }
      cCtx.strokeStyle = '#141715';
      cCtx.lineWidth = 4;
      cCtx.strokeRect(gx * cs, gy * cs, cs, cs);
    }
  }
  const ceilingTex = toTexture(cCanvas, 6, 6, true);

  // 6. Rusty / worn door textures
  const makeDoorTex = (baseHex: string, trimHex: string, rustAmount: number, seed: number) => {
    const [dCanvas, dCtx] = makeCanvas(256, 512);
    const r = seededRand(seed);
    dCtx.fillStyle = baseHex;
    dCtx.fillRect(0, 0, 256, 512);
    dCtx.strokeStyle = trimHex;
    dCtx.lineWidth = 10;
    dCtx.strokeRect(14, 14, 228, 484);
    dCtx.strokeStyle = 'rgba(0,0,0,0.45)';
    dCtx.lineWidth = 4;
    dCtx.strokeRect(38, 44, 180, 185);
    dCtx.strokeRect(38, 260, 180, 210);
    // Small frosted window pane
    dCtx.fillStyle = 'rgba(20, 28, 26, 0.72)';
    dCtx.fillRect(58, 72, 140, 110);
    for (let i = 0; i < rustAmount; i++) {
      dCtx.fillStyle = `rgba(74, 34, 18, ${0.12 + r() * 0.28})`;
      dCtx.fillRect(r() * 256, r() * 512, 6 + r() * 28, 10 + r() * 44);
    }
    return toTexture(dCanvas, 1, 1, true);
  };

  // 7. Steel locker front texture with louver vents
  const [lCanvas, lCtx] = makeCanvas(256, 512);
  lCtx.fillStyle = '#333f3b';
  lCtx.fillRect(0, 0, 256, 512);
  lCtx.strokeStyle = '#1c2220';
  lCtx.lineWidth = 10;
  lCtx.strokeRect(8, 8, 240, 496);
  // Vent slits so hiding behind them makes sense
  lCtx.fillStyle = '#0c100f';
  for (let i = 0; i < 6; i++) {
    lCtx.fillRect(42, 66 + i * 24, 172, 10);
    lCtx.fillRect(42, 360 + i * 20, 172, 8);
  }
  // Rust & handle recess
  lCtx.fillStyle = 'rgba(84, 42, 22, 0.26)';
  lCtx.fillRect(10, 420, 236, 84);
  lCtx.fillStyle = '#1a1f1e';
  lCtx.fillRect(202, 230, 16, 54);
  const lockerTex = toTexture(lCanvas, 1, 1, true);

  // 8. Wood desk texture
  const [wdCanvas, wdCtx] = makeCanvas(256, 256);
  const randWd = seededRand(404);
  wdCtx.fillStyle = '#473628';
  wdCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 3) {
    wdCtx.fillStyle = randWd() > 0.5 ? 'rgba(30, 20, 12, 0.22)' : 'rgba(98, 74, 52, 0.14)';
    wdCtx.fillRect(0, y, 256, 2);
  }
  const deskTex = toTexture(wdCanvas, 1, 1, true);

  // 9. Floor dirty variant
  const floorDirtyTex = floorTex.clone();
  floorDirtyTex.needsUpdate = true;
  floorDirtyTex.repeat.set(4, 4);

  const createSignTexture = (
    text: string,
    sub = '',
    bg = '#1b2621',
    fg = '#d4dcd1'
  ): THREE.CanvasTexture => {
    const [sc, sctx] = makeCanvas(512, 160);
    sctx.fillStyle = bg;
    sctx.fillRect(0, 0, 512, 160);
    sctx.strokeStyle = 'rgba(255,255,255,0.22)';
    sctx.lineWidth = 6;
    sctx.strokeRect(8, 8, 496, 144);
    sctx.fillStyle = fg;
    sctx.font = 'bold 42px Inter, Arial, sans-serif';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.fillText(text, 256, sub ? 66 : 82);
    if (sub) {
      sctx.fillStyle = 'rgba(220,225,215,0.72)';
      sctx.font = '24px IBM Plex Mono, monospace';
      sctx.fillText(sub, 256, 114);
    }
    const tex = new THREE.CanvasTexture(sc);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  const createWallNoteTexture = (lines: string[], color = 'rgba(130, 28, 22, 0.84)'): THREE.CanvasTexture => {
    const [nc, nctx] = makeCanvas(512, 256);
    nctx.clearRect(0, 0, 512, 256);
    nctx.fillStyle = color;
    nctx.font = 'bold 44px Georgia, serif';
    nctx.textAlign = 'center';
    nctx.textBaseline = 'middle';
    const startY = 128 - ((lines.length - 1) * 52) / 2;
    lines.forEach((line, i) => {
      nctx.save();
      nctx.translate(256, startY + i * 52);
      nctx.rotate((i % 2 === 0 ? -1 : 1) * 0.03);
      nctx.fillText(line, 0, 0);
      nctx.restore();
    });
    const tex = new THREE.CanvasTexture(nc);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  const createStainTexture = (seed: number, color: string): THREE.CanvasTexture => {
    const [stc, stctx] = makeCanvas(256, 256);
    const r = seededRand(seed);
    stctx.clearRect(0, 0, 256, 256);
    for (let i = 0; i < 8; i++) {
      const cx = 80 + r() * 96;
      const cy = 80 + r() * 96;
      const rad = 24 + r() * 68;
      const g = stctx.createRadialGradient(cx, cy, 4, cx, cy, rad);
      g.addColorStop(0, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      stctx.fillStyle = g;
      stctx.beginPath();
      stctx.arc(cx, cy, rad, 0, Math.PI * 2);
      stctx.fill();
    }
    const tex = new THREE.CanvasTexture(stc);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  return {
    floorTile: new THREE.MeshStandardMaterial({
      map: floorTex,
      bumpMap: floorBumpTex,
      bumpScale: 0.03,
      roughness: 0.78,
      metalness: 0.06,
    }),
    floorDirty: new THREE.MeshStandardMaterial({
      map: floorDirtyTex,
      bumpMap: floorBumpTex,
      bumpScale: 0.04,
      roughness: 0.86,
      metalness: 0.05,
      color: 0xbcbab0,
    }),
    wallPlaster: new THREE.MeshStandardMaterial({
      map: wallTex,
      bumpMap: wallBumpTex,
      bumpScale: 0.04,
      roughness: 0.92,
      metalness: 0.02,
    }),
    wallLowerTile: new THREE.MeshStandardMaterial({
      map: wallTileTex,
      roughness: 0.65,
      metalness: 0.08,
    }),
    wallArchive: new THREE.MeshStandardMaterial({
      map: wallArchiveTex,
      bumpMap: wallBumpTex,
      bumpScale: 0.05,
      roughness: 0.9,
      metalness: 0.06,
    }),
    ceiling: new THREE.MeshStandardMaterial({
      map: ceilingTex,
      roughness: 0.95,
      metalness: 0.02,
    }),
    doorWood: new THREE.MeshStandardMaterial({
      map: makeDoorTex('#46382b', '#221a14', 28, 505),
      roughness: 0.82,
      metalness: 0.08,
    }),
    doorSteel: new THREE.MeshStandardMaterial({
      map: makeDoorTex('#35403e', '#1a201f', 48, 606),
      roughness: 0.62,
      metalness: 0.45,
    }),
    doorExit: new THREE.MeshStandardMaterial({
      map: makeDoorTex('#264433', '#15241c', 36, 707),
      roughness: 0.56,
      metalness: 0.5,
    }),
    lockerMetal: new THREE.MeshStandardMaterial({
      map: lockerTex,
      roughness: 0.55,
      metalness: 0.52,
    }),
    deskWood: new THREE.MeshStandardMaterial({
      map: deskTex,
      roughness: 0.78,
      metalness: 0.05,
    }),
    rustMetal: new THREE.MeshStandardMaterial({
      color: 0x3b3532,
      roughness: 0.7,
      metalness: 0.62,
    }),
    mattress: new THREE.MeshStandardMaterial({
      color: 0x777164,
      roughness: 0.96,
      metalness: 0.0,
    }),
    paper: new THREE.MeshStandardMaterial({
      color: 0xd8ceb2,
      roughness: 0.9,
      emissive: 0x2a2416,
      emissiveIntensity: 0.25,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x7fa39a,
      transparent: true,
      opacity: 0.26,
      roughness: 0.22,
      metalness: 0.1,
    }),
    createSignTexture,
    createWallNoteTexture,
    createStainTexture,
  };
}
