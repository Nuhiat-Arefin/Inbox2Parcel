// node web/tests/run.js: runs the tests of web/tests.html in node.
'use strict';
const path = require('path');
globalThis.I2P = {};
['seed', 'data', 'shop', 'ai'].forEach(f => require(path.join(__dirname, '..', 'js', f + '.js')));
require('./tests.js');
globalThis.I2P.runTests().then(results => {
results.forEach(r => console.log((r.error ? 'FAIL ' : 'ok   ') + r.name + (r.error ? '\n     ' + r.error : '')));
const failed = results.filter(r => r.error).length;
console.log('\n' + (results.length - failed) + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
});
