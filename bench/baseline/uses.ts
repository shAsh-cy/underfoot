import type { SourceFile, Use } from '../../src/core/model.ts';

const NAME = /[\w$]+/g;
const KEYWORD = /^(?:import|const|let|var|as|type)$/;
const LOADED = /(?:^import\s|\brequire\()/;

const namesBefore = (line: string): readonly string[] =>
  (line.split(/from|=/)[0]?.match(NAME) ?? []).filter((name) => !KEYWORD.test(name));

/** Every later line that contains a name from an import line of the package, by text alone. */
export function crudeUses(file: SourceFile, packageName: string): readonly Use[] {
  const lines = file.text.split('\n');
  const loads = lines.map((line) => LOADED.test(line) && line.includes(`'${packageName}`));
  const bound = new Set(
    lines.flatMap((line, index) => (loads[index] === true ? namesBefore(line) : [])),
  );
  return lines.flatMap((line, index): readonly Use[] => {
    const names = line.match(NAME) ?? [];
    if (loads[index] === true || !names.some((name) => bound.has(name))) return [];
    const mode = file.text.includes('require(') ? 'require' : 'import';
    return [
      {
        file: file.path,
        line: index + 1,
        column: 0,
        name: line.trim(),
        use: 'call',
        specifier: packageName,
        mode,
        members: names,
        memberOnValue: null,
      },
    ];
  });
}
