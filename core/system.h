// ZperSwitch - System: wires CPU, memory, kernel, loader, GPU, audio, input
// and debug facilities together and runs the emulation thread.
#pragma once
#include <atomic>
#include <condition_variable>
#include <memory>
#include <mutex>
#include <string>
#include <thread>

#include "audio/audio.h"
#include "core/config.h"
#include "cpu/cpu_core.h"
#include "debug/perf.h"
#include "filesystem/save_data.h"
#include "gpu/command_processor.h"
#include "gpu/framebuffer_queue.h"
#include "gpu/shader/shader_translator.h"
#include "input/input.h"
#include "kernel/kernel.h"
#include "loader/firmware.h"
#include "loader/loader.h"

namespace zp {

enum class EmuState { Idle, Loaded, Running, Paused, Exited, Crashed };
const char* EmuStateName(EmuState s);

class System {
public:
    System();
    ~System();

    // ---- setup ----
    bool SetDataRoot(const std::string& root);
    void ReloadSystemComponents();
    const loader::FirmwareStatus& Firmware() const { return firmware_; }
    const loader::KeyManager& Keys() const { return keys_; }
    fs::DataLayout& Layout() { return layout_; }

    Config& GlobalConfig() { return global_config_; }
    const Config& ActiveConfig() const { return config_; }
    void ApplyConfig(const Config& c);
    void SaveGlobalConfig();
    std::string GameConfigPath(const std::string& game_key) const;

    loader::ProgramMetadata Probe(const fs::FilePtr& file);

    // ---- lifecycle ----
    loader::LoadResult Load(const fs::FilePtr& file, const std::string& game_key);
    loader::LoadResult LoadSelfTest();
    bool Start();
    void Pause();
    void Resume();
    void Stop();
    EmuState State() const { return state_.load(); }
    std::string StatusMessage() const;
    // Run synchronously on the calling thread (tests / headless). Returns final state.
    EmuState RunHeadless(u64 max_wall_ms);

    // ---- debugger (valid while paused) ----
    cpu::CpuState CpuSnapshot() const;
    bool StepInstructions(u64 n);
    std::string Disassembly(VAddr addr, int count) const;
    std::string MemoryDump(VAddr addr, size_t size) const;
    std::string RegionsDescription() const;
    std::string ThreadsDescription() const;
    std::string TraceDescription(size_t max) const;
    std::string GpuDescription() const;
    void SetInstructionLogging(bool on);
    void AddBreakpoint(VAddr a);
    void RemoveBreakpoint(VAddr a);
    std::string WriteCrashLog(const std::string& reason);
    std::string LastCrashLogPath() const { return last_crash_log_; }

    // ---- save states ----
    bool SaveState(int slot, std::string* error);
    bool LoadState(int slot, std::string* error);

    // ---- subsystems ----
    gpu::FramebufferQueue& Frames() { return frames_; }
    audio::Mixer& Mixer() { return mixer_; }
    input::InputManager& Input() { return input_; }
    debug::PerfCounters& Perf() { return perf_; }
    const std::vector<kernel::TestReport> TestReports() const;
    std::string GuestDebugOutput() const;
    u64 TitleId() const { return title_id_; }

private:
    struct Session {
        memory::AddressSpace mem;
        cpu::CpuCore cpu{mem};
        kernel::Kernel kernel{mem, cpu};
        std::unique_ptr<gpu::CommandProcessor> gpu;
    };
    void WireHooks(Session& s);
    void EmuThread();
    bool RunOnce(u64 slice);
    void UpdatePerf(u64 now);
    void PublishSnapshot();
    loader::LoadResult FinishLoad(loader::LoadResult r);

    fs::DataLayout layout_;
    loader::KeyManager keys_;
    loader::FirmwareStatus firmware_;
    Config global_config_, config_;
    std::string game_key_;
    u64 title_id_ = 0;

    std::unique_ptr<Session> session_;
    mutable std::mutex session_mutex_;
    std::thread thread_;
    std::atomic<EmuState> state_{EmuState::Idle};
    std::atomic<bool> stop_{false};
    std::atomic<bool> pause_req_{false};
    std::mutex pause_mutex_;
    std::condition_variable pause_cv_;
    bool paused_ack_ = false;

    gpu::FramebufferQueue frames_;
    gpu::shader::ShaderCache shader_cache_;
    audio::Mixer mixer_;
    input::InputManager input_;
    debug::PerfCounters perf_;

    mutable std::mutex snap_mutex_;
    cpu::CpuState snapshot_;
    std::string load_message_;
    std::string last_crash_log_;
    u64 next_frame_deadline_ = 0;
    u64 last_vsync_ns_ = 0;
    u64 perf_wall_start_ = 0, perf_cpu_start_ = 0, last_perf_ns_ = 0;
};

}  // namespace zp
