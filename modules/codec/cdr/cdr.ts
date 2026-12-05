const HEADER_SIZE = 4;

// Static references keep these native methods in XS builds with dead stripping.
const scalars = {
  uint8: {
    size: 1,
    get: (view: DataView, offset: number, _littleEndian: boolean) =>
      view.getUint8(offset),
    set: (
      view: DataView,
      offset: number,
      value: number,
      _littleEndian: boolean,
    ) => view.setUint8(offset, value),
    range: [0, 255],
  },
  int16: {
    size: 2,
    get: (view: DataView, offset: number, littleEndian: boolean) =>
      view.getInt16(offset, littleEndian),
    set: (
      view: DataView,
      offset: number,
      value: number,
      littleEndian: boolean,
    ) => view.setInt16(offset, value, littleEndian),
    range: [-32768, 32767],
  },
  uint16: {
    size: 2,
    get: (view: DataView, offset: number, littleEndian: boolean) =>
      view.getUint16(offset, littleEndian),
    set: (
      view: DataView,
      offset: number,
      value: number,
      littleEndian: boolean,
    ) => view.setUint16(offset, value, littleEndian),
    range: [0, 65535],
  },
  int32: {
    size: 4,
    get: (view: DataView, offset: number, littleEndian: boolean) =>
      view.getInt32(offset, littleEndian),
    set: (
      view: DataView,
      offset: number,
      value: number,
      littleEndian: boolean,
    ) => view.setInt32(offset, value, littleEndian),
    range: [-2147483648, 2147483647],
  },
  uint32: {
    size: 4,
    get: (view: DataView, offset: number, littleEndian: boolean) =>
      view.getUint32(offset, littleEndian),
    set: (
      view: DataView,
      offset: number,
      value: number,
      littleEndian: boolean,
    ) => view.setUint32(offset, value, littleEndian),
    range: [0, 4294967295],
  },
  float32: {
    size: 4,
    get: (view: DataView, offset: number, littleEndian: boolean) =>
      view.getFloat32(offset, littleEndian),
    set: (
      view: DataView,
      offset: number,
      value: number,
      littleEndian: boolean,
    ) => view.setFloat32(offset, value, littleEndian),
    range: null,
  },
  float64: {
    size: 8,
    get: (view: DataView, offset: number, littleEndian: boolean) =>
      view.getFloat64(offset, littleEndian),
    set: (
      view: DataView,
      offset: number,
      value: number,
      littleEndian: boolean,
    ) => view.setFloat64(offset, value, littleEndian),
    range: null,
  },
} as const;

export type Scalar = keyof typeof scalars;

function invalid(
  strict: boolean,
  ErrorType: ErrorConstructor,
  message: string,
): undefined {
  if (strict) throw new ErrorType(message);
  return undefined;
}

function createLayout<const Name extends string | number>(
  schema: readonly (readonly [Name, Scalar])[],
  array: boolean,
) {
  let bodySize = 0;
  const names = new Set<Name>();
  const fields = schema.map(([name, type]) => {
    if (names.has(name)) throw new TypeError(`Duplicate CDR field: ${name}`);
    names.add(name);
    if (!Object.hasOwn(scalars, type))
      throw new TypeError(`Unsupported CDR scalar: ${type}`);
    const scalar = scalars[type];
    // CDR aligns each field relative to the start of the body.
    bodySize = Math.ceil(bodySize / scalar.size) * scalar.size;
    const offset = HEADER_SIZE + bodySize;
    bodySize += scalar.size;
    return { ...scalar, name, offset };
  });
  const byteLength = HEADER_SIZE + bodySize;
  const alignmentPadding = (4 - (byteLength % 4)) % 4;

  function readFrame(buffer: ArrayBuffer, strict: true): Record<Name, number>;
  function readFrame(
    buffer: ArrayBuffer,
    strict: false,
  ): Record<Name, number> | undefined;
  function readFrame(
    buffer: ArrayBuffer,
    strict: boolean,
  ): Record<Name, number> | undefined {
    if (!(buffer instanceof ArrayBuffer))
      return invalid(strict, TypeError, "Expected a CDR ArrayBuffer");
    if (buffer.byteLength < HEADER_SIZE)
      return invalid(strict, RangeError, "Truncated CDR header");
    const view = new DataView(buffer);
    const identifier = view.getUint16(0);
    if (identifier !== 0x0000 && identifier !== 0x0001)
      return invalid(strict, SyntaxError, "Unsupported CDR representation");
    const padding = view.getUint16(2);
    if (padding !== 0 && padding !== alignmentPadding)
      return invalid(strict, SyntaxError, "Invalid CDR encapsulation options");
    if (
      buffer.byteLength !== byteLength &&
      buffer.byteLength !== byteLength + padding
    )
      return invalid(
        strict,
        RangeError,
        "CDR byte length does not match schema",
      );
    const values = (array ? new Array(fields.length) : {}) as Record<
      Name,
      number
    >;
    const littleEndian = identifier === 0x0001;
    for (const { name, get, offset } of fields) {
      if (array) {
        values[name] = get(view, offset, littleEndian);
        continue;
      }
      Object.defineProperty(values, name, {
        value: get(view, offset, littleEndian),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return values;
  }

  return {
    byteLength,
    encode(values: Readonly<Record<Name, number>>): ArrayBuffer {
      if (array && (!Array.isArray(values) || values.length !== fields.length))
        throw new TypeError("CDR array length does not match schema");
      const buffer = new ArrayBuffer(byteLength);
      const view = new DataView(buffer);
      view.setUint16(0, 0x0001); // CDR_LE, identifier is always big-endian.
      view.setUint16(2, alignmentPadding); // Advertise alignment for a transport that adds padding.
      for (const { name, offset, set, range } of fields) {
        if (!Object.hasOwn(values, name))
          throw new TypeError(`Missing CDR field: ${name}`);
        const value = values[name];
        if (typeof value !== "number")
          throw new TypeError(`Expected a number for CDR field ${name}`);
        if (
          range &&
          (!Number.isInteger(value) || value < range[0] || value > range[1])
        )
          throw new RangeError(`Value outside range for CDR field ${name}`);
        set(view, offset, value, true);
      }
      return buffer;
    },
    decode(buffer: ArrayBuffer): Record<Name, number> {
      return readFrame(buffer, true);
    },
    tryDecode(buffer: ArrayBuffer): Record<Name, number> | undefined {
      return readFrame(buffer, false);
    },
  };
}

export function createCodec<const Name extends string>(
  schema: readonly (readonly [Name, Scalar])[],
) {
  return createLayout(schema, false);
}

export function createArrayCodec(schema: readonly Scalar[]) {
  // Number keys avoid converting decimal field names on each array access.
  const layout = createLayout(
    schema.map((type, index) => [index, type] as const),
    true,
  );
  return {
    byteLength: layout.byteLength,
    encode(values: readonly number[]): ArrayBuffer {
      return layout.encode(values);
    },
    decode(buffer: ArrayBuffer): number[] {
      return layout.decode(buffer) as unknown as number[];
    },
    tryDecode(buffer: ArrayBuffer): number[] | undefined {
      return layout.tryDecode(buffer) as unknown as number[] | undefined;
    },
  };
}
