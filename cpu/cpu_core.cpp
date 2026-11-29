#include "cpu/cpu_core.h"

#include <chrono>

#include "common/log.h"

namespace zp::cpu {

CpuCore::CpuCore(memory::AddressSpace& mem)
    : mem_(mem), exec_(state_, mem, *this), native_(std::make_unique<NullNativeBackend>()) {
    mem_.SetCodeWriteCallback([this](VAddr page) { cache_.InvalidateRange(page, memory::kPageSize); });
}

CpuCore::~CpuCore() { mem_.SetCodeWriteCallback(nullptr); }

u64 CpuCore::CounterValue() {
    using namespace std::chrono;
    const auto ns = duration_cast<nanoseconds>(steady_clock::now().time_since_epoch()).count();
    return static_cast<u64>((static_cast<unsigned __int128>(ns) * 19'200'000) / 1'000'000'000);
}

void CpuCore::AddBreakpoint(VAddr a) {
    std::lock_guard lk(dbg_mutex_);
    breakpoints_.insert(a);
    has_breakpoints_ = true;
}

void CpuCore::RemoveBreakpoint(VAddr a) {
    std::lock_guard lk(dbg_mutex_);
    breakpoints_.erase(a);
    has_breakpoints_ = !breakpoints_.empty();
}

std::vector<VAddr> CpuCore::Breakpoints() const {
    std::lock_guard lk(dbg_mutex_);
    return {breakpoints_.begin(), breakpoints_.end()};
}

std::vector<TraceEntry> CpuCore::Trace() const {
    std::lock_guard lk(dbg_mutex_);
    return {trace_.begin(), trace_.end()};
}

void CpuCore::Record(VAddr pc, u32 raw) {
    std::lock_guard lk(dbg_mutex_);
    trace_.push_back({pc, raw});
    if (trace_.size() > kTraceSize) trace_.pop_front();
}

ExceptionInfo CpuCore::Step() { return RunInterpreter(1, true); }

ExceptionInfo CpuCore::Run(u64 max_instructions) {
    // Debugging features need per-instruction control: use tier 0.
    if (mode_ == ExecutionMode::Interpreter || has_breakpoints_ || trace_enabled_)
        return RunInterpreter(max_instructions, false);
    return RunCached(max_instructions);
}

ExceptionInfo CpuCore::RunInterpreter(u64 max, bool single) {
    ExceptionInfo exc;
    bool first = true;
    for (u64 n = 0; n < max; ++n) {
        if (interrupt_.exchange(false, std::memory_order_acq_rel)) {
            exc.reason = HaltReason::Interrupt;
            exc.pc = state_.pc;
            return exc;
        }
        if (!first && has_breakpoints_) {
            std::lock_guard lk(dbg_mutex_);
            if (breakpoints_.count(state_.pc)) {
                exc.reason = HaltReason::Breakpoint;
                exc.pc = state_.pc;
                return exc;
            }
        }
        first = false;
        u32 raw;
        if (!exec_.Fetch(state_.pc, raw, exc)) return exc;
        if (trace_enabled_) Record(state_.pc, raw);
        const StepResult r = exec_.Execute(Decode(raw), exc);
        if (r == StepResult::Halt) {
            if (exc.reason == HaltReason::Svc) ++state_.instructions_retired;
            return exc;
        }
        ++state_.instructions_retired;
    }
    exc.reason = single ? HaltReason::StepComplete : HaltReason::InstructionLimit;
    exc.pc = state_.pc;
    return exc;
}

std::shared_ptr<Block> CpuCore::Translate(VAddr pc, ExceptionInfo& exc) {
    auto block = std::make_shared<Block>();
    block->start = pc;
    VAddr a = pc;
    for (size_t i = 0; i < TranslationCache::kMaxBlockInstructions; ++i) {
        u32 raw;
        if (!exec_.Fetch(a, raw, exc)) {
            if (i == 0) return nullptr;  // fault on the first instruction: report it
            exc = {};
            break;  // block ends before the unmapped page; fault is raised when reached
        }
        const DecodedInst d = Decode(raw);
        block->insts.push_back(d);
        a += 4;
        if (EndsBlock(d.op, raw)) break;
        if ((a & memory::kPageMask) == 0) break;  // keep blocks within a page
    }
    block->end = a;
    for (VAddr p = pc & ~memory::kPageMask; p < a; p += memory::kPageSize) mem_.WatchCodePage(p);
    if (mode_ == ExecutionMode::NativeJit && native_->Available()) native_->Compile(*block);
    cache_.Insert(block);
    return block;
}

ExceptionInfo CpuCore::RunCached(u64 max) {
    ExceptionInfo exc;
    u64 executed = 0;
    while (executed < max) {
        if (interrupt_.exchange(false, std::memory_order_acq_rel)) {
            exc.reason = HaltReason::Interrupt;
            exc.pc = state_.pc;
            return exc;
        }
        std::shared_ptr<Block> block = cache_.Lookup(state_.pc);
        if (!block) {
            block = Translate(state_.pc, exc);
            if (!block) return exc;
        }
        ++block->exec_count;
        for (const DecodedInst& d : block->insts) {
            const StepResult r = exec_.Execute(d, exc);
            if (r == StepResult::Halt) {
                if (exc.reason == HaltReason::Svc) { ++state_.instructions_retired; }
                return exc;
            }
            ++state_.instructions_retired;
            ++executed;
            if (r == StepResult::Branched) break;
        }
    }
    exc.reason = HaltReason::InstructionLimit;
    exc.pc = state_.pc;
    return exc;
}

}  // namespace zp::cpu
