#include "filesystem/partition_fs.h"

namespace zp::fs {

std::shared_ptr<PartitionFs> PartitionFs::Parse(FilePtr file, u64 offset, std::string* error) {
    auto fail = [&](const char* msg) -> std::shared_ptr<PartitionFs> {
        if (error) *error = msg;
        return nullptr;
    };
    struct Header {
        char magic[4];
        u32 file_count;
        u32 string_table_size;
        u32 reserved;
    } h{};
    if (!file || !file->ReadObject(offset, h)) return fail("partition header unreadable");
    const bool pfs0 = std::memcmp(h.magic, "PFS0", 4) == 0;
    const bool hfs0 = std::memcmp(h.magic, "HFS0", 4) == 0;
    if (!pfs0 && !hfs0) return fail("not a PFS0/HFS0 partition");
    if (h.file_count > 100000 || h.string_table_size > (16u << 20)) return fail("partition header corrupt");
    const u64 entry_size = pfs0 ? 0x18 : 0x40;
    const u64 entries_off = offset + 0x10;
    const u64 strings_off = entries_off + entry_size * h.file_count;
    const u64 data_off = strings_off + h.string_table_size;
    std::vector<u8> strings = file->ReadRange(strings_off, h.string_table_size);
    if (strings.size() != h.string_table_size) return fail("partition string table truncated");

    auto fs = std::make_shared<PartitionFs>();
    fs->file_ = file;
    fs->hfs0_ = hfs0;
    for (u32 i = 0; i < h.file_count; ++i) {
        struct {
            u64 offset;
            u64 size;
            u32 name_offset;
        } e{};
        if (!file->ReadExact(entries_off + i * entry_size, &e, 0x14)) return fail("partition entry truncated");
        if (e.name_offset >= strings.size()) return fail("partition name offset out of range");
        const char* name = reinterpret_cast<const char*>(strings.data()) + e.name_offset;
        const size_t max_len = strings.size() - e.name_offset;
        fs->entries_.push_back({std::string(name, strnlen(name, max_len)), data_off + e.offset, e.size});
    }
    return fs;
}

std::vector<std::string> PartitionFs::List() const {
    std::vector<std::string> out;
    for (auto& e : entries_) out.push_back(e.name);
    return out;
}

FilePtr PartitionFs::Open(const std::string& name) const {
    for (auto& e : entries_)
        if (e.name == name) return std::make_shared<SubFile>(file_, e.offset, e.size, e.name);
    return nullptr;
}

}  // namespace zp::fs
