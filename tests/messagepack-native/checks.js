import * as js from "messagepack";
import * as mpack from "messagepack/mpack";

export function runChecks() {
  let assertions = 0;
  function assert(condition, message) {
    assertions++;
    if (!condition) throw new Error(message);
  }
  function throws(callback, type, message) {
    let error;
    try {
      callback();
    } catch (caught) {
      error = caught;
    }
    assert(
      error instanceof type,
      `${message}: expected ${type.name}, got ${error?.constructor.name}`,
    );
  }
  function hex(buffer) {
    return new Uint8Array(buffer).toHex();
  }
  function equal(a, b) {
    if (Object.is(a, b)) return true;
    if (
      a === null ||
      b === null ||
      typeof a !== "object" ||
      typeof b !== "object"
    )
      return false;
    if (a instanceof ArrayBuffer || b instanceof ArrayBuffer)
      return (
        a instanceof ArrayBuffer &&
        b instanceof ArrayBuffer &&
        hex(a) === hex(b)
      );
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && equal(a[key], b[key]))
    );
  }
  function check(value) {
    const reference = js.encode(value);
    let native;
    try {
      native = mpack.encode(value);
    } catch (error) {
      trace(`MPACK_CHECKS unexpected encode failure: ${error}\n`);
      throw error;
    }
    assert(hex(reference) === hex(native), "Wire mismatch");
    const expected = js.decode(reference);
    assert(equal(mpack.decode(reference), expected), "Native decode mismatch");
    assert(equal(js.decode(native), expected), "JS decode mismatch");
    assert(native.resizable === false, "Expected fixed-length output");
  }

  for (const value of [
    null,
    false,
    true,
    NaN,
    Infinity,
    -Infinity,
    -0,
    0,
    127,
    128,
    255,
    256,
    65535,
    65536,
    0xffffffff,
    0x100000000,
    Number.MAX_SAFE_INTEGER,
    -1,
    -32,
    -33,
    -128,
    -129,
    -32768,
    -32769,
    -2147483648,
    -2147483649,
    Number.MIN_SAFE_INTEGER,
    2 ** 53,
    Number.MIN_VALUE,
    Number.MAX_VALUE,
    0.1,
    Math.fround(1.2345),
    "",
    "日本語😀\0",
    "\ufeffBOM",
    "\ud800",
    [],
    {},
    { nested: [false, null, { text: "", data: new ArrayBuffer(0) }] },
    Object.assign(Object.create(null), { a: 1 }),
    JSON.parse('{"__proto__":{"polluted":true},"constructor":1}'),
    { "\ud800": 1 },
  ])
    check(value);

  for (const size of [
    0, 15, 16, 31, 32, 60, 61, 62, 63, 64, 65, 127, 128, 255, 256, 65536,
  ]) {
    check("x".repeat(size));
    const bytes = new Uint8Array(size).fill(42);
    check(bytes);
    const encoded = mpack.encode(bytes),
      saved = hex(encoded);
    mpack.encode(new Uint8Array(size + 100));
    assert(hex(encoded) === saved, "Output buffer reused");
  }
  for (const size of [15, 16, 65536]) {
    check(Array(size).fill(0));
    // XS has a finite identifier table; avoid creating 65,536 distinct keys.
    if (size < 65536)
      check(
        Object.fromEntries(
          Array.from({ length: size }, (_, i) => [`k${i}`, i]),
        ),
      );
  }
  assert(
    equal(mpack.decode(Uint8Array.fromHex("df00000001a16101")), { a: 1 }),
    "map32 decode",
  );
  const backing = Uint8Array.of(99, 1, 2, 99);
  check(backing.subarray(1, 3));
  check(new DataView(backing.buffer, 1, 2));
  check(new Uint16Array([0x1234, 0xabcd]));
  const shared = new SharedArrayBuffer(2);
  new Uint8Array(shared).set([1, 2]);
  check(shared);
  const framed = Uint8Array.of(99, 0x81, 0xa1, 0x61, 1, 99);
  assert(
    equal(mpack.decode(new DataView(framed.buffer, 1, 4)), { a: 1 }),
    "Input view bounds",
  );
  const binary = Uint8Array.of(0xc4, 1, 42);
  const decoded = mpack.decode(binary);
  binary[2] = 0;
  assert(new Uint8Array(decoded)[0] === 42, "Decoded binary aliases input");
  assert(
    Object.getPrototypeOf(mpack.decode(js.encode({}))) === Object.prototype,
    "Map prototype",
  );
  assert({}.polluted === undefined, "Prototype pollution");
  assert(
    mpack.decode(Uint8Array.fromHex("ca3fc00000")) === 1.5,
    "float32 decode",
  );

  for (const wire of [
    "",
    "c1",
    "0000",
    "cc",
    "cd00",
    "ce000000",
    "cf00000000000000",
    "d0",
    "d100",
    "d2000000",
    "d300000000000000",
    "ca000000",
    "cb00000000000000",
    "a16100",
    "a2fffe",
    "d901ff",
    "da0100",
    "dbffffffff",
    "c401",
    "c50100",
    "c6ffffffff",
    "91",
    "dcffff",
    "ddffffffff",
    "810000",
    "81a161",
    "deffff",
    "dfffffffff",
    "82a16101a16102",
    "cf0020000000000000",
    "d3ffdfffffffffffff",
    "c70000",
    "c8000000",
    "c90000000000",
    "d40000",
    "d5000000",
    "d60000000000",
    "d7000000000000000000",
    "d80000000000000000000000000000000000",
  ]) {
    const data = Uint8Array.fromHex(wire);
    let expected;
    try {
      js.decode(data);
    } catch (error) {
      expected = error.constructor;
    }
    throws(
      () => mpack.decode(data),
      expected,
      `Malformed input accepted: ${wire}`,
    );
  }
  class Custom {
    value = 1;
  }
  for (const value of [
    undefined,
    1n,
    Symbol(),
    () => {},
    new Date(),
    new Map(),
    new Set(),
    new Custom(),
    Array(1),
    [undefined],
    { a: undefined },
    { "\ud800": 1, "\ud801": 2 },
  ])
    throws(() => mpack.encode(value), TypeError, "Unsupported value accepted");
  throws(() => mpack.decode("00"), TypeError, "Non-buffer input accepted");
  const cycle = [];
  cycle.push(cycle);
  throws(() => mpack.encode(cycle), RangeError, "Cycle accepted");
  let nested = 0;
  for (let i = 0; i < 16; i++) nested = [nested];
  check(nested);
  throws(() => mpack.encode([nested]), RangeError, "Excessive encode depth");
  throws(
    () => mpack.decode(Uint8Array.fromHex(`${"91".repeat(17)}00`)),
    RangeError,
    "Excessive decode depth",
  );
  const frame = new Uint8Array(
    js.encode({
      text: "日本語",
      data: Uint8Array.of(1, 2),
      values: [1.5, 2 ** 40],
    }),
  );
  for (let i = 0; i < frame.length; i++)
    throws(
      () => mpack.decode(frame.subarray(0, i)),
      Error,
      "Truncated prefix accepted",
    );

  // Force allocation/GC during traversal, then exercise cleanup after JS throws.
  for (let i = 0; i < 100; i++) {
    const value = {
      get a() {
        return Array.from({ length: 128 }, (_, j) => [j, "😀"]);
      },
    };
    check(value);
    throws(
      () =>
        mpack.encode({
          get a() {
            throw new Error("getter");
          },
        }),
      Error,
      "Getter exception swallowed",
    );
    check([i, { ok: true }]);
  }
  trace(`MPACK_CHECKS ${JSON.stringify({ assertions })}\n`);
  return assertions;
}
