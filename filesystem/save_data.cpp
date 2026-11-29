#include "filesystem/save_data.h"

#include <cstdio>

#include "filesystem/vfs.h"

namespace zp::fs {

std::string Hex16(u64 v) {
    char b[17];
    std::snprintf(b, sizeof b, "%016llx", (unsigned long long)v);
    return b;
}

std::string DataLayout::SaveDir(u64 title_id, u32 user) const {
    return root_ + "/save/" + std::to_string(user) + "/" + Hex16(title_id);
}

std::string DataLayout::StateFile(u64 title_id, int slot) const {
    return root_ + "/states/" + Hex16(title_id) + "/slot" + std::to_string(slot) + ".zps";
}

bool DataLayout::Ensure() const {
    if (root_.empty()) return false;
    bool ok = MakeDirs(root_);
    for (const char* d : {"/keys", "/firmware", "/save", "/states", "/config", "/config/games", "/shader_cache", "/logs"})
        ok &= MakeDirs(root_ + d);
    return ok;
}

}  // namespace zp::fs
