#include "cpu/translation_cache.h"

#include "memory/address_space.h"

namespace zp::cpu {

std::shared_ptr<Block> TranslationCache::Lookup(VAddr pc) {
    std::lock_guard lk(mutex_);
    auto it = blocks_.find(pc);
    if (it == blocks_.end()) {
        ++stats_.misses;
        return nullptr;
    }
    ++stats_.hits;
    return it->second;
}

void TranslationCache::Insert(std::shared_ptr<Block> block) {
    std::lock_guard lk(mutex_);
    stats_.translated_instructions += block->insts.size();
    for (VAddr p = block->start & ~memory::kPageMask; p < block->end; p += memory::kPageSize)
        page_index_[p].push_back(block->start);
    blocks_[block->start] = std::move(block);
    stats_.blocks = blocks_.size();
}

void TranslationCache::InvalidateRange(VAddr addr, u64 size) {
    std::lock_guard lk(mutex_);
    if (size == ~0ULL) {
        blocks_.clear();
        page_index_.clear();
        ++stats_.invalidations;
        stats_.blocks = 0;
        return;
    }
    const VAddr end = addr + size;
    for (VAddr p = addr & ~memory::kPageMask; p < end; p += memory::kPageSize) {
        auto it = page_index_.find(p);
        if (it == page_index_.end()) continue;
        for (VAddr start : it->second) {
            auto b = blocks_.find(start);
            if (b != blocks_.end() && b->second->start < end && b->second->end > addr) {
                blocks_.erase(b);
                ++stats_.invalidations;
            }
        }
        page_index_.erase(it);
    }
    stats_.blocks = blocks_.size();
}

void TranslationCache::Clear() { InvalidateRange(0, ~0ULL); }

CacheStats TranslationCache::Stats() const {
    std::lock_guard lk(mutex_);
    return stats_;
}

}  // namespace zp::cpu
