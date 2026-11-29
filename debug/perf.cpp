#include "debug/perf.h"

#include <algorithm>
#include <cstdio>
#include <ctime>
#include <fstream>
#include <string>
#include <unistd.h>

namespace zp::debug {

void PerfCounters::OnFrame(u64 now) {
    std::lock_guard lk(mutex_);
    if (last_frame_ns_) {
        frame_times_.push_back(now - last_frame_ns_);
        if (frame_times_.size() > 120) frame_times_.pop_front();
        u64 sum = 0, mx = 0;
        for (u64 f : frame_times_) { sum += f; mx = std::max(mx, f); }
        const double avg = static_cast<double>(sum) / frame_times_.size();
        s_.frame_time_ms = avg / 1e6;
        s_.frame_time_max_ms = mx / 1e6;
        s_.fps = avg > 0 ? 1e9 / avg : 0;
    }
    last_frame_ns_ = now;
    ++s_.frames;
}

void PerfCounters::SetEmuThreadCpu(u64 cpu_ns, u64 wall_ns) {
    std::lock_guard lk(mutex_);
    s_.emu_cpu_usage = wall_ns ? static_cast<double>(cpu_ns) / wall_ns : 0;
}

void PerfCounters::SetGuestInstructions(u64 retired, u64 now) {
    std::lock_guard lk(mutex_);
    if (last_instr_ns_ && now > last_instr_ns_)
        s_.guest_mips = static_cast<double>(retired - last_instr_) * 1e3 / static_cast<double>(now - last_instr_ns_);
    last_instr_ = retired;
    last_instr_ns_ = now;
}

void PerfCounters::SetGpuTime(double ms) {
    std::lock_guard lk(mutex_);
    s_.gpu_time_ms = ms;
    s_.gpu_time_valid = true;
    s_.gpu_usage = s_.frame_time_ms > 0 ? std::min(1.0, ms / s_.frame_time_ms) : 0;
}

void PerfCounters::SetMemory(u64 guest) {
    std::lock_guard lk(mutex_);
    s_.guest_ram_bytes = guest;
    s_.host_rss_bytes = ProcessRssBytes();
}

void PerfCounters::SetCounters(u64 svc, u64 blocks, double hit) {
    std::lock_guard lk(mutex_);
    s_.svc_calls = svc;
    s_.jit_blocks = blocks;
    s_.jit_hit_rate = hit;
}

PerfSnapshot PerfCounters::Snapshot() const {
    std::lock_guard lk(mutex_);
    return s_;
}

void PerfCounters::Reset() {
    std::lock_guard lk(mutex_);
    frame_times_.clear();
    s_ = {};
    last_frame_ns_ = last_instr_ = last_instr_ns_ = 0;
}

u64 PerfCounters::ThreadCpuNs() {
    timespec ts{};
    clock_gettime(CLOCK_THREAD_CPUTIME_ID, &ts);
    return static_cast<u64>(ts.tv_sec) * 1'000'000'000ULL + static_cast<u64>(ts.tv_nsec);
}

u64 PerfCounters::ProcessRssBytes() {
    std::ifstream f("/proc/self/statm");
    u64 size = 0, rss = 0;
    if (f >> size >> rss) return rss * static_cast<u64>(sysconf(_SC_PAGESIZE));
    return 0;
}

std::string HexDump(const u8* data, size_t size, u64 base) {
    std::string out;
    char line[128];
    for (size_t off = 0; off < size; off += 16) {
        int n = std::snprintf(line, sizeof line, "%010llx  ", (unsigned long long)(base + off));
        std::string ascii;
        for (size_t i = 0; i < 16; ++i) {
            if (off + i < size) {
                n += std::snprintf(line + n, sizeof line - n, "%02x ", data[off + i]);
                const char c = static_cast<char>(data[off + i]);
                ascii.push_back(c >= 32 && c < 127 ? c : '.');
            } else {
                n += std::snprintf(line + n, sizeof line - n, "   ");
            }
            if (i == 7) n += std::snprintf(line + n, sizeof line - n, " ");
        }
        out += line;
        out += " |" + ascii + "|\n";
    }
    return out;
}

}  // namespace zp::debug
