// WHAT: the map, the colours and the small helpers of the 3D town.
// WHY: every other file in this folder needs the same places and shapes, so they live here once.
// SAFE TO CHANGE: COLOR. If you move a place in PLACE, the roads and the camera follow it.
import * as THREE from "three"; // Three.js draws 3D pictures in the browser.
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js"; // A box with soft edges, from the extras of Three.js.
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"; // Joins many shapes into one.

export const COLOR = { // Colours are written as hex numbers: two digits each for red, green and blue.
  field: 0xcfeaf7, floor: 0xcbbfae, // The horizon, and the tiles of the yards.
  wall: 0xf1f2ee, shade: 0xc5cac6, steel: 0x7d8583, dark: 0x3b4344, deck: 0x6d7378, dead: 0x4b4d4b, // Limestone, metal, the surface of a road, and a burnt building.
  pine: 0x2f8a5b, rust: 0xe2622c, wood: 0xb98a55, act: 0xffc400, brass: 0xc7963c, leaf: 0x3fae45, glass: 0x9fb4b4, lamp: 0xffe3a3, // Paint, wood, yellow, brass trim, plants, glass, and light behind a window.
  move: 0xcf9c60, wait: 0xffc400, paid: 0x17a67f, bad: 0xdd3a2a, doubt: 0xc9379a, good: 0x35d39a, // What the card colours mean, and the "all fine" light.
};
// The paint of each gateway.
export const HUE: Record<string, number> = {
  alpha: 0x2fa866, // Each line is one gateway and its colour.
  bravo: 0xf0722a,
  cosmos: 0xf6f1e4,
  delta: 0xffc62e,
  echo: 0x2aa7a0
};

export const GATEWAYS = ["alpha", "bravo", "cosmos", "delta", "echo"]; // Order from back to front.
export const GAP = 7.4; // Distance between two gateways.
// The z place of a gateway's row. Alpha is far away, echo is close.
export const laneZ = (name: string) => (Math.max(0, GATEWAYS.indexOf(name)) - 2) * GAP;
export const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z); // A short way to write a point: x = right, y = up, z = towards you.

export const BELT_Y = 0.62; // Height of a card above the road.
export const PLACE = {
  shop: v(-23, BELT_Y, 0), gate: v(-16, BELT_Y, 0), hub: v(-9, BELT_Y, 0), // The way in.
  vault: v(26, BELT_Y, 0), scale: v(27, 0, 14), // Where paid money ends.
  kafka: v(-11, 0, 15.5), redis: v(-9, 0, -8), drone: v(-1.5, 0.5, 17), // Helpers.
  track: v(0, 0, 46), // The experiment pads, across the street.
};
export const door = (g: string) => v(4.6, BELT_Y, laneZ(g)); // Front of a gateway.
export const chute = (g: string) => v(4.2, BELT_Y, laneZ(g) + 2.9); // Where a failed payment leaves.
export const above = (g: string) => v(7.5, 9.4, laneZ(g)); // Where a payment with an unknown result floats.

export const SLOTS = 36; // Places on one waiting shelf: 6 wide, 2 deep, 3 high.
export const slot = (g: string, i: number) =>
  // % is the rest of a division. It turns the number 0 to 35 into a column, a depth and a level.
  v(12.6 + Math.floor(i / 6) % 2 * 1.25, 0.78 + Math.floor(i / 12) * 1.15, laneZ(g) - 2.45 + (i % 6) * 0.98);

const lanes = new Map<string, THREE.CubicBezierCurve3>(); // The road from the router to each gateway.
export function lane(g: string) {
  if (!lanes.has(g)) { // Make each road only once.
    const end = door(g), start = v(PLACE.hub.x + 1.6, BELT_Y, laneZ(g) * 0.09); // From the router's edge to the door of the gateway.
    // A Bezier curve is pulled by two extra points in the middle, so it bends softly.
    lanes.set(g, new THREE.CubicBezierCurve3(start, v(-1, BELT_Y, start.z), v(-3.5, BELT_Y, end.z), end));
  }
  return lanes.get(g)!; // The ! tells TypeScript that it is surely there.
}

// ---------- Movement ----------
export const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x)); // Never below low, never above high.
export const ease = (t: number) => t * t * (3 - 2 * t); // Slow start, slow end.
export const near = (speed: number, dt: number) => 1 - Math.exp(-speed * dt); // How far to glide towards a goal in this frame, at any frame rate.
// A repeatable "random" number, so the same building always breaks the same way.
export const chance = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453; // sine gives a wild number,
  return x - Math.floor(x); // and the part after the dot is always between 0 and 1.
};

// ---------- Shapes ----------
export class Model { // Collects many coloured shapes into one mesh, so a detailed building costs one draw.
  private parts: THREE.BufferGeometry[] = []; // The shapes so far.
  constructor(private grounded = true) {} // false = it does not stand on the floor, so its lower half is not darker.

  // x, y, z = where. rx, ry, rz = turned around which axis.
  add(shape: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = shape.index ? shape.toNonIndexed() : shape.clone(), c = new THREE.Color(color); // Work on a copy, so the original stays clean.
    g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z); // Turn it, then put it in its place.
    const p = g.getAttribute("position"), out = new Float32Array(p.count * 3); // One colour for every corner of the shape.
    // Darker near the floor, like a real corner.
    for (let i = 0; i < p.count; i++) {
      const k = this.grounded ? 0.74 + 0.26 * clamp(p.getY(i) / 1.4) : 1; // The factor grows with the height.
      out.set([c.r * k, c.g * k, c.b * k], i * 3); // Red, green and blue of this corner.
    }
    g.setAttribute("color", new THREE.BufferAttribute(out, 3)); // Hand the colours to the graphics card.
    g.deleteAttribute("uv"); // Picture coordinates are not needed here.
    this.parts.push(g); // Remember the part.
    return this; // Returning itself allows box().tube().box() in one line.
  }
  // Stands on y.
  box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, ry = 0) {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z, 0, ry); // A box is placed by its middle, so lift it by half its height.
  }
  // A box with round edges, like a plastic toy.
  soft(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, r = 0.05) {
    return this.add(new RoundedBoxGeometry(w, h, d, 2, r), color, x, y + h / 2, z); // The same with round edges.
  }
  // Stands on y.
  tube(r: number, h: number, color: number, x = 0, y = 0, z = 0, top = r, sides = 20) {
    // A cylinder. top = the radius at the top, so it can also become a cone.
    return this.add(new THREE.CylinderGeometry(top, r, h, sides), color, x, y + h / 2, z);
  }
  rod(a: number[], b: number[], r: number, color: number) { // A round bar between two points.
    const from = v(a[0], a[1], a[2]), to = v(b[0], b[1], b[2]); // The two ends.
    return this.add(new THREE.TubeGeometry(new THREE.LineCurve3(from, to), 1, r, 6), color); // A thin tube along a straight line.
  }
  pipe(points: number[][], r: number, color: number) { // A bent tube through many points.
    return this.add( // Add it like every other shape.
      new THREE.TubeGeometry(
        // A Catmull-Rom curve runs softly through all its points.
        new THREE.CatmullRomCurve3(points.map(([x, y, z]) => v(x, y, z)), false, "catmullrom", 0.15),
        points.length * 6, // More points need more pieces.
        r,
        8
      ),
      color
    );
  }

  // Adds a finished model.
  join(ready: THREE.BufferGeometry) {
    this.parts.push(ready); // It is ready, so just keep it.
    return this; // For the next call.
  }
  shape() { return mergeGeometries(this.parts)!; } // All parts as one shape.
  mesh(material: THREE.Material = PAINT) { // A mesh = a shape plus a material. This can be drawn.
    const m = new THREE.Mesh(this.shape(), material);
    m.castShadow = m.receiveShadow = true; // It throws a shadow and shows the shadows of others.
    return m;
  }
}
export const PAINT = new THREE.MeshLambertMaterial({ vertexColors: true }); // One material for all solid shapes.
export const THIN = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); // For plates without thickness.
export const glow = (color: number) => new THREE.MeshBasicMaterial({ color }); // Lamps: never in shadow.

let arrows: THREE.CanvasTexture | null = null;
function arrowPicture() { // The moving arrows on a road, drawn once.
  if (arrows) return arrows; // Already drawn.
  const c = document.createElement("canvas"); // A canvas is a small drawing board in memory.
  c.width = c.height = 64; // 64 x 64 pixels.
  const p = c.getContext("2d")!; // The pen.
  p.strokeStyle = "#fff"; // White. The colour is changed later.
  p.lineWidth = 7; // A thick line.
  p.lineCap = p.lineJoin = "round"; // Round ends.
  p.beginPath(); // Draw one arrow head:
  p.moveTo(24, 14); // start at the top left,
  p.lineTo(40, 32); // go to the tip,
  p.lineTo(24, 50); // and to the bottom left.
  p.stroke(); // Ink it.
  arrows = new THREE.CanvasTexture(c); // Make it a picture that 3D shapes can wear.
  arrows.wrapS = THREE.RepeatWrapping; // Repeat it along the road.
  arrows.anisotropy = 4; // Sharp, even when seen from the side.
  return arrows;
}

export class Belt { // A road that payments use. Its arrows show that payments can move.
  group = new THREE.Group(); // Everything that belongs to this road.
  speed = 0; // Now.
  goal = 0; // Wanted. 0 stops the arrows.
  private map: THREE.Texture; // The arrow picture of this road.
  private marks: THREE.MeshBasicMaterial; // The paint with that picture.
  private tint = new THREE.Color(0xffffff); // Reused for mixing colours.

  constructor(curve: THREE.Curve<THREE.Vector3>, width = 2.4) {
    const length = curve.getLength(), n = Math.max(2, Math.ceil(length * 1.5)); // How long it is, and into how many pieces we cut it.
    this.map = arrowPicture().clone(); // A copy, because every road moves its arrows by itself.
    // See-through, except for the arrows.
    this.marks = new THREE.MeshBasicMaterial({ map: this.map, transparent: true, opacity: 0.85, depthWrite: false });
    // Pavements. They lie lower than the road, so roads can meet.
    this.group.add(
      this.strip(curve, n, width + 1.5, 0.05, new THREE.MeshLambertMaterial({ color: 0xd5d3cc }), length)
    );
    this.group.add(this.strip(curve, n, width, 0.08, new THREE.MeshLambertMaterial({ color: COLOR.deck }), length)); // The road.
    this.group.add(this.strip(curve, n, 1.05, 0.11, this.marks, length)); // The arrows.
  }

  // One flat ribbon along the curve.
  private strip(curve: THREE.Curve<THREE.Vector3>, n: number, width: number, y: number, material: THREE.Material, length: number) {
    // Corner points, picture coordinates, the order of the triangles, and the sideways direction.
    const at: number[] = [], uv: number[] = [], order: number[] = [], side = v(0, 0, 0);
    for (let i = 0; i <= n; i++) { // Walk along the curve.
      const p = curve.getPointAt(i / n), t = curve.getTangentAt(i / n); // The point, and the direction there.
      side.set(-t.z, 0, t.x).normalize().multiplyScalar(width / 2); // Points to the right of the way.
      at.push(p.x - side.x, y, p.z - side.z, p.x + side.x, y, p.z + side.z); // One corner on the left and one on the right.
      uv.push((i / n) * length / 1.9, 0, (i / n) * length / 1.9, 1); // Tells which part of the picture belongs here.
      if (i < n) order.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); // Two triangles make one piece.
    }
    const g = new THREE.BufferGeometry(); // An empty shape.
    g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); // The corners: three numbers each.
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); // The picture coordinates: two numbers each.
    g.setIndex(order); // Which corners form a triangle.
    g.computeVertexNormals(); // Lets light fall on it the right way.
    material.side = THREE.DoubleSide; // Seen from both sides, so the winding does not matter.
    const mesh = new THREE.Mesh(g, material); // Shape plus material.
    mesh.receiveShadow = true; // Shadows fall on it.
    return mesh;
  }

  update(dt: number, stopped: boolean) { // dt = seconds since the last picture.
    this.speed += (this.goal - this.speed) * near(3, dt); // Glide towards the wanted speed.
    this.map.offset.x = (this.map.offset.x - this.speed * dt) % 1; // Moving the picture looks like moving arrows.
    this.marks.color.lerp(this.tint.set(stopped ? COLOR.bad : 0xffffff), near(5, dt)); // Red arrows: closed.
  }
}

// ---------- Sparks and smoke ----------
// Its place, its direction, its age and lifetime, its size, and whether it is smoke.
type Bit = { at: THREE.Vector3; go: THREE.Vector3; age: number; life: number; size: number; smoke: boolean };

export class Bits { // Flying pieces. They only exist while something breaks or is repaired.
  private bits: Bit[] = []; // All pieces that fly now.
  private sparks: THREE.InstancedMesh; // InstancedMesh draws many equal things in one go.
  private smoke: THREE.InstancedMesh; // The same for the smoke.
  private dummy = new THREE.Object3D(); // A helper that turns place, turn and size into numbers for the graphics card.

  constructor(scene: THREE.Scene) {
    this.sparks = new THREE.InstancedMesh( // At most 220 sparks at once.
      new THREE.BoxGeometry(1, 1, 1), // Small cubes
      new THREE.MeshBasicMaterial({ color: 0xffb020 }), // in yellow.
      220
    );
    this.smoke = new THREE.InstancedMesh( // At most 90 clouds at once.
      new THREE.IcosahedronGeometry(1, 1), // Balls with few corners
      new THREE.MeshLambertMaterial({ color: 0x6f7270 }), // in grey.
      90
    );
    for (const m of [this.sparks, this.smoke]) { // For both of them:
      m.frustumCulled = false; // always draw, even if the middle is outside the picture.
      m.count = 0; // Nothing flies yet.
      scene.add(m); // Add it to the scene.
    }
  }

  burst(at: THREE.Vector3, sparks: number, smoke: number, force = 1) { // Throws pieces into the air.
    for (let i = 0; i < sparks + smoke; i++) { // One after the other.
      const cloud = i >= sparks, // First all sparks, then the smoke.
        a = Math.random() * Math.PI * 2, // Any direction, all around.
        out = Math.random() * (cloud ? 2.4 : 7) * force; // How fast it flies outwards.
      this.bits.push({ // Add the piece.
        at: at.clone() // It starts near the given place.
          .add(v(Math.cos(a) * 1.2, Math.random() * 3, Math.sin(a) * 1.2)),
        go: v(Math.cos(a) * out, (cloud ? 1.2 : 5) * (0.4 + Math.random()) * force, Math.sin(a) * out), // Sparks jump higher than smoke.
        age: 0, life: cloud // Smoke lives longer.
          ? 1.6 + Math.random() * 1.6
          : 0.6 + Math.random() * 0.9,
        size: cloud // Smoke is bigger.
            ? 0.6 + Math.random() * 0.9
            : 0.1 + Math.random() * 0.13,
        smoke: cloud,
      });
    }
  }

  update(dt: number) { // Moves all pieces.
    let s = 0, c = 0; // How many of each we have drawn.
    this.bits = this.bits.filter((b) => (b.age += dt) < b.life); // Get older. Old pieces are removed.
    for (const b of this.bits) { // Every piece that is left:
      const t = b.age / b.life; // How much of its life is over, from 0 to 1.
      if (b.smoke) b.go.multiplyScalar(1 - near(1.2, dt)); else b.go.y -= 14 * dt; // Smoke slows down, sparks fall.
      b.at.addScaledVector(b.go, dt); // Move on.
      // Bounce on the floor.
      if (b.at.y < 0.1) {
        b.at.y = 0.1; // Not below the floor,
        b.go.y *= -0.35; // and back up, but weaker.
      }
      this.dummy.position.copy(b.at); // Its place,
      this.dummy.rotation.set(b.age * 6, b.age * 5, 0); // its turn,
      // and its size. Sparks shrink. Smoke grows, then shrinks.
      this.dummy.scale.setScalar(b.size * (b.smoke ? Math.sin(Math.PI * Math.sqrt(t)) : 1 - t));
      this.dummy.updateMatrix(); // Work the numbers out.
      if (b.smoke && c < 90) this.smoke.setMatrixAt(c++, this.dummy.matrix); // Hand them to the right list.
      if (!b.smoke && s < 220) this.sparks.setMatrixAt(s++, this.dummy.matrix);
    }
    this.sparks.count = s; // Draw only as many as we need.
    this.smoke.count = c;
    this.sparks.instanceMatrix.needsUpdate = this.smoke.instanceMatrix.needsUpdate = true; // Tell the graphics card that something changed.
  }
}
