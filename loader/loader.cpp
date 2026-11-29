#include "loader/loader.h"

#include "common/log.h"
#include "filesystem/partition_fs.h"
#include "loader/nca.h"

namespace zp::loader {

const char* FileTypeName(FileType t) {
    switch (t) {
    case FileType::Nro: return "NRO";
    case FileType::Nso: return "NSO";
    case FileType::Nca: return "NCA";
    case FileType::Nsp: return "NSP";
    case FileType::Xci: return "XCI";
    default: return "Unknown";
    }
}

const char* LoadStatusName(LoadStatus s) {
    switch (s) {
    case LoadStatus::Success: return "success";
    case LoadStatus::UnknownFormat: return "unknown format";
    case LoadStatus::Corrupt: return "corrupt";
    case LoadStatus::MissingSystemComponents: return "missing system components";
    case LoadStatus::MissingTitleKey: return "missing title key";
    case LoadStatus::Unimplemented: return "unimplemented";
    case LoadStatus::MapFailed: return "map failed";
    }
    return "?";
}

namespace {
u64 XciOffset(const fs::File& f) {
    char m[4];
    if (f.ReadExact(0x100, m, 4) && std::memcmp(m, "HEAD", 4) == 0) return 0;
    if (f.ReadExact(0x1100, m, 4) && std::memcmp(m, "HEAD", 4) == 0) return 0x1000;  // dump with key area
    return ~0ULL;
}

LoadResult Fail(LoadStatus s, std::string msg, FileType t) {
    LoadResult r;
    r.status = s;
    r.message = std::move(msg);
    r.metadata.type = t;
    return r;
}

bool HaveComponents(const SystemComponents& sys) {
    return sys.keys && sys.keys->HasHeaderKey() && sys.firmware_present;
}

std::string MissingDetail(const SystemComponents& sys) {
    std::string d = kMissingComponentsMessage;
    d += " (";
    bool first = true;
    if (!sys.keys || !sys.keys->HasHeaderKey()) { d += "prod.keys"; first = false; }
    if (!sys.firmware_present) { d += first ? "" : ", "; d += "firmware"; }
    d += ")";
    return d;
}

LoadResult LoadExeFs(const fs::Directory& exefs, memory::AddressSpace& mem, VAddr base) {
    LoadResult total;
    total.status = LoadStatus::Success;
    if (auto npdm = exefs.Open("main.npdm")) {
        std::vector<u8> m = npdm->ReadRange(0, 0x80);
        if (m.size() >= 0x30 && std::memcmp(m.data(), "META", 4) == 0) {
            total.main_thread_priority = m[0x0E];
            u32 stack;
            std::memcpy(&stack, m.data() + 0x1C, 4);
            if (stack) total.main_thread_stack_size = stack;
            if (!(m[0x0C] & 1)) return Fail(LoadStatus::Unimplemented, "32-bit (AArch32) programs are not supported", FileType::Nca);
        }
    }
    static const char* order[] = {"rtld", "main", "subsdk0", "subsdk1", "subsdk2", "subsdk3", "subsdk4",
                                  "subsdk5", "subsdk6", "subsdk7", "subsdk8", "subsdk9", "sdk"};
    VAddr next = base;
    for (const char* name : order) {
        auto f = exefs.Open(name);
        if (!f) continue;
        LoadResult r = LoadNso(*f, mem, next, name);
        if (!r.ok()) return r;
        if (total.modules.empty()) total.entry = r.entry;
        total.modules.push_back(r.modules[0]);
        next = r.image_base + r.image_size;
        next = (next + 0x1FFFFF) & ~0x1FFFFFULL;  // leave guard gaps between modules
    }
    if (total.modules.empty()) return Fail(LoadStatus::Corrupt, "ExeFS contains no NSO modules", FileType::Nca);
    total.image_base = base;
    total.image_size = next - base;
    return total;
}

LoadResult LoadProgramNca(const fs::FilePtr& file, const KeyManager& keys, memory::AddressSpace& mem, VAddr base,
                          FileType outer) {
    std::string err;
    auto nca = Nca::Open(file, keys, &err);
    if (!nca) return Fail(LoadStatus::Corrupt, "NCA: " + err, outer);
    if (nca->ContentType() != NcaContentType::Program)
        return Fail(LoadStatus::UnknownFormat, "NCA is not a Program NCA", outer);
    auto exefs = nca->OpenPartition(0, &err);
    if (!exefs) {
        const bool key = err.find("missing") != std::string::npos;
        return Fail(key ? LoadStatus::MissingTitleKey : LoadStatus::Unimplemented, "ExeFS: " + err, outer);
    }
    LoadResult r = LoadExeFs(*exefs, mem, base);
    r.metadata.type = outer;
    r.metadata.title_id = nca->ProgramId();
    return r;
}

fs::FilePtr FindProgramNca(const fs::Directory& dir, const KeyManager& keys, u64* program_id) {
    for (const auto& name : dir.List()) {
        if (!fs::EndsWithNoCase(name, ".nca")) continue;
        auto f = dir.Open(name);
        std::string err;
        auto nca = Nca::Open(f, keys, &err);
        if (nca && nca->ContentType() == NcaContentType::Program) {
            if (program_id) *program_id = nca->ProgramId();
            return f;
        }
    }
    return nullptr;
}

std::shared_ptr<fs::PartitionFs> XciSecurePartition(const fs::FilePtr& file, std::string* err) {
    const u64 off = XciOffset(*file);
    if (off == ~0ULL) { *err = "XCI header not found"; return nullptr; }
    u64 hfs_off = 0;
    file->ReadObject(off + 0x130, hfs_off);
    auto root = fs::PartitionFs::Parse(file, off + hfs_off, err);
    if (!root) return nullptr;
    for (const auto& e : root->Entries())
        if (e.name == "secure") return fs::PartitionFs::Parse(file, e.offset, err);
    *err = "XCI has no secure partition";
    return nullptr;
}
}  // namespace

FileType IdentifyFile(const fs::File& file) {
    char m[4];
    if (file.Size() >= 0x80 && file.ReadExact(0x10, m, 4) && std::memcmp(m, "NRO0", 4) == 0) return FileType::Nro;
    if (file.ReadExact(0, m, 4)) {
        if (std::memcmp(m, "NSO0", 4) == 0) return FileType::Nso;
        if (std::memcmp(m, "PFS0", 4) == 0) return FileType::Nsp;
    }
    if (XciOffset(file) != ~0ULL) return FileType::Xci;
    // NCAs are fully encrypted; identify by extension + minimum size, verify later with keys.
    if (file.Size() >= 0xC00 && fs::EndsWithNoCase(file.Name(), ".nca")) return FileType::Nca;
    return FileType::Unknown;
}

ProgramMetadata ProbeMetadata(const fs::FilePtr& file, const SystemComponents& sys) {
    ProgramMetadata md;
    md.type = IdentifyFile(*file);
    md.needs_keys = md.needs_firmware = (md.type == FileType::Nca || md.type == FileType::Nsp || md.type == FileType::Xci);
    if (md.type == FileType::Nro) ParseNroAssets(*file, md);
    if (md.needs_keys && sys.keys && sys.keys->HasHeaderKey()) {
        std::string err;
        if (md.type == FileType::Nca) {
            if (auto nca = Nca::Open(file, *sys.keys, &err)) md.title_id = nca->ProgramId();
        } else if (md.type == FileType::Nsp) {
            if (auto pfs = fs::PartitionFs::Parse(file, 0, &err)) FindProgramNca(*pfs, *sys.keys, &md.title_id);
        } else if (auto sec = XciSecurePartition(file, &err)) {
            FindProgramNca(*sec, *sys.keys, &md.title_id);
        }
    }
    if (md.title.empty()) {
        std::string n = file->Name();
        const auto dot = n.find_last_of('.');
        md.title = dot == std::string::npos ? n : n.substr(0, dot);
    }
    return md;
}

LoadResult LoadProgram(const fs::FilePtr& file, memory::AddressSpace& mem, VAddr base, const SystemComponents& sys) {
    const FileType type = IdentifyFile(*file);
    LOG_INFO("Loader", "loading '%s' as %s", file->Name().c_str(), FileTypeName(type));
    switch (type) {
    case FileType::Nro: return LoadNro(*file, mem, base);
    case FileType::Nso: return LoadNso(*file, mem, base);
    case FileType::Nca:
    case FileType::Nsp:
    case FileType::Xci: {
        if (!HaveComponents(sys)) return Fail(LoadStatus::MissingSystemComponents, MissingDetail(sys), type);
        if (type == FileType::Nca) return LoadProgramNca(file, *sys.keys, mem, base, type);
        std::string err;
        std::shared_ptr<fs::PartitionFs> container =
            type == FileType::Nsp ? fs::PartitionFs::Parse(file, 0, &err) : XciSecurePartition(file, &err);
        if (!container) return Fail(LoadStatus::Corrupt, err, type);
        u64 pid = 0;
        auto prog = FindProgramNca(*container, *sys.keys, &pid);
        if (!prog) return Fail(LoadStatus::Corrupt, "no Program NCA found (wrong keys?)", type);
        return LoadProgramNca(prog, *sys.keys, mem, base, type);
    }
    default:
        return Fail(LoadStatus::UnknownFormat, "unrecognized file format", type);
    }
}

}  // namespace zp::loader
