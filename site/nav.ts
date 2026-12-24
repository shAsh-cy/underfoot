/** Marks the section in the middle of the screen in the tower at the right edge. */
export function followSections(root: ParentNode): void {
  const links = [...root.querySelectorAll<HTMLAnchorElement>('.tower a')];
  const byId = new Map(links.map((link) => [link.hash.slice(1), link]));
  const mark = (id: string): void => {
    for (const [name, link] of byId) {
      if (name === id) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
  };
  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries.find((one) => one.isIntersecting);
      if (entry !== undefined) mark(entry.target.id);
    },
    { rootMargin: '-50% 0px -50% 0px' },
  );
  for (const id of byId.keys()) {
    const section = root.querySelector(`#${id}`);
    if (section !== null) observer.observe(section);
  }
}
