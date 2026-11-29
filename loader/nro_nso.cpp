// NRO / NSO executable loaders.
#include <algorithm>

#include "common/log.h"
#include "loader/loader.h"

namespace zp::loader {

namespace {
constexpr u64 AlignUp(u64 v, u64 a) { return (v + a - 1) & ~(a - 1); }

struct NroSegment {
    u32 offset;
    u32 size;
};
struct NroHeader {
    u32 unused;
    u32 mod0_offset;
    u64 padding;
    char magic[4];  // "NRO0"
    u32 version;
    u32 size;
    u32 flags;
    NroSegment segments[3];  // text, ro, data
    u32 bss_size;
    u32 reserved;
    u8 module_id[0x20];
    u32 dso_handle_offset;
    u32 reserved2;
    NroSegment api_info, dynstr, dynsym;
};
static_assert(sizeof(NroHeader) == 0x80);

struct NsoSegment {
    u32 file_offset;
    u32 memory_offset;
    u32 size;
    u32 extra;  // module_name_offset / module_name_size / bss_size
};
struct NsoHeader {
    char magic[4];  // "NSO0"
    u32 version;
    u32 reserved;
    u32 flags;
    NsoSegment segments[3];
    u8 module_id[0x20];
    u32 file_sizes[3];
    u8 reserved2[0x1C];
    u32 api_info[2], dynstr[2], dynsym[2];
    u8 hashes[3][0x20];
};
static_assert(sizeof(NsoHeader) == 0x100);

bool MapImage(memory::AddressSpace& mem, VAddr base, u64 image_size, const u8* data, u64 data_size,
              u64 text_end, u64 ro_end) {
    if (!mem.Map(base, image_size, memory::PermRW, memory::MemState::Code)) return false;
    if (!mem.WriteBlock(base, data, data_size)) return false;
    if (text_end) mem.Protect(base, AlignUp(text_end, memory::kPageSize), memory::PermRX);
    if (ro_end > AlignUp(text_end, memory::kPageSize))
        mem.Protect(base + AlignUp(text_end, memory::kPageSize),
                    AlignUp(ro_end, memory::kPageSize) - AlignUp(text_end, memory::kPageSize), memory::PermRead);
    return true;
}
}  // namespace

bool Lz4DecompressBlock(const u8* src, size_t src_size, u8* dst, size_t dst_size) {
    size_t ip = 0, op = 0;
    while (ip < src_size) {
        const u8 token = src[ip++];
        size_t lit = token >> 4;
        if (lit == 15) {
            u8 b;
            do {
                if (ip >= src_size) return false;
                b = src[ip++];
                lit += b;
            } while (b == 255);
        }
        if (ip + lit > src_size || op + lit > dst_size) return false;
        std::memcpy(dst + op, src + ip, lit);
        ip += lit;
        op += lit;
        if (ip >= src_size) break;  // last sequence has no match
        if (ip + 2 > src_size) return false;
        const size_t offset = src[ip] | (src[ip + 1] << 8);
        ip += 2;
        if (offset == 0 || offset > op) return false;
        size_t ml = token & 15;
        if (ml == 15) {
            u8 b;
            do {
                if (ip >= src_size) return false;
                b = src[ip++];
                ml += b;
            } while (b == 255);
        }
        ml += 4;
        if (op + ml > dst_size) return false;
        for (size_t i = 0; i < ml; ++i, ++op) dst[op] = dst[op - offset];
    }
    return op == dst_size;
}

bool ParseNroAssets(const fs::File& file, ProgramMetadata& md) {
    NroHeader h{};
    if (!file.ReadObject(0, h) || std::memcmp(h.magic, "NRO0", 4) != 0) return false;
    struct AssetSection { u64 offset, size; };
    struct AssetHeader {
        char magic[4];
        u32 version;
        AssetSection icon, nacp, romfs;
    } a{};
    const u64 base = h.size;
    if (!file.ReadObject(base, a) || std::memcmp(a.magic, "ASET", 4) != 0) return false;
    if (a.icon.size && a.icon.size < (4u << 20)) md.icon = file.ReadRange(base + a.icon.offset, a.icon.size);
    if (a.nacp.size >= 0x4000) {
        std::vector<u8> nacp = file.ReadRange(base + a.nacp.offset, 0x4000);
        if (nacp.size() == 0x4000) {
            // First non-empty language entry: name[0x200], publisher[0x100]
            for (int lang = 0; lang < 16; ++lang) {
                const char* name = reinterpret_cast<const char*>(nacp.data() + lang * 0x300);
                if (name[0]) {
                    md.title.assign(name, strnlen(name, 0x200));
                    md.publisher.assign(name + 0x200, strnlen(name + 0x200, 0x100));
                    break;
                }
            }
            const char* ver = reinterpret_cast<const char*>(nacp.data() + 0x3060);
            md.version.assign(ver, strnlen(ver, 0x10));
            u64 tid;
            std::memcpy(&tid, nacp.data() + 0x3078, 8);  // SaveDataOwnerId
            md.title_id = tid;
        }
    }
    return true;
}

LoadResult LoadNro(const fs::File& file, memory::AddressSpace& mem, VAddr base) {
    LoadResult r;
    r.metadata.type = FileType::Nro;
    NroHeader h{};
    if (!file.ReadObject(0, h) || std::memcmp(h.magic, "NRO0", 4) != 0) {
        r.status = LoadStatus::Corrupt;
        r.message = "NRO header invalid";
        return r;
    }
    if (h.size > file.Size() || h.size < sizeof(NroHeader)) {
        r.status = LoadStatus::Corrupt;
        r.message = "NRO size field exceeds file size";
        return r;
    }
    std::vector<u8> image = file.ReadRange(0, h.size);
    const u64 image_size = AlignUp(static_cast<u64>(h.size) + h.bss_size, memory::kPageSize);
    const u64 text_end = h.segments[0].offset + h.segments[0].size;
    const u64 ro_end = h.segments[1].offset + h.segments[1].size;
    if (!MapImage(mem, base, image_size, image.data(), image.size(), text_end, ro_end)) {
        r.status = LoadStatus::MapFailed;
        r.message = "could not map NRO image";
        return r;
    }
    ParseNroAssets(file, r.metadata);
    r.status = LoadStatus::Success;
    r.entry = base + h.segments[0].offset;
    r.image_base = base;
    r.image_size = image_size;
    r.modules.push_back({"nro", base, image_size});
    LOG_INFO("Loader", "NRO mapped at 0x%llx size 0x%llx (bss 0x%x)", (unsigned long long)base,
             (unsigned long long)image_size, h.bss_size);
    return r;
}

LoadResult LoadNso(const fs::File& file, memory::AddressSpace& mem, VAddr base, const std::string& name) {
    LoadResult r;
    r.metadata.type = FileType::Nso;
    NsoHeader h{};
    if (!file.ReadObject(0, h) || std::memcmp(h.magic, "NSO0", 4) != 0) {
        r.status = LoadStatus::Corrupt;
        r.message = "NSO header invalid";
        return r;
    }
    u64 image_end = 0;
    for (int i = 0; i < 3; ++i) image_end = std::max<u64>(image_end, h.segments[i].memory_offset + h.segments[i].size);
    const u64 bss = h.segments[2].extra;
    const u64 image_size = AlignUp(image_end + bss, memory::kPageSize);
    if (image_size > (1ULL << 32)) {
        r.status = LoadStatus::Corrupt;
        r.message = "NSO image too large";
        return r;
    }
    std::vector<u8> image(image_end, 0);
    for (int i = 0; i < 3; ++i) {
        const NsoSegment& s = h.segments[i];
        const bool compressed = (h.flags >> i) & 1;
        std::vector<u8> raw = file.ReadRange(s.file_offset, compressed ? h.file_sizes[i] : s.size);
        if (s.memory_offset + static_cast<u64>(s.size) > image.size()) {
            r.status = LoadStatus::Corrupt;
            r.message = "NSO segment out of range";
            return r;
        }
        if (compressed) {
            if (!Lz4DecompressBlock(raw.data(), raw.size(), image.data() + s.memory_offset, s.size)) {
                r.status = LoadStatus::Corrupt;
                r.message = "NSO LZ4 segment decompression failed";
                return r;
            }
        } else {
            if (raw.size() != s.size) {
                r.status = LoadStatus::Corrupt;
                r.message = "NSO segment truncated";
                return r;
            }
            std::memcpy(image.data() + s.memory_offset, raw.data(), s.size);
        }
    }
    const u64 text_end = h.segments[0].memory_offset + h.segments[0].size;
    const u64 ro_end = h.segments[1].memory_offset + h.segments[1].size;
    if (!MapImage(mem, base, image_size, image.data(), image.size(), text_end, ro_end)) {
        r.status = LoadStatus::MapFailed;
        r.message = "could not map NSO image";
        return r;
    }
    r.status = LoadStatus::Success;
    r.entry = base + h.segments[0].memory_offset;
    r.image_base = base;
    r.image_size = image_size;
    r.modules.push_back({name, base, image_size});
    LOG_INFO("Loader", "NSO '%s' mapped at 0x%llx size 0x%llx", name.c_str(), (unsigned long long)base,
             (unsigned long long)image_size);
    return r;
}

}  // namespace zp::loader
