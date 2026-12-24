// WHAT: the "In this town" film: where the camera, the kid and the light are at every moment.
// HOW: `film(t)` gets a time in seconds and answers with one picture. The same time always gives the same picture, so scrolling works forwards and backwards.
//      The times come from story.json, so the pictures always match the voice (demo/story/voice.py makes both).
// SAFE TO CHANGE: the camera positions in SHOTS and the walks in WALKS.
import * as THREE from "three";
import story from "../story.json";
import { clamp, COLOR, ease, lane, laneZ, PLACE, v } from "./kit";

export const LENGTH = story.length; // Seconds.
export const HERO = "bravo"; // The gateway in the story.
const from = (chapter: number, line = 0) => story.chapters[chapter].lines[line].start, to = (chapter: number, line: number) => story.chapters[chapter].lines[line].end;

export const SAVED = to(1, 3), PICKED = from(2, 3), CHARGED = to(3, 0), QUIET = from(3, 2) - 0.25, YES = to(6, 0), JUMP = to(6, 2) + 0.1, PAID = from(7) - 0.35; // The moments that matter.

// ---------- The kid ----------
const Z = laneZ(HERO), BED = 0.1, HUB = 0.36; // Its bank, and the heights of a road and of the router's floor.
type Walk = { from: number; to: number; way: THREE.Curve<THREE.Vector3>; face: number; hop?: boolean }; // face = where it looks after the walk.
const way = (...points: number[][]) => points.length === 2 ? new THREE.LineCurve3(v(points[0][0], points[0][1], points[0][2]), v(points[1][0], points[1][1], points[1][2])) : new THREE.CatmullRomCurve3(points.map(([x, y, z]) => v(x, y, z)), false, "catmullrom", 0.3);
const toBank = new THREE.CatmullRomCurve3([v(PLACE.hub.x, HUB, 0), v(-7, HUB, -0.3), ...[0.2, 0.4, 0.65, 0.85, 0.94].map((t) => lane(HERO).getPointAt(t).setY(BED))]);
const ROAD = 24.6, HOME = -57; // The street with houses on both sides, where the film opens.
const WALKS: Walk[] = [
  { from: -1, to: from(0, 3) - 0.3, way: way([HOME - 13, 0.02, ROAD], [HOME, 0.02, ROAD]), face: 0 },
  { from: from(1) - 0.28, to: to(1, 1) - 0.2, way: way([-20.2, BED, -1.2], [-20.4, BED, 0.8], [-20.8, 0, 2.6]), face: -1.4 },
  { from: from(1, 2) - 0.1, to: from(1, 3) + 0.6, way: way([-20.8, 0, 2.6], [-19.8, BED, 0.4], [-18.1, BED, 0]), face: -1.3 },
  { from: from(2, 0) - 0.2, to: from(2, 0) + 1.6, way: way([-18.1, BED, 0], [-12, BED, 0], [-10.6, HUB, 0], [PLACE.hub.x, HUB, 0]), face: -2.2 },
  { from: from(2, 4) - 0.1, to: from(3, 0) + 0.3, way: toBank, face: Math.PI + 0.35 },
  { from: JUMP, to: JUMP + 1.25, way: way([3.95, BED, Z], [6.5, 10.5, Z], [12, 12, Z], [17.8, BED, Z]), face: -Math.PI / 2, hop: true },
  { from: JUMP + 1.25, to: PAID, way: way([17.8, BED, Z], [17.8, BED, -1.6], [19.4, BED, 0], [24.4, BED, 0]), face: 0 },
  { from: from(7, 0), to: from(7, 1) + 0.6, way: way([24.4, BED, 0], [22.5, 0, 3], [21.4, 0, 8.6]), face: -1.9 },
  { from: to(7, 3) - 0.2, to: from(8, 0) + 0.5, way: way([21.4, 0, 8.6], [17, 0, 19.4], [10.4, 0, 19]), face: -1.9 },
];
const turnTo = (a: number, b: number, t: number) => { const d = ((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; return a + d * t; }; // The short way around.
const heading = (d: THREE.Vector3) => Math.atan2(-d.z, d.x);

function kid(t: number, at: THREE.Vector3) { // Writes the place into `at`.
  const i = WALKS.findLastIndex((w) => w.from <= t), w = WALKS[Math.max(0, i)], before = i > 0 ? WALKS[i - 1].face : -2.2;
  if (i < 0) { w.way.getPointAt(0, at); return { turn: before, run: 0, step: 0 }; }
  const part = clamp((t - w.from) / (w.to - w.from)), go = w.hop ? part : ease(part), long = w.way.getLength();
  w.hop ? w.way.getPoint(go, at) : w.way.getPointAt(go, at);
  const dir = part < 1 ? heading(w.way.getTangentAt(clamp(go, 0.001, 0.999))) : w.face;
  const turn = part < 1 ? turnTo(before, dir, clamp((t - w.from) / 0.25)) : turnTo(heading(w.way.getTangentAt(0.999)), w.face, clamp((t - w.to) / 0.35));
  return { turn, run: part < 1 ? clamp(Math.min(t - w.from, w.to - t) / 0.32) : 0, step: go * long };
}

// ---------- The copy: what a careless town would do ----------
const TWICE = from(1, 4), AGAIN = from(4, 1), WRONG = lane("cosmos");
function copy(t: number, at: THREE.Vector3) { // A second kid. It never becomes a payment.
  if (t > TWICE && t < from(1, 6)) { // Click Pay twice: it runs to the arch, bounces off and is gone.
    const part = clamp((t - TWICE) / (to(1, 4) - TWICE)), back = clamp((t - to(1, 4)) / 0.7);
    at.set(-22.6 + 2.7 * ease(part) - back * 3.2, BED + Math.sin(Math.PI * back) * 2.6 - (back > 0.8 ? (back - 0.8) * 2.7 : 0), back * 2.2);
    return { size: Math.min(clamp((t - TWICE) / 0.15), 1 - clamp((back - 0.75) / 0.25)), turn: -back * 5, run: 1 - clamp(back * 5), step: part * 4 };
  }
  if (t > AGAIN && t < from(5)) { // Sent again, to a second bank.
    const part = clamp((t - AGAIN) / (to(4, 2) - AGAIN));
    WRONG.getPointAt(ease(part), at).setY(BED);
    return { size: Math.min(clamp((t - AGAIN) / 0.2), clamp((from(5) - t) / 0.3)), turn: heading(WRONG.getTangentAt(ease(part))), run: part < 1 ? 1 : 0, step: part * 14 };
  }
  return { size: 0, turn: 0, run: 0, step: 0 };
}

// ---------- The camera ----------
type Shot = { t: number; eye: (k: THREE.Vector3, t: number) => THREE.Vector3; look: (k: THREE.Vector3, t: number) => THREE.Vector3; near?: boolean; blend?: number; sign?: string; tag?: boolean };
const slide = (t: number, a: number, b: number) => ease(clamp((t - a) / (b - a))), mix = (a: THREE.Vector3, b: THREE.Vector3, t: number) => a.clone().lerp(b, t);
const by = (k: THREE.Vector3, x: number, y: number, z: number) => v(k.x + x, k.y + y, k.z + z);
const SHOTS: Shot[] = [ // Each shot starts at `t` and the camera glides into it. near = close to someone, so narrow screens step back less.
  { t: 0, eye: (_, t) => mix(v(HOME + 11.5, 10, ROAD - 1), v(HOME + 9, 4.6, ROAD - 0.6), slide(t, 0, from(0, 3))), look: (_, t) => mix(v(HOME - 12, 1, ROAD), v(HOME - 5, 1.6, ROAD), slide(t, 0, from(0, 3))) }, // Down the street.
  { t: from(0, 3) - 0.35, eye: (k, t) => by(k, 5 - 0.9 * slide(t, from(0, 3), to(0, 3)), 1.3, 1.1), look: (k) => by(k, 0, 1.55, 0), near: true, blend: 0.6 }, // Huss, huss, huss: under the lamp.
  { t: from(1) - 0.3, eye: () => v(-18.2, 2.5, 10), look: (k) => by(k, 0, 1.7, 0), near: true, tag: true, blend: 0.01 }, // "I am a payment." A cut, in the dark.
  { t: from(1, 2), eye: (_, t) => v(-22 + 3 * slide(t, from(1, 2), from(2)), 4, 12), look: () => v(-16.6, 2, -1.5), sign: "gate" }, // Written down.
  { t: from(2) - 0.4, eye: (_, t) => { const a = 2.05 - 1.1 * slide(t, from(2) - 0.4, from(2, 4)); return v(-9 + Math.cos(a) * 13, 3.4, Math.sin(a) * 13); }, look: () => v(-8.4, 2.4, -0.6), sign: "hub" }, // Round the router.
  { t: from(2, 4) - 0.3, eye: (k, t) => by(k, 4.4 - 2.2 * slide(t, from(2, 4) + 0.6, from(3)), 1.5, 2.8 - 4.6 * slide(t, from(2, 4), from(3) - 0.6)), look: (k) => by(k, 0, 1.6, 0), near: true }, // The run, seen from the front.
  { t: from(3) - 0.1, eye: (_, t) => mix(v(-4.6, 2.2, -3.4), v(-3, 2, -4.4), slide(t, from(3), QUIET)), look: () => v(4.6, 2.4, Z), near: true, sign: HERO }, // The bank takes the money.
  { t: QUIET, eye: (_, t) => mix(v(-3.4, 2.4, -3.6), v(-4.2, 6.2, -4.6), slide(t, QUIET, from(4))), look: () => v(5, 2, Z), blend: 0.6, near: true }, // Nothing. The camera leaves it alone.
  { t: from(4), eye: (_, t) => mix(v(-19, 15, 13), v(-16, 13, 13), slide(t, from(4), from(5))), look: () => v(1, 0.5, -3.5) }, // The careless town.
  { t: from(5) - 0.1, eye: (_, t) => mix(v(-3, 1.6, -1.4), v(-2.4, 1.3, -3), slide(t, from(5), from(6))), look: () => v(4.6, 3.3, Z), near: true, sign: "drone" }, // Somebody goes to ask.
  { t: from(6) - 0.1, eye: () => v(-1.6, 2.6, -4.2), look: () => v(4.3, 2.3, Z), near: true, tag: true }, // Yes.
  { t: JUMP - 0.45, eye: (k) => by(k, 3, 11, 13), look: (k) => by(k, 0.5, 1, 0), near: true, blend: 0.6, tag: true }, // Over the bank and into the vault.
  { t: from(7) + 0.1, eye: (_, t) => mix(v(9.5, 6.6, 25), v(12, 5.6, 24.5), slide(t, from(7), from(8))), look: () => v(26, 3.7, 13.4), sign: "pans" }, // The money check.
  { t: from(8) - 0.2, eye: (k) => by(k, -0.7, 1.9, 3.4), look: (k) => by(k, 0, 1.6, 0), near: true }, // "So go on."
  { t: from(8, 3), eye: (_, t) => { const a = 2.25 + 0.3 * slide(t, from(8, 3), LENGTH); return v(3 + Math.cos(a) * 45, 33, 2 + Math.sin(a) * 45); }, look: () => v(3, 1, 1), blend: 3 }, // The whole town.
];

export type Frame = {
  eye: THREE.Vector3; look: THREE.Vector3; shift: number; lift: number; // Camera. shift = room for text on the left. lift = room for text at the bottom.
  kid: { at: THREE.Vector3; turn: number; run: number; step: number }; copy: { at: THREE.Vector3; turn: number; run: number; step: number; size: number };
  huss: number; beat: number; // Breathing hard: 0 or 1, and which breath.
  color: THREE.Color; night: number; beam: number; snapped: boolean; asked: boolean; cheer: number; shot: Shot; count: boolean; weighed: boolean;
};
const C = { move: new THREE.Color(COLOR.move), wait: new THREE.Color(COLOR.wait), doubt: new THREE.Color(COLOR.doubt), paid: new THREE.Color(COLOR.paid) };

export function film(t: number, aspect: number): Frame { // aspect = width / height of the window.
  const at = v(0, 0, 0), k = kid(t, at), other = v(0, 0, 0), c = copy(t, other), i = Math.max(0, SHOTS.findLastIndex((s) => s.t <= t));
  const calm = at.clone(); // What the camera follows: the kid, without its small steps up and down.
  const place = (s: Shot) => { const look = s.look(calm, t), far = clamp(1.5 / aspect, 1, s.near ? 1.45 : 2.1); return { look, eye: s.eye(calm, t).sub(look).multiplyScalar(far).add(look) }; }; // Narrow windows need more distance.
  const now = place(SHOTS[i]);
  if (i) { // Glide out of the shot before.
    const part = clamp((t - SHOTS[i].t) / (SHOTS[i].blend ?? 1.1)), soft = part * part * part * (part * (6 * part - 15) + 10), old = place(SHOTS[i - 1]);
    if (soft < 1) { now.eye.lerpVectors(old.eye, now.eye, soft); now.look.lerpVectors(old.look, now.look, soft); }
  }
  const breath = [[0, 3], [2, 4], [6, 3], [8, 6]].map(([c, l]) => story.chapters[c].lines[l]).find((l) => t > l.start - 0.05 && t < l.end + 0.2), puffs = (breath?.words ?? []).map(([, s]) => s as number), puff = Math.max(0, puffs.findLastIndex((s) => s <= t)), dark = slide(t, from(0, 3) - 0.35, from(0, 3) + 0.1) * (1 - slide(t, from(1) - 0.28, from(1) + 0.25));
  const start = 1 - slide(t, to(0, 2) - 0.1, from(0, 3)), end = slide(t, from(8, 4), LENGTH - 0.6), color = C.move.clone();
  color.lerp(C.wait, slide(t, CHARGED - 0.4, CHARGED)).lerp(C.doubt, slide(t, QUIET, QUIET + 0.4)).lerp(C.paid, slide(t, YES - 0.2, YES + 0.2));
  return {
    ...now, shift: Math.max(start, end), lift: 0.6 + 0.4 * Math.max(start, end), shot: SHOTS[i],
    kid: { at, ...k }, copy: { at: other, ...c }, color,
    huss: breath ? 1 : 0, beat: breath ? puff + clamp((t - puffs[puff]) / 0.23, 0, 0.99) : 0,
    night: Math.max(dark, slide(t, QUIET, QUIET + 0.5) * (1 - slide(t, from(6) - 0.2, YES + 0.5))), beam: dark || t > from(4) - 0.6 && t < from(5) - 0.2 ? dark : 1,
    snapped: t > QUIET && t < YES, asked: t > from(5, 1) && t < YES + 0.6, cheer: slide(t, from(8, 6) - 0.2, from(8, 6) + 0.2),
    count: t > from(7) && t < from(7, 3) - 0.6, weighed: t > from(7),
  };
}
