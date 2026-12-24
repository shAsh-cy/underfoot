import { arch, cpus, release, type } from 'node:os';
import type { Stamp } from './contract.ts';

/** What `Stamp` needs from the machine. It has no host name and no user name on purpose. */
export interface MachineFacts {
  readonly now: Date;
  readonly processor: string;
  readonly cores: number;
  readonly system: string;
  readonly node: string;
}

function machineFacts(): MachineFacts {
  const processors = cpus();
  return {
    now: new Date(),
    processor: processors[0]?.model ?? 'unknown processor',
    cores: processors.length,
    system: `${type()} ${release()} ${arch()}`,
    node: process.version,
  };
}

/** Says when and where a measurement was made. */
export function stamp(facts: MachineFacts = machineFacts()): Stamp {
  const processor = facts.processor.replace(/\s+/g, ' ').trim();
  return {
    date: facts.now.toISOString().slice(0, 10),
    machine: `${processor}, ${facts.cores} logical cores, ${facts.system}`,
    node: facts.node,
  };
}
