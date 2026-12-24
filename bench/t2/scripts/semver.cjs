const semver = require('semver');

console.log(semver.valid('1.2.3'), semver.satisfies('1.2.3', '1.x || >=2.5.0 || 5.0.0 - 7.2.3'));
console.log(semver.gt('1.2.3', '9.8.7'), semver.inc('1.2.3', 'prerelease', 'beta'));
console.log(semver.maxSatisfying(['1.2.3', '1.3.0', '2.0.0'], '^1.2.0'));
const range = new semver.Range('^1.2.0 <1.9.0');
console.log(range.test('1.5.0'), range.intersects(new semver.Range('~1.4.0')));
console.log(semver.coerce('v2.3.4-beta').version, semver.diff('1.2.3', '1.3.0'));
