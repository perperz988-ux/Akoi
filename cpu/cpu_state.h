// ZperSwitch - AArch64 (EL0) guest CPU state.
#pragma once
#include <atomic>

#include "common/types.h"

namespace zp::cpu {

// NZCV flags are stored in bits 31..28 exactly as in the architectural register.
constexpr u32 kFlagN = 1u << 31;
constexpr u32 kFlagZ = 1u << 30;
constexpr u32 kFlagC = 1u << 29;
constexpr u32 kFlagV = 1u << 28;

struct CpuState {
    u64 x[31]{};      // X0..X30 (X30 = LR)
    u64 sp = 0;
    u64 pc = 0;
    u32 nzcv = 0;
    u128 v[32]{};     // SIMD&FP registers Q0..Q31
    u32 fpcr = 0;
    u32 fpsr = 0;
    u64 tpidr_el0 = 0;    // user read/write thread pointer
    u64 tpidrro_el0 = 0;  // user read-only thread pointer (Horizon TLS base)

    u64 instructions_retired = 0;
};

// Why the CPU stopped executing and returned to the kernel/frontend.
enum class HaltReason {
    None,
    Svc,              // supervisor call, imm in exception_imm
    Brk,              // software breakpoint (BRK #imm)
    Undefined,        // instruction not implemented / unallocated
    DataAbort,        // load/store fault
    PrefetchAbort,    // instruction fetch fault
    Breakpoint,       // debugger breakpoint at PC
    StepComplete,     // single-step finished
    InstructionLimit, // timeslice exhausted (preemption)
    Interrupt,        // external interrupt request (scheduler / UI)
};

struct ExceptionInfo {
    HaltReason reason = HaltReason::None;
    u32 imm = 0;          // SVC / BRK immediate
    u32 instruction = 0;  // raw instruction word for Undefined
    VAddr pc = 0;         // address of the faulting/trapping instruction
    VAddr fault_addr = 0; // data/prefetch abort address
    bool fault_write = false;
};

const char* HaltReasonName(HaltReason r);

}  // namespace zp::cpu
