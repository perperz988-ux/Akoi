// ZperSwitch - emulator configuration (global + per-game overrides).
#pragma once
#include <string>

#include "common/types.h"

namespace zp {

enum class PerformanceMode : int { Accuracy = 0, Balanced = 1, Performance = 2 };

struct Config {
    // Graphics
    float resolution_scale = 1.0f;  // presentation scale (no 3D renderer yet, so it scales output only)
    int fps_limit = 60;             // 0 = unlimited
    bool vsync = true;
    bool shader_cache = true;
    int texture_filter = 1;         // 0 nearest, 1 linear
    bool vulkan_validation = false;
    bool vulkan_mailbox = false;    // prefer MAILBOX present mode when vsync is off
    PerformanceMode performance_mode = PerformanceMode::Balanced;
    // Audio
    bool audio_enabled = true;
    int audio_volume = 100;
    // UI / debug
    bool show_perf_overlay = true;
    bool developer_mode = false;
    bool instruction_logging = false;
    int log_level = 2;  // 0 trace .. 5 critical

    std::string Serialize() const;
    // Applies keys found in text on top of current values; unknown keys ignored.
    void Apply(const std::string& text);
};

bool ReadTextFile(const std::string& path, std::string& out);
bool WriteTextFile(const std::string& path, const std::string& text);

}  // namespace zp
