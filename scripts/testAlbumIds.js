const assert = require('assert');
const { normalizeMessageIds } = require('../utils/broadcastAlbum');

assert.deepStrictEqual(normalizeMessageIds([3, 1, 3], 2), [1, 2, 3]);
assert.deepStrictEqual(normalizeMessageIds(undefined, 9), [9]);
assert.deepStrictEqual(normalizeMessageIds(['4', 'x', 4], null), [4]);
console.log('album ids ok');
