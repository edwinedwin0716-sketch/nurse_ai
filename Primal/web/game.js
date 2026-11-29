// 원시섬 0.4: 배그식 3인칭 섬 생존.
//   모형 models.js · 재질 textures.js · 소리 audio.js · 3D 그리기 three.js
//   0.4: 무기별 공격 판정(활·화살 포함) · 공룡 12종 성향(비선공·선공·반격·도망) · 시설 상호작용 · 저장 v4 · 클라우드 동기화
(function(){
'use strict';
const VERSION = '0.4';
const $ = id => document.getElementById(id);
const M = window.MODELS, T = THREE, X = window.TEXTURES, SFX = window.SFX;
const SND = (name, o) => { try { if (SFX) SFX.play(name, o); } catch (e) {} };
const MOBILE = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;
if (MOBILE) document.body.classList.add('mobile');
// 그래픽 품질 (높음·보통·낮음): 휴대폰은 보통부터
const QL = (function(){ try { return localStorage.getItem('primal_q'); } catch (e) { return null; } })() || (MOBILE ? 'mid' : 'high');
const Q = { high: { pr: 1.75, sh: 2048, grass: 14000, gr: 38, fog: 240, land: 260, sea: 120, tex: 'high' }, mid: { pr: 1.25, sh: 1024, grass: 5000, gr: 26, fog: 170, land: 170, sea: 50, tex: 'mid' }, low: { pr: 1, sh: 0, grass: 1800, gr: 18, fog: 140, land: 120, sea: 30, tex: 'low' } }[QL] || null;
X.init(Q.tex);   // 절차적 PBR 텍스처 (한 장씩 미뤄서 만든다)

// ---------- 지형 ----------
function hash(x, z){ let h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x, z){
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z){ let s = 0, a = 1, f = 1; for (let i = 0; i < 4; i++){ s += a * vnoise(x * f, z * f); a *= .5; f *= 2; } return s / 1.875; }
const R = 190;  // 섬 반지름
function rawHeight(x, z){
  const d = Math.sqrt(x * x + z * z) / R, isl = 1 - d * d;
  const hills = fbm(x * .016 + 7, z * .016 + 3);
  const peak = Math.max(0, 1 - Math.hypot(x - 80, z + 70) / 60) ** 2 * 30;      // 북동쪽 바위산
  const ridge = Math.max(0, 1 - Math.hypot(x + 90, z + 20) / 45) ** 2 * 14;      // 서쪽 언덕
  return isl * 10 + (hills - .45) * 16 * Math.max(0, isl) + peak + ridge - 1.6;
}
// 시작 캠프 (울타리 30m × 50m) 자리는 평평하게
const CAMP = { x: 10, z: 40, w: 30, d: 50 };
CAMP.h = Math.max(3, rawHeight(CAMP.x, CAMP.z));
function campMask(x, z){
  const dx = Math.max(0, Math.abs(x - CAMP.x) - CAMP.w / 2 - 2), dz = Math.max(0, Math.abs(z - CAMP.z) - CAMP.d / 2 - 2);
  const d = Math.hypot(dx, dz); const k = Math.max(0, 1 - d / 14); return k * k * (3 - 2 * k);
}
function heightAt(x, z){ const h = rawHeight(x, z), m = campMask(x, z); return h + (CAMP.h - h) * m; }
// 발밑이 무엇인지 (발소리·미끝림)
function groundSurface(){
  const h = heightAt(S.x, S.z);
  if (h < 0) return 'water';
  if (h < 1.3) return 'sand';
  const sl = Math.abs(heightAt(S.x + 1, S.z) - h) + Math.abs(heightAt(S.x, S.z + 1) - h);
  return h > 18 || sl > 1.2 ? 'rock' : 'grass';
}

// ---------- 장면 ----------
const renderer = new T.WebGLRenderer({ antialias: !MOBILE, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, Q.pr));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.18;
renderer.shadowMap.enabled = Q.sh > 0; renderer.shadowMap.type = QL === 'high' ? T.PCFSoftShadowMap : T.PCFShadowMap;
document.body.prepend(renderer.domElement);
const scene = new T.Scene();
scene.fog = new T.Fog(0xb8c8c0, 50, Q.fog);
const camera = new T.PerspectiveCamera(60, innerWidth / innerHeight, .1, 900);
const hemi = new T.HemisphereLight(0xdfeaf2, 0x5a5636, .75); scene.add(hemi);
const sun = new T.DirectionalLight(0xfff0d8, 1.6); sun.castShadow = true;
const SH = Q.sh || 512; sun.shadow.mapSize.set(SH, SH);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .03;
scene.add(sun, sun.target);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
const TIME = { value: 0 };

// 하늘 (위·지평선 색이 시간에 따라 바뀌고 해가 보인다)
const skyU = { top: { value: new T.Color(0x5d8fc0) }, hor: { value: new T.Color(0xcfe0e0) }, sunDir: { value: new T.Vector3(0, 1, 0) }, sunCol: { value: new T.Color(0xfff2c8) } };
scene.add(new T.Mesh(new T.SphereGeometry(800, 32, 16), new T.ShaderMaterial({
  side: T.BackSide, depthWrite: false, fog: false, uniforms: skyU,
  vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: 'uniform vec3 top,hor,sunDir,sunCol; varying vec3 vD; void main(){ float h = max(vD.y,0.); vec3 c = mix(hor, top, pow(h,.55)); if(vD.y<0.) c = hor*.9; float s = max(dot(normalize(vD), sunDir),0.); c += sunCol * (pow(s,900.)*2. + pow(s,12.)*.25); gl_FragColor = vec4(c,1.); }'
})));

// 땅: 높이 + 꼭짓점 색 + 절차적 PBR 텍스처 (textures.js 가 준비되는 대로 입혀진다)
(function(){
  const S = 520, N = Q.land;
  const g = new T.PlaneGeometry(S, S, N, N); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, col = [], c = new T.Color(), sand = new T.Color(0xd6c495), grass = new T.Color(0x6d8f45), grass2 = new T.Color(0x8a9a4e), dirt = new T.Color(0x8a6e4c), rock = new T.Color(0x8b877c);
  for (let i = 0; i < p.count; i++){
    const x = p.getX(i), z = p.getZ(i), h = heightAt(x, z); p.setY(i, h);
    const slope = Math.abs(heightAt(x + 1, z) - h) + Math.abs(heightAt(x, z + 1) - h);
    c.copy(grass).lerp(grass2, fbm(x * .05, z * .05));
    if (h < 1.0) c.copy(sand).lerp(grass, Math.max(0, (h - .4) / .6));
    if (slope > 1.1 || h > 18) c.lerp(rock, Math.min(1, Math.max(slope - 1.1, (h - 18) / 4) * .9 + .1));
    const cm = campMask(x, z); if (cm > .6) c.lerp(dirt, (cm - .6) * 1.6 * (.55 + .45 * fbm(x * .3, z * .3)));
    c.offsetHSL(0, 0, (hash(x * .3, z * .3) - .5) * .04);
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  const ground = new T.Mesh(g, X.terrainMaterial()); ground.receiveShadow = true; scene.add(ground);
})();

// 물: 잔물결
const water = (function(){
  const g = new T.PlaneGeometry(1400, 1400, Q.sea, Q.sea); g.rotateX(-Math.PI / 2);
  const m = new T.MeshPhongMaterial({ color: 0x3f7f8c, transparent: true, opacity: .86, shininess: 80, specular: 0x8ab4c0 });
  m.onBeforeCompile = sh => { sh.uniforms.uT = TIME; sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += sin(position.x*.15+uT*1.3)*.12 + cos(position.z*.12+uT*1.1)*.1;'); };
  const w = new T.Mesh(g, m); w.position.y = -.25; scene.add(w); return w;
})();

// ---------- 채집할 것 ----------
const KIND = {
  pine:  { hp: 30, r: .55, give: 'wood', name: '나무', verb: '베기', big: true },
  leafy: { hp: 30, r: .55, give: 'wood', name: '나무', verb: '베기', big: true },
  rock:  { hp: 40, r: 1.1, give: 'stone', name: '바위', verb: '깨기', big: true },
  bush:  { hp: 1, r: .5, give: [['berry', 2], ['fiber', 2]], name: '열매 덤불', verb: '따기' },
  stick: { hp: 1, r: .2, give: [['wood', 1]], name: '나뭇가지', verb: '줍기' },
  pebble:{ hp: 1, r: .2, give: [['stone', 1]], name: '돌멩이', verb: '줍기' },
  palm:  { hp: 44, r: .8, give: [['wood', 3], ['coconut', 1]], name: '야자수', verb: '베기', big: true },
  fern:  { hp: 1, r: .7, give: [['fiber', 3], ['berry', 1]], name: '고사리 군락', verb: '뜯기' },
  basalt:{ hp: 70, r: 1.5, give: [['stone', 3]], name: '현무암 바위', verb: '깨기', big: true, hard: true }
};
function rnd(seed){ let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const NODES = [];
const _m = new T.Matrix4(), _q = new T.Quaternion(), _v = new T.Vector3(), _s = new T.Vector3(), _y = new T.Vector3(0, 1, 0);
function inCamp(x, z, pad){ return Math.abs(x - CAMP.x) < CAMP.w / 2 + (pad || 0) && Math.abs(z - CAMP.z) < CAMP.d / 2 + (pad || 0); }
(function(){
  const r = rnd(4242), want = { pine: 210, leafy: 140, rock: 100, bush: 120, stick: 100, pebble: 100, palm: 26, fern: 40, basalt: 20 };
  for (const t in want){
    let n = 0, guard = 0;
    while (n < want[t] && guard++ < 40000){
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R * .93, x = Math.cos(a) * d, z = Math.sin(a) * d, h = heightAt(x, z);
      if (h < .6 || inCamp(x, z, t === 'stick' || t === 'pebble' ? -2 : 6)) continue;
      const forest = fbm(x * .025 + 11, z * .025);
      if (t === 'pine' && (h > 20 || forest < .45)) continue;
      if (t === 'leafy' && (h > 12 || forest < .4 || forest > .62)) continue;
      if (t === 'rock' && h < 4 && r() < .6) continue;
      if (t === 'palm' && (h > 5.5 || h < 1.1)) continue;                       // 번해변 (바다 가까운 낮은 땅)
      if (t === 'fern' && (forest < .38 || h > 15)) continue;                    // 숲그늘
      if (t === 'basalt' && !(h > 11 || fbm(x * .06, z * .06) > .58)) continue;  // 바위산·거친 땅
      NODES.push({ type: t, x, z, y: h, hp: KIND[t].hp, s: .8 + r() * .55, rot: r() * 6.28, var: Math.floor(r() * 3) });
      n++;
    }
  }
  // 캠프 안에도 주울 것 조금
  const r2 = rnd(77);
  for (let i = 0; i < 14; i++){ const t = i % 2 ? 'stick' : 'pebble'; NODES.push({ type: t, x: CAMP.x + (r2() - .5) * 24, z: CAMP.z + (r2() - .5) * 36, y: CAMP.h, hp: 1, s: 1, rot: r2() * 6, var: 0 }); }
})();
const INST = {};
(function(){
  const geos = { pine: M.pineGeo(), leafy: M.leafyGeo(), rock: M.rockGeo(1.7), bush: M.bushGeo(),
    stick: M.merge([[new T.CylinderGeometry(.045, .05, 1.1, 5).rotateZ(Math.PI / 2).translate(0, .06, 0), 0x7a5636]]),
    pebble: M.merge([[M.noiseDisplace(new T.IcosahedronGeometry(.2, 0), .2, 3).translate(0, .12, 0), 0x9a978f]]) };
  function put(t, geo, material, list, shadow){
    const im = new T.InstancedMesh(geo, material, list.length);
    im.castShadow = shadow; im.receiveShadow = true;
    if (t === 'palm' || t === 'fern' || t === 'basalt') im.frustumCulled = false;
    scene.add(im); (INST[t] = INST[t] || []).push(im);
    const c = new T.Color();
    list.forEach((n, i) => { n.idx = i; c.setHSL(0, 0, .82 + hash(n.x, n.z) * .34); im.setColorAt(i, c); });
    return im;
  }
  for (const t in geos) put(t, geos[t], t === 'rock' || t === 'pebble' ? M.mat.vf : M.mat.v, NODES.filter(n => n.type === t), t !== 'stick' && t !== 'pebble');
  // STL 자연물 (야자수·고사리·현무암): 재질 계열별로 나눠 InstancedMesh 하나씩
  for (const t of ['palm', 'fern', 'basalt']){
    const list = NODES.filter(n => n.type === t);
    const parts = list.length && M.instanceParts(t);
    if (!parts) continue;
    for (const p of parts) put(t, p.geo, X.familyMaterial(p.family), list, true);
  }
  for (const t in INST) for (const im of INST[t]) if (im.instanceColor) im.instanceColor.needsUpdate = true;
  NODES.forEach(n => setNode(n, true));
})();
function setNode(n, show){
  _q.setFromAxisAngle(_y, n.rot); _s.setScalar(show ? n.s : 0); if (show && n.type === 'rock') _s.set(n.s * (1 + n.var * .3), n.s, n.s * (1.2 - n.var * .15));
  _m.compose(_v.set(n.x, n.y - (n.type === 'rock' || n.type === 'basalt' ? .2 : 0), n.z), _q, _s);
  const list = INST[n.type]; if (!list) return;
  for (const im of list){ im.setMatrixAt(n.idx, _m); im.instanceMatrix.needsUpdate = true; }
}

// ---------- 충돌 (원·선분, 8m 칸으로 나눠 찾기) ----------
const GRID = new Map(), CELL = 8;
function cellKey(x, z){ return (Math.floor(x / CELL) & 0xffff) * 65536 + (Math.floor(z / CELL) & 0xffff); }
function addCol(c){
  const x0 = Math.min(c.ax, c.bx) - c.r, x1 = Math.max(c.ax, c.bx) + c.r, z0 = Math.min(c.az, c.bz) - c.r, z1 = Math.max(c.az, c.bz) + c.r;
  for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) for (let z = Math.floor(z0 / CELL); z <= Math.floor(z1 / CELL); z++){
    const k = (x & 0xffff) * 65536 + (z & 0xffff); if (!GRID.has(k)) GRID.set(k, []); GRID.get(k).push(c);
  }
  return c;
}
function circleCol(x, z, r, owner){ return addCol({ ax: x, az: z, bx: x, bz: z, r, owner }); }
function segCol(ax, az, bx, bz, r, owner){ return addCol({ ax, az, bx, bz, r, owner }); }
NODES.forEach(n => { if (KIND[n.type].big) n.col = circleCol(n.x, n.z, KIND[n.type].r * n.s, n); });
function collide(x, z, rad){
  for (let pass = 0; pass < 2; pass++){
    const list = GRID.get(cellKey(x, z)); if (!list) break;
    // 주변 칸도
    const seen = new Set();
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++){
      const l = GRID.get(cellKey(x + dx * CELL, z + dz * CELL)); if (!l) continue;
      for (const c of l){
        if (seen.has(c) || c.off || (c.owner && c.owner.dead)) continue; seen.add(c);
        const vx = c.bx - c.ax, vz = c.bz - c.az, L2 = vx * vx + vz * vz;
        let t = L2 ? ((x - c.ax) * vx + (z - c.az) * vz) / L2 : 0; t = Math.max(0, Math.min(1, t));
        const px = c.ax + vx * t, pz = c.az + vz * t, ex = x - px, ez = z - pz, d = Math.hypot(ex, ez), rr = c.r + rad;
        if (d < rr){ if (d < 1e-4){ x += rr; } else { x = px + ex / d * rr; z = pz + ez / d * rr; } }
      }
    }
  }
  return [x, z];
}

// ---------- 건물 (캠프 + 직접 짓기) ----------
const BUILD = {
  fence:   { name: '울타리', e: '🪵', need: { wood: 4 }, desc: '4m 울타리 한 칸. 공룡이 못 넘어와요.', asset: 'fence' },
  hut:     { name: '짚 움막', e: '🛖', need: { wood: 12, fiber: 10, stone: 2 }, desc: '짚으로 엮은 움막. 쓰러지면 여기서 깨어나고 체력이 조금씩 차요.', asset: 'hut' },
  cabin:   { name: '오두막', e: '🏠', need: { wood: 30, stone: 10, fiber: 10 }, desc: '통나무 오두막. 쓰러지면 여기서 깨어나고, 안에서는 체력이 빨리 차요.', asset: 'shelter' },
  kiln:    { name: '가마', e: '🏺', need: { stone: 15, wood: 5 }, desc: '곁에서 ✋: 고기를 한 번에 세 개씩 구워요.', asset: 'kiln' },
  forge:   { name: '대장간', e: '⚒️', need: { stone: 18, wood: 8, hide: 2 }, desc: '곁에서 ✋: 이빨·뿔로 강화 도끼·창을 만들어요 (가방 > 만들기).', asset: 'forge' },
  bench:   { name: '작업대', e: '🔨', need: { wood: 8, fiber: 4 }, desc: '곁에서 ✋: 나뭇가지 3 → 나무 1, 돌멩이 3 → 돌 1 로 묶어요.', asset: 'bench' },
  fire:    { name: '모닥불', e: '🏕️', need: { wood: 5, stone: 3 }, desc: '곁에서 ✋: 고기 굽기. 곁에 있으면 체력이 천천히 차요.', asset: 'firering' },
  tent:    { name: '천막', e: '⛺', need: { wood: 8, hide: 3, fiber: 4 }, desc: '쓰러지면 여기서 깨어나요.', asset: 'tent' },
  rack:    { name: '건조대', e: '🦴', need: { wood: 6, fiber: 4 }, desc: '곁에서 ✋: 생고기를 육포로 말려요 (배고픔 +25, 날고기 탈 없음).' },
  fishrack:{ name: '물고기 건조대', e: '🐟', need: { wood: 6, fiber: 6 }, desc: '곁에서 ✋: 생고기 두 개를 한 번에 육포로 말려요.', asset: 'fishrack' },
  well:    { name: '우물', e: '🪣', need: { stone: 20, wood: 6 }, desc: '곁에서 ✋: 물 마시기 (기력이 다 차고 체력 +5).', asset: 'well' },
  altar:   { name: '석조 제단', e: '🕯️', need: { stone: 20, wood: 4, tooth: 1 }, desc: '곁에서 ✋ (이빨 1): 체력·기력·배를 채우고 잠시 공룡이 다가오지 않아요.', asset: 'altar' },
  tower:   { name: '망루', e: '🗼', need: { wood: 24, fiber: 8 }, desc: '높은 곳에서 멀리 봐요. 꼭대기에 서 있으면 공룡이 못 올라와요.', asset: 'tower' },
  raft:    { name: '뗏목', e: '🛶', need: { wood: 14, fiber: 6 }, desc: '물가에서 짓고 ✋ 로 타요. 물 위를 빠르게 건너요.', asset: 'raft', water: true }
};
// 짓기 메뉴에 보이지 않는 장식·자연물 (캠프에 미리 놓여 있다)
const DECO = { palm: { name: '야자수', asset: 'palm' }, fern: { name: '고사리 군락', asset: 'fern' }, basalt: { name: '현무암 바위', asset: 'basalt' }, props: { name: '야영 잡화', asset: 'props' } };
const GEO_CACHE = {};
const GHOST_MAT = new T.MeshLambertMaterial({ color: 0x7bd88f, transparent: true, opacity: .55, depthWrite: false, side: T.DoubleSide });
function assetFor(s){
  const b = BUILD[s.type] || DECO[s.type];
  if (!b || !b.asset || !(window.ASSETS && window.ASSETS[b.asset])) return null;
  let sc = [1, 1, 1];
  if (s.type === 'fence') sc = [(s.len || 4) / 4.4, 1, 1];
  else if (s.type === 'cabin'){ const sx = (s.w || 6) / 7.04, sz = (s.d || 5) / 5.8; sc = [sx, Math.min(sx, sz) * 1.02, sz]; }
  else if (s.type === 'raft') sc = [1.7, 1, 1.7];
  else if (s.type === 'palm' || s.type === 'fern' || s.type === 'basalt') sc = [s.scale || 1, s.scale || 1, s.scale || 1];
  return { name: b.asset, sc };
}
function fallbackGeo(s){
  const k = s.type + (s.w || '') + 'x' + (s.d || '') + (s.len || '');
  if (!GEO_CACHE[k]) GEO_CACHE[k] = s.type === 'cabin' && s.w ? M.cabinGeo(s.w, s.d) : s.type === 'fence' && s.len ? M.fenceGeo(s.len) : s.type === 'field' ? M.fieldGeo(s.w, s.d) : s.type === 'seat' ? M.seatGeo() : s.type === 'kiln' || s.type === 'well' ? M.kilnGeo() : s.type === 'tent' ? M.tentGeo() : s.type === 'rack' || s.type === 'fishrack' ? M.rackGeo() : M.fireGeo();
  return GEO_CACHE[k];
}
function buildObj(s, ghost){
  const A = assetFor(s);
  const obj = A ? M.assetObject(A.name, { scale: A.sc, material: ghost ? GHOST_MAT : null, noShadow: !!ghost }) : null;
  if (obj) return obj;
  const m = new T.Mesh(fallbackGeo(s), ghost ? GHOST_MAT : M.mat.v);
  m.castShadow = !ghost; m.receiveShadow = true; return m;
}
const STRUCTS = [], TOWER_H = 3.85;   // {type,x,z,rot,...,mesh,cols,fixed}
function rotP(s, lx, lz){ const c = Math.cos(s.rot || 0), n = Math.sin(s.rot || 0); return [s.x + lx * c + lz * n, s.z - lx * n + lz * c]; }
function placeStruct(s){
  const g = new T.Group(); s.y = heightAt(s.x, s.z);
  g.add(buildObj(s, false));
  if (s.type === 'fire'){
    const f = new T.Mesh(new T.ConeGeometry(.32, .9, 7), new T.MeshBasicMaterial({ color: 0xffa035 })); f.position.y = .55; g.add(f); g.userData.flame = f;
    const l = new T.PointLight(0xff9a3d, 1.6, 18, 1.6); l.position.y = 1.3; g.add(l);
  }
  if (s.type === 'kiln'){ const f = new T.PointLight(0xff7a2a, .8, 6, 2); f.position.set(0, 1, 0); g.add(f); }
  if (s.type === 'forge'){ const f = new T.PointLight(0xff6a1e, 1.1, 7, 2); f.position.set(0, 1.1, 0); g.add(f); g.userData.glow = f; }
  if (s.type === 'altar'){ const f = new T.PointLight(0xffd68a, .7, 5, 2); f.position.set(0, 1.9, 0); g.add(f); }
  g.position.set(s.x, s.y, s.z); g.rotation.y = s.rot || 0; scene.add(g); s.mesh = g;
  if (s.type === 'raft'){ s.y = Math.max(s.y, -.12); g.position.y = s.y; }
  // 부딪힘
  const C = s.cols = [];
  const seg = (ax, az, bx, bz, r) => { const a = rotP(s, ax, az), b = rotP(s, bx, bz); C.push(segCol(a[0], a[1], b[0], b[1], r)); };
  if (s.type === 'fence'){ const L = (s.len || 4) / 2; seg(-L, 0, L, 0, .22); }
  if (s.type === 'cabin'){ const w = (s.w || 6) / 2, d = (s.d || 5) / 2; seg(-w, -d, w, -d, .3); seg(-w, -d, -w, d, .3); seg(w, -d, w, d, .3); seg(-w, d, -.8, d, .3); seg(.8, d, w, d, .3); }
  if (s.type === 'hut'){ [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2]].forEach(([a, b]) => { const q = rotP(s, a, b); C.push(circleCol(q[0], q[1], .5)); }); }
  if (s.type === 'kiln') C.push(circleCol(s.x, s.z, 1.85));
  if (s.type === 'forge') C.push(circleCol(s.x, s.z, 1.9));
  if (s.type === 'bench') C.push(circleCol(s.x, s.z, 1.15));
  if (s.type === 'altar') C.push(circleCol(s.x, s.z, 1.25));
  if (s.type === 'tent') C.push(circleCol(s.x, s.z, 1.4));
  if (s.type === 'well') C.push(circleCol(s.x, s.z, 1.5));
  if (s.type === 'tower'){ [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]].forEach(([a, b]) => { const q = rotP(s, a, b); C.push(circleCol(q[0], q[1], .25)); }); }
  if (s.type === 'rack' || s.type === 'fishrack') seg(-1.2, 0, 1.2, 0, .25);
  if (s.type === 'fire') C.push(circleCol(s.x, s.z, .55));
  STRUCTS.push(s); return s;
}
// 시작 캠프 (버려진 캠프): 울타리 30m × 50m, 앞쪽에 5m 문
(function(){
  const X0 = CAMP.x, Z = CAMP.z, W = CAMP.w / 2, D = CAMP.d / 2, add = o => placeStruct(Object.assign({ fixed: true }, o));
  for (let x = -W; x < W - .1; x += 5) add({ type: 'fence', len: 5, x: X0 + x + 2.5, z: Z - D, rot: 0 });            // 뒤
  for (let z = -D; z < D - .1; z += 5){ add({ type: 'fence', len: 5, x: X0 - W, z: Z + z + 2.5, rot: Math.PI / 2 }); add({ type: 'fence', len: 5, x: X0 + W, z: Z + z + 2.5, rot: Math.PI / 2 }); }
  for (let x = -W; x < W - .1; x += 5){ if (Math.abs(x + 2.5) < 3) continue; add({ type: 'fence', len: 5, x: X0 + x + 2.5, z: Z + D, rot: 0 }); }  // 앞 (가운데 문)
  add({ type: 'cabin', w: 12, d: 8, x: X0 - 2, z: Z - D + 8, rot: 0 });
  add({ type: 'kiln', x: X0 + 9, z: Z - D + 7, rot: -.4 });
  add({ type: 'fire', x: X0, z: Z + 2, rot: 0 });
  [[-3, 2], [3, 2.4], [0, 5]].forEach(([dx, dz], i) => add({ type: 'seat', x: X0 + dx, z: Z + dz, rot: i * 1.1 }));
  [[-9, 6], [-9, 11]].forEach(([dx, dz]) => add({ type: 'tent', x: X0 + dx, z: Z + dz, rot: .3 }));
  add({ type: 'well', x: X0 + 5, z: Z - 4, rot: 0 });
  add({ type: 'tower', x: X0 + W - 3, z: Z + D - 3, rot: 0 }); add({ type: 'tower', x: X0 - W + 3, z: Z - D + 3, rot: 0 });
  [[9, 4], [9, 8], [9, 12]].forEach(([dx, dz]) => add({ type: 'rack', x: X0 + dx, z: Z + dz, rot: Math.PI / 2 }));
  add({ type: 'field', w: 12, d: 9, x: X0 - 1, z: Z + 15, rot: 0 });
  // 0.3 에서 늘어난 시설 (대장간·작업대·짚 움막·물고기 건조대·석조 제단·야영 잡화)
  add({ type: 'forge', x: X0 - 8, z: Z - 9, rot: .6 });
  add({ type: 'bench', x: X0 + 1, z: Z - 12, rot: -.25 });
  add({ type: 'hut', x: X0 + 10, z: Z - 14, rot: .2 });
  add({ type: 'fishrack', x: X0 + 9, z: Z + 16, rot: 1.35 });
  add({ type: 'altar', x: X0 - 5, z: Z + 1, rot: 0 });
  add({ type: 'props', x: X0 + 4, z: Z + 4, rot: .9 });
  // 캠프 둘레의 야자수·고사리·현무암
  [[-13, 18, 1.0], [13, 22, .9], [-12, -18, .95]].forEach(([dx, dz, sc]) => add({ type: 'palm', x: X0 + dx, z: Z + dz, rot: 1.1, scale: sc }));
  [[-11, 9, 1], [12, -5, 1.1], [6, 20, .9]].forEach(([dx, dz, sc]) => add({ type: 'fern', x: X0 + dx, z: Z + dz, rot: 2.2, scale: sc }));
  [[14, 9, 1], [-14, -3, .8]].forEach(([dx, dz, sc]) => add({ type: 'basalt', x: X0 + dx, z: Z + dz, rot: .4, scale: sc }));
  // 물가에 누가 두고 간 뗏목 (캠프에서 바다 쪽으로 나가며 물을 만나는 자리)
  (function(){
    const a = Math.atan2(CAMP.z, CAMP.x);
    for (let d = 60; d < R; d += 3){
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (heightAt(x, z) < .25){ add({ type: 'raft', x, z, rot: -a + Math.PI / 2 }); break; }
    }
  })();
})();

// ---------- 풀 (내 주변에만, 바람에 흔들림) ----------
const GRASS_N = Q.grass, GRASS_R = Q.gr;
const grass = new T.InstancedMesh(M.grassBlade(), (function(){
  const m = new T.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = sh => { sh.uniforms.uT = TIME; sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 wp = instanceMatrix * vec4(0.,0.,0.,1.);\nfloat sw = sin(uT*1.8 + wp.x*.35 + wp.z*.27) * .18 + sin(uT*3.1 + wp.x*.9) * .05;\ntransformed.x += sw * position.y; transformed.z += sw * .6 * position.y;'); };
  return m;
})(), GRASS_N);
grass.frustumCulled = false; scene.add(grass);
let grassAt = { x: 1e9, z: 1e9 };
function placeGrass(cx, cz){
  const r = rnd(Math.floor(cx / 6) * 7919 + Math.floor(cz / 6) * 104729 + 13);
  let n = 0;
  for (let i = 0; i < GRASS_N * 3 && n < GRASS_N; i++){
    const a = r() * 6.283, d = Math.sqrt(r()) * GRASS_R, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, h = heightAt(x, z);
    if (h < .9 || h > 17 || (inCamp(x, z, -1) && campMask(x, z) > .9 && hash(x, z) < .8)) continue;
    if (fbm(x * .08, z * .08) < .38) continue;
    _q.setFromAxisAngle(_y, r() * 6.28); _s.setScalar(.7 + r() * .7);
    _m.compose(_v.set(x, h - .03, z), _q, _s); grass.setMatrixAt(n++, _m);
  }
  grass.count = n; grass.instanceMatrix.needsUpdate = true; grassAt = { x: cx, z: cz };
}

// ---------- 공룡·고생물 (0.4: 14종 · 성향 네 가지) ----------
//   mood: shy(도망형) · calm(비선공형) · guard(반격형) · angry(선공형) — 맞으면 마음이 바뀐다
//   drop: 고기·가죽·뼈·그 밖의 것. pitch 는 울음소리 높낮이.
const MOOD = { shy: '도망', calm: '비선공', guard: '반격', angry: '선공' };
const MOOD_DESC = {
  shy: '가까이 가면 도망가요. 쫓아가서 잡아야 해요.',
  calm: '먼저 공격하지 않아요. 때리면 느리게 물러나요.',
  guard: '가만히 두면 얌전해요. 때리면 크게 반격해요.',
  angry: '보이면 먼저 덤벼요. 캠프·망루·제단이 피난처예요.'
};
const DINO = {
  grazer:   { name: '풀뜯개', hp: 30, speed: 2.6, run: 7.6, mood: 'shy', dmg: 0, reach: 1.2, rad: .6, drop: [['meat', 2], ['hide', 1], ['bone', 1]], n: 16, scale: 1, prey: true, pitch: 1.7,
              guide: '캠프 근처를 어슬렁대는 작은 초식 공룡. 겁이 많아 도망만 다니지만 고기·가죽은 든든해요.' },
  claw:     { name: '발톱이', hp: 45, speed: 3.2, run: 8.4, mood: 'angry', dmg: 9, reach: 1.6, rad: .55, drop: [['meat', 2], ['hide', 2], ['bone', 1], ['tooth', 1]], n: 7, scale: 1, hunter: true, pitch: 1.4,
              guide: '작지만 사나운 육식 공룡. 혼자 다니며 발톱으로 할퀴어요. 돌창이 있으면 앞에서 버틸 만해요.' },
  longneck: { name: '목긴이', hp: 260, speed: 1.6, run: 3.8, mood: 'calm', dmg: 0, reach: 4.2, rad: 2.4, drop: [['meat', 10], ['hide', 6], ['bone', 4]], n: 4, scale: .85, pitch: .55,
              guide: '섬에서 가장 큰 초식 공룡. 먼저 덤벼들지 않아요. 잡으면 고기가 아주 많지만 몸통이 커서 맞히기 쉽고, 도망도 빠르진 않아요.' },
  horn:     { name: '뿔방패', hp: 140, speed: 1.9, run: 6.6, mood: 'guard', dmg: 18, reach: 3.0, rad: 1.4, drop: [['meat', 6], ['hide', 4], ['bone', 2], ['horn', 1]], n: 5, scale: 1, pitch: .8,
              guide: '머리 방패와 뿔로 받아 버리는 초식 공룡. 때리면 뿔을 앞세우고 돌진해요. 옆으로 돌아 치세요.' },
  rex:      { name: '큰이빨', hp: 320, speed: 2.4, run: 7.8, mood: 'angry', dmg: 30, reach: 2.6, rad: 1.6, drop: [['meat', 12], ['hide', 6], ['bone', 4], ['tooth', 3]], n: 2, scale: 1, sense: 1.6, hunter: true, pitch: .45,
              guide: '섬의 포식자. 멀리서도 냄새를 맡고 다가와요. 울타리 안·망루 위·제단의 축복이 피난처예요.' },
  plate:    { name: '판등이', hp: 160, speed: 1.6, run: 4.2, mood: 'guard', dmg: 20, reach: 2.4, rad: 1.3, drop: [['meat', 7], ['hide', 4], ['bone', 2], ['plate', 1]], n: 5, scale: 1, pitch: .75,
              guide: '등판과 꼬리 가시가 있는 초식 공룡. 때리면 꼬리를 크게 휘둘러요. 꼬리 반대쪽에서 치세요.' },
  ptera:    { name: '프테라노돈', hp: 60, speed: 7, run: 13, mood: 'shy', dmg: 8, reach: 2.2, rad: 1.1, drop: [['meat', 3], ['hide', 1], ['bone', 1], ['tooth', 1]], n: 6, scale: 1, sense: 1.3, fly: true, alt: 12, pitch: 1.9,
              guide: '하늘을 도는 익룡. 땅에서는 잡기 어려워요. 활과 화살이 있으면 날아다닐 때도 맞힐 수 있어요.' },
  mammoth:  { name: '매머드', hp: 420, speed: 1.5, run: 3.4, mood: 'guard', dmg: 34, reach: 3.6, rad: 1.8, drop: [['meat', 14], ['hide', 8], ['bone', 5], ['horn', 1]], n: 3, scale: 1, herd: 2, pitch: .35,
              guide: '긴 털과 상아를 가진 거대한 포유류. 무리로 다녀요. 때리면 상아로 들이받고, 체력이 아주 높아요.' },
  para:     { name: '파라사우롤로푸스', hp: 95, speed: 2.9, run: 8.2, mood: 'shy', dmg: 0, reach: 1.6, rad: .9, drop: [['meat', 6], ['hide', 3], ['bone', 2]], n: 9, scale: 1, herd: 4, prey: true, pitch: 1.1,
              guide: '머리 볏으로 울음소리를 내는 무리형 초식 공룡. 네다섯 마리가 함께 다니고, 겁이 많아요.' },
  anky:     { name: '안킬로사우루스', hp: 250, speed: 1.2, run: 3.6, mood: 'calm', dmg: 0, reach: 2.6, rad: 1.2, drop: [['meat', 8], ['hide', 3], ['bone', 2], ['plate', 2]], n: 4, scale: 1, pitch: .7,
              guide: '온몸이 갑옷 같은 등판으로 덮인 초식 공룡. 느리고 순해요. 때려도 도망만 가서 잡기 편해요.' },
  raptor:   { name: '벨로시랩터', hp: 55, speed: 4.6, run: 10.5, mood: 'angry', dmg: 12, reach: 1.7, rad: .5, drop: [['meat', 3], ['hide', 2], ['bone', 1], ['tooth', 1]], n: 7, scale: 1, sense: 1.5, herd: 3, hunter: true, pitch: 1.6,
              guide: '무리로 사냥하는 빨간 발톱의 사냥꾼. 한 마리를 때리면 옆에 있던 무리가 함께 달려들어요.' },
  dimetro:  { name: '디메트로돈', hp: 125, speed: 2.3, run: 6.2, mood: 'angry', dmg: 16, reach: 2.1, rad: .95, drop: [['meat', 5], ['hide', 3], ['bone', 2], ['tooth', 1]], n: 4, scale: 1, pitch: 1.0,
              guide: '등에 큰 돛을 세운 육식 공룡. 들판을 돌아다니며 덤벼요. 돌도끼로는 벅차니 창을 쓰세요.' },
  spino:    { name: '스피노사우루스', hp: 480, speed: 2.3, run: 7.6, mood: 'angry', dmg: 38, reach: 3.4, rad: 1.8, drop: [['meat', 16], ['hide', 8], ['bone', 5], ['tooth', 4]], n: 2, scale: 1, sense: 1.3, water: true, hunter: true, pitch: .4,
              guide: '물가에 사는 가장 큰 육식 공룡. 등에 큰 돛이 있어요. 활로 멀리서 약을 올리거나, 아예 피하는 게 좋아요.' },
  smilo:    { name: '스밀로돈', hp: 115, speed: 3.9, run: 9.8, mood: 'angry', dmg: 20, reach: 2.3, rad: .9, drop: [['meat', 6], ['hide', 4], ['bone', 2], ['tooth', 2]], n: 4, scale: 1, night: true, hunter: true, pitch: 1.2,
              guide: '긴 송곳니의 야행성 포식자. 낮에는 조용하지만 해가 지면 사나워져요. 밤에는 캠프 불가에서 벗어나지 마세요.' }
};
const DINOS = [];
function spawnDino(kind, x, z){
  const m = M.makeDino(kind);
  if (!m) return null;
  m.scale.setScalar(DINO[kind].scale); scene.add(m);
  const d = { kind, m, x, z, ry: Math.random() * 6.28, hp: DINO[kind].hp, state: 'wander', t: 0, cd: 0, huntCd: 4 + Math.random() * 8, hurt: 0, phase: Math.random() * 9 };
  DINOS.push(d); return d;
}
// 사는 자리: 물가·숲·들판을 종마다 다르게
function habitat(kind, x, z, h){
  const D = DINO[kind], forest = fbm(x * .025 + 11, z * .025);
  if (D.water) return h > .6 && h < 3.4;
  if (D.fly) return true;
  if (kind === 'raptor' || kind === 'smilo') return forest > .42 && h > 1.5;
  if (kind === 'mammoth') return h > 2 && forest < .52;
  if (kind === 'para') return h > 1.2 && forest < .55;
  if (kind === 'anky') return h > 1.2 && h < 18;
  if (kind === 'dimetro') return h > 1.2 && forest < .58;
  return h > 1.2;
}
(function(){
  const r = rnd(99);
  function spot(kind){
    let x, z, g = 0;
    do {
      const a = r() * 6.28, dd = 38 + Math.sqrt(r()) * (R * .85 - 38);
      x = Math.cos(a) * dd; z = Math.sin(a) * dd;
    } while (g++ < 200 && (inCamp(x, z, 20) || !habitat(kind, x, z, heightAt(x, z))));
    return [x, z];
  }
  for (const k in DINO){
    const D = DINO[k], herds = D.herd ? Math.ceil(D.n / D.herd) : D.n;
    for (let i = 0; i < herds; i++){
      const [x, z] = spot(k);
      spawnDino(k, x, z);
      for (let j = 1; j < (D.herd || 1); j++){
        const a = r() * 6.28, dd = 3 + r() * 6;
        const hx = x + Math.cos(a) * dd, hz = z + Math.sin(a) * dd;
        if (heightAt(hx, hz) > .5) spawnDino(k, hx, hz);
      }
    }
  }
})();

// ---------- 아이템·만들기 ----------
const ITEM = {
  wood: ['🪵', '나무'], stone: ['🪨', '돌'], fiber: ['🌿', '풀줄기'], berry: ['🍒', '열매'], coconut: ['🥥', '야자열매'],
  meat: ['🥩', '생고기'], cooked: ['🍖', '구운 고기'], jerky: ['🥓', '육포'],
  hide: ['🟫', '가죽'], bone: ['🦴', '뼈'], tooth: ['🦷', '이빨'], horn: ['🦏', '뿔'], plate: ['🛡️', '등판'],
  coal: ['⚫', '숯'], metal: ['🔩', '금속 조각'],
  axe: ['🪓', '돌도끼'], axe2: ['🪓', '뿔 도끼'], axe3: ['🪓', '강철 도끼'], club: ['🏏', '뼈 몽둥이'],
  spear: ['🔱', '돌창'], spear2: ['🔱', '뼈 창'], bow: ['🏹', '활'], arrow: ['🪶', '돌촉 화살'],
  torch: ['🔥', '횃불'], bandage: ['🩹', '붕대']
};
const FOOD = { cooked: 35, jerky: 25, berry: 10, coconut: 18, meat: 12 };
// 무기마다 다른 공격: 닿는 거리·한 번에 드는 기력·되찾는 시간·채집력·맞는 소리
const WEAPON = {
  hand:   { dmg: 4,  reach: 2.0, cd: .55, sta: 5,  kind: 'fist',   sfx: 'hitflesh' },
  club:   { dmg: 9,  reach: 2.3, cd: .60, sta: 5,  kind: 'blunt',  sfx: 'hitflesh', gather: 5,  knock: 1.4 },
  axe:    { dmg: 11, reach: 2.4, cd: .62, sta: 6,  kind: 'slash',  sfx: 'hitflesh', gather: 12, knock: .8 },
  axe2:   { dmg: 18, reach: 2.6, cd: .58, sta: 6,  kind: 'slash',  sfx: 'hitflesh', gather: 20, knock: 1.0 },
  axe3:   { dmg: 25, reach: 2.7, cd: .55, sta: 7,  kind: 'slash',  sfx: 'hitmetal', gather: 30, knock: 1.2 },
  spear:  { dmg: 20, reach: 3.4, cd: .80, sta: 8,  kind: 'thrust', sfx: 'hitflesh', gather: 6,  knock: .6 },
  spear2: { dmg: 29, reach: 3.7, cd: .78, sta: 8,  kind: 'thrust', sfx: 'hitflesh', gather: 8,  knock: .7 },
  bow:    { dmg: 26, reach: 42,  cd: 1.05, sta: 7, kind: 'ranged', sfx: 'arrowHit', ammo: 'arrow' },
  torch:  { dmg: 6,  reach: 2.3, cd: .60, sta: 5,  kind: 'blunt',  sfx: 'hitflesh', gather: 2,  knock: .5 },
  bandage:{ dmg: 0,  reach: 2.0, cd: .8,  sta: 0,  kind: 'heal' }
};
const DMG = {}, REACH = {}, GATHER = {};
for (const k in WEAPON){ DMG[k] = WEAPON[k].dmg; REACH[k] = WEAPON[k].reach; if (WEAPON[k].gather) GATHER[k] = WEAPON[k].gather; }
// 만들기: cat 은 가방 안 분류 (tool 도구 · hunt 사냥 · cook 회복)
const RECIPES = [
  { out: 'axe',    need: { wood: 3, stone: 2 }, cat: 'tool', desc: '나무·바위를 빨리 캐요. 들고 치면 공격도 세져요.' },
  { out: 'club',   need: { wood: 2, bone: 2 }, cat: 'tool', desc: '뼈를 묶은 몽둥이. 돌도끼보다 약하지만 기력을 적게 써요.' },
  { out: 'torch',  need: { wood: 2, fiber: 1 }, cat: 'tool', desc: '들고 있으면 밤에 주변이 밝아요.' },
  { out: 'spear',  need: { wood: 3, stone: 2, fiber: 2 }, cat: 'hunt', desc: '멀리서 세게 찔러요. 사냥용.' },
  { out: 'bow',    need: { wood: 4, fiber: 3, hide: 1 }, cat: 'hunt', desc: '화살을 멀리 쏴요. 날아다니는 프테라노돈도 맞힐 수 있어요.' },
  { out: 'arrow',  need: { wood: 1, stone: 1, fiber: 1 }, n: 2, cat: 'hunt', desc: '활에 쓰는 돌촉 화살 두 개.' },
  { out: 'bandage', need: { fiber: 4 }, cat: 'cook', desc: '쓰면 체력 30 회복하고 출혈을 멈춰요.' },
  { out: 'axe2',   need: { horn: 1, wood: 3, stone: 2 }, cat: 'tool', near: 'forge', desc: '대장간 곁에서만. 뿔을 붙여 돌도끼보다 훨씬 세게 캐고 칩니다.' },
  { out: 'spear2', need: { tooth: 2, bone: 2, wood: 3, fiber: 2 }, cat: 'hunt', near: 'forge', desc: '대장간 곁에서만. 이빨과 뼈를 물려 사냥감을 더 아프게 찌릅니다.' },
  { out: 'axe3',   need: { metal: 2, wood: 3 }, cat: 'tool', near: 'forge', desc: '대장간 곁에서만. 가마에서 제련한 금속을 붙인 가장 센 도끼.' }
];
const HOT = ['hand', 'axe', 'spear', 'bow', 'torch', 'bandage'];

// ---------- 상태 ----------
const START = { x: CAMP.x, z: CAMP.z + 6 };
const S = { x: START.x, z: START.z, y: CAMP.h, vy: 0, ry: 0, hp: 100, food: 100, sta: 100, inv: {}, equip: 'hand', day: 1, time: .3, placed: [], spawn: null, savedAt: 0, name: '', raft: null, bless: 0,
  bleed: 0, kills: 0, deaths: 0, gathered: 0, built: 0, rest: 0, seen: {}, aid: 0 };
const player = M.makeHuman(0x456b8f, 0x3a2a1e); scene.add(player);
const torchLight = new T.PointLight(0xffa64d, 0, 15, 1.6); scene.add(torchLight);
function has(need){ for (const k in need) if ((S.inv[k] || 0) < need[k]) return false; return true; }
function add(k, n){ S.inv[k] = (S.inv[k] || 0) + n; if (S.inv[k] <= 0) delete S.inv[k]; }
function toast(t){ const d = document.createElement('div'); d.textContent = t; $('toast').appendChild(d); setTimeout(() => d.remove(), 2600); while ($('toast').children.length > 4) $('toast').firstChild.remove(); }
function near(type, dist){ return STRUCTS.find(s => s.type === type && Math.hypot(s.x - S.x, s.z - S.z) < dist); }

// ---------- 입력 ----------
const key = {};
let yaw = Math.PI, pitch = -.16, locked = false, swing = 0, swingCd = 0, running = false, aiming = false, playing = false, dead = false;
const input = { mx: 0, mz: 0 };
addEventListener('keydown', e => {
  if (!playing) return; key[e.code] = true;
  if (e.code === 'Tab'){ e.preventDefault(); toggleBag(); }
  if (e.code === 'KeyE') BM.on ? BM.confirm() : useAction();
  if (e.code === 'KeyR' && BM.on) BM.rotate();
  if (e.code === 'Escape'){ if (BM.on) BM.cancel(); else if (actOpen) closeAct(); else if ($('net').classList.contains('on')) $('net').classList.remove('on'); }
  if (/^Digit[1-6]$/.test(e.code)) pick(HOT[+e.code.slice(5) - 1]);
});
addEventListener('keyup', e => { key[e.code] = false; });
renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
renderer.domElement.addEventListener('mousedown', e => {
  if (!playing || MOBILE) return;
  if (!locked){ renderer.domElement.requestPointerLock && renderer.domElement.requestPointerLock(); return; }
  if (e.button === 2){ aiming = true; return; }
  if (e.button === 0){ if (BM.on) BM.confirm(); else attack(); }
});
addEventListener('mouseup', e => { if (e.button === 2) aiming = false; });
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === renderer.domElement; });
addEventListener('mousemove', e => { if (!locked) return; const k = aiming ? .55 : 1; yaw -= e.movementX * .0026 * k; pitch = Math.max(-1.1, Math.min(.55, pitch - e.movementY * .0022 * k)); });
const touches = {};
renderer.domElement.addEventListener('touchstart', e => {
  for (const t of e.changedTouches){
    if (t.clientX < innerWidth * .45 && !Object.values(touches).some(v => v.kind === 'stick')){
      touches[t.identifier] = { kind: 'stick', x0: t.clientX, y0: t.clientY };
      const st = $('stick'); st.style.display = 'block'; st.style.left = (t.clientX - 60) + 'px'; st.style.top = (t.clientY - 60) + 'px'; $('lefttip').style.display = 'none';
    } else touches[t.identifier] = { kind: 'look', x: t.clientX, y: t.clientY };
  }
  e.preventDefault();
}, { passive: false });
renderer.domElement.addEventListener('touchmove', e => {
  for (const t of e.changedTouches){
    const o = touches[t.identifier]; if (!o) continue;
    if (o.kind === 'stick'){
      let dx = t.clientX - o.x0, dy = t.clientY - o.y0; const L = Math.hypot(dx, dy), Mx = 50;
      if (L > Mx){ dx *= Mx / L; dy *= Mx / L; }
      $('knob').style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; input.mx = dx / Mx; input.mz = dy / Mx;
    } else { const k = aiming ? .5 : 1; yaw -= (t.clientX - o.x) * .006 * k; pitch = Math.max(-1.1, Math.min(.55, pitch - (t.clientY - o.y) * .005 * k)); o.x = t.clientX; o.y = t.clientY; }
  }
  e.preventDefault();
}, { passive: false });
function endTouch(e){ for (const t of e.changedTouches){ const o = touches[t.identifier]; if (!o) continue; if (o.kind === 'stick'){ input.mx = input.mz = 0; $('stick').style.display = 'none'; $('knob').style.transform = ''; } delete touches[t.identifier]; } }
renderer.domElement.addEventListener('touchend', endTouch); renderer.domElement.addEventListener('touchcancel', endTouch);
function tap(id, fn){ const el = $(id); if (!el) return; el.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); fn(); }, { passive: false }); el.addEventListener('click', fn); }
let jumpQ = false;
tap('tJump', () => { jumpQ = true; });
tap('tAtk', () => BM.on ? BM.confirm() : attack());
tap('tUse', () => BM.on ? BM.rotate() : useAction());
tap('tRun', () => { running = !running; $('tRun').classList.toggle('on', running); });
tap('tAim', () => { aiming = !aiming; $('tAim').classList.toggle('on', aiming); });
tap('bmOk', () => BM.confirm()); tap('bmRot', () => BM.rotate()); tap('bmNo', () => BM.cancel());

// ---------- 행동 ----------
function forward(){ return { x: Math.sin(S.ry), z: Math.cos(S.ry) }; }
function nearestNode(maxD, filter){ let best = null, bd = maxD; for (const n of NODES){ if (n.dead || (filter && !filter(n))) continue; const dx = n.x - S.x, dz = n.z - S.z; if (Math.abs(dx) > maxD + 3 || Math.abs(dz) > maxD + 3) continue; const d = Math.hypot(dx, dz) - KIND[n.type].r * n.s; if (d < bd){ bd = d; best = n; } } return best; }
// 조준 방향: 조준 중이거나 활을 들었으면 화면(카메라) 쪽, 아니면 몸이 보는 쪽
function aimDir(){
  const useAim = aiming || S.equip === 'bow';
  const r = useAim ? yaw + Math.PI : S.ry;
  return { x: Math.sin(r), z: Math.cos(r), r };
}
// 앞쪽 부채꼴(cone = cos) 안에서 가장 가까운 공룡
function nearestDino(maxD, dir, cone){
  let best = null, bd = 1e9;
  dir = dir || aimDir(); cone = cone == null ? .3 : cone;
  for (const d of DINOS){
    if (d.dead) continue;
    const D = DINO[d.kind], dx = d.x - S.x, dz = d.z - S.z, L = Math.hypot(dx, dz) || .001;
    const dist = L - D.rad;
    if (dist > maxD) continue;
    if ((dx * dir.x + dz * dir.z) / L < cone) continue;
    if (dist < bd){ bd = dist; best = d; }
  }
  return best;
}
function giveOne(type){                 // 한 번 칠 때 들어오는 것 (돌·나무는 한 개, 야자수는 열매도)
  const g = KIND[type].give;
  if (typeof g === 'string') add(g, 1); else add(g[0][0], 1);
}
// 공룡이 발을 딛고 있는 높이 (나는 공룡만 모형 위치를 따른다)
function dinoY(d){ return DINO[d.kind].fly ? d.m.position.y : heightAt(d.x, d.z); }
// 조준 광선: 눈높이에서 화면이 보는 쪽(카메라가 흔들려도 흔들리지 않게 yaw·pitch 로 계산)
function aimRay(){
  const r = yaw + Math.PI, p = Math.max(-.55, Math.min(.5, pitch + .19));
  return { ox: S.x, oy: S.y + 1.5, oz: S.z, dx: Math.sin(r) * Math.cos(p), dy: Math.sin(p), dz: Math.cos(r) * Math.cos(p) };
}
// 조준 광선 위에 있는 사냥감: 화살이 그쪽을 노린다
function pickAimTarget(maxD){
  const R2 = aimRay();
  let best = null, bt = 1e9;
  for (const d of DINOS){
    if (d.dead) continue;
    const D = DINO[d.kind], rx = d.x - R2.ox, ry2 = dinoY(d) + D.rad * (D.fly ? .15 : .9) - R2.oy, rz = d.z - R2.oz;
    const t = rx * R2.dx + ry2 * R2.dy + rz * R2.dz;
    if (t < 2 || t > maxD) continue;
    const px = rx - R2.dx * t, py = ry2 - R2.dy * t, pz = rz - R2.dz * t;
    if (Math.hypot(px, py, pz) < D.rad * 1.15 + .5 && t < bt){ bt = t; best = d; }
  }
  return best;
}
// 화면에 잠깐 떠오르는 글씨 (피해량·획득)
const floats = [];
function floatText(x, y, z, text, cls){
  const box = $('floats'); if (!box) return;
  const el = document.createElement('div'); el.className = 'ft' + (cls ? ' ' + cls : ''); el.textContent = text;
  box.appendChild(el); floats.push({ el, x, y, z, t: 1 });
}
function attack(){
  if (!playing || swingCd > 0 || dead) return;
  const W = WEAPON[S.equip] || WEAPON.hand;
  if (W.kind === 'heal'){ useBandage(); return; }
  if (S.sta < W.sta){ toast('기력이 없어요. 잠깐 쉬세요'); SND('ui'); return; }
  if (W.kind === 'ranged'){ shootArrow(); return; }
  swing = .001; swingCd = W.cd; S.sta -= W.sta;
  if (aiming) S.ry = yaw + Math.PI;   // 조준 중이면 화면 방향으로 친다
  SND('swing', { heavy: W.kind === 'slash' });
  setTimeout(() => {
    const dir = aimDir(), d = nearestDino(W.reach, dir, aiming ? .72 : .42);
    if (d){ hitDino(d, W.dmg, { dir, knock: W.knock || .4 }); return; }
    const n = nearestNode(W.reach, n => KIND[n.type].big);
    if (n){
      let hit = W.gather || 4;
      if (KIND[n.type].hard && !W.gather) hit = 1;      // 현무암은 도끼라야 깨진다
      n.hp -= hit; giveOne(n.type); n.shake = .25; S.gathered++;
      SND(n.type === 'rock' || n.type === 'basalt' ? 'hitstone' : W.kind === 'slash' ? 'hitwood' : 'chop');
      floatText(n.x, n.y + 2.2, n.z, '+' + 1, 'gain');
      if (n.hp <= 0) killNode(n, true);
    }
  }, 150);
}
// 활: 화살을 실제로 날린다 (중력·비행 거리·부위 판정)
const ARROWS = [];
const arrowGeo = M.merge([[new T.CylinderGeometry(.016, .016, .62, 5), 0x8a6136], [new T.ConeGeometry(.038, .12, 5).translate(0, .37, 0), 0x9a9488],
  [new T.PlaneGeometry(.1, .16).translate(0, -.3, 0), 0xd8d0b8]]);
function shootArrow(){
  if (!S.inv.arrow){ toast('화살이 없어요. 가방 > 사냥에서 만들어요'); SND('ui'); return; }
  const W = WEAPON.bow;
  add('arrow', -1); swing = .001; swingCd = W.cd; S.sta -= W.sta;
  if (aiming) S.ry = yaw + Math.PI;
  const dir = aimDir(), mx = S.x + dir.x * .8, my = S.y + 1.45, mz = S.z + dir.z * .8;
  // 조준선 안의 사냥감을 향해 쏜다 (없으면 화면이 보는 쪽으로)
  const tgt = pickAimTarget(48);
  let vx, vy, vz;
  if (tgt){
    const D = DINO[tgt.kind], ty = dinoY(tgt) + D.rad * 1.05;
    const dx = tgt.x - mx, dy = ty - my, dz = tgt.z - mz;
    const d = Math.hypot(dx, dy, dz) || .01, t = d / ARROW_SP;
    vx = dx / t; vz = dz / t; vy = dy / t + .5 * ARROW_G * t;
  } else {
    // 조준점이 보는 쪽으로 쏜다
    const R2 = aimRay();
    vx = R2.dx * ARROW_SP; vz = R2.dz * ARROW_SP; vy = R2.dy * ARROW_SP + 2.0;
  }
  const m = new T.Mesh(arrowGeo, M.mat.v); m.castShadow = true; scene.add(m);
  ARROWS.push({ m, x: mx, y: my, z: mz, vx, vy, vz, life: 4 });
  SND('bow');
  renderHot();
  if (!S.inv.arrow) toast('마지막 화살을 쐈어요');
}
const ARROW_SP = 42, ARROW_G = 4.2;
function stepArrows(dt){
  for (let i = ARROWS.length - 1; i >= 0; i--){
    const a = ARROWS[i];
    const px = a.x, py = a.y, pz = a.z;
    a.vy -= ARROW_G * dt; a.x += a.vx * dt; a.y += a.vy * dt; a.z += a.vz * dt; a.life -= dt;
    // 지난 프레임 자리 → 지금 자리 선분이 공룡 몸통을 지나갔는지 (빠른 화살도 놓치지 않게)
    let hit = null, hd = 1e9;
    for (const d of DINOS){
      if (d.dead) continue;
      const D = DINO[d.kind], cx = d.x, cy = dinoY(d) + D.rad * (D.fly ? .15 : .95), cz = d.z;
      const sx = a.x - px, sy = a.y - py, sz = a.z - pz, L2 = sx * sx + sy * sy + sz * sz || 1e-6;
      let t = ((cx - px) * sx + (cy - py) * sy + (cz - pz) * sz) / L2; t = Math.max(0, Math.min(1, t));
      const qx = px + sx * t - cx, qy = py + sy * t - cy, qz = pz + sz * t - cz;
      const dd = Math.hypot(qx, qz), vr = D.rad * .95;
      if (dd < vr + .3 && Math.abs(qy) < D.rad * 1.4 + .6){ const s2 = dd + Math.abs(qy); if (s2 < hd){ hd = s2; hit = d; } }
    }
    if (hit){
      const D = DINO[hit.kind], bodyH = D.rad * 2.1;
      const crit = a.y > dinoY(hit) + bodyH * .72;      // 머리·약점
      hitDino(hit, crit ? Math.round(WEAPON.bow.dmg * 1.6) : WEAPON.bow.dmg, { dir: { x: a.vx / ARROW_SP, z: a.vz / ARROW_SP }, knock: .5 });
      if (crit) floatText(hit.x, dinoY(hit) + bodyH + .6, hit.z, '약점!', 'crit');
      SND('arrowHit'); scene.remove(a.m); ARROWS.splice(i, 1); continue;
    }
    // 땅·물에 꽂히면 잠깐 서 있다 사라진다
    if (a.y <= heightAt(a.x, a.z) + .05 || a.life <= 0 || Math.hypot(a.x, a.z) > R + 40){
      if (a.life > 0){ a.y = heightAt(a.x, a.z) + .05; a.life = Math.min(a.life, .6); a.vx = a.vy = a.vz = 0; }
      if (a.life <= 0){ scene.remove(a.m); ARROWS.splice(i, 1); continue; }
    }
    a.m.position.set(a.x, a.y, a.z);
    if (a.vx || a.vy || a.vz){ _v.set(a.vx, a.vy, a.vz).normalize(); a.m.quaternion.setFromUnitVectors(_y, _v); }
  }
}
function killNode(n, give){
  const g = KIND[n.type].give;
  if (give && !KIND[n.type].big) g.forEach(([k, c]) => add(k, c));
  if (give && KIND[n.type].big){ if (typeof g === 'string') add(g, 2); else g.forEach(([k, c]) => add(k, c)); }
  n.dead = true; n.until = performance.now() + 180000; setNode(n, false);
  if (KIND[n.type].big) toast(KIND[n.type].name + '을(를) 다 캤어요');
}
// ---------- 시설 상호작용 (0.4: 시설에 다가가 ✋/E 를 누르면 할 수 있는 일이 뜬다) ----------
// 한 가지뿐이면 바로 하고, 여럿이면 고르는 창을 연다.
const FACILITY = {
  fire: { name: '모닥불', e: '🏕️', dist: 3, acts: s => [
    { t: '고기 굽기 (1개)', d: '생고기 1 → 구운 고기 1 · 배고픔 +35', ok: S.inv.meat > 0, run(){ cookMeat(1); } },
    { t: '고기 한 번에 굽기', d: '생고기 최대 3개 → 구운 고기', ok: S.inv.meat >= 2, run(){ cookMeat(Math.min(3, S.inv.meat)); } },
    { t: '장작 넣기', d: '나무 1 → 불이 더 밝고 오래 타요', ok: S.inv.wood > 0, run(){ add('wood', -1); s.fuel = (s.fuel || 0) + 90; sndFuel(s); toast('🔥 장작을 넣었어요'); } },
    { t: '쉬기 — 아침까지', d: '해가 지면 다음 날 아침에 깨어나요 (체력·기력 회복)', ok: true, run(){ rest('모닥불'); } }
  ] },
  kiln: { name: '석조 가마', e: '🏺', dist: 3.4, acts: () => [
    { t: '고기 3개 굽기', d: '생고기 최대 3개를 한 번에 구워요', ok: S.inv.meat > 0, run(){ cookMeat(Math.min(3, S.inv.meat)); } },
    { t: '숯 만들기', d: '나무 2 → 숯 1 (대장간 제련에 써요)', ok: S.inv.wood >= 2, run(){ add('wood', -2); add('coal', 1); SND('fireCrackle'); toast('⚫ 숯을 만들었어요'); renderHot(); } }
  ] },
  forge: { name: '대장간', e: '⚒️', dist: 3.8, acts: () => [
    { t: '제련 — 금속 만들기', d: '숯 1 + 돌 3 → 금속 조각 1', ok: S.inv.coal >= 1 && S.inv.stone >= 3, run(){ add('coal', -1); add('stone', -3); add('metal', 1); SND('hitmetal'); toast('🔩 돌에서 금속을 제련했어요'); renderHot(); } },
    { t: '뿔 도끼 만들기', d: '뿔 1 + 나무 3 + 돌 2', ok: has({ horn: 1, wood: 3, stone: 2 }), run(){ craft(RECIPES.find(r => r.out === 'axe2')); } },
    { t: '뼈 창 만들기', d: '이빨 2 + 뼈 2 + 나무 3 + 풀줄기 2', ok: has({ tooth: 2, bone: 2, wood: 3, fiber: 2 }), run(){ craft(RECIPES.find(r => r.out === 'spear2')); } },
    { t: '강철 도끼 만들기', d: '금속 2 + 나무 3', ok: has({ metal: 2, wood: 3 }), run(){ craft(RECIPES.find(r => r.out === 'axe3')); } },
    { t: '만들기 펼쳐 보기', d: '가방 > 만들기', ok: true, run(){ toggleBag(true); bagTab = 'make'; renderBag(); } }
  ] },
  bench: { name: '원시 작업대', e: '🔨', dist: 3, acts: () => [
    { t: '나무 2 → 풀줄기 1', d: '나무를 찢어 풀줄기를 뽑아요', ok: S.inv.wood >= 2, run(){ add('wood', -2); add('fiber', 1); SND('gather'); toast('🔨 나무 2 → 풀줄기 1'); renderHot(); } },
    { t: '가죽 1 → 풀줄기 2', d: '가죽을 잘라 끈을 만들어요', ok: S.inv.hide >= 1, run(){ add('hide', -1); add('fiber', 2); SND('gather'); toast('🔨 가죽 1 → 풀줄기 2'); renderHot(); } },
    { t: '뼈 2 → 이빨 1', d: '굵은 뼈를 갈아 이빨 도구를 만들어요', ok: S.inv.bone >= 2, run(){ add('bone', -2); add('tooth', 1); SND('hitstone'); toast('🔨 뼈 2 → 이빨 1'); renderHot(); } }
  ] },
  altar: { name: '석조 제단', e: '🕯️', dist: 3, acts: () => [
    { t: '이빨 바치기', d: '이빨 1 → 체력·기력·배 회복 + 축복 90초', ok: S.inv.tooth >= 1, run(){ add('tooth', -1); S.hp = 100; S.sta = 100; S.food = Math.min(100, S.food + 40); S.bless = 90; SND('heal'); toast('🕯️ 이빨을 바쳤어요. 잠시 공룡이 다가오지 않아요'); } },
    { t: '뼈 바치기', d: '뼈 3 → 축복 60초 연장 + 체력 회복', ok: S.inv.bone >= 3, run(){ add('bone', -3); S.hp = Math.min(100, S.hp + 40); S.bless = Math.max(S.bless, 0) + 60; SND('heal'); toast('🕯️ 뼈를 바쳤어요. 축복이 이어져요'); } },
    { t: '쉬기', d: '제단 앞에서 쉬어 아침을 맞아요', ok: true, run(){ rest('제단'); } }
  ] },
  rack: { name: '건조대', e: '🦴', dist: 3, acts: () => [
    { t: '육포 만들기', d: '생고기 1 → 육포 1 (배고픔 +25, 탈 없음)', ok: S.inv.meat >= 1, run(){ add('meat', -1); add('jerky', 1); toast('🥓 육포를 만들었어요'); renderHot(); } },
    { t: '여러 개 말리기', d: '생고기 최대 3개 → 육포', ok: S.inv.meat >= 2, run(){ const n = Math.min(3, S.inv.meat); add('meat', -n); add('jerky', n); toast('🥓 생고기 ' + n + '개를 육포로 말렸어요'); renderHot(); } }
  ] },
  fishrack: { name: '물고기 건조대', e: '🐟', dist: 3, acts: () => [
    { t: '생고기 2개 → 육포 2개', d: '한 번에 두 개를 말려요', ok: S.inv.meat >= 2, run(){ add('meat', -2); add('jerky', 2); toast('🐟 생고기 2개를 한 번에 육포로 말렸어요'); renderHot(); } }
  ] },
  well: { name: '우물', e: '🪣', dist: 3, acts: () => [
    { t: '물 마시기', d: '기력이 다 차고 체력 +5', ok: true, run(){ S.sta = 100; S.hp = Math.min(100, S.hp + 5); SND('drink'); toast('💧 시원한 물을 마셨어요'); } }
  ] },
  hut: { name: '짚 움막', e: '🛖', dist: 2.8, acts: () => [
    { t: '쉬기 — 아침까지', d: '체력 +45 · 기력 가득 · 배고픔 -12', ok: true, run(){ rest('움막'); } },
    { t: '깨어날 자리로 정하기', d: '쓰러졌을 때 이곳에서 깨어나요', ok: true, run(){ S.spawn = { x: S.x, z: S.z }; toast('🛖 이제 이 움막에서 깨어나요'); saveLocal(); } }
  ] },
  cabin: { name: '오두막', e: '🏠', dist: 4, acts: () => [
    { t: '쉬기 — 아침까지', d: '체력 +65 · 기력 가득 · 배고픔 -12', ok: true, run(){ rest('오두막', 65); } },
    { t: '깨어날 자리로 정하기', d: '쓰러졌을 때 이곳에서 깨어나요', ok: true, run(){ S.spawn = { x: S.x, z: S.z }; toast('🏠 이제 이곳에서 깨어나요'); saveLocal(); } }
  ] },
  tent: { name: '천막', e: '⛺', dist: 2.8, acts: () => [
    { t: '쉬기 — 아침까지', d: '체력 +40 · 기력 가득', ok: true, run(){ rest('천막', 40); } },
    { t: '깨어날 자리로 정하기', d: '쓰러졌을 때 이곳에서 깨어나요', ok: true, run(){ S.spawn = { x: S.x, z: S.z }; toast('⛺ 이제 이 천막에서 깨어나요'); saveLocal(); } }
  ] },
  tower: { name: '망루', e: '🗼', dist: 2.8, acts: s => [
    { t: S.climb ? '내려가기' : '올라가기', d: S.climb ? '땅으로 내려와요' : '공룡이 올라오지 못하는 자리', ok: true, run(){ climbTower(s); } }
  ] },
  raft: { name: '뗏목', e: '🛶', dist: 2.8, acts: () => [
    { t: S.raft ? '뗏목에서 내리기' : '뗏목 타기', d: '물 위를 빠르게 건너요', ok: true, run(){ toggleRaft(); } }
  ] }
};
function sndFuel(s){ SND('fireCrackle'); if (s.mesh && s.mesh.userData.flame) s.mesh.userData.flame.scale.setScalar(1.25); }
function cookMeat(n){
  n = Math.min(n, S.inv.meat || 0); if (!n){ toast('구울 생고기가 없어요'); return; }
  add('meat', -n); add('cooked', n); SND('fireCrackle');
  toast('🍖 고기 ' + n + '개를 구웠어요'); renderHot();
}
function toggleRaft(s){
  const r = s || S.raft || near('raft', 2.8);
  if (!r){ toast('뗏목이 없어요'); return; }
  if (S.raft){ S.raft = null; SND('splash'); toast('🛶 뗏목에서 내렸어요'); }
  else { S.raft = r; S.x = r.x; S.z = r.z; S.y = Math.max(.12, heightAt(S.x, S.z)); SND('splash'); toast('🛶 뗏목에 올랐어요. 물 위를 빠르게 건너요'); }
  renderHot();
}
function climbTower(s){
  const tw = s || S.climb || near('tower', 2.8);
  if (!tw){ toast('망루가 없어요'); return; }
  if (S.climb){ S.climb = null; S.x = tw.x + 2.4; S.z = tw.z; toast('🪜 내려왔어요'); }
  else { S.climb = tw; S.x = tw.x; S.z = tw.z; S.y = tw.y + TOWER_H; toast('🗼 망루에 올라왔어요. 공룡이 못 올라와요'); }
}
// 시설에서 쉬기: 밤이면 아침까지, 아니면 잠깐 눈을 붙인다
function rest(where, heal){
  if (dead) return;
  const t0 = S.time;
  let t1 = t0 < .28 ? .28 : 1.28;
  S.day += Math.floor(t1); S.time = t1 % 1;
  S.hp = Math.min(100, S.hp + (heal || 45)); S.sta = 100; S.food = Math.max(0, S.food - 12); S.bleed = 0;
  if (where === '움막' || where === '오두막') S.spawn = { x: S.x, z: S.z };
  SND('heal'); toast('😴 ' + (where || '쉼') + '에서 푹 쉬었어요. ' + S.day + '일차 아침'); saveLocal();
}
function facilityAt(){
  let best = null, bd = 1e9;
  for (const s of STRUCTS){
    const F = FACILITY[s.type]; if (!F) continue;
    const d = Math.hypot(s.x - S.x, s.z - S.z);
    if (d < (F.dist || 3) && d < bd){ bd = d; best = s; }
  }
  return best;
}
function openAct(s){
  const F = FACILITY[s.type]; if (!F) return;
  const acts = F.acts(s).filter(a => a.ok !== false);
  if (acts.length <= 1){ if (acts[0]) acts[0].run(); renderBag(); return; }
  actStruct = s; actOpen = true;
  renderAct(s, acts); $('act').classList.add('on');
  if (document.exitPointerLock) document.exitPointerLock();
  SND('ui');
}
function closeAct(){ actOpen = false; $('act').classList.remove('on'); }
let actOpen = false, actStruct = null;
$('actClose').onclick = () => closeAct();
function renderAct(s, acts){
  const F = FACILITY[s.type];
  if (!acts) acts = F.acts(s).filter(a => a.ok !== false);
  $('actTitle').textContent = F.e + ' ' + F.name;
  $('actBody').innerHTML = acts.map((a, i) =>
    '<button class="actrow" data-i="' + i + '"' + (a.ok === false ? ' disabled' : '') + '><b>' + a.t + '</b><small>' + (a.d || '') + '</small></button>').join('')
    || '<div class="actrow" style="opacity:.6">지금 할 수 있는 일이 없어요</div>';
  $('actBody').querySelectorAll('[data-i]').forEach(b => b.onclick = () => { const a = acts[+b.dataset.i]; closeAct(); a.run(); renderHot(); });
}
function useAction(){
  if (!playing || dead) return;
  if (S.climb){ climbTower(S.climb); return; }
  if (S.raft){ toggleRaft(S.raft); return; }
  const fac = facilityAt();
  if (fac){ openAct(fac); return; }
  const n = nearestNode(1.8, n => !KIND[n.type].big);
  if (n){ killNode(n, true); KIND[n.type].give.forEach(([k, c]) => toast('+' + c + ' ' + ITEM[k][1])); SND('gather'); return; }
  if (S.equip === 'bandage'){ useBandage(); return; }
  if (S.food < 95){ const k = ['cooked', 'jerky', 'coconut', 'berry'].find(k => S.inv[k]); if (k){ eat(k); return; } }
  SND('ui');
}
function eat(k){
  if (!S.inv[k]) return; add(k, -1); S.food = Math.min(100, S.food + FOOD[k]);
  SND('eat');
  if (k === 'meat' && Math.random() < .35){ hurtPlayer(8, '🤢 날고기라 배가 아파요'); } else toast('냠! 배고픔 +' + FOOD[k]);
  if ($('bag').classList.contains('on')) renderBag();
}
function useBandage(){ if (!S.inv.bandage) return; add('bandage', -1); S.hp = Math.min(100, S.hp + 30); S.bleed = 0; SND('heal'); toast('🩹 체력 +30 · 출혈이 멈췄어요'); if (!S.inv.bandage) pick('hand'); renderHot(); }
function slotItem(k){                     // 손에 드는 것: 더 좋은 장비가 있으면 그것부터
  if (k === 'axe') return S.inv.axe3 ? 'axe3' : S.inv.axe2 ? 'axe2' : 'axe';
  if (k === 'spear') return S.inv.spear2 ? 'spear2' : 'spear';
  return k;
}
function pick(k){
  if (k !== 'hand') k = slotItem(k);
  if (k !== 'hand' && !S.inv[k]){ toast(ITEM[k][1] + '이(가) 없어요. 가방에서 만들어요'); return; }
  S.equip = k; M.setTool(player, k); renderHot(); SND('ui');
  const W = WEAPON[k] || WEAPON.hand;
  $('tAtk').innerHTML = (k === 'hand' ? '✊' : ITEM[k][0]) + '<small>' + (W.kind === 'ranged' ? '쏘기' : W.kind === 'heal' ? '쓰기' : '치기') + '</small>';
}
// 공룡을 때렸을 때: 성향에 따라 반응이 달라지고, 체력이 다하면 드롭을 남긴다
function hitDino(d, dmg, opt){
  if (d.dead) return;
  opt = opt || {};
  const D = DINO[d.kind];
  d.hp -= dmg; d.hurt = .3; d.stagger = Math.min(.5, .16 + dmg * .004);
  if (opt.knock){ d.kx = (d.kx || 0) + (opt.dir ? opt.dir.x : 0) * opt.knock; d.kz = (d.kz || 0) + (opt.dir ? opt.dir.z : 0) * opt.knock; }
  SND('dinoHurt', { pitch: D.pitch });
  floatText(d.x, dinoY(d) + D.rad * 2.1 + .4, d.z, '-' + dmg, 'hit');
  const mood = D.night ? 'angry' : D.mood;     // 야행성은 지금이 밤일 때만 사납다 (nightMood 는 step 에서 따로)
  if (d.nightMood === 'calm' || (D.mood === 'calm' && !D.night)){ d.state = 'leave'; d.t = 4; }
  else if (D.mood === 'shy'){ d.state = 'flee'; d.t = 8; }
  else { d.state = 'chase'; d.t = 15; d.roared = false; }
  // 무리 사냥꾼: 옆에 있던 같은 종이 함께 달려든다
  if (D.herd && (D.mood === 'angry')){
    for (const o of DINOS){ if (o !== d && !o.dead && o.kind === d.kind && Math.hypot(o.x - d.x, o.z - d.z) < 22){ o.state = 'chase'; o.t = 10; } }
  }
  if (d.hp <= 0){ killDino(d); return; }
}
function killDino(d){
  const D = DINO[d.kind];
  d.dead = true; d.respawn = performance.now() + 150000; d.m.rotation.z = Math.PI / 2; d.state = 'wander';
  S.kills++; SND('dinoDie', { pitch: D.pitch });
  D.drop.forEach(([k, c]) => add(k, c));
  const txt = D.drop.map(([k, c]) => ITEM[k][0] + c).join(' ');
  toast(D.name + ' 사냥 성공! ' + txt); floatText(d.x, dinoY(d) + D.rad * 2.2, d.z, txt, 'gain');
  if (!S.seen[d.kind]) S.seen[d.kind] = 1;
  setTimeout(() => { d.m.visible = false; }, 5000);
  renderHot(); saveLocal();
}
// 플레이어가 다쳤을 때 (출혈·화면 번썭·소리)
function hurtPlayer(n, msg){
  if (dead || n <= 0) return;
  S.hp -= n; S.bleed = Math.min(24, S.bleed + n * .22); S.hurtFlash = .45;
  SND('hurt'); floatText(S.x, S.y + 2.3, S.z, '-' + Math.round(n), 'hurt');
  if (msg) toast(msg);
}

// ---------- 짓기 ----------
const BM = {
  on: false, type: null, rot: 0, ghost: null, ok: false,
  start(type){
    if (!has(BUILD[type].need)){ toast('재료가 모자라요'); return; }
    this.on = true; this.type = type; this.rot = S.ry;
    const g = buildObj({ type, len: 4, w: 6, d: 5 }, true);
    this.ghost = g; scene.add(g); document.body.classList.add('building'); toggleBag(false);
    toast(MOBILE ? '✓ 놓기 · ⟳ 돌리기 · ✕ 그만' : '클릭/E 놓기 · R 돌리기 · Esc 그만');
  },
  where(){ const f = forward(), d = this.type === 'cabin' ? 6 : this.type === 'hut' ? 5 : this.type === 'fence' ? 3 : 2.8; return { x: S.x + f.x * d, z: S.z + f.z * d }; },
  update(){
    if (!this.on) return;
    const p = this.where(), h = heightAt(p.x, p.z); this.ghost.position.set(p.x, h, p.z); this.ghost.rotation.y = this.rot;
    const B = BUILD[this.type];
    const flat = Math.abs(heightAt(p.x + 1.5, p.z) - h) + Math.abs(heightAt(p.x, p.z + 1.5) - h) < (this.type === 'cabin' ? 1.2 : 2);
    const r = this.type === 'cabin' ? 4 : this.type === 'hut' ? 3 : this.type === 'forge' ? 2.2 : 1.2;
    const blocked = NODES.some(n => !n.dead && KIND[n.type].big && Math.hypot(n.x - p.x, n.z - p.z) < r + .6) || STRUCTS.some(s => !s.deco && s.type !== 'field' && s.type !== 'seat' && Math.hypot(s.x - p.x, s.z - p.z) < r + (s.type === 'cabin' ? 4 : s.type === 'hut' ? 3 : .8) && !(this.type === 'fence' && s.type === 'fence'));
    // 뗏목은 물 위에만, 나머지는 땅 위에만
    this.ok = B.water ? (!blocked && h < .45) : (flat && !blocked && h > .8);
    this.ghost.traverse ? this.ghost.traverse(o => { if (o.material && o.material.color) o.material.color.setHex(this.ok ? 0x7bd88f : 0xff6b6b); }) : this.ghost.material.color.setHex(this.ok ? 0x7bd88f : 0xff6b6b);
  },
  rotate(){ this.rot += Math.PI / 4; },
  confirm(){
    if (!this.on) return; if (!this.ok){ toast('여기에는 지을 수 없어요 (나무·건물과 겹치거나 비탈)'); return; }
    const b = BUILD[this.type]; if (!has(b.need)){ toast('재료가 모자라요'); this.cancel(); return; }
    for (const k in b.need) add(k, -b.need[k]);
    const p = this.where(), s = { type: this.type, x: +p.x.toFixed(2), z: +p.z.toFixed(2), rot: +this.rot.toFixed(3) };
    if (this.type === 'cabin'){ s.w = 6; s.d = 5; } if (this.type === 'fence') s.len = 4;
    S.placed.push(s); placeStruct(Object.assign({}, s));
    if (this.type === 'tent' || this.type === 'cabin' || this.type === 'hut') S.spawn = { x: s.x, z: s.z };
    toast(b.e + ' ' + b.name + '을(를) 지었어요'); saveLocal();
    if (this.type === 'fence' && has(b.need)) return;   // 울타리는 이어서 놓기
    this.cancel();
  },
  cancel(){ if (this.ghost) scene.remove(this.ghost); this.ghost = null; this.on = false; document.body.classList.remove('building'); }
};

// ---------- 가방 ----------
function toggleBag(force){ const b = $('bag'); const on = force == null ? !b.classList.contains('on') : force; b.classList.toggle('on', on); if (on){ renderBag(); if (document.exitPointerLock) document.exitPointerLock(); SND('ui'); } else if (actOpen) closeAct(); }
$('bagBtn').onclick = () => toggleBag(); $('bagClose').onclick = () => toggleBag(false);
let bagTab = 'make', bagCat = 'all';
const CAT_NAME = { all: '전체', tool: '도구', hunt: '사냥', cook: '회복' };
const BUILD_GROUP = { '구조·안전': ['fence', 'tower', 'cabin', 'hut', 'tent'], '제작·생산': ['bench', 'forge', 'kiln', 'rack', 'fishrack', 'well'], '불·의식·이동': ['fire', 'altar', 'raft'] };
function needTxt(need){
  return Object.keys(need).map(k => {
    const have = S.inv[k] || 0;
    return '<span class="' + (have >= need[k] ? 'nok' : 'nno') + '">' + ITEM[k][1] + ' ' + have + '/' + need[k] + '</span>';
  }).join(' · ');
}
function renderBag(){
  const inv = Object.keys(S.inv).filter(k => S.inv[k] > 0 && ITEM[k]);
  let h = '<div class="btabs">' + [['make', '🔨 만들기'], ['build', '🏗️ 짓기'], ['eat', '🍖 먹기'], ['guide', '📖 도감']]
    .map(([k, t]) => '<button data-tab="' + k + '" class="' + (bagTab === k ? 'on' : '') + '">' + t + '</button>').join('') + '</div>';
  h += '<div class="inv">' + (inv.length ? inv.map(k => '<div class="it' + (k === S.equip ? ' eq' : '') + '"><b>' + ITEM[k][0] + '</b>' + ITEM[k][1] + ' <i>' + S.inv[k] + '</i></div>').join('')
    : '<div class="it" style="grid-column:1/-1">아직 없어요. 나뭇가지·돌멩이부터 주워 보세요</div>') + '</div>';
  if (bagTab === 'make'){
    h += '<div class="chips">' + Object.keys(CAT_NAME).map(c => '<button data-cat="' + c + '" class="chipbtn' + (bagCat === c ? ' on' : '') + '">' + CAT_NAME[c] + '</button>').join('') + '</div>';
    h += RECIPES.filter(r => bagCat === 'all' || (r.cat || 'tool') === bagCat).map(r => {
      const i = RECIPES.indexOf(r), okNear = !r.near || near(r.near, 3.8), can = has(r.need) && okNear;
      return '<div class="recipe" style="' + (okNear ? '' : 'opacity:.55') + '"><span class="e">' + ITEM[r.out][0] + '</span><span class="t"><b>' + ITEM[r.out][1] + (r.n ? ' ×' + r.n : '') + '</b><small>' + needTxt(r.need) + '<br>' + r.desc + (r.near && !okNear ? ' <b>(대장간 곁에서)</b>' : '') + '</small></span><button data-make="' + i + '"' + (can ? '' : ' disabled') + '>만들기</button></div>';
    }).join('');
  }
  if (bagTab === 'build') h += Object.keys(BUILD_GROUP).map(g =>
    '<h3 style="margin:12px 0 6px;font-size:13px">' + g + '</h3>' + BUILD_GROUP[g].filter(k => BUILD[k]).map(k => {
      const b = BUILD[k];
      if (typeof b !== 'object') return '';
      return '<div class="recipe"><span class="e">' + b.e + '</span><span class="t"><b>' + b.name + '</b><small>' + needTxt(b.need) + '<br>' + b.desc + '</small></span><button data-build="' + k + '"' + (has(b.need) ? '' : ' disabled') + '>짓기</button></div>';
    }).join('')).join('');
  if (bagTab === 'eat') h += ['cooked', 'jerky', 'coconut', 'berry', 'meat'].map(k => '<div class="recipe"><span class="e">' + ITEM[k][0] + '</span><span class="t"><b>' + ITEM[k][1] + '</b><small>배고픔 +' + FOOD[k] + (k === 'meat' ? ' · 배탈 날 수 있어요 (모닥불·가마에서 구워요)' : '') + '</small></span><button data-eat="' + k + '"' + (S.inv[k] ? '' : ' disabled') + '>먹기 (' + (S.inv[k] || 0) + ')</button></div>').join('');
  if (bagTab === 'guide'){
    const seen = Object.keys(DINO).filter(k => S.seen[k]).length;
    h += '<div style="font-size:12.5px;color:var(--sub);margin:2px 0 10px">이 섬에서 만난 공룡 ' + seen + ' / ' + Object.keys(DINO).length + '종 · 가까이 가면 저절로 기록돼요</div>';
    h += Object.keys(DINO).map(k => {
      const D = DINO[k], got = !!S.seen[k];
      return '<div class="guide"><div class="gh"><b>' + (got ? D.name : '? ? ?') + '</b>' +
        (got ? '<span class="mood ' + D.mood + '">' + MOOD[D.mood] + '</span>' : '') + '</div>' +
        (got ? '<div class="gs">체력 ' + D.hp + ' · ' + (D.fly ? '하늘을 날아요 · ' : '') + (D.night ? '밤에만 사나워요 · ' : '') + '드롭 ' + D.drop.map(([x, c]) => ITEM[x][1] + ' ' + c).join(', ') + '</div><div class="gd">' + D.guide + '</div>'
          : '<div class="gd">아직 만나지 못한 공룡이에요.</div>') + '</div>';
    }).join('');
  }
  $('bagBody').innerHTML = h;
  $('bagBody').querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { bagTab = b.dataset.tab; SND('ui'); renderBag(); });
  $('bagBody').querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { bagCat = b.dataset.cat; SND('ui'); renderBag(); });
  $('bagBody').querySelectorAll('[data-eat]').forEach(b => b.onclick = () => eat(b.dataset.eat));
  $('bagBody').querySelectorAll('[data-make]').forEach(b => b.onclick = () => craft(RECIPES[+b.dataset.make]));
  $('bagBody').querySelectorAll('[data-build]').forEach(b => b.onclick = () => BM.start(b.dataset.build));
}
function craft(r){
  if (!r || !has(r.need)) return;
  if (r.near && !near(r.near, 3.8)){ toast('대장간 곁에서만 만들 수 있어요'); return; }
  const n = r.n || 1;
  for (const k in r.need) add(k, -r.need[k]);
  add(r.out, n);
  SND('craft');
  toast(ITEM[r.out][0] + ' ' + ITEM[r.out][1] + (n > 1 ? ' ×' + n : '') + ' 완성!');
  if (r.out !== 'bandage' && r.out !== 'arrow') pick(r.out);
  renderBag(); renderHot(); saveLocal();
}
function renderHot(){
  $('hotbar').innerHTML = HOT.map((k, i) => {
    const it = k === 'hand' ? 'hand' : slotItem(k);
    const n = k === 'hand' ? '' : (S.inv[it] || 0);
    const on = S.equip === it || (it !== k && S.equip === k);
    const sub = k === 'hand' ? '맨손' : ITEM[it][1] + (k === 'bow' || k === 'bandage' ? ' ' + n : '');
    return '<button class="slot' + (on ? ' on' : '') + '" data-k="' + k + '"' + (k !== 'hand' && !n ? ' style="opacity:.4"' : '') + '><span class="k">' + (i + 1) + '</span>' + (k === 'hand' ? '✊' : ITEM[it][0]) + '<small>' + sub + '</small></button>';
  }).join('');
  $('hotbar').querySelectorAll('.slot').forEach(b => b.onclick = () => pick(b.dataset.k));
}
let promptText = '';
function showPrompt(){
  let t = ''; const U = MOBILE ? '✋' : 'E';
  if (BM.on) t = BUILD[BM.type].e + ' ' + BUILD[BM.type].name + (BM.ok ? ' 놓을 수 있어요' : ' — 여기는 안 돼요');
  else if (S.climb) t = U + ': 망루에서 내려가기';
  else if (S.raft) t = U + ': 뗏목에서 내리기';
  else {
    const fac = facilityAt();
    const dn = (aiming || S.equip === 'bow') ? (pickAimTarget(30) || nearestDino(20, aimDir(), .8)) : null;
    if (dn){
      const D = DINO[dn.kind];
      t = D.name + ' · 체력 ' + Math.max(0, Math.round(dn.hp / D.hp * 100)) + '% · ' + MOOD[D.mood] + ((S.equip === 'bow') ? ' · 활' : '');
    } else if (fac){
      const F = FACILITY[fac.type], acts = F.acts(fac).filter(a => a.ok !== false);
      t = U + ': ' + F.e + ' ' + F.name + (acts.length === 1 ? ' — ' + acts[0].t : acts.length ? ' — ' + acts.slice(0, 2).map(a => a.t).join(' · ') + (acts.length > 2 ? ' …' : '') : '');
    } else {
      const n = nearestNode(1.8, n => !KIND[n.type].big), big = nearestNode(REACH[S.equip] || 2, n => KIND[n.type].big);
      if (n) t = U + ': ' + KIND[n.type].name + ' ' + KIND[n.type].verb;
      else if (big) t = (MOBILE ? '치기' : '클릭') + ': ' + KIND[big.type].name + ' ' + KIND[big.type].verb + (GATHER[S.equip] ? '' : ' (돌도끼가 있으면 빨라요)');
    }
  }
  if (t !== promptText){ promptText = t; $('prompt').textContent = t; $('prompt').style.display = t ? 'block' : 'none'; }
}

// ---------- 저장 (0.4: v4 — 살아남은 기록까지) ----------
const SAVE_KEY = 'primal_save_v4', SAVE_OLD = 'primal_save';
function snapshot(){
  return { v: 4, ver: VERSION, savedAt: Date.now(), name: S.name || '',
    x: +S.x.toFixed(2), z: +S.z.toFixed(2), hp: Math.round(S.hp), food: Math.round(S.food), sta: Math.round(S.sta),
    equip: S.equip, day: S.day, time: +S.time.toFixed(4), placed: S.placed, spawn: S.spawn, inv: S.inv,
    kills: S.kills | 0, deaths: S.deaths | 0, gathered: S.gathered | 0, built: S.built | 0, seen: S.seen || {} };
}
function apply(d){
  if (!d || typeof d !== 'object') return false;
  if (d.v === 1){      // 0.1 저장 → 새 섬으로 옮기되 재료는 가져온다
    toast('🌴 예전 저장을 가져왔어요. 가진 재료는 그대로 가져와요');
    d = { v: 3, x: START.x, z: START.z, hp: d.hp, food: d.food, inv: d.inv, equip: d.equip, day: d.day, time: d.time, placed: [], spawn: null, savedAt: d.savedAt };
  }
  if (![2, 3, 4].includes(d.v | 0)) return false;
  Object.assign(S, {
    x: typeof d.x === 'number' ? d.x : START.x, z: typeof d.z === 'number' ? d.z : START.z,
    hp: typeof d.hp === 'number' ? Math.min(100, Math.max(0, d.hp)) : 100,
    food: typeof d.food === 'number' ? Math.min(100, Math.max(0, d.food)) : 100,
    sta: typeof d.sta === 'number' ? Math.min(100, Math.max(0, d.sta)) : 100,
    inv: d.inv || {}, day: d.day || 1, time: typeof d.time === 'number' ? d.time : .3,
    spawn: d.spawn || null, savedAt: d.savedAt || 0,
    kills: d.kills | 0, deaths: d.deaths | 0, gathered: d.gathered | 0, built: d.built | 0, seen: d.seen || {}, bleed: 0
  });
  for (let i = STRUCTS.length - 1; i >= 0; i--) if (!STRUCTS[i].fixed){ scene.remove(STRUCTS[i].mesh); (STRUCTS[i].cols || []).forEach(c => c.off = true); STRUCTS.splice(i, 1); }
  S.placed = (d.placed || []).filter(p => p && BUILD[p.type]);
  S.placed.forEach(p => placeStruct(Object.assign({}, p)));
  S.y = heightAt(S.x, S.z);
  pick(d.equip && (d.equip === 'hand' || S.inv[d.equip]) ? d.equip : 'hand');
  return true;
}
function saveLocal(){
  try { const s = snapshot(); S.savedAt = s.savedAt; localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch (e) {}
  if (NET.user) NET.saveCloud();
}
function loadLocal(){
  try { const v4 = localStorage.getItem(SAVE_KEY); if (v4) return JSON.parse(v4);
    const old = localStorage.getItem(SAVE_OLD); if (old) return JSON.parse(old); } catch (e) {}
  return null;
}
function ago(t){ if (!t) return '없음'; const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? s + '초 전' : s < 3600 ? Math.round(s / 60) + '분 전' : s < 86400 ? Math.round(s / 3600) + '시간 전' : Math.round(s / 86400) + '일 전'; }

// 서버(Firebase) 설정: index.html 의 FIREBASE_CONFIG 또는 앱의 ☁️ 창에서 붙여 넣은 설정
const FB_KEY = 'primal_fb', AUTOSYNC_KEY = 'primal_autosync';
function fbConfig(){
  const w = window.FIREBASE_CONFIG;
  if (w && w.apiKey) return w;
  try { const s = localStorage.getItem(FB_KEY); if (s){ const c = JSON.parse(s); if (c && c.apiKey) return c; } } catch (e) {}
  return null;
}
function autosyncOn(){ try { return localStorage.getItem(AUTOSYNC_KEY) !== '0'; } catch (e) { return true; } }
const NET = {
  user: null, db: null, others: {}, lastSend: 0, ready: false, status: 'local', cloudAt: 0, err: '',
  async init(){
    const cfg = fbConfig();
    if (!cfg) return false;
    if (this.ready) return true;
    const base = 'https://www.gstatic.com/firebasejs/10.12.2/';
    this.status = 'loading'; paintNet();
    const loadScript = src => new Promise((ok, no) => {
      const s = document.createElement('script'); let done = false;
      const t = setTimeout(() => { if (!done){ done = true; no(new Error('시간 초과')); } }, 9000);
      s.src = src;
      s.onload = () => { if (!done){ done = true; clearTimeout(t); ok(); } };
      s.onerror = () => { if (!done){ done = true; clearTimeout(t); no(new Error('내려받기 실패')); } };
      document.head.appendChild(s);
    });
    try {
      for (const f of ['firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-database-compat.js'])
        await loadScript(base + f);
      firebase.initializeApp(cfg);
      this.db = firebase.database(); this.ready = true; this.status = 'ready';
      firebase.auth().onAuthStateChanged(u => this.onUser(u));
      paintNet(); return true;
    } catch (e) {
      this.status = 'error'; this.err = String(e && e.message || e); paintNet();
      toast('☁️ 서버에 연결하지 못했어요 (' + this.err + '). 이 기기에 저장해요');
      return false;
    }
  },
  async login(){
    if (LOCAL.on && !fbConfig()){ openNet(); return; }
    if (window.Android){ toast('안드로이드 앱 안에서는 구글 로그인이 막혀 있어요. 크롬에서 웹 버전을 열어 로그인하세요'); return; }
    try {
      if (!(await this.init())){ toast('서버 설정이 없어 이 기기에만 저장해요'); openNet(); return; }
      const p = new firebase.auth.GoogleAuthProvider();
      p.setCustomParameters({ prompt: 'select_account' });
      await firebase.auth().signInWithPopup(p);
      toast('☁️ 로그인했어요. 이제 다른 기기에서도 이어서 해요');
    } catch (e) { toast('로그인하지 못했어요: ' + (e.code || e.message || e)); }
  },
  async logout(){
    try { if (this.user && this.user.local) LOCAL.ws.close(); else if (this.ready) await firebase.auth().signOut(); } catch (e) {}
    this.user = null; paintNet(); paintPlayers(); renderNet();
  },
  async onUser(u){
    this.user = u; paintNet(); paintPlayers(); renderNet();
    if (!u || u.local) return;
    S.name = (u.displayName || '탐험가').split(' ')[0];
    try {
      const snap = await this.db.ref('saves/' + u.uid).get();
      const cloud = snap.val();
      this.cloudAt = cloud && cloud.savedAt || 0;
      if (cloud && cloud.savedAt > (S.savedAt || 0)){ apply(cloud); toast('☁️ 다른 기기에서 하던 곳에서 이어서 해요'); }
      else if (autosyncOn()) this.saveCloud();
    } catch (e) { this.err = String(e.message || e); }
    this.joinRoom(); renderNet(); paintNet();
  },
  async saveCloud(){
    if (!this.user) return false;
    const s = snapshot();
    if (this.user.local){ LOCAL.send({ t: 'save', data: s }); this.cloudAt = s.savedAt; return true; }
    try { await this.db.ref('saves/' + this.user.uid).set(s); this.cloudAt = s.savedAt; SND('save'); return true; }
    catch (e) { this.err = String(e.message || e); toast('클라우드 저장에 실패했어요 (이 기기에는 저장됨)'); return false; }
  },
  async loadCloud(){
    if (!this.user){ toast('먼저 로그인해 주세요'); return; }
    if (this.user.local){ toast('실험 서버 저장은 접속할 때 자동으로 비교해요'); return; }
    try {
      const snap = await this.db.ref('saves/' + this.user.uid).get(), c = snap.val();
      if (!c){ toast('클라우드에 저장된 것이 없어요'); return; }
      if (!confirm('☁️ 클라우드 저장 (' + ago(c.savedAt) + ')을 불러올까요?\n지금 기기에 있는 저장은 덮어써요.')) return;
      apply(c); saveLocal(); toast('☁️ 클라우드 저장을 불러왔어요');
    } catch (e) { toast('불러오지 못했어요: ' + (e.message || e)); }
  },
  joinRoom(){
    const me = this.db.ref('rooms/main/players/' + this.user.uid);
    me.onDisconnect().remove();
    const list = this.db.ref('rooms/main/players');
    list.on('child_added', s => this.upsert(s.key, s.val()));
    list.on('child_changed', s => this.upsert(s.key, s.val()));
    list.on('child_removed', s => this.remove(s.key));
  },
  remove(id){ const o = this.others[id]; if (o){ scene.remove(o.m); o.label.remove(); delete this.others[id]; } paintPlayers(); },
  upsert(id, v){
    if (!this.user || id === this.user.uid || !v) return;
    let o = this.others[id];
    if (!o){ o = this.others[id] = { m: M.makeHuman(0xb0503f, 0x2a1d14), label: document.createElement('div') }; scene.add(o.m); o.label.className = 'label'; document.body.appendChild(o.label); }
    Object.assign(o, { tx: v.x, tz: v.z, ty: v.y, try: v.r, sp: v.s, eq: v.e, name: v.n || '친구', at: Date.now() });
    if (o.curEq !== v.e){ M.setTool(o.m, v.e); o.curEq = v.e; }
    if (o.x == null){ o.x = v.x; o.z = v.z; o.y = v.y; o.r = v.r; }
    o.label.textContent = o.name; paintPlayers();
  },
  send(speed){
    if (!this.user) return; const now = performance.now(); if (now - this.lastSend < 120) return; this.lastSend = now;
    if (this.user.local){ LOCAL.send({ t: 'pos', x: +S.x.toFixed(2), z: +S.z.toFixed(2), y: +S.y.toFixed(2), r: +S.ry.toFixed(2), s: +speed.toFixed(1), e: S.equip }); return; }
    this.db.ref('rooms/main/players/' + this.user.uid).set({ x: +S.x.toFixed(2), z: +S.z.toFixed(2), y: +S.y.toFixed(2), r: +S.ry.toFixed(2), s: +speed.toFixed(1), e: S.equip, n: S.name, t: firebase.database.ServerValue.TIMESTAMP }).catch(() => {});
  }
};
// 실험용: 내 컴퓨터에서 node server.js 로 연 경우 → 그 서버에 연결 (구글 대신 이름으로 들어가기)
const LOCAL = {
  on: false, ws: null, id: null,
  async detect(){
    // 내 컴퓨터에서 연 실험 서버일 때만 찔러 본다 (정적 호스팅에서는 404 소음이 나지 않게)
    const h = location.hostname;
    if (!/^https?:$/.test(location.protocol) || /github\.io$/.test(h)) return false;
    if (!(h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || /^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(h))) return false;
    try { const r = await fetch('/server', { cache: 'no-store' }); this.on = r.ok; } catch (e) { this.on = false; }
    return this.on;
  },
  login(){
    const name = (prompt('같은 섬에서 보일 이름 (저장도 이 이름으로 돼요)', localStorage.getItem('primal_name') || '') || '').trim();
    if (!name) return;
    try { localStorage.setItem('primal_name', name); } catch (e) {}
    const ws = this.ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', name }));
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.t === 'welcome'){
        this.id = m.id; S.name = name; NET.user = { uid: 'local-' + name, displayName: name, local: true }; paintNet(); paintPlayers();
        if (m.save && m.save.savedAt > (S.savedAt || 0)){ apply(m.save); toast('💾 서버에 저장된 곳에서 이어서 해요'); } else NET.saveCloud();
        toast('🌐 서버에 들어왔어요'); renderNet();
      } else if (m.t === 'pos') NET.upsert(m.id, m);
      else if (m.t === 'leave') NET.remove(m.id);
    };
    ws.onclose = () => { if (NET.user && NET.user.local){ NET.user = null; for (const id in NET.others) NET.remove(id); paintNet(); renderNet(); toast('서버 연결이 끊겼어요'); } };
  },
  send(obj){ if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj)); }
};
function statusText(){
  if (NET.user && NET.user.local) return '🌐 실험 서버에 접속했어요 — ' + S.name;
  if (NET.user) return '☁️ 구글 로그인됨 — ' + (NET.user.displayName || '') + ' · 클라우드 저장중';
  if (NET.status === 'loading') return '☁️ 서버에 연결하는 중… (이 기기에 저장 중)';
  if (NET.ready) return '☁️ 서버 연결됨 · 로그인 전 (지금은 이 기기에 저장)';
  if (fbConfig()) return '⚠️ 서버 설정은 있는데 연결되지 않았어요 (' + (NET.err || '오프라인') + ') — 이 기기에 저장 중';
  if (LOCAL.on) return '🌐 실험 서버가 켜져 있어요 (이름으로 들어가기)';
  return '💾 이 기기에만 저장 중 (로그인하면 클라우드에도)';
}
function paintNet(){
  const t = NET.user ? (NET.user.local ? '🌐 ' : '☁️ ') + (S.name || '나') : fbConfig() ? '☁️ 로그인' : '💾 로컬';
  $('netBtn').textContent = t;
  $('loginBtn').textContent = NET.user ? '☁️ ' + (NET.user.displayName || S.name || '') + ' 로그인됨' : (fbConfig() ? '☁️ 구글로 로그인 (저장·같이 하기)' : '💾 저장 · 서버 설정');
}
function paintPlayers(){ const n = Object.keys(NET.others).length; $('players').textContent = NET.user ? '🌐 같은 섬: ' + (n + 1) + '명' : ''; }
// ☁️ 저장·서버 창
function openNet(){ $('net').classList.add('on'); renderNet(); if (document.exitPointerLock) document.exitPointerLock(); }
function renderNet(){
  const body = $('netBody'); if (!body) return;
  const cfg = fbConfig();
  let h = '<div class="nstate">' + statusText() + '</div>';
  h += '<div class="ngrid"><div><small>이 기기 저장</small><b>' + ago(S.savedAt) + '</b></div>' +
       '<div><small>클라우드 저장</small><b>' + (NET.cloudAt ? ago(NET.cloudAt) : '—') + '</b></div>' +
       '<div><small>세운 것</small><b>' + S.placed.length + '개</b></div>' +
       '<div><small>사냥</small><b>' + S.kills + '마리</b></div></div>';
  h += '<div class="nbtns">';
  if (!NET.user) h += '<button data-n="login">☁️ 구글로 로그인</button>';
  else h += '<button data-n="logout">로그아웃</button>';
  h += '<button data-n="save">☁️ 지금 클라우드에 저장</button><button data-n="load">☁️ 클라우드에서 불러오기</button>';
  if (LOCAL.on) h += '<button data-n="local">🌐 실험 서버에 이름으로 들어가기</button>';
  h += '</div>';
  h += '<label class="ncheck"><input type="checkbox" id="autoSync"' + (autosyncOn() ? ' checked' : '') + '> 20초마다 자동으로 클라우드에 저장 (끄면 이 기기에만)</label>';
  h += '<h3>Firebase 설정</h3>';
  if (cfg) h += '<div class="nhint">연결됨: <b>' + (cfg.projectId || cfg.databaseURL || '설정됨') + '</b><br>설정을 바꿔려면 지우고 다시 붙여 넣으세요.</div><button class="nwide" data-n="fbdrop">설정 지우기</button>';
  else h += '<div class="nhint">Firebase 콘솔 > 프로젝트 설정 > 내 앱의 <b>firebaseConfig</b> 를 그대로 붙여 넣으면 구글 로그인과 클라우드 저장이 바로 켜져요. 비워 두면 이 기기에만 저장돼요.<br>필요한 항목: apiKey · authDomain · databaseURL · projectId · appId</div>' +
    '<textarea id="fbText" class="fbtext" placeholder=\'{\n  "apiKey": "...",\n  "authDomain": "...",\n  "databaseURL": "...",\n  "projectId": "...",\n  "appId": "..."\n}\'></textarea><button class="nwide" data-n="fbsave">설정 저장하고 새로 고치기</button>';
  h += '<div class="nhint" style="margin-top:10px">게임 진행은 20초마다·창을 닫을 때 자동 저장돼요. 저장 형식 v4.</div>';
  body.innerHTML = h;
  body.querySelectorAll('[data-n]').forEach(b => b.onclick = () => {
    const a = b.dataset.n; SND('ui');
    if (a === 'login') NET.login();
    if (a === 'logout') NET.logout();
    if (a === 'save') NET.saveCloud().then(ok => { renderNet(); if (ok !== false) toast('☁️ 클라우드에 저장했어요'); });
    if (a === 'load') NET.loadCloud().then(renderNet);
    if (a === 'local') LOCAL.login();
    if (a === 'fbdrop'){ try { localStorage.removeItem(FB_KEY); } catch (e) {} toast('서버 설정을 지웠어요'); setTimeout(() => location.reload(), 500); }
    if (a === 'fbsave'){
      const txt = ($('fbText') && $('fbText').value || '').trim();
      if (!txt){ toast('설정을 붙여 넣어 주세요'); return; }
      let obj = null;
      try { obj = JSON.parse(txt.replace(/^\s*(const|window\.FIREBASE_CONFIG\s*=)\s*/, '').replace(/;\s*$/, '')); } catch (e) { toast('JSON 모양이 아니에요. firebaseConfig 내용을 그대로 붙여 넣어 주세요'); return; }
      if (!obj || !obj.apiKey){ toast('apiKey 가 빠졌어요'); return; }
      try { localStorage.setItem(FB_KEY, JSON.stringify(obj)); } catch (e) {}
      toast('☁️ 서버 설정을 저장했어요. 새로 고칩니다');
      setTimeout(() => location.reload(), 700);
    }
  });
  const cb = $('autoSync'); if (cb) cb.onchange = () => { try { localStorage.setItem(AUTOSYNC_KEY, cb.checked ? '1' : '0'); } catch (e) {} toast(cb.checked ? '자동 클라우드 저장을 켰어요' : '자동 저장을 껐어요 (이 기기에만)'); };
}
$('netBtn').onclick = () => openNet();
$('loginBtn').onclick = () => openNet();
$('netClose').onclick = () => $('net').classList.remove('on');
if (fbConfig() && !window.Android) NET.init().catch(() => {});
LOCAL.detect().then(on => { paintNet(); if (on && !NET.user){ $('netBtn').textContent = '🌐 서버'; } });
paintNet();



// ---------- 시작·죽음 ----------
$('startBtn').onclick = () => {
  $('title').style.display = 'none'; $('hud').style.display = 'block'; playing = true;
  if (SFX){ SFX.unlock(); SFX.ambient({ wind: .6 }); }
  if (!MOBILE && renderer.domElement.requestPointerLock) renderer.domElement.requestPointerLock();
  if (!S.savedAt) toast('🏕️ 버려진 캠프예요. 나뭇가지·돌멩이부터 주워 보세요 (' + (MOBILE ? '✋' : 'E') + ')');
};
// 소리 켜기/끄기
$('soundBtn').onclick = () => {
  const on = SFX ? SFX.toggle() : false;
  $('soundBtn').textContent = on ? '🔊' : '🔇';
  $('soundBtn').title = on ? '소리 켜짐' : '소리 꺼짐';
  if (on) SND('ui');
};
if (SFX){ $('soundBtn').textContent = SFX.enabled ? '🔊' : '🔇'; }
(function(){ const d = loadLocal(); if (d){ apply(d); $('startBtn').textContent = '이어서 하기 (' + S.day + '일차)'; } renderHot(); })();
const QN = { high: '높음', mid: '보통', low: '낮음' };
$('qBtn').textContent = '🎨 그래픽: ' + QN[QL];
$('qBtn').onclick = () => { const nx = { high: 'mid', mid: 'low', low: 'high' }[QL]; try { localStorage.setItem('primal_q', nx); } catch (e) {} location.reload(); };
if (MOBILE) $('keysHelp').innerHTML = '왼쪽 화면: 움직이기 · 오른쪽 화면 밀기: 둘러보기<br>🪓 치기 · ✋ 줍기·먹기·굽기 · 🎯 조준 · 🎒 가방에서 만들기·짓기';
function die(){ dead = true; S.deaths++; S.climb = null; S.raft = null; BM.cancel(); closeAct(); $('dead').classList.add('on'); SND('dead'); if (document.exitPointerLock) document.exitPointerLock(); for (const k in S.inv) if (!['axe', 'spear', 'torch', 'bow'].includes(k)) S.inv[k] = Math.floor(S.inv[k] / 2); }
$('reviveBtn').onclick = () => {
  dead = false; $('dead').classList.remove('on');
  const sp = S.spawn || START; S.x = sp.x + 1.5; S.z = sp.z + 1.5; S.y = heightAt(S.x, S.z); S.hp = 60; S.food = Math.max(S.food, 40); S.sta = 100;
  renderHot(); saveLocal();
};

// ---------- 매 장면 ----------
const clock = new T.Clock(); let saveT = 0, tAcc = 0, fov = 60, stepAcc = 0, heartT = 0;
const camPos = new T.Vector3(), lookAt = new T.Vector3();
const C_NIGHT = new T.Color(0x0e1830), C_DAY_TOP = new T.Color(0x5d8fc0), C_DAY_HOR = new T.Color(0xcfdcd6), C_DUSK = new T.Color(0xe39a63), C_NIGHT_HOR = new T.Color(0x1b2540);
function step(){
  const dt = Math.min(.05, clock.getDelta()); tAcc += dt; TIME.value = tAcc;
  if (playing && !dead){
    let mx = 0, mz = 0;
    if (key.KeyW) mz -= 1; if (key.KeyS) mz += 1; if (key.KeyA) mx -= 1; if (key.KeyD) mx += 1;
    mx += input.mx; mz += input.mz;
    const ml = Math.min(1, Math.hypot(mx, mz));
    const run = (key.ShiftLeft || key.ShiftRight || running) && S.sta > 1 && ml > .1 && !aiming;
    const inWater = heightAt(S.x, S.z) < -.1;
    const speed = (S.raft ? 5.6 : run ? 7.2 : aiming ? 2.6 : 4.2) * (inWater && !S.raft ? .55 : 1) * ml;
    if (ml > .05){
      const sy = Math.sin(yaw), cy = Math.cos(yaw), L = Math.hypot(mx, mz);
      const wx = (mx * cy + mz * sy) / L, wz = (-mx * sy + mz * cy) / L;
      const tr = aiming ? yaw + Math.PI : Math.atan2(wx, wz);   // 보는 쪽(카메라 앞)으로 몸을 돌린다
      let d = tr - S.ry; d = Math.atan2(Math.sin(d), Math.cos(d)); S.ry += d * Math.min(1, dt * 12);
      let nx = S.x + wx * speed * dt, nz = S.z + wz * speed * dt;
      if (S.climb){ const ox = nx - S.climb.x, oz = nz - S.climb.z, od = Math.hypot(ox, oz); if (od > 1.25){ nx = S.climb.x + ox / od * 1.25; nz = S.climb.z + oz / od * 1.25; } }
      else [nx, nz] = collide(nx, nz, .35);
      const rr = Math.hypot(nx, nz); if (rr > R + 20){ nx *= (R + 20) / rr; nz *= (R + 20) / rr; }
      S.x = nx; S.z = nz;
    } else if (aiming){ let d = yaw + Math.PI - S.ry; d = Math.atan2(Math.sin(d), Math.cos(d)); S.ry += d * Math.min(1, dt * 12); }
    const tired = S.food < 25 ? .5 : 1;               // 배가 고프면 기력이 천천히 찬다
    S.sta = Math.max(0, Math.min(100, S.sta + (run ? -14 : 9 * tired) * dt));
    if (S.bless > 0) S.bless = Math.max(0, S.bless - dt);
    if (S.bleed > 0){ S.bleed = Math.max(0, S.bleed - dt); S.hp -= dt * .55; }   // 출혈은 붕대로 멈춘다
    const ground = S.climb ? S.climb.y + TOWER_H : S.raft ? Math.max(.12, heightAt(S.x, S.z)) : Math.max(heightAt(S.x, S.z), -1.1);
    if ((key.Space || jumpQ) && S.y <= ground + .01 && S.sta > 8){ S.vy = 6.5; S.sta -= 8; }
    jumpQ = false; S.vy -= 20 * dt; S.y += S.vy * dt; if (S.y < ground){ S.y = ground; S.vy = 0; }
    S.food = Math.max(0, S.food - dt * .2 * (run ? 1.6 : 1));
    if (S.food <= 0) S.hp -= dt * 1.5; else if (S.food > 60 && S.bleed <= 0) S.hp = Math.min(100, S.hp + dt * .4);
    if (near('fire', 5) || near('kiln', 4)) S.hp = Math.min(100, S.hp + dt * 1.2);
    const cab = STRUCTS.find(s => s.type === 'cabin' && Math.abs(S.x - s.x) < (s.w || 6) / 2 && Math.abs(S.z - s.z) < (s.d || 5) / 2);
    if (cab) S.hp = Math.min(100, S.hp + dt * 2.5);
    const hut = STRUCTS.find(s => s.type === 'hut' && Math.hypot(S.x - s.x, S.z - s.z) < 2.4);
    if (hut) S.hp = Math.min(100, S.hp + dt * 1.4);
    if (S.raft){                                 // 뗏목은 발밑을 따라온다
      S.raft.x = S.x; S.raft.z = S.z;
      if (S.raft.mesh){ S.raft.mesh.position.set(S.x, Math.max(.12, heightAt(S.x, S.z)) + .05, S.z); S.raft.mesh.rotation.y = S.ry; }
      if (heightAt(S.x, S.z) > 1.2){ S.raft = null; toast('🛶 얕은 곳이라 뗏목에서 내렸어요'); }
    }
    if (S.hp <= 0){ S.hp = 0; die(); }
    swingCd -= dt; if (swing > 0){ swing += dt * 2.6; if (swing >= 1) swing = 0; }
    // 발소리 (달리면 들리고, 물에서는 철벅철벅)
    if (ml > .05 && !S.raft && S.y <= ground + .05){
      stepAcc += speed * dt;
      if (stepAcc > (run ? 2.6 : 2.0)){ stepAcc = 0; SND('step', { surface: groundSurface(), run }); }
    } else stepAcc = 0;
    player.position.set(S.x, S.y, S.z); player.rotation.y = S.ry;
    M.animHuman(player, speed, tAcc, swing);
    NET.send(speed);
    S.time += dt / 600; if (S.time >= 1){ S.time -= 1; S.day++; toast('🌅 ' + S.day + '일차 아침'); }
    saveT += dt; if (saveT > 20){ saveT = 0; saveLocal(); }
    BM.update();
  }
  if (Math.hypot(S.x - grassAt.x, S.z - grassAt.z) > (MOBILE ? 8 : 12)) placeGrass(S.x, S.z);
  // 하늘·해·그림자
  const ang = S.time * Math.PI * 2 - Math.PI / 2, sunUp = Math.sin(ang);
  const light = Math.max(0, Math.min(1, sunUp * 1.7 + .3)), dusk = Math.max(0, 1 - Math.abs(sunUp - .08) / .25);
  const sd = new T.Vector3(Math.cos(ang), Math.max(.05, sunUp), .35).normalize();
  sun.position.set(S.x + sd.x * 120, sd.y * 120, S.z + sd.z * 120); sun.target.position.set(S.x, S.y, S.z);
  sun.intensity = 1.7 * light; sun.color.setHex(0xfff0d8).lerp(C_DUSK, dusk * .6);
  hemi.intensity = .42 + .55 * light;
  skyU.top.value.copy(C_NIGHT).lerp(C_DAY_TOP, light); skyU.hor.value.copy(C_NIGHT_HOR).lerp(C_DAY_HOR, light).lerp(C_DUSK, dusk * .55);
  skyU.sunDir.value.copy(sd).setY(sunUp);
  scene.fog.color.copy(skyU.hor.value);
  const isNight = light < .35;
  $('clock').textContent = S.day + '일차 · ' + (isNight ? '🌙 밤' : dusk > .4 && sunUp < .3 ? '🌇 해질녘' : '☀️ 낮');
  torchLight.intensity = S.equip === 'torch' ? 2.4 : 0; torchLight.position.set(S.x, S.y + 2.1, S.z);
  STRUCTS.forEach(s => { const f = s.mesh.userData.flame; if (f){ f.scale.set(1 + Math.sin(tAcc * 17 + s.x) * .08, .85 + Math.sin(tAcc * 12 + s.z) * .2, 1); } });
  // 공룡·고생물: 종마다 성향이 다르다 — 도망(shy) · 비선공(calm) · 반격(guard) · 선공(angry)
  const now = performance.now();
  const onTower = !!S.climb;
  for (const d of DINOS){
    const D = DINO[d.kind];
    if (d.dead){ if (now > d.respawn){ d.dead = false; d.hp = D.hp; d.m.visible = true; d.m.rotation.z = 0; d.state = 'wander'; d.t = 0; } continue; }
    const dx = S.x - d.x, dz = S.z - d.z, dist = Math.hypot(dx, dz);
    if (dist > 170){ d.m.visible = false; continue; } d.m.visible = true;
    if (dist < 60 && !S.seen[d.kind]){ S.seen[d.kind] = 1; toast('📖 도감: ' + D.name + '을(를) 처음 보았어요'); SND('ui'); }
    d.t -= dt; d.cd -= dt; d.huntCd -= dt; d.hurt = Math.max(0, d.hurt - dt); d.stagger = Math.max(0, (d.stagger || 0) - dt);
    if (d.kx || d.kz){ d.x += d.kx * dt * 6; d.z += d.kz * dt * 6; d.kx *= .86; d.kz *= .86; if (Math.abs(d.kx) < .03) d.kx = d.kz = 0; }
    const nightMood = D.night ? (isNight ? 'angry' : 'calm') : D.mood;   // 야행성(스밀로돈)은 밤에만 선공
    d.nightMood = nightMood;
    const safe = !playing || dead || onTower || S.bless > 0 || (inCamp(S.x, S.z, -1) && !inCamp(d.x, d.z, 0));
    // 도망형: 가까이 오면 도망 (때리면 더 멀리)
    if (nightMood === 'shy' && d.state !== 'flee' && dist < 12 && d.t <= 0){ d.state = 'flee'; d.t = 4 + Math.random() * 2; }
    // 선공형: 보이면 먼저 덤빈다 (밤에는 더 멀리서도)
    if (nightMood === 'angry' && !safe && d.state !== 'chase' && d.state !== 'hunt' && d.state !== 'eat' && dist < (isNight ? 26 : 14) * (D.sense || 1)){
      d.state = 'chase'; d.t = 12;
      if (!d.roared && D.rad > 1.1){ d.roared = true; SND('roar', { pitch: D.pitch, len: .25 }); toast('⚠️ ' + D.name + '이(가) 다가와요! 캠프나 망루로 피하세요'); }
    }
    // 반격형: 영역을 침범하면 일어난다 (맞으면 hitDino 가 확실히 반격시킨다)
    if (nightMood === 'guard' && !safe && d.state === 'wander' && dist < (D.rad + 3) && d.t <= 0){ d.state = 'chase'; d.t = 7; SND('roar', { pitch: D.pitch }); }
    // 생태: 육식 공룡이 초식 공룡을 사냥
    if (D.hunter && d.state === 'wander' && d.huntCd <= 0){
      d.huntCd = 9 + Math.random() * 12;
      let best = null, bd = 24;
      for (const p of DINOS){
        if (p === d || p.dead || !DINO[p.kind].prey) continue;
        const dd = Math.hypot(p.x - d.x, p.z - d.z);
        if (dd < bd){ bd = dd; best = p; }
      }
      if (best){ d.prey = best; d.state = 'hunt'; d.t = 12; }
    }
    let sp = 0, tr = d.ry;
    if (d.state === 'hunt'){
      const p = d.prey;
      if (!p || p.dead || d.t <= 0){ d.state = 'wander'; d.prey = null; }
      else {
        tr = Math.atan2(p.x - d.x, p.z - d.z); sp = D.run;
        if (Math.hypot(p.x - d.x, p.z - d.z) < D.rad + D.reach){
          p.dead = true; p.respawn = now + 90000; p.m.visible = false; p.state = 'wander';
          d.prey = null; d.state = 'eat'; d.t = 5; SND('bite');
        }
      }
    } else if (d.state === 'eat'){ sp = 0; if (d.t <= 0) d.state = 'wander'; }
    else if (d.state === 'chase' && !dead){
      tr = Math.atan2(dx, dz); sp = D.run;
      if (onTower){ d.state = 'wander'; }
      else if (dist < D.rad + D.reach){
        sp = 0;
        if (d.cd <= 0 && d.stagger <= 0){
          d.cd = nightMood === 'angry' ? 1.5 : 2.2;
          if (D.dmg > 0) hurtPlayer(D.dmg, '🦖 ' + D.name + '에게 ' + (nightMood === 'guard' ? '받혔어요' : '물렸어요') + '! -' + D.dmg);
          SND('bite');
        }
      }
      if (d.t <= 0 || dist > 48 || S.bless > 0) d.state = 'wander';
    } else if (d.state === 'flee'){ tr = Math.atan2(-dx, -dz); sp = D.run; if (d.t <= 0) d.state = 'wander'; }
    else if (d.state === 'leave'){ tr = Math.atan2(-dx, -dz); sp = D.speed * .8; if (d.t <= 0) d.state = 'wander'; }
    else { if (d.t <= 0){ d.t = 3 + Math.random() * 6; d.goal = Math.random() < .55 ? d.ry + (Math.random() - .5) * 2 : null; if (dist < 60 && Math.random() < .06) SND('roar', { pitch: D.pitch, len: -.3 }); } if (d.goal != null){ tr = d.goal; sp = D.speed; } }
    if (d.stagger > 0) sp *= .2;
    let a = tr - d.ry; a = Math.atan2(Math.sin(a), Math.cos(a)); d.ry += a * Math.min(1, dt * (D.rad > 2 ? 1.5 : 4));
    let nx = d.x + Math.sin(d.ry) * sp * dt, nz = d.z + Math.cos(d.ry) * sp * dt;
    if (D.fly){                                   // 나는 공룡: 땅·충돌을 무시하고 섬 위를 돈다
      if (Math.hypot(nx, nz) < R * 1.05){ d.x = nx; d.z = nz; } else { d.ry += 1.5; d.goal = null; }
      d.m.position.set(d.x, Math.max(heightAt(d.x, d.z), 0) + (D.alt || 10) + Math.sin(tAcc * .8 + d.phase) * 1.8, d.z);
      d.m.rotation.y = d.ry; d.m.rotation.z = Math.sin(tAcc * .55 + d.phase) * .14;
      d.m.userData.legs.forEach((l, i) => { l.rotation.x = Math.sin(tAcc * 2.2 + d.phase + i) * .3; });
      continue;
    }
    [nx, nz] = collide(nx, nz, Math.min(D.rad, 1.2));
    if (heightAt(nx, nz) > .4 && Math.hypot(nx, nz) < R * .95){ d.x = nx; d.z = nz; } else { d.ry += 1.5; d.goal = null; }
    d.m.position.set(d.x, heightAt(d.x, d.z), d.z); d.m.rotation.y = d.ry;
    const k = Math.sin(tAcc * (2.5 + sp * 1.4) / Math.sqrt(D.rad) + d.phase) * Math.min(1, sp / 2.5) * .55;
    d.m.userData.legs.forEach((l, i) => { l.rotation.x = (i % 2 ? k : -k) * (i > 1 ? -1 : 1); });
    d.m.position.y += Math.abs(k) * .06 * D.rad;
  }
  // 화살·떠오르는 글씨·환경음
  stepArrows(dt);
  for (let i = floats.length - 1; i >= 0; i--){
    const f = floats[i]; f.t -= dt * 1.35;
    if (f.t <= 0){ f.el.remove(); floats.splice(i, 1); continue; }
    _v.set(f.x, f.y + (1 - f.t) * .9, f.z).project(camera);
    if (_v.z > 1){ f.el.style.display = 'none'; continue; }
    f.el.style.display = 'block';
    f.el.style.left = ((_v.x + 1) / 2 * innerWidth) + 'px';
    f.el.style.top = ((1 - _v.y) / 2 * innerHeight) + 'px';
    f.el.style.opacity = Math.min(1, f.t * 1.7);
  }
  if (SFX){
    const fireNear = STRUCTS.some(s => (s.type === 'fire' || s.type === 'kiln' || s.type === 'forge') && Math.hypot(s.x - S.x, s.z - S.z) < 9);
    const nearSea = Math.max(0, 1 - Math.abs(heightAt(S.x, S.z) - .2) / 3.5);
    SFX.ambient({ fire: fireNear ? 1 : 0, water: nearSea * .75, wind: .65, night: isNight ? 1 : 0 });
    if (fireNear && Math.random() < dt * .9) SND('fireCrackle');
  }
  if (playing && !dead && S.hp < 30){ heartT -= dt; if (heartT <= 0){ heartT = .95; SND('heartbeat'); } }
  S.hurtFlash = Math.max(0, (S.hurtFlash || 0) - dt);
  document.body.classList.toggle('hurt', S.hp < 30 && playing && !dead);
  // 다시 자라기
  if (Math.floor(tAcc) !== Math.floor(tAcc - dt)) for (const n of NODES) if (n.dead && now > n.until){ n.dead = false; n.hp = KIND[n.type].hp; setNode(n, true); }
  // 친구들
  for (const id in NET.others){
    const o = NET.others[id];
    o.x += (o.tx - o.x) * Math.min(1, dt * 8); o.z += (o.tz - o.z) * Math.min(1, dt * 8); o.y += (o.ty - o.y) * Math.min(1, dt * 8);
    let a = o.try - o.r; a = Math.atan2(Math.sin(a), Math.cos(a)); o.r += a * Math.min(1, dt * 8);
    o.m.position.set(o.x, o.y, o.z); o.m.rotation.y = o.r; M.animHuman(o.m, o.sp || 0, tAcc, 0);
    _v.set(o.x, o.y + 2.3, o.z).project(camera);
    o.label.style.display = _v.z < 1 && Math.hypot(o.x - S.x, o.z - S.z) < 60 ? 'block' : 'none';
    o.label.style.left = ((_v.x + 1) / 2 * innerWidth) + 'px'; o.label.style.top = ((1 - _v.y) / 2 * innerHeight) + 'px';
  }
  // 카메라: 어깨 너머 3인칭 (조준하면 가까이 · 시야 좁게)
  const dist = aiming ? 2.6 : 5.4, sh = aiming ? .75 : .55;
  const cx = S.x + Math.sin(yaw) * Math.cos(pitch) * dist + Math.cos(yaw) * sh;
  const cz = S.z + Math.cos(yaw) * Math.cos(pitch) * dist - Math.sin(yaw) * sh;
  let cy = S.y + 1.75 - Math.sin(pitch) * dist; cy = Math.max(cy, heightAt(cx, cz) + .4, -.05);
  camPos.set(cx, cy, cz);
  if (playing) camera.position.lerp(camPos, Math.min(1, dt * 14));
  lookAt.set(S.x + Math.cos(yaw) * sh, S.y + 1.6, S.z - Math.sin(yaw) * sh);
  if (!playing){ const t = tAcc * .04; camera.position.set(CAMP.x + Math.sin(t) * 38, CAMP.h + 20, CAMP.z + Math.cos(t) * 38); lookAt.set(CAMP.x, CAMP.h + 2, CAMP.z); }
  camera.lookAt(lookAt);
  const fv = aiming ? 45 : 60; if (Math.abs(fov - fv) > .1){ fov += (fv - fov) * Math.min(1, dt * 10); camera.fov = fov; camera.updateProjectionMatrix(); }
  $('cross').classList.toggle('aim', aiming);
  if (playing){ $('bHp').style.transform = 'scaleX(' + S.hp / 100 + ')'; $('bFood').style.transform = 'scaleX(' + S.food / 100 + ')'; $('bSta').style.transform = 'scaleX(' + S.sta / 100 + ')'; showPrompt(); }
  if (S.bleed > 0 && playing){ $('bHp').style.filter = 'saturate(1.6) brightness(' + (1 + Math.sin(tAcc * 8) * .12) + ')'; } else $('bHp').style.filter = '';
  if (X.pending && X.pending()) X.pump();        // 남은 텍스처를 한 프레임에 한 장씩 만든다
  renderer.render(scene, camera);
  requestAnimationFrame(step);
}
requestAnimationFrame(step);
addEventListener('pagehide', saveLocal);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveLocal(); });
window.__primal = { S, NODES, DINOS, NET, STRUCTS, BM, renderer, scene, camera, TEX: X, heightAt, CAMP, WEAPON, RECIPES, FACILITY, ARROWS, MOOD,
  craft, hitDino, useAction, rest, openAct, closeAct, snapshot, apply, saveLocal, loadLocal, renderBag, toggleBag, pick, attack, shootArrow, pickAimTarget, aimRay,
  setYaw: v => { yaw = v; }, setPlaying: v => { playing = v; }, resetCd: () => { swingCd = 0; swing = 0; }, sound: SFX };
})();
