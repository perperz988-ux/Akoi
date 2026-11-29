#include "memory/address_space.h"

#include <cstdlib>
#if !defined(_WIN32)
#include <sys/mman.h>
#endif

#include "common/log.h"

namespace zp::memory {

namespace {
// Anonymous mappings give lazily-committed zero pages, so large guest heaps
// only consume host RAM once touched.
u8* AllocPages(u64 size) {
    void* p = mmap(nullptr, size, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    return p == MAP_FAILED ? nullptr : static_cast<u8*>(p);
}
void FreePages(u8* p, u64 size) { munmap(p, size); }
bool Aligned(u64 v) { return (v & kPageMask) == 0; }
}  // namespace

AddressSpace::AddressSpace() : l1_(1u << kL1Bits) {}

AddressSpace::~AddressSpace() {
    for (auto& [base, blk] : owned_blocks_) FreePages(blk.data, blk.size);
}

AddressSpace::Entry* AddressSpace::EntryRef(VAddr addr, bool create) {
    if (addr >= kAddressSpaceSize) return nullptr;
    const u64 page = addr >> kPageBits;
    auto& l2 = l1_[page >> kL2Bits];
    if (!l2) {
        if (!create) return nullptr;
        l2 = std::make_unique<L2Table>();
        l2->fill(0);
    }
    return &(*l2)[page & ((1u << kL2Bits) - 1)];
}

bool AddressSpace::RangeFree(VAddr base, u64 size) const {
    for (u64 off = 0; off < size; off += kPageSize)
        if (GetEntry(base + off)) return false;
    return true;
}

bool AddressSpace::Map(VAddr base, u64 size, u32 perm, MemState state) {
    if (!Aligned(base) || !Aligned(size) || size == 0 || base + size > kAddressSpaceSize) return false;
    u8* mem = AllocPages(size);
    if (!mem) {
        LOG_ERROR("Memory", "host allocation of 0x%llx bytes failed", (unsigned long long)size);
        return false;
    }
    if (!MapHost(base, size, mem, perm, state)) {
        FreePages(mem, size);
        return false;
    }
    std::unique_lock lk(map_mutex_);
    owned_blocks_[base] = {mem, size};
    return true;
}

bool AddressSpace::MapHost(VAddr base, u64 size, u8* host, u32 perm, MemState state) {
    if (!Aligned(base) || !Aligned(size) || size == 0 || base + size > kAddressSpaceSize) return false;
    if ((reinterpret_cast<uintptr_t>(host) & kPageMask) != 0) return false;
    std::unique_lock lk(map_mutex_);
    if (!RangeFree(base, size)) {
        LOG_ERROR("Memory", "Map 0x%llx+0x%llx overlaps an existing mapping", (unsigned long long)base,
                  (unsigned long long)size);
        return false;
    }
    for (u64 off = 0; off < size; off += kPageSize)
        *EntryRef(base + off, true) = reinterpret_cast<Entry>(host + off) | (perm & 7);
    regions_[base] = Region{base, size, perm, state};
    mapped_bytes_ += size;
    return true;
}

bool AddressSpace::Alias(VAddr dst, VAddr src, u64 size, u32 perm, MemState state) {
    if (!Aligned(dst) || !Aligned(src) || !Aligned(size) || size == 0) return false;
    std::unique_lock lk(map_mutex_);
    if (!RangeFree(dst, size)) return false;
    for (u64 off = 0; off < size; off += kPageSize)
        if (!GetEntry(src + off)) return false;
    for (u64 off = 0; off < size; off += kPageSize) {
        const Entry s = GetEntry(src + off) & ~Entry(kEntryFlagMask);
        *EntryRef(dst + off, true) = s | (perm & 7);
    }
    regions_[dst] = Region{dst, size, perm, state};
    mapped_bytes_ += size;
    return true;
}

bool AddressSpace::Unmap(VAddr base, u64 size) {
    if (!Aligned(base) || !Aligned(size)) return false;
    std::unique_lock lk(map_mutex_);
    for (u64 off = 0; off < size; off += kPageSize)
        if (Entry* e = EntryRef(base + off, false); e && *e) {
            *e = 0;
            mapped_bytes_ -= kPageSize;
        }
    // Trim/split regions overlapping the range.
    const VAddr end = base + size;
    for (auto it = regions_.begin(); it != regions_.end();) {
        Region r = it->second;
        const VAddr rend = r.base + r.size;
        if (rend <= base || r.base >= end) { ++it; continue; }
        it = regions_.erase(it);
        if (r.base < base) regions_[r.base] = Region{r.base, base - r.base, r.perm, r.state};
        if (rend > end) regions_[end] = Region{end, rend - end, r.perm, r.state};
    }
    // Release owned blocks fully contained in the range.
    for (auto it = owned_blocks_.begin(); it != owned_blocks_.end();) {
        if (it->first >= base && it->first + it->second.size <= end) {
            FreePages(it->second.data, it->second.size);
            it = owned_blocks_.erase(it);
        } else {
            ++it;
        }
    }
    return true;
}

bool AddressSpace::Protect(VAddr base, u64 size, u32 perm) {
    if (!Aligned(base) || !Aligned(size)) return false;
    std::unique_lock lk(map_mutex_);
    for (u64 off = 0; off < size; off += kPageSize) {
        Entry* e = EntryRef(base + off, false);
        if (!e || !*e) return false;
        *e = (*e & ~Entry(7)) | (perm & 7);
    }
    const VAddr end = base + size;
    std::vector<Region> pieces;
    for (auto it = regions_.begin(); it != regions_.end();) {
        Region r = it->second;
        const VAddr rend = r.base + r.size;
        if (rend <= base || r.base >= end) { ++it; continue; }
        it = regions_.erase(it);
        if (r.base < base) pieces.push_back({r.base, base - r.base, r.perm, r.state});
        const VAddr s = std::max(r.base, base), e2 = std::min(rend, end);
        pieces.push_back({s, e2 - s, perm, r.state});
        if (rend > end) pieces.push_back({end, rend - end, r.perm, r.state});
    }
    for (auto& p : pieces) regions_[p.base] = p;
    return true;
}

Region AddressSpace::Query(VAddr addr) const {
    std::shared_lock lk(map_mutex_);
    auto it = regions_.upper_bound(addr);
    VAddr free_end = (it == regions_.end()) ? kAddressSpaceSize : it->first;
    if (it != regions_.begin()) {
        auto prev = std::prev(it);
        if (addr < prev->second.base + prev->second.size) return prev->second;
        VAddr free_base = prev->second.base + prev->second.size;
        return Region{free_base, free_end - free_base, PermNone, MemState::Free};
    }
    return Region{0, free_end, PermNone, MemState::Free};
}

std::vector<Region> AddressSpace::Regions() const {
    std::shared_lock lk(map_mutex_);
    std::vector<Region> out;
    for (auto& [b, r] : regions_) out.push_back(r);
    return out;
}

bool AddressSpace::IsMapped(VAddr addr) const { return GetEntry(addr) != 0; }

u8* AddressSpace::HostPointer(VAddr addr) const {
    const Entry e = GetEntry(addr);
    if (!e) return nullptr;
    return reinterpret_cast<u8*>(e & ~Entry(kEntryFlagMask)) + (addr & kPageMask);
}

template <typename T>
bool AddressSpace::SlowRead(VAddr addr, T& out, Fault* fault, bool exec) const {
    u8 tmp[sizeof(T)];
    const u32 need = exec ? PermExec : PermRead;
    for (size_t i = 0; i < sizeof(T); ++i) {
        const Entry e = GetEntry(addr + i);
        if (!(e & need)) {
            if (fault) *fault = Fault{e ? FaultKind::Permission : FaultKind::Unmapped, addr + i, false};
            return false;
        }
        tmp[i] = *(reinterpret_cast<const u8*>(e & ~Entry(kEntryFlagMask)) + ((addr + i) & kPageMask));
    }
    std::memcpy(&out, tmp, sizeof(T));
    return true;
}

template <typename T>
bool AddressSpace::SlowWrite(VAddr addr, T value, Fault* fault) {
    u8 tmp[sizeof(T)];
    std::memcpy(tmp, &value, sizeof(T));
    // Validate all bytes first so a faulting store has no partial effect.
    for (size_t i = 0; i < sizeof(T); ++i) {
        const Entry e = GetEntry(addr + i);
        if (!(e & PermWrite)) {
            if (fault) *fault = Fault{e ? FaultKind::Permission : FaultKind::Unmapped, addr + i, true};
            return false;
        }
    }
    for (size_t i = 0; i < sizeof(T); ++i) {
        const Entry e = GetEntry(addr + i);
        if (e & kFlagCodeWatch) OnCodeWrite(addr + i);
        const Entry e2 = GetEntry(addr + i);
        *(reinterpret_cast<u8*>(e2 & ~Entry(kEntryFlagMask)) + ((addr + i) & kPageMask)) = tmp[i];
    }
    return true;
}

void AddressSpace::OnCodeWrite(VAddr addr) {
    const VAddr page = addr & ~kPageMask;
    if (Entry* e = EntryRef(page, false)) *e &= ~Entry(kFlagCodeWatch);
    if (code_write_cb_) code_write_cb_(page);
}

void AddressSpace::WatchCodePage(VAddr addr) {
    if (Entry* e = EntryRef(addr & ~kPageMask, false); e && *e) *e |= kFlagCodeWatch;
}

void AddressSpace::UnwatchAll() {
    for (auto& l2 : l1_)
        if (l2)
            for (auto& e : *l2) e &= ~Entry(kFlagCodeWatch);
}

#define ZP_INST(T)                                                              \
    template bool AddressSpace::SlowRead<T>(VAddr, T&, Fault*, bool) const;     \
    template bool AddressSpace::SlowWrite<T>(VAddr, T, Fault*);
ZP_INST(u8)
ZP_INST(u16)
ZP_INST(u32)
ZP_INST(u64)
ZP_INST(u128)
#undef ZP_INST

bool AddressSpace::ReadBlock(VAddr addr, void* dst, u64 size) const {
    u8* out = static_cast<u8*>(dst);
    while (size) {
        u8* p = HostPointer(addr);
        if (!p) return false;
        const u64 chunk = std::min(size, kPageSize - (addr & kPageMask));
        std::memcpy(out, p, chunk);
        out += chunk; addr += chunk; size -= chunk;
    }
    return true;
}

bool AddressSpace::WriteBlock(VAddr addr, const void* src, u64 size) {
    const u8* in = static_cast<const u8*>(src);
    while (size) {
        u8* p = HostPointer(addr);
        if (!p) return false;
        const u64 chunk = std::min(size, kPageSize - (addr & kPageMask));
        if (GetEntry(addr) & kFlagCodeWatch) OnCodeWrite(addr);
        std::memcpy(p, in, chunk);
        in += chunk; addr += chunk; size -= chunk;
    }
    return true;
}

bool AddressSpace::ZeroBlock(VAddr addr, u64 size) {
    while (size) {
        u8* p = HostPointer(addr);
        if (!p) return false;
        const u64 chunk = std::min(size, kPageSize - (addr & kPageMask));
        std::memset(p, 0, chunk);
        addr += chunk; size -= chunk;
    }
    return true;
}

std::string AddressSpace::ReadCString(VAddr addr, size_t max_len) const {
    std::string s;
    for (size_t i = 0; i < max_len; ++i) {
        const u8* p = HostPointer(addr + i);
        if (!p || *p == 0) break;
        s.push_back(static_cast<char>(*p));
    }
    return s;
}

void AddressSpace::ExclusiveMark(VAddr addr, u64) {
    std::lock_guard lk(monitor_mutex_);
    monitor_valid_ = true;
    monitor_addr_ = addr;
}

bool AddressSpace::ExclusiveCheckAndClear(VAddr addr, u64) {
    std::lock_guard lk(monitor_mutex_);
    const bool ok = monitor_valid_ && monitor_addr_ == addr;
    monitor_valid_ = false;
    return ok;
}

void AddressSpace::ExclusiveClear() {
    std::lock_guard lk(monitor_mutex_);
    monitor_valid_ = false;
}

}  // namespace zp::memory
