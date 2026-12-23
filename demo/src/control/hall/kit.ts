// WHAT: the map, the colours and the small helpers of the 3D payment hall.
// WHY: every other file in this folder needs the same places and shapes, so they live here once.
// SAFE TO CHANGE: COLOR. If you move a place in PLACE, the belts and the camera follow it.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const COLOR = {
  field: 0xcfd2cf, floor: 0xb3b7b4, // Daylight and concrete.
  wall: 0xf1f2ee, shade: 0xc5cac6, steel: 0x7d8583, dark: 0x3b4344, deck: 0x3d4446, dead: 0x4b4d4b, // Painted panels, metal, rubber, and a burnt building.
  pine: 0x2f6655, rust: 0xc2572b, wood: 0xb98a55, act: 0xffc400, lamp: 0xffe3a3, // Paint, pallets, safety yellow, and light behind a window.
  move: 0xcf9c60, wait: 0xffc400, paid: 0x17a67f, bad: 0xdd3a2a, doubt: 0xc9379a, good: 0x35d39a, // What the parcel colours mean, and the "all fine" light.
};
export const HUE: Record<string, number> = { alpha: 0x3a7a66, bravo: 0xc9622f, cosmos: 0xeceee8, delta: 0xdba526, echo: 0x66706d }; // The paint of each gateway.

export const GATEWAYS = ["alpha", "bravo", "cosmos", "delta", "echo"]; // Order from back to front.
export const GAP = 7.4; // Distance between two gateways.
export const laneZ = (name: string) => (Math.max(0, GATEWAYS.indexOf(name)) - 2) * GAP;
export const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const BELT_Y = 0.95; // Height of a parcel on a belt.
export const PLACE = {
  shop: v(-23, BELT_Y, 0), gate: v(-16, BELT_Y, 0), hub: v(-9, BELT_Y, 0), // The way in.
  vault: v(26, BELT_Y, 0), scale: v(27, 0, 14), // Where paid money ends.
  kafka: v(-11, 0, 15.5), redis: v(-9, 0, -8), drone: v(-1.5, 0.5, 17), // Helpers.
  track: v(0, 0, 46), // The experiment pads, away from the hall.
};
export const door = (g: string) => v(4.6, BELT_Y, laneZ(g)); // Front of a gateway.
export const chute = (g: string) => v(4.2, BELT_Y, laneZ(g) + 2.9); // Where a failed payment leaves.
export const above = (g: string) => v(7.5, 9.4, laneZ(g)); // Where a payment with an unknown result floats.

export const SLOTS = 36; // Places in one waiting rack: 6 wide, 2 deep, 3 high.
export const slot = (g: string, i: number) => v(12.6 + Math.floor(i / 6) % 2 * 1.05, 0.75 + Math.floor(i / 12) * 1.15, laneZ(g) - 2.45 + (i % 6) * 0.98);

const lanes = new Map<string, THREE.CubicBezierCurve3>(); // The belt from the router to each gateway.
export function lane(g: string) {
  if (!lanes.has(g)) {
    const end = door(g), start = v(PLACE.hub.x + 1.6, BELT_Y, laneZ(g) * 0.09);
    lanes.set(g, new THREE.CubicBezierCurve3(start, v(-1, BELT_Y, start.z), v(-3.5, BELT_Y, end.z), end));
  }
  return lanes.get(g)!;
}

// ---------- Movement ----------
export const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));
export const ease = (t: number) => t * t * (3 - 2 * t); // Slow start, slow end.
export const near = (speed: number, dt: number) => 1 - Math.exp(-speed * dt); // How far to glide towards a goal in this frame, at any frame rate.
export const chance = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); }; // A repeatable "random" number, so the same building always breaks the same way.

// ---------- Shapes ----------
export class Model { // Collects many coloured shapes into one mesh, so a detailed building costs one draw.
  private parts: THREE.BufferGeometry[] = [];
  constructor(private grounded = true) {} // false = it does not stand on the floor, so its lower half is not darker.

  add(shape: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = shape.index ? shape.toNonIndexed() : shape.clone(), c = new THREE.Color(color);
    g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
    const p = g.getAttribute("position"), out = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const k = this.grounded ? 0.74 + 0.26 * clamp(p.getY(i) / 1.4) : 1; out.set([c.r * k, c.g * k, c.b * k], i * 3); } // Darker near the floor, like a real corner.
    g.setAttribute("color", new THREE.BufferAttribute(out, 3));
    g.deleteAttribute("uv");
    this.parts.push(g);
    return this;
  }
  box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, ry = 0) { return this.add(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z, 0, ry); } // Stands on y.
  tube(r: number, h: number, color: number, x = 0, y = 0, z = 0, top = r, sides = 20) { return this.add(new THREE.CylinderGeometry(top, r, h, sides), color, x, y + h / 2, z); } // Stands on y.
  rod(a: number[], b: number[], r: number, color: number) { // A round bar between two points.
    const from = v(a[0], a[1], a[2]), to = v(b[0], b[1], b[2]);
    return this.add(new THREE.TubeGeometry(new THREE.LineCurve3(from, to), 1, r, 6), color);
  }
  pipe(points: number[][], r: number, color: number) { return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(([x, y, z]) => v(x, y, z)), false, "catmullrom", 0.15), points.length * 6, r, 8), color); }

  join(ready: THREE.BufferGeometry) { this.parts.push(ready); return this; } // Adds a finished model.
  shape() { return mergeGeometries(this.parts)!; }
  mesh(material: THREE.Material = PAINT) {
    const m = new THREE.Mesh(this.shape(), material);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}
export const PAINT = new THREE.MeshLambertMaterial({ vertexColors: true }); // One material for all solid shapes.
export const THIN = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); // For plates without thickness.
export const glow = (color: number) => new THREE.MeshBasicMaterial({ color }); // Lamps: never in shadow.

export function person(m: Model, x: number, z: number, turn = 0, vest: number = COLOR.act) { // A worker, to show how big things are.
  const at = (dx: number, dz: number): [number, number] => [x + dx * Math.cos(turn) + dz * Math.sin(turn), z - dx * Math.sin(turn) + dz * Math.cos(turn)];
  for (const s of [-0.13, 0.13]) { const [lx, lz] = at(0, s); m.tube(0.1, 0.72, COLOR.dark, lx, 0, lz, 0.12, 8); const [ax, az] = at(0.08, s * 2.4); m.tube(0.07, 0.62, vest, ax, 0.76, az, 0.08, 8); }
  m.tube(0.24, 0.68, vest, x, 0.7, z, 0.2, 12).tube(0.245, 0.09, COLOR.wall, x, 0.92, z, 0.24, 12);
  m.add(new THREE.SphereGeometry(0.17, 12, 10), 0xb97f58, x, 1.55, z).add(new THREE.SphereGeometry(0.2, 12, 6, 0, Math.PI * 2, 0, 1.5), COLOR.wall, x, 1.59, z);
}
export function pallet(m: Model, x: number, y: number, z: number, w = 1.2, d = 1.2) { // Boards on three blocks.
  for (const i of [-1, 0, 1]) m.box(w, 0.1, 0.12, COLOR.wood, x, y, z + i * (d / 2 - 0.07));
  for (let i = 0; i < 5; i++) m.box(w / 5 - 0.05, 0.05, d, i % 2 ? COLOR.wood : 0xc79a64, x + (i - 2) * (w / 5), y + 0.1, z);
}

let arrows: THREE.CanvasTexture | null = null;
function arrowPicture() { // The moving arrows on a belt, drawn once.
  if (arrows) return arrows;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const p = c.getContext("2d")!;
  p.strokeStyle = "#fff"; p.lineWidth = 7; p.lineCap = p.lineJoin = "round";
  p.beginPath(); p.moveTo(24, 14); p.lineTo(40, 32); p.lineTo(24, 50); p.stroke();
  p.lineWidth = 2; p.globalAlpha = 0.35; p.beginPath(); p.moveTo(1, 0); p.lineTo(1, 64); p.moveTo(33, 0); p.lineTo(33, 64); p.stroke(); // Seams in the rubber.
  arrows = new THREE.CanvasTexture(c);
  arrows.wrapS = THREE.RepeatWrapping;
  arrows.anisotropy = 4;
  return arrows;
}

export class Belt { // A flat belt that follows a curve. Its arrows show that it is running.
  group = new THREE.Group();
  speed = 0; // Now.
  goal = 0; // Wanted. 0 stops the belt.
  private map: THREE.Texture;
  private marks: THREE.MeshBasicMaterial;
  private tint = new THREE.Color(COLOR.shade);

  constructor(curve: THREE.Curve<THREE.Vector3>, width = 1.5, bare = 0) { // bare = the first part without rails, where belts split.
    const length = curve.getLength(), n = Math.max(2, Math.ceil(length * 1.5));
    this.map = arrowPicture().clone();
    this.marks = new THREE.MeshBasicMaterial({ map: this.map, transparent: true, color: COLOR.shade, opacity: 0.8, depthWrite: false });
    const m = new Model(), plates = new Model();
    for (const s of [-1, 1]) plates.add(this.rail(curve, n, s * (width / 2 + 0.08), 0.22, 0.6, bare), COLOR.act).add(this.rail(curve, n, s * (width / 2 + 0.1), 0.08, 0.24, bare), COLOR.dark); // Yellow side rails.
    for (let i = 0, legs = Math.max(1, Math.round(length / 1.6)); i <= legs; i++) { // Rollers, feet and bolts.
      if (i / legs < bare) continue;
      const p = curve.getPointAt(i / legs), t = curve.getTangentAt(i / legs), turn = Math.atan2(-t.z, t.x);
      for (const s of [-1, 1]) {
        const x = p.x - t.z * s * (width / 2 + 0.12), z = p.z + t.x * s * (width / 2 + 0.12);
        m.box(0.14, 0.4, 0.14, COLOR.dark, x, 0, z, turn).box(0.34, 0.05, 0.3, COLOR.steel, x, 0, z, turn).box(0.09, 0.09, 0.1, COLOR.wall, x, 0.36, z, turn);
      }
    }
    this.group.add(m.mesh(), plates.mesh(THIN));
    this.group.add(this.strip(curve, n, width, 0.5, new THREE.MeshLambertMaterial({ color: COLOR.deck }), length)); // The dark belt.
    this.group.add(this.strip(curve, n, width * 0.8, 0.53, this.marks, length)); // The arrows.
  }

  private strip(curve: THREE.Curve<THREE.Vector3>, n: number, width: number, y: number, material: THREE.Material, length: number) {
    const at: number[] = [], uv: number[] = [], order: number[] = [], side = v(0, 0, 0);
    for (let i = 0; i <= n; i++) {
      const p = curve.getPointAt(i / n), t = curve.getTangentAt(i / n);
      side.set(-t.z, 0, t.x).normalize().multiplyScalar(width / 2); // Points to the right of the way.
      at.push(p.x - side.x, y, p.z - side.z, p.x + side.x, y, p.z + side.z);
      uv.push((i / n) * length / 1.3, 0, (i / n) * length / 1.3, 1);
      if (i < n) order.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(order);
    g.computeVertexNormals();
    material.side = THREE.DoubleSide; // Seen from both sides, so the winding does not matter.
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    return mesh;
  }

  private rail(curve: THREE.Curve<THREE.Vector3>, n: number, side: number, low: number, high: number, bare: number) { // An upright plate along the belt.
    const at: number[] = [];
    let last: number[] | null = null;
    for (let i = Math.ceil(bare * n); i <= n; i++) {
      const p = curve.getPointAt(i / n), t = curve.getTangentAt(i / n), now = [p.x - t.z * side, p.z + t.x * side];
      if (last) at.push(last[0], low, last[1], now[0], low, now[1], last[0], high, last[1], now[0], low, now[1], now[0], high, now[1], last[0], high, last[1]);
      last = now;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(new Array((at.length / 3) * 2).fill(0), 2));
    g.computeVertexNormals();
    return g;
  }

  update(dt: number, stopped: boolean) {
    this.speed += (this.goal - this.speed) * near(3, dt);
    this.map.offset.x = (this.map.offset.x - this.speed * dt) % 1;
    this.marks.color.lerp(this.tint.set(stopped ? COLOR.bad : COLOR.shade), near(5, dt)); // Red arrows: closed.
  }
}

// ---------- Sparks and smoke ----------
type Bit = { at: THREE.Vector3; go: THREE.Vector3; age: number; life: number; size: number; smoke: boolean };

export class Bits { // Flying pieces. They only exist while something breaks or is repaired.
  private bits: Bit[] = [];
  private sparks: THREE.InstancedMesh;
  private smoke: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    this.sparks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffb020 }), 220);
    this.smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: 0x6f7270 }), 90);
    for (const m of [this.sparks, this.smoke]) { m.frustumCulled = false; m.count = 0; scene.add(m); }
  }

  burst(at: THREE.Vector3, sparks: number, smoke: number, force = 1) {
    for (let i = 0; i < sparks + smoke; i++) {
      const cloud = i >= sparks, a = Math.random() * Math.PI * 2, out = Math.random() * (cloud ? 2.4 : 7) * force;
      this.bits.push({
        at: at.clone().add(v(Math.cos(a) * 1.2, Math.random() * 3, Math.sin(a) * 1.2)), go: v(Math.cos(a) * out, (cloud ? 1.2 : 5) * (0.4 + Math.random()) * force, Math.sin(a) * out),
        age: 0, life: cloud ? 1.6 + Math.random() * 1.6 : 0.6 + Math.random() * 0.9, size: cloud ? 0.6 + Math.random() * 0.9 : 0.1 + Math.random() * 0.13, smoke: cloud,
      });
    }
  }

  update(dt: number) {
    let s = 0, c = 0;
    this.bits = this.bits.filter((b) => (b.age += dt) < b.life);
    for (const b of this.bits) {
      const t = b.age / b.life;
      if (b.smoke) b.go.multiplyScalar(1 - near(1.2, dt)); else b.go.y -= 14 * dt; // Smoke slows down, sparks fall.
      b.at.addScaledVector(b.go, dt);
      if (b.at.y < 0.1) { b.at.y = 0.1; b.go.y *= -0.35; } // Bounce on the floor.
      this.dummy.position.copy(b.at);
      this.dummy.rotation.set(b.age * 6, b.age * 5, 0);
      this.dummy.scale.setScalar(b.size * (b.smoke ? Math.sin(Math.PI * Math.sqrt(t)) : 1 - t));
      this.dummy.updateMatrix();
      if (b.smoke && c < 90) this.smoke.setMatrixAt(c++, this.dummy.matrix);
      if (!b.smoke && s < 220) this.sparks.setMatrixAt(s++, this.dummy.matrix);
    }
    this.sparks.count = s; this.smoke.count = c;
    this.sparks.instanceMatrix.needsUpdate = this.smoke.instanceMatrix.needsUpdate = true;
  }
}
