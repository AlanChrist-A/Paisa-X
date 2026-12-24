// WHAT: the bank cards that travel through the town. One card is one payment, and each move is one saved step from the database.
// HOW: `legs` turns a saved step into a path. The live feed, and the replay of one payment, both use it.
// CAREFUL: never add a card that has no payment behind it.
import * as THREE from "three";
import { rupees, type Move } from "../api";
import { above, BELT_Y, chute, clamp, COLOR, door, ease, lane, Model, near, PAINT, PLACE, slot, SLOTS, v } from "./kit";
import { FREE } from "./tower";

export type Leg = { path: THREE.Vector3[] | THREE.Curve<THREE.Vector3>; time: number; color: number; say: string; gone?: boolean; curve?: THREE.Curve<THREE.Vector3> };
type Step = { gateway: string; attempt_no: number; from_state?: string | null; to_state: string };

export function legs(s: Step, from: THREE.Vector3, place: number | null): Leg[] { // The way of one saved step.
  const g = s.gateway, belt = lane(g), c = COLOR;
  switch (s.to_state) {
    case "INITIATED": return [
      ...(s.attempt_no === 1 ? [{ path: [PLACE.shop, PLACE.gate], time: 0.8, color: c.move, say: "The shop sends the payment" }, { path: [PLACE.gate, PLACE.hub], time: 0.8, color: c.move, say: "Saved in the database before anything else happens" }] : [{ path: [from, PLACE.hub], time: 0.5, color: c.move, say: "Back at the router for another try" }]),
      { path: belt, time: 1.5, color: c.move, say: `Try ${s.attempt_no}: the router picked ${g}` },
    ];
    case "AWAITING_CUSTOMER": { const at = place === null ? v(13, 0.75, door(g).z) : slot(g, place); return [{ path: [from, v(7.5, BELT_Y, door(g).z), v(11, 1.2, at.z), at], time: 1.1, color: c.wait, say: `${g} asked the customer. Waiting for the answer`, gone: place === null }]; }
    case "UNKNOWN": return [{ path: [from, v(from.x, 5, from.z), above(g)], time: 1.1, color: c.doubt, say: `No clear reply from ${g}. The money may have moved, so nobody retries` }];
    case "SUCCEEDED": return [
      { path: [from, v(from.x + 1, from.y + 1.6, from.z), v(17.8, BELT_Y, from.z)], time: 0.8, color: c.paid, say: `${g} confirmed: the money was taken` },
      { path: [v(17.8, BELT_Y, from.z), v(17.8, BELT_Y, 0), PLACE.vault], time: 1.9, color: c.paid, say: "Paid", gone: true },
    ];
    case "FAILED_SAFE": return s.from_state === "INITIATED"
      ? [{ path: [from, v(1, 4.2, from.z * 0.6), PLACE.hub], time: 1.3, color: c.bad, say: `${g} refused. No money moved, so another try is safe` }]
      : [{ path: [from, v(5, 4.5, from.z), chute(g), v(chute(g).x, -0.9, chute(g).z)], time: 1.6, color: c.bad, say: "Cancelled. No money moved", gone: true }];
    case "DECLINED": return [{ path: [from, v(6, Math.max(4, from.y), from.z), chute(g), v(chute(g).x, -0.9, chute(g).z)], time: 1.6, color: c.bad, say: "The customer or the bank refused. No money moved", gone: true }];
    case "REVERSED": return [{ path: [PLACE.vault, v(8, 17, 0), v(-14, 9, 0), PLACE.shop], time: 2.8, color: c.paid, say: "The extra charge flies back to the customer", gone: true }];
    default: return [];
  }
}

export function along(leg: Leg, t: number, out: THREE.Vector3) { // Where on the path, from 0 to 1.
  if (!Array.isArray(leg.path)) return leg.path.getPointAt(clamp(t), out);
  if (leg.path.length === 2) return out.lerpVectors(leg.path[0], leg.path[1], t);
  leg.curve ??= new THREE.CatmullRomCurve3(leg.path, false, "catmullrom", 0.3); // Made once, then reused.
  return leg.curve.getPoint(t, out);
}
export const endOf = (leg: Leg) => (Array.isArray(leg.path) ? leg.path[leg.path.length - 1] : leg.path.getPointAt(1));

export type Parcel = { id: string; amount: number; method: string; gateway: string; at: THREE.Vector3; seen: THREE.Vector3; color: THREE.Color; size: number; todo: Leg[]; t: number; say: string; place: number | null; rest: number; gone: boolean; state: string };

const LEAN = -0.7; // Cards lean back, so they can be read from above.
export function plastic(k = 1) { // The card itself, in one colour. k = size.
  const w = 0.55, h = 0.35, r = 0.08, s = new THREE.Shape();
  s.moveTo(-w + r, -h).lineTo(w - r, -h).absarc(w - r, -h + r, r, -Math.PI / 2, 0).lineTo(w, h - r).absarc(w - r, h - r, r, 0, Math.PI / 2).lineTo(-w + r, h).absarc(-w + r, h - r, r, Math.PI / 2, Math.PI).lineTo(-w, -h + r).absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5);
  return new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false, curveSegments: 4 }).translate(0, 0, -0.025).rotateX(LEAN).scale(k, k, k);
}
export function print(k = 1) { // Chip, number, name, two circles, and the magnetic stripe on the back.
  const m = new Model(false), ink = 0x23292a, flat = (w: number, h: number, color: number, x: number, y: number, z = 0.028) => m.add(new THREE.BoxGeometry(w, h, 0.012), color, x, y, z);
  flat(0.19, 0.15, COLOR.brass, -0.34, 0.1); flat(0.19, 0.012, ink, -0.34, 0.1, 0.031); flat(0.012, 0.15, ink, -0.34, 0.1, 0.031);
  for (let i = 0; i < 4; i++) flat(0.17, 0.045, ink, -0.35 + i * 0.22, -0.08);
  flat(0.32, 0.03, ink, -0.275, -0.22);
  for (const [x, color] of [[0.32, COLOR.wall], [0.42, ink]]) m.add(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 16).rotateX(Math.PI / 2), color, x, -0.22, x === 0.32 ? 0.028 : 0.031);
  flat(1.08, 0.14, ink, 0, 0.17, -0.028);
  return m.shape().rotateX(LEAN).scale(k, k, k);
}

const MOST = 420; // Most cards drawn at once.

export class Parcels {
  all = new Map<string, Parcel>(); // Payment ID -> parcel.
  dim = 0; // 1 = fade the crowd, so one card stands out.
  onStart: (p: Parcel) => void = () => {}; // A new payment entered.
  onRoute: (gateway: string) => void = () => {}; // The router sent a payment to this gateway.
  onPaid: () => void = () => {}; // A card reached the vault.
  private seen = new Set<number>(); // Steps already shown. The server repeats the newest ones on purpose.
  private racks = new Map<string, (string | null)[]>();
  private boxes: THREE.InstancedMesh;
  private bands: THREE.InstancedMesh;
  private spots: THREE.InstancedMesh; // Soft dark spots under the cards: cheaper than real shadows.
  private drawn: string[] = []; // Which payment each drawn card is, for clicks.
  private dummy = new THREE.Object3D();
  private tint = new THREE.Color();
  private time = 0;

  constructor(scene: THREE.Scene) {
    this.boxes = new THREE.InstancedMesh(plastic(), new THREE.MeshLambertMaterial(), MOST);
    this.bands = new THREE.InstancedMesh(print(), PAINT, MOST); // What is printed on them.
    this.spots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.55, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x101312, transparent: true, opacity: 0.28, depthWrite: false }), MOST);
    for (const m of [this.boxes, this.bands, this.spots]) { m.frustumCulled = false; m.count = 0; scene.add(m); }
    this.boxes.setColorAt(0, this.tint.set(COLOR.move)); // Creates the colour list.
  }

  show(yes: boolean) { for (const m of [this.boxes, this.bands, this.spots]) m.visible = yes; }
  pick(ray: THREE.Raycaster): string | null { // The payment under the pointer.
    this.boxes.boundingSphere = null; // The cards moved, so measure again.
    const hit = ray.intersectObject(this.boxes)[0];
    const id = hit?.instanceId === undefined ? null : this.drawn[hit.instanceId];
    return id?.startsWith("copy") ? null : id;
  }

  private base = 0; // Steps up to here happened before the page opened.
  clear(base: number) { this.all.clear(); this.racks.clear(); this.seen.clear(); this.base = base; }

  copies(n: number) { // A repeated request is not a payment: it reaches the database, is refused, and vanishes.
    const { shop, gate } = PLACE;
    for (let i = 0; i < n; i++) {
      const id = `copy-${this.time}-${i}`, out: Leg[] = [{ path: [shop, gate], time: 0.9 + i * 0.7, color: COLOR.move, say: "" }, { path: [gate, v(-18, 5, 3 + i * 2), v(-20, -0.8, 5 + i * 2)], time: 1.1, color: COLOR.bad, say: "", gone: true }];
      this.all.set(id, { id, amount: 0, method: "", gateway: "", at: shop.clone(), seen: shop.clone(), color: new THREE.Color(COLOR.move), size: 0, todo: out, t: 0, say: "", place: null, rest: 0, gone: false, state: "COPY" });
    }
  }

  private rack(g: string) { if (!this.racks.has(g)) this.racks.set(g, FREE()); return this.racks.get(g)!; }
  private leave(p: Parcel) { if (p.place !== null) this.rack(p.gateway)[p.place] = null; p.place = null; } // Frees its place on the shelf.

  feed(moves: Move[], already: boolean) { // `already`: these payments were waiting before the page opened, so place them at once.
    for (const m of moves) {
      if (this.seen.has(m.id) || (!already && m.id <= this.base)) continue;
      this.seen.add(m.id);
      let p = this.all.get(m.payment);
      if (!p) {
        const start = m.to_state === "INITIATED" && m.attempt_no === 1 ? PLACE.shop : m.to_state === "INITIATED" ? PLACE.hub : door(m.gateway);
        p = { id: m.payment, amount: m.amount_paise, method: m.method, gateway: m.gateway, at: start.clone(), seen: start.clone(), color: new THREE.Color(COLOR.move), size: 0, todo: [], t: 0, say: "", place: null, rest: 0, gone: false, state: "" };
        this.all.set(p.id, p);
        if (m.to_state === "INITIATED" && !already) this.onStart(p);
      }
      this.leave(p);
      p.gateway = m.gateway; p.state = m.to_state; p.gone = false; p.rest = 0;
      if (m.to_state === "AWAITING_CUSTOMER") { // Take a free place on the shelf. A full shelf means it waits unseen.
        const free = this.rack(m.gateway).indexOf(null);
        if (free >= 0 && free < SLOTS) { p.place = free; this.rack(m.gateway)[free] = p.id; }
      }
      const from = p.todo.length ? endOf(p.todo[p.todo.length - 1]) : p.at.clone();
      const way = legs(m, from, p.place);
      if (already) { const last = way[way.length - 1]; if (last) { p.at.copy(endOf(last)); p.color.set(last.color); p.say = last.say; p.size = last.gone ? 0 : 1; p.gone = !!last.gone; } }
      else p.todo.push(...way);
    }
    if (this.seen.size > 6000) this.seen = new Set([...this.seen].slice(-2000)); // Forget old ones.
  }

  update(dt: number, star: string | null) { // star = the payment the camera follows.
    this.time += dt;
    let n = 0;
    for (const p of this.all.values()) {
      p.seen.copy(p.at);
      const leg = p.todo[0];
      if (leg) {
        if (!p.t) { p.say = leg.say; if (leg.path === lane(p.gateway)) this.onRoute(p.gateway); }
        p.t += (dt / leg.time) * (1 + Math.max(0, p.todo.length - 3) * 0.5); // Hurry when many steps are waiting.
        along(leg, ease(clamp(p.t)), p.at);
        p.color.lerp(this.tint.set(leg.color), near(5, dt));
        p.size += (1 - p.size) * near(8, dt);
        if (p.t >= 1) { p.todo.shift(); p.t = 0; p.gone = !!leg.gone && !p.todo.length; if (p.gone && p.state === "SUCCEEDED") this.onPaid(); }
      } else {
        p.rest += dt;
        if (p.gone || (p.state === "FAILED_SAFE" && p.rest > 4)) p.size -= p.size * near(9, dt); // Leaves.
        if (p.size < 0.03 && p.rest > (p.place === null && p.state === "AWAITING_CUSTOMER" ? 1e9 : 5)) { this.leave(p); this.all.delete(p.id); continue; }
      }
      if (n >= MOST || p.size < 0.02) continue;
      const d = this.dummy, chosen = p.id === star, float = p.state === "UNKNOWN" && !leg ? Math.sin(this.time * 2.4 + p.amount) * 0.35 : 0; // An unknown result hangs in the air.
      d.position.set(p.at.x, p.at.y + float, p.at.z);
      if (float) { d.position.x += Math.cos(p.amount) * 1.6; d.position.z += Math.sin(p.amount) * 1.6; } // Several unknown ones spread out.
      p.seen.copy(d.position); // Where it is drawn: the camera and the ring use this.
      d.rotation.set(0, float ? this.time + p.amount : 0, 0);
      d.scale.setScalar(p.size * (chosen ? 1.35 : 1));
      d.updateMatrix();
      this.drawn[n] = p.id;
      this.boxes.setMatrixAt(n, d.matrix); this.bands.setMatrixAt(n, d.matrix);
      this.boxes.setColorAt(n, chosen ? p.color : this.tint.copy(p.color).lerp(FLOOR, this.dim * 0.35));
      d.position.y = p.at.y < 1.4 && p.place === null ? 0.13 : -1; // Only cards on a road get a spot.
      d.updateMatrix();
      this.spots.setMatrixAt(n++, d.matrix);
    }
    for (const m of [this.boxes, this.bands, this.spots]) { m.count = n; m.instanceMatrix.needsUpdate = true; }
    this.boxes.instanceColor!.needsUpdate = true;
  }
}

const FLOOR = new THREE.Color(COLOR.floor);
export const title = (p: { amount: number; method: string }) => `${rupees(p.amount)} by ${p.method}`;
