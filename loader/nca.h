// ZperSwitch - NCA (Nintendo Content Archive) reader. Requires user keys.
#pragma once
#include <array>
#include <optional>

#include "filesystem/vfs.h"
#include "loader/keys.h"

namespace zp::loader {

enum class NcaContentType : u8 { Program = 0, Meta = 1, Control = 2, Manual = 3, Data = 4, PublicData = 5 };

struct NcaSection {
    bool present = false;
    u64 offset = 0;  // absolute in NCA
    u64 size = 0;
    u8 fs_type = 0;   // 0 RomFS, 1 PartitionFS
    u8 hash_type = 0;
    u8 encryption = 0;  // 1 none, 2 XTS, 3 CTR, 4 BKTR
    u64 ctr = 0;
    u64 pfs_offset = 0;  // relative to section start (PFS0 data layer)
};

class Nca {
public:
    // Returns nullopt + error message on failure.
    static std::optional<Nca> Open(fs::FilePtr file, const KeyManager& keys, std::string* error);

    NcaContentType ContentType() const { return content_type_; }
    u64 ProgramId() const { return program_id_; }
    u8 KeyGeneration() const { return key_generation_; }
    bool HasRightsId() const;
    const NcaSection& Section(int i) const { return sections_[i]; }
    // Decrypted view of a section's PFS0 (ExeFS / logo / meta), or nullptr + error.
    fs::FilePtr OpenSectionData(int i, std::string* error) const;
    std::shared_ptr<fs::Directory> OpenPartition(int i, std::string* error) const;

private:
    fs::FilePtr file_;
    NcaContentType content_type_ = NcaContentType::Program;
    u64 program_id_ = 0;
    u8 key_generation_ = 0;
    u8 key_index_ = 0;
    std::array<u8, 16> rights_id_{};
    std::array<NcaSection, 4> sections_{};
    std::optional<crypto::Key128> ctr_key_;
    std::string key_error_;
};

}  // namespace zp::loader
