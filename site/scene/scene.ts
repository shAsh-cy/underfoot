import type { MountScene } from './contract.ts';

/** Placeholder: accepts every call and draws nothing. */
export const mountScene: MountScene = ({ onPhase }) => ({
  show: () => onPhase('standing'),
  stage: () => onPhase('building'),
  pull: () => onPhase('fallen'),
  restore: () => onPhase('standing'),
  setGravity: () => undefined,
  select: () => undefined,
  destroy: () => undefined,
});
