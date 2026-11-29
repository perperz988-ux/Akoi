// ZperSwitch - AArch64 interpreter (execution tier 0) and the shared
// instruction executor used by the cached-block tier.
#pragma once
#include "cpu/cpu_state.h"
#include "cpu/decoder.h"
#include "memory/address_space.h"

namespace zp::cpu {

class SystemRegisterHooks {
public:
    virtual ~SystemRegisterHooks() = default;
    virtual u64 CounterValue() = 0;      // CNTVCT_EL0 / CNTPCT_EL0
    virtual u64 CounterFrequency() = 0;  // CNTFRQ_EL0
    virtual void InvalidateCode(VAddr addr, u64 size) = 0;  // IC IVAU / IALLU
};

enum class StepResult { Continue, Branched, Halt };

class Executor {
public:
    Executor(CpuState& st, memory::AddressSpace& mem, SystemRegisterHooks& hooks)
        : st_(st), mem_(mem), hooks_(hooks) {}

    // Execute one already-decoded instruction located at st.pc.
    // On Continue the PC has been advanced by 4; on Branched it was set by the
    // instruction; on Halt 'exc' describes the reason (PC points at the
    // trapping instruction, except SVC where PC points to the next one, as on HW).
    StepResult Execute(const DecodedInst& d, ExceptionInfo& exc);

    // Fetch + decode the instruction at PC.
    bool Fetch(VAddr pc, u32& raw, ExceptionInfo& exc);

private:
    // register helpers
    u64 X(unsigned n) const { return n == 31 ? 0 : st_.x[n]; }
    u64 XSp(unsigned n) const { return n == 31 ? st_.sp : st_.x[n]; }
    void SetX(unsigned n, u64 v) { if (n != 31) st_.x[n] = v; }
    void SetXSp(unsigned n, u64 v) { if (n == 31) st_.sp = v; else st_.x[n] = v; }
    u64 Reg(unsigned n, bool sf) const { return sf ? X(n) : (X(n) & 0xFFFFFFFFULL); }
    void SetReg(unsigned n, bool sf, u64 v) { SetX(n, sf ? v : (v & 0xFFFFFFFFULL)); }

    bool CondHolds(unsigned cond) const;
    u64 AddWithCarry(bool sf, u64 a, u64 b, bool carry_in, u32* nzcv_out) const;
    bool Abort(ExceptionInfo& exc, const memory::Fault& f);
    StepResult Undefined(const DecodedInst& d, ExceptionInfo& exc);

    template <typename T> bool Load(VAddr a, T& v, ExceptionInfo& exc);
    template <typename T> bool Store(VAddr a, T v, ExceptionInfo& exc);
    bool LoadSized(VAddr a, unsigned size_log2, u64& out, ExceptionInfo& exc);
    bool StoreSized(VAddr a, unsigned size_log2, u64 v, ExceptionInfo& exc);
    bool LoadVec(VAddr a, unsigned size_log2, unsigned rt, ExceptionInfo& exc);
    bool StoreVec(VAddr a, unsigned size_log2, unsigned rt, ExceptionInfo& exc);

    StepResult ExecLoadStoreSingle(const DecodedInst& d, ExceptionInfo& exc, VAddr addr, unsigned size,
                                   unsigned opc, bool vec, unsigned rt);
    StepResult ExecPair(const DecodedInst& d, ExceptionInfo& exc);
    StepResult ExecExclusive(const DecodedInst& d, ExceptionInfo& exc);
    StepResult ExecSystem(const DecodedInst& d, ExceptionInfo& exc);
    StepResult ExecFp(const DecodedInst& d, ExceptionInfo& exc);
    StepResult ExecSimd(const DecodedInst& d, ExceptionInfo& exc);

    CpuState& st_;
    memory::AddressSpace& mem_;
    SystemRegisterHooks& hooks_;
};

// Utility exposed for tests.
bool DecodeBitMasks(bool n, unsigned imms, unsigned immr, bool immediate, unsigned datasize, u64& wmask,
                    u64& tmask);

}  // namespace zp::cpu
