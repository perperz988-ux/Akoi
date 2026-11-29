// ZperSwitch - shader translation architecture.
//
// Pipeline: guest Maxwell SASS binary -> decode (shader program header +
// instruction words) -> ZperSwitch shader IR -> SPIR-V -> VkShaderModule,
// with every translated module stored in a persistent ShaderCache keyed by
// a hash of the guest code + relevant pipeline state.
//
// STATUS: the shader program header (SPH) decoder and the persistent cache
// are implemented. Maxwell instruction decoding to IR and SPIR-V emission
// are NOT implemented yet; Translate() returns an explicit error.
#pragma once
#include <map>
#include <mutex>
#include <optional>
#include <string>
#include <vector>

#include "common/types.h"

namespace zp::gpu::shader {

enum class Stage { Vertex, TessControl, TessEval, Geometry, Fragment, Compute };

struct ProgramHeader {
    u32 sph_type = 0;   // 1 = VTG, 2 = PS
    u32 version = 0;
    u32 shader_type = 0;  // 1 VS-A, 2 VS-B, 3 TCS, 4 TES, 5 GS, 6 PS
    bool does_global_store = false;
    u32 local_memory_size = 0;
    Stage stage = Stage::Vertex;
};

// Decodes the 0x50-byte shader program header that precedes graphics shaders.
std::optional<ProgramHeader> DecodeProgramHeader(const u32* words, size_t count);

u64 HashCode(const void* data, size_t size);

struct TranslationResult {
    bool ok = false;
    std::vector<u32> spirv;
    std::string error;
};

class ShaderTranslator {
public:
    TranslationResult Translate(const u64* code, size_t instruction_count, Stage stage) const;
};

// Persistent key -> blob cache (shader cache / pipeline cache storage).
class ShaderCache {
public:
    explicit ShaderCache(std::string path = {}) : path_(std::move(path)) {}
    void SetPath(std::string p) { path_ = std::move(p); }
    bool Load();
    bool Save() const;
    void Put(u64 key, std::vector<u8> blob);
    std::optional<std::vector<u8>> Get(u64 key) const;
    size_t Size() const;
    void Clear();

private:
    std::string path_;
    mutable std::mutex mutex_;
    std::map<u64, std::vector<u8>> entries_;
};

}  // namespace zp::gpu::shader
