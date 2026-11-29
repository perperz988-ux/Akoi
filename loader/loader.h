// ZperSwitch - software loader: identifies user-provided files and maps
// executable images into the guest address space.
//
// Supported formats:
//   NRO  - homebrew executable (no keys/firmware needed)            [loads]
//   NSO  - system/application module, LZ4 segments                   [loads]
//   NCA  - content archive (needs user prod.keys)       [header + ExeFS loads]
//   NSP  - PFS0 package of NCAs (needs keys + firmware)  [program NCA ExeFS]
//   XCI  - cartridge image, HFS0 (needs keys + firmware) [program NCA ExeFS]
// RomFS mounting, BKTR (update) layering and delta fragments are NOT yet
// implemented; loaders report that explicitly instead of failing silently.
#pragma once
#include <string>
#include <vector>

#include "filesystem/vfs.h"
#include "loader/keys.h"
#include "memory/address_space.h"

namespace zp::loader {

inline constexpr const char* kMissingComponentsMessage =
    "Required system components are missing. Please provide legally obtained files.";

enum class FileType { Unknown, Nro, Nso, Nca, Nsp, Xci };
const char* FileTypeName(FileType t);

FileType IdentifyFile(const fs::File& file);

enum class LoadStatus {
    Success,
    UnknownFormat,
    Corrupt,
    MissingSystemComponents,  // keys / firmware not provided
    MissingTitleKey,
    Unimplemented,            // understood, but required emulator functionality is missing
    MapFailed,
};
const char* LoadStatusName(LoadStatus s);

struct ProgramMetadata {
    FileType type = FileType::Unknown;
    std::string title;
    std::string publisher;
    std::string version;
    u64 title_id = 0;
    std::vector<u8> icon;  // JPEG bytes (from NRO assets / control data)
    bool needs_keys = false;
    bool needs_firmware = false;
};

struct LoadedModule {
    std::string name;
    VAddr base = 0;
    u64 size = 0;
};

struct LoadResult {
    LoadStatus status = LoadStatus::UnknownFormat;
    std::string message;
    VAddr entry = 0;
    VAddr image_base = 0;
    u64 image_size = 0;
    u64 main_thread_stack_size = 0x100000;
    s32 main_thread_priority = 44;
    std::vector<LoadedModule> modules;
    ProgramMetadata metadata;
    bool ok() const { return status == LoadStatus::Success; }
};

struct SystemComponents {
    const KeyManager* keys = nullptr;
    bool firmware_present = false;
};

// Reads metadata (title, icon, ids) without loading.
ProgramMetadata ProbeMetadata(const fs::FilePtr& file, const SystemComponents& sys);

// Loads the program into 'mem' starting at 'base'.
LoadResult LoadProgram(const fs::FilePtr& file, memory::AddressSpace& mem, VAddr base,
                       const SystemComponents& sys);

// ---- format specific (exposed for tests and tools) ----
LoadResult LoadNro(const fs::File& file, memory::AddressSpace& mem, VAddr base);
LoadResult LoadNso(const fs::File& file, memory::AddressSpace& mem, VAddr base, const std::string& name = "main");
bool ParseNroAssets(const fs::File& file, ProgramMetadata& md);
bool Lz4DecompressBlock(const u8* src, size_t src_size, u8* dst, size_t dst_size);

}  // namespace zp::loader
