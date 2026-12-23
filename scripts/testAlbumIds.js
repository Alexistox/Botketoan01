const assert = require('assert');
const { normalizeMessageIds, mergeAlbumPhotoItems, claimAlbumPicPhoto, ALBUM_PIC_CLAIM_MS } = require('../utils/broadcastAlbum');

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

assert.strictEqual(claimAlbumPicPhoto('album:1', 1000), true);
assert.strictEqual(claimAlbumPicPhoto('album:1', 1000 + ALBUM_PIC_CLAIM_MS - 1), false);
assert.strictEqual(claimAlbumPicPhoto('album:2', 1000), true);
assert.strictEqual(claimAlbumPicPhoto('album:1', 1000 + ALBUM_PIC_CLAIM_MS), true);
console.log('album ids ok');
