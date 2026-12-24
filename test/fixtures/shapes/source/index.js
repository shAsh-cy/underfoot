import * as everything from "./middle.js";
import { low } from "./middle.js";
export { again, other } from "./middle.js";
export { everything };
export function run(a) {
  return low(a);
}
export default function main(a) {
  return run(a);
}
export class Job {
  start() {
    return run("1");
  }
  stop() {
    return "stop";
  }
}
