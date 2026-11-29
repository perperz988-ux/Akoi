// ZperSwitch - high-level emulation (HLE) of the Horizon kernel.
//
// Implemented: process memory layout, heap (svcSetHeapSize), memory queries,
// aliasing, threads + round-robin scheduler with sleeps/timeouts, mutex /
// condition variable arbitration (svcArbitrateLock/Unlock,
// svcWaitProcessWideKeyAtomic/SignalProcessWideKey), thread wait, ticks,
// debug output, GetInfo subset, Break.
// Partially implemented: named ports / IPC (requests are parsed and logged,
// then answered with "not implemented" because no HLE services exist yet).
// Not implemented: shared/transfer memory, events, code memory, debug SVCs,
// multicore scheduling.
#pragma once
#include <deque>
#include <functional>
#include <map>
#include <memory>
#include <string>
#include <vector>

#include "cpu/cpu_core.h"
#include "kernel/zdbg.h"
#include "memory/address_space.h"

namespace zp::kernel {

// Guest address space layout (39-bit).
constexpr VAddr kCodeBase = 0x0080000000ULL;
constexpr VAddr kHeapBase = 0x0100000000ULL;
constexpr u64 kHeapMax = 0x0100000000ULL;  // 4 GiB reserve (lazily backed)
constexpr VAddr kAliasBase = 0x0200000000ULL;
constexpr u64 kAliasSize = 0x0100000000ULL;
constexpr VAddr kStackRegionBase = 0x0400000000ULL;
constexpr u64 kStackRegionSize = 0x0080000000ULL;
constexpr VAddr kTlsBase = 0x0500000000ULL;
constexpr VAddr kAslrBase = 0x0008000000ULL;
constexpr u64 kAslrSize = 0x7FF8000000ULL;

namespace result {
constexpr Result InvalidSize{1, 101};
constexpr Result InvalidAddress{1, 102};
constexpr Result InvalidCurrentMemory{1, 106};
constexpr Result InvalidHandle{1, 114};
constexpr Result Timeout{1, 117};
constexpr Result InvalidEnum{1, 120};
constexpr Result InvalidState{1, 125};
constexpr Result NotImplemented{1, 33};
constexpr Result ServiceNotImplemented{21, 1};  // sm-module style failure returned by stub ports
}  // namespace result

enum class ThreadState { Created, Ready, Waiting, Dead };

enum class WaitKind { None, Sleep, Mutex, CondVar, Thread, VSync };

struct Thread {
    u32 handle = 0;
    u64 id = 0;
    cpu::CpuState ctx;
    ThreadState state = ThreadState::Created;
    s32 priority = 44;
    VAddr tls = 0;
    WaitKind wait = WaitKind::None;
    VAddr wait_addr = 0;    // mutex or condvar key
    VAddr cv_mutex = 0;     // mutex to reacquire after a condvar wake
    u32 wait_handle = 0;
    u64 wake_tick_ns = 0;   // 0 = no timeout
};

struct TestReport {
    u32 id;
    bool passed;
    u64 detail;
};

// Callbacks from the kernel into the rest of the system.
struct KernelHooks {
    std::function<void(VAddr addr, u32 w, u32 h, u32 stride)> present_framebuffer;
    std::function<void(zdbg::InputSnapshot&)> read_input;
    std::function<u64(const s16* frames, u64 count)> submit_audio;
    std::function<bool(const u32* words, u64 count, VAddr fb)> submit_gpu;
    std::function<void(const std::string&)> debug_output;
};

enum class ProcessStatus { NotStarted, Running, Exited, Crashed };

class Kernel {
public:
    Kernel(memory::AddressSpace& mem, cpu::CpuCore& cpu);

    void SetHooks(KernelHooks h) { hooks_ = std::move(h); }

    // Create the main thread at 'entry'. Allocates stack + TLS.
    bool StartProcess(VAddr entry, u64 stack_size, s32 priority, u64 program_id);

    // Run guest code for up to 'budget' instructions across threads.
    // Returns false once the process exited or crashed.
    bool RunSlice(u64 budget);

    // Signal that a frame was presented (wakes WaitVSync waiters).
    void OnVSync();

    ProcessStatus Status() const { return status_; }
    const std::string& CrashReason() const { return crash_reason_; }
    const std::vector<TestReport>& TestReports() const { return tests_; }
    const std::string& DebugOutput() const { return debug_out_; }
    std::vector<const Thread*> Threads() const;
    Thread* CurrentThread() { return current_; }
    u64 HeapSize() const { return heap_size_; }
    u64 SvcCount() const { return svc_count_; }
    const std::map<u32, u64>& SvcHistogram() const { return svc_histogram_; }
    // Ask the scheduler to stop at the next opportunity (pause).
    void Interrupt() { cpu_.RequestInterrupt(); }

    // Save-state support
    struct Snapshot {
        std::vector<Thread> threads;
        u64 heap_size;
        u32 next_handle;
        u64 next_thread_id;
        size_t current_index;
    };
    Snapshot Save() const;
    void Restore(const Snapshot& s);

    static u64 NowNs();

private:
    void HandleSvc(u32 imm);
    void Crash(const std::string& why);
    Thread* FindThread(u32 handle);
    Thread* PickNext();
    void SwitchTo(Thread* t);
    void Block(WaitKind kind, VAddr addr, u64 timeout_ns);
    void Wake(Thread& t, Result res);
    void CheckTimeouts();
    Thread* CreateThreadObject(VAddr entry, u64 arg, VAddr stack_top, s32 prio);
    VAddr AllocTls();

    // SVC implementations
    void SvcSetHeapSize();
    void SvcQueryMemory();
    void SvcMapMemory(bool unmap);
    void SvcCreateThread();
    void SvcStartThread();
    void SvcExitThread();
    void SvcSleepThread();
    void SvcWaitSynchronization();
    void SvcArbitrateLock();
    void SvcArbitrateUnlock();
    void SvcWaitProcessWideKey();
    void SvcSignalProcessWideKey();
    void SvcConnectToNamedPort();
    void SvcSendSyncRequest();
    void SvcGetInfo();
    void SvcOutputDebugString();
    void SvcBreak();
    void ReleaseMutex(VAddr mutex_addr);

    u64& X(int n) { return cpu_.State().x[n]; }
    void SetResult(Result r) { cpu_.State().x[0] = r.raw; }

    memory::AddressSpace& mem_;
    cpu::CpuCore& cpu_;
    KernelHooks hooks_;
    std::vector<std::unique_ptr<Thread>> threads_;
    Thread* current_ = nullptr;
    size_t rr_index_ = 0;
    u32 next_handle_ = 0x1000;
    u64 next_thread_id_ = 0x50;
    std::map<u32, std::string> ports_;  // handle -> named port / session
    u64 heap_size_ = 0;
    VAddr next_tls_ = kTlsBase;
    VAddr next_stack_ = kStackRegionBase;
    u64 program_id_ = 0;
    ProcessStatus status_ = ProcessStatus::NotStarted;
    std::string crash_reason_;
    std::vector<TestReport> tests_;
    std::string debug_out_;
    u64 svc_count_ = 0;
    std::map<u32, u64> svc_histogram_;
};

}  // namespace zp::kernel
