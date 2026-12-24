// WHAT: one gateway: a bank building with columns in front. Its floors and columns are loose, so it can collapse and rebuild itself.
// WHY: each kind of failure must look different: a dead gateway collapses, a lost reply breaks the antenna, a slow one slows its road.
// SAFE TO CHANGE: the STYLE of each building and the numbers in `broken`.
import * as THREE from "three"; // Three.js draws 3D pictures in the browser.
import type { Fault, Gateway } from "../api"; // The shapes of the live facts.
import { still as somebody } from "./people"; // A person who stands still.
// The map, the colours and the small helpers.
import { Belt, chance, clamp, COLOR, ease, glow, HUE, lane, laneZ, Model, near, PAINT, THIN, SLOTS, slot, v, type Bits } from "./kit";

const STYLE: Record<string, number[]> = { // Floors of each of the 4 corners, so every gateway has its own outline.
  alpha: [6, 6, 5, 4], bravo: [4, 5, 4, 5], cosmos: [7, 4, 4, 3], delta: [5, 5, 6, 6], echo: [3, 4, 6, 4],
};
// Failures of the gateway's messages.
const REPLY = [
  "timeout_after_charge", // The charge worked, but we did not hear it.
  "void_bug", // It says "cancelled" and lies.
  "webhook_lost", // The message is lost,
  "webhook_duplicate", // comes twice,
  "webhook_late", // comes late,
  "webhook_reorder" // or comes in the wrong order.
];
const JAM = ["brownout", "timeout_in_flight"]; // Failures of the way to the gateway.
const GUESTS: Record<string, number[]> = { alpha: [-1.6, 3.6, 2], cosmos: [-4.4, -2.2, 0.4], echo: [-1.4, 3.7, 1.2] }; // People: x, z and direction.
const BLOCK = 1.36, WIDE = 1.9; // Height and width of one piece of a floor.

function block() { // One piece of a floor: a core with slim piers. White here, painted per gateway.
  const m = new Model(false).box(1.76, BLOCK, 1.76, 0x8f9693, 0, -BLOCK / 2); // The core.
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) for (const turned of [false, true]) { // All four sides, five piers each.
    const a = (i - 2) * 0.435, b = s * 0.88; // Along the wall, and out from it.
    m.box(turned ? 0.14 : 0.16, BLOCK, turned ? 0.16 : 0.14, 0xffffff, turned ? b : a, -BLOCK / 2, turned ? a : b); // Add one pier.
  }
  return m.shape(); // One shape for all of them.
}
// Stone bands between the floors.
const trim = () => new Model(false).box(WIDE + 0.06, 0.13, WIDE + 0.06, COLOR.wall, 0, BLOCK / 2 - 0.115)
    .box(WIDE, 0.07, WIDE, COLOR.shade, 0, -BLOCK / 2 + 0.02)
  .shape();
function panes() { // The windows, some darker than others. They have their own light.
  const m = new Model(false);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) for (const turned of [false, true]) { // All four sides, four windows each.
    const a = (i - 1.5) * 0.435, b = s * 0.885, n = chance(i * 7 + s * 3 + (turned ? 11 : 0)); // n = its luck.
    m.box( // One window.
      turned ? 0.03 : 0.27,
      0.92,
      turned ? 0.27 : 0.03,
      n > 0.55 ? 0xffffff : n > 0.25 ? 0xa3a79e : 0x5d6664, // Three kinds: bright, medium and dark.
      turned ? b : a,
      -0.5,
      turned ? a : b
    );
  }
  return m.shape(); // One shape for all of them.
}
const column = () => { // A round column with a base and a capital.
  const m = new Model(false).box(0.5, 0.12, 0.5, COLOR.shade, 0, -1.15) // The square base.
    .tube(0.17, 2.02, COLOR.wall, 0, -1.03, 0, 0.145, 16) // The shaft, a little thinner at the top.
    .tube(0.15, 0.1, COLOR.brass, 0, 0.93, 0, 0.2, 16)
    .box(0.46, 0.12, 0.46, COLOR.wall, 0, 1.03);
  return m.shape(); // One shape.
};
const gable = () => { // The beam and the triangle above the columns, with a brass coin.
  const front = new THREE.Shape().moveTo(-2.25, 0).lineTo(2.25, 0).lineTo(0, 0.95); // The triangle.
  return new Model(false).box(1, 0.34, 4.4, COLOR.wall, 0, -0.34).box(1.08, 0.08, 4.5, COLOR.brass, 0, -0.06) // The beam.
    .add(new THREE.ExtrudeGeometry(front, { depth: 0.9, bevelEnabled: false }).translate(0, 0, -0.45) // The triangle with some depth.
      .rotateY(-Math.PI / 2), COLOR.shade)
    .add(new THREE.CylinderGeometry(0.27, 0.27, 0.1, 24).rotateZ(Math.PI / 2), COLOR.brass, -0.48, 0.38).shape(); // The coin.
};
const CAPS: Record<string, () => THREE.BufferGeometry> = { // What stands on the lower roofs.
  dome: () => new Model(false).tube(0.78, 0.3, COLOR.wall, 0, BLOCK / 2, 0, 0.78, 24)
      .add(new THREE.SphereGeometry(0.74, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), COLOR.brass, 0, BLOCK / 2 + 0.3) // Half a ball.
      .tube(0.05, 0.4, COLOR.dark, 0, BLOCK / 2 + 1, 0, 0.02, 8)
    .shape(),
  point: () => new Model(false).box(1.6, 0.18, 1.6, COLOR.wall, 0, BLOCK / 2)
      .add(new THREE.ConeGeometry(1.08, 1.15, 4).rotateY(Math.PI / 4), COLOR.dark, 0, BLOCK / 2 + 0.75) // A cone with four sides is a pyramid.
      .tube(0.04, 0.4, COLOR.brass, 0, BLOCK / 2 + 1.25, 0, 0.02, 8)
    .shape(),
  garden: () => { // A roof terrace.
    const m = new Model(false).box(1.7, 0.14, 1.7, COLOR.wood, 0, BLOCK / 2); // The wooden floor.
    for (const [x, z, r] of [[-0.45, -0.4, 0.36], [0.4, -0.35, 0.28], [-0.35, 0.45, 0.25], [0.45, 0.4, 0.33]]) // Four plants in pots.
      m.box(0.5, 0.2, 0.5, COLOR.wall, x, BLOCK / 2 + 0.14, z)
        .add(new THREE.IcosahedronGeometry(r, 1), COLOR.leaf, x, BLOCK / 2 + 0.34 + r * 0.7, z);
    return m.shape(); // One shape.
  },
};
const CAP: Record<string, string> = { // Which roof each gateway has.
  alpha: "dome",
  bravo: "point",
  cosmos: "garden",
  delta: "dome",
  echo: "garden"
};
const SHAPES = { block: block(), trim: trim(), panes: panes(), column: column(), gable: gable() }; // Shared by all gateways.

// home = where a piece stands, fall = where it lands, turn = how it lies, delay = when it starts to fall.
type Pose = { home: THREE.Vector3; yaw: number; fall: THREE.Vector3; turn: THREE.Euler; delay: number };

export class Tower { // One gateway building.
  group = new THREE.Group(); // Everything that belongs to it.
  belt: Belt; // The road to it.
  top: number; // Height of the roof, for the label.
  wreck = 0; // 0 = standing, 1 = collapsed.
  paused = false; // The router sends nothing here.
  moving = false; // The pieces are moving, so the shadows need a new drawing.
  private goal = 0; // How broken it should be.
  private faults: Fault[] = []; // What is wrong with it now.
  private sets: { meshes: THREE.InstancedMesh[]; poses: Pose[] }[] = []; // Loose pieces: floors, roofs, columns and the gable.
  snapped = false; // The scroll story breaks the antenna itself.
  private lampLight = new THREE.MeshBasicMaterial({ color: COLOR.lamp, vertexColors: true }); // The light behind its windows.
  private skin = new THREE.MeshLambertMaterial({ vertexColors: true }); // The paint of its walls.
  private dish = new THREE.Group(); // The antenna on the roof.
  private beacon: THREE.Mesh; // The lamp beside the door.
  private bar = new THREE.Group(); // The barrier in front of the door.
  private bend = 0; // How broken the antenna is.
  private time = Math.random() * 9; // Its own clock.
  private dummy = new THREE.Object3D(); // A helper for place, turn and size.

  constructor(public name: string, private bits: Bits) { // bits = sparks and smoke.
    const floors = STYLE[name] ?? [4, 4, 4, 4], z = laneZ(name); // Its floors and its row.
    this.group.position.set(7.5, 0, z); // Put it in its row.
    const still = new Model(), tall = floors.indexOf(Math.max(...floors)); // Everything that stays when the building falls.
    // Three steps.
    still.box(6.2, 0.1, 5.4, COLOR.shade, -0.2).box(5.9, 0.1, 5.1, COLOR.wall, -0.1, 0.1)
      .box(5.6, 0.1, 4.8, COLOR.shade, 0, 0.2);
    // The doors.
    still.box(0.12, 1.9, 1.5, COLOR.dark, -1.96, 0.3).box(0.06, 1.6, 0.6, COLOR.glass, -2.02, 0.4, -0.34)
      .box(0.06, 1.6, 0.6, COLOR.glass, -2.02, 0.4, 0.34)
      .box(0.08, 0.5, 0.05, COLOR.brass, -2.07, 1, -0.06)
      .box(0.08, 0.5, 0.05, COLOR.brass, -2.07, 1, 0.06);
    // Bollards.
    for (const d of [-2.2, 2.2])
      still.tube(0.1, 0.7, COLOR.dark, -3.5, 0, d, 0.1, 12).tube(0.12, 0.08, COLOR.brass, -3.5, 0.7, d, 0.12, 12);
    // The cash machine.
    still.box(0.95, 1.75, 0.5, COLOR.dark, 1.2, 0.3, 2.2).box(0.8, 0.24, 0.06, COLOR.act, 1.2, 1.74, 2.46)
      .box(0.62, 0.42, 0.06, COLOR.good, 1.2, 1.24, 2.45)
      .box(0.62, 0.05, 0.22, COLOR.steel, 1.2, 1.06, 2.52)
      .box(0.5, 0.06, 0.05, COLOR.wall, 1.2, 0.8, 2.45);
    if (GUESTS[name])
      somebody( // Somebody waits in front.
        still,
        GUESTS[name][0],
        GUESTS[name][1],
        GUESTS[name][2],
        [COLOR.pine, COLOR.dark, COLOR.rust][name.length % 3]
      );

    const loose = (id: number, home: THREE.Vector3, up: number, yaw = 0): Pose => { // Where a piece stands, and where it lands. up = 0 to 1, how high it was.
      const a = chance(id) * Math.PI * 2, far = 1.1 + chance(id + 7) * 1.7; // A direction, and how far it flies.
      return { // One piece.
        home, yaw, delay: (1 - up) * 0.35, // The top falls first.
        fall: v(Math.cos(a) * far, 0.75 + chance(id + 3) * 0.9 + up * 0.9, Math.sin(a) * far), // Close to the base, so rubble never lies on a road.
        turn: new THREE.Euler(chance(id + 1) * 5 - 2.5, chance(id + 2) * 5 - 2.5, chance(id + 4) * 5 - 2.5), // It lies there crooked.
      };
    };
    // The lists of loose pieces. seed = the luck of this building.
    const body: Pose[] = [], roofs: Pose[] = [], pillars: Pose[] = [], seed = name.length * 31 + z;
    floors.forEach((n, corner) => { // Each of the four corners
      for (let f = 0; f < n; f++) // gets its floors, from the ground up.
        body.push( // One piece.
          loose(
            body.length + seed, // Its number for luck.
            v((corner % 2 - 0.5) * WIDE, 0.3 + BLOCK * (f + 0.5), (corner > 1 ? 0.5 : -0.5) * WIDE), // Where it stands.
            f / 7, // How high it is.
            Math.floor(chance(body.length + seed) * 4) * Math.PI / 2 // Turned by a quarter, so the windows differ.
          )
        );
      if (corner !== tall) roofs.push(body[body.length - 1]); // The roof rides on the highest piece.
    });
    for (let i = 0; i < 6; i++) pillars.push(loose(i + seed + 60, v(-2.55, 1.45, (i - 2.5) * 0.8), 0.3)); // Six columns in front.
    this.top = Math.max(...floors) * BLOCK + 0.3; // The height of the highest corner.
    // userData tells a click which gateway it hit.
    const many = (shape: THREE.BufferGeometry, material: THREE.Material, poses: Pose[]) => { // Draws one shape many times.
      const m = new THREE.InstancedMesh(shape, material, poses.length); // One mesh for all of them.
      m.userData.gateway = name; // Remember the name.
      m.castShadow = m.receiveShadow = material !== this.lampLight; // Windows throw no shadow.
      this.group.add(m); // Add it.
      return m; // Hand it back.
    };
    this.sets = [ // The pieces that can fall.
      {
        poses: body, // The floors have three meshes each: walls, bands and windows.
        meshes: [
          many(SHAPES.block, this.skin, body),
          many(SHAPES.trim, PAINT, body),
          many(SHAPES.panes, this.lampLight, body)
        ]
      },
      { poses: roofs, meshes: [many(CAPS[CAP[name] ?? "dome"](), PAINT, roofs)] }, // The roofs.
      { poses: pillars, meshes: [many(SHAPES.column, PAINT, pillars)] }, // The columns.
    ];
    const above = [loose(seed + 90, v(-2.5, 3, 0), 0.6)]; // The gable is a single piece.
    this.sets.push({ poses: above, meshes: [many(SHAPES.gable, PAINT, above)] }); // It can fall too.

    this.dish.position.set((tall % 2 - 0.5) * WIDE, this.top, (tall > 1 ? 0.5 : -0.5) * WIDE); // The antenna stands on the highest corner.
    const bowl = new Model(false).add( // Its bowl is a part of a ball,
      new THREE.SphereGeometry(0.85, 24, 10, 0, Math.PI * 2, Math.PI - 1.1, 1.1),
      COLOR.wall
    )
      .add(new THREE.TorusGeometry(0.76, 0.035, 6, 28).rotateX(Math.PI / 2), COLOR.steel, 0, -0.385, 0); // with a steel rim,
    for (let i = 0; i < 3; i++) // three thin legs,
      bowl.rod([Math.cos(i * 2.1) * 0.72, -0.39, Math.sin(i * 2.1) * 0.72], [0, 0.35, 0], 0.022, COLOR.dark);
    bowl.box(0.16, 0.18, 0.16, COLOR.bad, 0, 0.3); // and the red tip where they meet.
    const plate = bowl.mesh(THIN), // The bowl and its post.
      post = new Model(false).box(0.6, 0.1, 0.6, COLOR.dark).tube(0.08, 1.2, COLOR.steel).mesh();
    plate.position.set(0.1, 1.9, 0); // On top of the post,
    plate.rotation.z = -0.85; // looking up to the side.
    this.dish.add(plate, post); // Together they are the antenna.
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), glow(COLOR.good)); // Green, red or pink light.
    this.beacon.position.set(-3.5, 2.75, -2.6); // On its own pole.
    // That pole stays when the building falls.
    still.tube(0.07, 2.4, COLOR.dark, -3.5, 0, -2.6, 0.07, 10).tube(0.24, 0.1, COLOR.dark, -3.5, 2.4, -2.6)
      .tube(0.2, 0.1, COLOR.brass, -3.5, 2.5, -2.6);

    const arm = new Model(false); // The barrier turns around one end.
    for (let i = 0; i < 6; i++) arm.box(0.1, 0.2, 0.42, i % 2 ? COLOR.wall : COLOR.bad, 0, -0.1, 0.21 + i * 0.42); // Red and white stripes.
    this.bar.add(arm.box(0.26, 0.4, 0.5, COLOR.dark, 0, -0.2, -0.3).mesh()); // The heavy end keeps it in balance.
    this.bar.position.set(-3.6, 1.45, -1.25); // At the door.
    still.box(0.36, 1.35, 0.4, COLOR.dark, -3.6, 0, -1.42).box(0.42, 0.08, 0.46, COLOR.brass, -3.6, 1.35, -1.42) // Its post.
      .box(0.5, 0.08, 0.55, COLOR.brass, -3.6, 0, -1.42);

    const mid = slot(name, 0).x + 0.62 - 7.5; // The shelf where payments wait for their customer.
    for (const z of [-3.05, 0, 3.05]) // Six posts,
      for (const x of [-1.3, 1.3]) // three on each side.
        still.box(0.1, 3.5, 0.1, COLOR.dark, mid + x, 0, z).box(0.16, 0.1, 0.16, COLOR.brass, mid + x, 3.5, z);
    for (const level of [0, 1, 2]) // Three levels.
      still.box(2.7, 0.08, 6.2, COLOR.wall, mid, 0.32 + level * 1.15)
        .box(2.76, 0.05, 6.26, COLOR.brass, mid, 0.28 + level * 1.15);
    this.group.add(still.mesh(), this.dish, this.beacon, this.bar); // Add everything that stands.

    const hatch = new THREE.Mesh(new THREE.CircleGeometry(0.85, 28), glow(0x0d0f0f)); // Failed payments leave here.
    hatch.rotation.x = -Math.PI / 2; // Lay it flat on the ground.
    hatch.position.set(-3.3, 0.04, 2.9); // Beside the road.
    const rim = new Model(false).add(new THREE.TorusGeometry(0.95, 0.1, 8, 32).rotateX(Math.PI / 2), COLOR.bad) // A red ring around it.
      .mesh();
    rim.position.copy(hatch.position); // At the same place.
    this.group.add(hatch, rim); // Add both.
    this.belt = new Belt(lane(name)); // Its road.
    this.pose(); // Put every piece in its place.
  }

  set(g: Gateway, faults: Fault[], share: number, running: boolean) { // New facts from the server, once a second.
    this.faults = faults;
    this.paused = g.paused.length > 0; // Is any payment method avoided?
    const has = (kinds: string[]) => faults.some((f) => kinds.includes(f.kind)); // Is one of these failures active?
    this.belt.goal = !running || has(["outage"]) ? 0 : has(JAM) ? 0.25 : 1.2 + share * 3; // The arrows stop, crawl, or run faster with more traffic.
  }

  private broken() { // How collapsed the building should be now.
    const f = (kind: string) => this.faults.find((x) => x.kind === kind); // Finds a failure by its name.
    const flap = f("flap"); // Up and down in turn?
    if (f("outage")) return 1; // Completely.
    if (flap) return Math.floor((this.time * 1000) / flap.value) % 2 ? 1 : 0; // Up and down in the same rhythm. shortcut: not at the same moment as the simulator.
    return f("decay") ? 0.3 : 0; // Slowly getting worse: a little broken.
  }

  update(dt: number): number { // Returns how hard the camera should shake.
    this.time += dt; // Its clock goes on.
    const before = this.goal; // What it was,
    this.goal = this.broken(); // and what it should be now.
    let shake = 0; // No shaking yet.
    // It collapses.
    if (this.goal > before + 0.5) {
      this.bits.burst(this.group.position.clone().add(v(0, 3, 0)), 90, 26, 1.1); // Sparks and smoke.
      shake = 1; // The ground shakes.
    }
    if (this.goal < before - 0.5) this.bits.burst(this.group.position.clone().add(v(0, 1, 0)), 40, 0, 0.8); // It is repaired.
    const old = this.wreck; // The state before this picture.
    // Falls fast, rebuilds slowly.
    this.wreck += (this.goal > this.wreck ? 1 : -1) * Math.min( // Go towards the goal,
      Math.abs(this.goal - this.wreck), // but never past it,
      dt / (this.goal > this.wreck ? 0.75 : 1.5) // at two different speeds.
    );
    const overload = this.faults.some((f) => f.kind === "overload"); // Too many requests: the building trembles.
    this.moving = old !== this.wreck || overload; // Did anything move?
    if (this.moving) this.pose(overload ? 0.06 : 0); // Then place the pieces again.

    const lost = this.snapped || this.faults.some((f) => REPLY.includes(f.kind)), // Replies get lost.
      slow = this.faults.some((f) => JAM.includes(f.kind)), // The road is slow.
      odd = this.faults.length > 0; // Something is wrong.
    this.bend += ((lost ? 1 : 0) - this.bend) * near(4, dt); // The antenna snaps, or stands up again.
    this.dish.rotation.z = -this.bend * 1.25; // It bends down.
    this.dish.rotation.y = lost ? Math.sin(this.time * 9) * 0.12 : this.time * 0.5; // Broken it twitches. Healthy it turns slowly.
    this.dish.scale.setScalar(clamp(1 - this.wreck * 1.4, 0.001)); // It disappears with the building.
    if (lost && Math.random() < dt * 5) this.bits.burst(this.dish.getWorldPosition(v(0, 0, 0)), 5, 0, 0.35); // Sparks from the broken antenna.
    if (this.goal === 1 && Math.random() < dt * 3) this.bits.burst(this.group.position.clone(), 2, 2, 0.45); // The wreck smokes.

    // Lights: off, slowly pulsing, flickering, or on.
    const lit = this.goal > 0.9 // How bright.
      ? 0
      : slow ? 0.45 + 0.3 * Math.sin(this.time * 2) : odd ? (Math.random() < 0.08 ? 0.2 : 0.8) : 1;
    this.lampLight.color.lerp( // Glide to that brightness.
      new THREE.Color(COLOR.dead).lerp(new THREE.Color(COLOR.lamp), lit), // Between burnt and bright.
      near(odd ? 12 : 3, dt)
    );
    // The walls turn grey when it is dead.
    this.skin.color.lerp(new THREE.Color(this.goal > 0.9 ? 0x6b6a67 : HUE[this.name] ?? COLOR.wall), near(3, dt));
    const light = (this.beacon.material as THREE.MeshBasicMaterial).color; // The lamp beside the door.
    light.set(this.goal > 0.9 || this.paused ? COLOR.bad : odd ? COLOR.doubt : COLOR.good); // Red = not used, pink = strange, green = fine.
    this.beacon.scale.setScalar(odd || this.paused ? 1 + 0.45 * Math.abs(Math.sin(this.time * 5)) : 1); // An alarm blinks.
    this.bar.rotation.x += ((this.paused ? 0 : -1.35) - this.bar.rotation.x) * near(5, dt); // The barrier closes when the router avoids this gateway.
    this.belt.update(dt, this.paused || this.goal > 0.9); // Its road stops too.
    return shake; // For the camera.
  }

  private pose(tremble = 0) { // Puts every piece where it belongs right now.
    for (const { meshes, poses } of this.sets) { // Each set of pieces.
      poses.forEach((p, i) => { // Each piece in it.
        const t = ease(clamp(this.wreck * 1.35 - p.delay)), d = this.dummy; // How far this piece has fallen, from 0 to 1.
        d.position.lerpVectors(p.home, p.fall, t); // Between standing and lying.
        d.position.y += Math.sin(Math.PI * t) * 1.1; // A small jump on the way.
        if (tremble) d.position.x += (Math.random() - 0.5) * tremble * 2; // The trembling.
        d.rotation.set(p.turn.x * t, p.yaw + p.turn.y * t, p.turn.z * t); // Turn it on its way down.
        d.updateMatrix(); // Work the numbers out.
        for (const m of meshes) m.setMatrixAt(i, d.matrix); // Hand them to all its meshes.
      });
      // Clicks and culling use the sphere.
      for (const m of meshes) {
        m.instanceMatrix.needsUpdate = true; // Tell the graphics card.
        m.computeBoundingSphere(); // The ball around all pieces.
      }
    }
  }
}

export const FREE = () => new Array<string | null>(SLOTS).fill(null); // An empty shelf.
