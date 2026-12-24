// WHAT: the fixed places of the town: shop, database, router, Kafka, Redis, vault, scale, experiment pads and the drone.
// WHY: each one stands for a real part of Paisa-X and reacts to its live numbers.
// SAFE TO CHANGE: shapes and sizes.
import * as THREE from "three"; // Three.js draws 3D pictures in the browser.
import { chance, clamp, COLOR, GATEWAYS, glow, HUE, laneZ, Model, near, PAINT, PLACE, v } from "./kit"; // The map, the colours and the small helpers.
import { still as somebody } from "./people"; // A person who stands still.

const heap = (scene: THREE.Object3D, shape: THREE.BufferGeometry, material: THREE.Material, most: number) => { // Many equal things, drawn in one go.
  const m = new THREE.InstancedMesh(shape, material, most); // One mesh for all of them.
  m.frustumCulled = false; // Always draw it.
  m.count = 0; // None at the start.
  scene.add(m); // Add it.
  return m; // Hand it back.
};
const dummy = new THREE.Object3D(); // A helper for place, turn and size.

function yards() { // Tiled yards under the places, drawn once as a picture. Between them you see the grass.
  // The corner and size of the picture in the town, and its size in pixels.
  const X = -42, Z = -28, SIZE = 88, N = 3072, k = N / SIZE, c = document.createElement("canvas");
  c.width = c.height = N; // A square drawing board.
  const p = c.getContext("2d")!, // The pen,
    at = (x: number, z: number): [number, number] => [(x - X) * k, (z - Z) * k]; // and a town place -> a pixel.
  // Letters painted on the tiles.
  const text = (words: string, x: number, z: number, size: number) => { // Writes words on the ground.
    p.fillStyle = "rgba(60,48,36,.62)"; // Half see-through brown.
    p.font = `700 ${size * k}px "Anek Latin Variable", sans-serif`; // 700 = bold. The ` ` text puts the number in.
    p.textAlign = "center"; // Centred
    p.textBaseline = "middle"; // in both directions.
    p.fillText(words, ...at(x, z)); // The three dots hand over x and y.
  };
  const yard = (x: number, z: number, w: number, d: number) => { // One tiled yard: its corner, width and depth.
    // The edge.
    p.fillStyle = "#d5d3cc"; // A light frame around it.
    p.fillRect(...at(x - 0.35, z - 0.35), (w + 0.7) * k, (d + 0.7) * k); // Fill the frame.
    for (let i = 0; i < w / 1.6; i++) for (let j = 0; j < d / 1.6; j++) { // Tile by tile:
      p.fillStyle = (i + j) % 2 ? "#cbbfae" : "#bdb09e"; // light and dark in turn, like a chess board.
      // The last tile of a row may be smaller.
      p.fillRect(...at(x + i * 1.6, z + j * 1.6), Math.min(1.6, w - i * 1.6) * k, Math.min(1.6, d - j * 1.6) * k);
    }
  };
  for (const g of GATEWAYS) yard(3.2, laneZ(g) - 3.35, 12.8, 6.7); // One for each gateway.
  yard(-17, 10.6, 12, 9.4); // Kafka.
  yard(-32.5, -5.5, 11, 11.4); // The shop.
  yard(20.5, 7, 13, 13); // The money check.
  yard(-13.6, -11, 9.2, 6.8); // Redis.
  yard(-19, -9.4, 6, 7.4); // The database.
  yard(24.6, -9.2, 9.6, 14.6); // The vault.
  yard(-4.4, 14.4, 5.8, 5.2); // The drone.
  yard(-15, 38.6, 30, 15); // The experiment.
  // The square around the router.
  p.fillStyle = "#d5d3cc"; // Light stone.
  p.beginPath(); // Start a shape,
  p.arc(...at(PLACE.hub.x, 0), 5 * k, 0, 7); // a full circle,
  p.fill(); // and fill it.
  text("SHOP", -28.7, 4.6, 1.1); // The names of the places.
  text("KAFKA", -14.4, 18.7, 1.1);
  text("REDIS", -9, -5.2, 0.9);
  text("MONEY CHECK", 27, 19.1, 0.95);
  text("ONE BUNDLE = ONE LOST PAYMENT", 0, 52.3, 1.1);
  const map = new THREE.CanvasTexture(c); // Make it a picture for 3D shapes.
  map.colorSpace = THREE.SRGBColorSpace; // Normal picture colours.
  map.anisotropy = 8; // Sharp, even from the side.
  const floor = new THREE.Mesh( // The ground plate.
    new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), // A flat square, laid down.
    new THREE.MeshLambertMaterial({ map, alphaTest: 0.5 }) // Empty places of the picture are not drawn, so the grass shows.
  );
  floor.position.set(X + SIZE / 2, 0.02, Z + SIZE / 2); // A little above the grass.
  floor.receiveShadow = true; // Shadows fall on it.
  return floor; // Hand it back.
}

export function ground(scene: THREE.Scene) { // The yards, benches, and a parked cash van. The town around them is in town.ts.
  scene.add(yards()); // Add the yards.
  const m = new Model(); // All small things in one model.
  for (const [x, z] of [[-29, -12], [-20, 17.5], [27, -13.5], [2, 20.2]]) { // Four benches:
    m.box(2.4, 0.12, 0.7, COLOR.wood, x, 0.5, z).box(2.4, 0.5, 0.1, COLOR.wood, x, 0.7, z - 0.35); // the seat and the back,
    for (const s of [-0.9, 0.9]) m.box(0.2, 0.5, 0.6, COLOR.dark, x + s, 0, z); // and two legs.
  }
  somebody(m, 26, 5.6, 0.4, 0x8f5bd0); // Two people.
  somebody(m, 1.8, 17, 1.1, COLOR.pine);

  const t = new Model(); // An armoured cash van
  t.box(4.6, 2.2, 2.2, COLOR.dark, 0, 0.7).box(4.66, 0.4, 2.26, COLOR.act, 0, 1.45) // The box and the yellow stripe,
    .box(4.5, 0.12, 2, COLOR.steel, 0, 2.9) // the roof,
    .box(1.5, 1.75, 2.1, COLOR.dark, 3, 0.7) // the cabin,
    .box(1.1, 0.8, 2.1, COLOR.dark, 4.2, 0.7) // the engine,
    .box(0.08, 0.7, 1.7, COLOR.glass, 3.74, 1.6) // the windows,
    .box(0.7, 0.55, 2.14, COLOR.glass, 3.2, 1.7)
    .box(0.12, 0.35, 2.1, COLOR.steel, 4.78, 0.55) // the bumper,
    .box(0.5, 0.3, 2.24, COLOR.glass, -1, 2.1); // and a small window at the side.
  for (const x of [-1.4, 3.7]) // Two axles
    for (const z of [-0.95, 0.95]) // with two wheels each.
      t.add(new THREE.CylinderGeometry(0.48, 0.48, 0.34, 20).rotateX(Math.PI / 2), 0x23292a, x, 0.48, z) // The tyre
        .add(new THREE.CylinderGeometry(0.22, 0.22, 0.38, 12).rotateX(Math.PI / 2), COLOR.shade, x, 0.48, z); // and the hub cap.
  for (const z of [-0.8, 0.8]) t.box(0.06, 0.2, 0.32, COLOR.lamp, 4.76, 1, z); // The front lamps.
  const van = t.mesh(); // Make it one mesh.
  van.position.set(29, 0, -10.6); // Park it behind the vault.
  scene.add(m.mesh(), van); // Add both.
}

export function shop(scene: THREE.Scene) { // Where payments come from.
  const m = new Model(); // The building.
  m.box(5, 3.7, 7, COLOR.wall).box(5.1, 0.5, 7.1, COLOR.dark).box(5.4, 0.22, 7.4, COLOR.dark, 0, 3.7) // Walls, base and roof.
    .box(4.9, 0.3, 6.9, COLOR.shade, 0, 3.92);
  // Window and door.
  m.box(0.1, 2, 4.3, COLOR.dark, 2.5, 0.9, 0.9).box(0.14, 2.5, 1.2, COLOR.pine, 2.5, 0.1, -2.5) // The frame, the green door,
    .box(0.16, 1.2, 0.8, 0x9fb4b4, 2.51, 1.1, -2.5) // its glass,
    .box(0.1, 0.3, 0.06, COLOR.act, 2.62, 1.2, -2.05); // and its handle.
  // Goods on the shelves.
  for (const y of [1.05, 1.75]) { // Two shelves:
    m.box(0.5, 0.06, 4.1, COLOR.wood, 2.45, y, 0.9); // the board,
    for (let i = 0; i < 11; i++) // and eleven tins on it.
      m.tube( // One tin.
        0.11,
        0.24 + 0.2 * chance(i + y), // Not all equally high.
        [COLOR.rust, COLOR.pine, COLOR.act, COLOR.wall][i % 4], // Four colours in turn.
        2.6,
        y + 0.06,
        -0.9 + i * 0.36,
        0.09,
        10
      );
  }
  // Counter and till.
  m.box(0.9, 0.95, 3.2, COLOR.wood, 3.5, 0, 2.6).box(1, 0.08, 3.3, COLOR.dark, 3.5, 0.95, 2.6) // The table and its top,
    .box(0.35, 0.3, 0.4, COLOR.dark, 3.5, 1.03, 1.9); // and the till.
  // The awning.
  for (let i = 0; i < 9; i++) // Nine stripes,
    m.add(
      new THREE.BoxGeometry(1.7, 0.09, 0.78),
      i % 2 ? COLOR.wall : COLOR.rust, // white and red in turn.
      3.2,
      3.05,
      (i - 4) * 0.78,
      0,
      0,
      -0.36 // Leaning down to the front,
    )
      .box(0.07, 0.24, 0.78, i % 2 ? COLOR.wall : COLOR.rust, 3.98, 2.52, (i - 4) * 0.78); // with a short edge that hangs down.
  m.box(1.5, 0.7, 1.1, COLOR.wall, -1, 4.2, -1.8).tube(0.4, 0.06, COLOR.dark, -1, 4.9, -1.8); // The air conditioner on the roof.
  // A giant card terminal: here a payment begins.
  m.box(1.9, 0.2, 1, COLOR.wall, 4.2, 0, -2.3) // Its foot,
    .add(new THREE.BoxGeometry(1.5, 2.9, 0.5), COLOR.dark, 4.2, 1.6, -2.3, -0.22) // the dark body,
    .add(new THREE.BoxGeometry(1.2, 0.85, 0.08), 0xd7efe2, 4.2, 2.35, -2.2, -0.22); // and the screen.
  for (let i = 0; i < 12; i++) // Twelve keys,
    m.add(
      new THREE.BoxGeometry(0.3, 0.2, 0.1),
      i === 9 ? COLOR.bad : i === 11 ? COLOR.good : COLOR.shade, // one red and one green.
      3.8 + (i % 3) * 0.4,
      1.62 - Math.floor(i / 3) * 0.29,
      -2.02 + Math.floor(i / 3) * 0.065,
      -0.22
    );
  somebody(m, 6, -3.4, 2.2, COLOR.pine); // Somebody pays.
  const mesh = m.mesh(); // Make it one mesh.
  mesh.position.set(PLACE.shop.x - 3.6, 0, 0); // Put it in its place.
  scene.add(mesh); // Add it.
}

export class Gate { // Every payment is saved in Postgres before a gateway is called: a stone arch, and a wall of safe-deposit boxes.
  private beam: THREE.Mesh; // The green light in the arch.
  private drawer: THREE.Mesh; // The box that opens.
  private flash = 0; // How bright the light is, from 0 to 1.
  private count = 0; // Which box is next.
  constructor(scene: THREE.Scene) {
    const m = new Model(); // The arch and the wall.
    for (const z of [-1.5, 1.5]) // Two pillars,
      m.box(1, 0.3, 0.75, COLOR.shade, 0, 0, z).box(0.8, 2.7, 0.55, COLOR.wall, 0, 0.3, z) // each with a foot, a shaft
        .box(0.95, 0.12, 0.7, COLOR.brass, 0, 2.9, z); // and a brass top.
    // The arch.
    m.box(1, 0.6, 3.9, COLOR.wall, 0, 3.02).box(1.12, 0.12, 4.1, COLOR.brass, 0, 3.62) // The beam above them.
      .box(0.9, 0.25, 3.6, COLOR.shade, 0, 3.74);
    m.box(5.4, 0.3, 2, COLOR.shade, 0, 0, -6).box(5, 3.7, 1.5, COLOR.dark, 0, 0.3, -6) // The wall behind the road.
      .box(5.3, 0.3, 1.8, COLOR.wall, 0, 4, -6)
      .box(5.34, 0.08, 1.84, COLOR.brass, 0, 4.3, -6);
    // 48 little doors.
    for (let i = 0; i < 48; i++) {
      const [x, y] = [-2.1 + (i % 8) * 0.6, 0.45 + Math.floor(i / 8) * 0.58]; // Column and row.
      m.box(0.54, 0.52, 0.06, i % 5 ? COLOR.steel : 0x8f9693, x, y, -5.23) // The door
        .tube(0.05, 0.08, COLOR.brass, x + 0.14, y + 0.22, -5.17, 0.05, 8); // and its knob.
    }
    const mesh = m.mesh(); // Make it one mesh.
    mesh.scale.y = 1.16; // High enough for somebody who carries a card.
    this.drawer = new Model(false).box(0.52, 0.5, 0.9, COLOR.brass, 0, -0.25, -0.45) // The open box
      .box(0.4, 0.3, 0.02, COLOR.act, 0, -0.15, 0.01) // with a paper in it.
      .mesh();
    this.beam = new THREE.Mesh( // A flat light.
      new THREE.PlaneGeometry(2.5, 2.2).rotateY(Math.PI / 2), // A square that stands in the arch.
      new THREE.MeshBasicMaterial({ // Its paint can be see-through.
        color: COLOR.good,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    mesh.position.x = this.beam.position.x = PLACE.gate.x; // Both stand at the gate.
    this.beam.position.y = 1.7; // In the middle of the opening.
    scene.add(mesh, this.beam, this.drawer); // Add everything.
  }
  // A payment was saved: one box opens.
  scan() { // Called when a card passes.
    this.flash = 1; // The light goes on,
    this.count += 11; // and another box is chosen.
  }
  update(dt: number) { // dt = seconds since the last picture.
    this.flash -= this.flash * near(3, dt); // The light fades.
    (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.08 + this.flash * 0.6; // Never completely dark.
    this.drawer.position.set( // The box:
      PLACE.gate.x - 2.1 + (this.count % 8) * 0.6, // its column,
      0.82 + (Math.floor(this.count / 8) % 6) * 0.673, // its row,
      -5.3 + this.flash * 0.75 // and how far it is pulled out.
    );
  }
}

export class Hub { // The router: a round hall. Its brass arrow turns to the gateway each payment really goes to, and its ticker shows real shares.
  private arrow = new THREE.Group(); // The brass arrow.
  private aim = 0; // Where it should point.
  private dip = 0; // A small jump when a payment is sent.
  private paper = document.createElement("canvas"); // The drawing board of the ticker.
  private tape: THREE.CanvasTexture; // That board as a picture.
  private words = ""; // What it says now.
  constructor(scene: THREE.Scene) {
    const m = new Model(); // The round hall.
    m.tube(3.7, 0.14, COLOR.shade, 0, 0, 0, 3.7, 56).tube(3.45, 0.14, COLOR.wall, 0, 0.14, 0, 3.45, 56) // Two steps,
      .tube(2.1, 0.05, COLOR.dark, 0, 0.28, 0, 2.05, 48) // a dark floor,
      .add(new THREE.TorusGeometry(2.06, 0.04, 8, 56).rotateX(Math.PI / 2), COLOR.brass, 0, 0.33); // and a brass ring.
    // Columns, away from the roads.
    for (const a of [55, 90, 125, 235, 270, 305]) { // Six of them, at these angles.
      // Angle -> place. PI / 180 turns degrees into the unit that sine needs.
      const x = Math.cos(a * Math.PI / 180) * 3, z = Math.sin(a * Math.PI / 180) * 3;
      m.box(0.6, 0.14, 0.6, COLOR.shade, x, 0.28, z).tube(0.2, 2.9, COLOR.wall, x, 0.42, z, 0.17, 16) // Foot, shaft
        .tube(0.18, 0.14, COLOR.brass, x, 3.2, z, 0.26, 16); // and top.
    }
    const ring = new THREE.RingGeometry(2.55, 3.35, 64).rotateX(-Math.PI / 2); // An open roof, so the cards stay visible.
    m.add(ring, COLOR.wall, 0, 3.98, 0) // The ring of the roof
      .add(new THREE.CylinderGeometry(3.35, 3.35, 0.12, 64, 1, true), COLOR.brass, 0, 3.4, 0) // with two brass edges.
      .add(new THREE.CylinderGeometry(3.42, 3.42, 0.08, 64, 1, true), COLOR.brass, 0, 3.98, 0);
    // The arrow stands on three thin arms.
    for (const a of [0, 1, 2]) { // Three arms,
      const x = Math.cos(a * 2.094 + 1.57) * 2.6, z = Math.sin(a * 2.094 + 1.57) * 2.6; // equally far apart,
      m.rod([x, 3.9, z], [0, 4.25, 0], 0.045, COLOR.dark); // meet in the middle.
    }
    const table = m.mesh(); // Make it one mesh.
    table.position.set(PLACE.hub.x, 0, 0); // Put it in its place.

    this.paper.width = 2048; // A long and flat board.
    this.paper.height = 64; // 64 pixels high.
    this.tape = new THREE.CanvasTexture(this.paper); // Make it a picture for 3D shapes.
    this.tape.wrapS = THREE.RepeatWrapping; // It repeats around the roof.
    this.tape.colorSpace = THREE.SRGBColorSpace; // Normal picture colours.
    this.tape.anisotropy = 4; // Sharp from the side.
    const band = new THREE.Mesh( // The band around the roof.
      new THREE.CylinderGeometry(3.38, 3.38, 0.56, 64, 1, true), // A cylinder without top and bottom.
      new THREE.MeshBasicMaterial({ map: this.tape, side: THREE.DoubleSide }) // It always shines.
    );
    band.position.set(PLACE.hub.x, 3.7, 0); // Below the roof.

    const a = new Model(false).tube(0.3, 0.3, COLOR.dark, 0, -0.1, 0, 0.3, 24) // The middle of the arrow,
      .box(2.3, 0.14, 0.24, COLOR.act, 0.55, 0.05) // its shaft,
      .box(0.7, 0.14, 0.6, COLOR.dark, -0.85, 0.05); // and its tail.
    a.add(new THREE.CylinderGeometry(0.62, 0.62, 0.14, 3).rotateY(Math.PI / 2), COLOR.act, 1.95, 0.12); // A cylinder with three sides is the tip.
    this.arrow.add(a.mesh()); // Make it one mesh.
    this.arrow.position.set(PLACE.hub.x, 4.35, 0); // Above the roof.
    this.arrow.traverse((o) => { o.castShadow = false; }); // It moves all the time, and the shadows are only drawn when a building moves.
    scene.add(table, band, this.arrow); // Add everything.
    this.ticker(""); // Start empty.
  }
  ticker(words: string) { // Writes the text that runs around the roof.
    if (words === this.words) return; // Nothing new.
    this.words = words; // Remember it.
    const p = this.paper.getContext("2d")!; // The pen.
    p.fillStyle = "#1b2021"; // Almost black.
    p.fillRect(0, 0, 2048, 64); // Clean the board.
    p.fillStyle = "#ffc400"; // Yellow.
    p.font = '600 40px "Anek Latin Variable", sans-serif'; // 600 = half bold.
    p.textBaseline = "middle"; // Centred up and down.
    for (const x of [0, 1024]) p.fillText(words, x + 12, 34, 1000); // Write it twice, so it is seen from every side.
    this.tape.needsUpdate = true; // Tell the graphics card.
  }
  // Point at this gateway.
  send(gateway: string) {
    this.aim = -Math.atan2(laneZ(gateway), 13.6); // The angle to that road.
    this.dip = 1; // And jump.
  }
  update(dt: number) {
    this.dip -= this.dip * near(2.6, dt); // The jump fades.
    this.arrow.rotation.y += (this.aim - this.arrow.rotation.y) * near(6, dt); // Turn towards the goal.
    this.arrow.scale.setScalar(1 + this.dip * 0.12); // A little bigger while it jumps.
    this.tape.offset.x = (this.tape.offset.x + dt * 0.02) % 1; // The text runs around.
  }
}

export class Kafka { // The event store, as a post office. When it stops, letters pile up in front of it and none is lost.
  waiting = 0; // Events that wait.
  on = true; // Is Kafka running?
  private shown = 0; // How many bundles we show now.
  private letters: THREE.InstancedMesh; // All bundles of letters.
  private door: THREE.Mesh; // The shutter.
  private light: THREE.Mesh; // The lamp on the roof.
  constructor(scene: THREE.Scene) {
    const g = new THREE.Group(), m = new Model(); // Everything that belongs to it.
    m.box(8.4, 0.3, 5.2, COLOR.shade).box(8, 3.5, 0.35, COLOR.wall, 0, 0.3, 2.3) // The floor and the back wall,
      .box(0.35, 3.5, 4.6, COLOR.wall, 3.85, 0.3) // the right side,
      .box(0.35, 3.5, 4.6, COLOR.wall, -3.85, 0.3) // the left side,
      .box(8.5, 0.24, 5.4, COLOR.dark, 0, 3.8) // the roof,
      .box(8.3, 0.55, 0.3, COLOR.pine, 0, 3.3, -2.35); // and the green sign.
    m.box(8.6, 0.1, 5.5, COLOR.brass, 0, 4.04).box(7.6, 0.5, 4.4, COLOR.wall, 0, 4.14); // Roof.
    // Columns beside the gate.
    for (const x of [-3.85, 3.85]) // Left and right:
      m.box(0.5, 0.14, 0.5, COLOR.shade, x, 0.3, -2.45).tube(0.18, 2.75, COLOR.wall, x, 0.44, -2.45, 0.15, 16) // foot, shaft
        .box(0.44, 0.12, 0.44, COLOR.brass, x, 3.18, -2.45); // and top.
    for (let i = 0; i < 3; i++) { // Its partitions: three racks of machines.
      const x = (i - 1) * 2.35; // Their places.
      m.box(1.9, 2.5, 1.8, COLOR.dark, x, 0.3, 0.9); // The dark box,
      for (let j = 0; j < 7; j++) // seven machines each,
        m.box(1.7, 0.26, 0.06, j % 2 ? 0x59615f : COLOR.steel, x, 0.45 + j * 0.32, -0.02) // the machine itself,
          .box(0.07, 0.07, 0.05, j % 3 ? COLOR.good : COLOR.act, x + 0.7, 0.55 + j * 0.32, -0.06) // its small light,
          .box(0.5, 0.05, 0.05, COLOR.dark, x - 0.4, 0.56 + j * 0.32, -0.06); // and a slot.
    }
    // An envelope above the gate.
    m.box(1.5, 0.95, 0.12, COLOR.wall, 0, 3.75, -2.75) // The paper
      .add(new THREE.ConeGeometry(0.62, 0.42, 3, 1).rotateZ(Math.PI).scale(1, 1, 0.2), COLOR.brass, 0, 4.42, -2.82); // and its flap.
    // Letter boxes.
    for (const x of [-4.4, 4.4]) // Left and right:
      m.box(0.55, 1.1, 0.5, COLOR.bad, x, 0, -3).box(0.36, 0.06, 0.52, COLOR.dark, x, 0.82, -3); // a red box with a dark slot.
    m.box(0.8, 0.3, 0.4, COLOR.dark, -3.4, 4.64, -1.6); // The box on the roof that holds the lamp.
    const shutter = new Model(false); // The shutter:
    for (let i = 0; i < 12; i++) // twelve strips,
      shutter.box(7.3, 0.25, i % 2 ? 0.12 : 0.18, i % 4 < 2 ? COLOR.bad : 0xb52d20, 0, -1.6 + i * 0.267); // red and dark red.
    this.door = shutter.mesh(); // Make it one mesh.
    this.door.position.z = -2.3; // At the front.
    this.light = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10), glow(COLOR.good)); // Green or red.
    this.light.position.set(-3.4, 5.1, -1.6); // On the roof.
    somebody(m, 5.3, -1.6, 2.6, COLOR.rust); // Somebody waits outside.
    g.add(m.mesh(), this.door, this.light); // Add everything.
    // Bundles of letters.
    this.letters = heap( // One bundle:
      g,
      // four letters, not quite straight,
      [0, 1, 2, 3].reduce((b, i) => b.box(0.7, 0.11, 0.5, i % 2 ? COLOR.wall : 0xe6dcc3, (chance(i) - 0.5) * 0.05, -0.25 + i * 0.12),
        new Model(false)
      )
        .box(0.12, 0.5, 0.53, COLOR.rust, 0, -0.26) // with a red band.
      .shape(), PAINT, 160);
    g.position.copy(PLACE.kafka); // Put it in its place.
    g.rotation.y = Math.PI - 0.35; // Its open side faces the camera.
    scene.add(g); // Add it to the town.
  }
  update(dt: number) {
    // Glide to the right number. The pile shrinks faster than it grows.
    this.shown += (Math.min(160, this.waiting) - this.shown) * near(this.on ? 2.5 : 1.5, dt);
    this.door.scale.y += ((this.on ? 0.02 : 1) - this.door.scale.y) * near(4, dt); // The shutter closes when Kafka stops.
    this.door.position.y = 3.6 - 1.6 * this.door.scale.y; // It hangs from the top.
    (this.light.material as THREE.MeshBasicMaterial).color.set(this.on ? COLOR.good : COLOR.bad); // Green or red.
    const n = Math.round(this.shown); // A whole number.
    for (let i = 0; i < n; i++) { // 8 wide, 4 deep, 5 high.
      dummy.position.set((i % 8 - 3.5) * 0.8, 0.27 + Math.floor(i / 32) * 0.5, -3.4 - (Math.floor(i / 8) % 4) * 0.8); // Its place in the pile.
      dummy.rotation.set(0, 0, 0); // No turn.
      dummy.scale.setScalar(1); // Normal size.
      dummy.updateMatrix(); // Work the numbers out.
      this.letters.setMatrixAt(i, dummy.matrix); // Hand them over.
    }
    this.letters.count = n; // How many to draw.
    this.letters.instanceMatrix.needsUpdate = true; // Tell the graphics card.
  }
}

export class Redis { // The router's short-term memory, as a rate board: one bar per gateway, as high as its accepted payments of the last minute.
  on = true; // Is Redis running?
  rates: Record<string, number> = {}; // 0 to 1.
  private bars: THREE.Mesh[]; // One bar per gateway.
  constructor(scene: THREE.Scene) {
    const g = new THREE.Group(), m = new Model(); // Everything that belongs to it.
    m.box(6.2, 0.2, 2, COLOR.shade).box(5.9, 3.3, 0.35, COLOR.dark, 0, 0.55, -0.2) // The foot and the dark board
      .box(6.1, 0.1, 0.45, COLOR.brass, 0, 3.85, -0.2) // with brass edges.
      .box(6.1, 0.1, 0.45, COLOR.brass, 0, 0.47, -0.2);
    for (const x of [-2.4, 2.4]) m.box(0.3, 0.4, 0.7, COLOR.wall, x, 0.2, -0.2); // Two feet.
    for (let i = 0; i < 4; i++) m.box(5.4, 0.025, 0.02, COLOR.steel, 0, 1.4 + i * 0.6, -0.01); // Lines at 25, 50, 75 and 100%.
    this.bars = GATEWAYS.map((name, i) => { // One bar for each gateway.
      const bar = new THREE.Mesh( // A bar that grows upwards.
        new THREE.BoxGeometry(0.66, 1, 0.14).translate(0, 0.5, 0), // Its bottom is at zero.
        new THREE.MeshBasicMaterial({ color: HUE[name] }) // In the colour of the gateway.
      );
      bar.position.set((i - 2) * 1.08, 0.8, 0.06); // Side by side.
      bar.scale.y = 0.02; // Almost nothing at the start.
      return bar; // Keep it.
    });
    g.add(m.mesh(), ...this.bars); // Add everything.
    g.position.copy(PLACE.redis); // Put it in its place.
    scene.add(g); // Add it to the town.
  }
  // Stopped: the board is empty.
  update(dt: number) {
    this.bars.forEach((b, i) => { // Each bar glides to its height.
      b.scale.y += ((this.on ? Math.max(0.02, (this.rates[GATEWAYS[i]] ?? 0) * 2.4) : 0.02) - b.scale.y) * near( // 2.4 = the height of 100%.
        3,
        dt
      );
    });
  }
}

const GOLD = 105; // Most gold bars beside the vault.
export class Vault { // Money that a gateway confirmed. One gold bar is one payment that arrived while you watched.
  private body = new THREE.Group(); // The round body.
  private wheel = new THREE.Group(); // The wheel on its door.
  private pop = 0; // A small jump when money arrives.
  private turn = 0; // How far the wheel should be turned.
  private bars: THREE.InstancedMesh; // All gold bars.
  private paid = 0; // Payments that arrived.
  constructor(scene: THREE.Scene) {
    const m = new Model(), // The body model.
      side = (r: number, h: number, x: number, color: number, n = 48) => // A round plate that looks at us.
        m.add(new THREE.CylinderGeometry(r, r, h, n).rotateZ(Math.PI / 2), color, x, 3.6, 0);
    side(3.4, 5, 3, COLOR.shade); // The big drum,
    side(3.5, 0.35, 0.6, COLOR.steel); // two steel rings,
    side(3.5, 0.35, 5.4, COLOR.steel);
    side(3.46, 0.2, 3, COLOR.pine); // a green ring,
    side(2.75, 0.45, 0.3, COLOR.wall); // and the door in three steps.
    side(2.35, 0.55, 0.28, COLOR.steel);
    side(2.1, 0.62, 0.26, COLOR.wall);
    // Bolts.
    for (let i = 0; i < 16; i++) // 16 around the door.
      m.add( // One bolt.
        new THREE.CylinderGeometry(0.13, 0.13, 0.2, 10).rotateZ(Math.PI / 2),
        COLOR.dark,
        0.02,
        3.6 + Math.sin(i * 0.3927) * 2.55, // sine and cosine place them on a circle.
        Math.cos(i * 0.3927) * 2.55
      );
    for (let i = 0; i < 24; i++) // 24 small ones at the edge.
      m.add( // One of them.
        new THREE.CylinderGeometry(0.08, 0.08, 0.1, 8).rotateZ(Math.PI / 2),
        COLOR.dark,
        0.4,
        3.6 + Math.sin(i * 0.2618) * 3.2,
        Math.cos(i * 0.2618) * 3.2
      );
    // Hinges.
    for (const y of [2.1, 5.1]) // Above and below:
      m.box(0.5, 0.7, 0.8, COLOR.dark, 0.2, y - 0.35, 2.9).tube(0.16, 0.9, COLOR.steel, 0.1, y - 0.45, 3.25); // the plate and the pin.
    m.box(5.6, 0.5, 7.4, COLOR.dark, 3).box(5.2, 0.5, 1, COLOR.steel, 3, 0.4, -2) // The feet.
      .box(5.2, 0.5, 1, COLOR.steel, 3, 0.4, 2);
    m.box(7, 0.16, 8.6, COLOR.wall, 3).box(7.4, 0.08, 9, COLOR.shade, 3); // Steps.
    // The wheel turns when money arrives.
    const w = new Model(false).add(new THREE.TorusGeometry(1.15, 0.1, 10, 40).rotateY(Math.PI / 2), COLOR.act) // The yellow ring
      .add(new THREE.SphereGeometry(0.34, 20, 14), COLOR.act); // and its middle.
    for (let i = 0; i < 5; i++) { // Five spokes:
      const a = i * 1.2566; // the angle,
      w.rod([0, 0, 0], [0, Math.sin(a) * 1.4, Math.cos(a) * 1.4], 0.075, COLOR.steel) // a bar,
        .add(new THREE.SphereGeometry(0.15, 12, 8), COLOR.dark, 0, Math.sin(a) * 1.42, Math.cos(a) * 1.42); // and a knob.
    }
    this.body.add(m.mesh()); // The body.
    this.wheel.add(w.mesh()); // The wheel.
    this.wheel.position.set(-0.3, 3.6, 0); // In the middle of the door.
    this.body.add(this.wheel); // They belong together.
    this.body.position.set(PLACE.vault.x, 0, 0); // Put it in its place.
    scene.add(this.body); // Add it to the town.
    const base = new Model().box(6.6, 0.3, 3.6, COLOR.shade, 0, 0).box(6.4, 0.08, 3.4, COLOR.brass, 0, 0.3).mesh(); // The table for the gold.
    base.position.set(PLACE.vault.x + 2.8, 0, -6.2); // Beside the vault.
    scene.add(base); // Add it.
    const bar = new THREE.CylinderGeometry(0.3, 0.42, 0.26, 4, 1).rotateY(Math.PI / 4).scale(1.3, 1, 0.62); // A gold bar is narrower on top.
    this.bars = heap(scene, new Model(false).add(bar, 0xf2b200).shape(), PAINT, GOLD); // Room for all gold bars.
  }
  // A payment arrived.
  hit() {
    this.pop = 1; // Jump,
    this.turn += 0.5; // turn the wheel,
    this.paid++; // and count.
  }
  update(dt: number) {
    this.pop -= this.pop * near(6, dt); // The jump fades.
    this.body.scale.setScalar(1 + this.pop * 0.035); // A little bigger while it jumps.
    this.wheel.rotation.x += (this.turn - this.wheel.rotation.x) * near(4, dt); // The wheel follows softly.
    for (let i = this.bars.count; i < Math.min(GOLD, this.paid); i++) { // 7 wide, 5 deep, 3 high. A new bar never moves again.
      dummy.position.set( // Its place in the pile:
        PLACE.vault.x + 0.2 + (i % 7) * 0.88, // left and right,
        0.52 + Math.floor(i / 35) * 0.28, // up,
        -7.4 + (Math.floor(i / 7) % 5) * 0.6 // near and far.
      );
      dummy.rotation.set(0, 0, 0); // No turn.
      dummy.scale.setScalar(1); // Normal size.
      dummy.updateMatrix(); // Work the numbers out.
      this.bars.setMatrixAt(i, dummy.matrix); // Hand them over.
      this.bars.count = i + 1; // One more to draw.
      this.bars.instanceMatrix.needsUpdate = true; // Tell the graphics card.
    }
  }
}

const COINS = 90; // Most coins on one side of the scale.
export class Scale { // Our records on one side, the money the gateways really hold on the other.
  busy = false; // The check is running.
  sides: [number, number] | null = null; // In paise.
  pans = [new THREE.Group(), new THREE.Group()]; // The labels follow them.
  private beam = new THREE.Group(); // The beam that tilts.
  private coins: THREE.InstancedMesh; // All coins.
  private fill = [0, 0]; // How many coins lie on each side.
  private tilt = 0; // How far the beam is tilted.
  private push = 0; // How fast it moves.
  constructor(scene: THREE.Scene) {
    const g = new THREE.Group(), m = new Model(); // Everything that belongs to it.
    m.tube(3, 0.3, COLOR.dark, 0, 0, 0, 2.9, 48).tube(2.5, 0.25, COLOR.wall, 0, 0.3, 0, 2.3, 48) // The round foot,
      .tube(1.1, 0.5, COLOR.pine, 0, 0.55, 0, 0.6, 32) // and the pole.
      .tube(0.34, 5.7, COLOR.wall, 0, 1.05, 0, 0.24, 24);
    for (const y of [1.9, 4.2, 6]) m.tube(0.42, 0.16, COLOR.act, 0, y, 0, 0.42, 24); // Three yellow rings.
    m.add(new THREE.TorusGeometry(0.95, 0.07, 8, 32, Math.PI).rotateY(Math.PI / 2), COLOR.dark, -0.32, 4.9, 0); // The dial behind the pointer.
    for (let i = 0; i <= 8; i++) // Nine marks on the dial.
      m.box( // One mark.
        0.06,
        0.16,
        0.05,
        COLOR.dark,
        -0.34,
        4.9 + Math.sin((i * Math.PI) / 8) * 0.8 - 0.05, // On a half circle.
        Math.cos((i * Math.PI) / 8) * 0.8
      );
    m.add(new THREE.SphereGeometry(0.42, 24, 16), COLOR.act, 0, 7.45, 0); // A yellow ball on top.
    const beam = new Model(false).box(0.26, 0.34, 9.4, COLOR.dark, 0, -0.17).box(0.3, 0.1, 9.5, COLOR.act, 0, 0.17) // The beam with its yellow line
      .add(new THREE.CylinderGeometry(0.42, 0.42, 0.5, 24).rotateZ(Math.PI / 2), COLOR.shade); // and the joint in the middle.
    for (const z of [-4.6, 4.6]) beam.add(new THREE.TorusGeometry(0.2, 0.06, 8, 20), COLOR.steel, 0, -0.3, z); // A ring at each end.
    beam.add(new THREE.ConeGeometry(0.09, 1.7, 8), COLOR.bad, -0.36, -0.95, 0); // The pointer.
    this.beam.add(beam.mesh()); // Make it one mesh.
    this.beam.position.y = 6.9; // On top of the pole.
    g.add(m.mesh(), this.beam); // Add both.
    this.pans.forEach((pan) => { // Two pans:
      const p = new Model(false).tube(1.7, 0.26, COLOR.shade, 0, 0, 0, 2.15, 40) // the plate
        .add(new THREE.TorusGeometry(2.13, 0.08, 8, 48).rotateX(Math.PI / 2), COLOR.act, 0, 0.27); // with a yellow edge.
      // Chains.
      for (let i = 0; i < 4; i++) { // Four of them:
        const a = 0.785 + i * 1.571; // the angle,
        p.rod([Math.cos(a) * 2.05, 0.3, Math.sin(a) * 2.05], [0, 3.45, 0], 0.035, COLOR.dark); // and a thin bar up to the ring.
      }
      pan.add(p.mesh()); // Make it one mesh.
      g.add(pan); // Add it.
    });
    g.traverse((o) => { if (o.parent !== g) o.castShadow = false; }); // The moving parts.
    this.coins = heap( // Room for the coins of both sides.
      g,
      new Model(false).add(new THREE.CylinderGeometry(0.4, 0.4, 0.15, 24), 0xf2b200) // The coin
        .add(new THREE.CylinderGeometry(0.3, 0.3, 0.165, 24), 0xffd75a) // and its lighter middle.
      .shape(), PAINT, COINS * 2);
    g.position.copy(PLACE.scale); // Put it in its place.
    g.rotation.y = 0.615; // Faces the camera of the money check. From the side, a level beam would look tilted.
    scene.add(g); // Add it to the town.
  }
  update(dt: number, time: number) {
    const [a, b] = this.sides ?? [0, 0], most = Math.max(a, b, 1); // The two sums, and the bigger one. It is at least 1, so we never divide by zero.
    const want = this.busy ? [COINS, COINS] : [Math.round((COINS * a) / most), Math.round((COINS * b) / most)]; // While counting, coins pour into both sides.
    // Any difference is visible.
    const lean = this.busy // How far it should tilt:
      ? Math.sin(time * 2.6) * 0.1 // it swings while it counts,
      // is level when both are equal, and leans to the heavier side.
      : a === b ? 0 : clamp(((b - a) / most) * 4, -0.24, 0.24) || Math.sign(b - a) * 0.05;
    this.push += ((lean - this.tilt) * 16 - this.push * 3.6) * dt; // A spring, so it swings before it rests.
    this.tilt += this.push * dt; // Move the beam.
    this.beam.rotation.x = this.tilt; // Show it.
    let n = 0; // How many coins we have drawn.
    this.pans.forEach((pan, side) => { // Each side:
      const z = (side ? 1 : -1) * 4.6; // in front or behind.
      pan.position.set(0, 3.15 - Math.sin(this.tilt) * z, Math.cos(this.tilt) * z); // The pan hangs from the end of the beam.
      this.fill[side] += clamp(want[side] - this.fill[side], -dt * 160, dt * 48); // Coins come slowly and leave fast.
      for (let i = 0; i < Math.floor(this.fill[side]); i++) { // 9 stacks.
        const stack = i % 9, // Which stack,
          ring = stack ? 1.12 : 0, // one in the middle and eight around it.
          turn = stack * 0.785, // The angle of this stack.
          fresh = this.fill[side] - i < 3 && this.busy ? (this.fill[side] - i) / 3 : 1; // The newest coins are still falling.
        dummy.position.set( // Its place:
          pan.position.x + Math.cos(turn) * ring, // around the middle,
          pan.position.y + 0.36 + Math.floor(i / 9) * 0.17 + (1 - fresh) * 5, // on top of the others,
          pan.position.z + Math.sin(turn) * ring // near and far.
        );
        dummy.rotation.set((1 - fresh) * 3, 0, 0); // It turns while it falls.
        dummy.scale.setScalar(1); // Normal size.
        dummy.updateMatrix(); // Work the numbers out.
        this.coins.setMatrixAt(n++, dummy.matrix); // Hand them over.
      }
    });
    this.coins.count = n; // How many to draw.
    this.coins.instanceMatrix.needsUpdate = true; // Tell the graphics card.
  }
}

export const RACERS = [["static", 0x00846f], ["rolling", 0xd9601a], ["thompson", 0x8a3f7c]] as const; // The three routers and their colours, as in style.css.
export class Track { // The experiment: one bundle of notes is one payment that router lost.
  lost = [0, 0, 0]; // Lost payments of each router.
  private shown = [0, 0, 0]; // How many bundles we show now.
  private heaps: THREE.InstancedMesh[]; // The bundles of each router.
  constructor(scene: THREE.Scene) {
    this.heaps = RACERS.map(([, color], i) => { // One stand for each router.
      const g = new THREE.Group(), m = new Model(); // A round stone stand.
      m.tube(3.6, 0.22, COLOR.dark, 0, 0, 0, 3.5, 48).tube(3.3, 0.22, COLOR.wall, 0, 0.22, 0, 3.2, 48) // Two steps
        .box(3.5, 0.06, 3.5, COLOR.steel, 0, 0.44); // and a steel plate.
      m.add(new THREE.TorusGeometry(3.4, 0.06, 8, 56).rotateX(Math.PI / 2), COLOR.brass, 0, 0.44); // A brass ring.
      g.add(m.mesh()); // Make it one mesh.
      g.position.set((i - 1) * 9, 0, PLACE.track.z); // Side by side.
      scene.add(g); // Add it to the town.
      return heap( // Room for 100 bundles.
        g,
        // One bundle: five layers of notes,
        [0, 1, 2, 3, 4].reduce((b, k) => b.box(0.92, 0.165, 0.92, color, (k % 2) * 0.03 - 0.015, -0.46 + k * 0.187),
          new Model(false).box(0.88, 0.9, 0.88, COLOR.wall, 0, -0.46)
        )
          .box(0.26, 0.94, 0.95, COLOR.wall, 0, -0.47) // with a white band
          .box(0.97, 0.3, 0.3, COLOR.dark, 0, -0.15) // and a dark stamp.
        .shape(), PAINT, 100);
    });
  }
  update(dt: number) {
    this.heaps.forEach((m, i) => { // Each stand:
      this.shown[i] += clamp(this.lost[i] - this.shown[i], -dt * 90, dt * 26); // bundles come slowly and leave fast.
      const n = Math.max(0, Math.ceil(this.shown[i] - 0.01)); // A whole number.
      for (let k = 0; k < n; k++) { // 9 per floor.
        const drop = clamp(this.shown[i] - k, 0, 3) / 3; // The newest bundles are still falling.
        dummy.position.set((k % 3 - 1) * 1, // Its place in the pile:
          0.98 + Math.floor(k / 9) * 0.97 + (1 - drop) * 4, // on its floor, or still above it,
          (Math.floor(k / 3) % 3 - 1) * 1 // and in its row.
        );
        dummy.rotation.set(0, (1 - drop) * 2, 0); // It turns while it falls.
        dummy.scale.setScalar(1); // Normal size.
        dummy.updateMatrix(); // Work the numbers out.
        m.setMatrixAt(k, dummy.matrix); // Hand them over.
      }
      m.count = n; // How many to draw.
      m.instanceMatrix.needsUpdate = true; // Tell the graphics card.
    });
  }
  height(i: number) { return 1.6 + Math.ceil(this.shown[i] / 9) * 0.97; } // For the label.
}

export class Drone { // The recovery worker. It flies to payments whose result is unknown, looks at them through its lens, and asks the gateway.
  on = true; // Is the recovery worker running?
  at = PLACE.drone.clone(); // Where it is.
  private g = new THREE.Group(); // Everything that belongs to it.
  private blades: THREE.Mesh[] = []; // Its four rotors.
  private cone: THREE.Mesh; // The pink light below it.
  private skin = new THREE.MeshLambertMaterial({ vertexColors: true }); // Its paint.
  constructor(scene: THREE.Scene) {
    const pad = new Model().tube(1.9, 0.18, COLOR.shade, 0, 0, 0, 1.8, 40) // The round place where it lands,
      .tube(1.5, 0.04, COLOR.dark, 0, 0.18, 0, 1.5, 40) // with a dark middle
      .add(new THREE.TorusGeometry(1.2, 0.05, 6, 40).rotateX(Math.PI / 2), COLOR.act, 0, 0.23); // and a yellow ring.
    for (const x of [-0.4, 0.4]) pad.box(0.16, 0.03, 1.2, COLOR.act, x, 0.21); // The letter H:
    // The pad and its charger.
    pad.box(0.7, 0.03, 0.16, COLOR.act, 0, 0.21).box(0.6, 1.2, 0.5, COLOR.wall, 2.4, 0, -0.6) // its middle line. Then the charger
      .box(0.4, 0.3, 0.04, COLOR.dark, 2.4, 0.7, -0.33); // with a screen.
    const base = pad.mesh(); // Make it one mesh.
    base.position.set(PLACE.drone.x, 0, PLACE.drone.z); // Put it in its place.
    scene.add(base); // Add it to the town.
    // Body, battery and a stripe.
    const m = new Model(false).box(1.1, 0.34, 0.8, COLOR.wall, 0, -0.1).box(0.7, 0.16, 0.6, COLOR.dark, -0.05, 0.24) // These three boxes
      .box(0.3, 0.1, 0.82, COLOR.act, 0.3, 0.02); // are the whole body.
    for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { // The four corners:
      // Arms, motors and guards.
      m.rod([x * 0.4, 0.05, z * 0.3], [x * 1.05, 0.2, z * 1.05], 0.06, COLOR.dark) // the arm,
        .tube(0.13, 0.26, COLOR.steel, x * 1.05, 0.12, z * 1.05, 0.1, 12) // the motor,
        // and the ring around the rotor.
        .add(new THREE.TorusGeometry(0.72, 0.035, 6, 32).rotateX(Math.PI / 2), COLOR.dark, x * 1.05, 0.38, z * 1.05);
      const blade = new THREE.Mesh(new Model(false).box(1.28, 0.03, 0.13, COLOR.act, 0, 0).shape(), PAINT); // The rotor.
      blade.position.set(x * 1.05, 0.4, z * 1.05); // On top of the motor.
      this.blades.push(blade); // Keep it, because it turns.
      this.g.add(blade); // Add it.
    }
    // Landing legs.
    for (const z of [-0.45, 0.45]) // Left and right:
      m.rod([-0.3, -0.05, z * 0.7], [-0.4, -0.5, z], 0.035, COLOR.dark) // one in front,
        .rod([0.3, -0.05, z * 0.7], [0.4, -0.5, z], 0.035, COLOR.dark) // one behind,
        .rod([-0.6, -0.5, z], [0.6, -0.5, z], 0.04, COLOR.dark); // and the bar on the ground.
    // A magnifying glass.
    m.add(new THREE.TorusGeometry(0.46, 0.07, 8, 32).rotateX(Math.PI / 2), COLOR.brass, 0, -0.62) // The ring
      .rod([0.44, -0.62, 0], [1.1, -0.5, 0], 0.07, COLOR.brass); // and its handle.
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), glow(COLOR.doubt)); // The pink eye.
    eye.position.set(0.55, 0.02, 0); // In front.
    this.g.add(new THREE.Mesh(m.shape(), this.skin), eye); // Add both.
    this.cone = new THREE.Mesh( // A cone of light.
      new THREE.ConeGeometry(1.5, 3, 28, 1, true).translate(0, -1.5, 0), // Its tip is at the drone.
      new THREE.MeshBasicMaterial({ // It can be see-through.
        color: COLOR.doubt,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    this.g.add(this.cone); // It flies with the drone.
    scene.add(this.g); // Add it to the town.
  }
  update(dt: number, time: number, target: THREE.Vector3 | null) { // target = a payment to look at.
    const work = this.on && target, // Is there something to do?
      goal = work ? v(target.x, target.y + 3.4, target.z) : PLACE.drone.clone().add(v(0, 0.3, 0)); // Fly above the payment, or go home.
    this.at.lerp(goal, near(1.8, dt)); // Glide there.
    const far = this.at.distanceTo(goal), up = this.at.y > 1.2; // How far it still is, and whether it is in the air.
    this.g.position.copy(this.at); // Its place.
    if (up) this.g.position.y += Math.sin(time * 3) * 0.12; // It bobs a little.
    this.g.rotation.z = clamp((this.at.x - goal.x) * 0.05, -0.35, 0.35); // Leans into the flight.
    // The rotors turn while it flies. Neighbours turn in opposite directions.
    this.blades.forEach((b, i) => { b.rotation.y += dt * (up ? 34 : 0) * (i % 2 ? 1 : -1); });
    const beam = this.cone.material as THREE.MeshBasicMaterial; // The paint of the light.
    beam.opacity += ((work && far < 1.2 ? 0.3 + 0.12 * Math.sin(time * 9) : 0) - beam.opacity) * near(6, dt); // The question beam.
    this.skin.color.set(this.on ? 0xffffff : COLOR.dead); // Grey when it is switched off.
  }
}
