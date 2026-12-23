// WHAT: the fixed buildings of the hall: shop, database gate, router, Kafka, Redis, vault, scale, experiment pads and the drone.
// WHY: each one stands for a real part of Paisa-X and reacts to its live numbers.
// SAFE TO CHANGE: shapes and sizes.
import * as THREE from "three";
import { chance, clamp, COLOR, GATEWAYS, glow, laneZ, Model, near, PAINT, pallet, person, PLACE, v } from "./kit";

const heap = (scene: THREE.Object3D, shape: THREE.BufferGeometry, material: THREE.Material, most: number) => { // Many equal things, drawn in one go.
  const m = new THREE.InstancedMesh(shape, material, most);
  m.frustumCulled = false; m.count = 0;
  scene.add(m);
  return m;
};
const dummy = new THREE.Object3D();

function markings() { // The concrete floor: slabs, stains, painted lanes and stencils, drawn once as a picture.
  const X = -42, Z = -28, SIZE = 88, N = 3072, k = N / SIZE, c = document.createElement("canvas");
  c.width = c.height = N;
  const p = c.getContext("2d")!, at = (x: number, z: number): [number, number] => [(x - X) * k, (z - Z) * k];
  p.fillStyle = "#b3b7b4"; p.fillRect(0, 0, N, N);
  for (let i = 0; i < 900; i++) { // Uneven concrete.
    const [x, y] = [chance(i) * N, chance(i + 5000) * N], r = 30 + chance(i + 9000) * 170, g = p.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, i % 2 ? "rgba(255,255,255,.055)" : "rgba(40,46,44,.05)"); g.addColorStop(1, "rgba(0,0,0,0)");
    p.fillStyle = g; p.fillRect(x - r, y - r, r * 2, r * 2);
  }
  p.strokeStyle = "rgba(50,56,54,.3)"; p.lineWidth = 2.5; // Joints between the slabs.
  for (let i = 0; i <= SIZE; i += 8) { p.beginPath(); p.moveTo(i * k, 0); p.lineTo(i * k, N); p.moveTo(0, i * k); p.lineTo(N, i * k); p.stroke(); }
  const line = (color: string, w: number, ...points: number[][]) => { p.strokeStyle = color; p.lineWidth = w * k; p.beginPath(); points.forEach(([x, z], i) => (i ? p.lineTo(...at(x, z)) : p.moveTo(...at(x, z)))); p.stroke(); };
  const text = (words: string, x: number, z: number, size: number, turn = 0, color = "rgba(255,255,255,.85)") => { p.save(); p.translate(...at(x, z)); p.rotate(turn); p.fillStyle = color; p.font = `700 ${size * k}px "Anek Latin Variable", sans-serif`; p.textAlign = "center"; p.textBaseline = "middle"; p.fillText(words, 0, 0); p.restore(); };
  const zone = (x: number, z: number, w: number, d: number, color: string) => line(color, 0.14, [x, z], [x + w, z], [x + w, z + d], [x, z + d], [x, z - 0.07]);
  const yellow = "#f0b800", white = "rgba(255,255,255,.8)";
  for (const g of GATEWAYS) { zone(3.6, laneZ(g) - 3.45, 11.7, 6.9, yellow); text(g.toUpperCase(), 1.6, laneZ(g) + 2.6, 1.15); }
  zone(-17.5, 11.2, 13, 9.2, yellow); zone(-33, -5.5, 8, 11, yellow); zone(20.5, 8.2, 13, 11.6, yellow); zone(-13.4, -11, 8.6, 6, yellow); // Areas.
  line(white, 0.1, [-38, 22.6], [36, 22.6]); line(white, 0.1, [-38, 26.6], [36, 26.6]); // The road for the truck.
  p.setLineDash([1.4 * k, 1.1 * k]); line(yellow, 0.16, [-38, 24.6], [36, 24.6]); p.setLineDash([]);
  for (let i = 0; i < 7; i++) line(white, 0.42, [-1.8 + i * 0.9, 20.6], [-1.8 + i * 0.9, 22.2]); // A crossing for people.
  for (let i = 0; i < 22; i++) line(i % 2 ? "#262b2c" : yellow, 0.34, [21 + i * 0.34, -4.9], [21.34 + i * 0.34, -4.4]); // Warning stripes at the vault.
  p.strokeStyle = "rgba(35,40,40,.09)"; p.lineWidth = 0.32 * k; // Tyre marks.
  for (const o of [0, 1.3]) for (const s of [0, 1]) { p.beginPath(); p.moveTo(...at(-34, 23.6 + o + s)); p.bezierCurveTo(...at(-20, 23.4 + o), ...at(-22, 21 + o), ...at(-13 - s * 2, 19.4 + o * 0.2)); p.stroke(); }
  text("SHOP", -29, 4.4, 1.3); text("KAFKA", -14.6, 19.2, 1.2); text("RECOVERY", -1.5, 13.8, 0.95); text("REDIS", -6.6, -9.6, 0.95); text("MONEY CHECK", 27, 18.6, 1.1); text("ROUTER", -9, 4, 1.05);
  zone(-15, 38.6, 30, 15, yellow); text("ONE BLOCK = ONE LOST PAYMENT", 0, 52.3, 1.15);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map }));
  floor.position.set(X + SIZE / 2, 0, Z + SIZE / 2);
  floor.receiveShadow = true;
  return floor;
}

export function ground(scene: THREE.Scene) { // Floor, back walls, truck, forklift and workers.
  const far = new THREE.Mesh(new THREE.PlaneGeometry(500, 500).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: COLOR.floor }));
  far.position.y = -0.03;
  scene.add(far, markings());
  const m = new Model();
  const wall = (length: number, x: number, z: number, turn: number) => { // Panels, columns, windows and numbered gates.
    const put = (w: number, h: number, d: number, color: number, along: number, y: number, out = 0) => m.box(w, h, d, color, x + along * Math.cos(turn) + out * Math.sin(turn), y, z - along * Math.sin(turn) + out * Math.cos(turn), turn);
    put(length, 6.4, 0.3, COLOR.wall, 0, 0); put(length, 0.9, 0.4, COLOR.dark, 0, 0); put(length, 0.28, 0.6, COLOR.pine, 0, 6.4);
    for (let a = -length / 2; a <= length / 2 + 0.1; a += 7) put(0.45, 6.8, 0.7, COLOR.pine, a, 0);
    for (let a = -length / 2 + 0.7; a < length / 2; a += 0.7) put(0.07, 5.4, 0.36, COLOR.shade, a, 0.9);
    for (let a = -length / 2 + 3.5, i = 0; a < length / 2; a += 7, i++) {
      if (i % 2) { put(4.4, 1.2, 0.5, COLOR.dark, a, 3.9); for (let j = 0; j < 4; j++) put(0.96, 1, 0.54, 0xdfe8e6, a - 1.62 + j * 1.08, 4); } // Windows.
      else { put(4.4, 4.5, 0.5, COLOR.dark, a, 0); for (let j = 0; j < 9; j++) put(4, 0.42, 0.58, j % 2 ? COLOR.shade : 0xb7bdb9, a, 0.05 + j * 0.47); put(0.3, 1, 0.9, COLOR.act, a - 2.5, 0); put(0.3, 1, 0.9, COLOR.act, a + 2.5, 0); } // Rolling gates.
    }
  };
  wall(77, -0.5, -25, 0); wall(56, 38, 3, -Math.PI / 2);

  const t = new Model(); // The truck on the road.
  t.box(7.6, 2.9, 2.5, COLOR.wall, 0, 1.05).box(7.7, 0.16, 2.6, COLOR.pine, 0, 0.95).box(7.7, 0.12, 2.56, COLOR.steel, 0, 3.9).box(2.1, 2.3, 2.4, COLOR.pine, 5.1, 0.75).box(0.5, 1.2, 2.4, COLOR.pine, 6.3, 0.75).box(0.08, 0.95, 2.1, 0x9fb4b4, 6.17, 1.95).box(0.9, 0.7, 2.46, 0x9fb4b4, 5.4, 2).box(9.8, 0.2, 1.4, COLOR.dark, 1.6, 0.7).box(0.12, 0.4, 2.4, COLOR.dark, 6.58, 0.5);
  for (let i = 0; i < 12; i++) t.box(0.06, 2.7, 2.54, COLOR.shade, -3.5 + i * 0.63, 1.12);
  for (const x of [-2.9, -1.8, 5.3]) for (const z of [-1.05, 1.05]) t.add(new THREE.CylinderGeometry(0.5, 0.5, 0.36, 20).rotateX(Math.PI / 2), COLOR.dark, x, 0.5, z).add(new THREE.CylinderGeometry(0.24, 0.24, 0.4, 12).rotateX(Math.PI / 2), COLOR.shade, x, 0.5, z);
  for (const z of [-0.9, 0.9]) t.box(0.06, 0.22, 0.36, COLOR.lamp, 6.6, 1.05, z);
  const truck = t.mesh();
  truck.position.set(13, 0, 25.6);

  const f = new Model(); // The forklift.
  f.box(1.7, 0.7, 1.1, COLOR.act, 0, 0.3).box(0.6, 0.55, 1.1, COLOR.dark, -0.6, 1).box(0.5, 0.12, 0.6, COLOR.dark, 0.05, 1).box(0.1, 0.5, 0.6, COLOR.dark, -0.25, 1.05);
  for (const x of [-0.65, 0.6]) for (const z of [-0.48, 0.48]) f.box(0.07, 1.3, 0.07, COLOR.dark, x, 1, z);
  f.box(1.45, 0.08, 1.1, COLOR.dark, 0, 2.25);
  for (const z of [-0.32, 0.32]) f.box(0.1, 2.9, 0.1, COLOR.steel, 1, 0.1, z).box(1.2, 0.06, 0.14, COLOR.steel, 1.65, 0.16, z);
  for (const y of [0.4, 1.3, 2.4]) f.box(0.08, 0.1, 0.7, COLOR.steel, 1, y);
  for (const x of [-0.6, 0.6]) for (const z of [-0.55, 0.55]) f.add(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 16).rotateX(Math.PI / 2), COLOR.dark, x, 0.3, z);
  pallet(f, 1.7, 0.22, 0);
  const lift = f.mesh();
  lift.position.set(20.8, 0, -9); lift.rotation.y = 0.7;

  person(m, 19.6, 5.6, 0.4); person(m, -20.4, 4.6, 2.4, 0xe8722a); person(m, 1.6, 18.6, 1.1); person(m, 22.2, 18.2, 2.2, 0xe8722a);
  for (let i = 0; i < 5; i++) pallet(m, 24, i * 0.16, -9.5); // Empty pallets only: a box here always means a payment.
  for (let i = 0; i < 3; i++) pallet(m, 25.6, i * 0.16, -9.2);
  for (const z of [-20, -8, 8, 20]) m.tube(0.16, 0.9, COLOR.act, 35.5, 0, z).tube(0.17, 0.2, COLOR.dark, 35.5, 0.5, z);
  for (const [x, z] of [[-36, -14], [-20, -16], [21, -16], [36, 20]]) m.tube(0.35, 0.3, COLOR.dark, x, 0, z).tube(0.1, 6.5, COLOR.steel, x, 0, z, 0.07, 10).box(1.6, 0.14, 0.5, COLOR.dark, x + 0.5, 6.5, z).box(1.3, 0.05, 0.38, COLOR.lamp, x + 0.5, 6.45, z); // Lamps.
  scene.add(m.mesh(), truck, lift);
}

export function shop(scene: THREE.Scene) { // Where payments come from.
  const m = new Model();
  m.box(5, 3.7, 7, COLOR.wall).box(5.1, 0.5, 7.1, COLOR.dark).box(5.4, 0.22, 7.4, COLOR.dark, 0, 3.7).box(4.9, 0.3, 6.9, COLOR.shade, 0, 3.92);
  m.box(0.1, 2, 4.3, COLOR.dark, 2.5, 0.9, 0.9).box(0.14, 2.5, 1.2, COLOR.pine, 2.5, 0.1, -2.5).box(0.16, 1.2, 0.8, 0x9fb4b4, 2.51, 1.1, -2.5).box(0.1, 0.3, 0.06, COLOR.act, 2.62, 1.2, -2.05); // Window and door.
  for (const y of [1.05, 1.75]) { m.box(0.5, 0.06, 4.1, COLOR.wood, 2.45, y, 0.9); for (let i = 0; i < 11; i++) m.tube(0.11, 0.24 + 0.2 * chance(i + y), [COLOR.rust, COLOR.pine, COLOR.act, COLOR.wall][i % 4], 2.6, y + 0.06, -0.9 + i * 0.36, 0.09, 10); } // Goods on the shelves.
  m.box(0.9, 0.95, 3.2, COLOR.wood, 3.5, 0, 2.6).box(1, 0.08, 3.3, COLOR.dark, 3.5, 0.95, 2.6).box(0.35, 0.3, 0.4, COLOR.dark, 3.5, 1.03, 1.9); // Counter and till.
  for (let i = 0; i < 9; i++) m.add(new THREE.BoxGeometry(1.7, 0.09, 0.78), i % 2 ? COLOR.wall : COLOR.rust, 3.2, 3.05, (i - 4) * 0.78, 0, 0, -0.36).box(0.07, 0.24, 0.78, i % 2 ? COLOR.wall : COLOR.rust, 3.98, 2.52, (i - 4) * 0.78); // The awning.
  m.box(1.5, 0.7, 1.1, COLOR.wall, -1, 4.2, -1.8).tube(0.4, 0.06, COLOR.dark, -1, 4.9, -1.8).pipe([[1, 4.2, 1.5], [1, 5, 1.5], [1.7, 5, 1.5]], 0.14, COLOR.steel);
  person(m, 4.8, 3, 3.1, COLOR.rust); person(m, 5.4, -3.2, 2.2, COLOR.pine);
  const mesh = m.mesh();
  mesh.position.set(PLACE.shop.x - 3.6, 0, 0);
  scene.add(mesh);
}

export class Gate { // Every payment is saved in Postgres before a gateway is called.
  private beam: THREE.Mesh;
  private flash = 0;
  constructor(scene: THREE.Scene) {
    const m = new Model();
    for (const z of [-1.5, 1.5]) m.box(0.9, 3, 0.55, COLOR.wall, 0, 0, z).box(1, 0.3, 0.65, COLOR.dark, 0, 0, z).box(0.92, 1.6, 0.06, COLOR.dark, 0, 0.8, z - Math.sign(z) * 0.28);
    m.box(1, 0.75, 3.6, COLOR.act, 0, 3).box(1.04, 0.12, 3.64, COLOR.dark, 0, 3.32).box(0.5, 0.3, 0.7, COLOR.dark, 0, 2.7); // The scanner arch.
    for (const [i, z] of [-4.3, -7.1].entries()) { // Two storage tanks: the database.
      m.tube(1.25, 0.25, COLOR.dark, 0, 0, z, 1.25, 32).tube(1.12, 3, COLOR.wall, 0, 0.25, z, 1.12, 32).add(new THREE.SphereGeometry(1.12, 32, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1), COLOR.shade, 0, 3.25, z);
      for (const y of [0.9, 1.75, 2.6]) m.tube(1.16, 0.12, i ? COLOR.steel : COLOR.pine, 0, y, z, 1.16, 32);
      for (const s of [-0.2, 0.2]) m.box(0.05, 3.3, 0.05, COLOR.steel, 1.2, 0.2, z + s);
      for (let y = 0; y < 10; y++) m.box(0.04, 0.04, 0.4, COLOR.steel, 1.2, 0.4 + y * 0.31, z); // The ladder.
    }
    m.pipe([[0, 2.4, -3.3], [0, 2.4, -2.5], [0, 2, -1.7]], 0.12, COLOR.steel).pipe([[-0.8, 0.5, -5.2], [-1.4, 0.5, -5.7], [-0.8, 0.5, -6.2]], 0.12, COLOR.steel);
    const mesh = m.mesh();
    this.beam = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.2).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: COLOR.good, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    mesh.position.x = this.beam.position.x = PLACE.gate.x; this.beam.position.y = 1.7;
    scene.add(mesh, this.beam);
  }
  scan() { this.flash = 1; } // A payment was saved.
  update(dt: number) { this.flash -= this.flash * near(5, dt); (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.08 + this.flash * 0.6; }
}

export class Hub { // The router: a robot arm that swings to the gateway each payment really goes to.
  private turn = new THREE.Group(); private upper = new THREE.Group(); private fore = new THREE.Group(); private hand = new THREE.Group();
  private aim = 0; private dip = 0;
  constructor(scene: THREE.Scene) {
    const m = new Model(); // The round table under the parcels.
    m.tube(2.75, 0.36, COLOR.shade, 0, 0, 0, 2.7, 48).tube(2.5, 0.14, COLOR.deck, 0, 0.36, 0, 2.5, 48).add(new THREE.TorusGeometry(2.62, 0.07, 8, 56).rotateX(Math.PI / 2), COLOR.act, 0, 0.42);
    for (let i = 0; i < 24; i++) m.box(0.8, 0.05, 0.07, COLOR.steel, Math.cos(i * 0.2618) * 1.9, 0.48, Math.sin(i * 0.2618) * 1.9, -i * 0.2618);
    m.tube(1.05, 0.5, COLOR.dark, 0, 0, -3.5, 0.95, 28).box(0.9, 1.5, 0.6, COLOR.wall, -1.9, 0, -4).box(0.6, 0.4, 0.04, COLOR.dark, -1.9, 0.95, -3.68).pipe([[-1.5, 0.3, -4], [-1.1, 0.12, -3.9], [-0.8, 0.3, -3.6]], 0.06, COLOR.dark); // Its foot and control box.
    const table = m.mesh();
    table.position.set(PLACE.hub.x, 0, 0);

    const y = COLOR.act, k = COLOR.dark, pin = (g: Model, py: number, w = 0.95, r = 0.38) => g.add(new THREE.CylinderGeometry(r, r, w, 24).rotateX(Math.PI / 2), k, 0, py).add(new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.08, 16).rotateX(Math.PI / 2), COLOR.shade, 0, py);
    this.turn.add(pin(new Model(false).tube(0.8, 0.5, y, 0, 0, 0, 0.7, 28).box(0.9, 0.9, 0.22, y, 0, 0.45, 0.36).box(0.9, 0.9, 0.22, y, 0, 0.45, -0.36), 1.2, 1.05, 0.42).mesh());
    this.upper.add(pin(new Model(false).box(0.5, 2.5, 0.42, y, 0, 0.1).box(0.52, 1.2, 0.46, COLOR.wall, 0, 0.75).pipe([[-0.35, 0.1, 0.2], [-0.5, 1.3, 0.22], [-0.3, 2.5, 0.2]], 0.05, k), 2.6, 0.8).mesh());
    this.fore.add(pin(new Model(false).box(0.42, 2.2, 0.36, y, 0, 0).box(0.55, 0.6, 0.5, k, 0, -0.25), 2.2, 0.55, 0.25).mesh());
    const grip = new Model(false).tube(0.12, 0.5, COLOR.steel, 0, -0.5).box(0.9, 0.1, 0.9, k, 0, -0.6);
    for (const x of [-0.3, 0.3]) for (const z of [-0.3, 0.3]) grip.tube(0.14, 0.18, COLOR.rust, x, -0.78, z, 0.06, 12); // Suction cups.
    this.hand.add(grip.mesh());
    this.turn.position.set(PLACE.hub.x, 0.5, -3.5); this.upper.position.y = 1.2; this.fore.position.y = 2.6; this.hand.position.y = 2.2;
    this.turn.add(this.upper); this.upper.add(this.fore); this.fore.add(this.hand);
    this.turn.traverse((o) => { o.castShadow = false; }); // It moves all the time, and the shadows are only drawn when a building moves.
    scene.add(table, this.turn);
  }
  send(gateway: string) { this.aim = -Math.atan2(laneZ(gateway) * 0.4 + 3.5, 5.5); this.dip = 1; } // Point at the belt of this gateway.
  update(dt: number, time: number) {
    this.dip -= this.dip * near(2.6, dt);
    this.turn.rotation.y += (this.aim - this.turn.rotation.y) * near(6, dt);
    const lean = -0.55 - this.dip * 0.22 + Math.sin(time * 0.9) * 0.02, bend = -1.45 - this.dip * 0.12;
    this.upper.rotation.z = lean; this.fore.rotation.z = bend; this.hand.rotation.z = -lean - bend; // The hand always hangs down.
  }
}

export class Kafka { // The event store. When it stops, events pile up in front of it and none is lost.
  waiting = 0; on = true;
  private shown = 0;
  private crates: THREE.InstancedMesh;
  private door: THREE.Mesh;
  private light: THREE.Mesh;
  constructor(scene: THREE.Scene) {
    const g = new THREE.Group(), m = new Model();
    m.box(8.4, 0.3, 5.2, COLOR.shade).box(8, 3.5, 0.35, COLOR.wall, 0, 0.3, 2.3).box(0.35, 3.5, 4.6, COLOR.wall, 3.85, 0.3).box(0.35, 3.5, 4.6, COLOR.wall, -3.85, 0.3).box(8.5, 0.24, 5.4, COLOR.dark, 0, 3.8).box(8.3, 0.55, 0.3, COLOR.pine, 0, 3.3, -2.35);
    for (let i = 0; i < 17; i++) m.box(0.1, 0.1, 5.3, COLOR.steel, (i - 8) * 0.5, 4.04); // Roof ribs.
    for (let i = 0; i < 3; i++) { // Its partitions: three racks of machines.
      const x = (i - 1) * 2.35;
      m.box(1.9, 2.5, 1.8, COLOR.dark, x, 0.3, 0.9);
      for (let j = 0; j < 7; j++) m.box(1.7, 0.26, 0.06, j % 2 ? 0x59615f : COLOR.steel, x, 0.45 + j * 0.32, -0.02).box(0.07, 0.07, 0.05, j % 3 ? COLOR.good : COLOR.act, x + 0.7, 0.55 + j * 0.32, -0.06).box(0.5, 0.05, 0.05, COLOR.dark, x - 0.4, 0.56 + j * 0.32, -0.06);
    }
    for (const x of [-2.4, 0, 2.4]) m.box(1.3, 0.55, 1.3, COLOR.wall, x, 4.1, 0.6).tube(0.48, 0.08, COLOR.dark, x, 4.65, 0.6);
    for (const x of [-4.4, 4.4]) m.tube(0.13, 1, COLOR.act, x, 0, -2.9).tube(0.135, 0.18, COLOR.dark, x, 0.6, -2.9);
    m.box(0.8, 0.3, 0.4, COLOR.dark, -3.4, 4.2, -2.2);
    const shutter = new Model(false);
    for (let i = 0; i < 12; i++) shutter.box(7.3, 0.25, i % 2 ? 0.12 : 0.18, i % 4 < 2 ? COLOR.bad : 0xb52d20, 0, -1.6 + i * 0.267);
    this.door = shutter.mesh();
    this.door.position.z = -2.3;
    this.light = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10), glow(COLOR.good));
    this.light.position.set(-3.4, 4.6, -2.2);
    person(m, 5.3, -1.6, 2.6);
    g.add(m.mesh(), this.door, this.light);
    this.crates = heap(g, new Model(false).box(0.7, 0.5, 0.7, 0x5d7f76, 0, -0.31).box(0.76, 0.1, 0.76, COLOR.pine, 0, 0.17).box(0.3, 0.16, 0.72, COLOR.wall, 0, -0.18).shape(), PAINT, 160);
    g.position.copy(PLACE.kafka);
    g.rotation.y = Math.PI - 0.35; // Its open side faces the camera.
    scene.add(g);
  }
  update(dt: number) {
    this.shown += (Math.min(160, this.waiting) - this.shown) * near(this.on ? 2.5 : 1.5, dt);
    this.door.scale.y += ((this.on ? 0.02 : 1) - this.door.scale.y) * near(4, dt); // The shutter closes when Kafka stops.
    this.door.position.y = 3.6 - 1.6 * this.door.scale.y;
    (this.light.material as THREE.MeshBasicMaterial).color.set(this.on ? COLOR.good : COLOR.bad);
    const n = Math.round(this.shown);
    for (let i = 0; i < n; i++) { // 8 wide, 4 deep, 5 high.
      dummy.position.set((i % 8 - 3.5) * 0.8, 0.33 + Math.floor(i / 32) * 0.66, -3.4 - (Math.floor(i / 8) % 4) * 0.8);
      dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
      this.crates.setMatrixAt(i, dummy.matrix);
    }
    this.crates.count = n;
    this.crates.instanceMatrix.needsUpdate = true;
  }
}

export class Redis { // The router's short-term memory of gateway health.
  on = true;
  private leds: THREE.Mesh[] = [];
  private lights = [glow(COLOR.good), glow(COLOR.good), glow(COLOR.act)];
  constructor(scene: THREE.Scene) {
    const g = new THREE.Group(), m = new Model(), leds = [0, 1, 2].map(() => new Model(false));
    m.box(5.6, 0.2, 2.4, COLOR.steel);
    for (let i = 0; i < 4; i++) { // Four server cabinets with blinking lights.
      const x = (i - 1.5) * 1.32;
      m.box(1.2, 2.7, 1.5, COLOR.dark, x, 0.2).box(1.24, 0.1, 1.54, i % 2 ? COLOR.rust : COLOR.pine, x, 2.9).box(0.05, 1.9, 0.05, COLOR.shade, x + 0.5, 0.6, 0.78);
      for (let j = 0; j < 8; j++) {
        m.box(0.98, 0.22, 0.05, j % 2 ? 0x474f4e : 0x59615f, x, 0.36 + j * 0.31, 0.75);
        for (let n = 0; n < 4; n++) leds[(i + j * 3 + n * 5) % 3].box(0.07, 0.07, 0.03, 0xffffff, x - 0.36 + n * 0.14, 0.44 + j * 0.31, 0.785);
      }
    }
    m.pipe([[-2, 3, -0.3], [-2, 3.5, -0.3], [2, 3.5, -0.3], [2, 3, -0.3]], 0.09, COLOR.steel);
    this.leds = leds.map((l, i) => new THREE.Mesh(l.shape(), this.lights[i]));
    g.add(m.mesh(), ...this.leds);
    g.position.copy(PLACE.redis);
    scene.add(g);
  }
  update(time: number) { this.lights.forEach((l, i) => l.color.set(!this.on ? COLOR.deck : Math.sin(time * (3 + i * 1.7) + i) > -0.3 ? (i === 2 ? COLOR.act : COLOR.good) : COLOR.pine)); }
}

export class Vault { // Money that a gateway confirmed.
  private body = new THREE.Group();
  private wheel = new THREE.Group();
  private pop = 0;
  private turn = 0;
  constructor(scene: THREE.Scene) {
    const m = new Model(), side = (r: number, h: number, x: number, color: number, n = 48) => m.add(new THREE.CylinderGeometry(r, r, h, n).rotateZ(Math.PI / 2), color, x, 3.6, 0);
    side(3.4, 5, 3, COLOR.shade); side(3.5, 0.35, 0.6, COLOR.steel); side(3.5, 0.35, 5.4, COLOR.steel); side(3.46, 0.2, 3, COLOR.pine);
    side(2.75, 0.45, 0.3, COLOR.wall); side(2.35, 0.55, 0.28, COLOR.steel); side(2.1, 0.62, 0.26, COLOR.wall);
    for (let i = 0; i < 16; i++) m.add(new THREE.CylinderGeometry(0.13, 0.13, 0.2, 10).rotateZ(Math.PI / 2), COLOR.dark, 0.02, 3.6 + Math.sin(i * 0.3927) * 2.55, Math.cos(i * 0.3927) * 2.55); // Bolts.
    for (let i = 0; i < 24; i++) m.add(new THREE.CylinderGeometry(0.08, 0.08, 0.1, 8).rotateZ(Math.PI / 2), COLOR.dark, 0.4, 3.6 + Math.sin(i * 0.2618) * 3.2, Math.cos(i * 0.2618) * 3.2);
    for (const y of [2.1, 5.1]) m.box(0.5, 0.7, 0.8, COLOR.dark, 0.2, y - 0.35, 2.9).tube(0.16, 0.9, COLOR.steel, 0.1, y - 0.45, 3.25); // Hinges.
    m.box(5.6, 0.5, 7.4, COLOR.dark, 3).box(5.2, 0.5, 1, COLOR.steel, 3, 0.4, -2).box(5.2, 0.5, 1, COLOR.steel, 3, 0.4, 2);
    for (let i = 0; i < 8; i++) m.box(0.4, 0.03, 0.44, i % 2 ? COLOR.dark : COLOR.act, 0.4, 0.5, -3.3 + i * 0.94);
    const w = new Model(false).add(new THREE.TorusGeometry(1.15, 0.1, 10, 40).rotateY(Math.PI / 2), COLOR.act).add(new THREE.SphereGeometry(0.34, 20, 14), COLOR.act); // The wheel turns when money arrives.
    for (let i = 0; i < 5; i++) { const a = i * 1.2566; w.rod([0, 0, 0], [0, Math.sin(a) * 1.4, Math.cos(a) * 1.4], 0.075, COLOR.steel).add(new THREE.SphereGeometry(0.15, 12, 8), COLOR.dark, 0, Math.sin(a) * 1.42, Math.cos(a) * 1.42); }
    this.body.add(m.mesh());
    this.wheel.add(w.mesh());
    this.wheel.position.set(-0.3, 3.6, 0);
    this.body.add(this.wheel);
    this.body.position.set(PLACE.vault.x, 0, 0);
    scene.add(this.body);
  }
  hit() { this.pop = 1; this.turn += 0.5; } // A payment arrived.
  update(dt: number) {
    this.pop -= this.pop * near(6, dt);
    this.body.scale.setScalar(1 + this.pop * 0.035);
    this.wheel.rotation.x += (this.turn - this.wheel.rotation.x) * near(4, dt);
  }
}

const COINS = 90; // Most coins on one side of the scale.
export class Scale { // Our records on one side, the money the gateways really hold on the other.
  busy = false; // The check is running.
  sides: [number, number] | null = null; // In paise.
  pans = [new THREE.Group(), new THREE.Group()]; // The labels follow them.
  private beam = new THREE.Group();
  private coins: THREE.InstancedMesh;
  private fill = [0, 0];
  private tilt = 0; private push = 0;
  constructor(scene: THREE.Scene) {
    const g = new THREE.Group(), m = new Model();
    m.tube(3, 0.3, COLOR.dark, 0, 0, 0, 2.9, 48).tube(2.5, 0.25, COLOR.wall, 0, 0.3, 0, 2.3, 48).tube(1.1, 0.5, COLOR.pine, 0, 0.55, 0, 0.6, 32).tube(0.34, 5.7, COLOR.wall, 0, 1.05, 0, 0.24, 24);
    for (const y of [1.9, 4.2, 6]) m.tube(0.42, 0.16, COLOR.act, 0, y, 0, 0.42, 24);
    m.add(new THREE.TorusGeometry(0.95, 0.07, 8, 32, Math.PI).rotateY(Math.PI / 2), COLOR.dark, -0.32, 4.9, 0); // The dial behind the pointer.
    for (let i = 0; i <= 8; i++) m.box(0.06, 0.16, 0.05, COLOR.dark, -0.34, 4.9 + Math.sin((i * Math.PI) / 8) * 0.8 - 0.05, Math.cos((i * Math.PI) / 8) * 0.8);
    m.add(new THREE.SphereGeometry(0.42, 24, 16), COLOR.act, 0, 7.45, 0);
    const beam = new Model(false).box(0.26, 0.34, 9.4, COLOR.dark, 0, -0.17).box(0.3, 0.1, 9.5, COLOR.act, 0, 0.17).add(new THREE.CylinderGeometry(0.42, 0.42, 0.5, 24).rotateZ(Math.PI / 2), COLOR.shade);
    for (const z of [-4.6, 4.6]) beam.add(new THREE.TorusGeometry(0.2, 0.06, 8, 20), COLOR.steel, 0, -0.3, z);
    beam.add(new THREE.ConeGeometry(0.09, 1.7, 8), COLOR.bad, -0.36, -0.95, 0); // The pointer.
    this.beam.add(beam.mesh());
    this.beam.position.y = 6.9;
    g.add(m.mesh(), this.beam);
    this.pans.forEach((pan) => {
      const p = new Model(false).tube(1.7, 0.26, COLOR.shade, 0, 0, 0, 2.15, 40).add(new THREE.TorusGeometry(2.13, 0.08, 8, 48).rotateX(Math.PI / 2), COLOR.act, 0, 0.27);
      for (let i = 0; i < 4; i++) { const a = 0.785 + i * 1.571; p.rod([Math.cos(a) * 2.05, 0.3, Math.sin(a) * 2.05], [0, 3.45, 0], 0.035, COLOR.dark); } // Chains.
      pan.add(p.mesh());
      g.add(pan);
    });
    g.traverse((o) => { if (o.parent !== g) o.castShadow = false; }); // The moving parts.
    this.coins = heap(g, new Model(false).add(new THREE.CylinderGeometry(0.4, 0.4, 0.15, 24), 0xf2b200).add(new THREE.CylinderGeometry(0.3, 0.3, 0.165, 24), 0xffd75a).shape(), PAINT, COINS * 2);
    g.position.copy(PLACE.scale);
    scene.add(g);
  }
  update(dt: number, time: number) {
    const [a, b] = this.sides ?? [0, 0], most = Math.max(a, b, 1);
    const want = this.busy ? [COINS, COINS] : [Math.round((COINS * a) / most), Math.round((COINS * b) / most)]; // While counting, coins pour into both sides.
    const lean = this.busy ? Math.sin(time * 2.6) * 0.1 : a === b ? 0 : clamp(((b - a) / most) * 4, -0.24, 0.24) || Math.sign(b - a) * 0.05; // Any difference is visible.
    this.push += ((lean - this.tilt) * 16 - this.push * 2.6) * dt; // A spring, so it swings before it rests.
    this.tilt += this.push * dt;
    this.beam.rotation.x = this.tilt;
    let n = 0;
    this.pans.forEach((pan, side) => {
      const z = (side ? 1 : -1) * 4.6;
      pan.position.set(0, 3.15 - Math.sin(this.tilt) * z, Math.cos(this.tilt) * z);
      this.fill[side] += clamp(want[side] - this.fill[side], -dt * 160, dt * 48);
      for (let i = 0; i < Math.floor(this.fill[side]); i++) { // 9 stacks.
        const stack = i % 9, ring = stack ? 1.12 : 0, turn = stack * 0.785, fresh = this.fill[side] - i < 3 && this.busy ? (this.fill[side] - i) / 3 : 1;
        dummy.position.set(pan.position.x + Math.cos(turn) * ring, pan.position.y + 0.36 + Math.floor(i / 9) * 0.17 + (1 - fresh) * 5, pan.position.z + Math.sin(turn) * ring);
        dummy.rotation.set((1 - fresh) * 3, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
        this.coins.setMatrixAt(n++, dummy.matrix);
      }
    });
    this.coins.count = n;
    this.coins.instanceMatrix.needsUpdate = true;
  }
}

export const RACERS = [["static", 0x0a8270], ["rolling", 0xd9601a], ["thompson", 0x8a3f7c]] as const; // The three routers and their colours, as in style.css.
export class Track { // The experiment: one block is one payment that router lost.
  lost = [0, 0, 0];
  private shown = [0, 0, 0];
  private heaps: THREE.InstancedMesh[];
  constructor(scene: THREE.Scene) {
    this.heaps = RACERS.map(([, color], i) => {
      const g = new THREE.Group(), m = new Model(); // A weighing platform.
      m.tube(3.6, 0.22, COLOR.dark, 0, 0, 0, 3.5, 48).tube(3.3, 0.22, COLOR.wall, 0, 0.22, 0, 3.2, 48).box(3.5, 0.06, 3.5, COLOR.steel, 0, 0.44);
      for (let k = 0; k < 28; k++) m.box(0.34, 0.04, 0.2, k % 2 ? COLOR.dark : COLOR.act, Math.cos(k * 0.2244) * 2.9, 0.43, Math.sin(k * 0.2244) * 2.9, -k * 0.2244);
      for (const x of [-1.75, 1.75]) for (const z of [-1.75, 1.75]) m.box(0.12, 1.1, 0.12, COLOR.act, x, 0.44, z);
      g.add(m.mesh());
      g.position.set((i - 1) * 9, 0, PLACE.track.z);
      scene.add(g);
      return heap(g, new Model(false).box(0.92, 0.92, 0.92, color, 0, -0.46).box(0.94, 0.94, 0.12, COLOR.wall, 0, -0.47).box(0.4, 0.3, 0.96, COLOR.wall, 0.15, -0.1).shape(), PAINT, 100);
    });
  }
  update(dt: number) {
    this.heaps.forEach((m, i) => {
      this.shown[i] += clamp(this.lost[i] - this.shown[i], -dt * 90, dt * 26);
      const n = Math.max(0, Math.ceil(this.shown[i] - 0.01));
      for (let k = 0; k < n; k++) { // 9 per floor.
        const drop = clamp(this.shown[i] - k, 0, 3) / 3; // The newest blocks are still falling.
        dummy.position.set((k % 3 - 1) * 1, 0.98 + Math.floor(k / 9) * 0.97 + (1 - drop) * 4, (Math.floor(k / 3) % 3 - 1) * 1);
        dummy.rotation.set(0, (1 - drop) * 2, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
        m.setMatrixAt(k, dummy.matrix);
      }
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
    });
  }
  height(i: number) { return 1.6 + Math.ceil(this.shown[i] / 9) * 0.97; } // For the label.
}

export class Drone { // The recovery worker. It flies to payments whose result is unknown and asks the gateway.
  on = true;
  at = PLACE.drone.clone();
  private g = new THREE.Group();
  private blades: THREE.Mesh[] = [];
  private cone: THREE.Mesh;
  private skin = new THREE.MeshLambertMaterial({ vertexColors: true });
  constructor(scene: THREE.Scene) {
    const pad = new Model().tube(1.9, 0.18, COLOR.shade, 0, 0, 0, 1.8, 40).tube(1.5, 0.04, COLOR.dark, 0, 0.18, 0, 1.5, 40).add(new THREE.TorusGeometry(1.2, 0.05, 6, 40).rotateX(Math.PI / 2), COLOR.act, 0, 0.23);
    for (const x of [-0.4, 0.4]) pad.box(0.16, 0.03, 1.2, COLOR.act, x, 0.21);
    pad.box(0.7, 0.03, 0.16, COLOR.act, 0, 0.21).box(0.6, 1.2, 0.5, COLOR.wall, 2.4, 0, -0.6).box(0.4, 0.3, 0.04, COLOR.dark, 2.4, 0.7, -0.33); // The pad and its charger.
    const base = pad.mesh();
    base.position.set(PLACE.drone.x, 0, PLACE.drone.z);
    scene.add(base);
    const m = new Model(false).box(1.1, 0.34, 0.8, COLOR.wall, 0, -0.1).box(0.7, 0.16, 0.6, COLOR.dark, -0.05, 0.24).box(0.3, 0.1, 0.82, COLOR.act, 0.3, 0.02); // Body, battery and a stripe.
    for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      m.rod([x * 0.4, 0.05, z * 0.3], [x * 1.05, 0.2, z * 1.05], 0.06, COLOR.dark).tube(0.13, 0.26, COLOR.steel, x * 1.05, 0.12, z * 1.05, 0.1, 12).add(new THREE.TorusGeometry(0.72, 0.035, 6, 32).rotateX(Math.PI / 2), COLOR.dark, x * 1.05, 0.38, z * 1.05); // Arms, motors and guards.
      const blade = new THREE.Mesh(new Model(false).box(1.28, 0.03, 0.13, COLOR.act, 0, 0).shape(), PAINT);
      blade.position.set(x * 1.05, 0.4, z * 1.05);
      this.blades.push(blade);
      this.g.add(blade);
    }
    for (const z of [-0.45, 0.45]) m.rod([-0.3, -0.05, z * 0.7], [-0.4, -0.5, z], 0.035, COLOR.dark).rod([0.3, -0.05, z * 0.7], [0.4, -0.5, z], 0.035, COLOR.dark).rod([-0.6, -0.5, z], [0.6, -0.5, z], 0.04, COLOR.dark); // Landing legs.
    m.box(0.26, 0.26, 0.26, COLOR.dark, 0.35, -0.38);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), glow(COLOR.doubt));
    eye.position.set(0.5, -0.26, 0);
    this.g.add(new THREE.Mesh(m.shape(), this.skin), eye);
    this.cone = new THREE.Mesh(new THREE.ConeGeometry(1.5, 3, 28, 1, true).translate(0, -1.5, 0), new THREE.MeshBasicMaterial({ color: COLOR.doubt, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    this.g.add(this.cone);
    scene.add(this.g);
  }
  update(dt: number, time: number, target: THREE.Vector3 | null) { // target = a payment to look at.
    const work = this.on && target, goal = work ? v(target.x, target.y + 3.4, target.z) : PLACE.drone.clone().add(v(0, 0.3, 0));
    this.at.lerp(goal, near(1.8, dt));
    const far = this.at.distanceTo(goal), up = this.at.y > 1.2;
    this.g.position.copy(this.at);
    if (up) this.g.position.y += Math.sin(time * 3) * 0.12;
    this.g.rotation.z = clamp((this.at.x - goal.x) * 0.05, -0.35, 0.35); // Leans into the flight.
    this.blades.forEach((b, i) => { b.rotation.y += dt * (up ? 34 : 0) * (i % 2 ? 1 : -1); });
    const beam = this.cone.material as THREE.MeshBasicMaterial;
    beam.opacity += ((work && far < 1.2 ? 0.3 + 0.12 * Math.sin(time * 9) : 0) - beam.opacity) * near(6, dt); // The question beam.
    this.skin.color.set(this.on ? 0xffffff : COLOR.dead);
  }
}
