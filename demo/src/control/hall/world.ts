// WHAT: the 3D town: it draws everything, moves the camera, replays single payments, and plays the scroll story.
// HOW: React gives it live numbers and saved steps. It never makes up a payment. `events` tells React what the camera shows.
// SAFE TO CHANGE: the camera positions in VIEW, and the times in `direct`. The film of the front page is in film.ts.
import * as THREE from "three"; // Three.js draws 3D pictures in the browser.
import { OrbitControls } from "three/addons/controls/OrbitControls.js"; // Lets the person turn and zoom the camera.
import type { Live, Move, Story } from "../api"; // The shapes of the live numbers.
import { film, HERO, PAID, PICKED, SAVED, type Frame } from "./film"; // The front page's film and its important moments.
import { hero, Kid } from "./people"; // The payment as a person.
import { Town } from "./town"; // The town around the banks.
import { Belt, Bits, clamp, COLOR, ease, GATEWAYS, laneZ, Model, near, PAINT, PLACE, v } from "./kit"; // The map, the colours and the small helpers.
import { along, endOf, legs, Parcels, plastic, print, title, type Leg } from "./parcels"; // The bank cards and their ways.
import { Drone, Gate, ground, Hub, Kafka, RACERS, Redis, Scale, shop, Track, Vault } from "./places"; // The fixed places.
import { Tower } from "./tower"; // The bank buildings.

type View = { look: THREE.Vector3; off: THREE.Vector3 }; // What to look at, and from where.
const VIEW: Record<string, View> = { // The camera of each page.
  guide: { look: v(1, 0, 3), off: v(-22, 25, 44) }, // The whole town.
  live: { look: v(3, 0, 1), off: v(-33, 31, 33) }, // Shop, router and banks.
  pay: { look: v(-15, 1, 0), off: v(-13, 13, 21) }, // Close to the shop and the database.
  payments: { look: v(10, 0, 2), off: v(38, 33, 21) }, // From the side of the vault.
  break: { look: v(3, 1, 0), off: v(-31, 18, 22) }, // In front of the banks.
  money: { look: v(27, 3.6, 14), off: v(-17, 5, 12) }, // In front of the scale.
  experiments: { look: v(0, 3, 46), off: v(-9, 15, 34) }, // In front of the experiment.
};

// The light of the story.
const DAY = { sky: new THREE.Color(COLOR.field), sun: 2.7, air: 2 }, // Sky colour, strength of the sun, and of the light from everywhere.
  NIGHT = { sky: new THREE.Color(0x0e1316), sun: 0.16, air: 0.55 }; // The same at night.

export type Say = { id: string; title: string; text: string } | null; // The caption under the scene.
export type Reel = { step: number; part: number; playing: boolean }; // Progress of a replay.
type Events = { // The functions that React gives us.
  say: (s: Say) => void; // New words for the box at the top.
  free: (yes: boolean) => void; // The person took or gave back the camera.
  reel: (r: Reel) => void; // A replay moved on.
  pick: (kind: "gateway" | "payment", id: string) => void // Something was clicked.
};
type Shot = { leg: Leg; step: number; from: number; to: number; unknown: boolean }; // One piece of a replay: which saved step, and from when to when.

function glide(now: THREE.Vector3, goal: THREE.Vector3, speed: THREE.Vector3, time: number, dt: number) { // Moves like a heavy camera: soft start, soft stop.
  const w = 2 / time, x = w * dt, k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x); // The same formula as in tale.tsx: a spring without swinging.
  for (const a of ["x", "y", "z"] as const) { // Each direction by itself.
    const gap = now[a] - goal[a], t = (speed[a] + w * gap) * dt; // How far away it is, and how much it wants to turn.
    speed[a] = (speed[a] - w * t) * k; // The new speed.
    now[a] = goal[a] + (gap + t) * k; // The new place.
  }
}

export class World {
  private renderer: THREE.WebGLRenderer; // Draws the picture with the graphics card.
  private scene = new THREE.Scene(); // Holds everything that is drawn.
  private camera = new THREE.PerspectiveCamera(30, 1, 1, 400); // 30 = a narrow view, like a long camera lens. It looks more like a toy town.
  private orbit: OrbitControls; // Dragging and zooming.
  private towers: Tower[]; // The five banks.
  private parcels: Parcels; // All bank cards.
  private bits: Bits; // Sparks and smoke.
  private gate: Gate; // The database.
  private hub: Hub; // The router.
  private kafka: Kafka; // The event store.
  private redis: Redis; // The router's memory.
  private vault: Vault; // Where paid money ends.
  private scale: Scale; // The money check.
  private track: Track; // The experiment.
  private drone: Drone; // The recovery worker.
  private belts: Belt[] = []; // The straight roads.
  // The signs. They are normal HTML that floats over the picture.
  private labels = new Map<string, { el: HTMLElement; at: () => THREE.Vector3; pages?: string[] }>();
  private halo: THREE.Mesh; // The ring under the followed payment.
  private hero: THREE.Mesh; // The card of a replay.
  private sun = new THREE.DirectionalLight(0xfff3df, 2.7); // Warm light from one side.

  // The open page, and the gateway chosen on it.
  private page = "guide"; // Which page is open.
  private aim = ""; // Which gateway.
  private look = v(0, 0, 0); // Where the camera looks now.
  private lookGo = v(0, 0, 0); // Where it should look.
  private seatGo = v(0, 0, 0); // Where it should be.
  private free = false; // The person moved the camera.
  private tale: number | null = null; // The story on the front page: its time in seconds. null = no story.
  private frame3: Frame | null = null; // What the film shows now.
  // The payment as a person, its copy, and the town around the banks.
  private kid: Kid; // The payment of the story.
  private copy: Kid; // Its copy.
  private town: Town; // Houses, streets and people.
  // How dark it is, and the street lamp of the story.
  private night = 0; // 0 = day, 1 = night.
  private beam = new THREE.Group(); // The street lamp with its cone of light.
  private air = new THREE.HemisphereLight(0xf4f8ff, 0x9a958c, DAY.air); // Soft light from the sky and from the ground.
  private lamp = new THREE.PointLight(0xffcf8a, 0, 16, 1.6); // At night, a warm light finds the kid.
  private born = 0; // Seconds since the buildings started to rise.
  private star: string | null = null; // The payment the camera follows.
  private pinned = false; // It stays on this payment.
  private film = false; // The camera picks payments by itself.
  private calm = 0; // Seconds until the next automatic shot.
  private focus: { gateway: string; until: number } | null = null; // A gateway that just broke or came back.
  private down = new Set<string>(); // Gateways that are down now.
  private reel: { // The replay, if there is one.
    shots: Shot[]; // Its pieces.
    total: number; // Its length in seconds.
    t: number; // Where it is now.
    playing: boolean; // Is it running?
    speed: number; // 1 = normal.
    title: string; // What the sign says.
    id: string // Which payment.
  } | null = null;
  private said = ""; // The words we told React last.
  private told = 0; // When we told React about the replay last.
  private time = 0; // Seconds since the start.
  private last = 0; // The time of the last picture.
  private frame = 0; // The number of the waiting picture, to cancel it.
  private shake = 0; // How hard the ground shakes.
  private slow = 0; // How many pictures come too late, from 0 to 1.
  private sharp = Math.min(devicePixelRatio, 1.25); // How many pixels we draw. At most 1.25 per screen pixel, to stay fast.
  private side = 0; // Width of the panel that covers the scene, in pixels.
  private cut = 0; // A waiting timer.
  private size = { w: 1, h: 1 }; // The size of the picture.
  private watch: ResizeObserver; // Tells us when the window changes.

  constructor(private host: HTMLElement, private events: Events, private still: boolean) { // still = the person asked for less motion.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" }); // antialias = smooth edges.
    this.renderer.shadowMap.enabled = true; // Things throw shadows,
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // with soft edges.
    this.renderer.shadowMap.autoUpdate = false; // Shadows are only drawn again when a building moves. This keeps weak graphics chips smooth.
    this.renderer.shadowMap.needsUpdate = true; // Draw them once now.
    this.renderer.toneMapping = THREE.NeutralToneMapping; // Keeps bright paint from turning flat white.
    this.renderer.setPixelRatio(this.sharp); // Set the number of pixels.
    this.renderer.domElement.setAttribute("aria-hidden", "true"); // Every fact is also in the panel as text.
    host.append(this.renderer.domElement); // Put the picture on the page.

    this.scene.fog = new THREE.Fog(COLOR.field, 110, 240); // Hides the end of the town.
    this.scene.add(this.air, this.lamp); // The soft light and the warm lamp.
    this.sun.position.set(-26, 46, 22); // The sun: left, high up, in front.
    this.sun.castShadow = true; // It throws shadows.
    this.sun.shadow.mapSize.set(2048, 2048); // A big shadow picture, so the edges are sharp.
    // The part of the town that gets shadows.
    Object.assign(this.sun.shadow.camera, { left: -44, right: 44, top: 40, bottom: -40, near: 5, far: 120 });
    this.sun.shadow.bias = -0.0008; // Two small numbers against stripes in the shadows.
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun); // Add it.

    ground(this.scene); // Build the town: the ground,
    shop(this.scene); // the shop,
    this.gate = new Gate(this.scene); // the database,
    this.bits = new Bits(this.scene); // the sparks,
    this.hub = new Hub(this.scene); // the router,
    this.kafka = new Kafka(this.scene); // Kafka,
    this.redis = new Redis(this.scene); // Redis,
    this.vault = new Vault(this.scene); // the vault,
    this.scale = new Scale(this.scene); // the scale,
    this.track = new Track(this.scene); // the experiment,
    this.drone = new Drone(this.scene); // the drone,
    this.towers = GATEWAYS.map((g) => new Tower(g, this.bits)); // and the five banks,
    for (const t of this.towers) this.scene.add(t.group, t.belt.group); // each with its road.
    const line = (a: THREE.Vector3, b: THREE.Vector3) => { // One straight road.
      const belt = new Belt(new THREE.LineCurve3(a, b)); // Build it,
      this.belts.push(belt); // keep it,
      this.scene.add(belt.group); // and add it.
    };
    line(v(-24, 0, 0), v(-11.2, 0, 0)); // Shop to router.
    // Gateways to vault.
    line(v(17.8, 0, -15.6), v(17.8, 0, -0.9)); // From the far side,
    line(v(17.8, 0, 15.6), v(17.8, 0, 0.9)); // from the near side,
    line(v(16.9, 0, 0), v(26.4, 0, 0)); // and the last piece to the vault.
    this.parcels = new Parcels(this.scene); // The cards.
    this.parcels.onPaid = () => this.vault.hit(); // A paid card turns the wheel of the vault.
    this.parcels.onRoute = (g) => { if (this.tale === null) { // The router chose. The story does this by itself.
      this.hub.send(g); // The arrow turns,
      this.gate.scan(); // and the database light goes on.
    } };
    // The next star enters.
    this.parcels.onStart = (p) => {
      if (this.film && !this.star && !this.focus && this.calm <= 0 && !this.free) this.star = p.id; // Only if the camera has nothing else to do.
    };

    this.halo = new THREE.Mesh( // A yellow ring.
      new THREE.TorusGeometry(0.95, 0.07, 8, 40).rotateX(Math.PI / 2), // Laid flat.
      new THREE.MeshBasicMaterial({ color: COLOR.act }) // It always shines.
    );
    this.hero = new THREE.Mesh(plastic(1.5), new THREE.MeshLambertMaterial()); // A bigger card for the replay.
    this.hero.add(new THREE.Mesh(print(1.5), PAINT)); // The same print, larger.
    this.halo.visible = this.hero.visible = false; // Both hidden for now.
    this.scene.add(this.halo, this.hero); // Add both.
    this.kid = hero(this.scene); // The kid,
    this.copy = hero(this.scene); // and its copy
    this.copy.paint(new THREE.Color(COLOR.bad)); // in red.
    // The street lamp of the story.
    const cone = new THREE.Mesh( // The cone of light below the lamp.
      new THREE.ConeGeometry(2.1, 5.6, 36, 1, true).translate(0, 2.8, 0), // Wide at the bottom.
      new THREE.MeshBasicMaterial({ // Its paint:
        color: 0xffd37a, // warm yellow,
        transparent: true,
        opacity: 0.3, // mostly see-through,
        side: THREE.DoubleSide, // seen from inside too,
        depthWrite: false,
        fog: false, // no mist,
        blending: THREE.AdditiveBlending // and it makes things behind it brighter.
      })
    );
    this.beam.add( // The post, its arm and the lamp.
      new Model(false).box(0.5, 0.4, 0.5, 0x3a3f42, -1.9, 0).box(0.2, 5.6, 0.2, 0x3a3f42, -1.9, 0)
        .box(2.4, 0.16, 0.2, 0x3a3f42, -0.8, 5.6)
        .box(0.9, 0.16, 0.5, COLOR.lamp, 0, 5.5)
      .mesh(), cone);
    // The post stands beside the kid.
    this.beam.children[0].castShadow = false; // No shadow from the post.
    this.beam.rotation.y = -0.9; // Turned towards the camera.
    this.scene.add(this.beam); // Add it.
    this.town = new Town(this.scene); // Build the houses and streets.
    this.kid.group.visible = this.copy.group.visible = this.beam.visible = false; // They only appear in the story.

    for (const t of [...this.towers].reverse()) // The near signs come last.
      this.label(t.name, () => v(7.5, Math.max(4.4, t.top * (1 - t.wreck)) + 2.7, laneZ(t.name)), t.name); // It sinks with the building.
    // Fixed signs. The list says on which pages they are shown.
    this.label("shop", () => v(-27, 5.6, 0), "", ["guide", "live", "pay"]).textContent = "Shop";
    this.label("gate", () => v(-16, 5.2, 0), "", ["guide", "pay"]).textContent = "Saved in Postgres";
    this.label("hub", () => v(-9, 6, 0), "", ["guide", "live", "pay"]).textContent = "Router";
    this.label("kafka", () => v(-11, 6, 15.5), "", ["guide", "live", "break"]);
    this.label("redis", () => v(-9, 3.6, -8), "", ["live"]);
    this.label("vault", () => v(29, 8.6, 0), "", ["guide", "live", "payments"]).textContent = "Paid";
    this.label( // The drone's sign
      "drone",
      () => v(this.drone.at.x, this.drone.at.y + 2, this.drone.at.z), // flies with it.
      "",
      ["guide", "payments", "break"]
    ).textContent = "Recovery worker";
    ["Our records", "Gateways really hold"].forEach((name, i) => { // The two pans of the scale.
      this.label( // Each sign
        `pans${i}`, // has its own name,
        () => this.scale.pans[i].getWorldPosition(v(0, 0, 0)).add(v(0, -1, 0)), // and hangs below its pan.
        "",
        ["money"]
      ).textContent = name;
    });
    RACERS.forEach(([name], i) => // One sign above each pile.
      this.label(name, () => v((i - 1) * 9, this.track.height(i) + 0.8, PLACE.track.z), "", ["experiments"]));
    this.label( // The sign of the chosen payment.
      "star",
      () => this.tale !== null // In the story it follows the kid,
        ? this.kid.group.position.clone().add(v(0, 3.5, 0))
        : (this.reel ? this.hero : this.halo).position.clone().add(v(0, 2, 0)) // otherwise the replay's card or the ring.
    ).className = "sign star";

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement); // Dragging and zooming.
    Object.assign( // Its limits:
      this.orbit,
      // not below the ground, not too close, not too far.
      { enableDamping: true, maxPolarAngle: 1.45, minDistance: 9, maxDistance: 105, zoomSpeed: 0.7 }
    );
    this.orbit.addEventListener("start", () => { // The person starts to drag:
      this.free = true; // the automatic camera stops,
      this.orbit.target.copy(this.look); // turning starts from where we look now,
      events.free(true); // and the page shows a button to give the camera back.
    });
    this.clicks(); // Listen to clicks.

    this.goal(); // Start far away, then fly in.
    this.look.copy(this.lookGo); // Look at the right place at once.
    // Without motion we are there already.
    this.camera.position.copy(still ? this.seatGo : this.seatGo.clone().multiplyScalar(1.25).add(v(-22, 14, 0)));
    this.watch = new ResizeObserver(() => this.resize()); // The window may change its size.
    this.watch.observe(host); // Watch the box.
    this.resize(); // Measure it now.
    this.frame = requestAnimationFrame(this.tick); // Start drawing.
  }

  // ---------- What React tells the scene ----------
  update(live: Live) { // Once a second.
    // Payments of the last minute, and whether traffic runs.
    const all = Object.values(live.gateways).reduce((n, g) => n + g.minute, 0), running = live.rate > 0;
    for (const t of this.towers) { // Each bank:
      const g = live.gateways[t.name], // its numbers,
        faults = live.faults.filter((f) => f.gateway === t.name), // its failures,
        share = all ? g.minute / all : 0, // its share of the payments,
        off = faults.some((f) => f.kind === "outage"); // and whether it is down.
      t.set(g, faults, share, running); // Hand them to the building.
      if (off !== this.down.has(t.name)) { // It just broke, or it just came back: show it.
        off ? this.down.add(t.name) : this.down.delete(t.name); // Remember it.
        if (["live", "guide", "break"].includes(this.page) && !this.pinned) // Only on pages about the banks.
          this.focus = { gateway: t.name, until: this.time + (off ? 6.5 : 4.5) }; // The camera looks there for some seconds.
      }
      const el = this.labels.get(t.name)!.el, // Its sign.
        state = off // A few words about its state.
          ? (g.paused.length ? "Down, avoided" : "Down")
          : g.paused.length ? `Avoided for ${g.paused.join(", ")}` : faults.length ? "Acting up" : "";
      el.innerHTML = ""; // Rebuilt from plain text, never from the server's own HTML.
      const name = document.createElement("b"), info = document.createElement("span"); // Name and state.
      name.textContent = t.name; // textContent never runs anything as code, so it is safe.
      info.textContent = state; // The same here.
      state ? el.append(name, info) : el.append(name); // The share is in the panel, on the ticker and in the hint.
      el.title = `${Math.round(share * 100)}% of payments. Click to break it`; // Shown when the pointer rests on it.
      this.redis.rates[t.name] = g.minute ? (g.minute - g.bad) / g.minute : 0; // The share of accepted payments for the board.
      el.className = `sign gateway${off || g.paused.length ? " bad" : faults.length ? " odd" : ""}`; // The class changes its colour.
    }
    this.hub.ticker( // The text around the router's roof.
      all
        ? Object.entries(live.gateways) // For example "ALPHA 40%   BRAVO 30%".
          .map(([name, g]) => `${name.toUpperCase()} ${Math.round((100 * g.minute) / all)}%`)
          .join("   ")
        : "NO PAYMENTS RIGHT NOW"
    );
    for (const b of this.belts) b.goal = running ? 1.2 + live.rate * 0.2 : 0; // More traffic, faster arrows.
    this.kafka.on = live.services.kafka; // Kafka's shutter,
    this.kafka.waiting = live.events_waiting; // and its pile of letters.
    this.redis.on = live.services.redis; // The board.
    this.drone.on = live.services.recovery; // The drone.
    // A sign only when there is news.
    this.labels.get("kafka")!.el.textContent = !live.services.kafka
      ? `Kafka is stopped, ${live.events_waiting.toLocaleString("en-IN")} events wait`
      : live.events_waiting > 50 ? `Kafka, ${live.events_waiting.toLocaleString("en-IN")} events to send` : "";
    this.labels.get("redis")!.el.textContent = live.services.redis ? "" : "Redis is stopped"; // Nothing to say while it works.
  }
  // Saved steps of real payments. fresh = the page just opened.
  feed(moves: Move[], last: number, fresh: boolean) {
    if (fresh) this.parcels.clear(last); // Forget the old cards.
    this.parcels.feed(moves, fresh); // Move the cards.
  }
  copies(n: number) { this.parcels.copies(n); } // Repeated requests that bounce off the database.
  // The money check.
  weigh(busy: boolean, sides: [number, number] | null) {
    this.scale.busy = busy; // Coins pour,
    this.scale.sides = sides; // and then show the two sums.
  }
  race(lost: [string, number][]) { // The experiment pads.
    RACERS.forEach(([key], i) => { // Each router:
      const [name, n] = lost[i] ?? ["", 0]; // its name and its number.
      this.track.lost[i] = n; // The pile grows to that number.
      this.labels.get(key)!.el.textContent = name && `${name}: ${n.toFixed(1)} lost`; // The same as text.
    });
  }

  // ---------- The camera ----------
  show(page: string, aim = "") { // Flies to the part of the town that belongs to a page.
    if (page === this.page && aim === this.aim) return; // We are there already.
    this.page = page; // Remember the page
    this.aim = aim; // and the gateway.
    this.stop(); // End replays and following.
    this.calm = 3; // Three quiet seconds first.
    this.release(); // The automatic camera takes over.
  }
  panel(width: number) { // Keeps the action beside the panel, not under it.
    if (width === this.side) return; // Nothing changed.
    clearTimeout(this.cut); // Cancel the old plan.
    this.side = width; // Remember the width.
    this.resize(); // Move the middle of the picture.
    this.renderer.setScissorTest(false); // Draw everything while the panel moves.
    if (width > 0) this.cut = window.setTimeout(() => this.renderer.setScissorTest(true), 700); // Once the panel has arrived, do not draw what it covers.
  }
  // Back to the automatic camera.
  release() {
    this.free = false; // Automatic again.
    this.events.free(false); // Hide the button.
  }
  movie(on: boolean) { // On the Live page the camera picks payments by itself.
    this.film = on && !this.still; // Not when the person asked for less motion.
    if (!on && !this.pinned) this.star = null; // Let go of the payment.
  }
  follow(id: string | null) { // Stays with one payment.
    this.stop(); // End what was before.
    this.star = id; // This one.
    this.pinned = !!id; // Do not leave it.
    if (id) this.release(); // The automatic camera does the rest.
  }
  // "Follow a payment".
  next() {
    this.release(); // Take the camera back.
    this.stop(); // End what was before.
    this.focus = null; // Forget the broken gateway.
    this.calm = 0; // No waiting.
    const open = [...this.parcels.all.values()].filter((p) => p.todo.length); // Cards that are moving now.
    this.star = open.length ? open[open.length - 1].id : null; // Take the newest one.
    this.film = !this.still; // And go on with others after it.
  }

  // ---------- Replay of one payment ----------
  private cast(steps: Story["steps"]) { // Turns saved steps into shots.
    const shots: Shot[] = []; // The pieces.
    let at = PLACE.shop.clone(), t = 0, no = 0; // Start in the shop, at zero seconds, before the first try.
    steps.forEach((s, i) => { // One step after the other.
      if (s.type !== "step") return; // Messages are in the list, they move no card.
      if (s.to_state === "INITIATED") no++; // Another try.
      for (const leg of legs({ ...s, attempt_no: no }, at, 20)) { // The same ways as in the live town.
        const time = leg.time * 1.35; // A little slower than live.
        shots.push({ leg, step: i, from: t, to: t + time, unknown: s.to_state === "UNKNOWN" }); // Add the piece.
        t += time; // The next one starts later.
        at = endOf(leg).clone(); // And where this one ended.
      }
      t += s.to_state === "UNKNOWN" ? 2.6 : 1.1; // Time to read the caption.
    });
    return { shots, total: t, t: 0, playing: false, speed: 1 }; // Ready to play.
  }
  play(story: Story) { // Starts a replay.
    const reel = this.cast(story.steps); // Make the pieces.
    if (!reel.shots.length) return; // Nothing to show.
    this.star = null; // Do not follow a live card.
    this.pinned = true; // Stay here.
    this.release(); // The automatic camera.
    this.reel = { // Remember everything.
      ...reel,
      playing: true, // Start at once.
      title: title({ amount: story.payment.amount_paise, method: story.payment.method }), // The sign.
      id: story.payment.id // For the link.
    };
  }
  tell(at: number | null) { // The story on the front page. at = its time in seconds. null = leave the story.
    const before = this.tale; // The time of the last call.
    if (at === before) return; // Nothing changed.
    this.tale = at; // Remember it.
    if (at === null || before === null) { // It starts or ends.
      this.stop(); // End replays.
      this.release(); // The film moves the camera.
      this.orbit.enabled = at === null; // No dragging during the story.
      this.parcels.show(at === null); // The kid is the only payment in the story.
      if (at === null) this.normal(); // Back to daylight.
      this.resize(); // The text needs its space.
    } else {
      const passed = (moment: number) => before < moment && at >= moment; // Did we just pass this moment?
      if (passed(SAVED)) this.gate.scan(); // The database light.
      if (passed(PICKED)) this.hub.send(HERO); // The router's arrow.
      if (passed(PAID)) this.vault.hit(); // The vault's wheel.
    }
  }
  private normal() { // Daylight, and no actors.
    this.frame3 = null; // No film picture.
    this.towers.find((t) => t.name === HERO)!.snapped = false; // Repair the antenna.
    this.weigh(false, null); // Empty the scale.
    this.kid.group.visible = this.copy.group.visible = this.beam.visible = false; // Hide the actors.
    this.light(0); // Daylight.
  }
  private light(night: number) { // 0 = day, 1 = night.
    this.night = night; // Remember it for the town.
    this.scene.fog!.color.lerpColors(DAY.sky, NIGHT.sky, night); // The mist gets the colour of the sky.
    this.sun.intensity = DAY.sun + (NIGHT.sun - DAY.sun) * night; // The sun fades.
    this.air.intensity = DAY.air + (NIGHT.air - DAY.air) * night; // The soft light fades a little.
    this.lamp.intensity = 70 * night; // The lamp gets brighter.
  }
  private act() { // Puts everything where the film wants it now.
    const f = this.frame3 = film(this.tale!, this.size.w / this.size.h), // Ask the film for this moment.
      { kid, copy } = f, // The two actors.
      run = this.still ? 0 : 1; // Without motion nobody swings their arms.
    this.kid.pose(kid.at, kid.turn, kid.run * run, kid.step, { huss: f.huss, beat: this.still ? 0 : f.beat }); // Place the kid.
    this.kid.paint(f.color); // The colour of its card.
    this.copy.pose(copy.at, copy.turn, copy.run * run, copy.step, { size: copy.size }); // Place the copy.
    this.lamp.position.set(kid.at.x + Math.cos(kid.turn) * 2, kid.at.y + 4.4, kid.at.z - Math.sin(kid.turn) * 2); // In front of its face.
    // The lamp grows out of the ground when it gets dark.
    this.beam.visible = f.night * f.beam > 0.03; // Only when it is dark enough.
    this.beam.position.set(kid.at.x, 0, kid.at.z); // Above the kid.
    this.beam.scale.y = Math.max(0.01, f.night * f.beam); // It grows with the darkness.
    this.towers.find((t) => t.name === HERO)!.snapped = f.snapped; // The broken antenna.
    this.weigh(f.count, f.weighed ? [49900, 49900] : null); // The money check with the ₹499 of the story.
    this.light(f.night); // Day or night.
    this.aimAt(f.shift, f.lift); // Leave space for the text.
  }
  pause(yes: boolean) { // yes = pause, no = go on.
    if (this.reel) { // Only with a replay.
      this.reel.playing = !yes; // Remember it.
      if (!yes && this.reel.t >= this.reel.total) this.reel.t = 0; // At the end: from the start again.
    }
  }
  pace(speed: number) { if (this.reel) this.reel.speed = speed; } // Slow, normal or fast.
  seek(part: number) { if (this.reel) { // Goes to any moment. 0 = start, 1 = end.
    this.reel.t = part * this.reel.total; // Part -> seconds.
    this.told = 0; // Tell React at once.
  } }
  jump(step: number) { // Goes to one saved step.
    const s = this.reel?.shots.find((x) => x.step >= step); // The first piece of that step.
    if (s) { // Found it.
      this.reel!.t = s.from; // Go there,
      this.told = 0; // and tell React at once.
    }
  }
  private stop() { // Ends replays and following.
    this.reel = null; // No replay.
    this.pinned = false; // Free to leave.
    this.star = null; // Nobody to follow.
    this.hero.visible = false; // Hide the big card.
    this.parcels.dim = 0; // Show the others normally.
  }

  private roll(dt: number): THREE.Vector3 | null { // One frame of a replay.
    const r = this.reel!; // The ! tells TypeScript that there is one.
    if (r.playing) r.t = Math.min(r.total, r.t + dt * r.speed); // Move on, but not past the end.
    let now = r.shots[0]; // Find the piece we are in:
    for (const s of r.shots) if (s.from <= r.t) now = s; // the last one that has begun.
    along(now.leg, ease(clamp((r.t - now.from) / (now.to - now.from))), this.hero.position); // Put the card on its way.
    if (now.unknown && r.t > now.to) this.hero.position.y += Math.sin(this.time * 2.4) * 0.3; // An unknown result bobs in the air.
    (this.hero.material as THREE.MeshLambertMaterial).color.lerp(new THREE.Color(now.leg.color), near(6, dt)); // Glide to the new colour.
    this.hero.visible = !(now.leg.gone && r.t >= now.to); // Hide it when it has left.
    this.hero.rotation.y = now.unknown ? this.time : 0; // It turns while nobody knows.
    this.speak(r.id, r.title, now.leg.say); // Say what happens.
    // The end.
    if (r.playing && r.t >= r.total) {
      r.playing = false; // Stop,
      this.told = 0; // and tell React.
    }
    if (this.time - this.told > 0.1) { // Ten times a second is enough for the bar.
      this.told = this.time; // Remember when.
      this.events.reel({ step: now.step, part: r.t / r.total, playing: r.playing }); // Where we are.
    }
    return now.unknown ? this.hero.position : null; // The drone flies there.
  }

  // ---------- Every frame ----------
  private goal() { // Where the camera should be now.
    const star = this.star ? this.parcels.all.get(this.star) : null, // The payment we follow.
      hero = this.reel ? this.hero.position : star?.seen, // A replay is more important.
      view = VIEW[this.page] ?? VIEW.live; // The camera of this page.
    const far = clamp(1.45 / ((this.size.w - this.side) / this.size.h), 1, 2.1); // Narrow windows need more distance.
    if (hero) { // Follow one payment. Behind the gateways, look from the other side.
      const s = ease(clamp((hero.x - 5) / 9)) - ease(clamp((hero.x - 18.5) / 6)); // And at the vault, back to the front of its door.
      this.lookGo.copy(hero); // Look at it
      this.seatGo.set(hero.x + (-13 + 25 * s) * far, hero.y + 9.5 * far, hero.z + 14 * far); // from the side.
    } else if (this.focus) { // A bank has just broken.
      const z = laneZ(this.focus.gateway); // Its row.
      this.lookGo.set(6, 3.4, z); // Look at the middle of the building
      this.seatGo.set(6 - 22 * far, 13 * far, z + 15 * far); // from the front.
    } else if (this.page === "break" && this.aim) { // One bank was chosen.
      const z = laneZ(this.aim); // Its row.
      this.lookGo.set(7, 4.2, z); // Look a little higher
      this.seatGo.set(7 - 23 * far, 14 * far, z + 14 * far); // from the front.
    } else { // Nothing special: the camera of the page.
      const sway = this.still ? 0 : Math.sin(this.time * 0.12) * 0.14, { x, y, z } = view.off; // A slow drift, so the scene never looks frozen.
      this.lookGo.copy(view.look); // Look at its middle
      this.seatGo.set(x * Math.cos(sway) - z * Math.sin(sway), y, x * Math.sin(sway) + z * Math.cos(sway)) // from a place that slowly swings,
        .multiplyScalar(far) // further away in narrow windows.
        .add(view.look);
    }
  }

  private direct(dt: number) { // The automatic camera: overview, one payment, overview.
    if (this.focus && this.time > this.focus.until) { // Seen long enough.
      this.focus = null; // Go back,
      this.calm = 3; // and rest for three seconds.
    }
    const p = this.star ? this.parcels.all.get(this.star) : null; // The payment we follow.
    // The payment is gone or resting.
    if (this.star && !this.pinned
      && (this.focus || !p || (!p.todo.length && p.rest > (p.state === "UNKNOWN" ? 7 : 2.6)))) {
      this.star = null; // Leave it,
      this.calm = 6; // and rest for six seconds.
    }
    if (!this.star && !this.focus) this.calm -= dt; // The rest gets shorter.
  }

  private speak(id: string, name: string, text: string) { // Changes the caption only when it is new.
    if (this.said === id + text) return; // Nothing new.
    this.said = id + text; // Remember it.
    this.events.say(text ? { id, title: name, text } : null); // Tell React.
  }

  private eye = v(0, 0, 0); // Where the camera is.
  private eyeSpeed = v(0, 0, 0); // How fast it moves.
  private lookSpeed = v(0, 0, 0); // How fast its view moves.
  private tick = (now: number) => { // Runs before each new picture, about 60 times a second.
    this.frame = requestAnimationFrame(this.tick); // Ask for the next one.
    const dt = clamp((now - this.last) / 1000 || 0.016, 0, 0.1); // Seconds since the last picture. At most 0.1, so a pause makes no jump.
    this.slow += ((now - this.last > 30 && now - this.last < 110 ? 1 : 0) - this.slow) * 0.02; // Share of slow frames.
    // Too slow for this computer: draw fewer pixels.
    if (this.slow > 0.6 && this.sharp > 0.7) {
      this.sharp *= 0.8; // A fifth less,
      this.slow = 0; // and start counting again.
      this.renderer.setPixelRatio(this.sharp); // Set the number of pixels.
      this.resize(); // Apply it.
    }
    this.last = now; // Remember the time.
    this.time += dt; // The clock goes on.

    for (const t of this.towers) { // The banks:
      this.shake = Math.max(this.shake, t.update(dt)); // a falling one shakes the ground,
      if (t.moving) this.renderer.shadowMap.needsUpdate = true; // and needs new shadows.
    }
    for (const b of this.belts) b.update(dt, false); // Everything that moves gets the time that passed: the roads,
    this.hub.update(dt); // the router,
    this.gate.update(dt); // the database,
    this.kafka.update(dt); // Kafka,
    this.redis.update(dt); // Redis,
    this.vault.update(dt); // the vault,
    this.scale.update(dt, this.time); // the scale,
    this.track.update(dt); // the experiment,
    this.bits.update(dt); // sparks and smoke,
    this.parcels.update(dt, this.star); // the cards,
    this.town.update(this.time, this.night, this.frame3?.cheer ?? 0, this.still, this.camera.position); // and the town.
    if (this.tale !== null) this.act(); else this.direct(dt); // Story or live?
    if (this.born < 2.4 || this.still) this.rise(dt); // At the start the banks grow out of the ground.

    const asked = this.frame3?.asked // A place the drone must fly to,
      ? this.kid.group.position.clone().add(v(0, 2.2, 0)) // in the story
      : this.reel ? this.roll(dt) : null, // or in a replay.
      star = this.star ? this.parcels.all.get(this.star) : null; // The payment we follow.
    if (!this.reel) this.speak(star?.id ?? "", star ? title(star) : "", star?.say ?? ""); // The words for it.
    // The payment that waits longest for an answer.
    const lost = asked
      ?? (this.tale !== null
        ? null
        : [...this.parcels.all.values()].find((p) => p.state === "UNKNOWN" && !p.todo.length)?.at ?? null);
    this.drone.update(dt, this.time, lost); // Send the drone there.
    this.parcels.dim += ((this.reel || star ? 1 : 0) - this.parcels.dim) * near(3, dt); // The other cards fade.
    this.halo.visible = !!star && star.size > 0.3; // The ring below the followed card.
    if (star) { // If there is one:
      this.halo.position.copy(star.seen); // follow it,
      this.halo.scale.setScalar(1 + 0.12 * Math.sin(this.time * 5)); // and make the ring beat like a heart.
    }

    // The film moves the camera itself.
    if (this.frame3) {
      this.camera.position.copy(this.frame3.eye); // Where it stands,
      this.camera.lookAt(this.frame3.look); // and where it looks.
      this.eye.copy(this.frame3.eye); // Remember both, so the live camera starts from here.
      this.look.copy(this.frame3.look); // The same for the view.
      this.eyeSpeed.set(0, 0, 0); // And without speed.
      this.lookSpeed.set(0, 0, 0); // The same for the view.
    }
    else if (this.free) { // The person moves the camera.
      this.orbit.update(); // Do what the hand says.
      this.look.copy(this.orbit.target); // Remember where it looks,
      this.eye.copy(this.camera.position); // where it is,
      this.eyeSpeed.set(0, 0, 0); // and that it has no speed.
      this.lookSpeed.set(0, 0, 0); // The same for the view.
    }
    else { // The automatic camera.
      this.goal(); // Where should it be?
      if (this.still) { // Less motion: jump there.
        this.eye.copy(this.seatGo); // The place.
        this.look.copy(this.lookGo); // The view.
      }
      else { // Otherwise glide.
        if (this.eye.lengthSq() === 0) this.eye.copy(this.camera.position); // The first time: start where the camera is.
        const quick = this.star || this.reel ? 0.75 : 1.15; // Following is quicker.
        glide(this.eye, this.seatGo, this.eyeSpeed, quick, dt); // The place.
        glide(this.look, this.lookGo, this.lookSpeed, quick * 0.8, dt); // The view arrives a little earlier.
      }
      this.camera.position.copy(this.eye); // Put it there.
      if (this.shake > 0.01 && !this.still) // Shake it, if a bank falls.
        this.camera.position.add(v(Math.sin(now * 0.09), Math.sin(now * 0.11), 0).multiplyScalar(this.shake * 0.4)); // Two fast waves.
      this.camera.lookAt(this.look); // And look.
    }
    this.shake -= this.shake * near(4.5, dt); // The shaking fades.
    this.renderer.render(this.scene, this.camera); // Draw the picture.
    this.place(star || this.reel); // And the signs over it.
  };
  private rise(dt: number) { // When the page opens, the bank buildings pop out of the ground, one after the other.
    this.born = this.still ? 9 : this.born + dt; // How long it has been going on.
    // Goes a little too high, then settles.
    this.towers.forEach((t, i) => {
      const x = clamp((this.born - 0.25 - i * 0.16) / 0.8) - 1; // Each bank starts a little later. x goes from -1 to 0.
      t.group.scale.y = Math.max(0.001, 1 + 2.4 * x * x * x + 1.4 * x * x); // The height.
    });
    this.renderer.shadowMap.needsUpdate = true; // The shadows grow too.
  }

  // ---------- Labels, clicks and size ----------
  private label(key: string, at: () => THREE.Vector3, gateway = "", pages?: string[]) { // Makes one sign.
    const el = document.createElement(gateway ? "button" : "span"); // A gateway sign is a button. The others are only text.
    el.className = "sign"; // The look comes from style.css.
    if (gateway) el.addEventListener("click", () => this.events.pick("gateway", gateway)); // Also works with the keyboard.
    this.host.append(el); // Put it over the picture.
    this.labels.set(key, { el, at, pages }); // Keep it.
    return el; // Hand it back, so the caller can write on it.
  }
  private place(star: unknown) { // Moves each label over its building.
    // Signs are smaller on phones.
    const close = !!star || !!this.focus, // The camera is near something.
      taken: { x: number; y: number }[] = [], // Places that are used.
      wide = this.size.w < 960 ? 64 : 92, // Width of a sign,
      high = this.size.w < 960 ? 28 : 40, // and its height.
      tale = this.frame3?.shot; // The film decides which signs it wants.
    for (const [key, l] of this.labels) { // Every sign:
      const p = l.at().project(this.camera), gatewayLabel = GATEWAYS.includes(key); // its place on the screen, from -1 to 1.
      const page = tale // Does it belong to this moment?
        ? (key === "star" ? !!tale.tag : !!tale.sign && key.startsWith(tale.sign))
        : key === "star"
          ? !!star
          : gatewayLabel
            ? !["money", "experiments"].includes(this.page) || close
            : l.pages!.includes(this.page) && !close;
      // Not behind the camera, not outside, not empty.
      const show = page && p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1 && !!l.el.textContent;
      l.el.style.visibility = show ? "visible" : "hidden"; // Show or hide it.
      if (!show) continue; // Done with this one.
      const x = ((p.x + 1) / 2) * this.size.w; // From -1..1 to pixels.
      let y = ((1 - p.y) / 2) * this.size.h; // The same, but the screen counts from the top.
      if (gatewayLabel) { // Two gateway signs never cover each other: the nearest stays, the ones behind move up.
        for (const t of taken) if (Math.abs(t.x - x) < wide && Math.abs(t.y - y) < high) y = t.y - high; // Move up.
        y = Math.max(y, high + 4); // But not out of the picture.
        taken.push({ x, y }); // This place is used now.
      // Gateways go first.
      } else if (key !== "star" && taken.some((t) => Math.abs(t.x - x) < wide && Math.abs(t.y - y) < high))
        l.el.style.visibility = "hidden"; // No room for this one.
      l.el.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`; // Move it there. transform is the fast way.
    }
    const tag = this.labels.get("star")!.el, // The sign of the chosen payment.
      name = this.tale !== null // What it should say.
        ? "Example payment, ₹499"
        : this.reel?.title ?? (this.star ? title(this.parcels.all.get(this.star) ?? { amount: 0, method: "" }) : "");
    if (tag.textContent !== name) tag.textContent = name; // Only write when it changes.
  }
  private clicks() { // Clicks on the 3D picture.
    const canvas = this.renderer.domElement, // The picture.
      ray = new THREE.Raycaster(), // A ray from the eye through the pointer.
      point = new THREE.Vector2(), // The pointer, from -1 to 1.
      start = new THREE.Vector2(); // Where the finger went down.
    const under = (e: PointerEvent): ["gateway" | "payment", string] | null => { // What is under the pointer?
      const r = canvas.getBoundingClientRect(); // Where the picture is on the screen.
      ray.setFromCamera( // Aim the ray.
        point.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), // Pixels -> -1 to 1.
        this.camera
      );
      const parcel = this.parcels.pick(ray); // Cards are small, so they come first.
      if (parcel) return ["payment", parcel]; // It is a card.
      const hit = ray.intersectObjects(this.towers.map((t) => t.group), true)[0]; // Otherwise a bank?
      return hit?.object.userData.gateway ? ["gateway", hit.object.userData.gateway] : null; // userData holds its name.
    };
    let last = 0; // The time of the last look.
    canvas.addEventListener("pointerdown", (e) => start.set(e.clientX, e.clientY)); // Remember where it began.
    // A click, not a drag.
    canvas.addEventListener("pointerup", (e) => {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) { // It moved less than 5 pixels.
        const hit = under(e); // What was hit?
        if (hit) this.events.pick(...hit); // Tell React.
      }
    });
    canvas.addEventListener("pointermove", (e) => { // The hand over things that can be clicked.
      if (e.buttons || e.timeStamp - last < 90) return; // Not while dragging, and not more often than every 90 milliseconds.
      last = e.timeStamp; // Remember the time.
      canvas.style.cursor = under(e) ? "pointer" : "grab"; // Change the pointer.
    });
  }
  private resize() { // The window changed.
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight); // The new size, at least 1.
    this.size = { w, h }; // Remember it.
    this.renderer.setSize(w, h); // Resize the picture.
    this.renderer.setScissor(0, 0, Math.max(1, w - this.side + 2), h); // The part that is not covered by the panel.
    this.camera.aspect = w / h; // Keep the right proportions.
    this.aimAt(0, 0); // No extra space for text.
  }
  private aimAt(shift: number, lift: number) { // Moves the centre of the picture away from the text. shift and lift are only used by the story.
    const { w, h } = this.size, phone = w < 960; // Phones show the text below instead of beside.
    // Slide the picture sideways or up.
    this.camera.setViewOffset(w, h, this.side / 2 - (phone ? 0 : shift * w * 0.2), phone ? lift * h * 0.17 : 0, w, h);
    this.camera.updateProjectionMatrix(); // Apply it.
  }
  dispose() { // Clean-up when the page goes away.
    cancelAnimationFrame(this.frame); // Stop drawing.
    clearTimeout(this.cut); // Cancel the timer.
    this.watch.disconnect(); // Stop measuring.
    this.orbit.dispose(); // Stop listening.
    this.renderer.dispose(); // Free the graphics memory.
    this.host.replaceChildren(); // Remove the picture and the signs.
  }
}
