const assert = require('assert');
const { normalizeMessageIds, mergeAlbumPhotoItems } = require('../utils/broadcastAlbum');

assert.deepStrictEqual(normalizeMessageIds([3, 1, 3], 2), [1, 2, 3]);
assert.deepStrictEqual(normalizeMessageIds(undefined, 9), [9]);
assert.deepStrictEqual(normalizeMessageIds(['4', 'x', 4], null), [4]);

const photos = mergeAlbumPhotoItems(
  [
    { messageId: 3, fileId: 'c', caption: '' },
    { messageId: 3, fileId: 'c2', caption: 'dup' },
    { messageId: 1, fileId: '', caption: 'no-file' },
    { messageId: 2, fileId: 'b', caption: '20 000' }
  ],
  { messageId: 4, fileId: 'd', caption: '' }
);
assert.deepStrictEqual(photos.map((item) => item.messageId), [2, 3, 4]);
assert.strictEqual(photos[0].caption, '20 000');
assert.strictEqual(photos[1].fileId, 'c2');
console.log('album ids ok');
