// Close-up air combat for the theater game, ported from the Midway battle demo.
// Units: 1 = 100 m (demo units), ships drawn 10x oversize; 1 sim-second = 30 game seconds.
// Aircraft: one InstancedMesh per type per parent group, vertex-coloured. Effects: one instanced puff mesh
// and one instanced ordnance mesh per fleet container, all in the container's local coordinates.
import * as THREE_NS from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PLANE_V = 20;          // demo units per sim-second
export const PSCALE = 3.4;          // aircraft drawn at the same oversize as the demo
const LAYER = { torp: 8, dive: 38, fighter: 52 };
const BLOCK = { torp: 26, dive: 0, fighter: -30 };
const ROLE_KEY = { fighter: 'F', dive: 'D', torp: 'T' };
const ROLES = ['torp', 'dive', 'fighter'];
const LOSS = { TBD: 0.8, TBF: 0.4, SBD: 0.12, F4F: 0.15, D3A: 0.55, B5N: 0.45, A6M: 0.12, B17: 0.04, B26: 0.2, G4M: 0.4, G3M: 0.45, PBY: 0.3 };
export const TYPE_NAME = { F4F: 'Wildcat', SBD: 'Dauntless', TBD: 'Devastator', TBF: 'Avenger', PBY: 'Catalina', H6K: 'Mavis', B17: 'Flying Fortress', B26: 'Marauder',
  A6M: 'Zero', D3A: 'Val', B5N: 'Kate', G4M: 'Betty', G3M: 'Nell' };
// types sim/combat.js flies that have no model of their own are drawn as their nearest look-alike
export const MODEL_OF = { P40: 'F4F', P39: 'F4F', F2A: 'F4F', A5M: 'A6M', SB2U: 'SBD' };
// the close-up role a type flies in (level bombers fly in the torpedo planes' low block)
export const ROLE_OF = { F4F: 'fighter', P40: 'fighter', P39: 'fighter', F2A: 'fighter', A6M: 'fighter', A5M: 'fighter',
  SBD: 'dive', SB2U: 'dive', D3A: 'dive', TBD: 'torp', TBF: 'torp', B5N: 'torp', B17: 'torp', B26: 'torp', G4M: 'torp', G3M: 'torp', PBY: 'torp' };
// the type flying each role in a strike's plane list ([{ type, n }]): the most numerous of that role
export function typesIn(planes) {
  const best = {};
  for (const p of planes || []) { const r = ROLE_OF[p.type]; if (r && (!best[r] || p.n > best[r].n)) best[r] = p; }
  const o = {}; for (const r in best) o[r] = best[r].type; return o;
}
// the type that stands for a strike on the chart: its main bomber, else its fighters
export function mainType(planes, side) {
  const t = typesIn(planes), T = TYPES_OF(side), n = {};
  for (const p of planes || []) n[ROLE_OF[p.type]] = (n[ROLE_OF[p.type]] || 0) + p.n;
  if (t.dive || t.torp) return (n.torp || 0) > (n.dive || 0) ? t.torp : t.dive || t.torp;
  return t.fighter || T.dive;
}
const normSide = (s) => (String(s || 'us').toLowerCase() === 'jp' ? 'jp' : 'us');
export const TYPES_OF = (side) => normSide(side) === 'jp' ? { fighter: 'A6M', dive: 'D3A', torp: 'B5N' } : { fighter: 'F4F', dive: 'SBD', torp: 'TBD' };
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const yawOf = (dx, dz) => Math.atan2(-dz, dx);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// planes fly in vees of three, three vees to a nine-plane division, divisions side by side
function slotFor(role, k, n) {
  const nC = Math.max(1, Math.ceil(n / 9)), c = Math.floor(k / 9), v = Math.floor((k % 9) / 3), s = k % 3;
  const wide = role === 'fighter' ? 1.35 : 1;
  const cz = (c - (nC - 1) / 2) * 34 * wide, vx = v ? -9 : 0, vz = v === 1 ? -11 : v === 2 ? 11 : 0;
  const sx = s ? -4.5 : 0, sz = s === 1 ? -5.5 : s === 2 ? 5.5 : 0;
  return { x: BLOCK[role] + vx + sx + (c % 2) * -4, z: cz + vz + sz, y: LAYER[role] + (c % 2) * 3 + v * 1.2 };
}
// a representative number of each role, at most `cap` in all, at least one of any role present
function repCounts(comp, cap) {
  const n = { fighter: Math.max(0, comp?.F | 0), dive: Math.max(0, comp?.D | 0), torp: Math.max(0, comp?.T | 0) };
  const tot = n.fighter + n.dive + n.torp;
  if (tot <= cap) return n;
  const k = cap / tot, o = {};
  for (const r of ROLES) o[r] = n[r] ? Math.max(1, Math.round(n[r] * k)) : 0;
  return o;
}

export function createAir({ THREE = THREE_NS, scene, rnd = Math.random, caps = { transit: 24, attack: 30 } } = {}) {
  // ---------- aircraft models (straight from the demo) ----------
  const PC = (h) => new THREE.Color(h);
  const PAINT = {
    usTop: PC(0x4b5a68), usUnder: PC(0xaeb3b3), zero: PC(0x76735d), zeroU: PC(0x7a7864), jpGray: PC(0x72756a), jpGrayU: PC(0x7a7c70), jpGreen: PC(0x3a4431), jpUnder: PC(0xaaaa9c), jpBelly: PC(0xa3a49a),
    od: PC(0x48472f), glassD: PC(0x47555f), engine: PC(0x2a2826), brown: PC(0x5a4a32), odUnder: PC(0x8a8c86), glass: PC(0x55646d), black: PC(0x1b1c1e), blue: PC(0x27395a), white: PC(0xcfcdc4), red: PC(0x8f3328), steel: PC(0x55595c)
  };
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _eu = new THREE.Euler(), _v3 = new THREE.Vector3(), _s3 = new THREE.Vector3();
  // parts, so the paint shader knows what it is drawing: 0 fuselage, 1 wing, 2 tail, 3 cowling, 4 glass, 5 markings and stores, 6 propeller
  let PART = 0;
  function P(list, geo, pos, rot = [0, 0, 0], scl = [1, 1, 1], color = null, hub = null) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    _m4.compose(_v3.set(...pos), _q.setFromEuler(_eu.set(...rot)), _s3.set(...scl)); g.applyMatrix4(_m4);
    g.userData.color = color; g.userData.hub = hub; g.userData.part = hub ? 6 : PART; list.push(g);
  }
  function paint(list, top, under, det) {
    for (const g of list) {
      const n = g.attributes.normal, col = new Float32Array(n.count * 3);
      for (let i = 0; i < n.count; i++) { const ln = Math.hypot(n.getX(i), n.getY(i), n.getZ(i)); if (!(ln > 1e-6)) n.setXYZ(i, 0, 1, 0); }
      for (let i = 0; i < n.count; i++) { const c = g.userData.color || (n.getY(i) > -0.2 ? top : under); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      // propeller blades carry their hub, so the vertex shader can spin them about the thrust line
      const hub = new Float32Array(n.count * 4), h = g.userData.hub;
      if (h) for (let i = 0; i < n.count; i++) hub.set([h[0], h[1], h[2], 1], i * 4);
      g.setAttribute('aHub', new THREE.BufferAttribute(hub, 4));
      // per-type layout for the detail shader: part, nose x, engine stations; wing LE x, wing y, root chord, half span; radius, canopy front, camo, panel pitch
      const a = new Float32Array(n.count * 4), b = new Float32Array(n.count * 4), c = new Float32Array(n.count * 4);
      for (let i = 0; i < n.count; i++) {
        a.set([g.userData.part, det.nose, det.e1, det.e2], i * 4); b.set([det.wx, det.wy, det.root, det.half], i * 4); c.set([det.r, det.cf, det.camo, det.panel], i * 4);
      }
      g.setAttribute('aPart', new THREE.BufferAttribute(a, 4)); g.setAttribute('aShape', new THREE.BufferAttribute(b, 4)); g.setAttribute('aBody', new THREE.BufferAttribute(c, 4));
    }
    const m = mergeGeometries(list); for (const g of list) g.dispose(); return m;
  }
  function wingGeo(span, root, tip, sweep, thick, round = 0.14) {
    const half = span / 2, yb = half * (1 - round), pts = [];
    const le = (y) => 0.35 * root - (0.35 * (root - tip)) * (y / half) - sweep * (y / half);
    const te = (y) => le(y) - (root + (tip - root) * (y / half));
    const N = 6;
    for (let i = 0; i <= N; i++) { const y = yb * i / N; pts.push([le(y), y]); }
    const cx = (le(yb) + te(yb)) / 2, rx = (le(yb) - te(yb)) / 2;
    for (let i = 1; i < 8; i++) { const a = Math.PI * i / 8; pts.push([cx + rx * Math.cos(a), yb + half * round * Math.sin(a)]); }
    for (let i = N; i >= 0; i--) { const y = yb * i / N; pts.push([te(y), y]); }
    const right = pts.slice(), all = right.concat(right.slice().reverse().map(([x, y]) => [x, -y]));
    const sh = new THREE.Shape(all.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false });
    g.rotateX(-Math.PI / 2); g.translate(0, -thick / 2, 0);
    g.userData.le = le; g.userData.te = te; return g;
  }
  function finGeo(len, h, thick = 0.016) {
    const sh = new THREE.Shape([[len * 0.35, 0], [-len * 0.65, 0], [-len * 0.6, h * 0.85], [-len * 0.42, h], [-len * 0.15, h * 0.75], [len * 0.1, h * 0.25]].map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false }); g.translate(0, 0, -thick / 2); return g;
  }
  function bodyGeo(L, r, deep = 1) {
    const pts = [[0, -L / 2], [r * 0.16, -L / 2 + 0.01], [r * 0.45, -L * 0.28], [r * 0.85, -L * 0.02], [r, L * 0.2], [r * 0.98, L * 0.42], [r * 0.7, L / 2], [0, L / 2]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    const g = new THREE.LatheGeometry(pts, 14); g.rotateZ(-Math.PI / 2); g.scale(1, deep, 1); return g;
  }
  function hullGeo(L, r, deep = 1) {         // multi-engine fuselage: round nose, long taper aft
    const pts = [[0, -L / 2], [r * 0.2, -L / 2 + 0.02], [r * 0.5, -L * 0.3], [r * 0.9, -L * 0.05], [r, L * 0.18], [r * 0.95, L * 0.34], [r * 0.7, L * 0.45], [r * 0.3, L / 2 - 0.005], [0, L / 2]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    const g = new THREE.LatheGeometry(pts, 14); g.rotateZ(-Math.PI / 2); g.scale(1, deep, 1); return g;
  }
  const starShape = (() => { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.38 : 1; const p = [Math.cos(a) * r, Math.sin(a) * r]; i ? s.lineTo(...p) : s.moveTo(...p); } return s; })();
  function insignia(list, jp, x, y, z, r, up) {
    const rot = up === 'side+' ? [0, 0, 0] : up === 'side-' ? [0, Math.PI, 0] : up ? [-Math.PI / 2, 0, 0] : [Math.PI / 2, 0, 0];
    const off = (d) => up === 'side+' ? [x, y, z + d] : up === 'side-' ? [x, y, z - d] : [x, y + (up ? d : -d), z];
    if (jp) { P(list, new THREE.CircleGeometry(r, 16), off(0.002), rot, [1, 1, 1], PAINT.red); }
    else { P(list, new THREE.CircleGeometry(r, 16), off(0.002), rot, [1, 1, 1], PAINT.blue); P(list, new THREE.ShapeGeometry(starShape), off(0.004), rot, [r * 0.92, r * 0.92, 1], PAINT.white); }
  }
  function makePlane(o) {
    const L = [], { len, r, span, root, tip, sweep = 0.03, wy = -0.03, wx = 0.06, canopy, cx = 0, jp, top, under } = o;
    PART = 0; P(L, o.engines ? hullGeo(len, r, o.deep || 1) : bodyGeo(len, r, o.deep || 1), [0, 0, 0]);
    if (!o.engines) {            // a proper cowling: painted (or black) barrel, dark intake lip, engine face, spinner
      const cl = o.cowlL || 0.13, cc = o.cowlC || top;
      PART = 3; P(L, new THREE.CylinderGeometry(r * 1.07, r * 1.02, cl, 18, 1, true), [len / 2 - cl / 2, 0, 0], [0, 0, -Math.PI / 2], [1, 1, 1], cc);
      P(L, new THREE.TorusGeometry(r * 1.0, r * 0.09, 6, 18), [len / 2, 0, 0], [0, Math.PI / 2, 0], [1, 1, 1], PAINT.black);
      P(L, new THREE.CircleGeometry(r * 0.95, 16), [len / 2 - 0.006, 0, 0], [0, Math.PI / 2, 0], [1, 1, 1], PAINT.engine);
      P(L, new THREE.ConeGeometry(r * 0.32, 0.07, 10), [len / 2 + 0.03, 0, 0], [0, 0, -Math.PI / 2], [1, 1, 1], o.spinC || PAINT.steel);
      for (const a of [0.5, 0.5 + Math.PI / 2]) P(L, new THREE.BoxGeometry(0.01, Math.min(span * 0.26, 0.36), 0.026), [len / 2 + 0.014, 0, 0], [a, 0, 0], [1, 1, 1], PAINT.black, [len / 2 + 0.014, 0, 0]);
    }
    const w = wingGeo(span, root, tip, sweep, o.wt || 0.024, o.round ?? 0.14);
    PART = 1; P(L, w, [wx, wy, 0]);
    PART = 2;
    const tsp = span * (o.tail || 0.34);
    P(L, wingGeo(tsp, root * 0.5, root * 0.3, 0.02, 0.016, 0.2), [-len / 2 + 0.1 + (o.tailX || 0), 0.02, 0]);
    if (o.twin) for (const z of [-tsp * 0.47, tsp * 0.47]) P(L, finGeo(root * 0.4, o.fin || 0.14), [-len / 2 + 0.07, 0.02, z]);
    else P(L, finGeo(root * (o.finL || 0.55), o.fin || 0.14, o.finT || 0.016), [-len / 2 + 0.07, r * 0.3, 0]);
    PART = 0;
    if (o.pylon) { P(L, new THREE.BoxGeometry(root * 0.55, wy - r * 0.6, 0.05), [wx - root * 0.15, (wy + r * 0.6) / 2, 0]); for (const z of [-0.2, 0.2]) P(L, new THREE.CylinderGeometry(0.008, 0.008, wy, 5), [wx - root * 0.3, wy / 2, z], [z > 0 ? 0.6 : -0.6, 0, 0]); }
    if (o.floats) for (const z of [-span * 0.46, span * 0.46]) { P(L, new THREE.CylinderGeometry(0.008, 0.008, 0.12, 5), [wx - root * 0.35, wy - 0.06, z]); P(L, new THREE.SphereGeometry(1, 10, 6), [wx - root * 0.35, wy - 0.13, z], [0, 0, 0], [0.09, 0.025, 0.025]); }
    PART = 4;
    if (o.nose) P(L, new THREE.SphereGeometry(1, 12, 8), [len / 2 - o.nose * 0.6, r * 0.05, 0], [0, 0, 0], [o.nose, r * 0.62, r * 0.62], PAINT.glassD);
    if (o.turret) P(L, new THREE.SphereGeometry(1, 10, 8), [o.turret, r * (o.deep || 1) * 0.9, 0], [0, 0, 0], [0.04, 0.03, 0.04], PAINT.glassD);
    for (const z of o.engines || []) {            // nacelles: a faired body from ahead of the leading edge to just past the trailing edge
      const az = Math.abs(z), er = (o.er || 0.05) * 1.25, le = wx + w.userData.le(az), te = wx + w.userData.te(az);
      const xF = le + er * 2.2, xA = te - er * 0.35, nlen = xF - xA, ny = o.pylon ? wy + er * 0.75 : wy - er * 0.2;   // PBY: on top of the high wing
      const prof = [[0, -nlen / 2], [er * 0.42, -nlen / 2 + er * 0.12], [er * 0.72, -nlen / 2 + er * 0.42], [er * 0.92, -nlen / 2 + er * 0.95], [er * 1.04, nlen * 0.12], [er * 1.03, nlen * 0.36], [er * 0.95, nlen / 2]]
        .map(([x, y]) => new THREE.Vector2(x, y));
      const ng = new THREE.LatheGeometry(prof, 14); ng.rotateZ(-Math.PI / 2); ng.scale(1, 1.08, 1);
      PART = 0; P(L, ng, [xA + nlen / 2, ny, z]);
      PART = 3; P(L, new THREE.TorusGeometry(er * 0.95, er * 0.1, 6, 16), [xF, ny, z], [0, Math.PI / 2, 0], [1, 1, 1], PAINT.black);
      P(L, new THREE.CircleGeometry(er * 0.88, 14), [xF - 0.004, ny, z], [0, Math.PI / 2, 0], [1, 1, 1], PAINT.engine);
      P(L, new THREE.ConeGeometry(er * 0.3, er * 0.9, 10), [xF + er * 0.4, ny, z], [0, 0, -Math.PI / 2], [1, 1, 1], PAINT.steel);
      for (const a of [0.5, 0.5 + Math.PI / 2]) P(L, new THREE.BoxGeometry(0.01, er * 4.4, 0.024), [xF + er * 0.3, ny, z], [a, 0, 0], [1, 1, 1], PAINT.black, [xF + er * 0.3, ny, z]);
    }
    // the canopy: a long glazed capsule (frames are painted on by the shader)
    PART = 4; { const cr = r * 0.6, cg = new THREE.CapsuleGeometry(cr, Math.max(0.01, canopy - 2 * cr), 4, 12); P(L, cg, [cx, r * 0.66, 0], [0, 0, -Math.PI / 2], [1, 1.15, 1], PAINT.glass); }
    PART = 5;
    const iy = wy + 0.014, iz = span * 0.33, ix = wx + (w.userData.le(iz) + w.userData.te(iz)) / 2, ir = (w.userData.le(iz) - w.userData.te(iz)) * 0.24;
    if (jp) { insignia(L, true, ix, iy, iz, ir, true); insignia(L, true, ix, iy, -iz, ir, true); insignia(L, true, ix, wy - 0.014, iz, ir, false); insignia(L, true, ix, wy - 0.014, -iz, ir, false); }
    else { insignia(L, false, ix, iy, -iz, ir, true); insignia(L, false, ix, wy - 0.014, iz, ir, false); }
    insignia(L, jp, -len * 0.2, 0, r * 0.62, r * 0.42, 'side+'); insignia(L, jp, -len * 0.2, 0, -r * 0.62, r * 0.42, 'side-');
    if (o.torp) P(L, new THREE.CylinderGeometry(0.022, 0.022, 0.44, 8), [0.02, -r - 0.035, 0], [0, 0, -Math.PI / 2], [1, 1, 1], PAINT.steel);
    if (o.bomb) P(L, new THREE.CylinderGeometry(0.026, 0.016, 0.2, 8), [0.04, -r - 0.03, 0], [0, 0, -Math.PI / 2], [1, 1, 1], PAINT.steel);
    if (o.gear) for (const z of [-0.18, 0.18]) {
      P(L, new THREE.SphereGeometry(1, 10, 6), [wx + 0.02, wy - 0.11, z], [0, 0, 0], [0.08, 0.05, 0.034], under);
      P(L, new THREE.BoxGeometry(0.03, 0.08, 0.014), [wx + 0.02, wy - 0.06, z], [0, 0, 0], [1, 1, 1], under);
    }
    const lef = w.userData.le(0);
    return paint(L, top, under, { nose: len / 2, e1: Math.abs((o.engines || [])[0] || 0), e2: Math.abs((o.engines || [])[2] || 0), wx: wx + lef, wy, root, half: span / 2,
      r, cf: cx + canopy / 2, camo: o.camo ? 1 : 0, panel: o.panel || 0.085 });
  }
  const planeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.0, envMapIntensity: 0.35 });
  // spinning propellers: blade vertices turn about their hub's x axis; each instance gets its own phase
  const propTime = { value: 0 };
  planeMat.onBeforeCompile = (sh) => {
    sh.uniforms.uProp = propTime;
    const spin = `float pa = uProp * 31.0 + float(gl_InstanceID) * 1.37 + aHub.x * 7.0 + aHub.z * 11.0; float pc = cos(pa), ps = sin(pa);`;
    // paint that has seen sun and salt: a soft mottle in the plane's own coordinates, so it rides with the plane;
    // then the details a model maker paints: panel lines, exhaust staining, worn wing roots, framed glazing, camouflage
    sh.fragmentShader = `varying vec3 vPL; varying vec3 vNL; varying vec4 vPart; varying vec4 vShape; varying vec4 vBody;
float ph3(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float pn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
 return mix(mix(mix(ph3(i), ph3(i+vec3(1,0,0)), f.x), mix(ph3(i+vec3(0,1,0)), ph3(i+vec3(1,1,0)), f.x), f.y), mix(mix(ph3(i+vec3(0,0,1)), ph3(i+vec3(1,0,1)), f.x), mix(ph3(i+vec3(0,1,1)), ph3(i+vec3(1,1,1)), f.x), f.y), f.z); }
// a thin line every per units along v (and a single line at v = 0), fading out once it is too fine to draw
float pline(float v, float per, float w){ float fw = fwidth(v); float d = abs(fract(v / per + 0.5) - 0.5) * per; return (1.0 - smoothstep(w, w + fw * 1.2, d)) * (1.0 - smoothstep(per * 0.12, per * 0.3, fw)); }
float sline(float v, float w){ float fw = fwidth(v); return (1.0 - smoothstep(w, w + fw * 1.2, abs(v))) * (1.0 - smoothstep(0.01, 0.025, fw)); }
` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 P = vPL; float part = floor(vPart.x + 0.5), nose = vPart.y, az = abs(P.z);
    float wle = vShape.x, wy = vShape.y, root = vShape.z, halfS = vShape.w, rr = vBody.x, pitch = vBody.w;
    vec3 c = diffuseColor.rgb; float dark = 0.0; float big = step(0.001, vPart.z), lb = 1.0, lk = 0.3;
    if (part == 0.0) {                                   // fuselage and nacelles
      dark += pline(P.x + lb * 0.03 * sin(P.x * 5.0), pitch * mix(1.0, 3.2, lb), mix(0.0022, 0.0016, lb)) * 0.18 * lk;
      if (vPart.z < 0.001) {                             // single engine: exhaust soot streaming back along the sides
        float s = smoothstep(nose - 0.42, nose - 0.16, P.x) * (1.0 - smoothstep(nose - 0.14, nose - 0.11, P.x)) * smoothstep(rr * 0.25, rr * 0.75, az) * (1.0 - smoothstep(-rr * 0.1, rr * 0.55, P.y));
        c = mix(c, vec3(0.035, 0.032, 0.03), s * (0.45 + 0.35 * pn3(P * 45.0)));
      }
      c *= 1.0 - 0.18 * smoothstep(-rr * 0.2, -rr * 0.9, P.y) * smoothstep(-0.2, 0.2, wle - P.x);   // grime on the belly aft of the wing
    } else if (part == 1.0) {                            // wing
      float xr = P.x - wle, ch = root * (1.0 - 0.45 * az / halfS);
      dark += pline(P.z + lb * 0.05 * sin(P.z * 3.7), pitch * mix(1.25, 3.6, lb), mix(0.0022, 0.0016, lb)) * 0.14 * lk;
      dark += sline(xr + ch * 0.74, 0.0028) * mix(0.22, 0.08, lb) * step(rr * 2.0, az);                       // flap and aileron hinge
      dark += sline(az - halfS * 0.62, 0.0025) * mix(0.2, 0.07, lb) * step(xr, -ch * 0.72);                     // aileron end
      if (P.y > wy) {
        float wr = (1.0 - smoothstep(rr * 1.05, rr * 1.05 + 0.09, az)) * step(0.72, pn3(P * 110.0)) * step(-ch * 0.6, xr);
        c = mix(c, c * 0.55 + vec3(0.06), wr * 0.6);                                           // paint worn off where crews walk
        for (int k = 0; k < 2; k++) { float e = k == 0 ? vPart.z : vPart.w; if (e > 0.001) {      // soot over the wing behind each engine
          float sd = (1.0 - smoothstep(0.03, 0.09, abs(az - e))) * smoothstep(-0.5, -0.06, xr) * (1.0 - smoothstep(-0.06, 0.02, xr));
          c = mix(c, vec3(0.04, 0.037, 0.035), sd * (0.4 + 0.3 * pn3(P * 40.0))); } }
      }
      float lei = (1.0 - smoothstep(0.0, 0.012, -xr - 0.35 * root * 0.0)) * step(0.7, pn3(P * 90.0));  // chipped leading edge
      c = mix(c, c * 0.6 + vec3(0.07), lei * 0.35 * step(-0.02, xr));
    } else if (part == 2.0) {                            // tailplane and fin
      dark += (pline(P.z, pitch, 0.002) * 0.12 + pline(P.y, pitch * 0.7, 0.002) * 0.12) * (1.0 - lb);
    } else if (part == 4.0) {                            // glazing: frames, and a glint toward the top
      float fr = clamp(pline(P.x, mix(0.05, 0.09, big), mix(0.0035, 0.0025, big)) + sline(P.y - rr * 0.68, 0.004), 0.0, 1.0);
      c *= mix(0.7 + 0.4 * smoothstep(rr * 0.75, rr * 1.35, P.y), 0.62 + 0.15 * smoothstep(rr * 0.75, rr * 1.35, P.y), big);
      c = mix(c, vec3(0.06, 0.065, 0.07), fr * mix(0.85, 0.3, big));
    }
    if (vBody.z > 0.5 && part <= 2.0 && vNL.y > -0.15) {     // two-tone camouflage: brown blotches over the green
      float m = smoothstep(0.47, 0.53, pn3(vec3(P.x * 6.5, 3.0, P.z * 6.5)) * 0.75 + pn3(vec3(P.x * 19.0, 7.0, P.z * 19.0)) * 0.25);
      c = mix(c, vec3(0.085, 0.06, 0.032), m * 0.9);
    }
    diffuseColor.rgb = c * (1.0 - clamp(dark, 0.0, 0.5));
  }
  { float mo = pn3(vPL * 9.0) * 0.6 + pn3(vPL * 31.0) * 0.4; diffuseColor.rgb *= 0.9 + mo * 0.18; }`);
    sh.vertexShader = 'attribute vec4 aHub;\nattribute vec4 aPart;\nattribute vec4 aShape;\nattribute vec4 aBody;\nuniform float uProp;\nvarying vec3 vPL; varying vec3 vNL; varying vec4 vPart; varying vec4 vShape; varying vec4 vBody;\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
if (aHub.w > 0.5) { ${spin} objectNormal = vec3(objectNormal.x, objectNormal.y * pc - objectNormal.z * ps, objectNormal.y * ps + objectNormal.z * pc); }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vPL = position; vNL = normal; vPart = aPart; vShape = aShape; vBody = aBody;
if (aHub.w > 0.5) { ${spin} vec3 pd = transformed - aHub.xyz; transformed = aHub.xyz + vec3(pd.x, pd.y * pc - pd.z * ps, pd.y * ps + pd.z * pc); }`);
  };
  planeMat.customProgramCacheKey = () => 'air-plane-paint';
  const GEO = {
    F4F: makePlane({ len: 0.88, r: 0.072, span: 1.16, root: 0.27, tip: 0.17, sweep: 0.01, round: 0.06, wy: -0.02, canopy: 0.2, cx: 0.0, top: PAINT.usTop, under: PAINT.usUnder }),
    SBD: makePlane({ len: 1.0, r: 0.066, span: 1.26, root: 0.3, tip: 0.15, sweep: 0.05, wy: -0.04, canopy: 0.36, cx: -0.04, bomb: true, top: PAINT.usTop, under: PAINT.usUnder }),
    TBD: makePlane({ len: 1.07, r: 0.07, span: 1.52, root: 0.33, tip: 0.17, sweep: 0.04, wy: -0.05, canopy: 0.52, cx: -0.04, torp: true, top: PAINT.usTop, under: PAINT.usUnder }),
    A6M: makePlane({ cowlC: PC(0x1d1e22), cowlL: 0.17, len: 0.91, r: 0.062, span: 1.2, root: 0.27, tip: 0.13, sweep: 0.04, round: 0.2, wy: -0.03, canopy: 0.24, cx: 0.0, jp: true, top: PAINT.zero, under: PAINT.zeroU }),
    D3A: makePlane({ cowlC: PC(0x1d1e22), cowlL: 0.15, len: 1.02, r: 0.064, span: 1.44, root: 0.3, tip: 0.13, sweep: 0.03, round: 0.22, wy: -0.04, canopy: 0.42, cx: -0.03, gear: true, bomb: true, jp: true, top: PAINT.jpGray, under: PAINT.jpGrayU }),
    TBF: makePlane({ len: 1.24, r: 0.088, deep: 1.3, span: 1.65, root: 0.36, tip: 0.18, sweep: 0.03, round: 0.12, wy: -0.03, canopy: 0.6, cx: 0.0, turret: -0.16, fin: 0.2, torp: true, top: PAINT.usTop, under: PAINT.usUnder }),
    PBY: makePlane({ len: 1.96, r: 0.1, deep: 1.55, span: 3.17, root: 0.36, tip: 0.2, sweep: 0.0, round: 0.1, wy: 0.3, wx: 0.12, wt: 0.03, pylon: true, floats: true, canopy: 0.24, cx: 0.55, nose: 0.1, tail: 0.24, fin: 0.4, finL: 0.8, finT: 0.02,
      engines: [-0.36, 0.36], er: 0.068, nl: 0.36, top: PAINT.usTop, under: PAINT.usUnder }),
    H6K: makePlane({ len: 2.56, r: 0.11, deep: 1.5, span: 4.0, root: 0.46, tip: 0.2, sweep: 0.02, round: 0.12, wy: 0.36, wx: 0.12, wt: 0.03, pylon: true, floats: true, canopy: 0.24, cx: 0.72, nose: 0.1, tail: 0.3, twin: true, fin: 0.3,
      engines: [-0.42, 0.42, -0.9, 0.9], er: 0.066, nl: 0.36, cowlC: PC(0x1d1e22), top: PAINT.jpGreen, under: PAINT.jpBelly, jp: true }),
    B17: makePlane({ len: 2.26, r: 0.11, deep: 1.05, span: 3.16, root: 0.6, tip: 0.2, sweep: 0.1, round: 0.1, wy: -0.03, wx: 0.15, wt: 0.04, canopy: 0.24, cx: 0.55, nose: 0.14, turret: 0.32, tail: 0.42, tailX: 0.08, fin: 0.42, finL: 1.0, finT: 0.02,
      engines: [-0.5, 0.5, -1.0, 1.0], er: 0.062, nl: 0.36, top: PAINT.od, under: PAINT.odUnder }),
    B26: makePlane({ len: 1.77, r: 0.112, deep: 1.05, span: 1.98, root: 0.4, tip: 0.17, sweep: 0.02, round: 0.1, wy: 0.05, wx: 0.0, wt: 0.04, canopy: 0.2, cx: 0.44, nose: 0.1, turret: -0.45, tail: 0.32, fin: 0.3, finL: 0.8, finT: 0.02,
      engines: [-0.337, 0.337], er: 0.07, nl: 0.5, top: PAINT.od, under: PAINT.odUnder }),
    G4M: makePlane({ len: 1.99, r: 0.14, deep: 1.0, span: 2.5, root: 0.48, tip: 0.18, sweep: 0.06, round: 0.25, wy: 0.0, wx: 0.16, wt: 0.04, canopy: 0.26, cx: 0.55, nose: 0.12, turret: -0.25, tail: 0.32, fin: 0.3, finL: 0.75, finT: 0.02,
      engines: [-0.42, 0.42], er: 0.078, nl: 0.42, cowlC: PC(0x1d1e22), top: PAINT.jpGreen, under: PAINT.jpBelly, jp: true }),
    G3M: makePlane({ len: 1.65, r: 0.1, deep: 1.05, span: 2.5, root: 0.46, tip: 0.17, sweep: 0.05, round: 0.2, wy: -0.03, wx: 0.12, wt: 0.035, canopy: 0.22, cx: 0.45, nose: 0.09, turret: -0.2, tail: 0.3, twin: true, fin: 0.22,
      engines: [-0.4, 0.4], er: 0.072, nl: 0.36, camo: true, cowlC: PC(0x1d1e22), top: PAINT.jpGreen, under: PAINT.jpBelly, jp: true }),
    B5N: makePlane({ cowlC: PC(0x1d1e22), cowlL: 0.12, len: 1.03, r: 0.067, span: 1.55, root: 0.32, tip: 0.15, sweep: 0.03, round: 0.18, wy: -0.05, canopy: 0.5, cx: -0.03, torp: true, jp: true, top: PAINT.jpGreen, under: PAINT.jpUnder }),
  };

  const geoOf = (type) => GEO[type] || GEO[MODEL_OF[type]] || GEO.F4F;
  const SPAN = {}; for (const k in GEO) { GEO[k].computeBoundingBox(); const b = GEO[k].boundingBox; SPAN[k] = Math.max(b.max.z - b.min.z, b.max.x - b.min.x); }
  const spanOf = (type) => SPAN[type] || SPAN[MODEL_OF[type]] || SPAN.F4F;
  // public builders: one aircraft as a mesh, or an instanced mesh of n of a type (same geometry, material and paint)
  function model(type, scale = 1) { const m = new THREE.Mesh(geoOf(type), planeMat); m.scale.setScalar(scale); m.castShadow = true; m.name = 'plane-' + type; return m; }
  function instanced(type, n) { const m = new THREE.InstancedMesh(geoOf(type), planeMat, n); m.castShadow = true; m.name = 'planes-' + type; for (let i = 0; i < n; i++) m.setColorAt(i, tintOf()); return m; }

  // ---------- plane layers: a group with one instanced mesh per type ----------
  function makeLayer(parent, name) { const g = new THREE.Group(); g.name = name; parent.add(g); return { g, meshes: {}, planes: [] }; }
  function ensureMesh(L, type, need) {
    let m = L.meshes[type];
    if (m && m.cap >= need) return m;
    const cap = Math.max(16, need * 2);
    if (m) { L.g.remove(m.mesh); m.mesh.dispose(); }
    const mesh = new THREE.InstancedMesh(geoOf(type), planeMat, cap);
    mesh.castShadow = true; mesh.frustumCulled = false; mesh.count = 0; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    L.g.add(mesh); m = L.meshes[type] = { mesh, cap, n: 0 }; return m;
  }
  function renderLayer(L) {
    const cnt = {};
    for (const p of L.planes) if (p.alive && !p.hidden) cnt[p.type] = (cnt[p.type] || 0) + 1;
    for (const k in cnt) ensureMesh(L, k, cnt[k]);
    for (const k in L.meshes) L.meshes[k].n = 0;
    for (const p of L.planes) {
      if (!p.alive || p.hidden) continue;
      const m = L.meshes[p.type];
      _eu.set(p.roll, p.yaw, p.pitch, 'YZX'); _q.setFromEuler(_eu);
      _m4.compose(_v3.set(p.x, p.y, p.z), _q, _s3.setScalar(PSCALE));
      m.mesh.setColorAt(m.n, p.tint);
      m.mesh.setMatrixAt(m.n++, _m4);
    }
    for (const k in L.meshes) { const m = L.meshes[k]; m.mesh.count = m.n; m.mesh.instanceMatrix.needsUpdate = true; if (m.mesh.instanceColor) m.mesh.instanceColor.needsUpdate = true; }
  }
  function disposeLayer(L) { L.g.removeFromParent(); for (const k in L.meshes) L.meshes[k].mesh.dispose(); L.meshes = {}; L.planes.length = 0; }
  // each airframe's own shade: a little lighter or darker, some sun-faded toward grey
  function tintOf() { const v = 0.9 + rnd() * 0.16, f = rnd() * 0.12; return new THREE.Color(v + f * 0.15, v + f * 0.12, v + f * 0.05); }
  const newPlane = (type, side, role) => ({ type, side, role, tint: tintOf(), x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, mode: 'form', ph: rnd() * 6.28, alive: true, hidden: false });

  // ---------- puffs: smoke, fire, flak, splashes; one instanced mesh per container ----------
  const PUFF_KIND = {
    smoke:  { c: 0x2e2c2a, e: 0, life: 7, s0: 1.4, s1: 8, op: 0.75, rise: 5.5, drift: true },
    fire:   { c: 0xff7a1a, e: 2, life: 0.8, s0: 0.8, s1: 1.6, op: 0.9, rise: 0.6 },
    flak:   { c: 0x1c1b1a, e: 0, life: 2.2, s0: 0.7, s1: 2.0, op: 0.9, rise: 0 },
    flash:  { c: 0xffa040, e: 2.2, life: 0.22, s0: 0.25, s1: 0.7, op: 0.9, rise: 0 },
    boom:   { c: 0xff9a3a, e: 3, life: 0.9, s0: 1.0, s1: 3.0, op: 0.8, rise: 1 },
    splash: { c: 0xe8eef0, e: 0, life: 1.6, s0: 0.6, s1: 2.2, op: 0.7, rise: 3 },
    geyser: { c: 0xeef3f4, e: 0, life: 2.4, s0: 0.8, s1: 2.4, op: 0.8, rise: 7 },
    wake:   { c: 0xe8eef0, e: 0, life: 2.6, s0: 0.35, s1: 1.1, op: 0.7, rise: 0 },
    trail:  { c: 0x3a3836, e: 0, life: 2.5, s0: 0.4, s1: 1.6, op: 0.6, rise: 0.5 },
  };
  for (const k in PUFF_KIND) PUFF_KIND[k].col = new THREE.Color(PUFF_KIND[k].c);
  const puffGeo = new THREE.IcosahedronGeometry(1, 1);
  const puffMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, transparent: true, depthWrite: false });
  puffMat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec4 aPuff;\nattribute float aEm;\nvarying vec4 vPuff;\nvarying float vEm;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPuff = aPuff; vEm = aEm;');
    sh.fragmentShader = 'varying vec4 vPuff;\nvarying float vEm;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vPuff.rgb; diffuseColor.a *= vPuff.a;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vPuff.rgb * vEm;');
  };
  puffMat.customProgramCacheKey = () => 'air-puff';
  const PUFF_CAP = 900;
  function makePuffs(parent) {
    const geo = puffGeo.clone();
    const aCol = new THREE.InstancedBufferAttribute(new Float32Array(PUFF_CAP * 4), 4); aCol.setUsage(THREE.DynamicDrawUsage);
    const aEm = new THREE.InstancedBufferAttribute(new Float32Array(PUFF_CAP), 1); aEm.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPuff', aCol); geo.setAttribute('aEm', aEm);
    const mesh = new THREE.InstancedMesh(geo, puffMat, PUFF_CAP);
    mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.name = 'air-puffs'; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    parent.add(mesh);
    const pool = []; for (let i = 0; i < PUFF_CAP; i++) pool.push({ on: false, x: 0, y: 0, z: 0, life: 0, k: null, s: 1 });
    return { mesh, geo, aCol, aEm, pool, i: 0 };
  }
  function puff(S, x, y, z, kind, jit = 1.5, scl = 1) {
    const P2 = S.puffs, p = P2.pool[P2.i++ % PUFF_CAP];
    p.x = x + (rnd() - 0.5) * jit; p.y = y; p.z = z + (rnd() - 0.5) * jit;
    p.k = PUFF_KIND[kind]; p.life = 0; p.s = scl; p.on = true;
  }
  function updatePuffs(S, dt) {
    const P2 = S.puffs; let n = 0;
    const col = P2.aCol.array, em = P2.aEm.array;
    for (const p of P2.pool) {
      if (!p.on) continue;
      p.life += dt; const k = p.life / p.k.life;
      if (k >= 1) { p.on = false; continue; }
      p.y += dt * p.k.rise * (1 - k);
      if (p.k.drift) { p.x -= dt * 2.2; p.z -= dt * 1.7; }
      const s = (p.k.s0 + (p.k.s1 - p.k.s0) * Math.sqrt(k)) * p.s;
      _m4.makeScale(s, s, s).setPosition(p.x, p.y, p.z); P2.mesh.setMatrixAt(n, _m4);
      const c = p.k.col; col[n * 4] = c.r; col[n * 4 + 1] = c.g; col[n * 4 + 2] = c.b; col[n * 4 + 3] = p.k.op * (1 - k); em[n] = p.k.e;
      n++;
    }
    P2.mesh.count = n; P2.mesh.instanceMatrix.needsUpdate = true; P2.aCol.needsUpdate = true; P2.aEm.needsUpdate = true;
  }

  // ---------- ordnance: falling bombs and running torpedoes ----------
  const ordGeo = new THREE.CylinderGeometry(1, 0.7, 1, 8).rotateZ(-Math.PI / 2);
  const ordMat = new THREE.MeshStandardMaterial({ color: 0x3d4145, roughness: 0.5, metalness: 0.3 });
  function makeOrd(parent) {
    const mesh = new THREE.InstancedMesh(ordGeo, ordMat, 64); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = true; mesh.name = 'air-ordnance';
    parent.add(mesh); return mesh;
  }

  // ---------- per-container state ----------
  const CS = new Map();
  function stateFor(container) {
    let S = CS.get(container); if (S) return S;
    S = { container, layer: makeLayer(container, 'air-planes'), puffs: makePuffs(container), ord: makeOrd(container), fires: [], attacks: [], bombs: [], torps: [] };
    CS.set(container, S); return S;
  }
  function clearFor(container) {
    const S = CS.get(container); if (!S) return;
    for (const A of S.attacks) { A.handle.done = true; A.handle.phase = 'cleared'; }
    disposeLayer(S.layer);
    S.puffs.mesh.removeFromParent(); S.puffs.mesh.dispose(); S.puffs.geo.dispose();
    S.ord.removeFromParent(); S.ord.dispose();
    CS.delete(container);
  }

  // ---------- helpers on ships ----------
  const liveShips = (ships) => ships.filter(s => s && s.sinkT == null);
  function fleetCenter(ships, out) {
    let n = 0, x = 0, z = 0; const L = liveShips(ships); const use = L.length ? L : ships;
    for (const s of use) { x += s.x; z += s.z; n++; }
    out.x = n ? x / n : 0; out.z = n ? z / n : 0; return out;
  }
  // a point in a ship's own frame (u toward the bow, v to port/starboard) in container coordinates
  function shipPt(s, u, v, out) {
    const c = Math.cos(s.phi || 0), sn = Math.sin(s.phi || 0);
    out.x = s.x + c * u + sn * v; out.z = s.z - sn * u + c * v; return out;
  }
  function inHull(s, x, z, pad) {
    const dx = x - s.x, dz = z - s.z, c = Math.cos(s.phi || 0), sn = Math.sin(s.phi || 0);
    const u = c * dx - sn * dz, v = sn * dx + c * dz;
    return Math.abs(u) < (s.L || 5) * 0.92 && Math.abs(v) < (s.hb || 0.6) + pad;
  }
  const aimXZ = (aim, out) => shipPt(aim.ship, aim.u, aim.v, out);
  function missAim(ship) {        // a near miss: alongside, or just ahead/astern, never on the hull
    const L = ship.L || 5, hb = ship.hb || 0.6;
    if (rnd() < 0.7) return { ship, u: (rnd() - 0.5) * 1.8 * L, v: (rnd() < 0.5 ? -1 : 1) * (hb + 2 + rnd() * 6) };
    return { ship, u: (rnd() < 0.5 ? -1 : 1) * (L + 2 + rnd() * 5), v: (rnd() - 0.5) * 4 };
  }

  // ---------- flight helpers ----------
  function fly(p, tx, ty, tz, v, dt, turn = 2.0, climb = 0.8) {
    const want = yawOf(tx - p.x, tz - p.z), d = wrapA(want - p.yaw);
    p.yaw += clamp(d, -turn * dt, turn * dt); p.roll = -clamp(d * 1.2, -0.8, 0.8);
    p.x += Math.cos(p.yaw) * v * dt; p.z -= Math.sin(p.yaw) * v * dt;
    p.y += (ty - p.y) * Math.min(1, dt * climb); p.pitch = clamp((ty - p.y) * 0.03, -0.5, 0.5);
  }
  const _fp = {}, _a = {}, _b = {}, _c = {};
  function formPos(p, gx, gz, h, clock, out) {
    const c = Math.cos(h), s = Math.sin(h), ph = p.ph, f = 0.8 + 0.4 * ((ph * 2.71) % 1);   // each pilot holds station a little differently
    let ox = p.slot.x + Math.sin(ph * 13.7) * 1.4 + Math.sin(clock * 0.5 * f + ph) * 1.2, oz = p.slot.z + Math.cos(ph * 7.3) * 1.4 + Math.cos(clock * 0.43 * f + ph) * 1.2;
    if (p.role === 'fighter') { ox += Math.sin(clock * 0.35 + ph) * 9; oz += Math.cos(clock * 0.3 + ph * 1.3) * 7; }
    out.x = gx + ox * c - oz * s; out.z = gz + ox * s + oz * c; out.y = p.slot.y + Math.sin(ph * 5.1) * 1.3 + Math.sin(clock * 0.7 * f + ph) * 1;
    out.roll = Math.sin(ph * 3.3) * 0.07 + Math.cos(clock * 0.43 * f + ph) * (p.role === 'fighter' ? 0.35 : 0.12) + Math.sin(clock * 1.9 * f + ph * 2.0) * 0.025;
    out.yaw = -h + Math.sin(ph * 9.1) * 0.035 + Math.sin(clock * 0.43 * f + ph) * 0.06;
  }
  function buildGroup(side, counts, types) {
    const T = { ...TYPES_OF(side), ...(types || {}) }, out = [];
    for (const role of ROLES) for (let k = 0; k < counts[role]; k++) {
      const p = newPlane(T[role], side, role); p.slot = slotFor(role, k, counts[role]);
      const f = Math.max(1, 0.8 * spanOf(T[role]) / 1.3); if (f > 1) { p.slot.x = BLOCK[role] + (p.slot.x - BLOCK[role]) * f; p.slot.z *= f; }   // big bombers fly wider apart
      out.push(p);
    }
    if (out.length) {   // centre the formation so it pivots about the middle
      const cx = out.reduce((s, p) => s + p.slot.x, 0) / out.length, cz = out.reduce((s, p) => s + p.slot.z, 0) / out.length;
      for (const p of out) { p.slot.x -= cx; p.slot.z -= cz; }
    }
    return out;
  }

  // ---------- formations in transit ----------
  const FORMS = new Map();
  function formation(id, side, comp, types) {
    side = normSide(side);
    const key = `${side}:${comp?.F | 0}:${comp?.D | 0}:${comp?.T | 0}:${Object.values(types || {}).join(',')}`;
    let f = FORMS.get(id);
    if (f && f.key === key) return f.group;
    if (!f) {
      const group = new THREE.Group(); group.name = `air-formation-${id}`;
      if (scene) scene.add(group);
      f = { group, layer: makeLayer(group, 'air-planes'), key: '' }; FORMS.set(id, f);
    }
    f.key = key; f.layer.planes.length = 0;
    f.layer.planes.push(...buildGroup(side, repCounts(comp, caps.transit), types));
    return f.group;
  }
  function dropFormation(id) {
    const f = FORMS.get(id); if (!f) return;
    disposeLayer(f.layer); f.group.removeFromParent(); FORMS.delete(id);
  }

  // ---------- attacks ----------
  let simT = 0, vt = 0;
  function attack({ id, container, ships, attackerSide, comp, types, capType: capT, hits = [], fromDir = 0, homeDir = null, cap, lossScale = 1, onHit } = {}) {
    const S = stateFor(container);
    const side = normSide(attackerSide), def = side === 'us' ? 'jp' : 'us';
    const counts = repCounts(comp, caps.attack);
    if (counts.dive + counts.torp < hits.length) counts.dive += hits.length - counts.dive - counts.torp;   // enough bombers to deliver every hit
    const handle = { id, done: false, phase: 'inbound', landed: [] };
    // where the attacking planes are, in world space (the chart pins the strike's label there while the attack plays)
    handle.worldPos = (out) => { const al = A.members.filter(p => p.alive && !p.hidden); if (!al.length) return null; out.set(0, 0, 0); for (const p of al) { out.x += p.x; out.y += p.y; out.z += p.z; } out.multiplyScalar(1 / al.length); return container.localToWorld(out); };
    const A = { id, S, ships, side, def, hits: hits.slice(), fromDir, homeDir, lossScale, onHit, handle, t: 0, at: 0, state: 'in', members: [], cap: [], cx: 0, cz: 0 };
    fleetCenter(ships, A); A.R0 = 320;
    A.gx = A.cx + Math.cos(fromDir) * A.R0; A.gz = A.cz + Math.sin(fromDir) * A.R0; A.h = fromDir + Math.PI;
    A.members = buildGroup(side, counts, types);
    for (const p of A.members) { formPos(p, A.gx, A.gz, A.h, simT, _fp); Object.assign(p, { x: _fp.x, y: _fp.y, z: _fp.z, yaw: _fp.yaw, roll: _fp.roll }); p.A = A; }
    // the defenders' combat air patrol, only over a fleet that has a working flight deck
    const nCap = cap ?? (ships.some(s => s.isCV && s.sinkT == null) ? (def === 'jp' ? 8 : 6) : 0);
    const capType = capT || TYPES_OF(def).fighter;
    for (let k = 0; k < nCap; k++) {
      const p = newPlane(capType, def, 'cap');
      Object.assign(p, { mode: 'cap', r: 34 + (k >> 1) * 14 + (k & 1) * 3, w: ((k >> 1) % 2 ? -1 : 1) * 0.3, ang: (k & 1) * 0.12 + k * 0.8, alt: 26 + (k >> 1) * 7, A });
      p.x = A.cx + Math.cos(p.ang) * p.r; p.z = A.cz + Math.sin(p.ang) * p.r; p.y = p.alt;
      p.yaw = yawOf(-Math.sin(p.ang) * Math.sign(p.w), Math.cos(p.ang) * Math.sign(p.w));
      A.cap.push(p);
    }
    S.layer.planes.push(...A.members, ...A.cap);
    S.attacks.push(A);
    return handle;
  }
  const aliveOf = (list) => list.filter(p => p.alive && p.mode !== 'fall');

  function startAttack(A) {
    A.state = 'attack'; A.at = 0; A.handle.phase = 'attack';
    const live = liveShips(A.ships), carriers = live.filter(s => s.isCV);
    const pool = carriers.length ? carriers : live.length ? live : A.ships;
    // the ships the game says were hit; repeated names mean repeated hits on the same ship
    const used = new Set(), hitShips = [];
    for (const name of A.hits) {
      const cands = A.ships.filter(s => s.name === name);
      const s = cands.find(c => !used.has(c)) || cands[0];
      if (s) { used.add(s); hitShips.push(s); }
    }
    const D = aliveOf(A.members).filter(p => p.role === 'dive'), T = aliveOf(A.members).filter(p => p.role === 'torp'), F = aliveOf(A.members).filter(p => p.role === 'fighter');
    // US hits go to the dive bombers (the torpedo squadrons scored none at Midway); Japanese hits alternate bomb, torpedo
    const dHits = [], tHits = [];
    hitShips.forEach((s, k) => {
      let torp = A.side === 'jp' && k % 2 === 1 && T.length > tHits.length;
      if (!torp && dHits.length >= D.length && T.length > tHits.length) torp = true;
      if (torp || dHits.length < D.length) (torp ? tHits : dHits).push(s);
    });
    const lossOf = (p) => (LOSS[p.type] ?? 0.1) * A.lossScale;
    const missTarget = () => (hitShips.length && rnd() < 0.6) ? hitShips[(rnd() * hitShips.length) | 0] : pool[(rnd() * pool.length) | 0];
    const gap = Math.min(2.4, 30 / Math.max(1, D.length));
    D.forEach((p, i) => {
      Object.assign(p, { mode: 'wait', t0: 5 + i * gap, ang: Math.atan2(p.z - A.cz, p.x - A.cx), hit: null, doomAt: rnd() < lossOf(p) ? rnd() * (5 + i * gap) : null });
    });
    dHits.forEach((s, k) => { const i = Math.min(D.length - 1, Math.floor((k + 0.5) * D.length / dHits.length)); const p = D[i]; p.hit = s; p.doomAt = null; });
    for (const p of D) p.aim = p.hit ? { ship: p.hit, u: (rnd() - 0.5) * (p.hit.L || 5) * 0.6, v: 0 } : missAim(missTarget());
    T.forEach((p, i) => Object.assign(p, { mode: 'tApproach', tside: i % 2 ? 1 : -1, spread: (i >> 1) * 0.14 + (rnd() - 0.5) * 0.08, rad: 105 + (i >> 1) * 9, hit: null, dropped: false, doomAt: rnd() < lossOf(p) ? 3 + rnd() * 15 : null }));
    tHits.forEach((s, k) => { const i = Math.min(T.length - 1, Math.floor((k + 0.5) * T.length / tHits.length)); const p = T[i]; p.hit = s; p.doomAt = null; });
    for (const p of T) p.aim = p.hit ? { ship: p.hit, u: 0, v: 0 } : { ship: missTarget(), u: 0, v: 0 };
    F.forEach((p) => Object.assign(p, { mode: 'dogfight', r: 30 + rnd() * 45, w: (rnd() < 0.5 ? -1 : 1) * (0.4 + rnd() * 0.4), alt: 32 + rnd() * 26, ang: Math.atan2(p.z - A.cz, p.x - A.cx), doomAt: rnd() < lossOf(p) ? 4 + rnd() * 30 : null, chase: null, chaseT: 0 }));
    A.approach = Math.atan2(A.gz - A.cz, A.gx - A.cx);
    // the patrol goes for the attackers that are going to fall, then anyone low and slow
    const doomed = A.members.filter(p => p.doomAt != null).sort((a, b) => a.doomAt - b.doomAt);
    const prey = A.members.filter(p => p.role !== 'fighter');
    A.cap.forEach((c, i) => {
      c.mode = 'capFight'; c.chase = doomed[i] || prey[(rnd() * prey.length) | 0] || null; c.chaseT = 6 + rnd() * 6;
      c.doomAt = F.length && rnd() < 0.2 ? 6 + rnd() * 30 : null;
    });
    // escorts tie up the patrol
    const cl = A.cap.slice();
    F.forEach((p, i) => { if (i % 2 === 0 && cl.length) p.chase = cl[(rnd() * cl.length) | 0]; });
  }

  function impact(A, hitShip, x, z, torpedo) {
    const S = A.S;
    if (hitShip) {
      const y = torpedo ? 0.8 : 2;
      for (let k = 0; k < 5; k++) puff(S, x, y + k, z, 'boom', 3);
      for (let k = 0; k < 3; k++) puff(S, x, y + 1, z, 'flash', 2.5, 2);
      if (torpedo) for (let k = 0; k < 5; k++) puff(S, x, 0.5 + k * 0.6, z, 'geyser', 1.6, 1.2);
      puff(S, x, y + 2, z, 'smoke', 2);
      let f = S.fires.find(f => f.ship === hitShip);
      if (!f) S.fires.push(f = { ship: hitShip, A, rate: 3, acc: 0, fade: null });
      else { f.rate += 2; f.A = A; f.fade = null; }
      A.handle.landed.push(hitShip.name);
      if (A.onHit) try { A.onHit(hitShip.name, torpedo ? 'torpedo' : 'bomb'); } catch (e) { console.error(e); }
    } else {
      for (let k = 0; k < 4; k++) puff(S, x, 0.4 + k * 0.5, z, 'geyser', 1.5, 0.8 + rnd() * 0.4);
      for (let k = 0; k < 3; k++) puff(S, x, 1, z, 'splash', 4);
    }
  }

  function updateMember(A, p, dt) {
    const S = A.S;
    if (p.doomAt != null && A.state === 'attack' && A.at >= p.doomAt && p.mode !== 'fall' && p.mode !== 'pull' && p.mode !== 'dive' && p.mode !== 'form') { p.mode = 'fall'; p.ft = 0; }
    switch (p.mode) {
      case 'regroup': {   // climb out and catch up with the formation, flying (no sliding): a little faster the further behind
        formPos(p, A.gx, A.gz, A.h, simT, _fp);
        const d = Math.hypot(_fp.x - p.x, _fp.z - p.z);
        fly(p, _fp.x, _fp.y, _fp.z, PLANE_V * (1.05 + Math.min(0.4, d / 80)), dt, 1.4, 0.6);
        if (d < 3) { p.mode = 'form'; p.from = { x: p.x, y: p.y, z: p.z, yaw: p.yaw }; p.blend = 0; }
        break;
      }
      case 'form': {
        formPos(p, A.gx, A.gz, A.h, simT, _fp);
        if (p.blend != null && p.blend < 1) {
          p.blend = Math.min(1, p.blend + dt / 5); const e = p.blend * p.blend * (3 - 2 * p.blend);
          p.x = p.from.x + (_fp.x - p.from.x) * e; p.y = p.from.y + (_fp.y - p.from.y) * e; p.z = p.from.z + (_fp.z - p.from.z) * e;
          p.yaw = p.from.yaw + wrapA(_fp.yaw - p.from.yaw) * e;
        } else { p.x = _fp.x; p.y = _fp.y; p.z = _fp.z; p.yaw = _fp.yaw; }
        p.pitch = 0; p.roll = _fp.roll; break;
      }
      case 'wait': {      // circle high over the target ship, then roll in
        const sp = aimXZ(p.aim, _a); p.ang += dt * 0.5; const r = 26;
        fly(p, sp.x + Math.cos(p.ang) * r, 46 + Math.sin(p.ang * 2) * 2, sp.z + Math.sin(p.ang) * r, PLANE_V * 0.8, dt);
        if (A.at >= p.t0) { p.mode = 'dive'; p.k = 0; p.s0 = { x: p.x, y: p.y, z: p.z }; }
        break;
      }
      case 'dive': {
        p.k = Math.min(1, p.k + dt / 3.4); const ap = aimXZ(p.aim, _a);
        const dx = ap.x - p.s0.x, dz = ap.z - p.s0.z, dl = Math.hypot(dx, dz) || 1;
        const ex = ap.x - dx / dl * 3, ez = ap.z - dz / dl * 3;      // release a little short of the target
        const e = 1 - Math.pow(1 - p.k, 1.6);
        const ny = p.s0.y + (9 - p.s0.y) * p.k;
        p.yaw = yawOf(dx, dz); p.pitch = -clamp(Math.atan2(p.s0.y - 9, dl), 0.75, 1.3); p.roll = Math.sin(p.k * 3) * 0.15;
        p.x = p.s0.x + (ex - p.s0.x) * e; p.y = ny; p.z = p.s0.z + (ez - p.s0.z) * e;
        if (p.k >= 1) {
          S.bombs.push({ A, x0: p.x, y0: p.y, z0: p.z, x: p.x, y: p.y, z: p.z, yaw: p.yaw, aim: p.aim, hit: p.hit, t: 0 });
          p.delivered = true; p.mode = 'pull'; p.k = 0;
        }
        break;
      }
      case 'pull': {
        p.k += dt; p.x += Math.cos(p.yaw) * PLANE_V * dt; p.z -= Math.sin(p.yaw) * PLANE_V * dt;
        p.y = Math.min(24, 9 + p.k * 4); p.pitch = 0.4 * Math.max(0, 1 - p.k / 4); p.roll = 0;
        if (p.k > 4) p.mode = A.state === 'out' ? rejoin(A, p) : 'loiter';
        break;
      }
      case 'tApproach': {     // swing out to one bow of the fleet, descending to wave-top height
        const ang = A.approach + p.tside * (0.8 + p.spread), sx = A.cx + Math.cos(ang) * p.rad, sz = A.cz + Math.sin(ang) * p.rad;
        fly(p, sx, 5, sz, PLANE_V * 0.9, dt, 2.0, 0.6);
        if (Math.hypot(sx - p.x, sz - p.z) < 14) p.mode = 'tRun';
        break;
      }
      case 'tRun': {
        if (!p.dropped) {
          const ap = aimXZ(p.aim, _a);
          fly(p, ap.x, 3.5, ap.z, PLANE_V * 0.7, dt, 1.3, 1.2);
          if (Math.hypot(ap.x - p.x, ap.z - p.z) < 26) {
            p.dropped = true; p.delivered = true; p.k = 0;
            const t = { A, x: p.x, z: p.z, yaw: p.yaw, hit: p.hit, aim: p.aim, t: 0 };
            if (!p.hit) {      // run toward a point ahead of or astern the ship, so the torpedo crosses its track
              const s = p.aim.ship, L = s.L || 5; shipPt(s, (rnd() < 0.5 ? 1 : -1) * (L * 1.4 + 3 + rnd() * L), 0, _b);
              t.yaw = yawOf(_b.x - p.x, _b.z - p.z);
            }
            S.torps.push(t);
          }
        } else {
          p.k += dt; p.x += Math.cos(p.yaw) * PLANE_V * 0.75 * dt; p.z -= Math.sin(p.yaw) * PLANE_V * 0.75 * dt;
          p.y += (12 - p.y) * Math.min(1, dt); p.pitch = 0.15; p.roll *= 0.9;
          if (p.k > 6) p.mode = A.state === 'out' ? rejoin(A, p) : 'loiter';
        }
        break;
      }
      case 'dogfight': {      // escorts weave over the fleet and go after the patrol
        const c = p.chase;
        if (c && c.alive && c.mode !== 'fall' && !c.hidden) {
          fly(p, c.x - Math.cos(c.yaw) * 6, c.y + 2, c.z + Math.sin(c.yaw) * 6, PLANE_V * 1.15, dt, 2.8, 1.2);
          p.chaseT = (p.chaseT || 0) + dt; if (p.chaseT > 14) { p.chase = null; p.chaseT = 0; }
        } else {
          p.ang += dt * p.w; const r = p.r + Math.sin(simT * 0.7 + p.ph) * 12;
          fly(p, A.cx + Math.cos(p.ang) * r, p.alt + Math.sin(simT + p.ph) * 6, A.cz + Math.sin(p.ang) * r, PLANE_V * 1.1, dt, 2.6);
          p.chaseT = (p.chaseT || 0) + dt;
          if (p.chaseT > 10 && A.cap.length && rnd() < dt * 0.3) { const cl = aliveOf(A.cap).filter(c => c.mode === 'capFight'); if (cl.length) { p.chase = cl[(rnd() * cl.length) | 0]; p.chaseT = 0; } }
        }
        break;
      }
      case 'loiter': {
        p.ang = (p.ang || Math.atan2(p.z - A.cz, p.x - A.cx)) + dt * 0.35;
        fly(p, A.cx + Math.cos(p.ang) * 85, 24, A.cz + Math.sin(p.ang) * 85, PLANE_V * 0.8, dt);
        break;
      }
      case 'fall': {
        p.ft += dt; p.x += Math.cos(p.yaw) * PLANE_V * 0.55 * dt; p.z -= Math.sin(p.yaw) * PLANE_V * 0.55 * dt;
        p.y -= (4 + p.ft * 7) * dt; p.roll += dt * 4; p.pitch = Math.max(-1.0, p.pitch - dt * 0.6);
        if (rnd() < dt * 10) puff(S, p.x, p.y, p.z, 'trail', 0.5);
        if (rnd() < dt * 4) puff(S, p.x, p.y, p.z, 'fire', 0.3);
        if (p.y <= 0.6) { for (let k = 0; k < 3; k++) puff(S, p.x, 1, p.z, 'splash', 2); p.alive = false; }
        break;
      }
    }
  }
  function rejoin(A, p) { return 'regroup'; } // fly to the slot (see 'regroup'), then hold it

  function updateCap(A, p, dt) {
    const S = A.S;
    if (p.doomAt != null && A.state === 'attack' && A.at >= p.doomAt && p.mode === 'capFight') { p.mode = 'fall'; p.ft = 0; }
    switch (p.mode) {
      case 'cap': {
        const busy = A.state === 'in' && Math.hypot(A.gx - A.cx, A.gz - A.cz) < 230;
        p.ang += dt * p.w * (busy ? 1.6 : 1); const r = p.r * (busy ? 1.4 : 1);
        fly(p, A.cx + Math.cos(p.ang + 0.4 * Math.sign(p.w)) * r, p.alt + (busy ? 12 : 0) + Math.sin(simT + p.ph) * 1.2, A.cz + Math.sin(p.ang + 0.4 * Math.sign(p.w)) * r, PLANE_V * 0.9, dt, 2.2);
        break;
      }
      case 'capFight': {
        const c = p.chase;
        if (c && c.alive && c.mode !== 'fall' && !c.hidden && p.chaseT > 0) {
          p.chaseT -= dt;
          fly(p, c.x - Math.cos(c.yaw) * 5, c.y + 1.5, c.z + Math.sin(c.yaw) * 5, PLANE_V * 1.2, dt, 3.0, 1.4);
        } else {
          const prey = aliveOf(A.members).filter(q => q.role !== 'fighter' && q.mode !== 'form' && q.mode !== 'loiter');
          const any = prey.length ? prey : aliveOf(A.members).filter(q => q.mode !== 'form');
          if (any.length && A.state === 'attack') { p.chase = any[(rnd() * any.length) | 0]; p.chaseT = 6 + rnd() * 6; }
          else { p.mode = 'cap'; p.ang = Math.atan2(p.z - A.cz, p.x - A.cx); }
        }
        break;
      }
      case 'land': {        // back aboard: line up astern of a working carrier and touch down
        const s = p.deck;
        if (!s || s.sinkT != null) { p.mode = 'leave'; break; }
        if (!p.final) {
          shipPt(s, -(s.L || 10) - 14, 0, _a); fly(p, _a.x, 5, _a.z, PLANE_V * 0.8, dt, 2.2, 1);
          if (Math.hypot(_a.x - p.x, _a.z - p.z) < 6) p.final = true;
        } else {
          shipPt(s, 0, 0, _a); fly(p, _a.x, 1.9, _a.z, PLANE_V * 0.55, dt, 3, 1.5);
          if (Math.hypot(_a.x - p.x, _a.z - p.z) < 3) { p.hidden = true; p.mode = 'down'; }
        }
        break;
      }
      case 'leave': {
        p.ang = Math.atan2(p.z - A.cz, p.x - A.cx);
        fly(p, A.cx + Math.cos(p.ang) * 600, 30, A.cz + Math.sin(p.ang) * 600, PLANE_V, dt);
        if (Math.hypot(p.x - A.cx, p.z - A.cz) > 380) { p.hidden = true; p.mode = 'down'; }
        break;
      }
      case 'fall': updateMember(A, p, dt); break;
    }
  }

  function endAttack(A) {
    A.state = 'out'; A.handle.phase = 'egress'; A.ot = 0;
    // the survivors gather where they are, beyond the screen, and head for home (not back across the fleet toward the launch bearing)
    const al = aliveOf(A.members); let mx = A.cx, mz = A.cz;
    if (al.length) { mx = al.reduce((s, p) => s + p.x, 0) / al.length; mz = al.reduce((s, p) => s + p.z, 0) / al.length; }
    A.h = (A.homeDir ?? A.fromDir) + (rnd() - 0.5) * 0.2; A.gx = mx; A.gz = mz;
    for (const p of aliveOf(A.members)) {
      if (p.hit && !p.delivered) continue;               // still carrying a hit: finish the run first
      if (p.mode === 'dive' || p.mode === 'pull' || (p.mode === 'tRun' && p.dropped)) continue;
      p.mode = rejoin(A, p);
    }
  }

  function stepAttack(A, dt) {
    A.t += dt;
    fleetCenter(A.ships, _c);
    A.cx = _c.x; A.cz = _c.z;
    if (A.state === 'in') {
      const dx = A.cx - A.gx, dz = A.cz - A.gz, l = Math.hypot(dx, dz) || 1;
      const d = wrapA(Math.atan2(dz, dx) - A.h); A.h += clamp(d, -0.3 * dt, 0.3 * dt);
      A.gx += Math.cos(A.h) * PLANE_V * dt; A.gz += Math.sin(A.h) * PLANE_V * dt;
      if (l < 140) startAttack(A);
    } else if (A.state === 'attack') {
      A.at += dt;
      const busy = aliveOf(A.members).some(p => p.role !== 'fighter' && p.mode !== 'loiter');
      const flying = A.S.bombs.some(b => b.A === A) || A.S.torps.some(t => t.A === A && !t.done);
      const pendingHit = aliveOf(A.members).some(p => p.hit && !p.delivered);
      if ((A.at > 20 && !busy && !flying) || (A.at > 85 && !pendingHit && !flying)) endAttack(A);
    } else if (A.state === 'out') {
      A.ot += dt;
      A.gx += Math.cos(A.h) * PLANE_V * 0.9 * dt; A.gz += Math.sin(A.h) * PLANE_V * 0.9 * dt;
      // stragglers that were still busy rejoin once they are free
      for (const p of aliveOf(A.members)) if (!(p.hit && !p.delivered) && (p.mode === 'loiter' || p.mode === 'dogfight' || p.mode === 'wait' || p.mode === 'tApproach')) p.mode = rejoin(A, p);
      const away = Math.hypot(A.gx - A.cx, A.gz - A.cz) > 360 && aliveOf(A.members).every(p => p.mode === 'form');
      if (away || !aliveOf(A.members).length || A.ot > 90) {
        for (const p of A.members) p.hidden = true;
        if (A.state === 'out') { A.state = 'recover'; A.handle.phase = 'recover'; }
      }
    }
    if (A.state === 'out' && !A.capHome) {       // patrol goes home once the raid is over
      A.capHome = true;
      const struck = new Set(A.handle.landed), decks = liveShips(A.ships).filter(s => s.isCV && !struck.has(s.name));   // burning decks take no one
      A.cap.forEach((p, i) => { if (p.alive && p.mode !== 'fall') { p.deck = decks[i % Math.max(1, decks.length)]; p.final = false; p.mode = p.deck ? 'land' : 'leave'; p.landAt = A.t + 6 + i * 3.5; } });
    }
    // anti-aircraft fire while the raid is overhead
    const near = A.state === 'attack' || (A.state === 'in' && Math.hypot(A.gx - A.cx, A.gz - A.cz) < 200) || (A.state === 'out' && A.ot < 8);
    if (near) {
      const S = A.S, live = liveShips(A.ships);
      if (rnd() < dt * 10) {
        const tg = aliveOf(A.members).filter(p => !p.hidden && Math.hypot(p.x - A.cx, p.z - A.cz) < 150);
        let x, y, z;
        if (tg.length && rnd() < 0.65) { const p = tg[(rnd() * tg.length) | 0]; const lead = 2 + rnd() * 5;
          x = p.x + Math.cos(p.yaw) * lead + (rnd() - 0.5) * 12; y = Math.max(4, p.y + (rnd() - 0.5) * 8); z = p.z - Math.sin(p.yaw) * lead + (rnd() - 0.5) * 12; }
        else { x = A.cx + (rnd() - 0.5) * 120; y = 14 + rnd() * 36; z = A.cz + (rnd() - 0.5) * 120; }
        puff(S, x, y, z, 'flak', 1); if (rnd() < 0.5) puff(S, x, y, z, 'flash', 0.3, 0.8);
      }
      if (live.length && rnd() < dt * 6) {     // gun flashes along the ships' decks
        const s = live[(rnd() * live.length) | 0]; shipPt(s, (rnd() - 0.5) * 1.6 * (s.L || 5), (rnd() < 0.5 ? -1 : 1) * (s.hb || 0.6) * 0.8, _a);
        puff(S, _a.x, 1.4 + rnd() * 0.6, _a.z, 'flash', 0.2, 0.5);
      }
    }
    for (const p of A.members) if (p.alive && !p.hidden) updateMember(A, p, dt);
    for (const p of A.cap) if (p.alive && !p.hidden) {
      if (p.mode === 'land' && A.t < p.landAt) { p.ang = (p.ang || 0) + dt * p.w; fly(p, A.cx + Math.cos(p.ang) * p.r, p.alt * 0.6, A.cz + Math.sin(p.ang) * p.r, PLANE_V * 0.8, dt, 2.2); continue; }
      updateCap(A, p, dt);
    }
    if (A.state === 'recover' && A.cap.every(p => !p.alive || p.hidden)) {
      A.state = 'done'; A.handle.done = true; A.handle.phase = 'done';
      for (const f of A.S.fires) if (f.A === A) f.fade = 0;
    }
    if (A.t > 300 && !A.handle.done) { A.state = 'done'; A.handle.done = true; A.handle.phase = 'done'; for (const f of A.S.fires) if (f.A === A) f.fade = 0; }
  }

  function stepContainer(S, dt) {
    for (const A of S.attacks) if (!A.handle.done) stepAttack(A, dt);
    for (let i = S.attacks.length - 1; i >= 0; i--) {
      const A = S.attacks[i]; if (!A.handle.done) continue;
      const gone = new Set([...A.members, ...A.cap]);
      S.layer.planes = S.layer.planes.filter(p => !gone.has(p));
      S.attacks.splice(i, 1);
    }
    for (let i = S.layer.planes.length - 1; i >= 0; i--) if (!S.layer.planes[i].alive) S.layer.planes.splice(i, 1);
    // bombs fall onto the (moving) aim point
    for (let i = S.bombs.length - 1; i >= 0; i--) {
      const b = S.bombs[i]; b.t += dt; const k = Math.min(1, b.t / 0.55), ap = aimXZ(b.aim, _a);
      b.x = b.x0 + (ap.x - b.x0) * k; b.z = b.z0 + (ap.z - b.z0) * k; b.y = b.y0 * (1 - k * k) + (b.hit ? 1.6 : 0) * k * k;
      if (k >= 1) { S.bombs.splice(i, 1); impact(b.A, b.hit, ap.x, ap.z, false); }
    }
    for (let i = S.torps.length - 1; i >= 0; i--) {
      const t = S.torps[i]; t.t += dt;
      if (t.hit) {
        const s = t.hit, d = wrapA(yawOf(s.x - t.x, s.z - t.z) - t.yaw); t.yaw += clamp(d, -dt * 2.5, dt * 2.5);
        if (inHull(s, t.x, t.z, 0.5) || t.t > 10) { S.torps.splice(i, 1); impact(t.A, s, t.t > 10 ? s.x : t.x, t.t > 10 ? s.z : t.z, true); continue; }
      }
      t.x += Math.cos(t.yaw) * 8 * dt; t.z -= Math.sin(t.yaw) * 8 * dt;
      if (rnd() < dt * 12) puff(S, t.x, 0.3, t.z, 'wake', 0.4);
      if (t.t > 12) S.torps.splice(i, 1);
    }
    // hit ships burn while the raid is on, then the fires die down (the game draws lasting damage itself)
    for (let i = S.fires.length - 1; i >= 0; i--) {
      const f = S.fires[i];
      let rate = f.rate;
      if (f.fade != null) { f.fade += dt; rate *= Math.max(0, 1 - f.fade / 25); if (f.fade > 25) { S.fires.splice(i, 1); continue; } }
      f.acc += dt * rate;
      while (f.acc > 1) {
        f.acc--; const s = f.ship; shipPt(s, (rnd() - 0.5) * 1.4 * (s.L || 5), (rnd() - 0.5) * (s.hb || 0.6), _a);
        puff(S, _a.x, 3, _a.z, 'smoke');
        if (rnd() < 0.7) puff(S, _a.x, 1.9, _a.z, 'fire', 1);
      }
    }
  }

  function renderOrd(S) {
    let n = 0; const m = S.ord;
    for (const b of S.bombs) { if (n >= 64) break; _eu.set(0, b.yaw, -1.1, 'YZX'); _q.setFromEuler(_eu); _m4.compose(_v3.set(b.x, b.y, b.z), _q, _s3.set(0.7, 0.1, 0.1)); m.setMatrixAt(n++, _m4); }
    for (const t of S.torps) { if (n >= 64) break; _eu.set(0, t.yaw, 0, 'YZX'); _q.setFromEuler(_eu); _m4.compose(_v3.set(t.x, 0.12, t.z), _q, _s3.set(1.5, 0.08, 0.08)); m.setMatrixAt(n++, _m4); }
    m.count = n; m.instanceMatrix.needsUpdate = true;
  }

  function update(dtSim = 0, dtReal = 0, t = 0) {
    dtSim = Math.max(0, +dtSim || 0); dtReal = Math.max(0, +dtReal || 0);
    propTime.value = (propTime.value + dtReal) % 1000;
    // effects age on a "visual" clock: frozen when paused, never much faster or slower than real time
    const vdt = dtSim > 0 ? clamp(dtSim, dtReal * 0.8, Math.max(dtReal * 3, 1e-4)) : 0;
    vt += vdt;
    let rem = Math.min(dtSim, 120);
    while (rem > 1e-6) { const h = Math.min(rem, 0.1); rem -= h; simT += h; for (const S of CS.values()) stepContainer(S, h); }
    for (const S of CS.values()) { updatePuffs(S, vdt); renderLayer(S.layer); renderOrd(S); }
    for (const f of FORMS.values()) {
      for (const p of f.layer.planes) { formPos(p, 0, 0, 0, vt, _fp); p.x = _fp.x; p.y = _fp.y; p.z = _fp.z; p.yaw = _fp.yaw; p.roll = _fp.roll; p.pitch = 0; }
      renderLayer(f.layer);
    }
  }

  function dispose() {
    for (const c of [...CS.keys()]) clearFor(c);
    for (const id of [...FORMS.keys()]) dropFormation(id);
    for (const k in GEO) GEO[k].dispose();
    planeMat.dispose(); puffGeo.dispose(); puffMat.dispose(); ordGeo.dispose(); ordMat.dispose();
  }

  /** the propellers' clock, for a view that draws these models itself and never calls update() */
  const spin = t => { propTime.value = t % 1000; };
  return { formation, dropFormation, attack, update, clearFor, dispose, model, instanced, geoOf, spanOf, spin,
    _planes: () => [...CS.values()].flatMap(S => S.layer.planes.filter(p => p.alive && !p.hidden).map(p => ({ type: p.type, role: p.role, mode: p.mode, x: p.x, y: p.y, z: p.z, hit: p.hit ? p.hit.name : null }))),
    // read-only views for debugging and tests
    _debug: () => ({ containers: CS.size, formations: FORMS.size, attacks: [...CS.values()].flatMap(S => S.attacks.map(A => ({ id: A.id, state: A.state, at: +A.at.toFixed(1), alive: aliveOf(A.members).length, cap: aliveOf(A.cap).length, modes: A.members.concat(A.cap).reduce((m, p) => (p.alive && (m[p.role + ':' + p.mode] = (m[p.role + ':' + p.mode] || 0) + 1), m), {}), torps: S.torps.length, landed: A.handle.landed.slice() }))) }) };
}
