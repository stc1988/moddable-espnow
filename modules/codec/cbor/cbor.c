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
enum { TokenArray, TokenMap, TokenText, TokenBytes, TokenScalar };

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

static CborError encodeScalar(xsMachine *the, CborEncoder *encoder)
{
	switch (xsmcTypeOf(xsVar(0))) {
		case xsBooleanType: return cbor_encode_boolean(encoder, xsmcToBoolean(xsVar(0)));
		case xsNullType: return cbor_encode_null(encoder);
		case xsUndefinedType: return cbor_encode_undefined(encoder);
		default: {
			const double number = xsmcToNumber(xsVar(0));
			if (isfinite(number) && fabs(number) <= MAX_SAFE_INTEGER &&
				!(number == 0 && signbit(number)) && trunc(number) == number)
				return cbor_encode_int(encoder, (int64_t)number);
			if (isfinite(number) && (double)(float)number == number)
				return cbor_encode_float(encoder, (float)number);
			return cbor_encode_double(encoder, number);
		}
	}
}

static CborError encodeToken(xsMachine *the, CborEncoder *encoder, xsIndex *index)
{
	xsmcGetIndex(xsVar(0), xsArg(0), (*index)++);
	const int type = xsmcToInteger(xsVar(0));
	xsmcGetIndex(xsVar(0), xsArg(0), (*index)++);
	switch (type) {
		case TokenArray:
		case TokenMap: {
			const size_t count = xsmcToInteger(xsVar(0));
			CborEncoder child;
			CborError error = type == TokenArray
				? cbor_encoder_create_array(encoder, &child, count)
				: cbor_encoder_create_map(encoder, &child, count);
			for (size_t i = 0, length = type == TokenArray ? count : count * 2; !error && i < length; i++)
				error = encodeToken(the, &child, index);
			return error ? error : cbor_encoder_close_container(encoder, &child);
		}
		case TokenText:
		case TokenBytes: {
			void *data;
			xsUnsignedValue length;
			xsmcGetBufferReadable(xsVar(0), &data, &length);
			return type == TokenText
				? cbor_encode_text_string(encoder, data, length)
				: cbor_encode_byte_string(encoder, data, length);
		}
		default: return encodeScalar(the, encoder);
	}
}

void xs_espnow_cbor_encode(xsMachine *the)
{
	xsmcVars(1);
	Output *output = calloc(1, sizeof(Output));
	if (!output)
		xsUnknownError("Cannot allocate CBOR encoder");

	xsTry {
		xsIndex index = 0;
		CborEncoder encoder;
		cbor_encoder_init_writer(&encoder, append, output);
		if (encodeToken(the, &encoder, &index))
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

/* Explicit numeric-array API: read each element once; reject non-numbers. */
void xs_espnow_cbor_encode_numbers(xsMachine *the)
{
	xsmcVars(1);
	const xsIntegerValue length = xsmcToInteger(xsArg(1));
	Output *output = calloc(1, sizeof(Output));
	if (!output)
		xsUnknownError("Cannot allocate CBOR encoder");

	xsTry {
		CborEncoder encoder, child;
		cbor_encoder_init_writer(&encoder, append, output);
		CborError error = cbor_encoder_create_array(&encoder, &child, length);
		for (xsIntegerValue i = 0; !error && i < length; i++) {
			xsmcGetIndex(xsVar(0), xsArg(0), i);
			const xsType type = xsmcTypeOf(xsVar(0));
			if ((type != xsIntegerType) && (type != xsNumberType))
				xsTypeError("Expected a numeric array");
			error = encodeScalar(the, &child);
		}
		if (!error)
			error = cbor_encoder_close_container(&encoder, &child);
		if (error)
			xsRangeError("Cannot encode CBOR numeric array");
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

static void decodeToken(xsMachine *the, CborValue *value, int depth)
{
	if (depth > MAX_DEPTH)
		xsRangeError("CBOR nesting exceeds 16 levels");

	switch (cbor_value_get_type(value)) {
		case CborArrayType:
		case CborMapType: {
			const bool map = cbor_value_is_map(value);
			CborValue child;
			check(the, cbor_value_enter_container(value, &child));
			xsVar(depth) = xsNewArray(0);
			xsIndex i = 0;
			for (; !cbor_value_at_end(&child); i++) {
				if (map && !(i & 1) && !cbor_value_is_text_string(&child))
					xsSyntaxError("CBOR map keys must be text strings");
				decodeToken(the, &child, depth + 1);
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
	uint8_t *data = malloc(length);
	if (!data)
		xsUnknownError("Cannot allocate CBOR decoder");
	memcpy(data, buffer, length);

	xsTry {
		CborParser parser;
		CborValue value;
		check(the, cbor_parser_init(data, length, 0, &parser, &value));
		decodeToken(the, &value, 0);
		if (cbor_value_get_next_byte(&value) != data + length)
			xsSyntaxError("Trailing data after CBOR value");
		xsResult = xsVar(0);
	}
	xsCatch {
		free(data);
		xsThrow(xsException);
	}
	free(data);
}
