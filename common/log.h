// ZperSwitch - logging. Logs go to an in-memory ring (for the developer UI),
// stderr / logcat, and optionally a crash log file.
#pragma once
#include <cstdarg>
#include <functional>
#include <mutex>
#include <string>
#include <vector>

namespace zp::log {

enum class Level { Trace = 0, Debug, Info, Warning, Error, Critical };

void SetMinLevel(Level lvl);
Level GetMinLevel();
void Write(Level lvl, const char* subsystem, const char* fmt, ...)
#if defined(__GNUC__)
    __attribute__((format(printf, 3, 4)))
#endif
    ;
// Snapshot of the most recent log lines (newest last).
std::vector<std::string> Recent(size_t max_lines = 512);
void Clear();
// Write the whole ring to a file (used for crash logs). Returns true on success.
bool DumpToFile(const std::string& path, const std::string& header);

}  // namespace zp::log

#define ZP_LOG(lvl, sub, ...) ::zp::log::Write(::zp::log::Level::lvl, sub, __VA_ARGS__)
#define LOG_TRACE(sub, ...) ZP_LOG(Trace, sub, __VA_ARGS__)
#define LOG_DEBUG(sub, ...) ZP_LOG(Debug, sub, __VA_ARGS__)
#define LOG_INFO(sub, ...) ZP_LOG(Info, sub, __VA_ARGS__)
#define LOG_WARN(sub, ...) ZP_LOG(Warning, sub, __VA_ARGS__)
#define LOG_ERROR(sub, ...) ZP_LOG(Error, sub, __VA_ARGS__)
