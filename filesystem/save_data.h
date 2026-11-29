// ZperSwitch - user save directories and emulator data layout.
//   <root>/keys/            user-provided prod.keys / title.keys
//   <root>/firmware/        user-provided firmware NCAs
//   <root>/save/<user>/<title_id_hex>/   per-title save data
//   <root>/states/<title_id_hex>/slot<N>.zps   save states
//   <root>/config/          emulator + per-game configuration
//   <root>/shader_cache/    pipeline / shader caches
//   <root>/logs/            crash logs
#pragma once
#include <string>

#include "common/types.h"

namespace zp::fs {

class DataLayout {
public:
    explicit DataLayout(std::string root = {}) : root_(std::move(root)) {}
    void SetRoot(std::string root) { root_ = std::move(root); }
    const std::string& Root() const { return root_; }

    std::string KeysDir() const { return root_ + "/keys"; }
    std::string FirmwareDir() const { return root_ + "/firmware"; }
    std::string SaveDir(u64 title_id, u32 user = 1) const;
    std::string StateFile(u64 title_id, int slot) const;
    std::string ConfigDir() const { return root_ + "/config"; }
    std::string ShaderCacheDir() const { return root_ + "/shader_cache"; }
    std::string LogDir() const { return root_ + "/logs"; }
    // Creates the standard directories. Returns false if root is unusable.
    bool Ensure() const;

private:
    std::string root_;
};

std::string Hex16(u64 v);

}  // namespace zp::fs
