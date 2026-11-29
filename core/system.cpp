#include "core/system.h"

#include <chrono>
#include <cstdio>
#include <ctime>
#include <fstream>
#include <sstream>

#include "common/log.h"
#include "tests/homebrew/selftest_program.h"

namespace zp {

const char* EmuStateName(EmuState s) {
    switch (s) {
    case EmuState::Idle: return "idle";
    case EmuState::Loaded: return "loaded";
    case EmuState::Running: return "running";
    case EmuState::Paused: return "paused";
    case EmuState::Exited: return "exited";
    case EmuState::Crashed: return "crashed";
    }
    return "?";
}

System::System() = default;

System::~System() { Stop(); }

bool System::SetDataRoot(const std::string& root) {
    layout_.SetRoot(root);
    const bool ok = layout_.Ensure();
    std::string text;
    if (ReadTextFile(layout_.ConfigDir() + "/zperswitch.ini", text)) global_config_.Apply(text);
    config_ = global_config_;
    shader_cache_.SetPath(layout_.ShaderCacheDir() + "/shaders.zpsc");
    shader_cache_.Load();
    ReloadSystemComponents();
    return ok;
}

void System::ReloadSystemComponents() {
    keys_.Clear();
    keys_.LoadFromDirectory(layout_.KeysDir());
    firmware_ = loader::ScanFirmware(layout_.FirmwareDir(), keys_);
    LOG_INFO("System", "keys: %zu (header_key %s), firmware: %s", keys_.Count(), keys_.HasHeaderKey() ? "yes" : "no",
             firmware_.summary.c_str());
}

void System::ApplyConfig(const Config& c) {
    config_ = c;
    log::SetMinLevel(static_cast<log::Level>(c.log_level));
    mixer_.SetMasterVolume(c.audio_enabled ? c.audio_volume / 100.0f : 0.0f);
    std::lock_guard lk(session_mutex_);
    if (session_) {
        session_->cpu.SetMode(c.performance_mode == PerformanceMode::Accuracy ? cpu::ExecutionMode::Interpreter
                              : c.performance_mode == PerformanceMode::Performance ? cpu::ExecutionMode::NativeJit
                                                                                   : cpu::ExecutionMode::CachedInterpreter);
        session_->cpu.SetTraceEnabled(c.instruction_logging);
    }
}

void System::SaveGlobalConfig() { WriteTextFile(layout_.ConfigDir() + "/zperswitch.ini", global_config_.Serialize()); }

std::string System::GameConfigPath(const std::string& key) const { return layout_.ConfigDir() + "/games/" + key + ".ini"; }

loader::ProgramMetadata System::Probe(const fs::FilePtr& file) {
    return loader::ProbeMetadata(file, {&keys_, firmware_.present});
}

void System::WireHooks(Session& s) {
    kernel::KernelHooks h;
    memory::AddressSpace* mem = &s.mem;
    h.present_framebuffer = [this, mem](VAddr addr, u32 w, u32 hgt, u32 stride) {
        if (!w || !hgt || w > 4096 || hgt > 4096 || stride < w) return;
        std::vector<u32> px(static_cast<size_t>(stride) * hgt);
        if (!mem->ReadBlock(addr, px.data(), px.size() * 4)) return;
        const u64 now = kernel::Kernel::NowNs();
        frames_.Push(px.data(), w, hgt, stride, now);
        perf_.OnFrame(now);
        // Frame pacing (FPS limit).
        if (config_.fps_limit > 0) {
            const u64 interval = 1'000'000'000ULL / static_cast<u64>(config_.fps_limit);
            if (next_frame_deadline_ == 0 || now > next_frame_deadline_ + interval * 4) next_frame_deadline_ = now;
            next_frame_deadline_ += interval;
            if (next_frame_deadline_ > now) std::this_thread::sleep_for(std::chrono::nanoseconds(next_frame_deadline_ - now));
        }
        last_vsync_ns_ = kernel::Kernel::NowNs();
        std::lock_guard lk(session_mutex_);
        if (session_) session_->kernel.OnVSync();
    };
    h.read_input = [this](kernel::zdbg::InputSnapshot& o) {
        const input::ControllerState c = input_.Snapshot();
        o.buttons = c.buttons;
        o.lx = c.axes[0];
        o.ly = c.axes[1];
        o.rx = c.axes[2];
        o.ry = c.axes[3];
        o.touch_count = c.touch_active ? 1 : 0;
        o.touch_x = c.touch_x;
        o.touch_y = c.touch_y;
    };
    h.submit_audio = [this](const s16* frames, u64 count) -> u64 { return mixer_.SubmitStream(frames, count); };
    gpu::CommandProcessor* gp = s.gpu.get();
    h.submit_gpu = [gp](const u32* words, u64 count, VAddr) { return gp->Process(words, count); };
    s.kernel.SetHooks(std::move(h));
}

loader::LoadResult System::FinishLoad(loader::LoadResult r) {
    if (!r.ok()) {
        load_message_ = r.message;
        session_.reset();
        state_ = EmuState::Idle;
        return r;
    }
    title_id_ = r.metadata.title_id;
    if (!session_->kernel.StartProcess(r.entry, r.main_thread_stack_size, r.main_thread_priority, title_id_)) {
        r.status = loader::LoadStatus::MapFailed;
        r.message = "could not create main thread";
        session_.reset();
        state_ = EmuState::Idle;
        return r;
    }
    fs::MakeDirs(layout_.SaveDir(title_id_));
    load_message_ = "Loaded " + std::string(loader::FileTypeName(r.metadata.type));
    state_ = EmuState::Loaded;
    return r;
}

loader::LoadResult System::Load(const fs::FilePtr& file, const std::string& game_key) {
    Stop();
    std::lock_guard lk(session_mutex_);
    game_key_ = game_key;
    Config c = global_config_;
    std::string text;
    if (!game_key.empty() && ReadTextFile(GameConfigPath(game_key), text)) c.Apply(text);
    session_ = std::make_unique<Session>();
    session_->gpu = std::make_unique<gpu::CommandProcessor>(gpu::GpuMemory{
        [m = &session_->mem](VAddr a, void* d, u64 n) { return m->ReadBlock(a, d, n); },
        [m = &session_->mem](VAddr a, const void* d, u64 n) { return m->WriteBlock(a, d, n); }});
    WireHooks(*session_);
    perf_.Reset();
    frames_.Reset();
    loader::LoadResult r = loader::LoadProgram(file, session_->mem, kernel::kCodeBase, {&keys_, firmware_.present});
    r = FinishLoad(std::move(r));
    if (r.ok()) {
        session_mutex_.unlock();
        ApplyConfig(c);
        session_mutex_.lock();
    }
    return r;
}

loader::LoadResult System::LoadSelfTest() {
    auto img = testprog::BuildSelfTestNro(0);
    return Load(std::make_shared<fs::MemoryFile>(std::move(img), "zperswitch-selftest.nro"), "selftest");
}

void System::PublishSnapshot() {
    std::lock_guard lk(snap_mutex_);
    snapshot_ = session_->cpu.State();
}

bool System::RunOnce(u64 slice) {
    std::unique_lock lk(session_mutex_);
    if (!session_) return false;
    lk.unlock();
    const bool alive = session_->kernel.RunSlice(slice);
    PublishSnapshot();
    const u64 now = kernel::Kernel::NowNs();
    // Fallback VSync for programs that wait without presenting.
    if (now - last_vsync_ns_ > 16'666'666) {
        last_vsync_ns_ = now;
        session_->kernel.OnVSync();
    }
    UpdatePerf(now);
    if (!alive) {
        const auto st = session_->kernel.Status();
        if (st == kernel::ProcessStatus::Crashed) {
            state_ = EmuState::Crashed;
            WriteCrashLog(session_->kernel.CrashReason());
        } else {
            state_ = EmuState::Exited;
        }
        return false;
    }
    return true;
}

void System::UpdatePerf(u64 now) {
    if (now - last_perf_ns_ < 250'000'000) return;
    const u64 cpu_now = debug::PerfCounters::ThreadCpuNs();
    if (last_perf_ns_) perf_.SetEmuThreadCpu(cpu_now - perf_cpu_start_, now - perf_wall_start_);
    perf_cpu_start_ = cpu_now;
    perf_wall_start_ = now;
    last_perf_ns_ = now;
    perf_.SetGuestInstructions(session_->cpu.State().instructions_retired, now);
    perf_.SetMemory(session_->mem.MappedBytes());
    const auto cs = session_->cpu.Cache().Stats();
    const double hit = (cs.hits + cs.misses) ? static_cast<double>(cs.hits) / (cs.hits + cs.misses) : 0;
    perf_.SetCounters(session_->kernel.SvcCount(), cs.blocks, hit);
}

void System::EmuThread() {
    const u64 slice = config_.performance_mode == PerformanceMode::Performance ? 400'000 : 100'000;
    while (!stop_) {
        if (pause_req_) {
            std::unique_lock lk(pause_mutex_);
            paused_ack_ = true;
            state_ = EmuState::Paused;
            pause_cv_.notify_all();
            pause_cv_.wait(lk, [&] { return !pause_req_ || stop_; });
            paused_ack_ = false;
            if (stop_) break;
            state_ = EmuState::Running;
            next_frame_deadline_ = 0;
        }
        if (!RunOnce(slice)) break;
    }
}

bool System::Start() {
    if (state_ != EmuState::Loaded) return false;
    stop_ = false;
    pause_req_ = false;
    state_ = EmuState::Running;
    last_vsync_ns_ = kernel::Kernel::NowNs();
    thread_ = std::thread([this] { EmuThread(); });
    return true;
}

void System::Pause() {
    if (state_ != EmuState::Running) return;
    std::unique_lock lk(pause_mutex_);
    pause_req_ = true;
    if (session_) session_->kernel.Interrupt();
    pause_cv_.wait_for(lk, std::chrono::seconds(2), [&] { return paused_ack_ || state_ != EmuState::Running; });
}

void System::Resume() {
    std::lock_guard lk(pause_mutex_);
    pause_req_ = false;
    pause_cv_.notify_all();
}

void System::Stop() {
    stop_ = true;
    {
        std::lock_guard lk(pause_mutex_);
        pause_req_ = false;
        pause_cv_.notify_all();
    }
    if (session_) session_->kernel.Interrupt();
    if (thread_.joinable()) thread_.join();
    if (config_.shader_cache) shader_cache_.Save();
    if (state_ == EmuState::Running || state_ == EmuState::Paused) state_ = EmuState::Exited;
}

EmuState System::RunHeadless(u64 max_wall_ms) {
    if (state_ != EmuState::Loaded) return state_;
    state_ = EmuState::Running;
    const u64 end = kernel::Kernel::NowNs() + max_wall_ms * 1'000'000ULL;
    while (kernel::Kernel::NowNs() < end && RunOnce(100'000)) {
    }
    return state_;
}

std::string System::StatusMessage() const {
    std::lock_guard lk(session_mutex_);
    if (session_ && session_->kernel.Status() == kernel::ProcessStatus::Crashed) return session_->kernel.CrashReason();
    return load_message_;
}

// ---------------- debugger ----------------
cpu::CpuState System::CpuSnapshot() const {
    std::lock_guard lk(snap_mutex_);
    return snapshot_;
}

bool System::StepInstructions(u64 n) {
    if (state_ != EmuState::Paused && state_ != EmuState::Loaded) return false;
    std::lock_guard lk(session_mutex_);
    if (!session_) return false;
    for (u64 i = 0; i < n; ++i) {
        cpu::ExceptionInfo e = session_->cpu.Step();
        if (e.reason == cpu::HaltReason::Svc) {
            // Execute the SVC through the kernel by running a 0-length slice is not possible;
            // report it and stop stepping.
            LOG_INFO("Debugger", "stepped onto SVC 0x%x (resume to execute it)", e.imm);
            session_->cpu.State().pc -= 4;
            break;
        }
        if (e.reason != cpu::HaltReason::StepComplete) {
            LOG_WARN("Debugger", "step stopped: %s at 0x%llx", cpu::HaltReasonName(e.reason), (unsigned long long)e.pc);
            break;
        }
    }
    PublishSnapshot();
    return true;
}

std::string System::Disassembly(VAddr addr, int count) const {
    std::lock_guard lk(session_mutex_);
    if (!session_) return "(no program loaded)";
    std::string out;
    const VAddr pc = CpuSnapshot().pc;
    char line[200];
    for (int i = 0; i < count; ++i) {
        const VAddr a = addr + static_cast<VAddr>(i) * 4;
        u32 raw = 0;
        if (!session_->mem.ReadBlock(a, &raw, 4)) {
            std::snprintf(line, sizeof line, "  %010llx  <unmapped>\n", (unsigned long long)a);
        } else {
            std::snprintf(line, sizeof line, "%s %010llx  %08x  %s\n", a == pc ? ">" : " ", (unsigned long long)a, raw,
                          cpu::Disassemble(raw, a).c_str());
        }
        out += line;
    }
    return out;
}

std::string System::MemoryDump(VAddr addr, size_t size) const {
    std::lock_guard lk(session_mutex_);
    if (!session_) return "(no program loaded)";
    size = std::min<size_t>(size, 4096);
    std::vector<u8> buf(size);
    if (!session_->mem.ReadBlock(addr, buf.data(), size)) return "(address range not mapped)";
    return debug::HexDump(buf.data(), size, addr);
}

std::string System::RegionsDescription() const {
    std::lock_guard lk(session_mutex_);
    if (!session_) return "";
    std::string out;
    char line[128];
    for (auto& r : session_->mem.Regions()) {
        std::snprintf(line, sizeof line, "%010llx-%010llx %c%c%c state=0x%02x\n", (unsigned long long)r.base,
                      (unsigned long long)(r.base + r.size), (r.perm & 1) ? 'r' : '-', (r.perm & 2) ? 'w' : '-',
                      (r.perm & 4) ? 'x' : '-', static_cast<unsigned>(r.state));
        out += line;
    }
    return out;
}

std::string System::ThreadsDescription() const {
    std::lock_guard lk(session_mutex_);
    if (!session_) return "";
    static const char* st[] = {"created", "ready", "waiting", "dead"};
    std::string out;
    char line[160];
    for (const kernel::Thread* t : session_->kernel.Threads()) {
        std::snprintf(line, sizeof line, "thread id=%llu handle=0x%x prio=%d %s pc=0x%llx\n", (unsigned long long)t->id,
                      t->handle, t->priority, st[static_cast<int>(t->state)], (unsigned long long)t->ctx.pc);
        out += line;
    }
    std::snprintf(line, sizeof line, "heap=0x%llx svc calls=%llu\n", (unsigned long long)session_->kernel.HeapSize(),
                  (unsigned long long)session_->kernel.SvcCount());
    out += line;
    return out;
}

std::string System::TraceDescription(size_t max) const {
    std::lock_guard lk(session_mutex_);
    if (!session_) return "";
    auto tr = session_->cpu.Trace();
    std::string out;
    const size_t start = tr.size() > max ? tr.size() - max : 0;
    char line[200];
    for (size_t i = start; i < tr.size(); ++i) {
        std::snprintf(line, sizeof line, "%010llx  %08x  %s\n", (unsigned long long)tr[i].pc, tr[i].raw,
                      cpu::Disassemble(tr[i].raw, tr[i].pc).c_str());
        out += line;
    }
    if (out.empty()) out = "(instruction logging is off or no instructions recorded)\n";
    return out;
}

std::string System::GpuDescription() const {
    std::lock_guard lk(session_mutex_);
    std::string out = "Command processor: ";
    out += session_ ? session_->gpu->Describe() : "(no session)";
    out += "\nFrames produced: " + std::to_string(frames_.Produced()) + ", dropped: " + std::to_string(frames_.Dropped());
    out += "\nShader cache entries: " + std::to_string(shader_cache_.Size());
    out += "\nMaxwell 3D/compute execution and shader translation: not implemented";
    return out;
}

void System::SetInstructionLogging(bool on) {
    config_.instruction_logging = on;
    std::lock_guard lk(session_mutex_);
    if (session_) session_->cpu.SetTraceEnabled(on);
}

void System::AddBreakpoint(VAddr a) {
    std::lock_guard lk(session_mutex_);
    if (session_) session_->cpu.AddBreakpoint(a);
}

void System::RemoveBreakpoint(VAddr a) {
    std::lock_guard lk(session_mutex_);
    if (session_) session_->cpu.RemoveBreakpoint(a);
}

std::string System::WriteCrashLog(const std::string& reason) {
    const std::time_t t = std::time(nullptr);
    char name[64];
    std::strftime(name, sizeof name, "crash-%Y%m%d-%H%M%S.log", std::localtime(&t));
    const std::string path = layout_.LogDir() + "/" + name;
    std::ostringstream h;
    h << "ZperSwitch crash log\nTitle id: " << fs::Hex16(title_id_) << "\nReason: " << reason << "\n";
    if (session_) {
        h << "\nLast instructions:\n";
        auto tr = session_->cpu.Trace();
        for (size_t i = tr.size() > 64 ? tr.size() - 64 : 0; i < tr.size(); ++i)
            h << std::hex << tr[i].pc << "  " << cpu::Disassemble(tr[i].raw, tr[i].pc) << "\n";
        h << "\nGuest debug output:\n" << session_->kernel.DebugOutput();
    }
    if (log::DumpToFile(path, h.str())) last_crash_log_ = path;
    return path;
}

const std::vector<kernel::TestReport> System::TestReports() const {
    std::lock_guard lk(session_mutex_);
    return session_ ? session_->kernel.TestReports() : std::vector<kernel::TestReport>{};
}

std::string System::GuestDebugOutput() const {
    std::lock_guard lk(session_mutex_);
    return session_ ? session_->kernel.DebugOutput() : std::string{};
}

// ---------------- save states ----------------
namespace {
template <typename T>
void Put(std::ostream& o, const T& v) { o.write(reinterpret_cast<const char*>(&v), sizeof(T)); }
template <typename T>
bool Get(std::istream& i, T& v) { return static_cast<bool>(i.read(reinterpret_cast<char*>(&v), sizeof(T))); }
constexpr u32 kStateVersion = 1;
}  // namespace

bool System::SaveState(int slot, std::string* error) {
    if (state_ != EmuState::Paused && state_ != EmuState::Loaded) {
        if (error) *error = "pause emulation before saving a state";
        return false;
    }
    std::lock_guard lk(session_mutex_);
    if (!session_) return false;
    const std::string path = layout_.StateFile(title_id_, slot);
    fs::MakeDirs(path.substr(0, path.find_last_of('/')));
    std::ofstream o(path, std::ios::binary | std::ios::trunc);
    if (!o) {
        if (error) *error = "cannot open " + path;
        return false;
    }
    o.write("ZPST", 4);
    Put(o, kStateVersion);
    Put(o, title_id_);
    const auto snap = session_->kernel.Save();
    Put(o, static_cast<u32>(snap.threads.size()));
    for (const auto& t : snap.threads) Put(o, t);  // Thread is trivially copyable (POD context + scalars)
    Put(o, snap.heap_size);
    Put(o, snap.next_handle);
    Put(o, snap.next_thread_id);
    Put(o, static_cast<u64>(snap.current_index));
    const auto regions = session_->mem.Regions();
    Put(o, static_cast<u32>(regions.size()));
    std::vector<u8> buf;
    for (const auto& r : regions) {
        Put(o, r.base);
        Put(o, r.size);
        Put(o, r.perm);
        Put(o, static_cast<u32>(r.state));
        buf.resize(r.size);
        session_->mem.ReadBlock(r.base, buf.data(), r.size);
        o.write(reinterpret_cast<const char*>(buf.data()), static_cast<std::streamsize>(r.size));
    }
    if (!o) {
        if (error) *error = "write failed";
        return false;
    }
    LOG_INFO("SaveState", "saved slot %d (%zu regions)", slot, regions.size());
    return true;
}

bool System::LoadState(int slot, std::string* error) {
    if (state_ != EmuState::Paused && state_ != EmuState::Loaded) {
        if (error) *error = "pause emulation before loading a state";
        return false;
    }
    std::lock_guard lk(session_mutex_);
    if (!session_) return false;
    const std::string path = layout_.StateFile(title_id_, slot);
    std::ifstream in(path, std::ios::binary);
    char magic[4];
    u32 ver = 0;
    u64 tid = 0;
    if (!in || !in.read(magic, 4) || std::memcmp(magic, "ZPST", 4) != 0 || !Get(in, ver) || ver != kStateVersion ||
        !Get(in, tid) || tid != title_id_) {
        if (error) *error = "no compatible save state in slot " + std::to_string(slot);
        return false;
    }
    kernel::Kernel::Snapshot snap;
    u32 nthreads = 0;
    Get(in, nthreads);
    snap.threads.resize(nthreads);
    for (auto& t : snap.threads) Get(in, t);
    u64 cur = 0;
    Get(in, snap.heap_size);
    Get(in, snap.next_handle);
    Get(in, snap.next_thread_id);
    Get(in, cur);
    snap.current_index = cur;
    u32 nregions = 0;
    Get(in, nregions);
    // Replace the address space contents.
    for (const auto& r : session_->mem.Regions()) session_->mem.Unmap(r.base, r.size);
    std::vector<u8> buf;
    for (u32 i = 0; i < nregions; ++i) {
        memory::Region r;
        u32 state = 0;
        Get(in, r.base);
        Get(in, r.size);
        Get(in, r.perm);
        Get(in, state);
        buf.resize(r.size);
        if (!in.read(reinterpret_cast<char*>(buf.data()), static_cast<std::streamsize>(r.size))) {
            if (error) *error = "save state truncated";
            return false;
        }
        session_->mem.Map(r.base, r.size, memory::PermRW, static_cast<memory::MemState>(state));
        session_->mem.WriteBlock(r.base, buf.data(), r.size);
        session_->mem.Protect(r.base, r.size, r.perm);
    }
    session_->cpu.Cache().Clear();
    session_->mem.UnwatchAll();
    session_->kernel.Restore(snap);
    PublishSnapshot();
    LOG_INFO("SaveState", "loaded slot %d", slot);
    return true;
}

}  // namespace zp
