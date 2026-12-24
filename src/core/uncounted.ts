const isDigit = (char: string | undefined): boolean => char !== undefined && /\d/.test(char);
const isMark = (char: string | undefined): boolean => char === '$' || char === '_';

/**
 * Bundlers add a number to names that collide, also more than once: `parse$1`, `parse2`. A pattern
 * would need far too long for a hostile name with a million digits.
 */
export function uncounted(name: string): string {
  let end = name.length;
  while (isDigit(name[end - 1])) {
    end -= 1;
    if (isMark(name[end - 1])) end -= 1;
  }
  return name.slice(0, end);
}
