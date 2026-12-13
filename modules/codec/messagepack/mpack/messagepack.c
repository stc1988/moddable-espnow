#include "xsmc.h"
#include "mpack-options.h"
#include "vendor/mpack/mpack.h"
#include <limits.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

#define MAX_DEPTH 16
#define MAX_SAFE_INTEGER INT64_C(9007199254740991)
#define ENCODE_SLOTS 4
#define DECODE_SLOTS 2

/* Heap state survives XS's setjmp/longjmp exception handling. */
typedef struct {
	mpack_writer_t writer;
	char *data;
	size_t size;
	bool destroyed;
} Output;

static void ensureSlots(xsMachine *the, int count)
{
	const int allocated = xsmcVars(0);
	if (count > allocated)
		xsmcVars(count - allocated);
}

static void checkWrite(xsMachine *the, mpack_writer_t *writer)
{
	if (mpack_writer_error(writer) != mpack_ok)
		xsRangeError("Cannot encode MessagePack value");
}

static void writeBuffer(xsMachine *the, mpack_writer_t *writer, xsSlot *slot, bool text)
{
	void *data;
	xsUnsignedValue length;
	xsmcGetBufferReadable(*slot, &data, &length);
	if (length > INT_MAX)
		xsRangeError("MessagePack value too large");
	/* No XS calls while a pointer into the movable chunk heap is live. */
	if (text)
		mpack_write_str(writer, data, length);
	else
		mpack_write_bin(writer, data, length);
}

static void encodeValue(xsMachine *the, mpack_writer_t *writer, int depth)
{
	if (depth > MAX_DEPTH)
		xsRangeError("MessagePack nesting exceeds 16 levels");
	const int base = depth * ENCODE_SLOTS;
	ensureSlots(the, base + ENCODE_SLOTS);
	switch (xsmcTypeOf(xsVar(base))) {
		case xsNullType:
			mpack_write_nil(writer);
			break;
		case xsBooleanType:
			mpack_write_bool(writer, xsmcToBoolean(xsVar(base)));
			break;
		case xsIntegerType:
			mpack_write_i32(writer, xsmcToInteger(xsVar(base)));
			break;
		case xsNumberType: {
			const double number = xsmcToNumber(xsVar(base));
			if (isfinite(number) && fabs(number) <= MAX_SAFE_INTEGER &&
				trunc(number) == number && !(number == 0 && signbit(number)))
				mpack_write_i64(writer, (int64_t)number);
			else
				/* Keep the JS implementation's float64 wire representation. */
				mpack_write_double(writer, number);
			break;
		}
		case xsStringType:
		case xsStringXType:
			xsVar(base + 3) = xsCallFunction1(xsArg(2), xsUndefined, xsVar(base));
			writeBuffer(the, writer, &xsVar(base + 3), true);
			break;
		case xsReferenceType: {
			xsVar(base + 1) = xsCallFunction1(xsArg(1), xsUndefined, xsVar(base));
			xsmcGetIndex(xsVar(base + 3), xsVar(base + 1), 0);
			const int kind = xsmcToInteger(xsVar(base + 3));
			if (kind == 2) {
				xsmcGetIndex(xsVar(base + 3), xsVar(base + 1), 1);
				writeBuffer(the, writer, &xsVar(base + 3), false);
				break;
			}
			uint32_t count;
			if (kind == 0) {
				xsmcGetIndex(xsVar(base + 3), xsVar(base + 1), 1);
				count = xsmcToUnsigned(xsVar(base + 3));
				mpack_start_array(writer, count);
			}
			else {
				xsmcGetIndex(xsVar(base + 2), xsVar(base + 1), 1);
				xsmcGetIndex(xsVar(base + 3), xsVar(base + 1), 2);
				xsVar(base + 1) = xsVar(base + 2); /* Original map keys. */
				xsVar(base + 2) = xsVar(base + 3); /* Normalized key set. */
				xsmcGet(xsVar(base + 3), xsVar(base + 1), xsID("length"));
				count = xsmcToUnsigned(xsVar(base + 3));
				mpack_start_map(writer, count);
			}
			for (uint32_t i = 0; i < count; i++) {
				if (depth == MAX_DEPTH)
					xsRangeError("MessagePack nesting exceeds 16 levels");
				ensureSlots(the, base + ENCODE_SLOTS * 2);
				if (kind == 0)
					xsmcGetIndex(xsVar(base + ENCODE_SLOTS), xsVar(base), i);
				else {
					xsmcGetIndex(xsVar(base + 3), xsVar(base + 1), i);
					xsVar(base + 3) = xsCallFunction2(xsArg(2), xsUndefined,
						xsVar(base + 3), xsVar(base + 2));
					writeBuffer(the, writer, &xsVar(base + 3), true);
					xsmcGetIndex(xsVar(base + 3), xsVar(base + 1), i);
					xsmcGetAt(xsVar(base + ENCODE_SLOTS), xsVar(base), xsVar(base + 3));
				}
				encodeValue(the, writer, depth + 1);
			}
			if (kind == 0) mpack_finish_array(writer);
			else mpack_finish_map(writer);
			break;
		}
		default:
			xsTypeError("Unsupported MessagePack value");
	}
	checkWrite(the, writer);
}

void xs_espnow_mpack_encode(xsMachine *the)
{
	xsmcVars(ENCODE_SLOTS);
	Output *output = calloc(1, sizeof(Output));
	if (!output)
		xsUnknownError("Cannot allocate MessagePack encoder");
	mpack_writer_init_growable(&output->writer, &output->data, &output->size);
	xsTry {
		xsVar(0) = xsArg(0);
		encodeValue(the, &output->writer, 0);
		const mpack_error_t error = mpack_writer_destroy(&output->writer);
		output->destroyed = true;
		if (error != mpack_ok || output->size > INT_MAX)
			xsRangeError("Cannot encode MessagePack value");
		xsmcSetArrayBuffer(xsResult, output->data, output->size);
	}
	xsCatch {
		if (!output->destroyed) {
			mpack_writer_flag_error(&output->writer, mpack_error_data);
			mpack_writer_destroy(&output->writer);
		}
		free(output->data);
		free(output);
		xsThrow(xsException);
	}
	free(output->data);
	free(output);
}

static void checkRead(xsMachine *the, mpack_reader_t *reader)
{
	const mpack_error_t error = mpack_reader_error(reader);
	if (error != mpack_ok)
		xsRangeError("Truncated MessagePack data");
}

static void decodeValue(xsMachine *the, mpack_reader_t *reader, int depth)
{
	if (depth > MAX_DEPTH)
		xsRangeError("MessagePack nesting exceeds 16 levels");
	const int base = depth * DECODE_SLOTS;
	ensureSlots(the, base + DECODE_SLOTS);
	const char *next;
	if (!mpack_reader_remaining(reader, &next))
		xsRangeError("Truncated MessagePack data");
	const uint8_t code = (uint8_t)*next;
	if (code == 0xc1 || (code >= 0xc7 && code <= 0xc9) || (code >= 0xd4 && code <= 0xd8))
		xsSyntaxError("Unsupported MessagePack tag");
	mpack_tag_t tag = mpack_read_tag(reader);
	checkRead(the, reader);
	switch (mpack_tag_type(&tag)) {
		case mpack_type_nil: xsVar(base) = xsNull; break;
		case mpack_type_bool: xsmcSetBoolean(xsVar(base), mpack_tag_bool_value(&tag)); break;
		case mpack_type_int: {
			const int64_t number = mpack_tag_int_value(&tag);
			if (number < -MAX_SAFE_INTEGER || number > MAX_SAFE_INTEGER)
				xsRangeError("MessagePack integer exceeds safe range");
			xsmcSetNumber(xsVar(base), (double)number);
			break;
		}
		case mpack_type_uint: {
			const uint64_t number = mpack_tag_uint_value(&tag);
			if (number > MAX_SAFE_INTEGER)
				xsRangeError("MessagePack integer exceeds safe range");
			xsmcSetNumber(xsVar(base), (double)number);
			break;
		}
		case mpack_type_float: xsmcSetNumber(xsVar(base), mpack_tag_float_value(&tag)); break;
		case mpack_type_double: xsmcSetNumber(xsVar(base), mpack_tag_double_value(&tag)); break;
		case mpack_type_str:
		case mpack_type_bin: {
			const bool text = mpack_tag_type(&tag) == mpack_type_str;
			const uint32_t length = mpack_tag_bytes(&tag);
			if (length > mpack_reader_remaining(reader, NULL))
				xsRangeError("Truncated MessagePack data");
			if (length > INT_MAX)
				xsRangeError("MessagePack value too large");
			const char *data = mpack_read_bytes_inplace(reader, length);
			checkRead(the, reader);
			/* Reader data is malloc-owned and stays stable across XS allocations. */
			xsmcSetArrayBuffer(xsVar(base), (void *)data, length);
			if (text) {
				mpack_done_str(reader);
				xsVar(base) = xsCallFunction1(xsArg(1), xsUndefined, xsVar(base));
			}
			else mpack_done_bin(reader);
			break;
		}
		case mpack_type_array:
		case mpack_type_map: {
			const bool map = mpack_tag_type(&tag) == mpack_type_map;
			const uint32_t count = map ? mpack_tag_map_count(&tag) : mpack_tag_array_count(&tag);
			if (count > mpack_reader_remaining(reader, NULL) / (map ? 2 : 1))
				xsRangeError("Truncated MessagePack container");
			if (map) xsmcSetNewObject(xsVar(base));
			else xsmcSetNewArray(xsVar(base), 0);
			for (uint32_t i = 0; i < count; i++) {
				decodeValue(the, reader, depth + 1);
				if (map) {
					if (xsmcTypeOf(xsVar(base + DECODE_SLOTS)) != xsStringType &&
						xsmcTypeOf(xsVar(base + DECODE_SLOTS)) != xsStringXType)
						xsTypeError("MessagePack map keys must be strings");
					xsVar(base + 1) = xsVar(base + DECODE_SLOTS);
					/* Match JS: reject a duplicate before reading its value. */
					xsCallFunction2(xsArg(2), xsUndefined, xsVar(base), xsVar(base + 1));
					decodeValue(the, reader, depth + 1);
					xsCallFunction3(xsArg(2), xsUndefined, xsVar(base),
						xsVar(base + 1), xsVar(base + DECODE_SLOTS));
				}
				else xsmcSetIndex(xsVar(base), i, xsVar(base + DECODE_SLOTS));
			}
			if (map) mpack_done_map(reader);
			else mpack_done_array(reader);
			break;
		}
		default: xsSyntaxError("Unsupported MessagePack tag");
	}
	checkRead(the, reader);
}

void xs_espnow_mpack_decode(xsMachine *the)
{
	xsmcVars(DECODE_SLOTS);
	void *buffer;
	xsUnsignedValue length;
	xsmcGetBufferReadable(xsArg(0), &buffer, &length);
	/* Recursive object creation can move the caller's buffer: snapshot first. */
	char *data = malloc(length ? length : 1);
	if (!data)
		xsUnknownError("Cannot allocate MessagePack decoder");
	memcpy(data, buffer, length);
	xsTry {
		mpack_reader_t reader;
		mpack_reader_init_data(&reader, data, length);
		decodeValue(the, &reader, 0);
		if (mpack_reader_remaining(&reader, NULL))
			xsSyntaxError("Trailing MessagePack data");
		/* No reader heap resources: tracking, node API and streams are disabled. */
		if (mpack_reader_destroy(&reader) != mpack_ok)
			xsSyntaxError("Invalid MessagePack data");
		xsResult = xsVar(0);
	}
	xsCatch {
		free(data);
		xsThrow(xsException);
	}
	free(data);
}
