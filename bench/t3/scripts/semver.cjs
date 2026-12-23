const semver = require('semver');
console.log(semver.satisfies('1.2.3', '>=   1.2.0'), semver.validRange('> > 1'));
