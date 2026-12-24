// WHAT: the short blocky people of the town: the payment itself (yellow hoodie, its card above its head), its copy, and the crowd.
// HOW: a box head, a box body, and straight arms and legs that swing from the hip. No knees: that gives the stiff toy walk.
// SAFE TO CHANGE: the clothes in CROWD, and the numbers in `swing`.
import * as THREE from "three"; // Three.js draws 3D pictures in the browser.
import { chance, COLOR, Model, PAINT } from "./kit"; // Small helpers and colours.
import { plastic, print } from "./parcels"; // The shape of a bank card, and what is printed on it.

const LEG = 0.72, BODY = 0.8, HEAD = 0.6, INK = 0x1c1f20, WHITE = 0xffffff; // Heights.
const SHAPE = { // One of each piece. White pieces get their colour per person.
  leg: (c = WHITE) => new Model(false).soft(0.42, LEG - 0.14, 0.41, c, 0, 0.14 - LEG), // A leg. It hangs down from the hip, so it can swing.
  shoe: () => new Model(false).soft(0.54, 0.22, 0.43, WHITE, 0.05, -LEG), // A shoe, a little wider than the leg.
  arm: (c = WHITE) => new Model(false).soft(0.4, BODY - 0.16, 0.38, c, 0, 0.32 - BODY), // An arm. It hangs down from the shoulder.
  hand: (c = WHITE) => new Model(false).soft(0.36, 0.24, 0.35, c, 0, 0.12 - BODY), // A hand at the end of the arm.
  body: (c = WHITE) => new Model(false).soft(0.44, BODY, 0.84, c, 0, LEG), // The body.
  head: (c = WHITE) => new Model(false).soft(0.62, HEAD, 0.66, c, 0, LEG + BODY, 0, 0.13), // The head, with rounder edges.
  hair: (c = WHITE) => new Model(false).soft(0.68, 0.24, 0.72, c, -0.02, LEG + BODY + HEAD - 0.12, 0, 0.08) // The hair: one piece on top,
    .soft(0.2, 0.36, 0.72, c, -0.28, LEG + BODY + 0.22, 0, 0.06), // and one at the back.
};
const HIP = LEG, SHOULDER = LEG + BODY - 0.1, WIDE = { leg: 0.21, arm: 0.63 }; // Where the limbs turn.

const faces: Record<string, THREE.Texture> = {}; // The two faces, drawn once and then kept.
function face(kind: "calm" | "huss") { // A printed face. Calm: two dots and a smile. Huss: clenched eyes and an open mouth.
  if (faces[kind]) return faces[kind]; // Already drawn.
  const c = document.createElement("canvas"); // A small drawing board.
  c.width = c.height = 128; // 128 x 128 pixels.
  const p = c.getContext("2d")!; // The pen.
  p.fillStyle = p.strokeStyle = "#16181a"; // Dark ink.
  p.lineCap = p.lineJoin = "round"; // Round ends.
  p.lineWidth = 6; // A thick line.
  if (kind === "calm") {
    for (const x of [44, 84]) { // Two eyes:
      p.beginPath(); // start a shape,
      p.ellipse(x, 50, 6.5, 10, 0, 0, 7); // a tall oval,
      p.fill(); // and fill it.
    }
    p.beginPath(); // The smile:
    p.arc(64, 62, 24, 0.55, Math.PI - 0.55); // a part of a circle,
    p.stroke(); // drawn as a line.
  } else {
    p.beginPath(); // Eyes pressed together, like > <.
    p.moveTo(28, 34); // The left one: from the top left,
    p.lineTo(52, 46); // to the middle,
    p.lineTo(28, 56); // and back to the bottom left.
    p.moveTo(100, 34); // The right one, mirrored.
    p.lineTo(76, 46);
    p.lineTo(100, 56);
    p.stroke(); // Draw both.
    p.beginPath(); // The open mouth.
    p.ellipse(64, 86, 25, 21, 0, 0, 7); // A big oval,
    p.fill(); // filled.
    p.fillStyle = "#fff"; // The teeth:
    p.fillRect(47, 69, 34, 8); // a white bar.
    p.fillStyle = "#d8453a"; // The tongue:
    p.beginPath(); // start a shape,
    p.ellipse(64, 98, 14, 7, 0, 0, 7); // a red oval,
    p.fill(); // filled.
  }
  faces[kind] = new THREE.CanvasTexture(c); // Make it a picture for 3D shapes.
  faces[kind].colorSpace = THREE.SRGBColorSpace; // Normal picture colours.
  faces[kind].anisotropy = 4; // Sharp from the side.
  return faces[kind];
}
const faceMesh = () => new THREE.PlaneGeometry(0.6, 0.56).rotateY(Math.PI / 2) // A flat square for the face,
  .translate(0.318, LEG + BODY + HEAD / 2, 0); // just in front of the head.
const swing = (step: number, run: number) => Math.sin(step * 2.7) * (0.35 + 0.65 * run) * Math.min(1, run * 4); // How far the limbs swing. Walking = 0.35, running = 1.

export class Kid { // The payment.
  group = new THREE.Group(); // Everything that belongs to this person.
  private body = new THREE.Group(); // The part that bobs up and down.
  private arms: THREE.Mesh[]; // Left and right.
  private legs: THREE.Mesh[]; // Left and right.
  private card = new THREE.Mesh(plastic(1.15), new THREE.MeshLambertMaterial()); // The bank card above the head.
  private look: THREE.MeshBasicMaterial; // The face it shows now.

  constructor(scene: THREE.Object3D, top: number = COLOR.act, skin = 0xe0a878) { // It looks along +x.
    const limb = (m: Model, y: number, z: number) => { // Makes one arm or leg that turns around its upper end.
      const mesh = m.mesh();
      mesh.position.set(0, y, z); // At the hip or the shoulder.
      this.body.add(mesh); // Fix it to the body.
      return mesh; // Keep it, so it can swing.
    };
    this.legs = [-1, 1].map((s) => limb(SHAPE.leg(0x26292b).join(SHAPE.shoe().shape()), HIP, s * WIDE.leg)); // -1 = one side, 1 = the other.
    this.arms = [-1, 1].map((s) => limb(SHAPE.arm(top).join(SHAPE.hand(skin).shape()), SHOULDER, s * WIDE.arm)); // The same for the arms.
    const m = SHAPE.body(top).join(SHAPE.head(skin).shape()), y = LEG + BODY; // Body and head together. y = where the neck is.
    m.soft(0.06, 0.24, 0.5, 0xd9a200, 0.21, LEG + 0.1).soft(0.26, 0.16, 0.62, top, -0.2, y - 0.08); // Pocket and hood.
    for (const s of [-1, 1]) m.rod([0.235, y - 0.06, s * 0.1], [0.235, y - 0.34, s * 0.12], 0.018, WHITE); // Strings.
    // Woolly hat.
    m.soft(0.72, 0.17, 0.76, 0xe5b000, 0, y + HEAD - 0.2, 0, 0.07)
      .add(
        new THREE.SphereGeometry(0.36, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.97, 0.86, 1.02), // Half a ball.
        top,
        0,
        y + HEAD - 0.05
      );
    this.look = new THREE.MeshBasicMaterial({ map: face("calm"), transparent: true }); // Start with the calm face.
    this.card.add(new THREE.Mesh(print(1.15), PAINT)); // Print the card.
    this.card.rotation.y = Math.PI / 2; // It looks the same way as the person.
    this.body.add(m.mesh(), new THREE.Mesh(faceMesh(), this.look), this.card); // Put the body together.
    const spot = new THREE.Mesh( // A dark spot on the ground.
      new THREE.CircleGeometry(0.66, 20).rotateX(-Math.PI / 2), // A flat circle,
      new THREE.MeshBasicMaterial({ color: 0x101312, transparent: true, opacity: 0.32, depthWrite: false }) // half see-through.
    );
    spot.position.y = 0.05; // Just above the floor.
    this.group.add(this.body, spot); // Both move together.
    this.group.traverse((o) => { o.castShadow = false; }); // It moves all the time, and the shadows are only drawn when a building moves. The dark spot is its shadow.
    scene.add(this.group); // Add the person to the town.
  }
  pose(at: THREE.Vector3, turn: number, run: number, step: number, { size = 1, huss = 0, beat = 0 } = {}) { // step = how far it has come. huss = 1: it pumps its fists. beat = which breath, 0 to 6.
    this.group.visible = size > 0.02; // Too small to see: do not draw it.
    this.group.position.copy(at); // Where it stands.
    this.group.rotation.y = turn; // Where it looks.
    this.group.scale.setScalar(Math.max(size, 0.001)); // Size zero would break the maths.
    const move = swing(step, run), hit = Math.exp(-(beat % 1) * 4) * huss, side = Math.floor(beat) % 2; // Each breath is one punch, left and right in turn.
    this.legs.forEach((l, i) => { l.rotation.z = move * (i ? 1 : -1); }); // The legs swing against each other.
    this.arms.forEach((a, i) => { // The arms swing against the legs,
      a.rotation.z = move * (i ? -1 : 1) * (1 - huss) + huss * (i === side ? 1.2 + 1.5 * hit : 1.1); // or punch during a huss.
    });
    this.body.position.y = Math.abs(Math.cos(step * 2.7)) * run * 0.12 - hit * 0.05; // A small bounce with every step.
    this.body.rotation.set(0, (side ? 1 : -1) * hit * 0.16, -hit * 0.14); // The body turns into the punch.
    this.card.position.set(0, LEG + BODY + HEAD + 0.72, 0); // The card floats above the head.
    const kind = huss > 0.5 ? "huss" : "calm"; // Which face?
    if (this.look.map !== face(kind)) { // Only when it changes:
      this.look.map = face(kind); // show the other picture,
      this.look.needsUpdate = true; // and tell the graphics card.
    }
  }
  // The card's colour shows the state of the payment.
  paint(color: THREE.Color) { (this.card.material as THREE.MeshLambertMaterial).color.copy(color); }
}

// ---------- The crowd ----------
const TOPS = [0xe8453c, 0x2fae5b, 0xff8a24, 0xffffff, 0x8f5bd0, 0xf27fb0, 0x35a7c9, 0xffd23e, 0x7a4b2e], // Colours of the shirts,
  SKINS = [0xe9b98c, 0xc98d5e, 0x8d5a3a, 0xf1cfa5], // the skin,
  LEGS = [0x2b2f33, 0x5c4632, 0x2f6b45, 0x7c8288], // the trousers,
  HAIR = [0x4a2c1a, 0x1d1b1a, 0xd9a441, 0xe8453c, 0xffd23e, 0x7a4b2e]; // and the hair.
type Path = { a: [number, number]; b: [number, number]; speed: number; start: number }; // A walk from a to b and back.
export class Crowd { // Many people, drawn in a few goes. They are decoration, not payments.
  private parts: Record<string, THREE.InstancedMesh> = {}; // One entry per body part. Each one is drawn for all people together.
  private d = new THREE.Object3D(); // A helper for place and turn.
  private m = new THREE.Matrix4(); // A helper for the arms and legs.
  constructor(scene: THREE.Object3D, private paths: Path[]) {
    const n = paths.length, // How many people.
      // Adds one kind of body part.
      add = (name: string, shape: THREE.BufferGeometry, count: number, colors?: number[], material: THREE.Material = PAINT) => {
      const mesh = this.parts[name] = new THREE.InstancedMesh(shape, material, count); // One mesh for everybody.
      mesh.frustumCulled = false; // Always draw it.
      if (colors) // Everyone gets their own colour.
        for (let i = 0; i < count; i++)
          mesh.setColorAt(
            i,
            // Left and right get the same colour, because they share a number.
            new THREE.Color(colors[Math.floor(chance((count > n ? i >> 1 : i) * 3 + colors.length) * colors.length)])
          );
      scene.add(mesh); // Add it.
    };
    add("leg", SHAPE.leg().shape(), n * 2, LEGS); // Two legs each,
    add("shoe", SHAPE.shoe().shape(), n * 2); // two shoes,
    add("arm", SHAPE.arm().shape(), n * 2, TOPS); // two arms,
    add("hand", SHAPE.hand().shape(), n * 2, SKINS); // two hands,
    add("body", SHAPE.body().shape(), n, TOPS); // one body,
    add("head", SHAPE.head().shape(), n, SKINS); // one head,
    add("hair", SHAPE.hair().shape(), n, HAIR); // one head of hair,
    add("face", faceMesh(), n, undefined, new THREE.MeshBasicMaterial({ map: face("calm"), transparent: true })); // one smile,
    add("spot", new THREE.CircleGeometry(0.6, 14).rotateX(-Math.PI / 2) // and one dark spot below.
      .translate(
        0,
        0.03,
        0
      ), n, undefined, new THREE.MeshBasicMaterial({
        color: 0x101312,
        transparent: true,
        opacity: 0.28,
        depthWrite: false
      }));
  }
  update(time: number, cheer: number, still: boolean) { // cheer = 1: everybody pumps their fists.
    const { d, m } = this; // Short names.
    this.paths.forEach(({ a, b, speed, start }, i) => { // Each person:
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]), // the length of the walk,
        way = ((still ? 0 : time * speed) + start * long * 2) % (long * 2), // how far they are on the way there and back,
        back = way > long, // whether they are coming back,
        t = (back ? 2 * long - way : way) / long; // and where they are between a and b, from 0 to 1.
      const move = still ? 0 : swing(way, 0.45), // How far the limbs swing.
        beat = time * 3 + i * 0.37, // Everybody has their own rhythm.
        hop = still ? 0 : Math.abs(Math.sin(beat * Math.PI / 2)) * 0.35 * cheer; // They jump when they cheer.
      d.position.set( // Their place:
        a[0] + (b[0] - a[0]) * t, // left and right,
        0.12 + hop + (still ? 0 : Math.abs(Math.cos(way * 2.7)) * 0.05), // up, with a small bounce,
        a[1] + (b[1] - a[1]) * t // near and far.
      );
      d.rotation.set(0, Math.atan2(-(b[1] - a[1]), b[0] - a[0]) + (back ? Math.PI : 0), 0); // They look where they walk.
      d.updateMatrix(); // Work the numbers out.
      const whole = d.matrix.clone(); // Keep them, because the limbs build on them.
      for (const name of ["body", "head", "hair", "face", "spot"]) this.parts[name].setMatrixAt(i, whole); // Everything that does not swing.
      for (const s of [0, 1]) { // Left and right.
        const side = s ? 1 : -1,
          put = (names: string[], y: number, z: number, turn: number) => { // Places one limb.
            d.position.set(0, y, z); // At the hip or the shoulder,
            d.rotation.set(0, 0, turn); // turned by the swing.
            d.updateMatrix(); // Work the numbers out.
            m.multiplyMatrices(whole, d.matrix); // The person's place and the limb's swing together.
            for (const name of names) this.parts[name].setMatrixAt(i * 2 + s, m); // For example the leg and its shoe.
          };
        put(["leg", "shoe"], HIP, side * WIDE.leg, move * side); // The legs.
        put( // The arms:
          ["arm", "hand"],
          SHOULDER,
          side * WIDE.arm,
          -move * side * (1 - cheer) + cheer * (2 + Math.sin(beat * Math.PI + s * Math.PI) * 0.8) // swinging, or up in the air.
        );
      }
    });
    for (const part of Object.values(this.parts)) part.instanceMatrix.needsUpdate = true; // Tell the graphics card.
  }
}
export const still = (m: Model, x: number, z: number, turn = 0, top: number = COLOR.dark) => { // Somebody who stands still, for a finished model.
  const one = new Model(false).join(SHAPE.body(top).shape()) // Body,
    .join(SHAPE.head(SKINS[Math.floor(chance(x + z) * 4)]).shape()) // head,
    .join(SHAPE.hair(HAIR[Math.floor(chance(x) * 6)]).shape()); // and hair.
  for (const s of [-1, 1]) // Both sides:
    one.join(SHAPE.leg(0x2b2f33).join(SHAPE.shoe().shape()).shape().translate(0, HIP, s * WIDE.leg)) // a leg with its shoe,
      .join(SHAPE.arm(top).join(SHAPE.hand(0xe0a878).shape()).shape().translate(0, SHOULDER, s * WIDE.arm)) // an arm with its hand,
      .soft(0.02, 0.13, 0.07, INK, 0.31, LEG + BODY + 0.26, s * 0.13); // and an eye.
  m.join(one.shape().rotateY(turn).translate(x, 0, z)); // Turn the person, put them in place, and add them to the other model.
};
export const hero = (scene: THREE.Object3D) => new Kid(scene); // One payment of ₹499.
