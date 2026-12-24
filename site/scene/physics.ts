/** The only file that loads matter-js. It is imported on demand, so the first load stays small. */
import type { IEventCollision, Body as MatterBody, Engine as MatterEngine, Pair } from 'matter-js';
import Body from 'matter-js/src/body/Body.js';
import Composite from 'matter-js/src/body/Composite.js';
import Engine from 'matter-js/src/core/Engine.js';
import Events from 'matter-js/src/core/Events.js';
import Bodies from 'matter-js/src/factory/Bodies.js';
import type { Actor, CreateWorld, FallPlan, Hit, Role, World } from './fall.ts';
import { MOST_TURN } from './fall.ts';
import { STEP_MS } from './frames.ts';
import type { Pose } from './geometry.ts';

const GRAVITY = 1.15;
const PULL = 0.001;
const AIR = 0.006;
/** Without gravity the air is thicker, and blocks move away from their middle and up a little. */
const FLOATING_AIR = 0.024;
const DRIFT = 0.022;
const RISE = 1.5;
const FASTEST = 26;
/** From this turn on a block is pushed back, so that it cannot rest on its short side. */
const RIGHTING = 1.15;
const HIT_SPEED = 3.2;
const WALL = 400;
/** Blocks stay this far from the sides, because corners sink into walls a little. */
const MARGIN = 7;

/** Blocks in the structure and blocks in front of it do not touch each other. */
const LAYERS: Readonly<Record<Role, number>> = { loose: 1, still: 1, front: 2 };

function random(seed: number): () => number {
  let state = seed * 7919;
  return () => {
    state = (state * 16_807) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

interface Side {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly layer: number;
  readonly friction: number;
}

const TURF = 'turf';

function wall({ x, y, width, height, layer, friction }: Side): MatterBody {
  const collisionFilter = { category: layer, mask: layer };
  const label = friction > 0 ? TURF : 'side';
  return Bodies.rectangle(x, y, width, height, {
    isStatic: true,
    friction,
    label,
    collisionFilter,
  });
}

/** The sides are smooth. Nothing is drawn there, so a block must slide down and not hang. */
function walls({ width, height, ground, floor }: FallPlan): readonly MatterBody[] {
  const flat = { x: width / 2, width: width * 3, height: WALL, friction: 0.9 };
  const side = { y: height / 2, width: WALL, height: height * 4, layer: 3, friction: 0 };
  return [
    wall({ ...flat, y: ground + WALL / 2, layer: 1 }),
    wall({ ...flat, y: floor + WALL / 2, layer: 2 }),
    wall({ ...flat, y: -WALL / 2, layer: 3, friction: 0 }),
    wall({ ...side, x: MARGIN - WALL / 2 }),
    wall({ ...side, x: width - MARGIN + WALL / 2 }),
  ];
}

function bodyOf({ box, role }: Actor): MatterBody {
  const layer = LAYERS[role];
  return Bodies.rectangle(box.x, box.y, box.width, box.height, {
    angle: box.angle,
    isStatic: role === 'still',
    friction: 0.34,
    frictionStatic: 0.45,
    frictionAir: AIR,
    restitution: 0.2,
    density: 0.002,
    chamfer: { radius: 6, quality: 2 },
    collisionFilter: { category: layer, mask: layer },
  });
}

interface Push {
  readonly side: number;
  readonly force: number;
  readonly drift: number;
  readonly next: () => number;
}

/** The first movement after the change is out. Higher blocks move faster, as in a real topple. */
function push(actor: Actor, body: MatterBody, { side, force, drift, next }: Push): void {
  if (actor.role === 'front') {
    Body.setVelocity(body, { x: drift, y: -6.5 });
    Body.setAngularVelocity(body, (next() - 0.5) * 0.015);
  } else if (actor.role === 'loose') {
    const sideways = 1.2 + next() * (1.1 + actor.height * 0.75);
    Body.setVelocity(body, { x: side * sideways * force, y: -next() * 1.5 });
    Body.setAngularVelocity(body, side * (0.012 + next() * 0.05) * force);
  }
}

function middleOf(bodies: readonly MatterBody[]): { readonly x: number; readonly y: number } {
  const count = Math.max(1, bodies.length);
  const sum = (side: 'x' | 'y'): number =>
    bodies.reduce((total, { position }) => total + position[side], 0);
  return { x: sum('x') / count, y: sum('y') / count };
}

const normal = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Keeps every name readable: a block that turns too far is turned back. */
function keepReadable(body: MatterBody): void {
  const turn = normal(body.angle);
  if (Math.abs(turn) < RIGHTING) return;
  const back = -Math.sign(turn);
  if (body.angularVelocity * back < 0.03) Body.setAngularVelocity(body, back * 0.03);
  if (Math.abs(turn) > MOST_TURN) Body.setAngle(body, Math.sign(turn) * MOST_TURN);
}

function keepSlow(body: MatterBody): void {
  if (body.speed <= FASTEST) return;
  const share = FASTEST / body.speed;
  Body.setVelocity(body, { x: body.velocity.x * share, y: body.velocity.y * share });
}

class MatterWorld implements World {
  readonly #engine = Engine.create({ gravity: { x: 0, y: GRAVITY, scale: PULL } });
  readonly #moving = new Map<string, MatterBody>();
  readonly #front: MatterBody[] = [];
  readonly #keys = new Map<number, string>();
  #hits: readonly Hit[] = [];
  #held: { readonly body: MatterBody; x: number; y: number } | null = null;

  constructor(plan: FallPlan, seed: number, held: string | null) {
    const next = random(seed);
    const free = next() < 0.5 ? -1 : 1;
    const drift = (next() - 0.5) * 0.8;
    const shove: Push = {
      side: plan.side === 0 ? free : plan.side,
      force: 0.7 + next() * 0.8,
      drift,
      next,
    };
    for (const actor of plan.actors) {
      const body = bodyOf(actor);
      this.#keys.set(body.id, actor.key);
      if (actor.role !== 'still') this.#moving.set(actor.key, body);
      if (actor.role === 'front') this.#front.push(body);
      if (actor.key !== held) push(actor, body, shove);
      Composite.add(this.#engine.world, body);
    }
    Composite.add(this.#engine.world, [...walls(plan)]);
    // The event comes before the impact is resolved, so it still has the speed of the landing.
    Events.on(this.#engine, 'collisionStart', ({ pairs }: IEventCollision<MatterEngine>) => {
      this.#hits = pairs.flatMap((pair) => this.#hitsOf(pair));
    });
  }

  readonly step = (): readonly Hit[] => {
    this.#pullHeld();
    this.#pullDown();
    this.#hits = [];
    Engine.update(this.#engine, STEP_MS);
    for (const body of this.#moving.values()) {
      keepReadable(body);
      keepSlow(body);
    }
    return this.#hits;
  };

  readonly poses = (): ReadonlyMap<string, Pose> =>
    new Map(
      [...this.#moving].map(([key, { position, angle }]) => [
        key,
        { x: position.x, y: position.y, angle },
      ]),
    );

  readonly motion = (): number =>
    Math.max(
      this.#held === null ? 0 : 1,
      ...[...this.#moving.values()].map((body) => Math.max(body.speed, body.angularSpeed * 30)),
    );

  /** Off, the loose blocks drift apart around their middle until the air stops them. */
  readonly setGravity = (on: boolean): void => {
    this.#engine.gravity.y = on ? GRAVITY : 0;
    const bodies = [...this.#moving.values()].filter((body) => !this.#front.includes(body));
    const middle = middleOf(bodies);
    for (const body of bodies) {
      body.frictionAir = on ? AIR : FLOATING_AIR;
      if (on) continue;
      const [x, y] = [body.position.x - middle.x, body.position.y - middle.y];
      Body.setVelocity(body, { x: x * DRIFT, y: y * DRIFT - RISE });
      Body.setAngularVelocity(body, -normal(body.angle) * 0.016);
    }
  };

  readonly hold = (key: string | null, x: number, y: number): void => {
    const body = key === null ? undefined : this.#moving.get(key);
    this.#held = body === undefined ? null : { body, x, y };
  };

  /** The change lies in front of the scene, and stays there when the gravity is off. */
  #pullDown(): void {
    if (this.#engine.gravity.y !== 0) return;
    for (const body of this.#front) body.force.y += body.mass * GRAVITY * PULL;
  }

  #pullHeld(): void {
    if (this.#held === null) return;
    const { body, x, y } = this.#held;
    const toward = (distance: number): number => Math.max(-24, Math.min(24, distance * 0.3));
    Body.setVelocity(body, { x: toward(x - body.position.x), y: toward(y - body.position.y) });
    Body.setAngularVelocity(body, body.angularVelocity * 0.86);
  }

  #hitsOf({ bodyA, bodyB }: Pair): readonly Hit[] {
    const speed = Math.hypot(
      bodyA.velocity.x - bodyB.velocity.x,
      bodyA.velocity.y - bodyB.velocity.y,
    );
    if (speed < HIT_SPEED) return [];
    const keys = [bodyA, bodyB].map(({ id }) => this.#keys.get(id));
    const onTurf = bodyA.label === TURF || bodyB.label === TURF;
    return keys.flatMap((key) =>
      key !== undefined && this.#moving.has(key) ? [{ key, speed, onTurf }] : [],
    );
  }
}

export const createWorld: CreateWorld = (plan, seed, held) => new MatterWorld(plan, seed, held);
