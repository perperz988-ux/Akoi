#include "core/config.h"

#include <algorithm>
#include <fstream>
#include <sstream>

namespace zp {

std::string Config::Serialize() const {
    std::ostringstream o;
    o << "resolution_scale=" << resolution_scale << "\n"
      << "fps_limit=" << fps_limit << "\n"
      << "vsync=" << vsync << "\n"
      << "shader_cache=" << shader_cache << "\n"
      << "texture_filter=" << texture_filter << "\n"
      << "vulkan_validation=" << vulkan_validation << "\n"
      << "vulkan_mailbox=" << vulkan_mailbox << "\n"
      << "performance_mode=" << static_cast<int>(performance_mode) << "\n"
      << "audio_enabled=" << audio_enabled << "\n"
      << "audio_volume=" << audio_volume << "\n"
      << "show_perf_overlay=" << show_perf_overlay << "\n"
      << "developer_mode=" << developer_mode << "\n"
      << "instruction_logging=" << instruction_logging << "\n"
      << "log_level=" << log_level << "\n";
    return o.str();
}

void Config::Apply(const std::string& text) {
    std::istringstream in(text);
    std::string line;
    while (std::getline(in, line)) {
        const auto eq = line.find('=');
        if (eq == std::string::npos) continue;
        const std::string k = line.substr(0, eq), v = line.substr(eq + 1);
        try {
            auto b = [&] { return v == "1" || v == "true"; };
            if (k == "resolution_scale") resolution_scale = std::clamp(std::stof(v), 0.5f, 4.0f);
            else if (k == "fps_limit") fps_limit = std::clamp(std::stoi(v), 0, 240);
            else if (k == "vsync") vsync = b();
            else if (k == "shader_cache") shader_cache = b();
            else if (k == "texture_filter") texture_filter = std::clamp(std::stoi(v), 0, 1);
            else if (k == "vulkan_validation") vulkan_validation = b();
            else if (k == "vulkan_mailbox") vulkan_mailbox = b();
            else if (k == "performance_mode") performance_mode = static_cast<PerformanceMode>(std::clamp(std::stoi(v), 0, 2));
            else if (k == "audio_enabled") audio_enabled = b();
            else if (k == "audio_volume") audio_volume = std::clamp(std::stoi(v), 0, 100);
            else if (k == "show_perf_overlay") show_perf_overlay = b();
            else if (k == "developer_mode") developer_mode = b();
            else if (k == "instruction_logging") instruction_logging = b();
            else if (k == "log_level") log_level = std::clamp(std::stoi(v), 0, 5);
        } catch (...) {
        }
    }
}

bool ReadTextFile(const std::string& path, std::string& out) {
    std::ifstream f(path);
    if (!f) return false;
    std::stringstream ss;
    ss << f.rdbuf();
    out = ss.str();
    return true;
}

bool WriteTextFile(const std::string& path, const std::string& text) {
    std::ofstream f(path, std::ios::trunc);
    if (!f) return false;
    f << text;
    return static_cast<bool>(f);
}

}  // namespace zp
