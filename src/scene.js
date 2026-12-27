// The 3D stage: a monkey at a keyboard who types whatever you type.
import {
  AmbientLight, CanvasTexture, CapsuleGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry,
  DirectionalLight, DynamicDrawUsage, Group, HemisphereLight, InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  Object3D, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, ShadowMaterial, SphereGeometry,
  SRGBColorSpace, TorusGeometry, TubeGeometry, CatmullRomCurve3, Vector3, WebGLRenderer, BoxGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { fold } from './text.js';

// id:label:width. Label defaults to the id.
const ROWS = [
  '`~ 1! 2@ 3# 4$ 5% 6^ 7& 8* 9( 0) -_ =+ back:delete:2',
  'tab:tab:1.5 q w e r t y u i o p [{ ]} \\|::1.5',
  "caps:caps:1.75 a s d f g h j k l ;: '\" enter:return:2.25",
  'shift:shift:2.25 z x c v b n m ,< .> /? shift2:shift:2.75',
  'c1::1.25 c2::1.25 c3::1.25 space::6.25 c4::1.25 c5::1.25 c6::1.25 c7::1.25',
];
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const UP = new Vector3(0, 1, 0);

export function createStage(canvas, { reduced = false } = {}) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  const scene = new Scene(), camera = new PerspectiveCamera(26, 2, .1, 100);

  const hemi = new HemisphereLight('#ffffff', '#4a5a4a', 1.5), sun = new DirectionalLight('#fff1d6', 2.6), rim = new DirectionalLight('#9fe8ff', .9);
  sun.position.set(-7, 13, 9); rim.position.set(8, 6, -10);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 5; sun.shadow.bias = -.0006; sun.shadow.normalBias = .03;
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 9, bottom: -8, near: 1, far: 32 });
  scene.add(hemi, sun, rim, new AmbientLight('#ffffff', .35));

  const mat = (color, roughness = .8, extra) => new MeshStandardMaterial({ color, roughness, ...extra });
  const mesh = (geo, material, x = 0, y = 0, z = 0, parent = scene, cast = true) => {
    const m = new Mesh(geo, material); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = cast; parent.add(m); return m;
  };
  const ground = mesh(new PlaneGeometry(60, 40), new ShadowMaterial({ opacity: .28 }), 0, -.62, 0, scene, false);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;

  /* ---------- keyboard ---------- */
  const board = new Group(); scene.add(board);
  board.rotation.x = .07;
  const caseMat = mat('#0f241e', .55), glowMat = new MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: .22 });
  mesh(new RoundedBoxGeometry(16, .8, 6, 4, .32), caseMat, 0, -.22, 0, board);
  const glow = mesh(new PlaneGeometry(15.3, 5.3), glowMat, 0, .185, 0, board, false); glow.rotation.x = -Math.PI / 2;

  const cells = 8, cell = 128, atlas = document.createElement('canvas'); atlas.width = atlas.height = cells * cell;
  const ink = atlas.getContext('2d'); ink.fillStyle = '#fff'; ink.textAlign = 'center'; ink.textBaseline = 'middle';
  const atlasTex = new CanvasTexture(atlas); atlasTex.anisotropy = 4;
  const legendMat = new MeshBasicMaterial({ map: atlasTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const legends = [];
  const drawLegends = () => {
    ink.clearRect(0, 0, atlas.width, atlas.height);
    legends.forEach((l, i) => {
      ink.font = `600 ${l.length > 1 ? 40 : 88}px "JetBrains Mono", ui-monospace, monospace`;
      ink.fillText(l, (i % cells + .5) * cell, (Math.floor(i / cells) + .5) * cell);
    });
    atlasTex.needsUpdate = true;
  };

  const caps = new Map(), keyOf = new Map(), geos = new Map(), keyList = [];
  const capGeo = w => {
    if (!geos.has(w)) {
      const g = new RoundedBoxGeometry(w - .1, .56, .9, 3, .11), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) - Math.sign(p.getX(i)) * .075); p.setZ(i, p.getZ(i) * .84 - .02); }
      g.computeVertexNormals(); geos.set(w, g);
    }
    return geos.get(w);
  };
  ROWS.forEach((row, r) => {
    let x = -7.5;
    for (const token of row.split(' ')) {
      const named = /^([a-z0-9]{2,}|\\\|):(.*):([\d.]+)$/.exec(token);
      const id = named ? named[1] : token, w = named ? +named[3] : 1, isWord = named && id !== '\\|';
      const m = mesh(capGeo(w), mat('#eee', .62), x + w / 2, .42, r - 2, board);
      const key = { id, mesh: m, x: x + w / 2, z: r - 2, y: .42, down: 0, flash: 0, bad: 0, heat: -1, mod: !!isWord && id !== 'space', base: new Color() };
      const label = isWord ? named[2] : token[0];
      if (label) {
        const i = legends.push(label) - 1, g = new PlaneGeometry(.74, .74), uv = g.attributes.uv;
        const u = (i % cells) / cells, v = 1 - (Math.floor(i / cells) + 1) / cells;
        for (let k = 0; k < 4; k++) uv.setXY(k, u + uv.getX(k) / cells, v + uv.getY(k) / cells);
        const l = mesh(g, legendMat, 0, .286, 0, m, false); l.rotation.x = -Math.PI / 2;
      }
      caps.set(id, key); keyList.push(key);
      if (!isWord) for (const c of token.slice(0, 2).replace(':', token.length === 2 ? ':' : '')) keyOf.set(c, key);
      x += w;
    }
  });
  keyOf.set('\\', caps.get('\\|')); keyOf.set('|', caps.get('\\|')); keyOf.set(' ', caps.get('space')); keyOf.set('\n', caps.get('enter'));
  const findKey = ch => keyOf.get(ch) || caps.get(ch) || keyOf.get(fold(ch).toLowerCase());
  drawLegends(); document.fonts?.load?.('600 66px "JetBrains Mono"').then(drawLegends, () => {});

  /* ---------- monkey ---------- */
  const furMat = mat('#7a4a2b', .95), skinMat = mat('#f0c08f', .85), dark = mat('#1c1512', .25), white = new MeshBasicMaterial({ color: '#ffffff' });
  const monkey = new Group(); monkey.position.set(0, 0, -4.9); scene.add(monkey);
  const sph = (r, m, x, y, z, parent, sx = 1, sy = 1, sz = 1) => { const o = mesh(new SphereGeometry(r, 32, 24), m, x, y, z, parent); o.scale.set(sx, sy, sz); return o; };
  const body = new Group(); monkey.add(body);
  sph(1.55, furMat, 0, .75, 0, body, 1.02, 1.12, .85); sph(1.15, skinMat, 0, .7, .52, body, .95, 1.1, .8);
  const tailPivot = new Group(); tailPivot.position.set(1.1, .1, -.6); monkey.add(tailPivot);
  mesh(new TubeGeometry(new CatmullRomCurve3([[0, 0, 0], [1.5, -.2, -.2], [2.6, .8, -.3], [2.5, 2.2, -.3], [1.6, 2.5, -.3], [1.5, 1.8, -.3]].map(p => new Vector3(...p))), 40, .17, 10), furMat, 0, 0, 0, tailPivot);

  const head = new Group(); head.position.set(0, 2.95, .25); monkey.add(head);
  sph(1.5, furMat, 0, .25, 0, head, 1.08, .98, .95);
  const ears = [-1, 1].map(s => { const e = new Group(); e.position.set(s * 1.55, .3, -.05); head.add(e); sph(.56, furMat, 0, 0, 0, e, 1, 1, .5); sph(.38, skinMat, 0, 0, .17, e, 1, 1, .45); return e; });
  [-1, 1].forEach(s => sph(.72, skinMat, s * .5, .38, .9, head, .95, 1.06, .72));
  sph(.98, skinMat, 0, -.42, .88, head, 1.12, .74, .82);
  [-1, 1].forEach(s => { const n = sph(.06, dark, s * .13, -.2, 1.68, head, 1, .8, .5); n.castShadow = false; });
  for (let i = -1; i < 2; i++) { const t = mesh(new ConeGeometry(.16, .7, 8), furMat, i * .2, 1.78 - Math.abs(i) * .07, .1, head); t.rotation.z = -i * .45; }
  const eyes = [-1, 1].map(s => {
    const e = new Group(); e.position.set(s * .47, .42, 1.36); head.add(e);
    sph(.25, dark, 0, 0, 0, e, 1, 1.18, .6); const shine = mesh(new CircleGeometry(.075, 16), white, .08, .11, .17, e, false); mesh(new CircleGeometry(.035, 12), white, -.07, -.08, .17, e, false);
    e.userData.shine = shine; return e;
  });
  const brows = [-1, 1].map(s => { const b = mesh(new CapsuleGeometry(.045, .3, 4, 8), dark, s * .48, .92, 1.42, head, false); b.rotation.z = Math.PI / 2; return b; });
  const smile = mesh(new TorusGeometry(.34, .04, 8, 24, Math.PI * .8), dark, 0, -.4, 1.66, head, false); smile.rotation.z = Math.PI * 1.1; smile.rotation.x = .12;
  const gape = sph(.17, dark, 0, -.68, 1.6, head, 1, 1, .5); gape.castShadow = false;
  // wardrobe
  const shades = new Group(); head.add(shades);
  { const m = mat('#101012', .12, { metalness: .4 }); [-1, 1].forEach(s => { const l = mesh(new RoundedBoxGeometry(.82, .52, .12, 3, .06), m, s * .48, .42, 1.62, shades); l.rotation.y = s * .16; }); mesh(new BoxGeometry(.24, .1, .1), m, 0, .54, 1.66, shades); }
  const phones = new Group(); head.add(phones);
  const phoneMat = mat('#ff6b4a', .4), phoneDark = mat('#20302b', .5);
  { mesh(new TorusGeometry(1.72, .11, 10, 40, Math.PI), phoneDark, 0, .3, 0, phones); [-1, 1].forEach(s => { const c = mesh(new CylinderGeometry(.52, .52, .36, 28), phoneMat, s * 1.72, .28, 0, phones); c.rotation.z = Math.PI / 2; }); }
  const cap = new Group(); cap.position.set(0, 1.62, 0); head.add(cap);
  const capMat = mat('#17201d', .7), tasselMat = mat('#ffd23f', .6), tassel = new Group();
  { mesh(new CylinderGeometry(.95, 1.02, .5, 28), capMat, 0, -.05, 0, cap); const t = mesh(new BoxGeometry(2.5, .1, 2.5), capMat, 0, .25, 0, cap); t.rotation.y = Math.PI / 4;
    tassel.position.set(1.25, .3, .5); cap.add(tassel); mesh(new CylinderGeometry(.03, .03, .8, 6), tasselMat, 0, -.4, 0, tassel); mesh(new ConeGeometry(.12, .4, 10), tasselMat, 0, -.9, 0, tassel); cap.rotation.x = -.1; }

  const limb = r => mesh(new CapsuleGeometry(r, 1, 4, 12), furMat);
  const arms = [-1, 1].map(s => {
    const hand = new Group(); scene.add(hand); sph(.36, skinMat, 0, 0, 0, hand, 1, .72, 1.05);
    for (let i = -1; i < 2; i++) sph(.13, skinMat, i * .2, -.06, .34, hand, 1, .9, 1.5);
    const rest = new Vector3(s * 2.9, 1.02, -.1);
    return { s, hand, rest, pos: rest.clone(), target: rest.clone(), hold: 0, tap: 0, shoulder: new Vector3(s * 1.25, 1.75, -4.75), upper: limb(.27), lower: limb(.24), elbow: sph(.27, furMat, 0, 0, 0, scene) };
  });
  const va = new Vector3(), vb = new Vector3(), q = new Quaternion();
  const stretch = (m, a, b) => { va.subVectors(b, a); const L = va.length(); m.position.addVectors(a, b).multiplyScalar(.5); m.quaternion.copy(q.setFromUnitVectors(UP, va.normalize())); m.scale.y = L / 1.5; };

  /* ---------- particles ---------- */
  const chipCount = 80, chips = new InstancedMesh(new BoxGeometry(.13, .13, .13), new MeshBasicMaterial({ color: '#ffffff' }), chipCount);
  const curve = new TorusGeometry(.42, .13, 8, 16, Math.PI * .8), cp = curve.attributes.position; // pinch the ends into a banana
  for (let i = 0; i < cp.count; i++) { const a = (i % 17) / 16, k = Math.sin(Math.PI * Math.min(1, Math.max(0, a * .84 + .08))) ** .5, ang = a * Math.PI * .8, cx = Math.cos(ang) * .42, cy = Math.sin(ang) * .42; cp.setXYZ(i, lerp(cx, cp.getX(i), k), lerp(cy, cp.getY(i), k), cp.getZ(i) * k); }
  curve.computeVertexNormals();
  const bananas = new InstancedMesh(curve, mat('#ffd23f', .5), 44);
  const dummy = new Object3D(), swarm = (m, n) => { m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false; scene.add(m); const list = Array.from({ length: n }, () => ({ life: 0, p: new Vector3(), v: new Vector3(), r: new Vector3(), w: new Vector3() })); dummy.scale.setScalar(0); dummy.updateMatrix(); for (let i = 0; i < n; i++) m.setMatrixAt(i, dummy.matrix); return { m, list, next: 0 }; };
  chips.setColorAt(0, new Color('#fff'));
  const chipSwarm = swarm(chips, chipCount), bananaSwarm = swarm(bananas, 44), rnd = (a, b) => a + Math.random() * (b - a);
  const emit = (sw, x, y, z, vy, spread, life, color) => {
    const i = sw.next = (sw.next + 1) % sw.list.length, o = sw.list[i];
    o.life = o.max = life; o.p.set(x, y, z); o.v.set(rnd(-spread, spread), vy * rnd(.7, 1.2), rnd(-spread, spread) * .6); o.w.set(rnd(-6, 6), rnd(-6, 6), rnd(-6, 6));
    if (color) { sw.m.setColorAt(i, color); sw.m.instanceColor.needsUpdate = true; }
  };
  const fly = (sw, dt) => {
    let live = false;
    sw.list.forEach((o, i) => {
      if (o.life <= 0) return;
      o.life -= dt; live = true; o.v.y -= 16 * dt; o.p.addScaledVector(o.v, dt); o.r.addScaledVector(o.w, dt);
      dummy.position.copy(o.p); dummy.rotation.set(o.r.x, o.r.y, o.r.z); dummy.scale.setScalar(Math.max(0, Math.min(1, o.life / o.max * 2.5))); dummy.updateMatrix(); sw.m.setMatrixAt(i, dummy.matrix);
    });
    if (live) sw.m.instanceMatrix.needsUpdate = true;
    return live;
  };

  /* ---------- state ---------- */
  const st = { t: 0, lastKey: -99, streak: 0, sad: 0, nod: 0, cheer: 0, mood: 'idle', next: null, look: new Vector3(), pointer: [0, 0], blink: 2, shades: 0, phones: 0, cap: 0, sleep: 0, ripples: [], calm: reduced, heat: false, zoom: 'wide' };
  const col = { cap: new Color(), mod: new Color(), accent: new Color(), bad: new Color(), cool: new Color(), tmp: new Color() };

  function setSkin(s) {
    col.cap.set(s.cap); col.mod.set(s.mod); col.accent.set(s.accent); col.bad.set(s.bad); col.cool.set(s.cool);
    caseMat.color.set(s.case); glowMat.color.set(s.accent); legendMat.color.set(s.legend); tasselMat.color.set(s.accent);
    ground.material.opacity = s.light ? .16 : .34; hemi.intensity = s.light ? 1.9 : 1.35;
    keyList.forEach(k => k.base.copy(k.mod ? col.mod : k.id === 'space' ? col.accent : col.cap));
    wake();
  }

  function press(ch, ok = true) {
    const key = findKey(ch); st.lastKey = st.t; st.sleep = Math.min(st.sleep, .2);
    if (ok) { st.streak++; st.nod = 1; } else { st.streak = 0; st.sad = 1; }
    if (key) {
      key.down = 1; key.flash = ok ? 1 : 0; key.bad = ok ? 0 : 1;
      const arm = arms[key.x < 0 || (key.id === 'space' && st.streak % 2) ? 0 : 1];
      arm.target.set(key.id === 'space' ? arm.s * 1.4 : key.x, key.y + .62, key.z - .28); arm.hold = .55; arm.tap = 1;
      if (!st.calm) {
        st.ripples.push({ x: key.x, z: key.z, t: 0, ok }); if (st.ripples.length > 6) st.ripples.shift();
        const n = ok ? Math.min(6, 1 + Math.floor(st.streak / 15)) : 5;
        for (let i = 0; i < n; i++) emit(chipSwarm, key.x, .9, key.z, 5.5, 2, .7, ok ? col.accent : col.bad);
      }
    }
    wake();
  }
  const release = () => { st.streak = 0; };

  function cheer(big = false) {
    st.cheer = big ? 2.6 : 1.3; st.lastKey = st.t;
    if (!st.calm) for (let i = 0; i < (big ? 44 : 14); i++) emit(bananaSwarm, rnd(-7, 7), rnd(0, 2), rnd(-3, 1), rnd(9, 14), 3, rnd(1.4, 2.4));
    wake();
  }

  /** map: character -> 0 (clean) .. 1 (worst); null clears it. */
  function setHeat(map) { st.heat = !!map; keyList.forEach(k => { k.heat = -1; }); if (map) for (const [c, v] of Object.entries(map)) { const k = findKey(c); if (k) k.heat = Math.max(k.heat, v); } wake(); }
  function setNext(ch) { st.next = ch ? findKey(ch) : null; wake(); }

  /* ---------- frame ---------- */
  function frame(dt) {
    st.t += dt; const t = st.t, idle = t - st.lastKey;
    // keys
    st.ripples = st.ripples.filter(r => (r.t += dt) < .9);
    for (const k of keyList) {
      k.down = Math.max(0, k.down - dt * 7); k.flash = Math.max(0, k.flash - dt * 3.2); k.bad = Math.max(0, k.bad - dt * 2.4);
      let wave = 0, waveBad = 0;
      for (const r of st.ripples) { const d = Math.hypot(k.x - r.x, k.z - r.z), w = Math.exp(-((d - r.t * 13) ** 2) * .9) * (1 - r.t / .9) * .7; if (r.ok) wave += w; else waveBad += w; }
      k.mesh.position.y = k.y - Math.min(1, k.down * 1.6) * .2 + wave * .07;
      const c = k.mesh.material.color.copy(k.base), pulse = k === st.next ? .42 + (st.calm ? .2 : Math.sin(t * 5) * .16) : 0;
      if (st.heat) { c.copy(k.mod ? col.mod : k.base).lerp(col.cap, k.id === 'space' ? 1 : 0); if (k.heat >= 0) c.copy(col.cool).lerp(col.bad, k.heat); }
      if (k.id === 'space' && k !== st.next && !st.heat) c.lerp(col.mod, .72);
      c.lerp(col.accent, Math.min(1, Math.max(k.flash, wave, pulse))).lerp(col.bad, Math.min(1, Math.max(k.bad, waveBad)));
      const e = k.mesh.material; e.emissive.copy(c); e.emissiveIntensity = Math.min(.55, Math.max(k.flash, k.bad, wave, pulse * .8) * .5);
    }
    glowMat.opacity = lerp(glowMat.opacity, .14 + Math.min(.6, st.streak / 90), ease(3, dt));

    // mood
    st.sad = Math.max(0, st.sad - dt * 1.7); st.nod = Math.max(0, st.nod - dt * 6); st.cheer = Math.max(0, st.cheer - dt);
    st.sleep = lerp(st.sleep, idle > 22 && st.mood === 'idle' ? 1 : 0, ease(1.2, dt));
    st.shades = lerp(st.shades, st.streak >= 50 ? 1 : 0, ease(st.streak ? 5 : 9, dt));
    st.phones = lerp(st.phones, st.mood === 'listen' ? 1 : 0, ease(6, dt)); st.cap = lerp(st.cap, st.mood === 'grad' ? 1 : 0, ease(5, dt));
    const breathe = Math.sin(t * 1.9) * .03, jump = st.cheer > 0 && !st.calm ? Math.abs(Math.sin(st.cheer * 6)) * .7 : 0;
    monkey.position.y = jump; body.scale.set(1 - breathe * .3, 1 + breathe, 1);
    const act = arms[0].hold > arms[1].hold ? arms[0] : arms[1], lookX = act.hold > 0 ? act.target.x * .035 : st.pointer[0] * .3;
    st.look.x = lerp(st.look.x, lookX, ease(9, dt)); st.look.y = lerp(st.look.y, act.hold > 0 ? .13 : -st.pointer[1] * .15, ease(7, dt));
    head.rotation.set(st.look.y + st.nod * .05 + st.sleep * .42, st.look.x + (st.calm ? 0 : Math.sin(st.sad * 22) * .16 * st.sad), (st.mood === 'listen' && !st.calm ? Math.sin(t * 3.4) * .06 : 0) + st.sleep * .16);
    head.position.y = 2.95 + breathe * 1.5 - st.nod * .05 - st.sleep * .22;
    ears.forEach((e, i) => { e.rotation.z = (i ? -1 : 1) * (st.sad * .5 + st.sleep * .3) + Math.sin(t * 1.3 + i) * .03; });
    tailPivot.rotation.z = Math.sin(t * (1.4 + Math.min(4, st.streak / 25))) * .13;
    st.blink -= dt; if (st.blink < -.13) st.blink = rnd(1.8, 5);
    const lid = Math.max(.08, 1 - st.sleep) * (st.blink < 0 ? .1 : 1) * (st.cheer > 0 ? .35 : 1);
    eyes.forEach(e => { e.scale.y = lerp(e.scale.y, lid, ease(30, dt)); e.position.x = Math.sign(e.position.x) * .47 + st.look.x * .12; });
    brows.forEach((b, i) => { b.rotation.z = Math.PI / 2 + (i ? -1 : 1) * st.sad * .5; b.position.y = .92 - st.sad * .05 + (st.cheer > 0 ? .1 : 0) - st.sleep * .1; });
    const sad = st.sad > .3; smile.visible = !sad && st.cheer <= 0; gape.visible = !smile.visible; gape.scale.setScalar(st.cheer > 0 ? 1.7 : 1); gape.scale.z = .5;
    shades.visible = st.shades > .02; shades.position.y = (1 - st.shades) * 2.6; shades.scale.setScalar(Math.max(.01, st.shades));
    phones.visible = st.phones > .02; phones.scale.setScalar(.6 + .4 * st.phones); cap.visible = st.cap > .02; cap.position.y = 1.62 + (1 - st.cap) * 3; cap.scale.setScalar(Math.max(.01, st.cap));
    tassel.rotation.z = Math.sin(t * 2.4) * .14 + head.rotation.y;

    // arms
    for (const a of arms) {
      a.hold = Math.max(0, a.hold - dt); a.tap = Math.max(0, a.tap - dt * 7);
      if (st.cheer > 0) vb.set(a.s * 3.3, 5 + Math.sin(t * 14 + a.s) * .4, -3.7);
      else if (a.hold > 0) vb.copy(a.target).setY(a.target.y - Math.sin(a.tap * Math.PI) * .02 + (1 - a.tap) * .14);
      else vb.copy(a.rest).setY(a.rest.y + Math.sin(t * 1.9 + a.s) * .05);
      a.pos.lerp(vb, ease(a.hold > 0 ? 34 : 11, dt)); a.hand.position.copy(a.pos); a.hand.rotation.set(st.cheer > 0 ? -1.2 : .2, a.s * -.15, 0);
      vb.copy(a.shoulder); vb.y += jump; const mid = a.elbow.position.addVectors(vb, a.pos).multiplyScalar(.5); mid.x += a.s * .95; mid.y += .75;
      stretch(a.upper, vb, mid); stretch(a.lower, mid, a.pos);
    }
    const flying = fly(chipSwarm, dt) | fly(bananaSwarm, dt);

    // camera drifts with the pointer
    camera.position.x = lerp(camera.position.x, view.x + (st.calm ? 0 : st.pointer[0] * .9), ease(4, dt));
    camera.position.y = lerp(camera.position.y, view.y - (st.calm ? 0 : st.pointer[1] * .5), ease(4, dt));
    camera.position.z = view.z; camera.lookAt(0, view.look, -1.4);
    renderer.render(scene, camera);
    return flying || idle < 2.5 || st.ripples.length || st.cheer > 0 || st.streak >= 50;
  }

  const view = { x: 0, y: 8, z: 14, look: 1.1 };
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return false;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75)); renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    // stand far enough back for the keyboard's width and the monkey's height
    const half = Math.tan(camera.fov * Math.PI / 360), d = Math.max(9.3 / half / 2, 8.35 / (half * camera.aspect));
    view.look = 1.35; view.y = view.look + d * .56; view.z = d * .83;
    camera.position.set(view.x, view.y, view.z);
    return true;
  }

  let raf = 0, last = 0, acc = 0, busy = true, visible = true;
  function loop(now) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; acc += dt;
    if (!busy && acc < (st.calm ? .25 : 1 / 30)) return; // coast at a low frame rate when nothing is happening
    busy = frame(Math.min(.1, acc)); acc = 0;
  }
  function wake() { busy = true; }
  const run = () => { const on = visible && !document.hidden && canvas.clientWidth > 0; if (on && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } else if (!on && raf) { cancelAnimationFrame(raf); raf = 0; } };
  new ResizeObserver(() => { if (resize()) wake(); run(); }).observe(canvas);
  new IntersectionObserver(e => { visible = e.at(-1).isIntersecting; run(); }).observe(canvas);
  document.addEventListener('visibilitychange', run);
  addEventListener('pointermove', e => { if (e.pointerType !== 'touch') { st.pointer = [e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1]; } }, { passive: true });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; });
  canvas.addEventListener('webglcontextrestored', run);
  // poke the monkey, or play its keyboard with the mouse
  canvas.addEventListener('click', () => cheer(false));

  return { setSkin, press, release, cheer, setHeat, setNext, setMood(m) { st.mood = m; st.lastKey = st.t; wake(); }, setCalm(c) { st.calm = c; wake(); }, get streak() { return st.streak; }, state: st };
}
