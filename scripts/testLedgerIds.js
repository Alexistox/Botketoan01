const assert = require('assert');
const {
  parseLedgerIdStart,
  displayedDepositId,
  maxDisplayedDepositId,
  usesStoredDepositIds
} = require('../utils/ledgerIds');

assert.deepStrictEqual(parseLedgerIdStart('/id 100'), { ok: true, n: 100 });
assert.deepStrictEqual(parseLedgerIdStart('/id@Bot 7'), { ok: true, n: 7 });
assert.strictEqual(parseLedgerIdStart('/id').ok, false);
assert.strictEqual(parseLedgerIdStart('/id 0').ok, false);
assert.strictEqual(parseLedgerIdStart('/id -2').ok, false);

assert.strictEqual(displayedDepositId({}, 0, 3), 3);
assert.strictEqual(displayedDepositId({ displayId: 100 }, 0, 4), 100);
assert.strictEqual(maxDisplayedDepositId([{}, {}, {}]), 3);
assert.strictEqual(maxDisplayedDepositId([{ displayId: 1 }, { displayId: 2 }, { displayId: 100 }]), 100);
assert.strictEqual(maxDisplayedDepositId([]), 0);

assert.strictEqual(usesStoredDepositIds({ nextDepositId: null }, [{}, {}]), false);
assert.strictEqual(usesStoredDepositIds({ nextDepositId: 100 }, []), true);
assert.strictEqual(usesStoredDepositIds({ nextDepositId: null }, [{ displayId: 1 }]), true);

console.log('ledger ids ok');
