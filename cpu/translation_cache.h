// ZperSwitch - translation cache (dynamic recompilation tier 1).
//
// Guest code is translated per basic block into a pre-decoded instruction
// stream that the block executor runs without re-fetching/re-classifying.
// Blocks are keyed by guest PC; pages holding translated code are write-
// watched by the AddressSpace so self-modifying code / newly loaded modules
// invalidate stale translations. A native host-code backend (tier 2) plugs in
// through NativeBackend and is attached to the same Block objects.
#pragma once
#include <memory>
#include <mutex>
#include <unordered_map>
#include <vector>

#include "cpu/decoder.h"

namespace zp::cpu {

struct Block {
    VAddr start = 0;
    VAddr end = 0;  // exclusive
    std::vector<DecodedInst> insts;
    u64 exec_count = 0;
    void* native_code = nullptr;  // tier-2 host code, when a native backend compiled it
};

struct CacheStats {
    u64 blocks = 0;
    u64 hits = 0;
    u64 misses = 0;
    u64 invalidations = 0;
    u64 translated_instructions = 0;
};

class TranslationCache {
public:
    static constexpr size_t kMaxBlockInstructions = 128;

    std::shared_ptr<Block> Lookup(VAddr pc);
    void Insert(std::shared_ptr<Block> block);
    // Remove every block overlapping [addr, addr+size).
    void InvalidateRange(VAddr addr, u64 size);
    void Clear();
    CacheStats Stats() const;

private:
    mutable std::mutex mutex_;
    std::unordered_map<VAddr, std::shared_ptr<Block>> blocks_;
    // page -> block start addresses, for fast invalidation
    std::unordered_map<VAddr, std::vector<VAddr>> page_index_;
    CacheStats stats_;
};

// Tier-2 interface: compiles a Block to host machine code.
// STATUS: interface only. No native emitter ships yet; CpuCore falls back to
// the block executor when Compile() returns false.
class NativeBackend {
public:
    virtual ~NativeBackend() = default;
    virtual const char* Name() const = 0;
    virtual bool Available() const = 0;
    virtual bool Compile(Block& block) = 0;
};

class NullNativeBackend final : public NativeBackend {
public:
    const char* Name() const override { return "none (not implemented)"; }
    bool Available() const override { return false; }
    bool Compile(Block&) override { return false; }
};

}  // namespace zp::cpu
