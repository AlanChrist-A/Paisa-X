// WHAT: the town around the banks: sky, clouds, studded grass, a grid of streets, houses, trees, cars, lamps and people.
// HOW: everything is built from boxes in code. Equal things (houses, trees, cars) are drawn in one go, so a whole town stays fast.
// SAFE TO CHANGE: ACROSS and ALONG (the streets), and the colours.
import * as THREE from "three"; // Three.js draws 3D pictures in the browser.
import { chance, COLOR, Model, PAINT } from "./kit"; // Small helpers and colours.
import { Crowd } from "./people"; // The walking people.

const ACROSS = [24.6, -23, -47, -71, 68, 92], ALONG = [-39, 41, -67, 69, -95, 97]; // The middle of each street: z of the ones from left to right, x of the others.
const HALF = 2.7, WALK = 1.7, END = 125; // Half a street, a pavement, and the end of the town.
const WALLS = [0xe8453c, 0xffcf3a, 0xff9234, 0xf4e2b0, 0x56bd5a, 0xf59ac0, 0x9a70d6, 0x4fa8dc, 0xffffff], // Colours to choose from.
  ROOFS = [0x8a4b32, 0xc9372f, 0x7d5a48, 0x5b6f86, 0xa55a2a, 0x3f8a55],
  CARS = [0xe8453c, 0xffcf3a, 0x3f9fe0, 0xffffff, 0x2fae5b, 0xff8a24];
const pick = (list: number[], n: number) => list[Math.floor(chance(n) * list.length)]; // Takes one entry. The same n always gives the same one.
const nearStreet = (list: number[], n: number, gap: number) => list.some((s) => Math.abs(s - n) < gap); // Is this place too close to a street?

function many(scene: THREE.Object3D, shape: THREE.BufferGeometry, places: [number, number, number, number, number][], colors: number[] | null, material: THREE.Material = PAINT, seed = 0) { // Places: x, z, turn, size, height.
  const m = new THREE.InstancedMesh(shape, material, places.length), d = new THREE.Object3D(); // One shape, drawn many times.
  places.forEach(([x, z, turn, size, high], i) => { // For each place:
    d.position.set(x, 0, z); // where it stands,
    d.rotation.set(0, turn, 0); // where it looks,
    d.scale.set(size, size * high, size); // how big and how tall it is.
    d.updateMatrix(); // Work the numbers out.
    m.setMatrixAt(i, d.matrix); // Hand them to the graphics card.
    if (colors) m.setColorAt(i, new THREE.Color(pick(colors, i * 7 + seed))); // Its own colour.
  });
  m.castShadow = m.receiveShadow = material === PAINT; // Lamps and glass throw no shadow.
  m.frustumCulled = false; // Always draw it.
  scene.add(m); // Add it to the town.
  return m;
}

function grass(scene: THREE.Object3D) { // Bright green, with the round studs of a toy building plate.
  const c = document.createElement("canvas"); // A small drawing board.
  c.width = c.height = 128; // 128 x 128 pixels.
  const p = c.getContext("2d")!; // The pen.
  p.fillStyle = "#3fae45"; // Grass green.
  p.fillRect(0, 0, 128, 128); // Fill everything.
  for (const x of [32, 96]) for (const y of [32, 96]) { // Four studs,
    for (const [dx, color] of [[5, "#2f8f38"], [0, "#4cc052"]] as const) { // each with a dark circle below and a light one on top.
      p.fillStyle = color; // The colour.
      p.beginPath(); // Start a new shape.
      p.arc(x + dx, y + dx, 17, 0, 7); // A full circle.
      p.fill(); // Fill it.
    }
  }
  const map = new THREE.CanvasTexture(c); // Make it a picture for 3D shapes.
  map.wrapS = map.wrapT = THREE.RepeatWrapping; // Repeat it in both directions,
  map.repeat.set(300, 300); // 300 times.
  map.colorSpace = THREE.SRGBColorSpace; // Normal picture colours.
  map.anisotropy = 8; // Sharp, even far away.
  const floor = new THREE.Mesh( // The ground.
    new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), // A flat square, laid down.
    new THREE.MeshLambertMaterial({ map }) // With the grass picture.
  );
  floor.position.y = -0.03; // A little below everything else.
  floor.receiveShadow = true; // Shadows fall on it.
  scene.add(floor);
}

function streets(scene: THREE.Object3D) { // Grey roads with pale pavements, white dashes and crossings.
  const m = new Model(false), road = 0x6d7378, path = 0xd5d3cc, edge = 0xb9b7b0, white = 0xf6f6f2; // All streets become one model.
  // One long flat box. flip = it runs away from you instead of from left to right.
  const strip = (flip: boolean, at: number, from: number, to: number, side: number, w: number, h: number, color: number) => {
    const mid = (from + to) / 2, long = to - from; // Its middle and its length.
    flip ? m.box(w, h, long, color, at + side, 0, mid) : m.box(long, h, w, color, mid, 0, at + side); // Swap the two directions.
  };
  for (const flip of [false, true]) { // First one direction, then the other.
    const mine = flip ? ALONG : ACROSS, // The streets of this direction.
      others = [...(flip ? ACROSS : ALONG)].sort((a, b) => a - b), // The streets that cross them, in order,
      cuts = [-END, ...others, END]; // with both ends of the town.
    for (const at of mine) {
      // The road itself. A tiny difference in height stops flickering where two roads meet.
      strip(flip, at, -END, END, 0, HALF * 2, flip ? 0.019 : 0.02, road);
      for (let i = 0; i + 1 < cuts.length; i++) { // From one crossing street to the next.
        const from = cuts[i] + (i ? HALF : 0), to = cuts[i + 1] - (i + 2 < cuts.length ? HALF : 0); // Leave the crossing free.
        for (const s of [-1, 1]) { // Both sides of the road:
          strip(flip, at, from, to, s * (HALF + WALK / 2), WALK, 0.12, path); // the pavement
          strip(flip, at, from, to, s * (HALF + 0.09), 0.18, 0.14, edge); // and its edge.
        }
        for (let x = from + 3.4; x < to - 3.4; x += 3.2) strip(flip, at, x, x + 1.5, 0, 0.16, 0.035, white); // White dashes in the middle.
        // A crossing for people.
        for (const x of [from + 0.5, to - 1.9]) // One at each end.
          if (Math.abs(x) < 80) // Only where the camera comes close.
            for (let k = 0; k < 6; k++) strip(flip, at, x, x + 1.4, -2.2 + k * 0.88, 0.46, 0.036, white); // Six white stripes.
      }
    }
  }
  const mesh = m.mesh(); // One mesh for all streets.
  mesh.castShadow = false; // Flat things throw no shadow.
  scene.add(mesh); // Add it.
}

function house() { // Three shapes: walls and roof get their colour per house, the rest is the same for all.
  const walls = new Model(), // Four separate models.
    roof = new Model(false),
    rest = new Model(),
    glass = new Model(false),
    H = 3.2, // Height of the walls.
    side = new THREE.Shape().moveTo(-3, 0).lineTo(3, 0).lineTo(0, 2.1); // The triangle below the roof.
  // Wooden boards.
  for (let i = 0; i < 8; i++) // Eight boards, one above the other.
    walls.box(i % 2 ? 6 : 5.9, H / 8, i % 2 ? 5.4 : 5.3, i % 2 ? 0xffffff : 0xe2e2e2, 0, i * H / 8); // Every second one stands out a little.
  walls.add(
    new THREE.ExtrudeGeometry(side, { depth: 5.3, bevelEnabled: false }).translate(0, 0, -2.65), // Give the triangle some depth.
    0xf1f1f1, // Almost white, so the house colour shows.
    0,
    H
  );
  const long = Math.hypot(3.5, 2.45), tilt = Math.atan2(2.45, 3.5); // Length and angle of one roof side.
  // Rows of tiles.
  for (const s of [-1, 1]) // Left and right.
    for (let i = 0; i < 6; i++) // Six rows each.
      roof.add(
        new THREE.BoxGeometry(long / 6 + 0.02, 0.26, 6.3), // One row.
        i % 2 ? 0xffffff : 0xdcdcdc, // Light and dark in turn.
        s * (3.5 / 12 + i * 3.5 / 6), // Further out,
        H + 2.2 - (i + 0.5) * 2.45 / 6 + (i % 2) * 0.05, // and further down.
        0,
        0,
        0,
        -s * tilt // Leaning outwards.
      );
  // The door with its frame, handle, step, path and chimney.
  rest.box(1.15, 2.05, 0.12, 0xffffff, 0, 0.1, 2.72).box(0.92, 1.9, 0.14, 0x7a4b2e, 0, 0.12, 2.74)
    .box(0.1, 0.1, 0.08, COLOR.brass, 0.3, 1, 2.84)
    .box(1.7, 0.14, 1, 0xd5d3cc, 0, 0, 3.2)
    .box(1.2, 0.05, 2.6, 0xd5d3cc, 0, 0, 4.9)
    .box(0.7, 1.7, 0.7, 0xb5533c, 1.7, H + 0.7, -1.2)
    .box(0.86, 0.16, 0.86, 0xd5d3cc, 1.7, H + 2.4, -1.2);
  for (const x of [-1.85, 1.85]) for (const s of [-1, 1]) { // Four windows on the front and back.
    rest.box(1.36, 1.26, 0.1, 0xffffff, x, 1.12, s * 2.7); // The frame.
    glass.box(1.1, 1, 0.12, 0xffffff, x, 1.25, s * 2.72); // The glass is separate, because it glows at night.
    rest.box(0.08, 1, 0.16, 0xffffff, x, 1.25, s * 2.72).box(1.1, 0.08, 0.16, 0xffffff, x, 1.7, s * 2.72); // The cross in the window.
  }
  for (const s of [-1, 1]) { // One window on each side.
    rest.box(0.1, 1.26, 1.5, 0xffffff, s * 3, 1.12); // Its frame.
    glass.box(0.12, 1, 1.24, 0xffffff, s * 3.01, 1.25); // Its glass.
  }
  glass.box(0.8, 0.8, 5.44, 0xffffff, 0, H + 0.5); // A small one below the roof.
  return { walls: walls.shape(), roof: roof.shape(), rest: rest.shape(), glass: glass.shape() }; // Hand out the four shapes.
}
const treeShape = () => new Model(false).box(0.5, 1.7, 0.5, 0x7a4b2e).box(2.3, 1.5, 2.3, 0x2f9a3d, 0, 1.6) // A trunk and four green boxes.
    .box(1.6, 1.1, 1.6, 0x39ad48, 0.35, 2.9, 0.2)
    .box(1.3, 0.9, 1.4, 0x34a443, -0.95, 2.2, 0.7)
    .box(1, 0.8, 1, 0x43ba52, -0.1, 3.8, -0.1)
  .shape();
function car() {
  const paint = new Model(false).soft(3.5, 0.72, 1.7, 0xffffff, 0, 0.34, 0, 0.14) // The body and the cabin. Their colour changes per car.
    .soft(1.9, 0.68, 1.5, 0xffffff, -0.15, 0.98, 0, 0.14),
    rest = new Model(false).box(1.95, 0.44, 1.32, 0x2d3a42, -0.15, 1.06).box(1.5, 0.44, 1.56, 0x2d3a42, -0.15, 1.06); // The dark windows.
  for (const x of [-1.1, 1.1]) // Front and back wheels,
    for (const z of [-0.8, 0.8]) // on both sides.
      rest.add(new THREE.CylinderGeometry(0.37, 0.37, 0.26, 16).rotateX(Math.PI / 2), 0x202324, x, 0.37, z) // The tyre.
        .add(new THREE.CylinderGeometry(0.17, 0.17, 0.3, 10).rotateX(Math.PI / 2), 0xd5d3cc, x, 0.37, z); // The hub cap.
  for (const z of [-0.55, 0.55]) // Two lamps at each end.
    rest.box(0.06, 0.2, 0.34, 0xfff2b8, 1.75, 0.62, z).box(0.06, 0.2, 0.34, 0xd23a2e, -1.75, 0.62, z); // Yellow in front, red behind.
  return { paint: paint.shape(), rest: rest.shape() }; // Two shapes: the paint, and the rest.
}
function hall(scene: THREE.Object3D) { // The town hall, with columns and a clock.
  const m = new Model(), roof = new THREE.Shape().moveTo(-7, 0).lineTo(7, 0).lineTo(0, 2.6); // The model and the triangle of its roof.
  // The base, the walls and the beam.
  m.box(14.5, 0.4, 8, 0xd5d3cc).box(12.4, 4.6, 5.6, 0xb98563, 0, 0.4, -0.8).box(13.4, 0.5, 7, 0xf6f1e4, 0, 5, -0.2)
    .add(new THREE.ExtrudeGeometry(roof, { depth: 6.6, bevelEnabled: false }).translate(0, 0, -3.5), 0xf6f1e4, 0, 5.5) // The triangle.
    .box(3.4, 4.4, 3.4, 0xb98563, 0, 6.8, -1.6) // The tower.
    .box(3.8, 0.4, 3.8, 0xf6f1e4, 0, 11.2, -1.6)
    .add(new THREE.ConeGeometry(2.7, 2.2, 4).rotateY(Math.PI / 4), 0x7d5a48, 0, 12.7, -1.6); // Its pointed roof.
  for (let i = 0; i < 6; i++) m.tube(0.34, 4.4, 0xffffff, -5.6 + i * 2.24, 0.5, 2.8, 0.3, 16); // Six columns.
  m.box(2, 3, 0.2, 0x7a4b2e, 0, 0.4, 2.05) // The door.
    .add(new THREE.CylinderGeometry(1.15, 1.15, 0.16, 28).rotateX(Math.PI / 2), 0x2b2f33, 0, 9.4, 0.12) // The edge of the clock.
    .add(new THREE.CylinderGeometry(1, 1, 0.2, 28).rotateX(Math.PI / 2), 0xffffff, 0, 9.4, 0.14) // Its white face.
    .box(0.1, 0.75, 0.06, 0x2b2f33, 0, 9.4, 0.26) // The two hands.
    .box(0.5, 0.1, 0.06, 0x2b2f33, 0.22, 9.35, 0.26);
  const mesh = m.mesh(); // Make it one mesh.
  mesh.position.set(1, 0, -32); // Behind the banks.
  scene.add(mesh); // Add it.
}

export class Town { // The whole town.
  private sky: THREE.Mesh; // The big ball around everything.
  private clouds: THREE.InstancedMesh; // All clouds.
  private windows = new THREE.MeshBasicMaterial(); // The light behind the windows.
  private bulbs = new THREE.MeshBasicMaterial(); // The light of the street lamps.
  // One entry per car: its lane, direction, speed and starting place.
  private drivers: { z: number; way: number; speed: number; start: number }[] = [];
  private cars: THREE.InstancedMesh[]; // The paint and the rest of all cars.
  private crowd: Crowd; // Everybody who walks.

  constructor(scene: THREE.Object3D) { // Builds the town once.
    grass(scene); // The ground.
    streets(scene); // The roads.
    hall(scene); // The town hall.

    // Pale at the horizon, blue above.
    const dome = new THREE.SphereGeometry(370, 24, 16), // We stand inside this ball.
      p = dome.getAttribute("position"), // Its corner points.
      colors = new Float32Array(p.count * 3), // A colour for each of them.
      low = new THREE.Color(COLOR.field), // At the horizon.
      high = new THREE.Color(0x3d9be9); // Far above.
    for (let i = 0; i < p.count; i++) // For each corner:
      low.clone().lerp(high, Math.min(1, Math.max(0, p.getY(i) / 170)) ** 0.7).toArray(colors, i * 3); // the higher it is, the bluer.
    dome.setAttribute("color", new THREE.BufferAttribute(colors, 3)); // Hand the colours over.
    this.sky = new THREE.Mesh( // The sky.
      dome,
      new THREE.MeshBasicMaterial({
        vertexColors: true, // Use the colours of the corners.
        side: THREE.BackSide, // We look at it from inside.
        fog: false, // No mist on the sky.
        toneMapped: false, // Keep the exact colours.
        depthWrite: false // Everything else lies in front of it.
      })
    );
    this.sky.renderOrder = -1; // Draw it first.
    this.sky.frustumCulled = false; // Always draw it.
    scene.add(this.sky); // Add it.
    const cloud = new Model(false).box(9, 2, 4, 0xffffff).box(5, 2, 4.6, 0xffffff, -0.6, 1.2) // A cloud of three boxes.
      .box(4, 1.6, 3.4, 0xffffff, 3.6, 0.5, 0.8)
      .shape();
    this.clouds = new THREE.InstancedMesh(cloud, new THREE.MeshBasicMaterial({ fog: false, toneMapped: false }), 22); // 22 clouds.
    this.clouds.frustumCulled = false; // Always draw them.
    scene.add(this.clouds); // Add them.

    // Houses stand on both sides of the streets from left to right. The banks and the park keep their space.
    const homes: [number, number, number, number, number][] = [], // Places for houses, trees and lamps.
      trees: typeof homes = [],
      lamps: typeof homes = [];
    for (const [row, z] of ACROSS.entries()) // Along every street,
      for (const s of [-1, 1]) for (let x = -END + 8, i = 0; x < END - 6; x += 8.6, i++) { // on both sides, one house every 8.6 steps.
      const at = z + s * 8.6, // How far it stands from the road.
        inBanks = at > -20 && at < 22 && x > -35 && x < 37, // The space of the five banks.
        inPark = at > 27 && at < 64 && Math.abs(x) < 23, // The space of the park.
        atHall = Math.abs(at + 31.6) < 1 && Math.abs(x - 1) < 11, // The space of the town hall.
        n = row * 100 + i + (s > 0 ? 50 : 0); // A number for its luck.
      if (nearStreet(ALONG, x, 7) || inBanks || inPark || atHall) continue; // No house here.
      if (Math.hypot(x, at) > 118) continue; // Outside the round town.
      // It looks at the street. Size and height differ a little.
      homes.push([x, at, s < 0 ? 0 : Math.PI, 0.94 + chance(n) * 0.16, 0.95 + chance(n + 9) * 0.4]);
      trees.push([x + 4.4, z + s * (6.6 + chance(n + 3) * 5), chance(n) * 6, 0.8 + chance(n + 5) * 0.5, 1]); // A tree beside it.
      if (i % 2) trees.push([x + 1, z + s * 13.4, chance(n) * 6, 0.9 + chance(n + 6) * 0.6, 1]); // Sometimes one behind it.
      if (i % 3 === 0) lamps.push([x + 4.2, z + s * 3.1, s < 0 ? -Math.PI / 2 : Math.PI / 2, 1, 1]); // A lamp at every third house.
    }
    for (const [x, z] of [ // Trees placed by hand around the banks and the park.
      [-34, -14],
      [-27, -16],
      [-20, -17],
      [-3, -17.5],
      [4, -18],
      [23, -13],
      [23, -18],
      [30, -17],
      [35.6, -12],
      [35.6, 4],
      [-34.5, 12],
      [-34, 17],
      [-22, 19.4],
      [35.6, 19],
      [-27, 32],
      [-20, 33],
      [-21, 44],
      [21, 33],
      [22, 45],
      [-20, 57],
      [20, 57],
      [10, 60],
      [-9, 60.5]
    ])
      trees.push([x, z, chance(x) * 6, 0.85 + chance(z) * 0.5, 1]);
    for (const x of [-30, -10, 9, 30]) lamps.push([x, 21.5, Math.PI / 2, 1, 1]); // Lamps along the front street.
    const h = house(), // The four shapes of a house.
      post = new Model(false).box(0.4, 0.3, 0.4, 0x3a3f42).box(0.14, 4.4, 0.14, 0x3a3f42) // The pole of a lamp and its arm.
        .box(1.3, 0.12, 0.14, 0x3a3f42, 0.6, 4.4)
        .box(0.7, 0.12, 0.34, 0x3a3f42, 1.1, 4.34)
        .shape();
    many(scene, h.walls, homes, WALLS); // All walls,
    many(scene, h.roof, homes, ROOFS, PAINT, 31); // all roofs,
    many(scene, h.rest, homes, null); // all doors and chimneys,
    many(scene, h.glass, homes, null, this.windows); // all windows,
    many(scene, treeShape(), trees, [0xffffff, 0xe6f2d8, 0xd2ecd2]); // all trees,
    many(scene, post, lamps, null); // all lamp poles,
    many(scene, new Model(false).box(0.6, 0.08, 0.26, 0xffffff, 1.1, 4.27).shape(), lamps, null, this.bulbs); // and all lamps.

    // Cars drive on the left, as in India. One speed per lane, so nobody hits the car in front.
    for (const [i, z] of ACROSS.slice(0, 4).entries()) // The first four streets have traffic,
      for (const s of [-1, 1]) // in both directions,
        for (let k = 0; k < (i ? 3 : 4); k++) // with a few cars each.
          this.drivers.push({ // One driver.
            z: z + s * 1.7, // The left lane,
            way: s, // the direction,
            speed: 5 + chance(i * 5 + s + 2) * 2.5, // the speed of this lane,
            start: k * 62 + chance(k * 3 + i) * 24 // and where it starts.
          });
    const c = car(), rows: typeof homes = this.drivers.map(() => [0, 0, 0, 1, 1]); // The shapes. The places change all the time, so they start empty.
    this.cars = [many(scene, c.paint, rows, CARS), many(scene, c.rest, rows, null)]; // All paint, and all the rest.
    for (const m of this.cars) m.castShadow = false; // Moving shadows would cost too much time.

    const walks = ACROSS.slice(0, 3) // People on the first three streets,
      .flatMap((z, i) => [-1, 1].flatMap((s) => Array.from({ length: i ? 5 : 8 }, (_, k) => { // on both pavements.
      const n = i * 40 + k + (s > 0 ? 20 : 0), x = -33 + chance(n) * 30 + (k % 2) * 34; // A number for luck, and where the walk begins.
      return { // One walk goes from a to b and back.
        a: [x, z + s * (3.35 + chance(n + 4) * 0.7)] as [number, number], // Here it starts,
        b: [Math.min(37, x + 14 + chance(n + 2) * 16), z + s * (3.35 + chance(n + 4) * 0.7)] as [number, number], // and here it ends.
        speed: 1.3 + chance(n + 1) * 0.9, // Walking speed.
        start: chance(n + 7) // Not everybody starts at the same moment.
      };
    })));
    const free = walks.filter((w) => !(w.a[1] > 20 && w.a[1] < 22.6 && w.a[0] < 25 && w.b[0] > 0)); // Nobody walks through the camera at the end of the film.
    // The street where the film opens.
    for (let k = 0; k < 14; k++) { // 14 more people,
      const s = k % 2 ? 1 : -1, x = -84 + k * 3, z = ACROSS[0] + s * (3.35 + chance(k) * 0.7); // on both sides.
      free.push({ // Add one.
        a: [x, z],
        b: [x + 12 + chance(k + 5) * 8, z],
        speed: 1.2 + chance(k + 2) * 0.8,
        start: chance(k + 9)
      });
    }
    for (const [ax, az, bx, bz] of [ // Walks near the banks and in the park: from x, z to x, z.
      [-33, 9, -23, 15],
      [-23, -9.5, -13, -12.5],
      [21.4, 4, 21.4, 19],
      [-4, 9, -4, 19],
      [-14, 9.6, 1, 9.6],
      [24, -12, 34, -12],
      [19.8, -3, 19.8, -16],
      [-12, 40, 12, 40],
      [-18, 36, -18, 52]
    ])
      free.push({ a: [ax, az], b: [bx, bz], speed: 1.4 + chance(ax) * 0.6, start: chance(bz) }); // Add them.
    this.crowd = new Crowd(scene, free); // Create the people.
  }

  update(time: number, night: number, cheer: number, still: boolean, eye: THREE.Vector3) { // eye = where the camera is, night = 0 to 1, cheer = everybody pumps their fists, still = no movement.
    const d = new THREE.Object3D(), t = still ? 0 : time; // A helper for the numbers, and the time.
    this.sky.position.copy(eye); // The sky moves with the camera, so its far side is never too far away to be drawn.
    (this.sky.material as THREE.MeshBasicMaterial).color.setRGB(1, 1, 1).lerp(new THREE.Color(0x0e1316), night); // The sky gets dark.
    (this.clouds.material as THREE.MeshBasicMaterial).color.setRGB(1, 1, 1).lerp(new THREE.Color(0x20272b), night); // The clouds too.
    // Lit at night.
    this.windows.color.set(0xbfe6f5).lerp(new THREE.Color(0xffd34d), night); // The windows turn yellow.
    this.bulbs.color.set(0xffffff).lerp(new THREE.Color(0xffd98a), night); // The lamps turn on.
    for (let i = 0; i < 22; i++) { // Each cloud:
      // drifts slowly and starts again on the other side.
      d.position.set((chance(i) * 420 + t * 0.9) % 420 - 210, 44 + chance(i + 30) * 34, -190 + chance(i + 60) * 330);
      d.rotation.set(0, 0, 0); // No turn.
      d.scale.setScalar(0.8 + chance(i + 90) * 1.3); // Its own size.
      d.updateMatrix(); // Work the numbers out.
      this.clouds.setMatrixAt(i, d.matrix); // Hand them over.
    }
    this.clouds.instanceMatrix.needsUpdate = true; // Tell the graphics card.
    this.drivers.forEach(({ z, way, speed, start }, i) => { // Each car:
      d.position.set((((start + t * speed) % 250) - 125) * way, 0, z); // drives through the town and starts again.
      d.rotation.set(0, way > 0 ? 0 : Math.PI, 0); // Looks where it drives.
      d.scale.setScalar(1); // Normal size.
      d.updateMatrix(); // Work the numbers out.
      for (const m of this.cars) m.setMatrixAt(i, d.matrix); // The paint and the rest move together.
    });
    for (const m of this.cars) m.instanceMatrix.needsUpdate = true; // Tell the graphics card.
    this.crowd.update(time, cheer, still); // Move the people.
  }
}
