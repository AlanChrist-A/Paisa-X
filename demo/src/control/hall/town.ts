// WHAT: the town around the banks: sky, clouds, studded grass, a grid of streets, houses, trees, cars, lamps and people.
// HOW: everything is built from boxes in code. Equal things (houses, trees, cars) are drawn in one go, so a whole town stays fast.
// SAFE TO CHANGE: ACROSS and ALONG (the streets), and the colours.
import * as THREE from "three";
import { chance, COLOR, Model, PAINT } from "./kit";
import { Crowd } from "./people";

const ACROSS = [24.6, -23, -47, -71, 68, 92], ALONG = [-39, 41, -67, 69, -95, 97]; // The middle of each street: z of the ones from left to right, x of the others.
const HALF = 2.7, WALK = 1.7, END = 125; // Half a street, a pavement, and the end of the town.
const WALLS = [0xe8453c, 0xffcf3a, 0xff9234, 0xf4e2b0, 0x56bd5a, 0xf59ac0, 0x9a70d6, 0x4fa8dc, 0xffffff], ROOFS = [0x8a4b32, 0xc9372f, 0x7d5a48, 0x5b6f86, 0xa55a2a, 0x3f8a55], CARS = [0xe8453c, 0xffcf3a, 0x3f9fe0, 0xffffff, 0x2fae5b, 0xff8a24];
const pick = (list: number[], n: number) => list[Math.floor(chance(n) * list.length)];
const nearStreet = (list: number[], n: number, gap: number) => list.some((s) => Math.abs(s - n) < gap);

function many(scene: THREE.Object3D, shape: THREE.BufferGeometry, places: [number, number, number, number, number][], colors: number[] | null, material: THREE.Material = PAINT, seed = 0) { // Places: x, z, turn, size, height.
  const m = new THREE.InstancedMesh(shape, material, places.length), d = new THREE.Object3D();
  places.forEach(([x, z, turn, size, high], i) => {
    d.position.set(x, 0, z); d.rotation.set(0, turn, 0); d.scale.set(size, size * high, size); d.updateMatrix(); m.setMatrixAt(i, d.matrix);
    if (colors) m.setColorAt(i, new THREE.Color(pick(colors, i * 7 + seed)));
  });
  m.castShadow = m.receiveShadow = material === PAINT; m.frustumCulled = false;
  scene.add(m);
  return m;
}

function grass(scene: THREE.Object3D) { // Bright green, with the round studs of a toy building plate.
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const p = c.getContext("2d")!;
  p.fillStyle = "#3fae45"; p.fillRect(0, 0, 128, 128);
  for (const x of [32, 96]) for (const y of [32, 96]) { for (const [dx, color] of [[5, "#2f8f38"], [0, "#4cc052"]] as const) { p.fillStyle = color; p.beginPath(); p.arc(x + dx, y + dx, 17, 0, 7); p.fill(); } }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(300, 300); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map }));
  floor.position.y = -0.03; floor.receiveShadow = true;
  scene.add(floor);
}

function streets(scene: THREE.Object3D) { // Grey roads with pale pavements, white dashes and crossings.
  const m = new Model(false), road = 0x6d7378, path = 0xd5d3cc, edge = 0xb9b7b0, white = 0xf6f6f2;
  const strip = (flip: boolean, at: number, from: number, to: number, side: number, w: number, h: number, color: number) => { const mid = (from + to) / 2, long = to - from; flip ? m.box(w, h, long, color, at + side, 0, mid) : m.box(long, h, w, color, mid, 0, at + side); };
  for (const flip of [false, true]) {
    const mine = flip ? ALONG : ACROSS, others = [...(flip ? ACROSS : ALONG)].sort((a, b) => a - b), cuts = [-END, ...others, END];
    for (const at of mine) {
      strip(flip, at, -END, END, 0, HALF * 2, flip ? 0.019 : 0.02, road);
      for (let i = 0; i + 1 < cuts.length; i++) { // From one crossing street to the next.
        const from = cuts[i] + (i ? HALF : 0), to = cuts[i + 1] - (i + 2 < cuts.length ? HALF : 0);
        for (const s of [-1, 1]) { strip(flip, at, from, to, s * (HALF + WALK / 2), WALK, 0.12, path); strip(flip, at, from, to, s * (HALF + 0.09), 0.18, 0.14, edge); }
        for (let x = from + 3.4; x < to - 3.4; x += 3.2) strip(flip, at, x, x + 1.5, 0, 0.16, 0.035, white);
        for (const x of [from + 0.5, to - 1.9]) if (Math.abs(x) < 80) for (let k = 0; k < 6; k++) strip(flip, at, x, x + 1.4, -2.2 + k * 0.88, 0.46, 0.036, white); // A crossing for people.
      }
    }
  }
  const mesh = m.mesh(); mesh.castShadow = false;
  scene.add(mesh);
}

function house() { // Three shapes: walls and roof get their colour per house, the rest is the same for all.
  const walls = new Model(), roof = new Model(false), rest = new Model(), glass = new Model(false), H = 3.2, side = new THREE.Shape().moveTo(-3, 0).lineTo(3, 0).lineTo(0, 2.1);
  for (let i = 0; i < 8; i++) walls.box(i % 2 ? 6 : 5.9, H / 8, i % 2 ? 5.4 : 5.3, i % 2 ? 0xffffff : 0xe2e2e2, 0, i * H / 8); // Wooden boards.
  walls.add(new THREE.ExtrudeGeometry(side, { depth: 5.3, bevelEnabled: false }).translate(0, 0, -2.65), 0xf1f1f1, 0, H);
  const long = Math.hypot(3.5, 2.45), tilt = Math.atan2(2.45, 3.5);
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) roof.add(new THREE.BoxGeometry(long / 6 + 0.02, 0.26, 6.3), i % 2 ? 0xffffff : 0xdcdcdc, s * (3.5 / 12 + i * 3.5 / 6), H + 2.2 - (i + 0.5) * 2.45 / 6 + (i % 2) * 0.05, 0, 0, 0, -s * tilt); // Rows of tiles.
  rest.box(1.15, 2.05, 0.12, 0xffffff, 0, 0.1, 2.72).box(0.92, 1.9, 0.14, 0x7a4b2e, 0, 0.12, 2.74).box(0.1, 0.1, 0.08, COLOR.brass, 0.3, 1, 2.84).box(1.7, 0.14, 1, 0xd5d3cc, 0, 0, 3.2).box(1.2, 0.05, 2.6, 0xd5d3cc, 0, 0, 4.9).box(0.7, 1.7, 0.7, 0xb5533c, 1.7, H + 0.7, -1.2).box(0.86, 0.16, 0.86, 0xd5d3cc, 1.7, H + 2.4, -1.2);
  for (const x of [-1.85, 1.85]) for (const s of [-1, 1]) { rest.box(1.36, 1.26, 0.1, 0xffffff, x, 1.12, s * 2.7); glass.box(1.1, 1, 0.12, 0xffffff, x, 1.25, s * 2.72); rest.box(0.08, 1, 0.16, 0xffffff, x, 1.25, s * 2.72).box(1.1, 0.08, 0.16, 0xffffff, x, 1.7, s * 2.72); }
  for (const s of [-1, 1]) { rest.box(0.1, 1.26, 1.5, 0xffffff, s * 3, 1.12); glass.box(0.12, 1, 1.24, 0xffffff, s * 3.01, 1.25); }
  glass.box(0.8, 0.8, 5.44, 0xffffff, 0, H + 0.5);
  return { walls: walls.shape(), roof: roof.shape(), rest: rest.shape(), glass: glass.shape() };
}
const treeShape = () => new Model(false).box(0.5, 1.7, 0.5, 0x7a4b2e).box(2.3, 1.5, 2.3, 0x2f9a3d, 0, 1.6).box(1.6, 1.1, 1.6, 0x39ad48, 0.35, 2.9, 0.2).box(1.3, 0.9, 1.4, 0x34a443, -0.95, 2.2, 0.7).box(1, 0.8, 1, 0x43ba52, -0.1, 3.8, -0.1).shape();
function car() {
  const paint = new Model(false).soft(3.5, 0.72, 1.7, 0xffffff, 0, 0.34, 0, 0.14).soft(1.9, 0.68, 1.5, 0xffffff, -0.15, 0.98, 0, 0.14), rest = new Model(false).box(1.95, 0.44, 1.32, 0x2d3a42, -0.15, 1.06).box(1.5, 0.44, 1.56, 0x2d3a42, -0.15, 1.06);
  for (const x of [-1.1, 1.1]) for (const z of [-0.8, 0.8]) rest.add(new THREE.CylinderGeometry(0.37, 0.37, 0.26, 16).rotateX(Math.PI / 2), 0x202324, x, 0.37, z).add(new THREE.CylinderGeometry(0.17, 0.17, 0.3, 10).rotateX(Math.PI / 2), 0xd5d3cc, x, 0.37, z);
  for (const z of [-0.55, 0.55]) rest.box(0.06, 0.2, 0.34, 0xfff2b8, 1.75, 0.62, z).box(0.06, 0.2, 0.34, 0xd23a2e, -1.75, 0.62, z);
  return { paint: paint.shape(), rest: rest.shape() };
}
function hall(scene: THREE.Object3D) { // The town hall, with columns and a clock.
  const m = new Model(), roof = new THREE.Shape().moveTo(-7, 0).lineTo(7, 0).lineTo(0, 2.6);
  m.box(14.5, 0.4, 8, 0xd5d3cc).box(12.4, 4.6, 5.6, 0xb98563, 0, 0.4, -0.8).box(13.4, 0.5, 7, 0xf6f1e4, 0, 5, -0.2).add(new THREE.ExtrudeGeometry(roof, { depth: 6.6, bevelEnabled: false }).translate(0, 0, -3.5), 0xf6f1e4, 0, 5.5).box(3.4, 4.4, 3.4, 0xb98563, 0, 6.8, -1.6).box(3.8, 0.4, 3.8, 0xf6f1e4, 0, 11.2, -1.6).add(new THREE.ConeGeometry(2.7, 2.2, 4).rotateY(Math.PI / 4), 0x7d5a48, 0, 12.7, -1.6);
  for (let i = 0; i < 6; i++) m.tube(0.34, 4.4, 0xffffff, -5.6 + i * 2.24, 0.5, 2.8, 0.3, 16);
  m.box(2, 3, 0.2, 0x7a4b2e, 0, 0.4, 2.05).add(new THREE.CylinderGeometry(1.15, 1.15, 0.16, 28).rotateX(Math.PI / 2), 0x2b2f33, 0, 9.4, 0.12).add(new THREE.CylinderGeometry(1, 1, 0.2, 28).rotateX(Math.PI / 2), 0xffffff, 0, 9.4, 0.14).box(0.1, 0.75, 0.06, 0x2b2f33, 0, 9.4, 0.26).box(0.5, 0.1, 0.06, 0x2b2f33, 0.22, 9.35, 0.26);
  const mesh = m.mesh(); mesh.position.set(1, 0, -32);
  scene.add(mesh);
}

export class Town {
  private sky: THREE.Mesh; private clouds: THREE.InstancedMesh;
  private windows = new THREE.MeshBasicMaterial(); private bulbs = new THREE.MeshBasicMaterial();
  private drivers: { z: number; way: number; speed: number; start: number }[] = [];
  private cars: THREE.InstancedMesh[];
  private crowd: Crowd;

  constructor(scene: THREE.Object3D) {
    grass(scene); streets(scene); hall(scene);

    const dome = new THREE.SphereGeometry(370, 24, 16), p = dome.getAttribute("position"), colors = new Float32Array(p.count * 3), low = new THREE.Color(COLOR.field), high = new THREE.Color(0x3d9be9); // Pale at the horizon, blue above.
    for (let i = 0; i < p.count; i++) low.clone().lerp(high, Math.min(1, Math.max(0, p.getY(i) / 170)) ** 0.7).toArray(colors, i * 3);
    dome.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.sky = new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false }));
    this.sky.renderOrder = -1;
    scene.add(this.sky);
    const cloud = new Model(false).box(9, 2, 4, 0xffffff).box(5, 2, 4.6, 0xffffff, -0.6, 1.2).box(4, 1.6, 3.4, 0xffffff, 3.6, 0.5, 0.8).shape();
    this.clouds = new THREE.InstancedMesh(cloud, new THREE.MeshBasicMaterial({ fog: false, toneMapped: false }), 22);
    this.clouds.frustumCulled = false; scene.add(this.clouds);

    // Houses stand on both sides of the streets from left to right. The banks and the park keep their space.
    const homes: [number, number, number, number, number][] = [], trees: typeof homes = [], lamps: typeof homes = [];
    for (const [row, z] of ACROSS.entries()) for (const s of [-1, 1]) for (let x = -END + 8, i = 0; x < END - 6; x += 8.6, i++) {
      const at = z + s * 8.6, inBanks = at > -20 && at < 22 && x > -35 && x < 37, inPark = at > 27 && at < 64 && Math.abs(x) < 23, atHall = Math.abs(at + 31.6) < 1 && Math.abs(x - 1) < 11, n = row * 100 + i + (s > 0 ? 50 : 0);
      if (nearStreet(ALONG, x, 7) || inBanks || inPark || atHall) continue;
      if (Math.hypot(x, at) > 118) continue;
      homes.push([x, at, s < 0 ? 0 : Math.PI, 0.94 + chance(n) * 0.16, 0.95 + chance(n + 9) * 0.4]);
      trees.push([x + 4.4, z + s * (6.6 + chance(n + 3) * 5), chance(n) * 6, 0.8 + chance(n + 5) * 0.5, 1]);
      if (i % 2) trees.push([x + 1, z + s * 13.4, chance(n) * 6, 0.9 + chance(n + 6) * 0.6, 1]);
      if (i % 3 === 0) lamps.push([x + 4.2, z + s * 3.1, s < 0 ? -Math.PI / 2 : Math.PI / 2, 1, 1]);
    }
    for (const [x, z] of [[-34, -14], [-27, -16], [-20, -17], [-3, -17.5], [4, -18], [23, -13], [23, -18], [30, -17], [35.6, -12], [35.6, 4], [-34.5, 12], [-34, 17], [-22, 19.4], [35.6, 19], [-27, 32], [-20, 33], [-21, 44], [21, 33], [22, 45], [-20, 57], [20, 57], [10, 60], [-9, 60.5]]) trees.push([x, z, chance(x) * 6, 0.85 + chance(z) * 0.5, 1]);
    for (const x of [-30, -10, 9, 30]) lamps.push([x, 21.5, Math.PI / 2, 1, 1]);
    const h = house(), post = new Model(false).box(0.4, 0.3, 0.4, 0x3a3f42).box(0.14, 4.4, 0.14, 0x3a3f42).box(1.3, 0.12, 0.14, 0x3a3f42, 0.6, 4.4).box(0.7, 0.12, 0.34, 0x3a3f42, 1.1, 4.34).shape();
    many(scene, h.walls, homes, WALLS); many(scene, h.roof, homes, ROOFS, PAINT, 31); many(scene, h.rest, homes, null); many(scene, h.glass, homes, null, this.windows);
    many(scene, treeShape(), trees, [0xffffff, 0xe6f2d8, 0xd2ecd2]);
    many(scene, post, lamps, null); many(scene, new Model(false).box(0.6, 0.08, 0.26, 0xffffff, 1.1, 4.27).shape(), lamps, null, this.bulbs);

    for (const [i, z] of ACROSS.slice(0, 4).entries()) for (const s of [-1, 1]) for (let k = 0; k < (i ? 3 : 4); k++) this.drivers.push({ z: z + s * 1.7, way: s, speed: 5 + chance(i * 5 + s + 2) * 2.5, start: k * 62 + chance(k * 3 + i) * 24 }); // Cars drive on the left, as in India. One speed per lane, so nobody hits the car in front.
    const c = car(), rows: typeof homes = this.drivers.map(() => [0, 0, 0, 1, 1]);
    this.cars = [many(scene, c.paint, rows, CARS), many(scene, c.rest, rows, null)];
    for (const m of this.cars) m.castShadow = false;

    const walks = ACROSS.slice(0, 3).flatMap((z, i) => [-1, 1].flatMap((s) => Array.from({ length: i ? 5 : 8 }, (_, k) => { const n = i * 40 + k + (s > 0 ? 20 : 0), x = -33 + chance(n) * 30 + (k % 2) * 34; return { a: [x, z + s * (3.35 + chance(n + 4) * 0.7)] as [number, number], b: [Math.min(37, x + 14 + chance(n + 2) * 16), z + s * (3.35 + chance(n + 4) * 0.7)] as [number, number], speed: 1.3 + chance(n + 1) * 0.9, start: chance(n + 7) }; })));
    const free = walks.filter((w) => !(w.a[1] > 20 && w.a[1] < 22.6 && w.a[0] < 25 && w.b[0] > 0)); // Nobody walks through the camera at the end of the film.
    for (let k = 0; k < 14; k++) { const s = k % 2 ? 1 : -1, x = -84 + k * 3, z = ACROSS[0] + s * (3.35 + chance(k) * 0.7); free.push({ a: [x, z], b: [x + 12 + chance(k + 5) * 8, z], speed: 1.2 + chance(k + 2) * 0.8, start: chance(k + 9) }); } // The street where the film opens.
    for (const [ax, az, bx, bz] of [[-33, 9, -23, 15], [-23, -9.5, -13, -12.5], [21.4, 4, 21.4, 19], [-4, 9, -4, 19], [-14, 9.6, 1, 9.6], [24, -12, 34, -12], [19.8, -3, 19.8, -16], [-12, 40, 12, 40], [-18, 36, -18, 52]]) free.push({ a: [ax, az], b: [bx, bz], speed: 1.4 + chance(ax) * 0.6, start: chance(bz) });
    this.crowd = new Crowd(scene, free);
  }

  update(time: number, night: number, cheer: number, still: boolean) {
    const d = new THREE.Object3D(), t = still ? 0 : time;
    (this.sky.material as THREE.MeshBasicMaterial).color.setRGB(1, 1, 1).lerp(new THREE.Color(0x0e1316), night);
    (this.clouds.material as THREE.MeshBasicMaterial).color.setRGB(1, 1, 1).lerp(new THREE.Color(0x20272b), night);
    this.windows.color.set(0xbfe6f5).lerp(new THREE.Color(0xffd34d), night); this.bulbs.color.set(0xffffff).lerp(new THREE.Color(0xffd98a), night); // Lit at night.
    for (let i = 0; i < 22; i++) { d.position.set((chance(i) * 420 + t * 0.9) % 420 - 210, 44 + chance(i + 30) * 34, -190 + chance(i + 60) * 330); d.rotation.set(0, 0, 0); d.scale.setScalar(0.8 + chance(i + 90) * 1.3); d.updateMatrix(); this.clouds.setMatrixAt(i, d.matrix); }
    this.clouds.instanceMatrix.needsUpdate = true;
    this.drivers.forEach(({ z, way, speed, start }, i) => { d.position.set((((start + t * speed) % 250) - 125) * way, 0, z); d.rotation.set(0, way > 0 ? 0 : Math.PI, 0); d.scale.setScalar(1); d.updateMatrix(); for (const m of this.cars) m.setMatrixAt(i, d.matrix); });
    for (const m of this.cars) m.instanceMatrix.needsUpdate = true;
    this.crowd.update(time, cheer, still);
  }
}
