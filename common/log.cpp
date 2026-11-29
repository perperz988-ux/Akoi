#include "common/log.h"

#include <atomic>
#include <chrono>
#include <cstdio>
#include <deque>
#include <fstream>

#if defined(__ANDROID__)
#include <android/log.h>
#endif

namespace zp::log {
namespace {
std::atomic<int> g_min_level{static_cast<int>(Level::Info)};
std::mutex g_mutex;
std::deque<std::string> g_ring;
constexpr size_t kRingSize = 4096;

const char* LevelName(Level l) {
    switch (l) {
    case Level::Trace: return "T";
    case Level::Debug: return "D";
    case Level::Info: return "I";
    case Level::Warning: return "W";
    case Level::Error: return "E";
    case Level::Critical: return "C";
    }
    return "?";
}
}  // namespace

void SetMinLevel(Level lvl) { g_min_level = static_cast<int>(lvl); }
Level GetMinLevel() { return static_cast<Level>(g_min_level.load()); }

void Write(Level lvl, const char* subsystem, const char* fmt, ...) {
    if (static_cast<int>(lvl) < g_min_level.load()) return;
    char msg[1024];
    va_list ap;
    va_start(ap, fmt);
    std::vsnprintf(msg, sizeof(msg), fmt, ap);
    va_end(ap);

    using namespace std::chrono;
    const auto ms = duration_cast<milliseconds>(steady_clock::now().time_since_epoch()).count();
    char line[1200];
    std::snprintf(line, sizeof(line), "[%10lld.%03lld] %s/%s: %s", (long long)(ms / 1000),
                  (long long)(ms % 1000), LevelName(lvl), subsystem, msg);
#if defined(__ANDROID__)
    static const int prio[] = {ANDROID_LOG_VERBOSE, ANDROID_LOG_DEBUG, ANDROID_LOG_INFO,
                               ANDROID_LOG_WARN, ANDROID_LOG_ERROR, ANDROID_LOG_FATAL};
    __android_log_print(prio[static_cast<int>(lvl)], "ZperSwitch", "%s: %s", subsystem, msg);
#else
    if (lvl >= Level::Warning) std::fprintf(stderr, "%s\n", line);
#endif
    std::lock_guard lk(g_mutex);
    g_ring.emplace_back(line);
    if (g_ring.size() > kRingSize) g_ring.pop_front();
}

std::vector<std::string> Recent(size_t max_lines) {
    std::lock_guard lk(g_mutex);
    const size_t n = std::min(max_lines, g_ring.size());
    return {g_ring.end() - static_cast<long>(n), g_ring.end()};
}

void Clear() {
    std::lock_guard lk(g_mutex);
    g_ring.clear();
}

bool DumpToFile(const std::string& path, const std::string& header) {
    std::ofstream f(path, std::ios::trunc);
    if (!f) return false;
    f << header << "\n----- log -----\n";
    std::lock_guard lk(g_mutex);
    for (const auto& l : g_ring) f << l << "\n";
    return static_cast<bool>(f);
}

}  // namespace zp::log
