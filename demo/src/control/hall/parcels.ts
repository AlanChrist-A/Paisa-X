// WHAT: the bank cards that travel through the town. One card is one payment, and each move is one saved step from the database.
// HOW: `legs` turns a saved step into a path. The live feed, and the replay of one payment, both use it.
// CAREFUL: never add a card that has no payment behind it.
import * as THREE from "three"; // Three.js draws 3D pictures in the browser.
import { rupees, type Move } from "../api"; // Money as text, and the shape of a saved step.
// The map and the small helpers.
import { above, BELT_Y, chute, clamp, COLOR, door, ease, lane, Model, near, PAINT, PLACE, slot, SLOTS, v } from "./kit";
import { FREE } from "./tower"; // An empty shelf.

export type Leg = { // One piece of a card's way.
  path: THREE.Vector3[] | THREE.Curve<THREE.Vector3>; // The points it passes, or a ready curve.
  time: number; // Seconds.
  color: number; // The colour it gets on the way.
  say: string; // The sentence for the box at the top.
  gone?: boolean; // true = the card disappears at the end.
  curve?: THREE.Curve<THREE.Vector3> // The curve made from the points.
};
type Step = { gateway: string; attempt_no: number; from_state?: string | null; to_state: string }; // The part of a saved step that we need here.

export function legs(s: Step, from: THREE.Vector3, place: number | null): Leg[] { // The way of one saved step.
  const g = s.gateway, belt = lane(g), c = COLOR; // Short names.
  switch (s.to_state) { // What happened?
    case "INITIATED": return [ // A gateway is about to be called.
      ...(s.attempt_no === 1 // The first try begins in the shop.
        ? [
          { path: [PLACE.shop, PLACE.gate], time: 0.8, color: c.move, say: "The shop sends the payment" }, // From the shop to the database,
          {
            path: [PLACE.gate, PLACE.hub], // and from there to the router.
            time: 0.8,
            color: c.move,
            say: "Saved in the database before anything else happens"
          }
        ]
        : [{ path: [from, PLACE.hub], time: 0.5, color: c.move, say: "Back at the router for another try" }]),
      { path: belt, time: 1.5, color: c.move, say: `Try ${s.attempt_no}: the router picked ${g}` }, // Then the road to the chosen gateway.
    ];
    case "AWAITING_CUSTOMER": { // The gateway asks the customer.
      const at = place === null ? v(13, 0.75, door(g).z) : slot(g, place); // Its place on the shelf. No place left = just behind the building.
      return [ // Through the building to the shelf.
        {
          path: [from, v(7.5, BELT_Y, door(g).z), v(11, 1.2, at.z), at], // In at the door, out at the back.
          time: 1.1,
          color: c.wait,
          say: `${g} asked the customer. Waiting for the answer`,
          gone: place === null // Without a place it waits unseen.
        }
      ];
    }
    case "UNKNOWN": // No clear answer.
      return [
        {
          path: [from, v(from.x, 5, from.z), above(g)], // Up into the air above the bank.
          time: 1.1,
          color: c.doubt,
          say: `No clear reply from ${g}. The money may have moved, so nobody retries`
        }
      ];
    case "SUCCEEDED": return [ // The money was taken.
      {
        path: [from, v(from.x + 1, from.y + 1.6, from.z), v(17.8, BELT_Y, from.z)], // Out at the back of the bank,
        time: 0.8,
        color: c.paid,
        say: `${g} confirmed: the money was taken`
      },
      {
        path: [v(17.8, BELT_Y, from.z), v(17.8, BELT_Y, 0), PLACE.vault], // and down the road to the vault.
        time: 1.9,
        color: c.paid,
        say: "Paid",
        gone: true
      },
    ];
    case "FAILED_SAFE": return s.from_state === "INITIATED" // It failed, and no money moved. Was it before the customer was asked?
      ? [
        {
          path: [from, v(1, 4.2, from.z * 0.6), PLACE.hub], // Yes: back to the router for another try.
          time: 1.3,
          color: c.bad,
          say: `${g} refused. No money moved, so another try is safe`
        }
      ]
      : [
        {
          path: [from, v(5, 4.5, from.z), chute(g), v(chute(g).x, -0.9, chute(g).z)], // No: down the red hole.
          time: 1.6,
          color: c.bad,
          say: "Cancelled. No money moved",
          gone: true
        }
      ];
    case "DECLINED": // The customer said no.
      return [
        {
          path: [from, v(6, Math.max(4, from.y), from.z), chute(g), v(chute(g).x, -0.9, chute(g).z)], // Down the red hole.
          time: 1.6,
          color: c.bad,
          say: "The customer or the bank refused. No money moved",
          gone: true
        }
      ];
    case "REVERSED": // The refund.
      return [
        {
          path: [PLACE.vault, v(8, 17, 0), v(-14, 9, 0), PLACE.shop], // A high arc over the whole town.
          time: 2.8,
          color: c.paid,
          say: "The extra charge flies back to the customer",
          gone: true
        }
      ];
    default: return []; // Anything else has no way.
  }
}

export function along(leg: Leg, t: number, out: THREE.Vector3) { // Where on the path, from 0 to 1.
  if (!Array.isArray(leg.path)) return leg.path.getPointAt(clamp(t), out); // A ready curve.
  if (leg.path.length === 2) return out.lerpVectors(leg.path[0], leg.path[1], t); // Two points: a straight line.
  leg.curve ??= new THREE.CatmullRomCurve3(leg.path, false, "catmullrom", 0.3); // Made once, then reused.
  return leg.curve.getPoint(t, out); // The place on the curve.
}
export const endOf = (leg: Leg) => (Array.isArray(leg.path) ? leg.path[leg.path.length - 1] : leg.path.getPointAt(1)); // The last point of a way.

export type Parcel = { // One card in the scene.
  id: string; // The payment's number.
  amount: number; // In paise.
  method: string; // How the customer pays.
  gateway: string; // Where it is now, or was last.
  at: THREE.Vector3; // Its place on the way.
  seen: THREE.Vector3; // The place where it is drawn.
  color: THREE.Color; // Its colour now.
  size: number; // 0 = invisible, 1 = normal.
  todo: Leg[]; // The pieces of the way that are still to come.
  t: number; // How much of the first piece is done.
  say: string; // What the box at the top says.
  place: number | null; // Its place on the shelf. null = none.
  rest: number; // How long it has been standing still.
  gone: boolean; // It is leaving.
  state: string // The last saved state.
};

const LEAN = -0.7; // Cards lean back, so they can be read from above.
export function plastic(k = 1) { // The card itself, in one colour. k = size.
  const w = 0.55, h = 0.35, r = 0.08, s = new THREE.Shape(); // Half the width, half the height, and the round corner.
  // Draw the outline: straight edges and four round corners.
  s.moveTo(-w + r, -h).lineTo(w - r, -h).absarc(w - r, -h + r, r, -Math.PI / 2, 0).lineTo(w, h - r)
    .absarc(w - r, h - r, r, 0, Math.PI / 2)
    .lineTo(-w + r, h)
    .absarc(-w + r, h - r, r, Math.PI / 2, Math.PI)
    .lineTo(-w, -h + r)
    .absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5);
  return new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false, curveSegments: 4 }).translate(0, 0, -0.025) // Make it a little thick,
    .rotateX(LEAN) // lean it back,
    .scale(k, k, k); // and scale it.
}
export function print(k = 1) { // Chip, number, name, two circles, and the magnetic stripe on the back.
  const m = new Model(false), // Everything that is printed.
    ink = 0x23292a,
    flat = (w: number, h: number, color: number, x: number, y: number, z = 0.028) => // One thin plate on the card.
      m.add(new THREE.BoxGeometry(w, h, 0.012), color, x, y, z);
  flat(0.19, 0.15, COLOR.brass, -0.34, 0.1); // The gold chip,
  flat(0.19, 0.012, ink, -0.34, 0.1, 0.031); // with a line across
  flat(0.012, 0.15, ink, -0.34, 0.1, 0.031); // and a line down.
  for (let i = 0; i < 4; i++) flat(0.17, 0.045, ink, -0.35 + i * 0.22, -0.08); // Four groups of numbers.
  flat(0.32, 0.03, ink, -0.275, -0.22); // The name.
  for (const [x, color] of [[0.32, COLOR.wall], [0.42, ink]]) // Two circles, like a card company's logo.
    m.add(
      new THREE.CylinderGeometry(0.075, 0.075, 0.012, 16).rotateX(Math.PI / 2), // One circle.
      color,
      x,
      -0.22,
      x === 0.32 ? 0.028 : 0.031 // One lies slightly above the other.
    );
  flat(1.08, 0.14, ink, 0, 0.17, -0.028); // The dark stripe on the back.
  return m.shape().rotateX(LEAN).scale(k, k, k); // The same lean and size as the card.
}

const MOST = 420; // Most cards drawn at once.

export class Parcels { // All cards of the scene.
  all = new Map<string, Parcel>(); // Payment ID -> parcel.
  dim = 0; // 1 = fade the crowd, so one card stands out.
  onStart: (p: Parcel) => void = () => {}; // A new payment entered.
  onRoute: (gateway: string) => void = () => {}; // The router sent a payment to this gateway.
  onPaid: () => void = () => {}; // A card reached the vault.
  private seen = new Set<number>(); // Steps already shown. The server repeats the newest ones on purpose.
  private racks = new Map<string, (string | null)[]>(); // Who stands where on each gateway's shelf.
  private boxes: THREE.InstancedMesh; // The plastic of all cards.
  private bands: THREE.InstancedMesh;
  private spots: THREE.InstancedMesh; // Soft dark spots under the cards: cheaper than real shadows.
  private drawn: string[] = []; // Which payment each drawn card is, for clicks.
  private dummy = new THREE.Object3D(); // A helper for place, turn and size.
  private tint = new THREE.Color(); // Reused for mixing colours.
  private time = 0; // Its own clock.

  constructor(scene: THREE.Scene) {
    this.boxes = new THREE.InstancedMesh(plastic(), new THREE.MeshLambertMaterial(), MOST); // All cards in one mesh.
    this.bands = new THREE.InstancedMesh(print(), PAINT, MOST); // What is printed on them.
    this.spots = new THREE.InstancedMesh( // The dark spots.
      new THREE.CircleGeometry(0.55, 16).rotateX(-Math.PI / 2), // A flat circle,
      new THREE.MeshBasicMaterial({ color: 0x101312, transparent: true, opacity: 0.28, depthWrite: false }), // half see-through.
      MOST
    );
    for (const m of [this.boxes, this.bands, this.spots]) { // For all three:
      m.frustumCulled = false; // always draw them.
      m.count = 0; // None at the start.
      scene.add(m); // Add them.
    }
    this.boxes.setColorAt(0, this.tint.set(COLOR.move)); // Creates the colour list.
  }

  show(yes: boolean) { for (const m of [this.boxes, this.bands, this.spots]) m.visible = yes; } // Hides or shows all cards.
  pick(ray: THREE.Raycaster): string | null { // The payment under the pointer.
    this.boxes.boundingSphere = null; // The cards moved, so measure again.
    const hit = ray.intersectObject(this.boxes)[0]; // The first card the ray hits.
    const id = hit?.instanceId === undefined ? null : this.drawn[hit.instanceId]; // Which payment is it?
    return id?.startsWith("copy") ? null : id; // A copy is not a payment, so it has no story.
  }

  private base = 0; // Steps up to here happened before the page opened.
  clear(base: number) { // Start again with an empty town.
    this.all.clear(); // No cards,
    this.racks.clear(); // empty shelves,
    this.seen.clear(); // no steps.
    this.base = base; // Remember where we begin.
  }

  copies(n: number) { // A repeated request is not a payment: it reaches the database, is refused, and vanishes.
    const { shop, gate } = PLACE; // The two places we need.
    for (let i = 0; i < n; i++) { // One card for each repeated request.
      const id = `copy-${this.time}-${i}`, // A name that no payment can have.
        out: Leg[] = [ // Its short way:
          { path: [shop, gate], time: 0.9 + i * 0.7, color: COLOR.move, say: "" }, // one after the other to the database,
          {
            path: [gate, v(-18, 5, 3 + i * 2), v(-20, -0.8, 5 + i * 2)], // where it bounces off.
            time: 1.1,
            color: COLOR.bad,
            say: "",
            gone: true
          }
        ];
      this.all.set( // Add it.
        id,
        {
          id,
          amount: 0,
          method: "",
          gateway: "",
          at: shop.clone(), // It starts in the shop.
          seen: shop.clone(),
          color: new THREE.Color(COLOR.move),
          size: 0,
          todo: out, // The way from above.
          t: 0,
          say: "",
          place: null,
          rest: 0,
          gone: false,
          state: "COPY" // Marks it as a copy.
        }
      );
    }
  }

  private rack(g: string) { // The shelf of one gateway.
    if (!this.racks.has(g)) this.racks.set(g, FREE()); // The first time: an empty one.
    return this.racks.get(g)!; // The ! tells TypeScript that it is surely there.
  }
  // Frees its place on the shelf.
  private leave(p: Parcel) {
    if (p.place !== null) this.rack(p.gateway)[p.place] = null; // Another card can have it now.
    p.place = null; // It has no place any more.
  }

  feed(moves: Move[], already: boolean) { // `already`: these payments were waiting before the page opened, so place them at once.
    for (const m of moves) { // One step after the other.
      if (this.seen.has(m.id) || (!already && m.id <= this.base)) continue; // We know this step, or it is too old.
      this.seen.add(m.id); // Remember it.
      let p = this.all.get(m.payment); // Do we have a card for this payment?
      if (!p) { // No: make one.
        const start = m.to_state === "INITIATED" && m.attempt_no === 1 // Where it first appears:
          ? PLACE.shop // a new payment in the shop,
          : m.to_state === "INITIATED" ? PLACE.hub : door(m.gateway); // a second try at the router, and anything else at its gateway.
        p = { // The new card.
          id: m.payment,
          amount: m.amount_paise,
          method: m.method,
          gateway: m.gateway,
          at: start.clone(),
          seen: start.clone(),
          color: new THREE.Color(COLOR.move),
          size: 0, // It grows from nothing.
          todo: [],
          t: 0,
          say: "",
          place: null,
          rest: 0,
          gone: false,
          state: ""
        };
        this.all.set(p.id, p); // Keep it.
        if (m.to_state === "INITIATED" && !already) this.onStart(p); // Tell the scene.
      }
      this.leave(p); // It moves on, so its shelf place is free.
      p.gateway = m.gateway; // The gateway of this step.
      p.state = m.to_state; // The new state.
      p.gone = false; // It is here to stay.
      p.rest = 0; // It moves again.
      if (m.to_state === "AWAITING_CUSTOMER") { // Take a free place on the shelf. A full shelf means it waits unseen.
        const free = this.rack(m.gateway).indexOf(null); // The first free place.
        if (free >= 0 && free < SLOTS) { // Is there one?
          p.place = free; // Take it,
          this.rack(m.gateway)[free] = p.id; // and write the name on it.
        }
      }
      const from = p.todo.length ? endOf(p.todo[p.todo.length - 1]) : p.at.clone(); // Start where the last way ends.
      const way = legs(m, from, p.place); // The way for this step.
      if (already) { // No show for old steps:
        const last = way[way.length - 1]; // just look at the end of the way.
        if (last) {
          p.at.copy(endOf(last)); // Put it there,
          p.color.set(last.color); // in the right colour,
          p.say = last.say; // with the right words.
          p.size = last.gone ? 0 : 1; // Cards that would have left stay invisible.
          p.gone = !!last.gone; // And they will be removed.
        }
      }
      else p.todo.push(...way); // Add the way behind the others.
    }
    if (this.seen.size > 6000) this.seen = new Set([...this.seen].slice(-2000)); // Forget old ones.
  }

  update(dt: number, star: string | null) { // star = the payment the camera follows.
    this.time += dt; // Its clock goes on.
    let n = 0; // How many cards we have drawn.
    for (const p of this.all.values()) { // Every card:
      p.seen.copy(p.at); // where it is.
      const leg = p.todo[0]; // The piece of its way.
      if (leg) { // It is moving.
        if (!p.t) { // A new piece begins:
          p.say = leg.say; // new words,
          if (leg.path === lane(p.gateway)) this.onRoute(p.gateway); // and maybe the router's arrow turns.
        }
        p.t += (dt / leg.time) * (1 + Math.max(0, p.todo.length - 3) * 0.5); // Hurry when many steps are waiting.
        along(leg, ease(clamp(p.t)), p.at); // The place now.
        p.color.lerp(this.tint.set(leg.color), near(5, dt)); // Glide to the new colour.
        p.size += (1 - p.size) * near(8, dt); // Grow to full size.
        if (p.t >= 1) { // This piece is done:
          p.todo.shift(); // go to the next one,
          p.t = 0; // from its start.
          p.gone = !!leg.gone && !p.todo.length; // Was that the end?
          if (p.gone && p.state === "SUCCEEDED") this.onPaid(); // The vault gets a gold bar.
        }
      } else {
        p.rest += dt; // It is standing still.
        if (p.gone || (p.state === "FAILED_SAFE" && p.rest > 4)) p.size -= p.size * near(9, dt); // Leaves.
        // It is invisible and nobody needs it any more. 1e9 = never.
        if (p.size < 0.03 && p.rest > (p.place === null && p.state === "AWAITING_CUSTOMER" ? 1e9 : 5)) {
          this.leave(p); // Free its place.
          this.all.delete(p.id); // Forget it.
          continue; // Go on with the next card.
        }
      }
      if (n >= MOST || p.size < 0.02) continue; // Too many, or too small to see.
      // An unknown result hangs in the air.
      const d = this.dummy, // The helper,
        chosen = p.id === star, // whether the camera follows this one,
        float = p.state === "UNKNOWN" && !leg ? Math.sin(this.time * 2.4 + p.amount) * 0.35 : 0; // and how it bobs in the air.
      d.position.set(p.at.x, p.at.y + float, p.at.z); // Its place.
      // Several unknown ones spread out.
      if (float) {
        d.position.x += Math.cos(p.amount) * 1.6; // Around the middle,
        d.position.z += Math.sin(p.amount) * 1.6; // in every direction.
      }
      p.seen.copy(d.position); // Where it is drawn: the camera and the ring use this.
      d.rotation.set(0, float ? this.time + p.amount : 0, 0); // It turns slowly while it hangs there.
      d.scale.setScalar(p.size * (chosen ? 1.35 : 1)); // The chosen one is bigger.
      d.updateMatrix(); // Work the numbers out.
      this.drawn[n] = p.id; // Remember who this is.
      this.boxes.setMatrixAt(n, d.matrix); // The plastic,
      this.bands.setMatrixAt(n, d.matrix); // the print,
      // and the colour. The others may fade a little.
      this.boxes.setColorAt(n, chosen ? p.color : this.tint.copy(p.color).lerp(FLOOR, this.dim * 0.35));
      d.position.y = p.at.y < 1.4 && p.place === null ? 0.13 : -1; // Only cards on a road get a spot.
      d.updateMatrix(); // Work the numbers out again.
      this.spots.setMatrixAt(n++, d.matrix); // The dark spot.
    }
    for (const m of [this.boxes, this.bands, this.spots]) { // For all three:
      m.count = n; // how many to draw,
      m.instanceMatrix.needsUpdate = true; // and tell the graphics card.
    }
    this.boxes.instanceColor!.needsUpdate = true; // The colours changed too.
  }
}

const FLOOR = new THREE.Color(COLOR.floor); // Faded cards take a bit of this colour.
export const title = (p: { amount: number; method: string }) => `${rupees(p.amount)} by ${p.method}`; // For the box at the top.
