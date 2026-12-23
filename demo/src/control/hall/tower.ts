// WHAT: one gateway: a stack of container modules. They are loose, so the stack can collapse and rebuild itself.
// WHY: each kind of failure must look different: a dead gateway collapses, a lost reply breaks the antenna, a slow one slows its belt.
// SAFE TO CHANGE: the STYLE of each building and the numbers in `broken`.
import * as THREE from "three";
import type { Fault, Gateway } from "../api";
import { Belt, chance, clamp, COLOR, ease, glow, HUE, lane, laneZ, Model, near, PAINT, THIN, person, SLOTS, slot, v, type Bits } from "./kit";

const STYLE: Record<string, number[]> = { // Floors of each of the 4 corners, so every gateway has its own outline.
  alpha: [6, 6, 5, 4], bravo: [4, 5, 4, 5], cosmos: [7, 4, 4, 3], delta: [5, 5, 6, 6], echo: [3, 4, 6, 4],
};
const REPLY = ["timeout_after_charge", "void_bug", "webhook_lost", "webhook_duplicate", "webhook_late", "webhook_reorder"]; // Failures of the gateway's messages.
const JAM = ["brownout", "timeout_in_flight"]; // Failures of the way to the gateway.
const GUARDS: Record<string, number[]> = { alpha: [-1.6, 3.6, 2], cosmos: [-4.4, -2.2, 0.4], echo: [-1.4, 3.7, 1.2] }; // Workers: x, z and direction.
const BLOCK = 1.36; // Size of one block.

function block() { // One container module: posts, rails, ribs, window frames and a door. White here, painted per gateway.
  const m = new Model(false), w = 1.86, h = BLOCK - 0.05, dark = 0x3c4241, soft = 0xdadcd8;
  m.box(w - 0.12, h - 0.12, w - 0.12, 0xffffff, 0, -h / 2 + 0.06);
  for (const x of [-1, 1]) for (const z of [-1, 1]) m.box(0.13, h, 0.13, dark, x * (w / 2 - 0.065), -h / 2, z * (w / 2 - 0.065)).box(0.2, 0.1, 0.2, 0x8b918f, x * (w / 2 - 0.09), h / 2 - 0.08, z * (w / 2 - 0.09)); // Posts and corner castings.
  for (const y of [-h / 2, h / 2 - 0.1]) for (const s of [-1, 1]) m.box(w - 0.2, 0.1, 0.1, soft, 0, y, s * (w / 2 - 0.05)).box(0.1, 0.1, w - 0.2, soft, s * (w / 2 - 0.05), y, 0);
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) if (s < 0 || i < 4) m.box(0.075, h - 0.24, 0.05, soft, -0.72 + i * 0.18, -h / 2 + 0.12, s * (w / 2 - 0.055)); // Ribs.
  for (const s of [-1, 1]) m.box(0.06, 0.62, 1.5, dark, s * (w / 2 - 0.05), -0.2).box(0.09, 0.05, 0.08, dark, s * (w / 2 - 0.02), 0.4, 0.4); // Window frames on the front and back.
  m.box(0.76, 0.66, 0.06, dark, 0.4, -0.22, w / 2 - 0.05).box(0.84, 0.05, 0.16, 0x8b918f, 0.4, -0.27, w / 2); // A side window with a sill.
  return m.shape();
}
function panes() { // The glass of one module. It has its own light.
  const m = new Model(false), w = 1.86;
  for (const s of [-1, 1]) for (const z of [-0.49, 0, 0.49]) m.box(0.05, 0.5, 0.42, 0xffffff, s * (w / 2 - 0.025), -0.14, z);
  for (const x of [0.22, 0.58]) m.box(0.31, 0.54, 0.05, 0xffffff, x, -0.16, w / 2 - 0.03);
  return m.shape();
}
function cooler() { // A roof unit with two fans and a pipe.
  const m = new Model(false), top = BLOCK / 2;
  m.box(1.25, 0.5, 0.8, COLOR.wall, 0, top, -0.1).box(1.3, 0.06, 0.85, COLOR.steel, 0, top, -0.1);
  for (const x of [-0.31, 0.31]) m.tube(0.27, 0.06, COLOR.dark, x, top + 0.5, -0.1, 0.27, 16).box(0.46, 0.02, 0.07, COLOR.shade, x, top + 0.56, -0.1, 0.6).box(0.07, 0.02, 0.46, COLOR.shade, x, top + 0.56, -0.1, 0.6);
  for (let i = 0; i < 5; i++) m.box(1.1, 0.03, 0.02, COLOR.steel, 0, top + 0.1 + i * 0.08, 0.31);
  return m.pipe([[0.5, top, 0.6], [0.5, top + 0.35, 0.6], [0.5, top + 0.35, 0.2]], 0.05, COLOR.steel).shape();
}
const SHAPES = { block: block(), panes: panes(), cooler: cooler() }; // Shared by all gateways.

type Pose = { home: THREE.Vector3; fall: THREE.Vector3; turn: THREE.Euler; delay: number };

export class Tower {
  group = new THREE.Group();
  belt: Belt;
  top: number; // Height of the roof, for the label.
  wreck = 0; // 0 = standing, 1 = collapsed.
  paused = false; // The router sends nothing here.
  moving = false; // The blocks are moving, so the shadows need a new drawing.
  private goal = 0;
  private faults: Fault[] = [];
  private poses: Pose[] = [];
  private walls: THREE.InstancedMesh;
  private lamps: THREE.InstancedMesh;
  private units: THREE.InstancedMesh; // Roof units, on the corners without the antenna.
  private roofs: number[] = []; // Which modules carry one.
  private lampLight = glow(COLOR.lamp);
  private skin = new THREE.MeshLambertMaterial({ vertexColors: true });
  private dish = new THREE.Group();
  private beacon: THREE.Mesh;
  private bar = new THREE.Group(); // The barrier in front of the door.
  private bend = 0; // How broken the antenna is.
  private time = Math.random() * 9;
  private dummy = new THREE.Object3D();

  constructor(public name: string, private bits: Bits) {
    const floors = STYLE[name] ?? [4, 4, 4, 4], z = laneZ(name);
    this.group.position.set(7.5, 0, z);
    const still = new Model(), high = Math.max(...floors), tall = floors.indexOf(high); // Everything that stays when the stack falls.
    still.box(5.4, 0.22, 5.2, COLOR.shade).box(5.5, 0.1, 5.3, COLOR.steel).box(4.6, 0.3, 4.6, 0xd6dad6);
    for (let i = 0; i < 13; i++) still.box(0.42, 0.02, 0.16, i % 2 ? COLOR.dark : COLOR.act, -2.45, 0.22, (i - 6) * 0.4, 0.6); // Warning stripes at the door.
    still.box(1.3, 0.12, 1.9, COLOR.dark, -2.35, 1.72).box(0.12, 1.7, 0.12, COLOR.steel, -2.85, 0.2, -0.88).box(0.12, 1.7, 0.12, COLOR.steel, -2.85, 0.2, 0.88).box(1.3, 0.06, 1.9, COLOR.act, -2.35, 1.84); // The roof over the door.
    for (const [x, d] of [[-2.9, 2.2], [2.9, 2.2], [2.9, -2.2]]) still.tube(0.12, 0.85, COLOR.act, x, 0, d, 0.12, 12).tube(0.125, 0.16, COLOR.dark, x, 0.5, d, 0.125, 12); // Bollards.
    still.box(1, 1.25, 0.55, COLOR.steel, 1.3, 0.3, 2.35).box(0.42, 1, 0.03, COLOR.shade, 1.05, 0.42, 2.64).box(0.42, 1, 0.03, COLOR.shade, 1.55, 0.42, 2.64).box(0.05, 0.2, 0.04, COLOR.act, 1.3, 0.8, 2.66); // The power cabinet.
    if (GUARDS[name]) person(still, GUARDS[name][0], GUARDS[name][1], GUARDS[name][2]);
    floors.forEach((n, corner) => {
      for (let f = 0; f < n; f++) {
        const id = this.poses.length + name.length * 31, x = (corner % 2 - 0.5) * 1.9, d = (corner > 1 ? 1 : -1) * 0.95, a = chance(id) * Math.PI * 2, far = 1.1 + chance(id + 7) * 1.7;
        this.poses.push({
          home: v(x, 0.3 + BLOCK * 0.5 + f * BLOCK, d),
          fall: v(Math.cos(a) * far, 0.75 + chance(id + 3) * 0.9 + f * 0.13, Math.sin(a) * far), // Close to the base, so rubble never lies on a belt.
          turn: new THREE.Euler(chance(id + 1) * 5 - 2.5, chance(id + 2) * 5 - 2.5, chance(id + 4) * 5 - 2.5),
          delay: (1 - f / 7) * 0.35, // The top falls first.
        });
      }
    });
    this.top = Math.max(...floors) * BLOCK + 0.3;
    this.walls = new THREE.InstancedMesh(SHAPES.block, this.skin, this.poses.length);
    let count = 0;
    floors.forEach((n, corner) => { count += n; if (corner !== tall) this.roofs.push(count - 1); });
    this.units = new THREE.InstancedMesh(SHAPES.cooler, PAINT, this.roofs.length);
    this.units.castShadow = true;
    this.lamps = new THREE.InstancedMesh(SHAPES.panes, this.lampLight, this.poses.length); // The windows.
    this.walls.castShadow = this.walls.receiveShadow = true;
    this.walls.userData.gateway = this.group.userData.gateway = name; // Tells a click which gateway it hit.
    this.group.add(this.walls, this.lamps, this.units);

    this.dish.position.set((tall % 2 - 0.5) * 1.9, this.top, (tall > 1 ? 1 : -1) * 0.95);
    const bowl = new Model(false).add(new THREE.SphereGeometry(0.85, 24, 10, 0, Math.PI * 2, Math.PI - 1.1, 1.1), COLOR.wall).add(new THREE.TorusGeometry(0.76, 0.035, 6, 28).rotateX(Math.PI / 2), COLOR.steel, 0, -0.385, 0);
    for (let i = 0; i < 3; i++) bowl.rod([Math.cos(i * 2.1) * 0.72, -0.39, Math.sin(i * 2.1) * 0.72], [0, 0.35, 0], 0.022, COLOR.dark);
    bowl.box(0.16, 0.18, 0.16, COLOR.bad, 0, 0.3);
    const plate = bowl.mesh(THIN), post = new Model(false).box(0.6, 0.1, 0.6, COLOR.dark).tube(0.08, 1.2, COLOR.steel).mesh();
    plate.position.set(0.1, 1.9, 0); plate.rotation.z = -0.85;
    this.dish.add(plate, post);
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), glow(COLOR.good)); // Green, red or pink light.
    this.beacon.position.set(-2.9, 2.75, -1.5);
    still.tube(0.07, 2.4, COLOR.dark, -2.9, 0, -1.5, 0.07, 10).tube(0.24, 0.1, COLOR.dark, -2.9, 2.4, -1.5).tube(0.2, 0.1, COLOR.steel, -2.9, 2.5, -1.5);

    const arm = new Model(false); // The barrier turns around one end.
    for (let i = 0; i < 6; i++) arm.box(0.1, 0.2, 0.42, i % 2 ? COLOR.wall : COLOR.bad, 0, -0.1, 0.21 + i * 0.42);
    this.bar.add(arm.box(0.26, 0.4, 0.5, COLOR.dark, 0, -0.2, -0.3).mesh());
    this.bar.position.set(-3.6, 1.45, -1.25);
    still.box(0.36, 1.35, 0.4, COLOR.act, -3.6, 0, -1.42).box(0.4, 0.12, 0.44, COLOR.dark, -3.6, 0.7, -1.42).box(0.5, 0.08, 0.55, COLOR.dark, -3.6, 0, -1.42);

    const mid = slot(name, 0).x + 0.52 - 7.5; // The pallet rack where payments wait for their customer.
    for (const z of [-3.05, 0, 3.05]) {
      for (const x of [-1.15, 1.15]) still.box(0.12, 4, 0.12, COLOR.pine, mid + x, 0, z).box(0.26, 0.05, 0.26, COLOR.steel, mid + x, 0, z);
      for (let i = 0; i < 4; i++) still.rod([mid + (i % 2 ? 1.15 : -1.15), 0.25 + i * 0.9, z], [mid + (i % 2 ? -1.15 : 1.15), 1.15 + i * 0.9, z], 0.028, COLOR.pine); // Bracing.
    }
    for (const level of [0, 1, 2]) {
      const y = 0.26 + level * 1.15;
      for (const x of [-1.15, 1.15]) still.box(0.1, 0.16, 6.1, 0xe8722a, mid + x, y, 0); // Orange beams.
      for (let i = 0; i < 12; i++) still.box(2.3, 0.035, 0.3, i % 2 ? COLOR.shade : 0xaab0ad, mid, y + 0.14, (i - 5.5) * 0.5); // Steel shelves.
    }
    this.group.add(still.mesh(), this.dish, this.beacon, this.bar);

    const hatch = new THREE.Mesh(new THREE.CircleGeometry(0.85, 28), glow(0x0d0f0f)); // Failed payments leave here.
    hatch.rotation.x = -Math.PI / 2; hatch.position.set(-3.3, 0.04, 2.9);
    const rim = new Model(false).add(new THREE.TorusGeometry(0.95, 0.1, 8, 32).rotateX(Math.PI / 2), COLOR.bad).mesh();
    rim.position.copy(hatch.position);
    this.group.add(hatch, rim);
    this.belt = new Belt(lane(name), 1.5, name === "cosmos" ? 0.42 : 0.36);
    this.pose();
  }

  set(g: Gateway, faults: Fault[], share: number, running: boolean) { // New facts from the server, once a second.
    this.faults = faults;
    this.paused = g.paused.length > 0;
    const has = (kinds: string[]) => faults.some((f) => kinds.includes(f.kind));
    this.belt.goal = !running || has(["outage"]) ? 0 : has(JAM) ? 0.25 : 1.2 + share * 3;
  }

  private broken() { // How collapsed the building should be now.
    const f = (kind: string) => this.faults.find((x) => x.kind === kind);
    const flap = f("flap");
    if (f("outage")) return 1;
    if (flap) return Math.floor((this.time * 1000) / flap.value) % 2 ? 1 : 0; // Up and down in the same rhythm. shortcut: not at the same moment as the simulator.
    return f("decay") ? 0.3 : 0;
  }

  update(dt: number): number { // Returns how hard the camera should shake.
    this.time += dt;
    const before = this.goal;
    this.goal = this.broken();
    let shake = 0;
    if (this.goal > before + 0.5) { this.bits.burst(this.group.position.clone().add(v(0, 3, 0)), 90, 26, 1.1); shake = 1; } // It collapses.
    if (this.goal < before - 0.5) this.bits.burst(this.group.position.clone().add(v(0, 1, 0)), 40, 0, 0.8); // It is repaired.
    const old = this.wreck;
    this.wreck += (this.goal > this.wreck ? 1 : -1) * Math.min(Math.abs(this.goal - this.wreck), dt / (this.goal > this.wreck ? 0.75 : 1.5)); // Falls fast, rebuilds slowly.
    const overload = this.faults.some((f) => f.kind === "overload");
    this.moving = old !== this.wreck || overload;
    if (this.moving) this.pose(overload ? 0.06 : 0);

    const lost = this.faults.some((f) => REPLY.includes(f.kind)), slow = this.faults.some((f) => JAM.includes(f.kind)), odd = this.faults.length > 0;
    this.bend += ((lost ? 1 : 0) - this.bend) * near(4, dt); // The antenna snaps, or stands up again.
    this.dish.rotation.z = -this.bend * 1.25;
    this.dish.rotation.y = lost ? Math.sin(this.time * 9) * 0.12 : this.time * 0.5;
    this.dish.scale.setScalar(clamp(1 - this.wreck * 1.4, 0.001));
    if (lost && Math.random() < dt * 5) this.bits.burst(this.dish.getWorldPosition(v(0, 0, 0)), 5, 0, 0.35); // Sparks from the broken antenna.
    if (this.goal === 1 && Math.random() < dt * 3) this.bits.burst(this.group.position.clone(), 2, 2, 0.45); // The wreck smokes.

    const lit = this.goal > 0.9 ? 0 : slow ? 0.45 + 0.3 * Math.sin(this.time * 2) : odd ? (Math.random() < 0.08 ? 0.2 : 0.8) : 1; // Lights: off, slowly pulsing, flickering, or on.
    this.lampLight.color.lerp(new THREE.Color(COLOR.dead).lerp(new THREE.Color(COLOR.lamp), lit), near(odd ? 12 : 3, dt));
    this.skin.color.lerp(new THREE.Color(this.goal > 0.9 ? 0x6b6a67 : HUE[this.name] ?? COLOR.wall), near(3, dt));
    const light = (this.beacon.material as THREE.MeshBasicMaterial).color;
    light.set(this.goal > 0.9 || this.paused ? COLOR.bad : odd ? COLOR.doubt : COLOR.good);
    this.beacon.scale.setScalar(odd || this.paused ? 1 + 0.45 * Math.abs(Math.sin(this.time * 5)) : 1); // An alarm blinks.
    this.bar.rotation.x += ((this.paused ? 0 : -1.35) - this.bar.rotation.x) * near(5, dt); // The barrier closes when the router avoids this gateway.
    this.belt.update(dt, this.paused || this.goal > 0.9);
    return shake;
  }

  private pose(tremble = 0) { // Puts every block where it belongs right now.
    this.poses.forEach((p, i) => {
      const t = ease(clamp((this.wreck * 1.35 - p.delay) / 1)), d = this.dummy;
      d.position.lerpVectors(p.home, p.fall, t);
      d.position.y += Math.sin(Math.PI * t) * 1.1; // A small jump on the way.
      if (tremble) d.position.x += (Math.random() - 0.5) * tremble * 2;
      d.rotation.set(p.turn.x * t, p.turn.y * t, p.turn.z * t);
      d.updateMatrix();
      this.walls.setMatrixAt(i, d.matrix);
      this.lamps.setMatrixAt(i, d.matrix);
      if (this.roofs.includes(i)) this.units.setMatrixAt(this.roofs.indexOf(i), d.matrix);
    });
    this.walls.instanceMatrix.needsUpdate = this.lamps.instanceMatrix.needsUpdate = this.units.instanceMatrix.needsUpdate = true;
    this.walls.computeBoundingSphere(); // Clicks and culling use this.
    this.lamps.computeBoundingSphere();
  }
}

export const FREE = () => new Array<string | null>(SLOTS).fill(null); // An empty rack.
