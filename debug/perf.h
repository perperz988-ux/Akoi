// ZperSwitch - performance counters (FPS, frame time, CPU/GPU usage, RAM).
#pragma once
#include <atomic>
#include <deque>
#include <mutex>

#include "common/types.h"

namespace zp::debug {

struct PerfSnapshot {
    double fps = 0;
    double frame_time_ms = 0;
    double frame_time_max_ms = 0;
    double emu_cpu_usage = 0;   // fraction of one host core used by the emulation thread
    double gpu_usage = 0;       // presenter GPU busy time / frame interval (if measurable)
    double gpu_time_ms = 0;
    bool gpu_time_valid = false;
    double guest_mips = 0;      // guest instructions per second (millions)
    u64 guest_ram_bytes = 0;    // mapped guest memory
    u64 host_rss_bytes = 0;     // resident set of the whole process
    u64 frames = 0;
    u64 svc_calls = 0;
    u64 jit_blocks = 0;
    double jit_hit_rate = 0;
};

class PerfCounters {
public:
    void OnFrame(u64 now_ns);
    void SetEmuThreadCpu(u64 cpu_ns, u64 wall_ns);
    void SetGuestInstructions(u64 retired, u64 now_ns);
    void SetGpuTime(double ms);
    void SetMemory(u64 guest_bytes);
    void SetCounters(u64 svc, u64 blocks, double hit_rate);
    PerfSnapshot Snapshot() const;
    void Reset();

    static u64 ThreadCpuNs();
    static u64 ProcessRssBytes();

private:
    mutable std::mutex mutex_;
    std::deque<u64> frame_times_;
    PerfSnapshot s_;
    u64 last_frame_ns_ = 0;
    u64 last_instr_ = 0, last_instr_ns_ = 0;
};

// Classic hexdump for the memory viewer.
std::string HexDump(const u8* data, size_t size, u64 base_addr);

}  // namespace zp::debug
