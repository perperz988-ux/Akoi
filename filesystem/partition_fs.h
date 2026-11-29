// ZperSwitch - PFS0 (NSP, ExeFS) and HFS0 (XCI) partition file systems.
// Both are unencrypted flat archives; format documented by the homebrew community.
#pragma once
#include "filesystem/vfs.h"

namespace zp::fs {

class PartitionFs final : public Directory {
public:
    struct Entry {
        std::string name;
        u64 offset;  // absolute within the parent file
        u64 size;
    };
    // Parses a PFS0 or HFS0 header at 'offset' within 'file'.
    static std::shared_ptr<PartitionFs> Parse(FilePtr file, u64 offset = 0, std::string* error = nullptr);

    std::vector<std::string> List() const override;
    FilePtr Open(const std::string& name) const override;
    const std::vector<Entry>& Entries() const { return entries_; }
    bool IsHfs0() const { return hfs0_; }

private:
    FilePtr file_;
    std::vector<Entry> entries_;
    bool hfs0_ = false;
};

}  // namespace zp::fs
