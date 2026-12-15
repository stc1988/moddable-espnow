#ifndef ESPNOW_XS_PROTOBUF_H
#define ESPNOW_XS_PROTOBUF_H

#include "xsmc.h"
#include "pb_encode.h"
#include "pb_decode.h"
#include <math.h>

// Expand the generated Nanopb FIELDLIST. Only optional 32-bit integers
// are supported. Missing fields stay absent, including on decode.
#define ESPNOW_CHECK_UINT32(n) ((n) >= 0 && (n) <= UINT32_MAX)
#define ESPNOW_CHECK_SINT32(n) ((n) >= INT32_MIN && (n) <= INT32_MAX)
#define ESPNOW_READ(ctx, storage, rule, type, field, tag) do { \
	xsmcGet(xsVar(0), xsArg(0), xsID(#field)); \
	xsType t = xsmcTypeOf(xsVar(0)); \
	if (t != xsUndefinedType) { \
		if (t != xsIntegerType && t != xsNumberType) xsTypeError(#field); \
		double n = xsmcToNumber(xsVar(0)); \
		if (!ESPNOW_CHECK_##type(n) || trunc(n) != n) xsRangeError(#field); \
		msg.has_##field = true; \
		msg.field = n; \
	} \
} while (0);

#define ESPNOW_WRITE(ctx, storage, rule, type, field, tag) do { \
	if (msg.has_##field) { \
		xsmcSetNumber(xsVar(0), msg.field); \
		xsmcSet(xsResult, xsID(#field), xsVar(0)); \
	} \
} while (0);

#define ESPNOW_PROTOBUF(message) \
void xs_##message##_encode(xsMachine *the) { \
	message msg = message##_init_zero; \
	pb_byte_t bytes[message##_size]; \
	xsmcVars(1); \
	message##_FIELDLIST(ESPNOW_READ, _) \
	pb_ostream_t out = pb_ostream_from_buffer(bytes, sizeof(bytes)); \
	if (!pb_encode(&out, message##_fields, &msg)) xsUnknownError("protobuf encode"); \
	xsmcSetArrayBuffer(xsResult, bytes, out.bytes_written); \
} \
void xs_##message##_tryDecode(xsMachine *the) { \
	message msg = message##_init_zero; \
	void *bytes; \
	xsUnsignedValue size; \
	xsmcVars(1); \
	xsmcGetBufferReadable(xsArg(0), &bytes, &size); \
	pb_istream_t in = pb_istream_from_buffer(bytes, size); \
	if (!pb_decode(&in, message##_fields, &msg)) return; \
	xsmcSetNewObject(xsResult); \
	message##_FIELDLIST(ESPNOW_WRITE, _) \
}

#endif
