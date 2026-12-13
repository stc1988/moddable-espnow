#include "xs.h"
#include "xsmc.h"
#include "cbor.h"
#include <limits.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

#define MAX_DEPTH 16
#define MAX_SAFE_INTEGER INT64_C(9007199254740991)

/* Keep these in sync with cbor.ts. */
enum { ArrayValue, MapValue, ByteValue };
#define ENCODE_SLOTS 3

typedef struct {
	uint8_t *data;
	size_t size;
	size_t capacity;
} Output;

static CborError append(void *context, const void *data, size_t length, CborEncoderAppendType type)
{
	Output *output = context;
	(void)type;
	if (length > INT_MAX - output->size)
		return CborErrorDataTooLarge;
	if (!length)
		return CborNoError;

	const size_t needed = output->size + length;
	if (needed > output->capacity) {
		size_t capacity = output->capacity ? output->capacity * 2 : 32;
		if (capacity < needed || capacity > INT_MAX)
			capacity = needed;
		uint8_t *buffer = realloc(output->data, capacity);
		if (!buffer)
			return CborErrorOutOfMemory;
		output->data = buffer;
		output->capacity = capacity;
	}
	memcpy(output->data + output->size, data, length);
	output->size = needed;
	return CborNoError;
}

static CborError encodeBuffer(xsMachine *the, CborEncoder *encoder, xsSlot *slot, bool text)
{
	void *data;
	xsUnsignedValue length;
	xsmcGetBufferReadable(*slot, &data, &length);
	return text ? cbor_encode_text_string(encoder, data, length)
		: cbor_encode_byte_string(encoder, data, length);
}

static CborError encodeValue(xsMachine *the, CborEncoder *encoder, int depth)
{
	const int base = depth * ENCODE_SLOTS;
	switch (xsmcTypeOf(xsVar(base))) {
		case xsIntegerType: return cbor_encode_int(encoder, xsmcToInteger(xsVar(base)));
		case xsBooleanType: return cbor_encode_boolean(encoder, xsmcToBoolean(xsVar(base)));
		case xsNullType: return cbor_encode_null(encoder);
		case xsUndefinedType: return cbor_encode_undefined(encoder);
		case xsNumberType: {
			const double number = xsmcToNumber(xsVar(base));
			if (isfinite(number) && fabs(number) <= MAX_SAFE_INTEGER &&
				!(number == 0 && signbit(number)) && trunc(number) == number)
				return cbor_encode_int(encoder, (int64_t)number);
			if (isfinite(number) && (double)(float)number == number)
				return cbor_encode_float(encoder, (float)number);
			return cbor_encode_double(encoder, number);
		}
		case xsStringType:
		case xsStringXType:
			xsVar(base + 1) = xsCallFunction1(xsArg(2), xsUndefined, xsVar(base));
			return encodeBuffer(the, encoder, &xsVar(base + 1), true);
		case xsReferenceType: break;
		default: xsTypeError("Unsupported CBOR value");
	}

	xsVar(base + 1) = xsCallFunction1(xsArg(1), xsUndefined, xsVar(base));
	xsmcGetIndex(xsVar(base + 2), xsVar(base + 1), 0);
	const int kind = xsmcToInteger(xsVar(base + 2));
	xsmcGetIndex(xsVar(base + 2), xsVar(base + 1), 1);
	if (kind == ByteValue)
		return encodeBuffer(the, encoder, &xsVar(base + 2), false);
	if (kind == MapValue) {
		xsVar(base + 1) = xsVar(base + 2);
		xsmcGet(xsVar(base + 2), xsVar(base + 1), xsID("length"));
	}
	const uint32_t count = xsmcToUnsigned(xsVar(base + 2));
	if (count && depth == MAX_DEPTH)
		xsRangeError("CBOR nesting exceeds 16 levels");
	CborEncoder child;
	CborError error = kind == ArrayValue
		? cbor_encoder_create_array(encoder, &child, count)
		: cbor_encoder_create_map(encoder, &child, count);
	const int next = base + ENCODE_SLOTS;
	for (uint32_t i = 0; !error && i < count; i++) {
		if (kind == ArrayValue)
			xsmcGetIndex(xsVar(next), xsVar(base), i);
		else {
			xsmcGetIndex(xsVar(base + 2), xsVar(base + 1), i);
			xsVar(next) = xsVar(base + 2);
			error = encodeValue(the, &child, depth + 1);
			if (error) return error;
			xsmcGetAt(xsVar(next), xsVar(base), xsVar(base + 2));
		}
		error = encodeValue(the, &child, depth + 1);
	}
	return error ? error : cbor_encoder_close_container(encoder, &child);
}

void xs_espnow_cbor_encode(xsMachine *the)
{
	xsmcVars((MAX_DEPTH + 1) * ENCODE_SLOTS);
	Output *output = calloc(1, sizeof(Output));
	if (!output)
		xsUnknownError("Cannot allocate CBOR encoder");

	xsTry {
		xsVar(0) = xsArg(0);
		CborEncoder encoder;
		cbor_encoder_init_writer(&encoder, append, output);
		if (encodeValue(the, &encoder, 0))
			xsRangeError("Cannot encode CBOR value");
		xsmcSetArrayBuffer(xsResult, output->data, output->size);
	}
	xsCatch {
		free(output->data);
		free(output);
		xsThrow(xsException);
	}
	free(output->data);
	free(output);
}

static void check(xsMachine *the, CborError error)
{
	if (error)
		xsSyntaxError("Invalid CBOR value");
}

static void decodeToken(xsMachine *the, CborValue *value, const uint8_t *end, int depth)
{
	if (depth > MAX_DEPTH)
		xsRangeError("CBOR nesting exceeds 16 levels");

	switch (cbor_value_get_type(value)) {
		case CborArrayType:
		case CborMapType: {
			const bool map = cbor_value_is_map(value);
			CborValue child;
			check(the, cbor_value_enter_container(value, &child));
			/* Each item needs at least one byte. Bound eager allocation even
			 * for deeply nested or truncated input. */
			size_t count = 0;
			if (cbor_value_is_length_known(value)) {
				check(the, map ? cbor_value_get_map_length(value, &count)
					: cbor_value_get_array_length(value, &count));
				const size_t remaining = end - cbor_value_get_next_byte(&child);
				if (count > remaining / (map ? 2 : 1))
					xsSyntaxError("Truncated CBOR container");
				if (map) count *= 2;
			}
			xsmcSetNewArray(xsVar(depth), count <= 64 ? count : 0);
			xsIndex i = 0;
			for (; !cbor_value_at_end(&child); i++) {
				if (map && !(i & 1) && !cbor_value_is_text_string(&child))
					xsSyntaxError("CBOR map keys must be text strings");
				decodeToken(the, &child, end, depth + 1);
				xsmcSetIndex(xsVar(depth), i, xsVar(depth + 1));
			}
			if (map && (i & 1))
				xsSyntaxError("Incomplete CBOR map entry");
			check(the, cbor_value_leave_container(value, &child));
			if (map)
				xsVar(depth) = xsCallFunction1(xsArg(2), xsUndefined, xsVar(depth));
			return;
		}
		case CborByteStringType:
		case CborTextStringType: {
			const bool text = cbor_value_is_text_string(value);
			if (text && !cbor_value_is_length_known(value))
				xsSyntaxError("Indefinite-length CBOR text is unsupported");
			CborValue next = *value;
			check(the, cbor_value_advance(&next));
			size_t length;
			check(the, cbor_value_calculate_string_length(value, &length));
			if (length > INT_MAX)
				xsRangeError("CBOR string is too large");
			xsmcSetArrayBuffer(xsVar(depth), NULL, length);
			if (length) {
				void *output;
				xsUnsignedValue available;
				xsmcGetBufferWritable(xsVar(depth), &output, &available);
				check(the, text
					? cbor_value_copy_text_string(value, output, &length, NULL)
					: cbor_value_copy_byte_string(value, output, &length, NULL));
			}
			*value = next;
			if (text)
				xsVar(depth) = xsCallFunction1(xsArg(1), xsUndefined, xsVar(depth));
			return;
		}
		case CborIntegerType: {
			int64_t number;
			if (cbor_value_get_int64_checked(value, &number) ||
				number < -MAX_SAFE_INTEGER || number > MAX_SAFE_INTEGER)
				xsRangeError("CBOR integer exceeds JavaScript safe range");
			xsmcSetNumber(xsVar(depth), (double)number);
			break;
		}
		case CborHalfFloatType:
		case CborFloatType: {
			float number;
			check(the, cbor_value_is_float(value)
				? cbor_value_get_float(value, &number)
				: cbor_value_get_half_float_as_float(value, &number));
			xsmcSetNumber(xsVar(depth), number);
			break;
		}
		case CborDoubleType: {
			double number;
			check(the, cbor_value_get_double(value, &number));
			xsmcSetNumber(xsVar(depth), number);
			break;
		}
		case CborBooleanType: {
			bool boolean;
			check(the, cbor_value_get_boolean(value, &boolean));
			xsmcSetBoolean(xsVar(depth), boolean);
			break;
		}
		case CborNullType: xsVar(depth) = xsNull; break;
		case CborUndefinedType: xsVar(depth) = xsUndefined; break;
		default: xsSyntaxError("Unsupported CBOR value");
	}
	check(the, cbor_value_advance_fixed(value));
}

void xs_espnow_cbor_decode(xsMachine *the)
{
	void *buffer;
	xsUnsignedValue length;
	xsmcVars(MAX_DEPTH + 1);
	xsmcGetBufferReadable(xsArg(0), &buffer, &length);
	if (!length)
		xsSyntaxError("Empty CBOR input");

	/* XS allocations can move the caller's buffer during recursive decoding. */
	uint8_t local[64];
	uint8_t *data = length <= sizeof(local) ? local : malloc(length);
	if (!data)
		xsUnknownError("Cannot allocate CBOR decoder");
	memcpy(data, buffer, length);

	xsTry {
		CborParser parser;
		CborValue value;
		check(the, cbor_parser_init(data, length, 0, &parser, &value));
		decodeToken(the, &value, data + length, 0);
		if (cbor_value_get_next_byte(&value) != data + length)
			xsSyntaxError("Trailing data after CBOR value");
		xsResult = xsVar(0);
	}
	xsCatch {
		if (data != local) free(data);
		xsThrow(xsException);
	}
	if (data != local) free(data);
}
