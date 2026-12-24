/** Copy buttons. The label changes in place, and nothing else moves. */
import { COMMON } from './copy.ts';
import { need } from './dom.ts';

const BACK_AFTER_MS = 2000;

/** Without access to the clipboard the text is selected, so that the keyboard can copy it. */
async function copy(source: HTMLElement): Promise<string> {
  try {
    await navigator.clipboard.writeText(source.textContent);
    return COMMON.copied;
  } catch {
    getSelection()?.selectAllChildren(source);
    return COMMON.selected;
  }
}

export function listenForCopy(root: ParentNode, onCopy: (id: string) => void): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>('button[data-copy]')) {
    const id = button.dataset.copy ?? '';
    const name = button.getAttribute('aria-label') ?? '';
    const done = need(button, '.copy-done', HTMLElement);
    let timer: ReturnType<typeof setTimeout> | undefined;
    button.addEventListener('click', async () => {
      done.textContent = await copy(need(root, `#${id}`, HTMLElement));
      button.dataset.done = 'true';
      button.setAttribute('aria-label', done.textContent);
      onCopy(id);
      clearTimeout(timer);
      timer = setTimeout(() => {
        delete button.dataset.done;
        button.setAttribute('aria-label', name);
      }, BACK_AFTER_MS);
    });
  }
}
