#include "kernel/kernel.h"

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <random>
#include <thread>

#include "common/log.h"

namespace zp::kernel {

namespace {
constexpr u32 kCurrentThreadPseudoHandle = 0xFFFF8000;
constexpr u32 kMutexWaitersBit = 0x40000000;

std::string DumpRegs(const cpu::CpuState& s) {
    std::string out;
    char b[96];
    for (int i = 0; i < 31; ++i) {
        std::snprintf(b, sizeof b, "X%-2d=%016llx%s", i, (unsigned long long)s.x[i], (i % 4 == 3) ? "\n" : "  ");
        out += b;
    }
    std::snprintf(b, sizeof b, "\nSP =%016llx  PC =%016llx  NZCV=%08x\n", (unsigned long long)s.sp,
                  (unsigned long long)s.pc, s.nzcv);
    out += b;
    return out;
}
}  // namespace

u64 Kernel::NowNs() {
    using namespace std::chrono;
    return static_cast<u64>(duration_cast<nanoseconds>(steady_clock::now().time_since_epoch()).count());
}

Kernel::Kernel(memory::AddressSpace& mem, cpu::CpuCore& cpu) : mem_(mem), cpu_(cpu) {}

VAddr Kernel::AllocTls() {
    // One page per thread; Horizon gives each thread 0x200 bytes of TLS.
    const VAddr a = next_tls_;
    next_tls_ += memory::kPageSize;
    mem_.Map(a, memory::kPageSize, memory::PermRW, memory::MemState::ThreadLocal);
    return a;
}

Thread* Kernel::CreateThreadObject(VAddr entry, u64 arg, VAddr stack_top, s32 prio) {
    auto t = std::make_unique<Thread>();
    t->handle = next_handle_++;
    t->id = next_thread_id_++;
    t->priority = prio;
    t->tls = AllocTls();
    t->ctx.pc = entry;
    t->ctx.sp = stack_top & ~15ULL;
    t->ctx.x[0] = arg;
    t->ctx.tpidrro_el0 = t->tls;
    threads_.push_back(std::move(t));
    return threads_.back().get();
}

bool Kernel::StartProcess(VAddr entry, u64 stack_size, s32 priority, u64 program_id) {
    program_id_ = program_id;
    stack_size = (stack_size + memory::kPageMask) & ~memory::kPageMask;
    const VAddr stack_base = next_stack_;
    if (!mem_.Map(stack_base, stack_size, memory::PermRW, memory::MemState::Stack)) return false;
    next_stack_ += stack_size + 0x10000;  // guard gap
    Thread* t = CreateThreadObject(entry, 0, stack_base + stack_size, priority);
    // Horizon entry ABI for applications: x0 = 0 (no loader config), x1 = main thread handle.
    t->ctx.x[0] = 0;
    t->ctx.x[1] = t->handle;
    t->state = ThreadState::Ready;
    status_ = ProcessStatus::Running;
    LOG_INFO("Kernel", "process started: entry=0x%llx stack=0x%llx+0x%llx", (unsigned long long)entry,
             (unsigned long long)stack_base, (unsigned long long)stack_size);
    return true;
}

Thread* Kernel::FindThread(u32 handle) {
    if (handle == kCurrentThreadPseudoHandle) return current_;
    for (auto& t : threads_)
        if (t->handle == handle) return t.get();
    return nullptr;
}

std::vector<const Thread*> Kernel::Threads() const {
    std::vector<const Thread*> v;
    for (auto& t : threads_) v.push_back(t.get());
    return v;
}

void Kernel::SwitchTo(Thread* t) {
    if (current_ == t) return;
    if (current_) current_->ctx = cpu_.State();
    current_ = t;
    if (t) {
        const u64 retired = cpu_.State().instructions_retired;
        cpu_.State() = t->ctx;
        cpu_.State().instructions_retired = retired;
    }
}

Thread* Kernel::PickNext() {
    // Round-robin among the highest-priority ready threads (lower value = higher priority).
    s32 best = 0x7FFFFFFF;
    for (auto& t : threads_)
        if (t->state == ThreadState::Ready) best = std::min(best, t->priority);
    if (best == 0x7FFFFFFF) return nullptr;
    const size_t n = threads_.size();
    for (size_t i = 1; i <= n; ++i) {
        const size_t idx = (rr_index_ + i) % n;
        Thread* t = threads_[idx].get();
        if (t->state == ThreadState::Ready && t->priority == best) {
            rr_index_ = idx;
            return t;
        }
    }
    return nullptr;
}

void Kernel::Block(WaitKind kind, VAddr addr, u64 timeout_ns) {
    Thread* t = current_;
    t->state = ThreadState::Waiting;
    t->wait = kind;
    t->wait_addr = addr;
    t->wake_tick_ns = timeout_ns ? NowNs() + timeout_ns : 0;
}

void Kernel::Wake(Thread& t, Result res) {
    Thread* ctx_owner = &t;
    u64* x0 = (ctx_owner == current_) ? &cpu_.State().x[0] : &t.ctx.x[0];
    *x0 = res.raw;
    t.state = ThreadState::Ready;
    t.wait = WaitKind::None;
    t.wake_tick_ns = 0;
}

void Kernel::CheckTimeouts() {
    const u64 now = NowNs();
    for (auto& tp : threads_) {
        Thread& t = *tp;
        if (t.state != ThreadState::Waiting || !t.wake_tick_ns || now < t.wake_tick_ns) continue;
        switch (t.wait) {
        case WaitKind::Sleep: Wake(t, ResultSuccess); break;
        case WaitKind::CondVar: {
            // Timed out: remove from the condvar and reacquire the mutex.
            u32 tag = 0;
            mem_.ReadBlock(t.cv_mutex, &tag, 4);
            if (tag == 0) {
                const u32 v = t.handle;
                mem_.WriteBlock(t.cv_mutex, &v, 4);
                Wake(t, result::Timeout);
            } else {
                tag |= kMutexWaitersBit;
                mem_.WriteBlock(t.cv_mutex, &tag, 4);
                t.ctx.x[0] = result::Timeout.raw;
                t.wait = WaitKind::Mutex;
                t.wait_addr = t.cv_mutex;
                t.wake_tick_ns = 0;
                t.wait_handle = 1;  // marks "keep pending result" on mutex wake
            }
            break;
        }
        default: Wake(t, result::Timeout); break;
        }
    }
}

void Kernel::OnVSync() {
    for (auto& t : threads_)
        if (t->state == ThreadState::Waiting && t->wait == WaitKind::VSync) Wake(*t, ResultSuccess);
}

void Kernel::Crash(const std::string& why) {
    status_ = ProcessStatus::Crashed;
    crash_reason_ = why + "\n" + DumpRegs(cpu_.State());
    LOG_ERROR("Kernel", "guest crashed: %s", why.c_str());
}

bool Kernel::RunSlice(u64 budget) {
    if (status_ != ProcessStatus::Running) return false;
    CheckTimeouts();
    Thread* next = PickNext();
    if (!next) {
        bool any_alive = false;
        u64 earliest = ~0ULL;
        bool vsync_wait = false;
        for (auto& t : threads_) {
            if (t->state == ThreadState::Dead) continue;
            any_alive = true;
            if (t->state == ThreadState::Waiting) {
                if (t->wake_tick_ns) earliest = std::min(earliest, t->wake_tick_ns);
                if (t->wait == WaitKind::VSync) vsync_wait = true;
            }
        }
        if (!any_alive) {
            status_ = ProcessStatus::Exited;
            return false;
        }
        if (earliest == ~0ULL && !vsync_wait) {
            Crash("deadlock: every guest thread is waiting with no timeout");
            return false;
        }
        // Idle: sleep the host thread a little (bounded so VSync/UI stay responsive).
        const u64 now = NowNs();
        const u64 wait = earliest == ~0ULL ? 1'000'000 : (earliest > now ? std::min<u64>(earliest - now, 2'000'000) : 0);
        if (wait) std::this_thread::sleep_for(std::chrono::nanoseconds(wait));
        return true;
    }
    SwitchTo(next);
    const cpu::ExceptionInfo exc = cpu_.Run(budget);
    switch (exc.reason) {
    case cpu::HaltReason::Svc:
        HandleSvc(exc.imm);
        // A thread that blocked or exited gives up the core: park its context.
        if (current_ && current_->state != ThreadState::Ready) {
            current_->ctx = cpu_.State();
            current_ = nullptr;
        }
        break;
    case cpu::HaltReason::InstructionLimit:
    case cpu::HaltReason::Interrupt:
    case cpu::HaltReason::StepComplete:
    case cpu::HaltReason::Breakpoint:
        break;
    case cpu::HaltReason::Undefined: {
        char b[160];
        std::snprintf(b, sizeof b, "unimplemented/undefined instruction 0x%08x (%s) at 0x%llx", exc.instruction,
                      cpu::Disassemble(exc.instruction, exc.pc).c_str(), (unsigned long long)exc.pc);
        Crash(b);
        break;
    }
    case cpu::HaltReason::DataAbort:
    case cpu::HaltReason::PrefetchAbort: {
        char b[160];
        std::snprintf(b, sizeof b, "%s at pc=0x%llx address=0x%llx%s", cpu::HaltReasonName(exc.reason),
                      (unsigned long long)exc.pc, (unsigned long long)exc.fault_addr, exc.fault_write ? " (write)" : "");
        Crash(b);
        break;
    }
    case cpu::HaltReason::Brk: {
        char b[96];
        std::snprintf(b, sizeof b, "guest executed BRK #0x%x at 0x%llx", exc.imm, (unsigned long long)exc.pc);
        Crash(b);
        break;
    }
    case cpu::HaltReason::None:
        break;
    }
    return status_ == ProcessStatus::Running;
}

void Kernel::HandleSvc(u32 imm) {
    ++svc_count_;
    ++svc_histogram_[imm];
    auto& st = cpu_.State();
    switch (imm) {
    case 0x01: SvcSetHeapSize(); break;
    case 0x03: SetResult(ResultSuccess); break;  // SetMemoryAttribute (cache attributes: no effect)
    case 0x04: SvcMapMemory(false); break;
    case 0x05: SvcMapMemory(true); break;
    case 0x06: SvcQueryMemory(); break;
    case 0x07:
        LOG_INFO("Kernel", "svcExitProcess");
        status_ = ProcessStatus::Exited;
        break;
    case 0x08: SvcCreateThread(); break;
    case 0x09: SvcStartThread(); break;
    case 0x0A: SvcExitThread(); break;
    case 0x0B: SvcSleepThread(); break;
    case 0x0C: {  // GetThreadPriority
        Thread* t = FindThread(static_cast<u32>(X(1)));
        if (!t) { SetResult(result::InvalidHandle); break; }
        SetResult(ResultSuccess);
        X(1) = static_cast<u64>(t->priority);
        break;
    }
    case 0x0D: {  // SetThreadPriority
        Thread* t = FindThread(static_cast<u32>(X(0)));
        if (!t) { SetResult(result::InvalidHandle); break; }
        t->priority = static_cast<s32>(X(1));
        SetResult(ResultSuccess);
        break;
    }
    case 0x0E: SetResult(ResultSuccess); X(1) = 0; X(2) = 0xF; break;  // GetThreadCoreMask
    case 0x0F: SetResult(ResultSuccess); break;                         // SetThreadCoreMask
    case 0x10: X(0) = 0; break;                                         // GetCurrentProcessorNumber
    case 0x16: ports_.erase(static_cast<u32>(X(0))); SetResult(ResultSuccess); break;  // CloseHandle
    case 0x18: SvcWaitSynchronization(); break;
    case 0x19: SetResult(ResultSuccess); break;  // CancelSynchronization
    case 0x1A: SvcArbitrateLock(); break;
    case 0x1B: SvcArbitrateUnlock(); break;
    case 0x1C: SvcWaitProcessWideKey(); break;
    case 0x1D: SvcSignalProcessWideKey(); break;
    case 0x1E: X(0) = cpu_.CounterValue(); break;  // GetSystemTick
    case 0x1F: SvcConnectToNamedPort(); break;
    case 0x21: SvcSendSyncRequest(); break;
    case 0x25: {  // GetThreadId
        Thread* t = FindThread(static_cast<u32>(X(1)));
        if (!t) { SetResult(result::InvalidHandle); break; }
        SetResult(ResultSuccess);
        X(1) = t->id;
        break;
    }
    case 0x26: SvcBreak(); break;
    case 0x27: SvcOutputDebugString(); break;
    case 0x29: SvcGetInfo(); break;

    // ---- ZperSwitch test device ----
    case zdbg::PresentFramebuffer:
        if (hooks_.present_framebuffer)
            hooks_.present_framebuffer(X(0), static_cast<u32>(X(1)), static_cast<u32>(X(2)), static_cast<u32>(X(3)));
        SetResult(ResultSuccess);
        break;
    case zdbg::GetInput: {
        zdbg::InputSnapshot snap{};
        if (hooks_.read_input) hooks_.read_input(snap);
        SetResult(mem_.WriteBlock(X(0), &snap, sizeof snap) ? ResultSuccess : result::InvalidAddress);
        break;
    }
    case zdbg::SubmitAudio: {
        const u64 frames = std::min<u64>(X(1), 1 << 16);
        std::vector<s16> buf(frames * 2);
        if (!mem_.ReadBlock(X(0), buf.data(), buf.size() * 2)) { X(0) = 0; break; }
        X(0) = hooks_.submit_audio ? hooks_.submit_audio(buf.data(), frames) : 0;
        break;
    }
    case zdbg::ReportTest:
        tests_.push_back({static_cast<u32>(X(0)), X(1) != 0, X(2)});
        LOG_INFO("Test", "guest test %u: %s (detail 0x%llx)", (unsigned)X(0), X(1) ? "PASS" : "FAIL",
                 (unsigned long long)X(2));
        SetResult(ResultSuccess);
        break;
    case zdbg::WaitVSync:
        SetResult(ResultSuccess);
        Block(WaitKind::VSync, 0, 100'000'000);  // 100 ms safety timeout
        break;
    case zdbg::SubmitGpuCommands: {
        const u64 count = std::min<u64>(X(1), 1 << 20);
        std::vector<u32> words(count);
        if (!mem_.ReadBlock(X(0), words.data(), count * 4)) { SetResult(result::InvalidAddress); break; }
        const bool ok = hooks_.submit_gpu ? hooks_.submit_gpu(words.data(), count, X(2)) : false;
        SetResult(ok ? ResultSuccess : result::InvalidState);
        break;
    }
    default: {
        char b[96];
        std::snprintf(b, sizeof b, "unimplemented SVC 0x%02x", imm);
        Crash(b);
        (void)st;
        break;
    }
    }
}

void Kernel::SvcSetHeapSize() {
    const u64 size = X(1);
    if (size % 0x200000 != 0 || size > kHeapMax) { SetResult(result::InvalidSize); return; }
    bool ok = true;
    if (size > heap_size_) ok = mem_.Map(kHeapBase + heap_size_, size - heap_size_, memory::PermRW, memory::MemState::Normal);
    else if (size < heap_size_) ok = mem_.Unmap(kHeapBase + size, heap_size_ - size);
    if (!ok) { SetResult(result::InvalidCurrentMemory); return; }
    heap_size_ = size;
    SetResult(ResultSuccess);
    X(1) = kHeapBase;
}

void Kernel::SvcQueryMemory() {
    const VAddr info_addr = X(0);
    const memory::Region r = mem_.Query(X(2));
    struct {
        u64 addr, size;
        u32 state, attr, perm, ipc, dev, pad;
    } info{r.base, r.size, static_cast<u32>(r.state), 0, r.perm & 7, 0, 0, 0};
    if (!mem_.WriteBlock(info_addr, &info, sizeof info)) { SetResult(result::InvalidAddress); return; }
    SetResult(ResultSuccess);
    X(1) = 0;  // page info
}

void Kernel::SvcMapMemory(bool unmap) {
    const VAddr dst = X(0), src = X(1);
    const u64 size = X(2);
    if ((dst | src | size) & memory::kPageMask || size == 0) { SetResult(result::InvalidAddress); return; }
    if (unmap) {
        mem_.Unmap(dst, size);
        mem_.Protect(src, size, memory::PermRW);
        SetResult(ResultSuccess);
        return;
    }
    if (!mem_.Alias(dst, src, size, memory::PermRW, memory::MemState::Stack)) { SetResult(result::InvalidCurrentMemory); return; }
    mem_.Protect(src, size, memory::PermNone);
    SetResult(ResultSuccess);
}

void Kernel::SvcCreateThread() {
    const VAddr entry = X(1);
    const u64 arg = X(2);
    const VAddr stack_top = X(3);
    const s32 prio = static_cast<s32>(X(4));
    if (prio < 0 || prio > 63) { SetResult(result::InvalidEnum); return; }
    Thread* t = CreateThreadObject(entry, arg, stack_top, prio);
    SetResult(ResultSuccess);
    X(1) = t->handle;
    LOG_DEBUG("Kernel", "CreateThread entry=0x%llx handle=0x%x", (unsigned long long)entry, t->handle);
}

void Kernel::SvcStartThread() {
    Thread* t = FindThread(static_cast<u32>(X(0)));
    if (!t || t->state != ThreadState::Created) { SetResult(result::InvalidHandle); return; }
    t->state = ThreadState::Ready;
    SetResult(ResultSuccess);
}

void Kernel::SvcExitThread() {
    Thread* self = current_;
    self->state = ThreadState::Dead;
    for (auto& t : threads_)
        if (t->state == ThreadState::Waiting && t->wait == WaitKind::Thread && t->wait_handle == self->handle) {
            Wake(*t, ResultSuccess);
            t->ctx.x[1] = 0;
        }
}

void Kernel::SvcSleepThread() {
    const s64 ns = static_cast<s64>(X(0));
    if (ns <= 0) return;  // yield variants: the scheduler re-picks after this SVC
    Block(WaitKind::Sleep, 0, static_cast<u64>(ns));
}

void Kernel::SvcWaitSynchronization() {
    const VAddr handles_addr = X(1);
    const u64 count = X(2);
    const s64 timeout = static_cast<s64>(X(3));
    if (count > 0x40) { SetResult(result::InvalidSize); return; }
    std::vector<u32> handles(count);
    if (count && !mem_.ReadBlock(handles_addr, handles.data(), count * 4)) { SetResult(result::InvalidAddress); return; }
    for (u64 i = 0; i < count; ++i) {
        Thread* t = FindThread(handles[i]);
        if (!t) {
            char b[96];
            std::snprintf(b, sizeof b, "WaitSynchronization on unsupported object handle 0x%x", handles[i]);
            Crash(b);
            return;
        }
        if (t->state == ThreadState::Dead) {
            SetResult(ResultSuccess);
            X(1) = i;
            return;
        }
    }
    if (timeout == 0) { SetResult(result::Timeout); return; }
    if (count == 0) {
        SetResult(result::Timeout);
        if (timeout > 0) Block(WaitKind::Sleep, 0, static_cast<u64>(timeout));
        return;
    }
    current_->wait_handle = handles[0];
    Block(WaitKind::Thread, 0, timeout > 0 ? static_cast<u64>(timeout) : 0);
}

void Kernel::SvcArbitrateLock() {
    const u32 owner = static_cast<u32>(X(0));
    const VAddr addr = X(1);
    u32 tag = 0;
    if ((addr & 3) || !mem_.ReadBlock(addr, &tag, 4)) { SetResult(result::InvalidAddress); return; }
    SetResult(ResultSuccess);
    if (tag != (owner | kMutexWaitersBit)) return;  // state changed: caller retries
    current_->wait_handle = 0;
    Block(WaitKind::Mutex, addr, 0);
}

void Kernel::ReleaseMutex(VAddr addr) {
    Thread* next = nullptr;
    size_t waiters = 0;
    for (auto& t : threads_) {
        if (t->state != ThreadState::Waiting || t->wait != WaitKind::Mutex || t->wait_addr != addr) continue;
        ++waiters;
        if (!next || t->priority < next->priority) next = t.get();
    }
    u32 value = 0;
    if (next) {
        value = next->handle | (waiters > 1 ? kMutexWaitersBit : 0);
        const bool keep = next->wait_handle == 1;
        const u64 pending = next->ctx.x[0];
        Wake(*next, ResultSuccess);
        if (keep) next->ctx.x[0] = pending;  // result from a timed-out condvar wait
        next->wait_handle = 0;
    }
    mem_.WriteBlock(addr, &value, 4);
}

void Kernel::SvcArbitrateUnlock() {
    const VAddr addr = X(0);
    if (addr & 3) { SetResult(result::InvalidAddress); return; }
    ReleaseMutex(addr);
    SetResult(ResultSuccess);
}

void Kernel::SvcWaitProcessWideKey() {
    const VAddr mutex = X(0), cv = X(1);
    const s64 timeout = static_cast<s64>(X(3));
    ReleaseMutex(mutex);
    const u32 one = 1;
    mem_.WriteBlock(cv, &one, 4);
    SetResult(ResultSuccess);
    current_->cv_mutex = mutex;
    current_->wait_handle = 0;
    if (timeout == 0) {
        // Immediate timeout: reacquire.
        SetResult(result::Timeout);
        u32 tag = 0;
        mem_.ReadBlock(mutex, &tag, 4);
        if (tag == 0) {
            mem_.WriteBlock(mutex, &current_->handle, 4);
            return;
        }
        tag |= kMutexWaitersBit;
        mem_.WriteBlock(mutex, &tag, 4);
        current_->wait_handle = 1;
        Block(WaitKind::Mutex, mutex, 0);
        return;
    }
    Block(WaitKind::CondVar, cv, timeout > 0 ? static_cast<u64>(timeout) : 0);
}

void Kernel::SvcSignalProcessWideKey() {
    const VAddr cv = X(0);
    s32 count = static_cast<s32>(X(1));
    std::vector<Thread*> waiters;
    for (auto& t : threads_)
        if (t->state == ThreadState::Waiting && t->wait == WaitKind::CondVar && t->wait_addr == cv) waiters.push_back(t.get());
    std::stable_sort(waiters.begin(), waiters.end(), [](Thread* a, Thread* b) { return a->priority < b->priority; });
    size_t woken = 0;
    for (Thread* t : waiters) {
        if (count > 0 && woken >= static_cast<size_t>(count)) break;
        ++woken;
        u32 tag = 0;
        mem_.ReadBlock(t->cv_mutex, &tag, 4);
        if (tag == 0) {
            mem_.WriteBlock(t->cv_mutex, &t->handle, 4);
            Wake(*t, ResultSuccess);
        } else {
            tag |= kMutexWaitersBit;
            mem_.WriteBlock(t->cv_mutex, &tag, 4);
            t->wait = WaitKind::Mutex;
            t->wait_addr = t->cv_mutex;
            t->wake_tick_ns = 0;
            t->ctx.x[0] = ResultSuccess.raw;
        }
    }
    if (woken == waiters.size()) {
        const u32 zero = 0;
        mem_.WriteBlock(cv, &zero, 4);
    }
}

void Kernel::SvcConnectToNamedPort() {
    const std::string name = mem_.ReadCString(X(1), 12);
    const u32 h = next_handle_++;
    ports_[h] = name;
    LOG_WARN("Kernel", "ConnectToNamedPort('%s') -> 0x%x (HLE service not implemented)", name.c_str(), h);
    SetResult(ResultSuccess);
    X(1) = h;
}

void Kernel::SvcSendSyncRequest() {
    const u32 h = static_cast<u32>(X(0));
    auto it = ports_.find(h);
    if (it == ports_.end()) { SetResult(result::InvalidHandle); return; }
    u32 words[16] = {};
    mem_.ReadBlock(current_->tls, words, sizeof words);
    const u32 type = words[0] & 0xFFFF;
    u32 cmd = 0xFFFFFFFF;
    for (int i = 2; i < 15; ++i)
        if (words[i] == 0x49434653) { cmd = words[i + 2]; break; }  // "SFCI" magic, then version, cmd id
    char b[160];
    std::snprintf(b, sizeof b, "IPC request to '%s' (type %u, command %d): HLE service not implemented",
                  it->second.c_str(), type, static_cast<int>(cmd));
    LOG_ERROR("Kernel", "%s", b);
    debug_out_ += std::string("[zperswitch] ") + b + "\n";
    SetResult(result::ServiceNotImplemented);
}

void Kernel::SvcGetInfo() {
    const u32 id0 = static_cast<u32>(X(1));
    const u64 id1 = X(3);
    u64 v = 0;
    switch (id0) {
    case 0: v = 0xF; break;
    case 1: v = 0xFFFFFFFFFFFFFFFFULL; break;
    case 2: v = kAliasBase; break;
    case 3: v = kAliasSize; break;
    case 4: v = kHeapBase; break;
    case 5: v = kHeapMax; break;
    case 6: case 21: v = 0xF0000000ULL; break;  // ~3.75 GiB available
    case 7: case 22: v = mem_.MappedBytes(); break;
    case 8: v = 0; break;
    case 9: v = 0; break;
    case 10: v = 0; break;
    case 11: {
        static std::mt19937_64 rng(0x5A5045525357ULL);
        (void)id1;
        v = rng();
        break;
    }
    case 12: v = kAslrBase; break;
    case 13: v = kAslrSize; break;
    case 14: v = kStackRegionBase; break;
    case 15: v = kStackRegionSize; break;
    case 16: case 17: v = 0; break;
    case 18: v = program_id_; break;
    case 20: v = 0; break;
    case 23: v = 0; break;
    default:
        LOG_WARN("Kernel", "GetInfo: unsupported id0=%u id1=%llu", id0, (unsigned long long)id1);
        SetResult(result::InvalidEnum);
        return;
    }
    SetResult(ResultSuccess);
    X(1) = v;
}

void Kernel::SvcOutputDebugString() {
    const u64 size = std::min<u64>(X(1), 0x10000);
    std::string s(size, '\0');
    if (!mem_.ReadBlock(X(0), s.data(), size)) { SetResult(result::InvalidAddress); return; }
    debug_out_ += s;
    if (debug_out_.size() > (1 << 20)) debug_out_.erase(0, debug_out_.size() - (1 << 19));
    if (hooks_.debug_output) hooks_.debug_output(s);
    LOG_INFO("Guest", "%s", s.c_str());
    SetResult(ResultSuccess);
}

void Kernel::SvcBreak() {
    char b[96];
    std::snprintf(b, sizeof b, "svcBreak(reason=0x%llx, info=0x%llx, size=0x%llx)", (unsigned long long)X(0),
                  (unsigned long long)X(1), (unsigned long long)X(2));
    Crash(b);
}

Kernel::Snapshot Kernel::Save() const {
    Snapshot s;
    for (auto& t : threads_) {
        Thread copy = *t;
        if (t.get() == current_) copy.ctx = cpu_.State();
        s.threads.push_back(copy);
    }
    s.heap_size = heap_size_;
    s.next_handle = next_handle_;
    s.next_thread_id = next_thread_id_;
    s.current_index = 0;
    for (size_t i = 0; i < threads_.size(); ++i)
        if (threads_[i].get() == current_) s.current_index = i;
    return s;
}

void Kernel::Restore(const Snapshot& s) {
    threads_.clear();
    for (auto& t : s.threads) threads_.push_back(std::make_unique<Thread>(t));
    heap_size_ = s.heap_size;
    next_handle_ = s.next_handle;
    next_thread_id_ = s.next_thread_id;
    current_ = nullptr;
    if (s.current_index < threads_.size()) {
        current_ = threads_[s.current_index].get();
        cpu_.State() = current_->ctx;
    }
    status_ = ProcessStatus::Running;
}

}  // namespace zp::kernel
