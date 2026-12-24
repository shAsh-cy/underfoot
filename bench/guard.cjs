/**
 * Loaded before a covered script. Coverage needs the inspector, and with the inspector a
 * package could leave the permission model, so its public door is closed first. Node writes the
 * coverage through an internal door that this does not touch.
 */
const inspector = require('node:inspector');
const { syncBuiltinESMExports } = require('node:module');

const refuse = () => {
  throw new Error('the inspector is off');
};

for (const key of Object.keys(inspector)) {
  Object.defineProperty(inspector, key, { value: refuse, writable: false, configurable: false });
}
syncBuiltinESMExports();
