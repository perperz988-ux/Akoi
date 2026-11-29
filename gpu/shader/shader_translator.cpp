#include "gpu/shader/shader_translator.h"

#include <cstdio>
#include <fstream>

namespace zp::gpu::shader {

std::optional<ProgramHeader> DecodeProgramHeader(const u32* w, size_t count) {
    if (count < 20) return std::nullopt;
    ProgramHeader h;
    h.sph_type = w[0] & 0x1F;
    h.version = (w[0] >> 5) & 0x1F;
    h.shader_type = (w[0] >> 10) & 0xF;
    h.does_global_store = (w[0] >> 16) & 1;
    h.local_memory_size = (w[1] & 0xFFFFFF);
    if (h.sph_type != 1 && h.sph_type != 2) return std::nullopt;
    switch (h.shader_type) {
    case 1: case 2: h.stage = Stage::Vertex; break;
    case 3: h.stage = Stage::TessControl; break;
    case 4: h.stage = Stage::TessEval; break;
    case 5: h.stage = Stage::Geometry; break;
    case 6: h.stage = Stage::Fragment; break;
    default: return std::nullopt;
    }
    return h;
}

u64 HashCode(const void* data, size_t size) {
    // FNV-1a 64
    u64 h = 0xcbf29ce484222325ULL;
    const u8* p = static_cast<const u8*>(data);
    for (size_t i = 0; i < size; ++i) {
        h ^= p[i];
        h *= 0x100000001b3ULL;
    }
    return h;
}

TranslationResult ShaderTranslator::Translate(const u64*, size_t instruction_count, Stage) const {
    TranslationResult r;
    r.error = "Maxwell shader translation is not implemented yet (" + std::to_string(instruction_count) +
              " instructions not translated)";
    return r;
}

bool ShaderCache::Load() {
    std::lock_guard lk(mutex_);
    std::ifstream f(path_, std::ios::binary);
    if (!f) return false;
    char magic[4];
    u32 version = 0, count = 0;
    f.read(magic, 4);
    f.read(reinterpret_cast<char*>(&version), 4);
    f.read(reinterpret_cast<char*>(&count), 4);
    if (!f || std::memcmp(magic, "ZPSC", 4) != 0 || version != 1) return false;
    entries_.clear();
    for (u32 i = 0; i < count; ++i) {
        u64 key = 0;
        u32 size = 0;
        f.read(reinterpret_cast<char*>(&key), 8);
        f.read(reinterpret_cast<char*>(&size), 4);
        if (!f || size > (64u << 20)) return false;
        std::vector<u8> blob(size);
        f.read(reinterpret_cast<char*>(blob.data()), size);
        if (!f) return false;
        entries_[key] = std::move(blob);
    }
    return true;
}

bool ShaderCache::Save() const {
    std::lock_guard lk(mutex_);
    std::ofstream f(path_, std::ios::binary | std::ios::trunc);
    if (!f) return false;
    const u32 version = 1, count = static_cast<u32>(entries_.size());
    f.write("ZPSC", 4);
    f.write(reinterpret_cast<const char*>(&version), 4);
    f.write(reinterpret_cast<const char*>(&count), 4);
    for (auto& [k, v] : entries_) {
        const u32 size = static_cast<u32>(v.size());
        f.write(reinterpret_cast<const char*>(&k), 8);
        f.write(reinterpret_cast<const char*>(&size), 4);
        f.write(reinterpret_cast<const char*>(v.data()), size);
    }
    return static_cast<bool>(f);
}

void ShaderCache::Put(u64 key, std::vector<u8> blob) {
    std::lock_guard lk(mutex_);
    entries_[key] = std::move(blob);
}

std::optional<std::vector<u8>> ShaderCache::Get(u64 key) const {
    std::lock_guard lk(mutex_);
    auto it = entries_.find(key);
    if (it == entries_.end()) return std::nullopt;
    return it->second;
}

size_t ShaderCache::Size() const {
    std::lock_guard lk(mutex_);
    return entries_.size();
}

void ShaderCache::Clear() {
    std::lock_guard lk(mutex_);
    entries_.clear();
}

}  // namespace zp::gpu::shader
