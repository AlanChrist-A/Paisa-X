// WHAT: the short blocky people of the town: the payment itself (yellow hoodie, its card above its head), its copy, and the crowd.
// HOW: a box head, a box body, and straight arms and legs that swing from the hip. No knees: that gives the stiff toy walk.
// SAFE TO CHANGE: the clothes in CROWD, and the numbers in `swing`.
import * as THREE from "three";
import { chance, COLOR, Model, PAINT } from "./kit";
import { plastic, print } from "./parcels";

const LEG = 0.72, BODY = 0.8, HEAD = 0.6, INK = 0x1c1f20, WHITE = 0xffffff; // Heights.
const SHAPE = { // One of each piece. White pieces get their colour per person.
  leg: (c = WHITE) => new Model(false).soft(0.42, LEG - 0.14, 0.41, c, 0, 0.14 - LEG),
  shoe: () => new Model(false).soft(0.54, 0.22, 0.43, WHITE, 0.05, -LEG),
  arm: (c = WHITE) => new Model(false).soft(0.4, BODY - 0.16, 0.38, c, 0, 0.32 - BODY),
  hand: (c = WHITE) => new Model(false).soft(0.36, 0.24, 0.35, c, 0, 0.12 - BODY),
  body: (c = WHITE) => new Model(false).soft(0.44, BODY, 0.84, c, 0, LEG),
  head: (c = WHITE) => new Model(false).soft(0.62, HEAD, 0.66, c, 0, LEG + BODY, 0, 0.13),
  hair: (c = WHITE) => new Model(false).soft(0.68, 0.24, 0.72, c, -0.02, LEG + BODY + HEAD - 0.12, 0, 0.08).soft(0.2, 0.36, 0.72, c, -0.28, LEG + BODY + 0.22, 0, 0.06),
};
const HIP = LEG, SHOULDER = LEG + BODY - 0.1, WIDE = { leg: 0.21, arm: 0.63 }; // Where the limbs turn.

const faces: Record<string, THREE.Texture> = {};
function face(kind: "calm" | "huss") { // A printed face. Calm: two dots and a smile. Huss: clenched eyes and an open mouth.
  if (faces[kind]) return faces[kind];
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const p = c.getContext("2d")!;
  p.fillStyle = p.strokeStyle = "#16181a"; p.lineCap = p.lineJoin = "round"; p.lineWidth = 6;
  if (kind === "calm") {
    for (const x of [44, 84]) { p.beginPath(); p.ellipse(x, 50, 6.5, 10, 0, 0, 7); p.fill(); }
    p.beginPath(); p.arc(64, 62, 24, 0.55, Math.PI - 0.55); p.stroke();
  } else {
    p.beginPath(); p.moveTo(28, 34); p.lineTo(52, 46); p.lineTo(28, 56); p.moveTo(100, 34); p.lineTo(76, 46); p.lineTo(100, 56); p.stroke();
    p.beginPath(); p.ellipse(64, 86, 25, 21, 0, 0, 7); p.fill();
    p.fillStyle = "#fff"; p.fillRect(47, 69, 34, 8); p.fillStyle = "#d8453a"; p.beginPath(); p.ellipse(64, 98, 14, 7, 0, 0, 7); p.fill();
  }
  faces[kind] = new THREE.CanvasTexture(c); faces[kind].colorSpace = THREE.SRGBColorSpace; faces[kind].anisotropy = 4;
  return faces[kind];
}
const faceMesh = () => new THREE.PlaneGeometry(0.6, 0.56).rotateY(Math.PI / 2).translate(0.318, LEG + BODY + HEAD / 2, 0);
const swing = (step: number, run: number) => Math.sin(step * 2.7) * (0.35 + 0.65 * run) * Math.min(1, run * 4); // How far the limbs swing. Walking = 0.35, running = 1.

export class Kid { // The payment.
  group = new THREE.Group();
  private body = new THREE.Group();
  private arms: THREE.Mesh[]; private legs: THREE.Mesh[];
  private card = new THREE.Mesh(plastic(1.15), new THREE.MeshLambertMaterial());
  private look: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Object3D, top: number = COLOR.act, skin = 0xe0a878) { // It looks along +x.
    const limb = (m: Model, y: number, z: number) => { const mesh = m.mesh(); mesh.position.set(0, y, z); this.body.add(mesh); return mesh; };
    this.legs = [-1, 1].map((s) => limb(SHAPE.leg(0x26292b).join(SHAPE.shoe().shape()), HIP, s * WIDE.leg));
    this.arms = [-1, 1].map((s) => limb(SHAPE.arm(top).join(SHAPE.hand(skin).shape()), SHOULDER, s * WIDE.arm));
    const m = SHAPE.body(top).join(SHAPE.head(skin).shape()), y = LEG + BODY;
    m.soft(0.06, 0.24, 0.5, 0xd9a200, 0.21, LEG + 0.1).soft(0.26, 0.16, 0.62, top, -0.2, y - 0.08); // Pocket and hood.
    for (const s of [-1, 1]) m.rod([0.235, y - 0.06, s * 0.1], [0.235, y - 0.34, s * 0.12], 0.018, WHITE); // Strings.
    m.soft(0.72, 0.17, 0.76, 0xe5b000, 0, y + HEAD - 0.2, 0, 0.07).add(new THREE.SphereGeometry(0.36, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.97, 0.86, 1.02), top, 0, y + HEAD - 0.05); // Woolly hat.
    this.look = new THREE.MeshBasicMaterial({ map: face("calm"), transparent: true });
    this.card.add(new THREE.Mesh(print(1.15), PAINT)); this.card.rotation.y = Math.PI / 2;
    this.body.add(m.mesh(), new THREE.Mesh(faceMesh(), this.look), this.card);
    const spot = new THREE.Mesh(new THREE.CircleGeometry(0.66, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x101312, transparent: true, opacity: 0.32, depthWrite: false }));
    spot.position.y = 0.05;
    this.group.add(this.body, spot);
    this.group.traverse((o) => { o.castShadow = false; }); // It moves all the time, and the shadows are only drawn when a building moves. The dark spot is its shadow.
    scene.add(this.group);
  }
  pose(at: THREE.Vector3, turn: number, run: number, step: number, { size = 1, huss = 0, beat = 0 } = {}) { // step = how far it has come. huss = 1: it pumps its fists. beat = which breath, 0 to 6.
    this.group.visible = size > 0.02;
    this.group.position.copy(at); this.group.rotation.y = turn; this.group.scale.setScalar(Math.max(size, 0.001));
    const move = swing(step, run), hit = Math.exp(-(beat % 1) * 4) * huss, side = Math.floor(beat) % 2; // Each breath is one punch, left and right in turn.
    this.legs.forEach((l, i) => { l.rotation.z = move * (i ? 1 : -1); });
    this.arms.forEach((a, i) => { a.rotation.z = move * (i ? -1 : 1) * (1 - huss) + huss * (i === side ? 1.2 + 1.5 * hit : 1.1); });
    this.body.position.y = Math.abs(Math.cos(step * 2.7)) * run * 0.12 - hit * 0.05;
    this.body.rotation.set(0, (side ? 1 : -1) * hit * 0.16, -hit * 0.14);
    this.card.position.set(0, LEG + BODY + HEAD + 0.72, 0);
    const kind = huss > 0.5 ? "huss" : "calm";
    if (this.look.map !== face(kind)) { this.look.map = face(kind); this.look.needsUpdate = true; }
  }
  paint(color: THREE.Color) { (this.card.material as THREE.MeshLambertMaterial).color.copy(color); }
}

// ---------- The crowd ----------
const TOPS = [0xe8453c, 0x2fae5b, 0xff8a24, 0xffffff, 0x8f5bd0, 0xf27fb0, 0x35a7c9, 0xffd23e, 0x7a4b2e], SKINS = [0xe9b98c, 0xc98d5e, 0x8d5a3a, 0xf1cfa5], LEGS = [0x2b2f33, 0x5c4632, 0x2f6b45, 0x7c8288], HAIR = [0x4a2c1a, 0x1d1b1a, 0xd9a441, 0xe8453c, 0xffd23e, 0x7a4b2e];
type Path = { a: [number, number]; b: [number, number]; speed: number; start: number };
export class Crowd { // Many people, drawn in a few goes. They are decoration, not payments.
  private parts: Record<string, THREE.InstancedMesh> = {};
  private d = new THREE.Object3D(); private m = new THREE.Matrix4();
  constructor(scene: THREE.Object3D, private paths: Path[]) {
    const n = paths.length, add = (name: string, shape: THREE.BufferGeometry, count: number, colors?: number[], material: THREE.Material = PAINT) => {
      const mesh = this.parts[name] = new THREE.InstancedMesh(shape, material, count);
      mesh.frustumCulled = false;
      if (colors) for (let i = 0; i < count; i++) mesh.setColorAt(i, new THREE.Color(colors[Math.floor(chance((count > n ? i >> 1 : i) * 3 + colors.length) * colors.length)]));
      scene.add(mesh);
    };
    add("leg", SHAPE.leg().shape(), n * 2, LEGS); add("shoe", SHAPE.shoe().shape(), n * 2);
    add("arm", SHAPE.arm().shape(), n * 2, TOPS); add("hand", SHAPE.hand().shape(), n * 2, SKINS);
    add("body", SHAPE.body().shape(), n, TOPS); add("head", SHAPE.head().shape(), n, SKINS); add("hair", SHAPE.hair().shape(), n, HAIR);
    add("face", faceMesh(), n, undefined, new THREE.MeshBasicMaterial({ map: face("calm"), transparent: true }));
    add("spot", new THREE.CircleGeometry(0.6, 14).rotateX(-Math.PI / 2).translate(0, 0.03, 0), n, undefined, new THREE.MeshBasicMaterial({ color: 0x101312, transparent: true, opacity: 0.28, depthWrite: false }));
  }
  update(time: number, cheer: number, still: boolean) { // cheer = 1: everybody pumps their fists.
    const { d, m } = this;
    this.paths.forEach(({ a, b, speed, start }, i) => {
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]), way = ((still ? 0 : time * speed) + start * long * 2) % (long * 2), back = way > long, t = (back ? 2 * long - way : way) / long;
      const move = still ? 0 : swing(way, 0.45), beat = time * 3 + i * 0.37, hop = still ? 0 : Math.abs(Math.sin(beat * Math.PI / 2)) * 0.35 * cheer;
      d.position.set(a[0] + (b[0] - a[0]) * t, 0.12 + hop + (still ? 0 : Math.abs(Math.cos(way * 2.7)) * 0.05), a[1] + (b[1] - a[1]) * t);
      d.rotation.set(0, Math.atan2(-(b[1] - a[1]), b[0] - a[0]) + (back ? Math.PI : 0), 0); d.updateMatrix();
      const whole = d.matrix.clone();
      for (const name of ["body", "head", "hair", "face", "spot"]) this.parts[name].setMatrixAt(i, whole);
      for (const s of [0, 1]) {
        const side = s ? 1 : -1, put = (names: string[], y: number, z: number, turn: number) => { d.position.set(0, y, z); d.rotation.set(0, 0, turn); d.updateMatrix(); m.multiplyMatrices(whole, d.matrix); for (const name of names) this.parts[name].setMatrixAt(i * 2 + s, m); };
        put(["leg", "shoe"], HIP, side * WIDE.leg, move * side);
        put(["arm", "hand"], SHOULDER, side * WIDE.arm, -move * side * (1 - cheer) + cheer * (2 + Math.sin(beat * Math.PI + s * Math.PI) * 0.8));
      }
    });
    for (const part of Object.values(this.parts)) part.instanceMatrix.needsUpdate = true;
  }
}
export const still = (m: Model, x: number, z: number, turn = 0, top: number = COLOR.dark) => { // Somebody who stands still, for a finished model.
  const one = new Model(false).join(SHAPE.body(top).shape()).join(SHAPE.head(SKINS[Math.floor(chance(x + z) * 4)]).shape()).join(SHAPE.hair(HAIR[Math.floor(chance(x) * 6)]).shape());
  for (const s of [-1, 1]) one.join(SHAPE.leg(0x2b2f33).join(SHAPE.shoe().shape()).shape().translate(0, HIP, s * WIDE.leg)).join(SHAPE.arm(top).join(SHAPE.hand(0xe0a878).shape()).shape().translate(0, SHOULDER, s * WIDE.arm)).soft(0.02, 0.13, 0.07, INK, 0.31, LEG + BODY + 0.26, s * 0.13);
  m.join(one.shape().rotateY(turn).translate(x, 0, z));
};
export const hero = (scene: THREE.Object3D) => new Kid(scene); // One payment of ₹499.
