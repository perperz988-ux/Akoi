// ZperSwitch - CPU core: owns the guest CPU state and drives the execution tiers.
#pragma once
#include <atomic>
#include <deque>
#include <memory>
#include <mutex>
#include <set>
#include <vector>

#include "cpu/interpreter.h"
#include "cpu/translation_cache.h"

namespace zp::cpu {

enum class ExecutionMode {
    Interpreter,        // fetch/decode/execute every instruction
    CachedInterpreter,  // tier 1: pre-decoded basic blocks from the translation cache
    NativeJit,          // tier 2: host code (falls back to tier 1 while unavailable)
};

struct TraceEntry {
    VAddr pc;
    u32 raw;
};

class CpuCore final : public SystemRegisterHooks {
public:
    explicit CpuCore(memory::AddressSpace& mem);
    ~CpuCore() override;

    CpuState& State() { return state_; }
    const CpuState& State() const { return state_; }

    void SetMode(ExecutionMode m) { mode_ = m; }
    ExecutionMode Mode() const { return mode_; }

    // Run until a halt condition or 'max_instructions' retire.
    ExceptionInfo Run(u64 max_instructions);
    ExceptionInfo Step();

    // Asynchronous interrupt request (thread-safe): the core stops at the
    // next block boundary with HaltReason::Interrupt.
    void RequestInterrupt() { interrupt_.store(true, std::memory_order_release); }

    // Debugger
    void AddBreakpoint(VAddr a);
    void RemoveBreakpoint(VAddr a);
    std::vector<VAddr> Breakpoints() const;
    void SetTraceEnabled(bool on) { trace_enabled_ = on; }
    bool TraceEnabled() const { return trace_enabled_; }
    std::vector<TraceEntry> Trace() const;

    TranslationCache& Cache() { return cache_; }
    NativeBackend& Native() { return *native_; }

    // SystemRegisterHooks
    u64 CounterValue() override;
    u64 CounterFrequency() override { return 19'200'000; }  // Switch system counter frequency
    void InvalidateCode(VAddr addr, u64 size) override { cache_.InvalidateRange(addr, size); }

private:
    std::shared_ptr<Block> Translate(VAddr pc, ExceptionInfo& exc);
    ExceptionInfo RunInterpreter(u64 max, bool single);
    ExceptionInfo RunCached(u64 max);
    void Record(VAddr pc, u32 raw);

    CpuState state_;
    memory::AddressSpace& mem_;
    Executor exec_;
    TranslationCache cache_;
    std::unique_ptr<NativeBackend> native_;
    ExecutionMode mode_ = ExecutionMode::CachedInterpreter;
    std::atomic<bool> interrupt_{false};

    mutable std::mutex dbg_mutex_;
    std::set<VAddr> breakpoints_;
    std::atomic<bool> has_breakpoints_{false};
    bool trace_enabled_ = false;
    std::deque<TraceEntry> trace_;
    static constexpr size_t kTraceSize = 8192;
};

}  // namespace zp::cpu
