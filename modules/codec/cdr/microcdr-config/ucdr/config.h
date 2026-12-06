/* Generated-equivalent configuration for vendored Micro CDR v2.0.2.
 * Upstream sources are unmodified. Shared by the XS and IDF builds. */
#ifndef _MICROCDR_CONFIG_H_
#define _MICROCDR_CONFIG_H_
#define MICROCDR_VERSION_MAJOR 2
#define MICROCDR_VERSION_MINOR 0
#define MICROCDR_VERSION_MICRO 2
#define MICROCDR_VERSION_STR "2.0.2"
#if defined(__BYTE_ORDER__) && (__BYTE_ORDER__ == __ORDER_BIG_ENDIAN__)
#define UCDR_MACHINE_ENDIANNESS UCDR_BIG_ENDIANNESS
#elif defined(_WIN32) || (defined(__BYTE_ORDER__) && (__BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__))
#define UCDR_MACHINE_ENDIANNESS UCDR_LITTLE_ENDIANNESS
#else
#error Unsupported machine endianness
#endif
#endif
