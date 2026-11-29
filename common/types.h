// ZperSwitch - common type definitions
#pragma once
#include <cstdint>
#include <cstddef>
#include <cstring>
#include <string>
#include <type_traits>

namespace zp {

using u8 = std::uint8_t;
using u16 = std::uint16_t;
using u32 = std::uint32_t;
using u64 = std::uint64_t;
using s8 = std::int8_t;
using s16 = std::int16_t;
using s32 = std::int32_t;
using s64 = std::int64_t;
using VAddr = std::uint64_t;  // guest virtual address

struct u128 {
    u64 lo = 0;
    u64 hi = 0;
    bool operator==(const u128& o) const { return lo == o.lo && hi == o.hi; }
};

template <typename T>
inline T bitcast_from(const void* p) {
    T v;
    std::memcpy(&v, p, sizeof(T));
    return v;
}

constexpr u64 Bits(u64 value, unsigned hi, unsigned lo) {
    return (value >> lo) & ((hi - lo + 1) >= 64 ? ~0ULL : ((1ULL << (hi - lo + 1)) - 1));
}
constexpr bool Bit(u64 value, unsigned n) { return (value >> n) & 1; }

constexpr s64 SignExtend(u64 value, unsigned bits) {
    const u64 m = 1ULL << (bits - 1);
    value &= (bits >= 64) ? ~0ULL : ((1ULL << bits) - 1);
    return static_cast<s64>((value ^ m) - m);
}

// Horizon-style result code (module + description). 0 = success.
struct Result {
    u32 raw = 0;
    constexpr Result() = default;
    constexpr explicit Result(u32 r) : raw(r) {}
    constexpr Result(u32 module, u32 desc) : raw((module & 0x1FF) | ((desc & 0x1FFF) << 9)) {}
    constexpr bool IsSuccess() const { return raw == 0; }
    constexpr bool IsError() const { return raw != 0; }
};
constexpr Result ResultSuccess{};

}  // namespace zp
