// WHAT: the 3D town: it draws everything, moves the camera, replays single payments, and plays the scroll story.
// HOW: React gives it live numbers and saved steps. It never makes up a payment. `events` tells React what the camera shows.
// SAFE TO CHANGE: the camera positions in VIEW, and the times in `direct`. The film of the front page is in film.ts.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Live, Move, Story } from "../api";
import { film, HERO, PAID, PICKED, SAVED, type Frame } from "./film";
import { hero, Kid } from "./people";
import { Town } from "./town";
import { Belt, Bits, clamp, COLOR, ease, GATEWAYS, laneZ, Model, near, PAINT, PLACE, v } from "./kit";
import { along, endOf, legs, Parcels, plastic, print, title, type Leg } from "./parcels";
import { Drone, Gate, ground, Hub, Kafka, RACERS, Redis, Scale, shop, Track, Vault } from "./places";
import { Tower } from "./tower";

type View = { look: THREE.Vector3; off: THREE.Vector3 }; // What to look at, and from where.
const VIEW: Record<string, View> = {
  guide: { look: v(1, 0, 3), off: v(-22, 25, 44) },
  live: { look: v(3, 0, 1), off: v(-33, 31, 33) },
  pay: { look: v(-15, 1, 0), off: v(-13, 13, 21) },
  payments: { look: v(10, 0, 2), off: v(38, 33, 21) },
  break: { look: v(3, 1, 0), off: v(-31, 18, 22) },
  money: { look: v(27, 3.6, 14), off: v(-17, 5, 12) },
  experiments: { look: v(0, 3, 46), off: v(-9, 15, 34) },
};

const DAY = { sky: new THREE.Color(COLOR.field), sun: 2.7, air: 2 }, NIGHT = { sky: new THREE.Color(0x0e1316), sun: 0.16, air: 0.55 }; // The light of the story.

export type Say = { id: string; title: string; text: string } | null; // The caption under the scene.
export type Reel = { step: number; part: number; playing: boolean }; // Progress of a replay.
type Events = { say: (s: Say) => void; free: (yes: boolean) => void; reel: (r: Reel) => void; pick: (kind: "gateway" | "payment", id: string) => void };
type Shot = { leg: Leg; step: number; from: number; to: number; unknown: boolean };

function glide(now: THREE.Vector3, goal: THREE.Vector3, speed: THREE.Vector3, time: number, dt: number) { // Moves like a heavy camera: soft start, soft stop.
  const w = 2 / time, x = w * dt, k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  for (const a of ["x", "y", "z"] as const) {
    const gap = now[a] - goal[a], t = (speed[a] + w * gap) * dt;
    speed[a] = (speed[a] - w * t) * k;
    now[a] = goal[a] + (gap + t) * k;
  }
}

export class World {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 1, 400);
  private orbit: OrbitControls;
  private towers: Tower[];
  private parcels: Parcels;
  private bits: Bits;
  private gate: Gate; private hub: Hub; private kafka: Kafka; private redis: Redis; private vault: Vault; private scale: Scale; private track: Track; private drone: Drone;
  private belts: Belt[] = [];
  private labels = new Map<string, { el: HTMLElement; at: () => THREE.Vector3; pages?: string[] }>();
  private halo: THREE.Mesh; // The ring under the followed payment.
  private hero: THREE.Mesh; // The card of a replay.
  private sun = new THREE.DirectionalLight(0xfff3df, 2.7);

  private page = "guide"; private aim = ""; // The open page, and the gateway chosen on it.
  private look = v(0, 0, 0); private lookGo = v(0, 0, 0); private seatGo = v(0, 0, 0);
  private free = false; // The person moved the camera.
  private tale: number | null = null; // The story on the front page: its time in seconds. null = no story.
  private frame3: Frame | null = null; // What the film shows now.
  private kid: Kid; private copy: Kid; private town: Town; // The payment as a person, its copy, and the town around the banks.
  private night = 0; private beam = new THREE.Group(); // How dark it is, and the street lamp of the story.
  private air = new THREE.HemisphereLight(0xf4f8ff, 0x9a958c, DAY.air);
  private lamp = new THREE.PointLight(0xffcf8a, 0, 16, 1.6); // At night, a warm light finds the kid.
  private born = 0; // Seconds since the buildings started to rise.
  private star: string | null = null; // The payment the camera follows.
  private pinned = false; // It stays on this payment.
  private film = false; // The camera picks payments by itself.
  private calm = 0; // Seconds until the next automatic shot.
  private focus: { gateway: string; until: number } | null = null; // A gateway that just broke or came back.
  private down = new Set<string>();
  private reel: { shots: Shot[]; total: number; t: number; playing: boolean; speed: number; title: string; id: string } | null = null;
  private said = ""; private told = 0;
  private time = 0; private last = 0; private frame = 0; private shake = 0;
  private slow = 0; private sharp = Math.min(devicePixelRatio, 1.25);
  private side = 0; // Width of the panel that covers the scene, in pixels.
  private cut = 0;
  private size = { w: 1, h: 1 };
  private watch: ResizeObserver;

  constructor(private host: HTMLElement, private events: Events, private still: boolean) { // still = the person asked for less motion.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // Shadows are only drawn again when a building moves. This keeps weak graphics chips smooth.
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.NeutralToneMapping; // Keeps bright paint from turning flat white.
    this.renderer.setPixelRatio(this.sharp);
    this.renderer.domElement.setAttribute("aria-hidden", "true"); // Every fact is also in the panel as text.
    host.append(this.renderer.domElement);

    this.scene.fog = new THREE.Fog(COLOR.field, 110, 240); // Hides the end of the town.
    this.scene.add(this.air, this.lamp);
    this.sun.position.set(-26, 46, 22);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -44, right: 44, top: 40, bottom: -40, near: 5, far: 120 });
    this.sun.shadow.bias = -0.0008; this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun);

    ground(this.scene); shop(this.scene);
    this.gate = new Gate(this.scene);
    this.bits = new Bits(this.scene);
    this.hub = new Hub(this.scene); this.kafka = new Kafka(this.scene); this.redis = new Redis(this.scene);
    this.vault = new Vault(this.scene); this.scale = new Scale(this.scene); this.track = new Track(this.scene); this.drone = new Drone(this.scene);
    this.towers = GATEWAYS.map((g) => new Tower(g, this.bits));
    for (const t of this.towers) this.scene.add(t.group, t.belt.group);
    const line = (a: THREE.Vector3, b: THREE.Vector3) => { const belt = new Belt(new THREE.LineCurve3(a, b)); this.belts.push(belt); this.scene.add(belt.group); };
    line(v(-24, 0, 0), v(-11.2, 0, 0)); // Shop to router.
    line(v(17.8, 0, -15.6), v(17.8, 0, -0.9)); line(v(17.8, 0, 15.6), v(17.8, 0, 0.9)); line(v(16.9, 0, 0), v(26.4, 0, 0)); // Gateways to vault.
    this.parcels = new Parcels(this.scene);
    this.parcels.onPaid = () => this.vault.hit();
    this.parcels.onRoute = (g) => { if (this.tale === null) { this.hub.send(g); this.gate.scan(); } };
    this.parcels.onStart = (p) => { if (this.film && !this.star && !this.focus && this.calm <= 0 && !this.free) this.star = p.id; }; // The next star enters.

    this.halo = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.07, 8, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: COLOR.act }));
    this.hero = new THREE.Mesh(plastic(1.5), new THREE.MeshLambertMaterial());
    this.hero.add(new THREE.Mesh(print(1.5), PAINT)); // The same print, larger.
    this.halo.visible = this.hero.visible = false;
    this.scene.add(this.halo, this.hero);
    this.kid = hero(this.scene); this.copy = hero(this.scene); this.copy.paint(new THREE.Color(COLOR.bad)); this.town = new Town(this.scene);
    this.kid.group.visible = this.copy.group.visible = this.beam.visible = false;

    for (const t of [...this.towers].reverse()) this.label(t.name, () => v(7.5, Math.max(4.4, t.top * (1 - t.wreck)) + 2.7, laneZ(t.name)), t.name);
    this.label("shop", () => v(-27, 5.6, 0), "", ["guide", "live", "pay"]).textContent = "Shop";
    this.label("gate", () => v(-16, 5.2, 0), "", ["guide", "pay"]).textContent = "Saved in Postgres";
    this.label("hub", () => v(-9, 6, 0), "", ["guide", "live", "pay"]).textContent = "Router";
    this.label("kafka", () => v(-11, 6, 15.5), "", ["guide", "live", "break"]);
    this.label("redis", () => v(-9, 3.6, -8), "", ["live"]);
    this.label("vault", () => v(29, 8.6, 0), "", ["guide", "live", "payments"]).textContent = "Paid";
    this.label("drone", () => v(this.drone.at.x, this.drone.at.y + 2, this.drone.at.z), "", ["guide", "payments", "break"]).textContent = "Recovery worker";
    ["Our records", "Gateways really hold"].forEach((name, i) => { this.label(`pans${i}`, () => this.scale.pans[i].getWorldPosition(v(0, 0, 0)).add(v(0, -1, 0)), "", ["money"]).textContent = name; });
    RACERS.forEach(([name], i) => this.label(name, () => v((i - 1) * 9, this.track.height(i) + 0.8, PLACE.track.z), "", ["experiments"]));
    this.label("star", () => this.tale !== null ? this.kid.group.position.clone().add(v(0, 3.5, 0)) : (this.reel ? this.hero : this.halo).position.clone().add(v(0, 2, 0))).className = "sign star";

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.orbit, { enableDamping: true, maxPolarAngle: 1.45, minDistance: 9, maxDistance: 105, zoomSpeed: 0.7 });
    this.orbit.addEventListener("start", () => { this.free = true; this.orbit.target.copy(this.look); events.free(true); });
    this.clicks();

    this.goal(); // Start far away, then fly in.
    this.look.copy(this.lookGo);
    this.camera.position.copy(still ? this.seatGo : this.seatGo.clone().multiplyScalar(1.25).add(v(-22, 14, 0)));
    this.watch = new ResizeObserver(() => this.resize());
    this.watch.observe(host);
    this.resize();
    this.frame = requestAnimationFrame(this.tick);
  }

  // ---------- What React tells the scene ----------
  update(live: Live) { // Once a second.
    const all = Object.values(live.gateways).reduce((n, g) => n + g.minute, 0), running = live.rate > 0;
    for (const t of this.towers) {
      const g = live.gateways[t.name], faults = live.faults.filter((f) => f.gateway === t.name), share = all ? g.minute / all : 0, off = faults.some((f) => f.kind === "outage");
      t.set(g, faults, share, running);
      if (off !== this.down.has(t.name)) { // It just broke, or it just came back: show it.
        off ? this.down.add(t.name) : this.down.delete(t.name);
        if (["live", "guide", "break"].includes(this.page) && !this.pinned) this.focus = { gateway: t.name, until: this.time + (off ? 6.5 : 4.5) };
      }
      const el = this.labels.get(t.name)!.el, state = off ? (g.paused.length ? "Down, avoided" : "Down") : g.paused.length ? `Avoided for ${g.paused.join(", ")}` : faults.length ? "Acting up" : "";
      el.innerHTML = ""; // Rebuilt from plain text, never from the server's own HTML.
      const name = document.createElement("b"), info = document.createElement("span");
      name.textContent = t.name; info.textContent = state;
      state ? el.append(name, info) : el.append(name); // The share is in the panel, on the ticker and in the hint.
      el.title = `${Math.round(share * 100)}% of payments. Click to break it`;
      this.redis.rates[t.name] = g.minute ? (g.minute - g.bad) / g.minute : 0;
      el.className = `sign gateway${off || g.paused.length ? " bad" : faults.length ? " odd" : ""}`;
    }
    this.hub.ticker(all ? Object.entries(live.gateways).map(([name, g]) => `${name.toUpperCase()} ${Math.round((100 * g.minute) / all)}%`).join("   ") : "NO PAYMENTS RIGHT NOW");
    for (const b of this.belts) b.goal = running ? 1.2 + live.rate * 0.2 : 0;
    this.kafka.on = live.services.kafka; this.kafka.waiting = live.events_waiting;
    this.redis.on = live.services.redis; this.drone.on = live.services.recovery;
    this.labels.get("kafka")!.el.textContent = !live.services.kafka ? `Kafka is stopped, ${live.events_waiting.toLocaleString("en-IN")} events wait` : live.events_waiting > 50 ? `Kafka, ${live.events_waiting.toLocaleString("en-IN")} events to send` : ""; // A sign only when there is news.
    this.labels.get("redis")!.el.textContent = live.services.redis ? "" : "Redis is stopped";
  }
  feed(moves: Move[], last: number, fresh: boolean) { if (fresh) this.parcels.clear(last); this.parcels.feed(moves, fresh); } // Saved steps of real payments. fresh = the page just opened.
  copies(n: number) { this.parcels.copies(n); } // Repeated requests that bounce off the database.
  weigh(busy: boolean, sides: [number, number] | null) { this.scale.busy = busy; this.scale.sides = sides; } // The money check.
  race(lost: [string, number][]) { // The experiment pads.
    RACERS.forEach(([key], i) => {
      const [name, n] = lost[i] ?? ["", 0];
      this.track.lost[i] = n;
      this.labels.get(key)!.el.textContent = name && `${name}: ${n.toFixed(1)} lost`;
    });
  }

  // ---------- The camera ----------
  show(page: string, aim = "") { // Flies to the part of the town that belongs to a page.
    if (page === this.page && aim === this.aim) return;
    this.page = page; this.aim = aim;
    this.stop();
    this.calm = 3;
    this.release();
  }
  panel(width: number) { // Keeps the action beside the panel, not under it.
    if (width === this.side) return;
    clearTimeout(this.cut);
    this.side = width; this.resize();
    this.renderer.setScissorTest(false);
    if (width > 0) this.cut = window.setTimeout(() => this.renderer.setScissorTest(true), 700); // Once the panel has arrived, do not draw what it covers.
  }
  release() { this.free = false; this.events.free(false); } // Back to the automatic camera.
  movie(on: boolean) { this.film = on && !this.still; if (!on && !this.pinned) this.star = null; }
  follow(id: string | null) { this.stop(); this.star = id; this.pinned = !!id; if (id) this.release(); }
  next() { this.release(); this.stop(); this.focus = null; this.calm = 0; const open = [...this.parcels.all.values()].filter((p) => p.todo.length); this.star = open.length ? open[open.length - 1].id : null; this.film = !this.still; } // "Follow a payment".

  // ---------- Replay of one payment ----------
  private cast(steps: Story["steps"]) { // Turns saved steps into shots.
    const shots: Shot[] = [];
    let at = PLACE.shop.clone(), t = 0, no = 0;
    steps.forEach((s, i) => {
      if (s.type !== "step") return; // Messages are in the list, they move no card.
      if (s.to_state === "INITIATED") no++;
      for (const leg of legs({ ...s, attempt_no: no }, at, 20)) {
        const time = leg.time * 1.35;
        shots.push({ leg, step: i, from: t, to: t + time, unknown: s.to_state === "UNKNOWN" });
        t += time;
        at = endOf(leg).clone();
      }
      t += s.to_state === "UNKNOWN" ? 2.6 : 1.1; // Time to read the caption.
    });
    return { shots, total: t, t: 0, playing: false, speed: 1 };
  }
  play(story: Story) {
    const reel = this.cast(story.steps);
    if (!reel.shots.length) return;
    this.star = null; this.pinned = true; this.release();
    this.reel = { ...reel, playing: true, title: title({ amount: story.payment.amount_paise, method: story.payment.method }), id: story.payment.id };
  }
  tell(at: number | null) { // The story on the front page. at = its time in seconds. null = leave the story.
    const before = this.tale;
    if (at === before) return;
    this.tale = at;
    if (at === null || before === null) { // It starts or ends.
      this.stop(); this.release();
      this.orbit.enabled = at === null;
      this.parcels.show(at === null); // The kid is the only payment in the story.
      if (at === null) this.normal();
      this.resize();
    } else {
      const passed = (moment: number) => before < moment && at >= moment;
      if (passed(SAVED)) this.gate.scan();
      if (passed(PICKED)) this.hub.send(HERO);
      if (passed(PAID)) this.vault.hit();
    }
  }
  private normal() { // Daylight, and no actors.
    this.frame3 = null;
    this.towers.find((t) => t.name === HERO)!.snapped = false;
    this.weigh(false, null);
    this.kid.group.visible = this.copy.group.visible = this.beam.visible = false;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.1, 5.6, 36, 1, true).translate(0, 2.8, 0), new THREE.MeshBasicMaterial({ color: 0xffd37a, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    this.beam.add(new Model(false).box(0.5, 0.4, 0.5, 0x3a3f42, -1.9, 0).box(0.2, 5.6, 0.2, 0x3a3f42, -1.9, 0).box(2.4, 0.16, 0.2, 0x3a3f42, -0.8, 5.6).box(0.9, 0.16, 0.5, COLOR.lamp, 0, 5.5).mesh(), cone);
    this.beam.children[0].castShadow = false; this.beam.rotation.y = -0.9; // The post stands beside the kid.
     this.scene.add(this.beam);
    this.light(0);
  }
  private light(night: number) { // 0 = day, 1 = night.
    this.night = night; this.scene.fog!.color.lerpColors(DAY.sky, NIGHT.sky, night);
    this.sun.intensity = DAY.sun + (NIGHT.sun - DAY.sun) * night; this.air.intensity = DAY.air + (NIGHT.air - DAY.air) * night;
    this.lamp.intensity = 70 * night;
  }
  private act() { // Puts everything where the film wants it now.
    const f = this.frame3 = film(this.tale!, this.size.w / this.size.h), { kid, copy } = f, run = this.still ? 0 : 1;
    this.kid.pose(kid.at, kid.turn, kid.run * run, kid.step, { huss: f.huss, beat: this.still ? 0 : f.beat }); this.kid.paint(f.color);
    this.copy.pose(copy.at, copy.turn, copy.run * run, copy.step, { size: copy.size });
    this.lamp.position.set(kid.at.x + Math.cos(kid.turn) * 2, kid.at.y + 4.4, kid.at.z - Math.sin(kid.turn) * 2); // In front of its face.
    this.beam.visible = f.night * f.beam > 0.03; this.beam.position.set(kid.at.x, 0, kid.at.z); this.beam.scale.y = Math.max(0.01, f.night * f.beam); // The lamp grows out of the ground when it gets dark.
    this.towers.find((t) => t.name === HERO)!.snapped = f.snapped;
    this.weigh(f.count, f.weighed ? [49900, 49900] : null);
    this.light(f.night);
    this.aimAt(f.shift, f.lift);
  }
  pause(yes: boolean) { if (this.reel) { this.reel.playing = !yes; if (!yes && this.reel.t >= this.reel.total) this.reel.t = 0; } }
  pace(speed: number) { if (this.reel) this.reel.speed = speed; }
  seek(part: number) { if (this.reel) { this.reel.t = part * this.reel.total; this.told = 0; } }
  jump(step: number) { const s = this.reel?.shots.find((x) => x.step >= step); if (s) { this.reel!.t = s.from; this.told = 0; } }
  private stop() { this.reel = null; this.pinned = false; this.star = null; this.hero.visible = false; this.parcels.dim = 0; }

  private roll(dt: number): THREE.Vector3 | null { // One frame of a replay.
    const r = this.reel!;
    if (r.playing) r.t = Math.min(r.total, r.t + dt * r.speed);
    let now = r.shots[0];
    for (const s of r.shots) if (s.from <= r.t) now = s;
    along(now.leg, ease(clamp((r.t - now.from) / (now.to - now.from))), this.hero.position);
    if (now.unknown && r.t > now.to) this.hero.position.y += Math.sin(this.time * 2.4) * 0.3;
    (this.hero.material as THREE.MeshLambertMaterial).color.lerp(new THREE.Color(now.leg.color), near(6, dt));
    this.hero.visible = !(now.leg.gone && r.t >= now.to);
    this.hero.rotation.y = now.unknown ? this.time : 0;
    this.speak(r.id, r.title, now.leg.say);
    if (r.playing && r.t >= r.total) { r.playing = false; this.told = 0; } // The end.
    if (this.time - this.told > 0.1) { this.told = this.time; this.events.reel({ step: now.step, part: r.t / r.total, playing: r.playing }); }
    return now.unknown ? this.hero.position : null;
  }

  // ---------- Every frame ----------
  private goal() { // Where the camera should be now.
    const star = this.star ? this.parcels.all.get(this.star) : null, hero = this.reel ? this.hero.position : star?.seen, view = VIEW[this.page] ?? VIEW.live;
    const far = clamp(1.45 / ((this.size.w - this.side) / this.size.h), 1, 2.1); // Narrow windows need more distance.
    if (hero) { // Follow one payment. Behind the gateways, look from the other side.
      const s = ease(clamp((hero.x - 5) / 9)) - ease(clamp((hero.x - 18.5) / 6)); // And at the vault, back to the front of its door.
      this.lookGo.copy(hero);
      this.seatGo.set(hero.x + (-13 + 25 * s) * far, hero.y + 9.5 * far, hero.z + 14 * far);
    } else if (this.focus) {
      const z = laneZ(this.focus.gateway);
      this.lookGo.set(6, 3.4, z);
      this.seatGo.set(6 - 22 * far, 13 * far, z + 15 * far);
    } else if (this.page === "break" && this.aim) {
      const z = laneZ(this.aim);
      this.lookGo.set(7, 4.2, z);
      this.seatGo.set(7 - 23 * far, 14 * far, z + 14 * far);
    } else {
      const sway = this.still ? 0 : Math.sin(this.time * 0.12) * 0.14, { x, y, z } = view.off; // A slow drift, so the scene never looks frozen.
      this.lookGo.copy(view.look);
      this.seatGo.set(x * Math.cos(sway) - z * Math.sin(sway), y, x * Math.sin(sway) + z * Math.cos(sway)).multiplyScalar(far).add(view.look);
    }
  }

  private direct(dt: number) { // The automatic camera: overview, one payment, overview.
    if (this.focus && this.time > this.focus.until) { this.focus = null; this.calm = 3; }
    const p = this.star ? this.parcels.all.get(this.star) : null;
    if (this.star && !this.pinned && (this.focus || !p || (!p.todo.length && p.rest > (p.state === "UNKNOWN" ? 7 : 2.6)))) { this.star = null; this.calm = 6; } // The payment is gone or resting.
    if (!this.star && !this.focus) this.calm -= dt;
  }

  private speak(id: string, name: string, text: string) { // Changes the caption only when it is new.
    if (this.said === id + text) return;
    this.said = id + text;
    this.events.say(text ? { id, title: name, text } : null);
  }

  private eye = v(0, 0, 0); private eyeSpeed = v(0, 0, 0); private lookSpeed = v(0, 0, 0);
  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = clamp((now - this.last) / 1000 || 0.016, 0, 0.1);
    this.slow += ((now - this.last > 30 && now - this.last < 110 ? 1 : 0) - this.slow) * 0.02; // Share of slow frames.
    if (this.slow > 0.6 && this.sharp > 0.7) { this.sharp *= 0.8; this.slow = 0; this.renderer.setPixelRatio(this.sharp); this.resize(); } // Too slow for this computer: draw fewer pixels.
    this.last = now; this.time += dt;

    for (const t of this.towers) { this.shake = Math.max(this.shake, t.update(dt)); if (t.moving) this.renderer.shadowMap.needsUpdate = true; }
    for (const b of this.belts) b.update(dt, false);
    this.hub.update(dt); this.gate.update(dt); this.kafka.update(dt); this.redis.update(dt); this.vault.update(dt); this.scale.update(dt, this.time); this.track.update(dt); this.bits.update(dt);
    this.parcels.update(dt, this.star);
    this.town.update(this.time, this.night, this.frame3?.cheer ?? 0, this.still);
    if (this.tale !== null) this.act(); else this.direct(dt);
    if (this.born < 2.4 || this.still) this.rise(dt);

    const asked = this.frame3?.asked ? this.kid.group.position.clone().add(v(0, 2.2, 0)) : this.reel ? this.roll(dt) : null, star = this.star ? this.parcels.all.get(this.star) : null;
    if (!this.reel) this.speak(star?.id ?? "", star ? title(star) : "", star?.say ?? "");
    const lost = asked ?? (this.tale !== null ? null : [...this.parcels.all.values()].find((p) => p.state === "UNKNOWN" && !p.todo.length)?.at ?? null); // The payment that waits longest for an answer.
    this.drone.update(dt, this.time, lost);
    this.parcels.dim += ((this.reel || star ? 1 : 0) - this.parcels.dim) * near(3, dt);
    this.halo.visible = !!star && star.size > 0.3;
    if (star) { this.halo.position.copy(star.seen); this.halo.scale.setScalar(1 + 0.12 * Math.sin(this.time * 5)); }

    if (this.frame3) { this.camera.position.copy(this.frame3.eye); this.camera.lookAt(this.frame3.look); this.eye.copy(this.frame3.eye); this.look.copy(this.frame3.look); this.eyeSpeed.set(0, 0, 0); this.lookSpeed.set(0, 0, 0); } // The film moves the camera itself.
    else if (this.free) { this.orbit.update(); this.look.copy(this.orbit.target); this.eye.copy(this.camera.position); this.eyeSpeed.set(0, 0, 0); this.lookSpeed.set(0, 0, 0); }
    else {
      this.goal();
      if (this.still) { this.eye.copy(this.seatGo); this.look.copy(this.lookGo); }
      else {
        if (this.eye.lengthSq() === 0) this.eye.copy(this.camera.position);
        const quick = this.star || this.reel ? 0.75 : 1.15;
        glide(this.eye, this.seatGo, this.eyeSpeed, quick, dt); glide(this.look, this.lookGo, this.lookSpeed, quick * 0.8, dt);
      }
      this.camera.position.copy(this.eye);
      if (this.shake > 0.01 && !this.still) this.camera.position.add(v(Math.sin(now * 0.09), Math.sin(now * 0.11), 0).multiplyScalar(this.shake * 0.4));
      this.camera.lookAt(this.look);
    }
    this.shake -= this.shake * near(4.5, dt);
    this.renderer.render(this.scene, this.camera);
    this.place(star || this.reel);
  };
  private rise(dt: number) { // When the page opens, the bank buildings pop out of the ground, one after the other.
    this.born = this.still ? 9 : this.born + dt;
    this.towers.forEach((t, i) => { const x = clamp((this.born - 0.25 - i * 0.16) / 0.8) - 1; t.group.scale.y = Math.max(0.001, 1 + 2.4 * x * x * x + 1.4 * x * x); }); // Goes a little too high, then settles.
    this.renderer.shadowMap.needsUpdate = true;
  }

  // ---------- Labels, clicks and size ----------
  private label(key: string, at: () => THREE.Vector3, gateway = "", pages?: string[]) {
    const el = document.createElement(gateway ? "button" : "span");
    el.className = "sign";
    if (gateway) el.addEventListener("click", () => this.events.pick("gateway", gateway)); // Also works with the keyboard.
    this.host.append(el);
    this.labels.set(key, { el, at, pages });
    return el;
  }
  private place(star: unknown) { // Moves each label over its building.
    const close = !!star || !!this.focus, taken: { x: number; y: number }[] = [], wide = this.size.w < 960 ? 64 : 92, high = this.size.w < 960 ? 28 : 40, tale = this.frame3?.shot; // Signs are smaller on phones.
    for (const [key, l] of this.labels) {
      const p = l.at().project(this.camera), gatewayLabel = GATEWAYS.includes(key);
      const page = tale ? (key === "star" ? !!tale.tag : !!tale.sign && key.startsWith(tale.sign)) : key === "star" ? !!star : gatewayLabel ? !["money", "experiments"].includes(this.page) || close : l.pages!.includes(this.page) && !close;
      const show = page && p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1 && !!l.el.textContent;
      l.el.style.visibility = show ? "visible" : "hidden";
      if (!show) continue;
      const x = ((p.x + 1) / 2) * this.size.w;
      let y = ((1 - p.y) / 2) * this.size.h;
      if (gatewayLabel) { // Two gateway signs never cover each other: the nearest stays, the ones behind move up.
        for (const t of taken) if (Math.abs(t.x - x) < wide && Math.abs(t.y - y) < high) y = t.y - high;
        y = Math.max(y, high + 4);
        taken.push({ x, y });
      } else if (key !== "star" && taken.some((t) => Math.abs(t.x - x) < wide && Math.abs(t.y - y) < high)) l.el.style.visibility = "hidden"; // Gateways go first.
      l.el.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
    }
    const tag = this.labels.get("star")!.el, name = this.tale !== null ? "Example payment, ₹499" : this.reel?.title ?? (this.star ? title(this.parcels.all.get(this.star) ?? { amount: 0, method: "" }) : "");
    if (tag.textContent !== name) tag.textContent = name;
  }
  private clicks() {
    const canvas = this.renderer.domElement, ray = new THREE.Raycaster(), point = new THREE.Vector2(), start = new THREE.Vector2();
    const under = (e: PointerEvent): ["gateway" | "payment", string] | null => {
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(point.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
      const parcel = this.parcels.pick(ray);
      if (parcel) return ["payment", parcel];
      const hit = ray.intersectObjects(this.towers.map((t) => t.group), true)[0];
      return hit?.object.userData.gateway ? ["gateway", hit.object.userData.gateway] : null;
    };
    let last = 0;
    canvas.addEventListener("pointerdown", (e) => start.set(e.clientX, e.clientY));
    canvas.addEventListener("pointerup", (e) => { if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) { const hit = under(e); if (hit) this.events.pick(...hit); } }); // A click, not a drag.
    canvas.addEventListener("pointermove", (e) => { if (e.buttons || e.timeStamp - last < 90) return; last = e.timeStamp; canvas.style.cursor = under(e) ? "pointer" : "grab"; });
  }
  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.size = { w, h };
    this.renderer.setSize(w, h);
    this.renderer.setScissor(0, 0, Math.max(1, w - this.side + 2), h);
    this.camera.aspect = w / h;
    this.aimAt(0, 0);
  }
  private aimAt(shift: number, lift: number) { // Moves the centre of the picture away from the text. shift and lift are only used by the story.
    const { w, h } = this.size, phone = w < 960;
    this.camera.setViewOffset(w, h, this.side / 2 - (phone ? 0 : shift * w * 0.2), phone ? lift * h * 0.17 : 0, w, h);
    this.camera.updateProjectionMatrix();
  }
  dispose() {
    cancelAnimationFrame(this.frame); clearTimeout(this.cut);
    this.watch.disconnect(); this.orbit.dispose(); this.renderer.dispose();
    this.host.replaceChildren();
  }
}
