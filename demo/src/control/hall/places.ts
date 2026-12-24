// WHAT: the fixed places of the bank district: shop, database, router, Kafka, Redis, vault, scale, experiment pads and the drone.
// WHY: each one stands for a real part of Paisa-X and reacts to its live numbers.
// SAFE TO CHANGE: shapes and sizes.
import * as THREE from "three";
import { chance, clamp, COLOR, GATEWAYS, glow, HUE, laneZ, Model, near, PAINT, person, PLACE, tree, v } from "./kit";

const heap = (scene: THREE.Object3D, shape: THREE.BufferGeometry, material: THREE.Material, most: number) => { // Many equal things, drawn in one go.
  const m = new THREE.InstancedMesh(shape, material, most);
  m.frustumCulled = false; m.count = 0;
  scene.add(m);
  return m;
};
const dummy = new THREE.Object3D();

function paving() { // The plaza and the street, drawn once as a picture.
  const X = -42, Z = -28, SIZE = 88, N = 3072, k = N / SIZE, c = document.createElement("canvas");
  c.width = c.height = N;
  const p = c.getContext("2d")!, at = (x: number, z: number): [number, number] => [(x - X) * k, (z - Z) * k];
  p.fillStyle = "#c2c4be"; p.fillRect(0, 0, N, N);
  const tile = 2 * k;
  for (let i = 0; i < SIZE / 2; i++) for (let j = 0; j < SIZE / 2; j++) { // Stone slabs, each a little different.
    const n = chance(i * 91 + j * 17);
    p.fillStyle = n > 0.5 ? `rgba(255,255,255,${(n - 0.5) * 0.24})` : `rgba(60,58,48,${(0.5 - n) * 0.16})`;
    p.fillRect(i * tile, j * tile, tile, tile);
  }
  p.strokeStyle = "rgba(70,72,66,.28)"; p.lineWidth = 2;
  for (let i = 0; i <= SIZE; i += 2) { p.beginPath(); p.moveTo(i * k, 0); p.lineTo(i * k, N); p.moveTo(0, i * k); p.lineTo(N, i * k); p.stroke(); }
  const line = (color: string, w: number, ...points: number[][]) => { p.strokeStyle = color; p.lineWidth = w * k; p.beginPath(); points.forEach(([x, z], i) => (i ? p.lineTo(...at(x, z)) : p.moveTo(...at(x, z)))); p.stroke(); };
  const text = (words: string, x: number, z: number, size: number) => { p.fillStyle = "rgba(47,54,55,.62)"; p.font = `700 ${size * k}px "Anek Latin Variable", sans-serif`; p.textAlign = "center"; p.textBaseline = "middle"; p.fillText(words, ...at(x, z)); }; // Letters set into the stone.
  const inlay = (x: number, z: number, w: number, d: number) => { p.fillStyle = "rgba(241,242,238,.55)"; p.fillRect(...at(x, z), w * k, d * k); line("#a98a4c", 0.09, [x, z], [x + w, z], [x + w, z + d], [x, z + d], [x, z - 0.045]); }; // A lighter area with a brass edge.
  for (const g of GATEWAYS) inlay(3.2, laneZ(g) - 3.35, 12.4, 6.7);
  inlay(-17, 11.2, 12, 8.8); inlay(-32.5, -5.5, 7.6, 11); inlay(20.5, 7, 13, 13); inlay(-13.6, -11, 9.2, 6); inlay(-19, -9.4, 6, 5.6);
  for (const r of [4.3, 4.9]) { p.strokeStyle = "#a98a4c"; p.lineWidth = 0.09 * k; p.beginPath(); p.arc(...at(PLACE.hub.x, 0), r * k, 0, Math.PI * 2); p.stroke(); } // Rings around the router.
  p.fillStyle = "#4a5051"; p.fillRect(...at(X, 22.6), N, 4 * k); // The street.
  line("#e4e6e1", 0.3, [X, 22.45], [X + SIZE, 22.45]); line("#e4e6e1", 0.3, [X, 26.75], [X + SIZE, 26.75]);
  p.setLineDash([1.4 * k, 1.1 * k]); line("rgba(255,255,255,.75)", 0.13, [X, 24.6], [X + SIZE, 24.6]); p.setLineDash([]);
  for (let i = 0; i < 7; i++) line("rgba(255,255,255,.85)", 0.42, [-1.8 + i * 0.9, 22.9], [-1.8 + i * 0.9, 26.3]); // A crossing for people.
  text("SHOP", -28.7, 4.6, 1.1); text("KAFKA", -14.4, 19, 1.1); text("REDIS", -9, -5.75, 0.9); text("MONEY CHECK", 27, 19.1, 0.95);
  inlay(-15, 38.6, 30, 15); text("ONE BUNDLE = ONE LOST PAYMENT", 0, 52.3, 1.1);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map }));
  floor.position.set(X + SIZE / 2, 0, Z + SIZE / 2);
  floor.receiveShadow = true;
  return floor;
}

export function ground(scene: THREE.Scene) { // Plaza, skyline, trees, lamps, people and a cash van.
  const flat = (w: number, d: number, color: number, y: number, z = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color })); m.position.set(0, y, z); scene.add(m); };
  flat(500, 500, COLOR.floor, -0.04); flat(500, 4, COLOR.street, -0.02, 24.6);
  scene.add(paving());

  const city = new Model(); // The skyline: pale, so it stays behind the banks.
  const house = (x: number, z: number, w: number, d: number, h: number, n: number) => {
    const wall = [0xe4e6e1, 0xd8dbd6, 0xeceae3, 0xd2d6d2][n % 4], glass = [0xc3cac7, 0xb9c2bf, 0xccd1cd][n % 3];
    city.box(w, h, d, wall, x, 0, z).box(w * 0.92, 0.3, d * 0.92, glass, x, h, z).box(w * 0.4, 1.2, d * 0.4, wall, x - w * 0.15, h, z);
    if (n % 2) for (let y = 1.4; y < h - 0.8; y += 1.5) city.box(w + 0.06, 0.8, d + 0.06, glass, x, y, z); // Long window bands,
    else for (let i = 0; i < Math.floor(w / 1.1); i++) city.box(0.5, h - 2.2, d + 0.06, glass, x - w / 2 + 0.85 + i * 1.1, 1.4, z).box(w + 0.06, h - 2.2, 0.5, glass, x, 1.4, z - d / 2 + 0.85 + (i % Math.floor(d / 1.1)) * 1.1); // or tall windows.
  };
  for (let i = 0, x = -44; x < 42; i++) { const w = 5 + chance(i + 40) * 4; house(x + w / 2, -27 - chance(i) * 3, w, 6, 7 + chance(i + 20) * 13, i); x += w + 0.8; }
  for (let i = 0, x = -58; x < 58; i++) { const w = 7 + chance(i + 70) * 5; house(x + w / 2, -39, w, 7, 14 + chance(i + 90) * 16, i + 1); x += w + 1.4; }
  for (let i = 0, z = -22; z < 18; i++) { const d = 5 + chance(i + 10) * 3; house(44, z + d / 2, 6, d, 5 + chance(i + 30) * 6, i + 2); z += d + 0.9; }
  const back = new THREE.Mesh(city.shape(), PAINT);
  back.receiveShadow = true;
  scene.add(back);

  const m = new Model();
  for (const [x, z] of [[-34, -14], [-26, -17], [-17, -18], [-3, -18], [21.5, -11], [21.5, -18], [28, -14], [35, -8], [35, 2], [-34, 12], [-24, 15], [17, 20.3], [36, 20], [-24, 30], [-10, 30], [10, 30], [24, 30]]) tree(m, x, z, 0.9 + chance(x) * 0.5);
  for (const [x, z] of [[-30, 20.6], [-14, 20.9], [8, 20.6], [31, 20.9], [-20, -14.5], [13, -20]]) m.tube(0.28, 0.35, COLOR.dark, x, 0, z).tube(0.07, 4.6, COLOR.dark, x, 0, z, 0.05, 10).tube(0.16, 0.12, COLOR.brass, x, 4.6, z).add(new THREE.SphereGeometry(0.34, 16, 12), COLOR.lamp, x, 5, z); // Street lamps.
  for (const [x, z] of [[-29, -12], [-20, 17.5], [27, -9.5], [2, 20.4]]) { m.box(2.4, 0.12, 0.7, COLOR.wood, x, 0.5, z); for (const s of [-0.9, 0.9]) m.box(0.2, 0.5, 0.6, COLOR.dark, x + s, 0, z); } // Benches.
  person(m, 20.8, 4.8, 0.4); person(m, -20.4, 4.6, 2.4, COLOR.rust); person(m, 1.6, 18.6, 1.1, COLOR.pine); person(m, 21.6, 19, 2.2, COLOR.rust); person(m, -27, 16.6, 0.6); person(m, -1, 24.2, 1.5, COLOR.pine);

  const t = new Model(); // An armoured cash van on the street.
  t.box(4.6, 2.2, 2.2, COLOR.dark, 0, 0.7).box(4.66, 0.4, 2.26, COLOR.act, 0, 1.45).box(4.5, 0.12, 2, COLOR.steel, 0, 2.9).box(1.5, 1.75, 2.1, COLOR.dark, 3, 0.7).box(1.1, 0.8, 2.1, COLOR.dark, 4.2, 0.7).box(0.08, 0.7, 1.7, COLOR.glass, 3.74, 1.6).box(0.7, 0.55, 2.14, COLOR.glass, 3.2, 1.7).box(0.12, 0.35, 2.1, COLOR.steel, 4.78, 0.55).box(0.5, 0.3, 2.24, COLOR.glass, -1, 2.1);
  for (const x of [-1.4, 3.7]) for (const z of [-0.95, 0.95]) t.add(new THREE.CylinderGeometry(0.48, 0.48, 0.34, 20).rotateX(Math.PI / 2), 0x23292a, x, 0.48, z).add(new THREE.CylinderGeometry(0.22, 0.22, 0.38, 12).rotateX(Math.PI / 2), COLOR.shade, x, 0.48, z);
  for (const z of [-0.8, 0.8]) t.box(0.06, 0.2, 0.32, COLOR.lamp, 4.76, 1, z);
  const van = t.mesh();
  van.position.set(13, 0, 25.6);
  scene.add(m.mesh(), van);
}

export function shop(scene: THREE.Scene) { // Where payments come from.
  const m = new Model();
  m.box(5, 3.7, 7, COLOR.wall).box(5.1, 0.5, 7.1, COLOR.dark).box(5.4, 0.22, 7.4, COLOR.dark, 0, 3.7).box(4.9, 0.3, 6.9, COLOR.shade, 0, 3.92);
  m.box(0.1, 2, 4.3, COLOR.dark, 2.5, 0.9, 0.9).box(0.14, 2.5, 1.2, COLOR.pine, 2.5, 0.1, -2.5).box(0.16, 1.2, 0.8, 0x9fb4b4, 2.51, 1.1, -2.5).box(0.1, 0.3, 0.06, COLOR.act, 2.62, 1.2, -2.05); // Window and door.
  for (const y of [1.05, 1.75]) { m.box(0.5, 0.06, 4.1, COLOR.wood, 2.45, y, 0.9); for (let i = 0; i < 11; i++) m.tube(0.11, 0.24 + 0.2 * chance(i + y), [COLOR.rust, COLOR.pine, COLOR.act, COLOR.wall][i % 4], 2.6, y + 0.06, -0.9 + i * 0.36, 0.09, 10); } // Goods on the shelves.
  m.box(0.9, 0.95, 3.2, COLOR.wood, 3.5, 0, 2.6).box(1, 0.08, 3.3, COLOR.dark, 3.5, 0.95, 2.6).box(0.35, 0.3, 0.4, COLOR.dark, 3.5, 1.03, 1.9); // Counter and till.
  for (let i = 0; i < 9; i++) m.add(new THREE.BoxGeometry(1.7, 0.09, 0.78), i % 2 ? COLOR.wall : COLOR.rust, 3.2, 3.05, (i - 4) * 0.78, 0, 0, -0.36).box(0.07, 0.24, 0.78, i % 2 ? COLOR.wall : COLOR.rust, 3.98, 2.52, (i - 4) * 0.78); // The awning.
  m.box(1.5, 0.7, 1.1, COLOR.wall, -1, 4.2, -1.8).tube(0.4, 0.06, COLOR.dark, -1, 4.9, -1.8);
  m.box(1.9, 0.2, 1, COLOR.wall, 4.2, 0, -2.3).add(new THREE.BoxGeometry(1.5, 2.9, 0.5), COLOR.dark, 4.2, 1.6, -2.3, -0.22).add(new THREE.BoxGeometry(1.2, 0.85, 0.08), 0xd7efe2, 4.2, 2.35, -2.2, -0.22); // A giant card terminal: here a payment begins.
  for (let i = 0; i < 12; i++) m.add(new THREE.BoxGeometry(0.3, 0.2, 0.1), i === 9 ? COLOR.bad : i === 11 ? COLOR.good : COLOR.shade, 3.8 + (i % 3) * 0.4, 1.62 - Math.floor(i / 3) * 0.29, -2.02 + Math.floor(i / 3) * 0.065, -0.22);
  person(m, 4.8, 3, 3.1, COLOR.rust); person(m, 6, -3, 2.2, COLOR.pine);
  const mesh = m.mesh();
  mesh.position.set(PLACE.shop.x - 3.6, 0, 0);
  scene.add(mesh);
}

export class Gate { // Every payment is saved in Postgres before a gateway is called: a stone arch, and a wall of safe-deposit boxes.
  private beam: THREE.Mesh;
  private drawer: THREE.Mesh;
  private flash = 0;
  private count = 0;
  constructor(scene: THREE.Scene) {
    const m = new Model();
    for (const z of [-1.5, 1.5]) m.box(1, 0.3, 0.75, COLOR.shade, 0, 0, z).box(0.8, 2.7, 0.55, COLOR.wall, 0, 0.3, z).box(0.95, 0.12, 0.7, COLOR.brass, 0, 2.9, z);
    m.box(1, 0.6, 3.9, COLOR.wall, 0, 3.02).box(1.12, 0.12, 4.1, COLOR.brass, 0, 3.62).box(0.9, 0.25, 3.6, COLOR.shade, 0, 3.74); // The arch.
    m.box(5.4, 0.3, 2, COLOR.shade, 0, 0, -6).box(5, 3.7, 1.5, COLOR.dark, 0, 0.3, -6).box(5.3, 0.3, 1.8, COLOR.wall, 0, 4, -6).box(5.34, 0.08, 1.84, COLOR.brass, 0, 4.3, -6);
    for (let i = 0; i < 48; i++) { const [x, y] = [-2.1 + (i % 8) * 0.6, 0.45 + Math.floor(i / 8) * 0.58]; m.box(0.54, 0.52, 0.06, i % 5 ? COLOR.steel : 0x8f9693, x, y, -5.23).tube(0.05, 0.08, COLOR.brass, x + 0.14, y + 0.22, -5.17, 0.05, 8); } // 48 little doors.
    const mesh = m.mesh();
    this.drawer = new Model(false).box(0.52, 0.5, 0.9, COLOR.brass, 0, -0.25, -0.45).box(0.4, 0.3, 0.02, COLOR.act, 0, -0.15, 0.01).mesh();
    this.beam = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.2).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: COLOR.good, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    mesh.position.x = this.beam.position.x = PLACE.gate.x; this.beam.position.y = 1.7;
    scene.add(mesh, this.beam, this.drawer);
  }
  scan() { this.flash = 1; this.count += 11; } // A payment was saved: one box opens.
  update(dt: number) {
    this.flash -= this.flash * near(3, dt);
    (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.08 + this.flash * 0.6;
    this.drawer.position.set(PLACE.gate.x - 2.1 + (this.count % 8) * 0.6, 0.71 + (Math.floor(this.count / 8) % 6) * 0.58, -5.3 + this.flash * 0.75);
  }
}

export class Hub { // The router: a round hall. Its brass arrow turns to the gateway each payment really goes to, and its ticker shows real shares.
  private arrow = new THREE.Group();
  private aim = 0; private dip = 0;
  private paper = document.createElement("canvas");
  private tape: THREE.CanvasTexture;
  private words = "";
  constructor(scene: THREE.Scene) {
    const m = new Model();
    m.tube(3.7, 0.14, COLOR.shade, 0, 0, 0, 3.7, 56).tube(3.45, 0.14, COLOR.wall, 0, 0.14, 0, 3.45, 56).tube(2.1, 0.22, COLOR.dark, 0, 0.28, 0, 2, 48).add(new THREE.TorusGeometry(2.02, 0.05, 8, 56).rotateX(Math.PI / 2), COLOR.brass, 0, 0.5);
    for (const a of [55, 90, 125, 235, 270, 305]) { const x = Math.cos(a * Math.PI / 180) * 3, z = Math.sin(a * Math.PI / 180) * 3; m.box(0.6, 0.14, 0.6, COLOR.shade, x, 0.28, z).tube(0.2, 2.9, COLOR.wall, x, 0.42, z, 0.17, 16).tube(0.18, 0.14, COLOR.brass, x, 3.2, z, 0.26, 16); } // Columns, away from the rails.
    const ring = new THREE.RingGeometry(2.55, 3.35, 64).rotateX(-Math.PI / 2); // An open roof, so the cards stay visible.
    m.add(ring, COLOR.wall, 0, 3.98, 0).add(new THREE.CylinderGeometry(3.35, 3.35, 0.12, 64, 1, true), COLOR.brass, 0, 3.4, 0).add(new THREE.CylinderGeometry(3.42, 3.42, 0.08, 64, 1, true), COLOR.brass, 0, 3.98, 0);
    for (const a of [0, 1, 2]) { const x = Math.cos(a * 2.094 + 1.57) * 2.6, z = Math.sin(a * 2.094 + 1.57) * 2.6; m.rod([x, 3.9, z], [0, 4.25, 0], 0.045, COLOR.dark); } // The arrow stands on three thin arms.
    const table = m.mesh();
    table.position.set(PLACE.hub.x, 0, 0);

    this.paper.width = 2048; this.paper.height = 64;
    this.tape = new THREE.CanvasTexture(this.paper);
    this.tape.wrapS = THREE.RepeatWrapping; this.tape.colorSpace = THREE.SRGBColorSpace; this.tape.anisotropy = 4;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(3.38, 3.38, 0.56, 64, 1, true), new THREE.MeshBasicMaterial({ map: this.tape, side: THREE.DoubleSide }));
    band.position.set(PLACE.hub.x, 3.7, 0);

    const a = new Model(false).tube(0.3, 0.3, COLOR.dark, 0, -0.1, 0, 0.3, 24).box(2.3, 0.14, 0.24, COLOR.act, 0.55, 0.05).box(0.7, 0.14, 0.6, COLOR.dark, -0.85, 0.05);
    a.add(new THREE.CylinderGeometry(0.62, 0.62, 0.14, 3).rotateY(Math.PI / 2), COLOR.act, 1.95, 0.12);
    this.arrow.add(a.mesh());
    this.arrow.position.set(PLACE.hub.x, 4.35, 0);
    this.arrow.traverse((o) => { o.castShadow = false; }); // It moves all the time, and the shadows are only drawn when a building moves.
    scene.add(table, band, this.arrow);
    this.ticker("");
  }
  ticker(words: string) { // Writes the text that runs around the roof.
    if (words === this.words) return;
    this.words = words;
    const p = this.paper.getContext("2d")!;
    p.fillStyle = "#1b2021"; p.fillRect(0, 0, 2048, 64);
    p.fillStyle = "#ffc400"; p.font = '600 40px "Anek Latin Variable", sans-serif'; p.textBaseline = "middle";
    for (const x of [0, 1024]) p.fillText(words, x + 12, 34, 1000);
    this.tape.needsUpdate = true;
  }
  send(gateway: string) { this.aim = -Math.atan2(laneZ(gateway), 13.6); this.dip = 1; } // Point at this gateway.
  update(dt: number) {
    this.dip -= this.dip * near(2.6, dt);
    this.arrow.rotation.y += (this.aim - this.arrow.rotation.y) * near(6, dt);
    this.arrow.scale.setScalar(1 + this.dip * 0.12);
    this.tape.offset.x = (this.tape.offset.x + dt * 0.02) % 1;
  }
}

export class Kafka { // The event store, as a post office. When it stops, letters pile up in front of it and none is lost.
  waiting = 0; on = true;
  private shown = 0;
  private letters: THREE.InstancedMesh;
  private door: THREE.Mesh;
  private light: THREE.Mesh;
  constructor(scene: THREE.Scene) {
    const g = new THREE.Group(), m = new Model();
    m.box(8.4, 0.3, 5.2, COLOR.shade).box(8, 3.5, 0.35, COLOR.wall, 0, 0.3, 2.3).box(0.35, 3.5, 4.6, COLOR.wall, 3.85, 0.3).box(0.35, 3.5, 4.6, COLOR.wall, -3.85, 0.3).box(8.5, 0.24, 5.4, COLOR.dark, 0, 3.8).box(8.3, 0.55, 0.3, COLOR.pine, 0, 3.3, -2.35);
    m.box(8.6, 0.1, 5.5, COLOR.brass, 0, 4.04).box(7.6, 0.5, 4.4, COLOR.wall, 0, 4.14); // Roof.
    for (const x of [-3.85, 3.85]) m.box(0.5, 0.14, 0.5, COLOR.shade, x, 0.3, -2.45).tube(0.18, 2.75, COLOR.wall, x, 0.44, -2.45, 0.15, 16).box(0.44, 0.12, 0.44, COLOR.brass, x, 3.18, -2.45); // Columns beside the gate.
    for (let i = 0; i < 3; i++) { // Its partitions: three racks of machines.
      const x = (i - 1) * 2.35;
      m.box(1.9, 2.5, 1.8, COLOR.dark, x, 0.3, 0.9);
      for (let j = 0; j < 7; j++) m.box(1.7, 0.26, 0.06, j % 2 ? 0x59615f : COLOR.steel, x, 0.45 + j * 0.32, -0.02).box(0.07, 0.07, 0.05, j % 3 ? COLOR.good : COLOR.act, x + 0.7, 0.55 + j * 0.32, -0.06).box(0.5, 0.05, 0.05, COLOR.dark, x - 0.4, 0.56 + j * 0.32, -0.06);
    }
    m.box(1.5, 0.95, 0.12, COLOR.wall, 0, 3.75, -2.75).add(new THREE.ConeGeometry(0.62, 0.42, 3, 1).rotateZ(Math.PI).scale(1, 1, 0.2), COLOR.brass, 0, 4.42, -2.82); // An envelope above the gate.
    for (const x of [-4.4, 4.4]) m.box(0.55, 1.1, 0.5, COLOR.bad, x, 0, -3).box(0.36, 0.06, 0.52, COLOR.dark, x, 0.82, -3); // Letter boxes.
    m.box(0.8, 0.3, 0.4, COLOR.dark, -3.4, 4.64, -1.6);
    const shutter = new Model(false);
    for (let i = 0; i < 12; i++) shutter.box(7.3, 0.25, i % 2 ? 0.12 : 0.18, i % 4 < 2 ? COLOR.bad : 0xb52d20, 0, -1.6 + i * 0.267);
    this.door = shutter.mesh();
    this.door.position.z = -2.3;
    this.light = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10), glow(COLOR.good));
    this.light.position.set(-3.4, 5.1, -1.6);
    person(m, 5.3, -1.6, 2.6);
    g.add(m.mesh(), this.door, this.light);
    this.letters = heap(g, [0, 1, 2, 3].reduce((b, i) => b.box(0.7, 0.11, 0.5, i % 2 ? COLOR.wall : 0xe6dcc3, (chance(i) - 0.5) * 0.05, -0.25 + i * 0.12), new Model(false)).box(0.12, 0.5, 0.53, COLOR.rust, 0, -0.26).shape(), PAINT, 160); // Bundles of letters.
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
      dummy.position.set((i % 8 - 3.5) * 0.8, 0.27 + Math.floor(i / 32) * 0.5, -3.4 - (Math.floor(i / 8) % 4) * 0.8);
      dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
      this.letters.setMatrixAt(i, dummy.matrix);
    }
    this.letters.count = n;
    this.letters.instanceMatrix.needsUpdate = true;
  }
}

export class Redis { // The router's short-term memory, as a rate board: one bar per gateway, as high as its accepted payments of the last minute.
  on = true;
  rates: Record<string, number> = {}; // 0 to 1.
  private bars: THREE.Mesh[];
  constructor(scene: THREE.Scene) {
    const g = new THREE.Group(), m = new Model();
    m.box(6.2, 0.2, 2, COLOR.shade).box(5.9, 3.3, 0.35, COLOR.dark, 0, 0.55, -0.2).box(6.1, 0.1, 0.45, COLOR.brass, 0, 3.85, -0.2).box(6.1, 0.1, 0.45, COLOR.brass, 0, 0.47, -0.2);
    for (const x of [-2.4, 2.4]) m.box(0.3, 0.4, 0.7, COLOR.wall, x, 0.2, -0.2);
    for (let i = 0; i < 4; i++) m.box(5.4, 0.025, 0.02, COLOR.steel, 0, 1.4 + i * 0.6, -0.01); // Lines at 25, 50, 75 and 100%.
    this.bars = GATEWAYS.map((name, i) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.66, 1, 0.14).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: HUE[name] }));
      bar.position.set((i - 2) * 1.08, 0.8, 0.06);
      bar.scale.y = 0.02;
      return bar;
    });
    g.add(m.mesh(), ...this.bars);
    g.position.copy(PLACE.redis);
    scene.add(g);
  }
  update(dt: number) { this.bars.forEach((b, i) => { b.scale.y += ((this.on ? Math.max(0.02, (this.rates[GATEWAYS[i]] ?? 0) * 2.4) : 0.02) - b.scale.y) * near(3, dt); }); } // Stopped: the board is empty.
}

const GOLD = 105; // Most gold bars beside the vault.
export class Vault { // Money that a gateway confirmed. One gold bar is one payment that arrived while you watched.
  private body = new THREE.Group();
  private wheel = new THREE.Group();
  private pop = 0;
  private turn = 0;
  private bars: THREE.InstancedMesh;
  private paid = 0;
  constructor(scene: THREE.Scene) {
    const m = new Model(), side = (r: number, h: number, x: number, color: number, n = 48) => m.add(new THREE.CylinderGeometry(r, r, h, n).rotateZ(Math.PI / 2), color, x, 3.6, 0);
    side(3.4, 5, 3, COLOR.shade); side(3.5, 0.35, 0.6, COLOR.steel); side(3.5, 0.35, 5.4, COLOR.steel); side(3.46, 0.2, 3, COLOR.pine);
    side(2.75, 0.45, 0.3, COLOR.wall); side(2.35, 0.55, 0.28, COLOR.steel); side(2.1, 0.62, 0.26, COLOR.wall);
    for (let i = 0; i < 16; i++) m.add(new THREE.CylinderGeometry(0.13, 0.13, 0.2, 10).rotateZ(Math.PI / 2), COLOR.dark, 0.02, 3.6 + Math.sin(i * 0.3927) * 2.55, Math.cos(i * 0.3927) * 2.55); // Bolts.
    for (let i = 0; i < 24; i++) m.add(new THREE.CylinderGeometry(0.08, 0.08, 0.1, 8).rotateZ(Math.PI / 2), COLOR.dark, 0.4, 3.6 + Math.sin(i * 0.2618) * 3.2, Math.cos(i * 0.2618) * 3.2);
    for (const y of [2.1, 5.1]) m.box(0.5, 0.7, 0.8, COLOR.dark, 0.2, y - 0.35, 2.9).tube(0.16, 0.9, COLOR.steel, 0.1, y - 0.45, 3.25); // Hinges.
    m.box(5.6, 0.5, 7.4, COLOR.dark, 3).box(5.2, 0.5, 1, COLOR.steel, 3, 0.4, -2).box(5.2, 0.5, 1, COLOR.steel, 3, 0.4, 2);
    m.box(7, 0.16, 8.6, COLOR.wall, 3).box(7.4, 0.08, 9, COLOR.shade, 3); // Steps.
    const w = new Model(false).add(new THREE.TorusGeometry(1.15, 0.1, 10, 40).rotateY(Math.PI / 2), COLOR.act).add(new THREE.SphereGeometry(0.34, 20, 14), COLOR.act); // The wheel turns when money arrives.
    for (let i = 0; i < 5; i++) { const a = i * 1.2566; w.rod([0, 0, 0], [0, Math.sin(a) * 1.4, Math.cos(a) * 1.4], 0.075, COLOR.steel).add(new THREE.SphereGeometry(0.15, 12, 8), COLOR.dark, 0, Math.sin(a) * 1.42, Math.cos(a) * 1.42); }
    this.body.add(m.mesh());
    this.wheel.add(w.mesh());
    this.wheel.position.set(-0.3, 3.6, 0);
    this.body.add(this.wheel);
    this.body.position.set(PLACE.vault.x, 0, 0);
    scene.add(this.body);
    const base = new Model().box(6.6, 0.3, 3.6, COLOR.shade, 0, 0).box(6.4, 0.08, 3.4, COLOR.brass, 0, 0.3).mesh();
    base.position.set(PLACE.vault.x + 2.8, 0, -6.2);
    scene.add(base);
    const bar = new THREE.CylinderGeometry(0.3, 0.42, 0.26, 4, 1).rotateY(Math.PI / 4).scale(1.3, 1, 0.62); // A gold bar is narrower on top.
    this.bars = heap(scene, new Model(false).add(bar, 0xf2b200).shape(), PAINT, GOLD);
  }
  hit() { this.pop = 1; this.turn += 0.5; this.paid++; } // A payment arrived.
  update(dt: number) {
    this.pop -= this.pop * near(6, dt);
    this.body.scale.setScalar(1 + this.pop * 0.035);
    this.wheel.rotation.x += (this.turn - this.wheel.rotation.x) * near(4, dt);
    for (let i = this.bars.count; i < Math.min(GOLD, this.paid); i++) { // 7 wide, 5 deep, 3 high. A new bar never moves again.
      dummy.position.set(PLACE.vault.x + 0.2 + (i % 7) * 0.88, 0.52 + Math.floor(i / 35) * 0.28, -7.4 + (Math.floor(i / 7) % 5) * 0.6);
      dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
      this.bars.setMatrixAt(i, dummy.matrix);
      this.bars.count = i + 1;
      this.bars.instanceMatrix.needsUpdate = true;
    }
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
    g.rotation.y = 0.615; // Faces the camera of the money check. From the side, a level beam would look tilted.
    scene.add(g);
  }
  update(dt: number, time: number) {
    const [a, b] = this.sides ?? [0, 0], most = Math.max(a, b, 1);
    const want = this.busy ? [COINS, COINS] : [Math.round((COINS * a) / most), Math.round((COINS * b) / most)]; // While counting, coins pour into both sides.
    const lean = this.busy ? Math.sin(time * 2.6) * 0.1 : a === b ? 0 : clamp(((b - a) / most) * 4, -0.24, 0.24) || Math.sign(b - a) * 0.05; // Any difference is visible.
    this.push += ((lean - this.tilt) * 16 - this.push * 3.6) * dt; // A spring, so it swings before it rests.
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

export const RACERS = [["static", 0x00846f], ["rolling", 0xd9601a], ["thompson", 0x8a3f7c]] as const; // The three routers and their colours, as in style.css.
export class Track { // The experiment: one bundle of notes is one payment that router lost.
  lost = [0, 0, 0];
  private shown = [0, 0, 0];
  private heaps: THREE.InstancedMesh[];
  constructor(scene: THREE.Scene) {
    this.heaps = RACERS.map(([, color], i) => {
      const g = new THREE.Group(), m = new Model(); // A round stone stand.
      m.tube(3.6, 0.22, COLOR.dark, 0, 0, 0, 3.5, 48).tube(3.3, 0.22, COLOR.wall, 0, 0.22, 0, 3.2, 48).box(3.5, 0.06, 3.5, COLOR.steel, 0, 0.44);
      m.add(new THREE.TorusGeometry(3.4, 0.06, 8, 56).rotateX(Math.PI / 2), COLOR.brass, 0, 0.44);
      g.add(m.mesh());
      g.position.set((i - 1) * 9, 0, PLACE.track.z);
      scene.add(g);
      return heap(g, [0, 1, 2, 3, 4].reduce((b, k) => b.box(0.92, 0.165, 0.92, color, (k % 2) * 0.03 - 0.015, -0.46 + k * 0.187), new Model(false).box(0.88, 0.9, 0.88, COLOR.wall, 0, -0.46)).box(0.26, 0.94, 0.95, COLOR.wall, 0, -0.47).box(0.97, 0.3, 0.3, COLOR.dark, 0, -0.15).shape(), PAINT, 100);
    });
  }
  update(dt: number) {
    this.heaps.forEach((m, i) => {
      this.shown[i] += clamp(this.lost[i] - this.shown[i], -dt * 90, dt * 26);
      const n = Math.max(0, Math.ceil(this.shown[i] - 0.01));
      for (let k = 0; k < n; k++) { // 9 per floor.
        const drop = clamp(this.shown[i] - k, 0, 3) / 3; // The newest bundles are still falling.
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

export class Drone { // The recovery worker. It flies to payments whose result is unknown, looks at them through its lens, and asks the gateway.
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
    m.add(new THREE.TorusGeometry(0.46, 0.07, 8, 32).rotateX(Math.PI / 2), COLOR.brass, 0, -0.62).rod([0.44, -0.62, 0], [1.1, -0.5, 0], 0.07, COLOR.brass); // A magnifying glass.
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), glow(COLOR.doubt));
    eye.position.set(0.55, 0.02, 0);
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
