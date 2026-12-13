#include "xsmc.h"
#include <ucdr/microcdr.h>
#include <limits.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

#define ARRAY 13
#define SEQUENCE 14
#define STRUCT 15
#define SLOTS 3
#define MAX_SAFE_INTEGER 9007199254740991.0

typedef struct {
	uint32_t kind, count, child, next;
} Node;
typedef struct {
	xsSlot names; /* Managed array: GC compaction updates its string slots. */
	uint32_t fixedSize;
	Node nodes[];
} Plan;
typedef struct {
	Plan *plan;
	uint8_t *data;
	size_t capacity, offset, limit;
	ucdrEndianness endian;
	int error;
} Frame;

static void destroyPlan(void *data) { free(data); }
static void markPlan(xsMachine *the, void *data, xsMarkRoot mark)
{
	Plan *plan = data;
	if (plan) mark(the, &plan->names);
}
static const xsHostHooks planHooks = { destroyPlan, markPlan, NULL };

void xs_espnow_cdr_compile(xsMachine *the)
{
	xsmcVars(3);
	xsResult = xsNewHostObject(destroyPlan);
	xsSetHostHooks(xsResult, &planHooks);
	xsmcGet(xsVar(1), xsArg(0), xsID("length"));
	const uint32_t count = xsmcToUnsigned(xsVar(1));
	if (!count || count > 1024) xsRangeError("Invalid CDR plan");
	Plan *plan = calloc(1, sizeof(Plan) + count * sizeof(Node));
	if (!plan) xsUnknownError("Cannot allocate CDR plan");
	plan->fixedSize = xsmcToUnsigned(xsArg(1));
	plan->names = xsUndefined;
	xsmcSetHostData(xsResult, plan);
	xsmcSetNewArray(xsVar(2), count);
	plan->names = xsVar(2);
	for (uint32_t i = 0; i < count; i++) {
		Node *node = &plan->nodes[i];
		xsmcGetIndex(xsVar(0), xsArg(0), i);
		xsmcGetIndex(xsVar(1), xsVar(0), 0); node->kind = xsmcToUnsigned(xsVar(1));
		xsmcGetIndex(xsVar(1), xsVar(0), 1);
		xsmcSetIndex(plan->names, i, xsVar(1));
		xsmcGetIndex(xsVar(1), xsVar(0), 2); node->count = xsmcToUnsigned(xsVar(1));
		xsmcGetIndex(xsVar(1), xsVar(0), 3); node->child = xsmcToUnsigned(xsVar(1));
		xsmcGetIndex(xsVar(1), xsVar(0), 4); node->next = xsmcToUnsigned(xsVar(1));
		if (node->kind > STRUCT || node->next <= i || node->next > count ||
			(node->kind >= ARRAY && (node->child != i + 1 || node->child > node->next)))
			xsTypeError("Invalid CDR plan node");
	}
}

static void slots(xsMachine *the, int count)
{
	int allocated = xsmcVars(0);
	if (count > allocated) xsmcVars(count - allocated);
}
static void reserve(xsMachine *the, Frame *frame, size_t alignment, size_t bytes)
{
	const size_t padding = ucdr_alignment(frame->offset, alignment);
	if (padding > frame->limit - frame->offset || bytes > frame->limit - frame->offset - padding)
		xsRangeError("CDR frame exceeds maxByteLength");
	const size_t end = frame->offset + padding + bytes;
	if (end > frame->capacity) {
		size_t capacity = frame->capacity;
		if (!capacity) capacity = frame->plan->fixedSize ? frame->plan->fixedSize : 64;
		while (capacity < end) capacity = capacity > frame->limit / 2 ? frame->limit : capacity * 2;
		if (capacity > frame->limit) capacity = frame->limit;
		uint8_t *data = realloc(frame->data, capacity);
		if (!data) xsUnknownError("Cannot allocate CDR frame");
		memset(data + frame->capacity, 0, capacity - frame->capacity);
		frame->data = data;
		frame->capacity = capacity;
	}
}
static bool available(Frame *frame, size_t alignment, size_t bytes)
{
	if (frame->error) return false;
	const size_t padding = ucdr_alignment(frame->offset, alignment);
	if (padding > frame->capacity - frame->offset || bytes > frame->capacity - frame->offset - padding) {
		frame->error = 1;
		return false;
	}
	return true;
}
static ucdrBuffer cursor(Frame *frame)
{
	ucdrBuffer ub;
	ucdr_init_buffer_origin_offset_endian(&ub, frame->data, frame->capacity, 0, frame->offset, frame->endian);
	return ub;
}
static void putLength(xsMachine *the, Frame *frame, uint32_t count)
{
	reserve(the, frame, 4, 4);
	ucdrBuffer ub = cursor(frame);
	ucdr_serialize_uint32_t(&ub, count);
	frame->offset = ub.offset;
}
static uint32_t getLength(Frame *frame)
{
	uint32_t count = 0;
	if (available(frame, 4, 4)) {
		ucdrBuffer ub = cursor(frame);
		ucdr_deserialize_uint32_t(&ub, &count);
		frame->offset = ub.offset;
	}
	return count;
}
static const uint8_t scalarSizes[] = {1, 1, 2, 2, 4, 4, 4, 8, 1, 8, 8};
static void encode(xsMachine *the, Frame *frame, uint32_t index, int depth)
{
	if (depth > 16) xsRangeError("CDR nesting exceeds 16 levels");
	const int base = depth * SLOTS;
	Node *node = &frame->plan->nodes[index];
	const uint32_t kind = node->kind;
	if (kind < 11) {
		const xsType type = xsmcTypeOf(xsVar(base));
		if (kind == 8) {
			if (type != xsBooleanType) xsTypeError("Expected a CDR boolean");
		} else if (type != xsIntegerType && type != xsNumberType)
			xsTypeError("Expected a CDR number");
		const double number = kind == 8 ? xsmcToBoolean(xsVar(base)) : xsmcToNumber(xsVar(base));
		if (kind != 6 && kind != 7 && kind != 8) {
			static const double minimum[] = {0, -128, 0, -32768, 0, -2147483648.0, 0, 0, 0, -MAX_SAFE_INTEGER, 0};
			static const double maximum[] = {255, 127, 65535, 32767, 4294967295.0, 2147483647.0, 0, 0, 1, MAX_SAFE_INTEGER, MAX_SAFE_INTEGER};
			if (!isfinite(number) || trunc(number) != number || number < minimum[kind] || number > maximum[kind])
				xsRangeError("CDR integer outside range");
		}
		reserve(the, frame, scalarSizes[kind], scalarSizes[kind]);
		ucdrBuffer ub = cursor(frame);
		switch (kind) {
			case 0: ucdr_serialize_uint8_t(&ub, (uint8_t)number); break;
			case 1: ucdr_serialize_int8_t(&ub, (int8_t)number); break;
			case 2: ucdr_serialize_uint16_t(&ub, (uint16_t)number); break;
			case 3: ucdr_serialize_int16_t(&ub, (int16_t)number); break;
			case 4: ucdr_serialize_uint32_t(&ub, (uint32_t)number); break;
			case 5: ucdr_serialize_int32_t(&ub, (int32_t)number); break;
			case 6: ucdr_serialize_float(&ub, (float)number); break;
			case 7: ucdr_serialize_double(&ub, number); break;
			case 8: ucdr_serialize_bool(&ub, number != 0); break;
			case 9: ucdr_serialize_int64_t(&ub, (int64_t)number); break;
			case 10: ucdr_serialize_uint64_t(&ub, (uint64_t)number); break;
		}
		frame->offset = ub.offset;
		return;
	}
	xsmcSetInteger(xsVar(base + 1), kind);
	xsVar(base + 1) = xsCallFunction2(xsArg(3), xsUndefined, xsVar(base), xsVar(base + 1));
	if (kind == 11 || kind == 12) {
		void *data;
		xsUnsignedValue length;
		xsmcGetBufferReadable(xsVar(base + 1), &data, &length);
		if (length > node->count) xsRangeError("CDR string/bytes exceeds schema bound");
		putLength(the, frame, length + (kind == 11));
		reserve(the, frame, 1, length + (kind == 11));
		/* No XS allocation between acquiring this pointer and copying bytes. */
		xsmcGetBufferReadable(xsVar(base + 1), &data, &length);
		ucdrBuffer ub = cursor(frame);
		ucdr_serialize_array_uint8_t(&ub, data, length);
		if (kind == 11) ucdr_serialize_uint8_t(&ub, 0);
		frame->offset = ub.offset;
		return;
	}
	uint32_t count = node->count;
	if (kind == ARRAY || kind == SEQUENCE) {
		xsmcGet(xsVar(base + 1), xsVar(base), xsID("length"));
		count = xsmcToUnsigned(xsVar(base + 1));
		if ((kind == ARRAY && count != node->count) || (kind == SEQUENCE && count > node->count))
			xsRangeError("CDR array/sequence length does not match schema");
		if (kind == SEQUENCE) putLength(the, frame, count);
	}
	/* Siblings reuse the same child slots, including across recursive calls. */
	if (count) slots(the, base + SLOTS * 2);
	uint32_t child = node->child;
	for (uint32_t i = 0; i < count; i++) {
		if (kind == STRUCT) {
			xsmcGetIndex(xsVar(base + 2), frame->plan->names, child);
			xsVar(base + 1) = xsCallFunction2(xsArg(4), xsUndefined, xsVar(base), xsVar(base + 2));
			if (!xsmcToBoolean(xsVar(base + 1))) xsTypeError("Missing CDR field");
			xsmcGetAt(xsVar(base + SLOTS), xsVar(base), xsVar(base + 2));
		} else xsmcGetIndex(xsVar(base + SLOTS), xsVar(base), i);
		encode(the, frame, child, depth + 1);
		if (kind == STRUCT) child = frame->plan->nodes[child].next;
	}
}

void xs_espnow_cdr_encode(xsMachine *the)
{
	xsmcVars(SLOTS);
	Frame *frame = calloc(1, sizeof(Frame));
	if (!frame) xsUnknownError("Cannot allocate CDR encoder");
	frame->plan = xsmcGetHostData(xsArg(0));
	frame->limit = xsmcToUnsigned(xsArg(2)) - 4;
	frame->endian = UCDR_LITTLE_ENDIANNESS;
	xsTry {
		xsVar(0) = xsArg(1);
		encode(the, frame, 0, 0);
		/* Copy from native storage only after XS has allocated the result. */
		xsmcSetArrayBuffer(xsResult, NULL, frame->offset + 4);
		uint8_t *output = xsmcToArrayBuffer(xsResult);
		output[0] = 0; output[1] = 1; output[2] = 0;
		output[3] = (4 - (frame->offset % 4)) % 4;
		if (frame->offset) memcpy(output + 4, frame->data, frame->offset);
	}
	xsCatch {
		free(frame->data); free(frame);
		xsThrow(xsException);
	}
	free(frame->data); free(frame);
}

/* Validate standard UTF-8 and reject embedded NUL before calling TextDecoder.
 * This keeps malformed frames out of exception-based tryDecode control flow. */
static bool validText(const uint8_t *p, size_t length)
{
	for (size_t i = 0; i < length;) {
		uint32_t c = p[i++], min;
		int tail;
		if (!c) return false;
		if (c < 0x80) continue;
		if (c >= 0xc2 && c <= 0xdf) { c &= 31; tail = 1; min = 0x80; }
		else if (c >= 0xe0 && c <= 0xef) { c &= 15; tail = 2; min = 0x800; }
		else if (c >= 0xf0 && c <= 0xf4) { c &= 7; tail = 3; min = 0x10000; }
		else return false;
		if (length - i < (size_t)tail) return false;
		while (tail--) {
			if ((p[i] & 0xc0) != 0x80) return false;
			c = (c << 6) | (p[i++] & 63);
		}
		if (c < min || c > 0x10ffff || (c >= 0xd800 && c <= 0xdfff)) return false;
	}
	return true;
}
static void decode(xsMachine *the, Frame *frame, uint32_t index, int depth)
{
	if (frame->error) return;
	if (depth > 16) { frame->error = 2; return; }
	const int base = depth * SLOTS;
	Node *node = &frame->plan->nodes[index];
	const uint32_t kind = node->kind;
	if (kind < 11) {
		if (!available(frame, scalarSizes[kind], scalarSizes[kind])) return;
		ucdrBuffer ub = cursor(frame);
		double number = 0;
		#define READ_CASE(KIND, TYPE, SUFFIX) case KIND: { TYPE v; ucdr_deserialize_##SUFFIX(&ub, &v); number = v; break; }
		switch (kind) {
			READ_CASE(0, uint8_t, uint8_t)
			READ_CASE(1, int8_t, int8_t)
			READ_CASE(2, uint16_t, uint16_t)
			READ_CASE(3, int16_t, int16_t)
			READ_CASE(4, uint32_t, uint32_t)
			READ_CASE(5, int32_t, int32_t)
			READ_CASE(6, float, float)
			READ_CASE(7, double, double)
			READ_CASE(8, uint8_t, uint8_t)
			case 9: {
				int64_t v; ucdr_deserialize_int64_t(&ub, &v);
				if (v < -INT64_C(9007199254740991) || v > INT64_C(9007199254740991)) frame->error = 1;
				number = (double)v; break;
			}
			case 10: {
				uint64_t v; ucdr_deserialize_uint64_t(&ub, &v);
				if (v > UINT64_C(9007199254740991)) frame->error = 1;
				number = (double)v; break;
			}
		}
		#undef READ_CASE
		frame->offset = ub.offset;
		if (kind == 8) {
			if (number > 1) frame->error = 2;
			xsmcSetBoolean(xsVar(base), number != 0);
		} else xsmcSetNumber(xsVar(base), number);
		return;
	}
	if (kind == 11 || kind == 12) {
		uint32_t length = getLength(frame);
		if (frame->error) return;
		if ((kind == 11 && !length) || length - (kind == 11) > node->count) { frame->error = 1; return; }
		if (!available(frame, 1, length)) return;
		const uint8_t *data = frame->data + frame->offset;
		if (kind == 11 && (data[length - 1] != 0 || !validText(data, length - 1))) { frame->error = 2; return; }
		/* frame->data is native-owned and stable across JS allocations/callbacks. */
		xsmcSetArrayBuffer(xsVar(base), (void *)data, length - (kind == 11));
		if (kind == 11) xsVar(base) = xsCallFunction1(xsArg(2), xsUndefined, xsVar(base));
		frame->offset += length;
		return;
	}
	uint32_t count = node->count;
	if (kind == SEQUENCE) count = getLength(frame);
	if (frame->error) return;
	if (count > node->count) { frame->error = 1; return; }
	/* Each nonempty element consumes at least one byte. Schema creation rejects
	 * zero-width array elements, so attacker-controlled counts cannot amplify work. */
	if (kind != STRUCT && count > frame->capacity - frame->offset) { frame->error = 1; return; }
	if (kind == STRUCT) xsmcSetNewObject(xsVar(base));
	else xsmcSetNewArray(xsVar(base), count <= 64 ? count : 0);
	/* Siblings reuse the same child slots, including across recursive calls. */
	if (count) slots(the, base + SLOTS * 2);
	uint32_t child = node->child;
	for (uint32_t i = 0; i < count && !frame->error; i++) {
		decode(the, frame, child, depth + 1);
		if (frame->error) return;
		if (kind == STRUCT) {
			xsmcGetIndex(xsVar(base + 2), frame->plan->names, child);
			xsDefineAt(xsVar(base), xsVar(base + 2), xsVar(base + SLOTS), 0);
			child = frame->plan->nodes[child].next;
		} else xsmcSetIndex(xsVar(base), i, xsVar(base + SLOTS));
	}
}

void xs_espnow_cdr_decode(xsMachine *the)
{
	xsmcVars(SLOTS);
	void *input;
	xsUnsignedValue length;
	xsmcGetBufferReadable(xsArg(1), &input, &length);
	if (length < 4) { xsmcSetInteger(xsResult, 1); return; }
	const uint8_t *header = input;
	if (header[0] || header[1] > 1 || header[2] || header[3] > 3) {
		xsmcSetInteger(xsResult, 2); return;
	}
	const uint8_t padding = header[3];
	const ucdrEndianness endian = header[1] ? UCDR_LITTLE_ENDIANNESS : UCDR_BIG_ENDIANNESS;
	if (length - 4 > SIZE_MAX - sizeof(Frame)) xsRangeError("CDR frame too large");
	Frame *frame = malloc(sizeof(Frame) + (length - 4));
	if (!frame) xsUnknownError("Cannot allocate CDR decoder");
	frame->plan = xsmcGetHostData(xsArg(0));
	frame->capacity = length - 4;
	frame->endian = endian;
	frame->offset = 0;
	frame->error = 0;
	frame->data = (uint8_t *)(frame + 1);
	/* Snapshot before recursive JS allocation, getters, proxies or callbacks. */
	memcpy(frame->data, header + 4, frame->capacity);
	xsTry {
		decode(the, frame, 0, 0);
		const size_t expectedPadding = (4 - (frame->offset % 4)) % 4;
		if (!frame->error && padding != 0 && padding != expectedPadding) frame->error = 2;
		if (!frame->error && frame->offset != frame->capacity && frame->offset + padding != frame->capacity) frame->error = 1;
		if (frame->error) xsmcSetInteger(xsResult, frame->error);
		else xsResult = xsVar(0);
	}
	xsCatch {
		free(frame);
		xsThrow(xsException);
	}
	free(frame);
}
