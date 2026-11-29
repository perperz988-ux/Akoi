// ZperSwitch - AArch64 instruction decoder.
//
// Instructions are classified into encoding groups by a mask/value table
// (ARM ARM C4.1). Field extraction happens in the executor so a decoded
// instruction is just (group, raw word); this keeps the translation cache
// compact while avoiding re-classification on every execution.
#pragma once
#include <string>

#include "common/types.h"

namespace zp::cpu {

enum class Op : u16 {
    Invalid,
    // Data processing - immediate
    Adr, Adrp, AddSubImm, LogicalImm, MoveWide, Bitfield, Extract,
    // Branches, exceptions, system
    B, Bl, Cbz, Tbz, BCond, Svc, Brk, Hlt, Br, Blr, Ret,
    Hint, Clrex, Barrier, Mrs, MsrReg, MsrImm, Sys,
    // Loads and stores
    LdrLiteral, LdStPair, LdStImm9, LdStRegOff, LdStUImm, LdStExclusive,
    // Data processing - register
    LogicalShifted, AddSubShifted, AddSubExtended, AdcSbc, CondCompareReg, CondCompareImm,
    CondSelect, DataProc2, DataProc1, DataProc3,
    // Scalar floating point / Advanced SIMD (subset)
    FpIntConv, FpDp1, FpDp2, FpDp3, FpCmp, FpImm, FpCsel, SimdModImm, SimdCopy, SimdThreeSame,
    Count
};

struct DecodedInst {
    Op op = Op::Invalid;
    u32 raw = 0;
};

Op Classify(u32 raw);
inline DecodedInst Decode(u32 raw) { return {Classify(raw), raw}; }
const char* OpName(Op op);

// True if the instruction ends a basic block (changes control flow or traps).
bool EndsBlock(Op op, u32 raw);

// Human-readable disassembly (for the debugger / instruction log).
std::string Disassemble(u32 raw, u64 pc);

}  // namespace zp::cpu
