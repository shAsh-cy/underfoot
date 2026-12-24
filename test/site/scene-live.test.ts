import { beforeAll, describe, expect, it } from 'vitest';
import { mount, placeOf, press, standing, structureOf } from './scene-mounted.ts';

/** The scene loads the physics in real time, which the clock of the fake page does not see. */
beforeAll(async () => {
  await import('../../site/scene/physics.ts');
});

describe('building', () => {
  it('describes the picture and lands every block', async () => {
    const { host, phases } = await standing('reaches');
    expect(host.attributes.get('role')).toBe('img');
    expect(host.attributes.get('aria-label')).toContain('2 of 3 calls stand on parse()');
    expect(host.querySelectorAll('.block')).toHaveLength(10);
    expect(phases).toEqual(['building', 'standing']);
  });

  it('ends at once on the next key', async () => {
    const { page, scene, phases } = mount();
    scene.show(structureOf('reaches'));
    await page.advance(50);
    expect(phases).toEqual(['building']);
    page.events.send('keydown');
    await page.advance(0);
    expect(phases).toEqual(['building', 'standing']);
  });

  it('adds one blank block for each stage of a check', async () => {
    const { page, scene, host } = mount();
    const counts: number[] = [];
    for (const stage of ['fetched', 'read', 'compared', 'walked'] as const) {
      scene.stage(stage);
      await page.advance(100);
      counts.push(host.querySelectorAll('.block').length);
    }
    expect(counts).toEqual([1, 2, 3, 4]);
    expect(host.querySelectorAll('.changed')).toHaveLength(0);
  });

  it('shows only the last of two results', async () => {
    const { page, scene, host, phases } = mount();
    scene.show(structureOf('reaches'));
    await page.advance(100);
    scene.show(structureOf('unchanged'));
    await page.advance(2000);
    expect(host.querySelectorAll('.block')).toHaveLength(3);
    expect(phases).toEqual(['building', 'building', 'standing']);
  });
});

describe('pulling', () => {
  it('drops what stood on the change, and only that', async () => {
    const { page, scene, phases, block } = await standing('reaches');
    const before = new Map(
      ['glob.ts:12', 'watch.ts:40', 'scan()'].map((name) => [name, placeOf(block(name))]),
    );
    scene.pull();
    await page.advance(12_000);
    expect(phases).toEqual(['building', 'standing', 'falling', 'fallen']);
    expect(placeOf(block('glob.ts:12'))).not.toBe(before.get('glob.ts:12'));
    expect(placeOf(block('watch.ts:40'))).toBe(before.get('watch.ts:40'));
    expect(placeOf(block('scan()'))).toBe(before.get('scan()'));
    expect(block('glob.ts:12').classList.contains('is-fallen')).toBe(true);
    expect(block('watch.ts:40').classList.contains('is-fallen')).toBe(false);
  });

  it('raises dust where a block lands on the turf, and clears it away', async () => {
    const { page, scene, host } = await standing('reaches');
    scene.pull();
    let most = 0;
    for (let time = 0; time < 12_000; time += 100) {
      await page.advance(100);
      most = Math.max(most, host.querySelectorAll('.puff').length);
    }
    expect(most).toBeGreaterThanOrEqual(7);
    expect(host.querySelectorAll('.puff')).toHaveLength(0);
  });

  it('stops the clock when all blocks rest', async () => {
    const { page, scene } = await standing('reaches');
    scene.pull();
    await page.advance(15_000);
    expect(page.waiting).toBe(0);
  });

  it('puts every block back', async () => {
    const { page, scene, phases, block } = await standing('reaches');
    const before = placeOf(block('glob.ts:12'));
    scene.pull();
    await page.advance(12_000);
    scene.restore();
    await page.advance(2000);
    expect(phases.slice(-2)).toEqual(['returning', 'standing']);
    expect(placeOf(block('glob.ts:12'))).toBe(before);
    expect(block('glob.ts:12').classList.contains('is-fallen')).toBe(false);
  });

  it('does nothing when there is nothing to pull', async () => {
    const { page, scene, phases } = await standing('unchanged');
    scene.pull();
    scene.restore();
    await page.advance(3000);
    expect(phases).toEqual(['building', 'standing']);
  });

  it('leans over an uncertain link and outlines the empty place', async () => {
    const { page, scene, host, block } = await standing('may_reach');
    const before = placeOf(block('store.ts:3'));
    scene.pull();
    await page.advance(8000);
    expect(placeOf(block('store.ts:3'))).not.toBe(before);
    expect(block('store.ts:3').classList.contains('is-fallen')).toBe(false);
    expect(host.querySelectorAll('.ghost')).toHaveLength(1);
    scene.restore();
    await page.advance(2000);
    expect(host.querySelectorAll('.ghost')).toHaveLength(0);
  });

  it('breaks a missing import without a pull', async () => {
    const { page, phases } = await standing('broken_import');
    await page.advance(9000);
    expect(phases).toEqual(['building', 'standing', 'falling', 'fallen']);
  });
});

describe('with less motion', () => {
  it('fades between standing and fallen, without physics frames', async () => {
    const { page, scene, phases, block, host } = await standing('reaches', { lessMotion: true });
    const before = placeOf(block('glob.ts:12'));
    scene.pull();
    await page.advance(1500);
    expect(phases.at(-1)).toBe('fallen');
    expect(placeOf(block('glob.ts:12'))).not.toBe(before);
    expect(host.querySelectorAll('.block')).toHaveLength(10);
    expect(host.querySelectorAll('.puff')).toHaveLength(0);
    scene.restore();
    await page.advance(1500);
    expect(placeOf(block('glob.ts:12'))).toBe(before);
  });
});

describe('the reader', () => {
  it('picks a block with a short press', async () => {
    const { host, block, picked } = await standing('reaches');
    const [layer] = host.children;
    layer?.send('pointerdown', press(block('scan()')));
    layer?.send('pointerup', press(block('scan()')));
    expect(picked.map(({ label }) => label)).toEqual(['scan()']);
  });

  it('drags the change out by hand, and cannot drag a fixed block', async () => {
    const { page, host, block, phases } = await standing('reaches');
    const [layer] = host.children;
    layer?.send('pointerdown', press(block('scan()')));
    layer?.send('pointermove', press(block('scan()'), 40, 40));
    layer?.send('pointerup', press(block('scan()'), 40, 40));
    expect(phases.at(-1)).toBe('standing');
    layer?.send('pointerover', press(block('parse()')));
    layer?.send('pointerdown', press(block('parse()'), 200, 500));
    layer?.send('pointermove', press(block('parse()'), 180, 540));
    await page.advance(600);
    layer?.send('pointermove', press(block('parse()'), 100, 600));
    await page.advance(600);
    expect(layer?.classList.contains('is-dragging')).toBe(true);
    layer?.send('pointerup', press(block('parse()'), 100, 600));
    await page.advance(12_000);
    expect(layer?.classList.contains('is-dragging')).toBe(false);
    expect(phases).toEqual(['building', 'standing', 'falling', 'fallen']);
  });

  it('holds a block that was dragged before the fall was worked out', async () => {
    const { page, host, block } = await standing('reaches');
    const [layer] = host.children;
    const red = block('parse()');
    layer?.send('pointerdown', press(red, 300, 500));
    layer?.send('pointermove', press(red, 180, 200));
    await page.advance(1500);
    const [, left = '', top = ''] =
      /translate\(([\d.-]+)px, ([\d.-]+)px\)/.exec(placeOf(red)) ?? [];
    const { width = 0, height = 0 } = Object.fromEntries(
      ['width', 'height'].map((name) => [name, Number.parseFloat(red.styles.get(name) ?? '')]),
    );
    expect(Math.abs(Number(left) + width / 2 - 180)).toBeLessThan(12);
    expect(Math.abs(Number(top) + height / 2 - 200)).toBeLessThan(12);
  });

  it('marks the path of one call and stands its tower up again', async () => {
    const { page, scene, host, phases } = await standing('reaches');
    scene.pull();
    await page.advance(12_000);
    scene.select(1);
    await page.advance(2000);
    expect(phases.at(-1)).toBe('standing');
    const marked = host
      .querySelectorAll('.is-marked')
      .map((node) => node.querySelectorAll('.label')[0]?.textContent);
    expect(marked).toEqual(['parse()', 'makeRe()', 'picomatch()', 'isMatch()', 'lint.ts:7']);
    scene.select(null);
    expect(host.querySelectorAll('.is-marked')).toHaveLength(0);
  });

  it('lets blocks float without gravity and fall again with it', async () => {
    const { page, scene, block } = await standing('reaches');
    scene.pull();
    await page.advance(12_000);
    const down = placeOf(block('glob.ts:12'));
    scene.setGravity(false);
    await page.advance(6000);
    const floating = placeOf(block('glob.ts:12'));
    scene.setGravity(true);
    await page.advance(9000);
    expect(floating).not.toBe(down);
    expect(placeOf(block('glob.ts:12'))).not.toBe(floating);
  });
});

describe('the page around it', () => {
  it('pauses while the scene is out of view', async () => {
    const { page, scene, phases } = await standing('reaches');
    scene.pull();
    await page.advance(600);
    page.views[0]?.([{ isIntersecting: false }]);
    await page.advance(9000);
    expect(phases.at(-1)).toBe('falling');
    page.views[0]?.([{ isIntersecting: true }]);
    await page.advance(9000);
    expect(phases.at(-1)).toBe('fallen');
  });

  it('stays down when the size changes, and stands when it stood', async () => {
    const { page, host, scene, phases, block } = await standing('reaches');
    const before = placeOf(block('scan()'));
    host.clientWidth = 700;
    page.sizes[0]?.([]);
    await page.advance(500);
    expect(phases.at(-1)).toBe('standing');
    expect(placeOf(block('scan()'))).not.toBe(before);
    scene.pull();
    await page.advance(12_000);
    host.clientWidth = 600;
    page.sizes[0]?.([]);
    expect(block('glob.ts:12').classList.contains('is-fallen')).toBe(true);
    expect(placeOf(block('glob.ts:12'))).toMatch(/rotate\(-?(?!0\.0000)/);
    await page.advance(5000);
    expect(phases.at(-1)).toBe('fallen');
    expect(block('glob.ts:12').classList.contains('is-fallen')).toBe(true);
  });

  it('lies down at once when a fall that was seen comes back in another structure', async () => {
    const { page, scene, phases, block } = await standing('reaches');
    const stood = placeOf(block('glob.ts:12'));
    scene.pull();
    await page.advance(12_000);
    phases.length = 0;
    scene.show(structureOf('reaches'), true);
    await page.advance(5000);
    expect(phases).toEqual([]);
    expect(placeOf(block('glob.ts:12'))).not.toBe(stood);
    expect(block('glob.ts:12').classList.contains('is-fallen')).toBe(true);
    scene.restore();
    await page.advance(2000);
    expect(phases).toEqual(['returning', 'standing']);
    expect(placeOf(block('glob.ts:12'))).toBe(stood);
  });

  it('leaves out dust and then shadows when frames are slow, and shows the times', async () => {
    const { page, scene, host } = await standing('reaches', { frame: 45, perf: true });
    scene.pull();
    await page.advance(2500);
    expect(host.children[0]?.classList.contains('is-saving')).toBe(true);
    const [panel] = host.querySelectorAll('.scene-perf');
    expect(panel?.textContent).toMatch(/^frame 45\.0 ms, 95th 45\.0 ms, script .* 7 moving$/);
  });

  it('takes everything away at the end', async () => {
    const { page, scene, host, phases } = await standing('reaches');
    scene.pull();
    await page.advance(400);
    scene.destroy();
    await page.advance(5000);
    expect(host.children).toHaveLength(0);
    expect(page.waiting).toBe(0);
    expect(phases.at(-1)).toBe('falling');
  });
});
