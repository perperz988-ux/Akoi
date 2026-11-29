// ZperSwitch - user-provided firmware detection. Firmware is never bundled or
// downloaded; the user points the app at their own dumped firmware NCAs.
#pragma once
#include <string>

#include "loader/keys.h"

namespace zp::loader {

struct FirmwareStatus {
    bool present = false;
    size_t nca_count = 0;
    bool system_version_found = false;  // 0100000000000809 (requires keys to verify)
    std::string summary;
};

FirmwareStatus ScanFirmware(const std::string& dir, const KeyManager& keys);

}  // namespace zp::loader
