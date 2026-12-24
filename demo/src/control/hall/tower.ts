// WHAT: one gateway: a bank building with columns in front. Its floors and columns are loose, so it can collapse and rebuild itself.
// WHY: each kind of failure must look different: a dead gateway collapses, a lost reply breaks the antenna, a slow one slows its road.
// SAFE TO CHANGE: the STYLE of each building and the numbers in `broken`.
import * as THREE from "three";
import type { Fault, Gateway } from "../api";
import { still as somebody } from "./people";
import { Belt, chance, clamp, COLOR, ease, glow, HUE, lane, laneZ, Model, near, PAINT, THIN, SLOTS, slot, v, type Bits } from "./kit";

const STYLE: Record<string, number[]> = { // Floors of each of the 4 corners, so every gateway has its own outline.
  alpha: [6, 6, 5, 4], bravo: [4, 5, 4, 5], cosmos: [7, 4, 4, 3], delta: [5, 5, 6, 6], echo: [3, 4, 6, 4],
};
const REPLY = ["timeout_after_charge", "void_bug", "webhook_lost", "webhook_duplicate", "webhook_late", "webhook_reorder"]; // Failures of the gateway's messages.
const JAM = ["brownout", "timeout_in_flight"]; // Failures of the way to the gateway.
const GUESTS: Record<string, number[]> = { alpha: [-1.6, 3.6, 2], cosmos: [-4.4, -2.2, 0.4], echo: [-1.4, 3.7, 1.2] }; // People: x, z and direction.
const BLOCK = 1.36, WIDE = 1.9; // Height and width of one piece of a floor.

function block() { // One piece of a floor: a core with slim piers. White here, painted per gateway.
  const m = new Model(false).box(1.76, BLOCK, 1.76, 0x8f9693, 0, -BLOCK / 2);
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) for (const turned of [false, true]) { const a = (i - 2) * 0.435, b = s * 0.88; m.box(turned ? 0.14 : 0.16, BLOCK, turned ? 0.16 : 0.14, 0xffffff, turned ? b : a, -BLOCK / 2, turned ? a : b); }
  return m.shape();
}
const trim = () => new Model(false).box(WIDE + 0.06, 0.13, WIDE + 0.06, COLOR.wall, 0, BLOCK / 2 - 0.115).box(WIDE, 0.07, WIDE, COLOR.shade, 0, -BLOCK / 2 + 0.02).shape(); // Stone bands between the floors.
function panes() { // The windows, some darker than others. They have their own light.
  const m = new Model(false);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) for (const turned of [false, true]) { const a = (i - 1.5) * 0.435, b = s * 0.885, n = chance(i * 7 + s * 3 + (turned ? 11 : 0)); m.box(turned ? 0.03 : 0.27, 0.92, turned ? 0.27 : 0.03, n > 0.55 ? 0xffffff : n > 0.25 ? 0xa3a79e : 0x5d6664, turned ? b : a, -0.5, turned ? a : b); }
  return m.shape();
}
const column = () => { // A round column with a base and a capital.
  const m = new Model(false).box(0.5, 0.12, 0.5, COLOR.shade, 0, -1.15).tube(0.17, 2.02, COLOR.wall, 0, -1.03, 0, 0.145, 16).tube(0.15, 0.1, COLOR.brass, 0, 0.93, 0, 0.2, 16).box(0.46, 0.12, 0.46, COLOR.wall, 0, 1.03);
  return m.shape();
};
const gable = () => { // The beam and the triangle above the columns, with a brass coin.
  const front = new THREE.Shape().moveTo(-2.25, 0).lineTo(2.25, 0).lineTo(0, 0.95);
  return new Model(false).box(1, 0.34, 4.4, COLOR.wall, 0, -0.34).box(1.08, 0.08, 4.5, COLOR.brass, 0, -0.06).add(new THREE.ExtrudeGeometry(front, { depth: 0.9, bevelEnabled: false }).translate(0, 0, -0.45).rotateY(-Math.PI / 2), COLOR.shade)
    .add(new THREE.CylinderGeometry(0.27, 0.27, 0.1, 24).rotateZ(Math.PI / 2), COLOR.brass, -0.48, 0.38).shape();
};
const CAPS: Record<string, () => THREE.BufferGeometry> = { // What stands on the lower roofs.
  dome: () => new Model(false).tube(0.78, 0.3, COLOR.wall, 0, BLOCK / 2, 0, 0.78, 24).add(new THREE.SphereGeometry(0.74, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), COLOR.brass, 0, BLOCK / 2 + 0.3).tube(0.05, 0.4, COLOR.dark, 0, BLOCK / 2 + 1, 0, 0.02, 8).shape(),
  point: () => new Model(false).box(1.6, 0.18, 1.6, COLOR.wall, 0, BLOCK / 2).add(new THREE.ConeGeometry(1.08, 1.15, 4).rotateY(Math.PI / 4), COLOR.dark, 0, BLOCK / 2 + 0.75).tube(0.04, 0.4, COLOR.brass, 0, BLOCK / 2 + 1.25, 0, 0.02, 8).shape(),
  garden: () => { // A roof terrace.
    const m = new Model(false).box(1.7, 0.14, 1.7, COLOR.wood, 0, BLOCK / 2);
    for (const [x, z, r] of [[-0.45, -0.4, 0.36], [0.4, -0.35, 0.28], [-0.35, 0.45, 0.25], [0.45, 0.4, 0.33]]) m.box(0.5, 0.2, 0.5, COLOR.wall, x, BLOCK / 2 + 0.14, z).add(new THREE.IcosahedronGeometry(r, 1), COLOR.leaf, x, BLOCK / 2 + 0.34 + r * 0.7, z);
    return m.shape();
  },
};
const CAP: Record<string, string> = { alpha: "dome", bravo: "point", cosmos: "garden", delta: "dome", echo: "garden" };
const SHAPES = { block: block(), trim: trim(), panes: panes(), column: column(), gable: gable() }; // Shared by all gateways.

type Pose = { home: THREE.Vector3; yaw: number; fall: THREE.Vector3; turn: THREE.Euler; delay: number };

export class Tower {
  group = new THREE.Group();
  belt: Belt;
  top: number; // Height of the roof, for the label.
  wreck = 0; // 0 = standing, 1 = collapsed.
  paused = false; // The router sends nothing here.
  moving = false; // The pieces are moving, so the shadows need a new drawing.
  private goal = 0;
  private faults: Fault[] = [];
  private sets: { meshes: THREE.InstancedMesh[]; poses: Pose[] }[] = []; // Loose pieces: floors, roofs, columns and the gable.
  snapped = false; // The scroll story breaks the antenna itself.
  private lampLight = new THREE.MeshBasicMaterial({ color: COLOR.lamp, vertexColors: true });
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
    const still = new Model(), tall = floors.indexOf(Math.max(...floors)); // Everything that stays when the building falls.
    still.box(6.2, 0.1, 5.4, COLOR.shade, -0.2).box(5.9, 0.1, 5.1, COLOR.wall, -0.1, 0.1).box(5.6, 0.1, 4.8, COLOR.shade, 0, 0.2); // Three steps.
    still.box(0.12, 1.9, 1.5, COLOR.dark, -1.96, 0.3).box(0.06, 1.6, 0.6, COLOR.glass, -2.02, 0.4, -0.34).box(0.06, 1.6, 0.6, COLOR.glass, -2.02, 0.4, 0.34).box(0.08, 0.5, 0.05, COLOR.brass, -2.07, 1, -0.06).box(0.08, 0.5, 0.05, COLOR.brass, -2.07, 1, 0.06); // The doors.
    for (const d of [-2.2, 2.2]) still.tube(0.1, 0.7, COLOR.dark, -3.5, 0, d, 0.1, 12).tube(0.12, 0.08, COLOR.brass, -3.5, 0.7, d, 0.12, 12); // Bollards.
    still.box(0.95, 1.75, 0.5, COLOR.dark, 1.2, 0.3, 2.2).box(0.8, 0.24, 0.06, COLOR.act, 1.2, 1.74, 2.46).box(0.62, 0.42, 0.06, COLOR.good, 1.2, 1.24, 2.45).box(0.62, 0.05, 0.22, COLOR.steel, 1.2, 1.06, 2.52).box(0.5, 0.06, 0.05, COLOR.wall, 1.2, 0.8, 2.45); // The cash machine.
    if (GUESTS[name]) somebody(still, GUESTS[name][0], GUESTS[name][1], GUESTS[name][2], [COLOR.pine, COLOR.dark, COLOR.rust][name.length % 3]);

    const loose = (id: number, home: THREE.Vector3, up: number, yaw = 0): Pose => { // Where a piece stands, and where it lands. up = 0 to 1, how high it was.
      const a = chance(id) * Math.PI * 2, far = 1.1 + chance(id + 7) * 1.7;
      return {
        home, yaw, delay: (1 - up) * 0.35, // The top falls first.
        fall: v(Math.cos(a) * far, 0.75 + chance(id + 3) * 0.9 + up * 0.9, Math.sin(a) * far), // Close to the base, so rubble never lies on a road.
        turn: new THREE.Euler(chance(id + 1) * 5 - 2.5, chance(id + 2) * 5 - 2.5, chance(id + 4) * 5 - 2.5),
      };
    };
    const body: Pose[] = [], roofs: Pose[] = [], pillars: Pose[] = [], seed = name.length * 31 + z;
    floors.forEach((n, corner) => {
      for (let f = 0; f < n; f++) body.push(loose(body.length + seed, v((corner % 2 - 0.5) * WIDE, 0.3 + BLOCK * (f + 0.5), (corner > 1 ? 0.5 : -0.5) * WIDE), f / 7, Math.floor(chance(body.length + seed) * 4) * Math.PI / 2));
      if (corner !== tall) roofs.push(body[body.length - 1]); // The roof rides on the highest piece.
    });
    for (let i = 0; i < 6; i++) pillars.push(loose(i + seed + 60, v(-2.55, 1.45, (i - 2.5) * 0.8), 0.3));
    this.top = Math.max(...floors) * BLOCK + 0.3;
    const many = (shape: THREE.BufferGeometry, material: THREE.Material, poses: Pose[]) => { const m = new THREE.InstancedMesh(shape, material, poses.length); m.userData.gateway = name; m.castShadow = m.receiveShadow = material !== this.lampLight; this.group.add(m); return m; }; // userData tells a click which gateway it hit.
    this.sets = [
      { poses: body, meshes: [many(SHAPES.block, this.skin, body), many(SHAPES.trim, PAINT, body), many(SHAPES.panes, this.lampLight, body)] },
      { poses: roofs, meshes: [many(CAPS[CAP[name] ?? "dome"](), PAINT, roofs)] },
      { poses: pillars, meshes: [many(SHAPES.column, PAINT, pillars)] },
    ];
    const above = [loose(seed + 90, v(-2.5, 3, 0), 0.6)];
    this.sets.push({ poses: above, meshes: [many(SHAPES.gable, PAINT, above)] });

    this.dish.position.set((tall % 2 - 0.5) * WIDE, this.top, (tall > 1 ? 0.5 : -0.5) * WIDE);
    const bowl = new Model(false).add(new THREE.SphereGeometry(0.85, 24, 10, 0, Math.PI * 2, Math.PI - 1.1, 1.1), COLOR.wall).add(new THREE.TorusGeometry(0.76, 0.035, 6, 28).rotateX(Math.PI / 2), COLOR.steel, 0, -0.385, 0);
    for (let i = 0; i < 3; i++) bowl.rod([Math.cos(i * 2.1) * 0.72, -0.39, Math.sin(i * 2.1) * 0.72], [0, 0.35, 0], 0.022, COLOR.dark);
    bowl.box(0.16, 0.18, 0.16, COLOR.bad, 0, 0.3);
    const plate = bowl.mesh(THIN), post = new Model(false).box(0.6, 0.1, 0.6, COLOR.dark).tube(0.08, 1.2, COLOR.steel).mesh();
    plate.position.set(0.1, 1.9, 0); plate.rotation.z = -0.85;
    this.dish.add(plate, post);
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), glow(COLOR.good)); // Green, red or pink light.
    this.beacon.position.set(-3.5, 2.75, -2.6);
    still.tube(0.07, 2.4, COLOR.dark, -3.5, 0, -2.6, 0.07, 10).tube(0.24, 0.1, COLOR.dark, -3.5, 2.4, -2.6).tube(0.2, 0.1, COLOR.brass, -3.5, 2.5, -2.6);

    const arm = new Model(false); // The barrier turns around one end.
    for (let i = 0; i < 6; i++) arm.box(0.1, 0.2, 0.42, i % 2 ? COLOR.wall : COLOR.bad, 0, -0.1, 0.21 + i * 0.42);
    this.bar.add(arm.box(0.26, 0.4, 0.5, COLOR.dark, 0, -0.2, -0.3).mesh());
    this.bar.position.set(-3.6, 1.45, -1.25);
    still.box(0.36, 1.35, 0.4, COLOR.dark, -3.6, 0, -1.42).box(0.42, 0.08, 0.46, COLOR.brass, -3.6, 1.35, -1.42).box(0.5, 0.08, 0.55, COLOR.brass, -3.6, 0, -1.42);

    const mid = slot(name, 0).x + 0.62 - 7.5; // The shelf where payments wait for their customer.
    for (const z of [-3.05, 0, 3.05]) for (const x of [-1.3, 1.3]) still.box(0.1, 3.5, 0.1, COLOR.dark, mid + x, 0, z).box(0.16, 0.1, 0.16, COLOR.brass, mid + x, 3.5, z);
    for (const level of [0, 1, 2]) still.box(2.7, 0.08, 6.2, COLOR.wall, mid, 0.32 + level * 1.15).box(2.76, 0.05, 6.26, COLOR.brass, mid, 0.28 + level * 1.15);
    this.group.add(still.mesh(), this.dish, this.beacon, this.bar);

    const hatch = new THREE.Mesh(new THREE.CircleGeometry(0.85, 28), glow(0x0d0f0f)); // Failed payments leave here.
    hatch.rotation.x = -Math.PI / 2; hatch.position.set(-3.3, 0.04, 2.9);
    const rim = new Model(false).add(new THREE.TorusGeometry(0.95, 0.1, 8, 32).rotateX(Math.PI / 2), COLOR.bad).mesh();
    rim.position.copy(hatch.position);
    this.group.add(hatch, rim);
    this.belt = new Belt(lane(name));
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

    const lost = this.snapped || this.faults.some((f) => REPLY.includes(f.kind)), slow = this.faults.some((f) => JAM.includes(f.kind)), odd = this.faults.length > 0;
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

  private pose(tremble = 0) { // Puts every piece where it belongs right now.
    for (const { meshes, poses } of this.sets) {
      poses.forEach((p, i) => {
        const t = ease(clamp(this.wreck * 1.35 - p.delay)), d = this.dummy;
        d.position.lerpVectors(p.home, p.fall, t);
        d.position.y += Math.sin(Math.PI * t) * 1.1; // A small jump on the way.
        if (tremble) d.position.x += (Math.random() - 0.5) * tremble * 2;
        d.rotation.set(p.turn.x * t, p.yaw + p.turn.y * t, p.turn.z * t);
        d.updateMatrix();
        for (const m of meshes) m.setMatrixAt(i, d.matrix);
      });
      for (const m of meshes) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); } // Clicks and culling use the sphere.
    }
  }
}

export const FREE = () => new Array<string | null>(SLOTS).fill(null); // An empty shelf.
