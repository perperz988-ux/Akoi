#include "cpu/decoder.h"

#include <cstdio>

#include "cpu/cpu_state.h"

namespace zp::cpu {

namespace {
struct Pattern {
    u32 mask;
    u32 value;
    Op op;
};

// Order matters: more specific encodings first.
constexpr Pattern kPatterns[] = {
    // System / exception generation
    {0xFFE0001F, 0xD4000001, Op::Svc},
    {0xFFE0001F, 0xD4200000, Op::Brk},
    {0xFFE0001F, 0xD4400000, Op::Hlt},
    {0xFFFFFC1F, 0xD61F0000, Op::Br},
    {0xFFFFFC1F, 0xD63F0000, Op::Blr},
    {0xFFFFFC1F, 0xD65F0000, Op::Ret},
    {0xFFFFF01F, 0xD503201F, Op::Hint},
    {0xFFFFF0FF, 0xD503305F, Op::Clrex},
    {0xFFFFF09F, 0xD503309F, Op::Barrier},  // DSB/DMB/ISB (op2 = 1xx)
    {0xFFF8F01F, 0xD500401F, Op::MsrImm},
    {0xFFF00000, 0xD5300000, Op::Mrs},
    {0xFFF00000, 0xD5100000, Op::MsrReg},
    {0xFFF80000, 0xD5080000, Op::Sys},
    // Branches
    {0xFC000000, 0x14000000, Op::B},
    {0xFC000000, 0x94000000, Op::Bl},
    {0x7E000000, 0x34000000, Op::Cbz},
    {0x7E000000, 0x36000000, Op::Tbz},
    {0xFF000010, 0x54000000, Op::BCond},
    // Data processing - immediate
    {0x9F000000, 0x10000000, Op::Adr},
    {0x9F000000, 0x90000000, Op::Adrp},
    {0x1F800000, 0x11000000, Op::AddSubImm},
    {0x1F800000, 0x12000000, Op::LogicalImm},
    {0x1F800000, 0x12800000, Op::MoveWide},
    {0x1F800000, 0x13000000, Op::Bitfield},
    {0x7FA00000, 0x13800000, Op::Extract},
    // Loads / stores
    {0x3F000000, 0x08000000, Op::LdStExclusive},
    {0x3B000000, 0x18000000, Op::LdrLiteral},
    {0x3A000000, 0x28000000, Op::LdStPair},
    {0x3B200C00, 0x38200800, Op::LdStRegOff},
    {0x3B200000, 0x38000000, Op::LdStImm9},
    {0x3B000000, 0x39000000, Op::LdStUImm},
    // Data processing - register
    {0x1F000000, 0x0A000000, Op::LogicalShifted},
    {0x1F200000, 0x0B000000, Op::AddSubShifted},
    {0x1FE00000, 0x0B200000, Op::AddSubExtended},
    {0x1FE0FC00, 0x1A000000, Op::AdcSbc},
    {0x1FE00C10, 0x1A400000, Op::CondCompareReg},
    {0x1FE00C10, 0x1A400800, Op::CondCompareImm},
    {0x3FE00800, 0x1A800000, Op::CondSelect},
    {0x5FE00000, 0x1AC00000, Op::DataProc2},
    {0x5FFF0000, 0x5AC00000, Op::DataProc1},
    {0x1F000000, 0x1B000000, Op::DataProc3},
    // Floating point / SIMD subset
    {0xFF20FC07, 0x1E202000, Op::FpCmp},
    {0xFF201FE0, 0x1E201000, Op::FpImm},
    {0xFF207C00, 0x1E204000, Op::FpDp1},
    {0xFF200C00, 0x1E200800, Op::FpDp2},
    {0xFF200C00, 0x1E200C00, Op::FpCsel},
    {0x7F20FC00, 0x1E200000, Op::FpIntConv},
    {0xFF000000, 0x1F000000, Op::FpDp3},
    {0x9FF80400, 0x0F000400, Op::SimdModImm},
    {0x9FE08400, 0x0E000400, Op::SimdCopy},
    {0x9F200400, 0x0E200400, Op::SimdThreeSame},
};

const char* const kOpNames[] = {
    "invalid", "adr", "adrp", "add/sub(imm)", "logical(imm)", "movewide", "bitfield", "extr",
    "b", "bl", "cbz/cbnz", "tbz/tbnz", "b.cond", "svc", "brk", "hlt", "br", "blr", "ret",
    "hint", "clrex", "barrier", "mrs", "msr(reg)", "msr(imm)", "sys",
    "ldr(literal)", "ldp/stp", "ld/st(imm9)", "ld/st(regoff)", "ld/st(uimm)", "ld/st(excl)",
    "logical(shifted)", "add/sub(shifted)", "add/sub(ext)", "adc/sbc", "ccmp(reg)", "ccmp(imm)",
    "csel", "dp2", "dp1", "dp3",
    "fp<->int", "fp-dp1", "fp-dp2", "fp-dp3", "fcmp", "fmov(imm)", "fcsel", "simd-modimm",
    "simd-copy", "simd-3same",
};
static_assert(sizeof(kOpNames) / sizeof(kOpNames[0]) == static_cast<size_t>(Op::Count));

const char* kCond[] = {"eq", "ne", "cs", "cc", "mi", "pl", "vs", "vc",
                       "hi", "ls", "ge", "lt", "gt", "le", "al", "nv"};

std::string R(unsigned n, bool sf, bool sp) {
    if (n == 31) return sp ? (sf ? "sp" : "wsp") : (sf ? "xzr" : "wzr");
    return (sf ? "x" : "w") + std::to_string(n);
}
}  // namespace

Op Classify(u32 raw) {
    for (const auto& p : kPatterns)
        if ((raw & p.mask) == p.value) return p.op;
    return Op::Invalid;
}

const char* OpName(Op op) { return kOpNames[static_cast<size_t>(op)]; }

bool EndsBlock(Op op, u32 raw) {
    switch (op) {
    case Op::B: case Op::Bl: case Op::Cbz: case Op::Tbz: case Op::BCond:
    case Op::Br: case Op::Blr: case Op::Ret:
    case Op::Svc: case Op::Brk: case Op::Hlt: case Op::Invalid:
    case Op::MsrReg: case Op::MsrImm:
        return true;
    case Op::Sys: {
        // IC instructions may invalidate the block we're executing.
        const u32 crn = (raw >> 12) & 0xF, crm = (raw >> 8) & 0xF;
        return crn == 7 && (crm == 5 || crm == 1);
    }
    case Op::Barrier:
        return ((raw >> 5) & 7) == 6;  // ISB
    default:
        return false;
    }
}

std::string Disassemble(u32 raw, u64 pc) {
    const Op op = Classify(raw);
    char buf[160];
    const unsigned rd = raw & 31, rn = (raw >> 5) & 31, rm = (raw >> 16) & 31;
    const bool sf = Bit(raw, 31);
    switch (op) {
    case Op::B:
    case Op::Bl:
        std::snprintf(buf, sizeof buf, "%s 0x%llx", op == Op::B ? "b" : "bl",
                      (unsigned long long)(pc + (SignExtend(Bits(raw, 25, 0), 26) << 2)));
        break;
    case Op::BCond:
        std::snprintf(buf, sizeof buf, "b.%s 0x%llx", kCond[raw & 15],
                      (unsigned long long)(pc + (SignExtend(Bits(raw, 23, 5), 19) << 2)));
        break;
    case Op::Cbz:
        std::snprintf(buf, sizeof buf, "%s %s, 0x%llx", Bit(raw, 24) ? "cbnz" : "cbz", R(rd, sf, false).c_str(),
                      (unsigned long long)(pc + (SignExtend(Bits(raw, 23, 5), 19) << 2)));
        break;
    case Op::Tbz:
        std::snprintf(buf, sizeof buf, "%s %s, #%u, 0x%llx", Bit(raw, 24) ? "tbnz" : "tbz",
                      R(rd, sf, false).c_str(), (unsigned)((Bit(raw, 31) << 5) | Bits(raw, 23, 19)),
                      (unsigned long long)(pc + (SignExtend(Bits(raw, 18, 5), 14) << 2)));
        break;
    case Op::Br: std::snprintf(buf, sizeof buf, "br x%u", rn); break;
    case Op::Blr: std::snprintf(buf, sizeof buf, "blr x%u", rn); break;
    case Op::Ret: std::snprintf(buf, sizeof buf, "ret x%u", rn); break;
    case Op::Svc: std::snprintf(buf, sizeof buf, "svc #0x%x", (unsigned)Bits(raw, 20, 5)); break;
    case Op::Brk: std::snprintf(buf, sizeof buf, "brk #0x%x", (unsigned)Bits(raw, 20, 5)); break;
    case Op::Hint: std::snprintf(buf, sizeof buf, Bits(raw, 11, 5) == 0 ? "nop" : "hint #%u", (unsigned)Bits(raw, 11, 5)); break;
    case Op::AddSubImm: {
        const bool sub = Bit(raw, 30), s = Bit(raw, 29);
        u64 imm = Bits(raw, 21, 10) << (Bit(raw, 22) ? 12 : 0);
        std::snprintf(buf, sizeof buf, "%s%s %s, %s, #0x%llx", sub ? "sub" : "add", s ? "s" : "",
                      R(rd, sf, !s).c_str(), R(rn, sf, true).c_str(), (unsigned long long)imm);
        break;
    }
    case Op::MoveWide: {
        static const char* n[] = {"movn", "?", "movz", "movk"};
        std::snprintf(buf, sizeof buf, "%s %s, #0x%x, lsl #%u", n[Bits(raw, 30, 29)], R(rd, sf, false).c_str(),
                      (unsigned)Bits(raw, 20, 5), (unsigned)(Bits(raw, 22, 21) * 16));
        break;
    }
    case Op::Adr:
    case Op::Adrp: {
        s64 imm = SignExtend((Bits(raw, 23, 5) << 2) | Bits(raw, 30, 29), 21);
        u64 t = op == Op::Adrp ? ((pc & ~0xFFFULL) + (imm << 12)) : pc + imm;
        std::snprintf(buf, sizeof buf, "%s x%u, 0x%llx", op == Op::Adrp ? "adrp" : "adr", rd, (unsigned long long)t);
        break;
    }
    case Op::AddSubShifted: {
        const bool sub = Bit(raw, 30), s = Bit(raw, 29);
        std::snprintf(buf, sizeof buf, "%s%s %s, %s, %s", sub ? "sub" : "add", s ? "s" : "",
                      R(rd, sf, false).c_str(), R(rn, sf, false).c_str(), R(rm, sf, false).c_str());
        break;
    }
    case Op::LogicalShifted: {
        static const char* n[] = {"and", "orr", "eor", "ands"};
        std::snprintf(buf, sizeof buf, "%s%s %s, %s, %s", n[Bits(raw, 30, 29)], Bit(raw, 21) ? "(n)" : "",
                      R(rd, sf, false).c_str(), R(rn, sf, false).c_str(), R(rm, sf, false).c_str());
        break;
    }
    case Op::LdStUImm: {
        const unsigned size = Bits(raw, 31, 30);
        const bool load = Bits(raw, 23, 22) != 0, v = Bit(raw, 26);
        std::snprintf(buf, sizeof buf, "%s %s%u, [%s, #0x%llx]", load ? "ldr" : "str", v ? "v" : (size == 3 ? "x" : "w"),
                      (unsigned)(raw & 31), R(rn, true, true).c_str(),
                      (unsigned long long)(Bits(raw, 21, 10) << size));
        break;
    }
    case Op::LdStPair: {
        std::snprintf(buf, sizeof buf, "%s %s%u, %s%u, [%s, #%lld]", Bit(raw, 22) ? "ldp" : "stp",
                      Bit(raw, 26) ? "v" : (Bit(raw, 31) ? "x" : "w"), rd, Bit(raw, 26) ? "v" : (Bit(raw, 31) ? "x" : "w"),
                      (unsigned)Bits(raw, 14, 10), R(rn, true, true).c_str(),
                      (long long)(SignExtend(Bits(raw, 21, 15), 7) << (Bit(raw, 26) ? 2 + Bits(raw, 31, 30) : 2 + Bit(raw, 31))));
        break;
    }
    default:
        std::snprintf(buf, sizeof buf, "%s [0x%08x]", OpName(op), raw);
        break;
    }
    return buf;
}

const char* HaltReasonName(HaltReason r) {
    switch (r) {
    case HaltReason::None: return "none";
    case HaltReason::Svc: return "svc";
    case HaltReason::Brk: return "brk";
    case HaltReason::Undefined: return "undefined instruction";
    case HaltReason::DataAbort: return "data abort";
    case HaltReason::PrefetchAbort: return "prefetch abort";
    case HaltReason::Breakpoint: return "breakpoint";
    case HaltReason::StepComplete: return "step complete";
    case HaltReason::InstructionLimit: return "timeslice end";
    case HaltReason::Interrupt: return "interrupt";
    }
    return "?";
}

}  // namespace zp::cpu
