// ZperSwitch - AArch64 instruction executor.
// Implemented: the ARMv8.0-A A64 integer instruction set used by EL0 code
// (data processing, branches, loads/stores incl. exclusives, system register
// subset), scalar single/double FP arithmetic/conversion, and a subset of
// Advanced SIMD (MOVI/MVNI/ORR/BIC imm, DUP/INS/UMOV/SMOV, vector logical,
// integer ADD/SUB/CMEQ/CMTST). Anything else raises HaltReason::Undefined so
// the kernel reports it instead of silently misbehaving.
#include "cpu/interpreter.h"

#include <cmath>
#include <limits>

#include "common/log.h"

namespace zp::cpu {

namespace {
inline u64 Mask(bool sf) { return sf ? ~0ULL : 0xFFFFFFFFULL; }
inline unsigned DataSize(bool sf) { return sf ? 64 : 32; }

inline u64 Ror(u64 v, unsigned amount, unsigned width) {
    amount %= width;
    const u64 m = width == 64 ? ~0ULL : ((1ULL << width) - 1);
    v &= m;
    if (amount == 0) return v;
    return ((v >> amount) | (v << (width - amount))) & m;
}

inline u64 Replicate(u64 v, unsigned esize) {
    u64 r = 0;
    for (unsigned i = 0; i < 64; i += esize) r |= v << i;
    return r;
}

inline u64 Ones(unsigned n) { return n >= 64 ? ~0ULL : ((1ULL << n) - 1); }

u64 ShiftReg(u64 v, unsigned type, unsigned amount, bool sf) {
    const unsigned w = DataSize(sf);
    v &= Mask(sf);
    switch (type) {
    case 0: return (v << amount) & Mask(sf);
    case 1: return v >> amount;
    case 2: return static_cast<u64>(SignExtend(v, w) >> amount) & Mask(sf);
    default: return Ror(v, amount, w);
    }
}

u64 ExtendReg(u64 v, unsigned option, unsigned shift) {
    u64 r;
    switch (option) {
    case 0: r = v & 0xFF; break;
    case 1: r = v & 0xFFFF; break;
    case 2: r = v & 0xFFFFFFFF; break;
    case 3: r = v; break;
    case 4: r = static_cast<u64>(SignExtend(v, 8)); break;
    case 5: r = static_cast<u64>(SignExtend(v, 16)); break;
    case 6: r = static_cast<u64>(SignExtend(v, 32)); break;
    default: r = v; break;
    }
    return r << shift;
}

inline float AsF(u32 b) { float f; std::memcpy(&f, &b, 4); return f; }
inline double AsD(u64 b) { double d; std::memcpy(&d, &b, 8); return d; }
inline u32 FBits(float f) { u32 b; std::memcpy(&b, &f, 4); return b; }
inline u64 DBits(double d) { u64 b; std::memcpy(&b, &d, 8); return b; }

inline u8* VBytes(u128& v) { return reinterpret_cast<u8*>(&v); }

u64 VElem(const u128& v, unsigned idx, unsigned esize_log2) {
    const unsigned bytes = 1u << esize_log2;
    u64 out = 0;
    std::memcpy(&out, reinterpret_cast<const u8*>(&v) + idx * bytes, bytes);
    return out;
}
void SetVElem(u128& v, unsigned idx, unsigned esize_log2, u64 val) {
    const unsigned bytes = 1u << esize_log2;
    std::memcpy(VBytes(v) + idx * bytes, &val, bytes);
}

// Float -> integer conversion with saturation and explicit rounding.
template <typename F>
u64 FpToInt(F value, unsigned rmode_kind, bool is_signed, bool sf) {
    // rmode_kind: 0 nearest-even, 1 +inf, 2 -inf, 3 zero, 4 nearest-away
    if (std::isnan(value)) return 0;
    long double r;
    switch (rmode_kind) {
    case 0: r = std::nearbyintl((long double)value); break;  // host default rounding: nearest-even
    case 1: r = std::ceil((long double)value); break;
    case 2: r = std::floor((long double)value); break;
    case 4: r = std::round((long double)value); break;
    default: r = std::trunc((long double)value); break;
    }
    if (is_signed) {
        const long double lo = sf ? (long double)std::numeric_limits<s64>::min() : (long double)std::numeric_limits<s32>::min();
        const long double hi = sf ? (long double)std::numeric_limits<s64>::max() : (long double)std::numeric_limits<s32>::max();
        if (r <= lo) return static_cast<u64>(sf ? std::numeric_limits<s64>::min() : (s64)std::numeric_limits<s32>::min()) & Mask(sf);
        if (r >= hi) return static_cast<u64>(sf ? std::numeric_limits<s64>::max() : (s64)std::numeric_limits<s32>::max()) & Mask(sf);
        return static_cast<u64>(static_cast<s64>(r)) & Mask(sf);
    }
    if (r <= 0) return 0;
    const long double hi = sf ? 18446744073709551615.0L : 4294967295.0L;
    if (r >= hi) return Mask(sf);
    return static_cast<u64>(r) & Mask(sf);
}

template <typename F>
F RoundToIntegral(F v, unsigned mode) {
    switch (mode) {
    case 0: return static_cast<F>(std::nearbyint(v));  // host default mode is nearest-even
    case 1: return std::ceil(v);
    case 2: return std::floor(v);
    case 3: return std::trunc(v);
    case 4: return std::round(v);
    default: return static_cast<F>(std::nearbyint(v));
    }
}

u32 FpCompareFlags(double a, double b) {
    if (std::isnan(a) || std::isnan(b)) return kFlagC | kFlagV;
    if (a == b) return kFlagZ | kFlagC;
    if (a < b) return kFlagN;
    return kFlagC;
}

u64 VfpExpandImm(unsigned imm8, bool dbl) {
    const u64 sign = (imm8 >> 7) & 1;
    const u64 b6 = (imm8 >> 6) & 1;
    const u64 frac = imm8 & 0xF;
    const u64 exp_lo = (imm8 >> 4) & 3;
    if (dbl) {
        const u64 exp = ((b6 ^ 1) << 10) | ((b6 ? 0xFFULL : 0) << 2) | exp_lo;
        return (sign << 63) | (exp << 52) | (frac << 48);
    }
    const u64 exp = ((b6 ^ 1) << 7) | ((b6 ? 0x1FULL : 0) << 2) | exp_lo;
    return (sign << 31) | (exp << 23) | (frac << 19);
}

u64 AdvSimdExpandImm(unsigned op, unsigned cmode, u64 imm8) {
    switch (cmode >> 1) {
    case 0: return Replicate(imm8, 32);
    case 1: return Replicate(imm8 << 8, 32);
    case 2: return Replicate(imm8 << 16, 32);
    case 3: return Replicate(imm8 << 24, 32);
    case 4: return Replicate(imm8, 16);
    case 5: return Replicate(imm8 << 8, 16);
    case 6:
        return (cmode & 1) ? Replicate((imm8 << 16) | 0xFFFF, 32) : Replicate((imm8 << 8) | 0xFF, 32);
    default:
        if ((cmode & 1) == 0 && op == 0) return Replicate(imm8, 8);
        if ((cmode & 1) == 0 && op == 1) {
            u64 r = 0;
            for (int i = 0; i < 8; ++i)
                if ((imm8 >> i) & 1) r |= 0xFFULL << (i * 8);
            return r;
        }
        if (op == 0) {  // FMOV single, replicated
            return Replicate(VfpExpandImm(static_cast<unsigned>(imm8), false), 32);
        }
        return VfpExpandImm(static_cast<unsigned>(imm8), true);
    }
}
}  // namespace

bool DecodeBitMasks(bool n, unsigned imms, unsigned immr, bool immediate, unsigned datasize, u64& wmask,
                    u64& tmask) {
    const unsigned combined = (n ? 0x40u : 0u) | (~imms & 0x3Fu);
    int len = -1;
    for (int i = 6; i >= 0; --i)
        if ((combined >> i) & 1) { len = i; break; }
    if (len < 1) return false;
    const unsigned levels = (1u << len) - 1;
    if (immediate && (imms & levels) == levels) return false;
    const unsigned s = imms & levels, r = immr & levels;
    const unsigned diff = (s - r) & levels;
    const unsigned esize = 1u << len;
    if (esize > datasize) return false;
    const u64 welem = Ones(s + 1), telem = Ones(diff + 1);
    wmask = Replicate(Ror(welem, r, esize), esize);
    tmask = Replicate(telem, esize);
    if (datasize == 32) { wmask &= 0xFFFFFFFF; tmask &= 0xFFFFFFFF; }
    return true;
}

bool Executor::CondHolds(unsigned cond) const {
    const bool n = st_.nzcv & kFlagN, z = st_.nzcv & kFlagZ, c = st_.nzcv & kFlagC, v = st_.nzcv & kFlagV;
    bool r;
    switch (cond >> 1) {
    case 0: r = z; break;
    case 1: r = c; break;
    case 2: r = n; break;
    case 3: r = v; break;
    case 4: r = c && !z; break;
    case 5: r = n == v; break;
    case 6: r = (n == v) && !z; break;
    default: r = true; break;
    }
    if ((cond & 1) && cond != 15) r = !r;
    return r;
}

u64 Executor::AddWithCarry(bool sf, u64 a, u64 b, bool carry_in, u32* nzcv_out) const {
    u64 result;
    u32 f = 0;
    if (sf) {
        const unsigned __int128 usum = (unsigned __int128)a + b + (carry_in ? 1 : 0);
        result = static_cast<u64>(usum);
        if (usum >> 64) f |= kFlagC;
        if (((a ^ result) & (b ^ result)) >> 63) f |= kFlagV;
        if (result >> 63) f |= kFlagN;
    } else {
        a &= 0xFFFFFFFF; b &= 0xFFFFFFFF;
        const u64 usum = a + b + (carry_in ? 1 : 0);
        result = usum & 0xFFFFFFFF;
        if (usum >> 32) f |= kFlagC;
        if ((((a ^ result) & (b ^ result)) >> 31) & 1) f |= kFlagV;
        if ((result >> 31) & 1) f |= kFlagN;
    }
    if (result == 0) f |= kFlagZ;
    if (nzcv_out) *nzcv_out = f;
    return result;
}

bool Executor::Abort(ExceptionInfo& exc, const memory::Fault& f) {
    exc.reason = HaltReason::DataAbort;
    exc.pc = st_.pc;
    exc.fault_addr = f.addr;
    exc.fault_write = f.write;
    return false;
}

StepResult Executor::Undefined(const DecodedInst& d, ExceptionInfo& exc) {
    exc.reason = HaltReason::Undefined;
    exc.instruction = d.raw;
    exc.pc = st_.pc;
    return StepResult::Halt;
}

template <typename T>
bool Executor::Load(VAddr a, T& v, ExceptionInfo& exc) {
    memory::Fault f;
    if (mem_.Read(a, v, &f)) return true;
    return Abort(exc, f);
}

template <typename T>
bool Executor::Store(VAddr a, T v, ExceptionInfo& exc) {
    memory::Fault f;
    if (mem_.Write(a, v, &f)) return true;
    return Abort(exc, f);
}

bool Executor::LoadSized(VAddr a, unsigned size, u64& out, ExceptionInfo& exc) {
    switch (size) {
    case 0: { u8 v; if (!Load(a, v, exc)) return false; out = v; return true; }
    case 1: { u16 v; if (!Load(a, v, exc)) return false; out = v; return true; }
    case 2: { u32 v; if (!Load(a, v, exc)) return false; out = v; return true; }
    default: { u64 v; if (!Load(a, v, exc)) return false; out = v; return true; }
    }
}

bool Executor::StoreSized(VAddr a, unsigned size, u64 v, ExceptionInfo& exc) {
    switch (size) {
    case 0: return Store<u8>(a, static_cast<u8>(v), exc);
    case 1: return Store<u16>(a, static_cast<u16>(v), exc);
    case 2: return Store<u32>(a, static_cast<u32>(v), exc);
    default: return Store<u64>(a, v, exc);
    }
}

bool Executor::LoadVec(VAddr a, unsigned size, unsigned rt, ExceptionInfo& exc) {
    if (size == 4) {
        u128 v;
        if (!Load(a, v, exc)) return false;
        st_.v[rt] = v;
        return true;
    }
    u64 v;
    if (!LoadSized(a, size, v, exc)) return false;
    st_.v[rt] = u128{v, 0};
    return true;
}

bool Executor::StoreVec(VAddr a, unsigned size, unsigned rt, ExceptionInfo& exc) {
    if (size == 4) return Store<u128>(a, st_.v[rt], exc);
    return StoreSized(a, size, st_.v[rt].lo, exc);
}

bool Executor::Fetch(VAddr pc, u32& raw, ExceptionInfo& exc) {
    memory::Fault f;
    if ((pc & 3) == 0 && mem_.Read(pc, raw, &f, true)) return true;
    exc.reason = HaltReason::PrefetchAbort;
    exc.pc = pc;
    exc.fault_addr = pc;
    return false;
}

StepResult Executor::ExecLoadStoreSingle(const DecodedInst& d, ExceptionInfo& exc, VAddr addr, unsigned size,
                                         unsigned opc, bool vec, unsigned rt) {
    if (vec) {
        const unsigned vsize = ((opc & 2) ? 4 : 0) | size;
        if (vsize > 4) return Undefined(d, exc);
        const bool load = opc & 1;
        if (!(load ? LoadVec(addr, vsize, rt, exc) : StoreVec(addr, vsize, rt, exc))) return StepResult::Halt;
        return StepResult::Continue;
    }
    switch (opc) {
    case 0:
        if (!StoreSized(addr, size, X(rt), exc)) return StepResult::Halt;
        break;
    case 1: {
        u64 v;
        if (!LoadSized(addr, size, v, exc)) return StepResult::Halt;
        SetX(rt, v);
        break;
    }
    case 2:
    case 3: {
        if (size == 3) {
            if (opc == 2) return StepResult::Continue;  // PRFM - prefetch hint, no architectural effect
            return Undefined(d, exc);
        }
        if (size == 2 && opc == 3) return Undefined(d, exc);
        u64 v;
        if (!LoadSized(addr, size, v, exc)) return StepResult::Halt;
        const s64 sv = SignExtend(v, 8u << size);
        SetX(rt, opc == 2 ? static_cast<u64>(sv) : (static_cast<u64>(sv) & 0xFFFFFFFF));
        break;
    }
    }
    return StepResult::Continue;
}

StepResult Executor::ExecPair(const DecodedInst& d, ExceptionInfo& exc) {
    const u32 raw = d.raw;
    const unsigned opc = Bits(raw, 31, 30), mode = Bits(raw, 24, 23);
    const bool vec = Bit(raw, 26), load = Bit(raw, 22);
    const unsigned rt = raw & 31, rn = (raw >> 5) & 31, rt2 = Bits(raw, 14, 10);
    unsigned scale;
    bool signed_w = false;
    if (vec) {
        if (opc == 3) return Undefined(d, exc);
        scale = 2 + opc;
    } else {
        if (opc == 3 || (opc == 1 && !load)) return Undefined(d, exc);
        scale = (opc == 2) ? 3 : 2;
        signed_w = opc == 1;
    }
    const s64 offset = SignExtend(Bits(raw, 21, 15), 7) << scale;
    const u64 base = XSp(rn);
    const VAddr addr = (mode == 1) ? base : base + offset;  // post-index uses unmodified base
    const u64 esz = 1ULL << scale;
    if (vec) {
        if (load) {
            u128 a{}, b{};
            if (scale == 4) {
                if (!Load(addr, a, exc) || !Load(addr + 16, b, exc)) return StepResult::Halt;
            } else {
                u64 x, y;
                if (!LoadSized(addr, scale, x, exc) || !LoadSized(addr + esz, scale, y, exc)) return StepResult::Halt;
                a = {x, 0}; b = {y, 0};
            }
            st_.v[rt] = a;
            st_.v[rt2] = b;
        } else {
            if (!StoreVec(addr, scale, rt, exc) || !StoreVec(addr + esz, scale, rt2, exc)) return StepResult::Halt;
        }
    } else {
        if (load) {
            u64 a, b;
            if (!LoadSized(addr, scale, a, exc) || !LoadSized(addr + esz, scale, b, exc)) return StepResult::Halt;
            if (signed_w) { a = static_cast<u64>(SignExtend(a, 32)); b = static_cast<u64>(SignExtend(b, 32)); }
            SetX(rt, a);
            SetX(rt2, b);
        } else {
            if (!StoreSized(addr, scale, X(rt), exc) || !StoreSized(addr + esz, scale, X(rt2), exc))
                return StepResult::Halt;
        }
    }
    if (mode == 1 || mode == 3) SetXSp(rn, base + offset);
    return StepResult::Continue;
}

StepResult Executor::ExecExclusive(const DecodedInst& d, ExceptionInfo& exc) {
    const u32 raw = d.raw;
    const unsigned size = Bits(raw, 31, 30);
    const bool o2 = Bit(raw, 23), load = Bit(raw, 22), o1 = Bit(raw, 21);
    const unsigned rs = Bits(raw, 20, 16), rt2 = Bits(raw, 14, 10), rn = (raw >> 5) & 31, rt = raw & 31;
    const VAddr addr = XSp(rn);
    if (o2 && o1) return Undefined(d, exc);  // CAS family (ARMv8.1) is not part of the Switch CPU
    if (o2) {
        // Load-acquire / store-release: ordinary access + full barrier on a single core.
        std::atomic_thread_fence(std::memory_order_seq_cst);
        if (load) {
            u64 v;
            if (!LoadSized(addr, size, v, exc)) return StepResult::Halt;
            SetX(rt, v);
        } else if (!StoreSized(addr, size, X(rt), exc)) {
            return StepResult::Halt;
        }
        return StepResult::Continue;
    }
    if (o1) {  // pair exclusives
        if (size < 2) return Undefined(d, exc);
        const unsigned es = size == 2 ? 2 : 3;
        const u64 esz = 1ULL << es;
        if (load) {
            u64 a, b;
            if (!LoadSized(addr, es, a, exc) || !LoadSized(addr + esz, es, b, exc)) return StepResult::Halt;
            mem_.ExclusiveMark(addr, esz * 2);
            SetX(rt, a);
            SetX(rt2, b);
        } else {
            u32 status = 1;
            if (mem_.ExclusiveCheckAndClear(addr, esz * 2)) {
                if (!StoreSized(addr, es, X(rt), exc) || !StoreSized(addr + esz, es, X(rt2), exc))
                    return StepResult::Halt;
                status = 0;
            }
            SetX(rs, status);
        }
        return StepResult::Continue;
    }
    if (load) {
        u64 v;
        if (!LoadSized(addr, size, v, exc)) return StepResult::Halt;
        mem_.ExclusiveMark(addr, 1ULL << size);
        SetX(rt, v);
    } else {
        u32 status = 1;
        if (mem_.ExclusiveCheckAndClear(addr, 1ULL << size)) {
            if (!StoreSized(addr, size, X(rt), exc)) return StepResult::Halt;
            status = 0;
        }
        SetX(rs, status);
    }
    return StepResult::Continue;
}

StepResult Executor::ExecSystem(const DecodedInst& d, ExceptionInfo& exc) {
    const u32 raw = d.raw;
    const unsigned op0 = 2 + Bit(raw, 19), op1 = Bits(raw, 18, 16), crn = Bits(raw, 15, 12),
                   crm = Bits(raw, 11, 8), op2 = Bits(raw, 7, 5), rt = raw & 31;
    const u32 key = (op0 << 14) | (op1 << 11) | (crn << 7) | (crm << 3) | op2;
    auto K = [](u32 a, u32 b, u32 c, u32 dd, u32 e) { return (a << 14) | (b << 11) | (c << 7) | (dd << 3) | e; };
    if (d.op == Op::Mrs) {
        u64 v;
        if (key == K(3, 3, 4, 2, 0)) v = st_.nzcv;
        else if (key == K(3, 3, 4, 4, 0)) v = st_.fpcr;
        else if (key == K(3, 3, 4, 4, 1)) v = st_.fpsr;
        else if (key == K(3, 3, 13, 0, 2)) v = st_.tpidr_el0;
        else if (key == K(3, 3, 13, 0, 3)) v = st_.tpidrro_el0;
        else if (key == K(3, 3, 14, 0, 0)) v = hooks_.CounterFrequency();
        else if (key == K(3, 3, 14, 0, 1) || key == K(3, 3, 14, 0, 2)) v = hooks_.CounterValue();
        else if (key == K(3, 3, 0, 0, 1)) v = 0x8444C004;  // CTR_EL0 as reported by Cortex-A57
        else if (key == K(3, 3, 0, 0, 7)) v = 4;           // DCZID_EL0: 64-byte DC ZVA blocks
        else return Undefined(d, exc);
        SetX(rt, v);
        return StepResult::Continue;
    }
    if (d.op == Op::MsrReg) {
        const u64 v = X(rt);
        if (key == K(3, 3, 4, 2, 0)) st_.nzcv = static_cast<u32>(v) & 0xF0000000;
        else if (key == K(3, 3, 4, 4, 0)) st_.fpcr = static_cast<u32>(v);
        else if (key == K(3, 3, 4, 4, 1)) st_.fpsr = static_cast<u32>(v);
        else if (key == K(3, 3, 13, 0, 2)) st_.tpidr_el0 = v;
        else return Undefined(d, exc);
        return StepResult::Continue;
    }
    if (d.op == Op::MsrImm) return StepResult::Continue;  // PSTATE fields (DAIF etc.) are not visible at EL0
    // SYS: cache maintenance
    if (op1 == 3 && crn == 7 && crm == 4 && op2 == 1) {  // DC ZVA
        const VAddr a = X(rt) & ~63ULL;
        for (int i = 0; i < 8; ++i)
            if (!Store<u64>(a + i * 8, 0, exc)) return StepResult::Halt;
        return StepResult::Continue;
    }
    if (crn == 7 && crm == 5) {  // IC IVAU / IALLU
        if (op1 == 3 && op2 == 1) hooks_.InvalidateCode(X(rt) & ~63ULL, 64);
        else hooks_.InvalidateCode(0, ~0ULL);
        return StepResult::Continue;
    }
    return StepResult::Continue;  // DC CVAC/CIVAC/CVAU: no-op (coherent host memory)
}

StepResult Executor::ExecFp(const DecodedInst& d, ExceptionInfo& exc) {
    const u32 raw = d.raw;
    const unsigned rd = raw & 31, rn = (raw >> 5) & 31, rm = (raw >> 16) & 31;
    const unsigned type = Bits(raw, 23, 22);
    auto get = [&](unsigned r) -> double { return type == 0 ? AsF(static_cast<u32>(st_.v[r].lo)) : AsD(st_.v[r].lo); };
    auto set = [&](unsigned r, double val) {
        st_.v[r] = type == 0 ? u128{FBits(static_cast<float>(val)), 0} : u128{DBits(val), 0};
    };
    switch (d.op) {
    case Op::FpDp2: {
        if (type > 1) return Undefined(d, exc);
        const unsigned opcode = Bits(raw, 15, 12);
        double r;
        if (type == 0) {
            const float a = AsF(static_cast<u32>(st_.v[rn].lo)), b = AsF(static_cast<u32>(st_.v[rm].lo));
            float fr;
            switch (opcode) {
            case 0: fr = a * b; break;
            case 1: fr = a / b; break;
            case 2: fr = a + b; break;
            case 3: fr = a - b; break;
            case 4: fr = (std::isnan(a) || std::isnan(b)) ? std::numeric_limits<float>::quiet_NaN() : std::fmax(a, b); break;
            case 5: fr = (std::isnan(a) || std::isnan(b)) ? std::numeric_limits<float>::quiet_NaN() : std::fmin(a, b); break;
            case 6: fr = std::fmax(a, b); break;
            case 7: fr = std::fmin(a, b); break;
            case 8: fr = -(a * b); break;
            default: return Undefined(d, exc);
            }
            st_.v[rd] = u128{FBits(fr), 0};
            return StepResult::Continue;
        }
        const double a = get(rn), b = get(rm);
        switch (opcode) {
        case 0: r = a * b; break;
        case 1: r = a / b; break;
        case 2: r = a + b; break;
        case 3: r = a - b; break;
        case 4: r = (std::isnan(a) || std::isnan(b)) ? std::numeric_limits<double>::quiet_NaN() : std::fmax(a, b); break;
        case 5: r = (std::isnan(a) || std::isnan(b)) ? std::numeric_limits<double>::quiet_NaN() : std::fmin(a, b); break;
        case 6: r = std::fmax(a, b); break;
        case 7: r = std::fmin(a, b); break;
        case 8: r = -(a * b); break;
        default: return Undefined(d, exc);
        }
        set(rd, r);
        return StepResult::Continue;
    }
    case Op::FpDp1: {
        if (type > 1) return Undefined(d, exc);
        const unsigned opcode = Bits(raw, 20, 15);
        if (opcode == 4 || opcode == 5) {  // FCVT between single/double
            const double v = get(rn);
            st_.v[rd] = opcode == 4 ? u128{FBits(static_cast<float>(v)), 0} : u128{DBits(v), 0};
            return StepResult::Continue;
        }
        if (type == 0) {
            const float a = AsF(static_cast<u32>(st_.v[rn].lo));
            float r;
            switch (opcode) {
            case 0: r = a; break;
            case 1: r = std::fabs(a); break;
            case 2: r = -a; break;
            case 3: r = std::sqrt(a); break;
            case 8: r = RoundToIntegral(a, 0); break;
            case 9: r = RoundToIntegral(a, 1); break;
            case 10: r = RoundToIntegral(a, 2); break;
            case 11: r = RoundToIntegral(a, 3); break;
            case 12: r = RoundToIntegral(a, 4); break;
            case 14: case 15: r = RoundToIntegral(a, 0); break;
            default: return Undefined(d, exc);
            }
            st_.v[rd] = u128{FBits(r), 0};
            return StepResult::Continue;
        }
        const double a = get(rn);
        double r;
        switch (opcode) {
        case 0: r = a; break;
        case 1: r = std::fabs(a); break;
        case 2: r = -a; break;
        case 3: r = std::sqrt(a); break;
        case 8: r = RoundToIntegral(a, 0); break;
        case 9: r = RoundToIntegral(a, 1); break;
        case 10: r = RoundToIntegral(a, 2); break;
        case 11: r = RoundToIntegral(a, 3); break;
        case 12: r = RoundToIntegral(a, 4); break;
        case 14: case 15: r = RoundToIntegral(a, 0); break;
        default: return Undefined(d, exc);
        }
        set(rd, r);
        return StepResult::Continue;
    }
    case Op::FpDp3: {
        if (type > 1) return Undefined(d, exc);
        const unsigned ra = Bits(raw, 14, 10);
        const bool o1 = Bit(raw, 21), o0 = Bit(raw, 15);
        if (type == 0) {
            const float a = AsF(static_cast<u32>(st_.v[ra].lo)), n = AsF(static_cast<u32>(st_.v[rn].lo)),
                        m = AsF(static_cast<u32>(st_.v[rm].lo));
            float r;
            if (!o1 && !o0) r = std::fma(n, m, a);
            else if (!o1 && o0) r = std::fma(-n, m, a);
            else if (o1 && !o0) r = std::fma(-n, m, -a);
            else r = std::fma(n, m, -a);
            st_.v[rd] = u128{FBits(r), 0};
        } else {
            const double a = get(ra), n = get(rn), m = get(rm);
            double r;
            if (!o1 && !o0) r = std::fma(n, m, a);
            else if (!o1 && o0) r = std::fma(-n, m, a);
            else if (o1 && !o0) r = std::fma(-n, m, -a);
            else r = std::fma(n, m, -a);
            set(rd, r);
        }
        return StepResult::Continue;
    }
    case Op::FpCmp: {
        if (type > 1) return Undefined(d, exc);
        const double a = get(rn), b = Bit(raw, 3) ? 0.0 : get(rm);
        st_.nzcv = FpCompareFlags(a, b);
        return StepResult::Continue;
    }
    case Op::FpCsel: {
        if (type > 1) return Undefined(d, exc);
        st_.v[rd] = CondHolds(Bits(raw, 15, 12)) ? st_.v[rn] : st_.v[rm];
        if (type == 0) st_.v[rd].lo &= 0xFFFFFFFF;
        st_.v[rd].hi = 0;
        return StepResult::Continue;
    }
    case Op::FpImm: {
        if (type > 1) return Undefined(d, exc);
        st_.v[rd] = u128{VfpExpandImm(Bits(raw, 20, 13), type == 1), 0};
        return StepResult::Continue;
    }
    case Op::FpIntConv: {
        const bool sf = Bit(raw, 31);
        const unsigned rmode = Bits(raw, 20, 19), opcode = Bits(raw, 18, 16);
        // FMOV general <-> FP
        if (opcode == 6 || opcode == 7) {
            const bool to_fp = opcode == 7;
            if (rmode == 1 && type == 2 && sf) {  // FMOV Xd, Vn.D[1] / FMOV Vd.D[1], Xn
                if (to_fp) st_.v[rd].hi = X(rn);
                else SetX(rd, st_.v[rn].hi);
                return StepResult::Continue;
            }
            if (rmode != 0) return Undefined(d, exc);
            if (to_fp) {
                st_.v[rd] = u128{sf ? X(rn) : (X(rn) & 0xFFFFFFFF), 0};
            } else {
                SetX(rd, sf ? st_.v[rn].lo : (st_.v[rn].lo & 0xFFFFFFFF));
            }
            return StepResult::Continue;
        }
        if (type > 1) return Undefined(d, exc);
        if (rmode == 0 && (opcode == 2 || opcode == 3)) {  // SCVTF / UCVTF
            const u64 src = Reg(rn, sf);
            double v;
            if (opcode == 2) v = sf ? static_cast<double>(static_cast<s64>(src)) : static_cast<double>(static_cast<s32>(src));
            else v = static_cast<double>(src);
            if (type == 0) {
                float fv = opcode == 2 ? (sf ? static_cast<float>(static_cast<s64>(src)) : static_cast<float>(static_cast<s32>(src)))
                                       : static_cast<float>(src);
                st_.v[rd] = u128{FBits(fv), 0};
            } else {
                st_.v[rd] = u128{DBits(v), 0};
            }
            return StepResult::Continue;
        }
        if (opcode <= 1 || opcode == 4 || opcode == 5) {
            unsigned kind;
            if (opcode >= 4) {
                if (rmode != 0) return Undefined(d, exc);
                kind = 4;  // FCVTA*
            } else {
                static const unsigned map[] = {0, 1, 2, 3};
                kind = map[rmode];
            }
            const bool is_signed = (opcode & 1) == 0;
            const u64 r = type == 0 ? FpToInt(AsF(static_cast<u32>(st_.v[rn].lo)), kind, is_signed, sf)
                                    : FpToInt(AsD(st_.v[rn].lo), kind, is_signed, sf);
            SetX(rd, r);
            return StepResult::Continue;
        }
        return Undefined(d, exc);
    }
    default:
        return Undefined(d, exc);
    }
}

StepResult Executor::ExecSimd(const DecodedInst& d, ExceptionInfo& exc) {
    const u32 raw = d.raw;
    const unsigned rd = raw & 31, rn = (raw >> 5) & 31, rm = (raw >> 16) & 31;
    const bool q = Bit(raw, 30);
    switch (d.op) {
    case Op::SimdModImm: {
        const unsigned op = Bit(raw, 29), cmode = Bits(raw, 15, 12);
        const u64 imm8 = (Bits(raw, 18, 16) << 5) | Bits(raw, 9, 5);
        if (cmode == 15 && op == 1 && !q) return Undefined(d, exc);
        const u64 imm = AdvSimdExpandImm(op, cmode, imm8);
        u128& v = st_.v[rd];
        const bool is_orr_bic = (cmode & 1) && (cmode >> 2) != 3 ;
        const bool is_mvni = !is_orr_bic && op == 1 && cmode < 14;
        u64 lo, hi;
        if (is_orr_bic) {
            lo = op ? (v.lo & ~imm) : (v.lo | imm);
            hi = op ? (v.hi & ~imm) : (v.hi | imm);
        } else {
            lo = hi = is_mvni ? ~imm : imm;
        }
        v = u128{lo, q ? hi : 0};
        return StepResult::Continue;
    }
    case Op::SimdCopy: {
        const bool op = Bit(raw, 29);
        const unsigned imm5 = Bits(raw, 20, 16), imm4 = Bits(raw, 14, 11);
        unsigned size = 0;
        while (size < 4 && !((imm5 >> size) & 1)) ++size;
        if (size > 3) return Undefined(d, exc);
        const unsigned index = imm5 >> (size + 1);
        const unsigned elems = (q ? 16u : 8u) >> size;
        if (op) {  // INS (element)
            if (!q) return Undefined(d, exc);
            const unsigned src_idx = imm4 >> size;
            SetVElem(st_.v[rd], index, size, VElem(st_.v[rn], src_idx, size));
            return StepResult::Continue;
        }
        switch (imm4) {
        case 0: {  // DUP (element)
            const u64 e = VElem(st_.v[rn], index, size);
            u128 r{};
            for (unsigned i = 0; i < elems; ++i) SetVElem(r, i, size, e);
            st_.v[rd] = r;
            return StepResult::Continue;
        }
        case 1: {  // DUP (general)
            u128 r{};
            for (unsigned i = 0; i < elems; ++i) SetVElem(r, i, size, X(rn));
            st_.v[rd] = r;
            return StepResult::Continue;
        }
        case 3:  // INS (general)
            SetVElem(st_.v[rd], index, size, X(rn));
            return StepResult::Continue;
        case 5: {  // SMOV
            const s64 v = SignExtend(VElem(st_.v[rn], index, size), 8u << size);
            SetX(rd, q ? static_cast<u64>(v) : (static_cast<u64>(v) & 0xFFFFFFFF));
            return StepResult::Continue;
        }
        case 7:  // UMOV
            SetX(rd, VElem(st_.v[rn], index, size));
            return StepResult::Continue;
        default:
            return Undefined(d, exc);
        }
    }
    case Op::SimdThreeSame: {
        const bool u = Bit(raw, 29);
        const unsigned size = Bits(raw, 23, 22), opcode = Bits(raw, 15, 11);
        const u128 a = st_.v[rn], b = st_.v[rm], dv = st_.v[rd];
        u128 r{};
        if (opcode == 3) {
            auto f = [&](u64 x, u64 y, u64 z) -> u64 {
                if (!u) {
                    switch (size) { case 0: return x & y; case 1: return x & ~y; case 2: return x | y; default: return x | ~y; }
                }
                switch (size) {
                case 0: return x ^ y;
                case 1: return (z & x) | (~z & y);  // BSL: d = (d & n) | (~d & m)
                case 2: return (y & x) | (~y & z);  // BIT: insert n where m set
                default: return (~y & x) | (y & z); // BIF: insert n where m clear
                }
            };
            r.lo = f(a.lo, b.lo, dv.lo);
            r.hi = f(a.hi, b.hi, dv.hi);
        } else if (opcode == 16 || opcode == 17) {
            if (size == 3 && !q) return Undefined(d, exc);
            const unsigned elems = (q ? 16u : 8u) >> size;
            const u64 m = Ones(8u << size);
            for (unsigned i = 0; i < elems; ++i) {
                const u64 x = VElem(a, i, size), y = VElem(b, i, size);
                u64 v;
                if (opcode == 16) v = u ? (x - y) : (x + y);
                else v = u ? (x == y ? m : 0) : ((x & y) ? m : 0);
                SetVElem(r, i, size, v & m);
            }
        } else {
            return Undefined(d, exc);
        }
        if (!q) r.hi = 0;
        st_.v[rd] = r;
        return StepResult::Continue;
    }
    default:
        return Undefined(d, exc);
    }
}

StepResult Executor::Execute(const DecodedInst& d, ExceptionInfo& exc) {
    const u32 raw = d.raw;
    const unsigned rd = raw & 31, rn = (raw >> 5) & 31, rm = (raw >> 16) & 31;
    const bool sf = Bit(raw, 31);
    const VAddr pc = st_.pc;
    StepResult res = StepResult::Continue;

    switch (d.op) {
    case Op::Invalid:
        return Undefined(d, exc);

    // ---------------- data processing (immediate) ----------------
    case Op::Adr: {
        const s64 imm = SignExtend((Bits(raw, 23, 5) << 2) | Bits(raw, 30, 29), 21);
        SetX(rd, pc + imm);
        break;
    }
    case Op::Adrp: {
        const s64 imm = SignExtend((Bits(raw, 23, 5) << 2) | Bits(raw, 30, 29), 21);
        SetX(rd, (pc & ~0xFFFULL) + (static_cast<u64>(imm) << 12));
        break;
    }
    case Op::AddSubImm: {
        const bool sub = Bit(raw, 30), s = Bit(raw, 29);
        u64 imm = Bits(raw, 21, 10);
        if (Bit(raw, 22)) imm <<= 12;
        const u64 a = XSp(rn) & Mask(sf);
        u32 flags;
        const u64 r = sub ? AddWithCarry(sf, a, ~imm & Mask(sf), true, &flags) : AddWithCarry(sf, a, imm, false, &flags);
        if (s) { st_.nzcv = flags; SetReg(rd, sf, r); }
        else SetXSp(rd, r & Mask(sf));
        break;
    }
    case Op::LogicalImm: {
        const unsigned opc = Bits(raw, 30, 29);
        const bool n = Bit(raw, 22);
        if (!sf && n) return Undefined(d, exc);
        u64 wmask, tmask;
        if (!DecodeBitMasks(n, Bits(raw, 15, 10), Bits(raw, 21, 16), true, DataSize(sf), wmask, tmask))
            return Undefined(d, exc);
        const u64 a = Reg(rn, sf);
        u64 r;
        switch (opc) {
        case 0: r = a & wmask; break;
        case 1: r = a | wmask; break;
        case 2: r = a ^ wmask; break;
        default: r = a & wmask; break;
        }
        r &= Mask(sf);
        if (opc == 3) {
            st_.nzcv = ((r >> (DataSize(sf) - 1)) & 1 ? kFlagN : 0) | (r == 0 ? kFlagZ : 0);
            SetReg(rd, sf, r);
        } else {
            SetXSp(rd, r);
        }
        break;
    }
    case Op::MoveWide: {
        const unsigned opc = Bits(raw, 30, 29), hw = Bits(raw, 22, 21);
        if (opc == 1 || (!sf && hw > 1)) return Undefined(d, exc);
        const u64 imm = Bits(raw, 20, 5) << (hw * 16);
        u64 r;
        if (opc == 0) r = ~imm;
        else if (opc == 2) r = imm;
        else r = (X(rd) & ~(0xFFFFULL << (hw * 16))) | imm;
        SetReg(rd, sf, r & Mask(sf));
        break;
    }
    case Op::Bitfield: {
        const unsigned opc = Bits(raw, 30, 29);
        const bool n = Bit(raw, 22);
        if (opc == 3 || n != sf) return Undefined(d, exc);
        const unsigned immr = Bits(raw, 21, 16), imms = Bits(raw, 15, 10);
        u64 wmask, tmask;
        if (!DecodeBitMasks(n, imms, immr, false, DataSize(sf), wmask, tmask)) return Undefined(d, exc);
        const unsigned w = DataSize(sf);
        const u64 src = Reg(rn, sf);
        const u64 rot = Ror(src, immr, w);
        u64 r;
        if (opc == 0) {  // SBFM
            const u64 bot = rot & wmask;
            const u64 top = ((src >> imms) & 1) ? Mask(sf) : 0;
            r = (top & ~tmask) | (bot & tmask);
        } else if (opc == 1) {  // BFM
            const u64 dst = Reg(rd, sf);
            const u64 bot = (dst & ~wmask) | (rot & wmask);
            r = (dst & ~tmask) | (bot & tmask);
        } else {  // UBFM
            r = rot & wmask & tmask;
        }
        SetReg(rd, sf, r & Mask(sf));
        break;
    }
    case Op::Extract: {
        const bool n = Bit(raw, 22);
        const unsigned lsb = Bits(raw, 15, 10);
        if (n != sf || (!sf && lsb > 31)) return Undefined(d, exc);
        const unsigned w = DataSize(sf);
        const u64 hi = Reg(rn, sf), lo = Reg(rm, sf);
        u64 r = lsb == 0 ? lo : ((lo >> lsb) | (hi << (w - lsb)));
        SetReg(rd, sf, r & Mask(sf));
        break;
    }

    // ---------------- branches ----------------
    case Op::B:
        st_.pc = pc + (SignExtend(Bits(raw, 25, 0), 26) << 2);
        return StepResult::Branched;
    case Op::Bl:
        st_.x[30] = pc + 4;
        st_.pc = pc + (SignExtend(Bits(raw, 25, 0), 26) << 2);
        return StepResult::Branched;
    case Op::Cbz: {
        const bool nz = Bit(raw, 24);
        const bool zero = Reg(rd, sf) == 0;
        st_.pc = (zero != nz) ? pc + (SignExtend(Bits(raw, 23, 5), 19) << 2) : pc + 4;
        return StepResult::Branched;
    }
    case Op::Tbz: {
        const unsigned bit = (Bit(raw, 31) << 5) | Bits(raw, 23, 19);
        const bool set = (X(rd) >> bit) & 1;
        const bool nz = Bit(raw, 24);
        st_.pc = (set == nz) ? pc + (SignExtend(Bits(raw, 18, 5), 14) << 2) : pc + 4;
        return StepResult::Branched;
    }
    case Op::BCond:
        st_.pc = CondHolds(raw & 15) ? pc + (SignExtend(Bits(raw, 23, 5), 19) << 2) : pc + 4;
        return StepResult::Branched;
    case Op::Br:
        st_.pc = X(rn);
        return StepResult::Branched;
    case Op::Blr: {
        const u64 target = X(rn);
        st_.x[30] = pc + 4;
        st_.pc = target;
        return StepResult::Branched;
    }
    case Op::Ret:
        st_.pc = X(rn);
        return StepResult::Branched;
    case Op::Svc:
        exc.reason = HaltReason::Svc;
        exc.imm = static_cast<u32>(Bits(raw, 20, 5));
        exc.pc = pc;
        st_.pc = pc + 4;  // preferred return address
        return StepResult::Halt;
    case Op::Brk:
    case Op::Hlt:
        exc.reason = HaltReason::Brk;
        exc.imm = static_cast<u32>(Bits(raw, 20, 5));
        exc.pc = pc;
        return StepResult::Halt;
    case Op::Hint:
        break;  // NOP, YIELD, WFE, WFI, SEV... (scheduler hints, no state change)
    case Op::Clrex:
        mem_.ExclusiveClear();
        break;
    case Op::Barrier:
        std::atomic_thread_fence(std::memory_order_seq_cst);
        break;
    case Op::Mrs:
    case Op::MsrReg:
    case Op::MsrImm:
    case Op::Sys:
        res = ExecSystem(d, exc);
        if (res == StepResult::Halt) return res;
        break;

    // ---------------- loads / stores ----------------
    case Op::LdrLiteral: {
        const unsigned opc = Bits(raw, 31, 30);
        const bool vec = Bit(raw, 26);
        const VAddr addr = pc + (SignExtend(Bits(raw, 23, 5), 19) << 2);
        if (vec) {
            if (opc == 3) return Undefined(d, exc);
            if (!LoadVec(addr, 2 + opc, rd, exc)) return StepResult::Halt;
        } else if (opc == 3) {
            // PRFM literal: hint
        } else {
            u64 v;
            if (!LoadSized(addr, opc == 1 ? 3 : 2, v, exc)) return StepResult::Halt;
            if (opc == 2) v = static_cast<u64>(SignExtend(v, 32));
            SetX(rd, v);
        }
        break;
    }
    case Op::LdStUImm: {
        const unsigned size = Bits(raw, 31, 30), opc = Bits(raw, 23, 22);
        const bool vec = Bit(raw, 26);
        const unsigned scale = vec && (opc & 2) ? 4 : size;
        const VAddr addr = XSp(rn) + (Bits(raw, 21, 10) << scale);
        res = ExecLoadStoreSingle(d, exc, addr, size, opc, vec, rd);
        if (res == StepResult::Halt) return res;
        break;
    }
    case Op::LdStImm9: {
        const unsigned size = Bits(raw, 31, 30), opc = Bits(raw, 23, 22), mode = Bits(raw, 11, 10);
        const bool vec = Bit(raw, 26);
        const s64 off = SignExtend(Bits(raw, 20, 12), 9);
        const u64 base = XSp(rn);
        const VAddr addr = mode == 1 ? base : base + off;
        res = ExecLoadStoreSingle(d, exc, addr, size, opc, vec, rd);
        if (res == StepResult::Halt) return res;
        if (mode == 1 || mode == 3) SetXSp(rn, base + off);
        break;
    }
    case Op::LdStRegOff: {
        const unsigned size = Bits(raw, 31, 30), opc = Bits(raw, 23, 22), option = Bits(raw, 15, 13);
        const bool vec = Bit(raw, 26), s = Bit(raw, 12);
        if ((option & 2) == 0) return Undefined(d, exc);
        const unsigned scale = vec && (opc & 2) ? 4 : size;
        const VAddr addr = XSp(rn) + ExtendReg(X(rm), option, s ? scale : 0);
        res = ExecLoadStoreSingle(d, exc, addr, size, opc, vec, rd);
        if (res == StepResult::Halt) return res;
        break;
    }
    case Op::LdStPair:
        res = ExecPair(d, exc);
        if (res == StepResult::Halt) return res;
        break;
    case Op::LdStExclusive:
        res = ExecExclusive(d, exc);
        if (res == StepResult::Halt) return res;
        break;

    // ---------------- data processing (register) ----------------
    case Op::LogicalShifted: {
        const unsigned opc = Bits(raw, 30, 29), shift = Bits(raw, 23, 22), amount = Bits(raw, 15, 10);
        if (!sf && amount > 31) return Undefined(d, exc);
        u64 b = ShiftReg(X(rm), shift, amount, sf);
        if (Bit(raw, 21)) b = ~b & Mask(sf);
        const u64 a = Reg(rn, sf);
        u64 r;
        switch (opc) {
        case 0: case 3: r = a & b; break;
        case 1: r = a | b; break;
        default: r = a ^ b; break;
        }
        r &= Mask(sf);
        if (opc == 3) st_.nzcv = ((r >> (DataSize(sf) - 1)) & 1 ? kFlagN : 0) | (r == 0 ? kFlagZ : 0);
        SetReg(rd, sf, r);
        break;
    }
    case Op::AddSubShifted: {
        const bool sub = Bit(raw, 30), s = Bit(raw, 29);
        const unsigned shift = Bits(raw, 23, 22), amount = Bits(raw, 15, 10);
        if (shift == 3 || (!sf && amount > 31)) return Undefined(d, exc);
        const u64 a = Reg(rn, sf), b = ShiftReg(X(rm), shift, amount, sf);
        u32 flags;
        const u64 r = sub ? AddWithCarry(sf, a, ~b & Mask(sf), true, &flags) : AddWithCarry(sf, a, b, false, &flags);
        if (s) st_.nzcv = flags;
        SetReg(rd, sf, r);
        break;
    }
    case Op::AddSubExtended: {
        const bool sub = Bit(raw, 30), s = Bit(raw, 29);
        const unsigned option = Bits(raw, 15, 13), shift = Bits(raw, 12, 10);
        if (shift > 4) return Undefined(d, exc);
        const u64 a = XSp(rn) & Mask(sf), b = ExtendReg(X(rm), option, shift) & Mask(sf);
        u32 flags;
        const u64 r = sub ? AddWithCarry(sf, a, ~b & Mask(sf), true, &flags) : AddWithCarry(sf, a, b, false, &flags);
        if (s) { st_.nzcv = flags; SetReg(rd, sf, r); }
        else SetXSp(rd, r & Mask(sf));
        break;
    }
    case Op::AdcSbc: {
        const bool sub = Bit(raw, 30), s = Bit(raw, 29);
        const u64 a = Reg(rn, sf), b = Reg(rm, sf);
        u32 flags;
        const u64 r = AddWithCarry(sf, a, sub ? (~b & Mask(sf)) : b, st_.nzcv & kFlagC, &flags);
        if (s) st_.nzcv = flags;
        SetReg(rd, sf, r);
        break;
    }
    case Op::CondCompareReg:
    case Op::CondCompareImm: {
        const bool sub = Bit(raw, 30);
        if (CondHolds(Bits(raw, 15, 12))) {
            const u64 a = Reg(rn, sf);
            const u64 b = d.op == Op::CondCompareImm ? Bits(raw, 20, 16) : Reg(rm, sf);
            u32 flags;
            if (sub) AddWithCarry(sf, a, ~b & Mask(sf), true, &flags);
            else AddWithCarry(sf, a, b, false, &flags);
            st_.nzcv = flags;
        } else {
            st_.nzcv = static_cast<u32>(raw & 0xF) << 28;
        }
        break;
    }
    case Op::CondSelect: {
        const bool op = Bit(raw, 30);
        const unsigned op2 = Bits(raw, 11, 10);
        if (op2 > 1) return Undefined(d, exc);
        u64 r;
        if (CondHolds(Bits(raw, 15, 12))) {
            r = Reg(rn, sf);
        } else {
            r = Reg(rm, sf);
            if (op) r = ~r;
            if (op2 == 1) r += 1;
        }
        SetReg(rd, sf, r & Mask(sf));
        break;
    }
    case Op::DataProc2: {
        const unsigned opcode = Bits(raw, 15, 10);
        const u64 a = Reg(rn, sf), b = Reg(rm, sf);
        const unsigned w = DataSize(sf);
        u64 r;
        switch (opcode) {
        case 2: r = b == 0 ? 0 : a / b; break;
        case 3: {
            const s64 sa = SignExtend(a, w), sb = SignExtend(b, w);
            if (sb == 0) r = 0;
            else if (sb == -1 && sa == (sf ? std::numeric_limits<s64>::min() : (s64)std::numeric_limits<s32>::min())) r = a;
            else r = static_cast<u64>(sa / sb);
            break;
        }
        case 8: r = a << (b % w); break;
        case 9: r = a >> (b % w); break;
        case 10: r = static_cast<u64>(SignExtend(a, w) >> (b % w)); break;
        case 11: r = Ror(a, static_cast<unsigned>(b % w), w); break;
        default: return Undefined(d, exc);
        }
        SetReg(rd, sf, r & Mask(sf));
        break;
    }
    case Op::DataProc1: {
        const unsigned opcode = Bits(raw, 15, 10);
        const unsigned w = DataSize(sf);
        const u64 a = Reg(rn, sf);
        u64 r = 0;
        switch (opcode) {
        case 0:  // RBIT
            for (unsigned i = 0; i < w; ++i) if ((a >> i) & 1) r |= 1ULL << (w - 1 - i);
            break;
        case 1:  // REV16
            for (unsigned i = 0; i < w; i += 16) r |= ((a >> (i + 8)) & 0xFF) << i | ((a >> i) & 0xFF) << (i + 8);
            break;
        case 2:  // REV32 (64-bit) / REV (32-bit)
            for (unsigned i = 0; i < w; i += 32) {
                const u32 x = static_cast<u32>(a >> i);
                r |= static_cast<u64>(__builtin_bswap32(x)) << i;
            }
            break;
        case 3:
            if (!sf) return Undefined(d, exc);
            r = __builtin_bswap64(a);
            break;
        case 4:  // CLZ
            r = a == 0 ? w : static_cast<u64>(__builtin_clzll(a) - (64 - w));
            break;
        case 5: {  // CLS
            const u64 x = (a ^ (a >> 1)) & (Mask(sf) >> 1);
            r = x == 0 ? w - 1 : static_cast<u64>(__builtin_clzll(x) - (64 - w) - 1);
            break;
        }
        default: return Undefined(d, exc);
        }
        SetReg(rd, sf, r & Mask(sf));
        break;
    }
    case Op::DataProc3: {
        const unsigned op54 = Bits(raw, 30, 29), op31 = Bits(raw, 23, 21), ra = Bits(raw, 14, 10);
        const bool o0 = Bit(raw, 15);
        if (op54 != 0) return Undefined(d, exc);
        u64 r;
        switch (op31) {
        case 0: {
            const u64 prod = Reg(rn, sf) * Reg(rm, sf);
            r = o0 ? Reg(ra, sf) - prod : Reg(ra, sf) + prod;
            break;
        }
        case 1: {
            if (!sf) return Undefined(d, exc);
            const s64 prod = static_cast<s64>(static_cast<s32>(X(rn))) * static_cast<s32>(X(rm));
            r = o0 ? X(ra) - static_cast<u64>(prod) : X(ra) + static_cast<u64>(prod);
            break;
        }
        case 2:
            if (!sf || o0) return Undefined(d, exc);
            r = static_cast<u64>(((__int128)static_cast<s64>(X(rn)) * static_cast<s64>(X(rm))) >> 64);
            break;
        case 5: {
            if (!sf) return Undefined(d, exc);
            const u64 prod = (X(rn) & 0xFFFFFFFF) * (X(rm) & 0xFFFFFFFF);
            r = o0 ? X(ra) - prod : X(ra) + prod;
            break;
        }
        case 6:
            if (!sf || o0) return Undefined(d, exc);
            r = static_cast<u64>(((unsigned __int128)X(rn) * X(rm)) >> 64);
            break;
        default: return Undefined(d, exc);
        }
        SetReg(rd, sf, r & Mask(sf));
        break;
    }

    case Op::FpIntConv: case Op::FpDp1: case Op::FpDp2: case Op::FpDp3:
    case Op::FpCmp: case Op::FpImm: case Op::FpCsel:
        res = ExecFp(d, exc);
        if (res == StepResult::Halt) return res;
        break;
    case Op::SimdModImm: case Op::SimdCopy: case Op::SimdThreeSame:
        res = ExecSimd(d, exc);
        if (res == StepResult::Halt) return res;
        break;
    default:
        return Undefined(d, exc);
    }
    st_.pc = pc + 4;
    return StepResult::Continue;
}

}  // namespace zp::cpu
