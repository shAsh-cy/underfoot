/** The parts of matter-js that the scene uses, so that the rest stays out of the bundle. */
declare module 'matter-js/src/core/Engine.js' {
  import { Engine } from 'matter-js';
  export = Engine;
}
declare module 'matter-js/src/body/Body.js' {
  import { Body } from 'matter-js';
  export = Body;
}
declare module 'matter-js/src/body/Composite.js' {
  import { Composite } from 'matter-js';
  export = Composite;
}
declare module 'matter-js/src/factory/Bodies.js' {
  import { Bodies } from 'matter-js';
  export = Bodies;
}
declare module 'matter-js/src/core/Events.js' {
  import { Events } from 'matter-js';
  export = Events;
}
