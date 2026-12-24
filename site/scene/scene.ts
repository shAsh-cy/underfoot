/** Mounts the scene in a host element. The pages use only this function and the contract. */
import type { MountScene, Scene, SceneOptions } from './contract.ts';
import { LiveScene } from './live.ts';
import { type PageWindow, surroundingsOf } from './surroundings.ts';

/** Pauses while nobody can see the scene, and lays it out again when its size changes. */
function watch(host: HTMLElement, window: PageWindow, scene: LiveScene): () => void {
  const { document } = window;
  let inView = true;
  const update = (): void => scene.setVisible(inView && !document.hidden);
  const views = new window.IntersectionObserver((entries) => {
    inView = entries.at(-1)?.isIntersecting ?? true;
    update();
  });
  let known = `${host.clientWidth} ${host.clientHeight}`;
  const sizes = new window.ResizeObserver(() => {
    const size = `${host.clientWidth} ${host.clientHeight}`;
    if (size !== known) scene.resize();
    known = size;
  });
  views.observe(host);
  sizes.observe(host);
  document.addEventListener('visibilitychange', update);
  return () => {
    views.disconnect();
    sizes.disconnect();
    document.removeEventListener('visibilitychange', update);
  };
}

export const mountScene: MountScene = (options: SceneOptions): Scene => {
  const { host } = options;
  const window = (host.ownerDocument.defaultView ?? globalThis) as PageWindow;
  host.classList.add('scene');
  host.setAttribute('role', 'img');
  const scene = new LiveScene(options, surroundingsOf(host, window));
  const forget = watch(host, window, scene);
  return {
    show: scene.show,
    stage: scene.stage,
    pull: scene.pull,
    restore: scene.restore,
    setGravity: scene.setGravity,
    select: scene.select,
    destroy: () => {
      forget();
      scene.destroy();
    },
  };
};
