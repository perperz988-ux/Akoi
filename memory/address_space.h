// ZperSwitch - guest virtual address space.
//
// A 39-bit guest address space (the size used by 64-bit Horizon applications)
// is described by a two-level page table with 4 KiB pages. Each leaf entry is a
// host pointer to the backing page with permission bits packed into the low
// 12 bits (pages are 4 KiB aligned), giving a branch-light fast path for loads
// and stores from the interpreter / translated code.
#pragma once
#include <array>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <shared_mutex>
#include <vector>

#include "common/types.h"

namespace zp::memory {

constexpr unsigned kPageBits = 12;
constexpr u64 kPageSize = 1ULL << kPageBits;
constexpr u64 kPageMask = kPageSize - 1;
constexpr unsigned kAddressBits = 39;
constexpr u64 kAddressSpaceSize = 1ULL << kAddressBits;

constexpr unsigned kL2Bits = 12;
constexpr unsigned kL1Bits = kAddressBits - kPageBits - kL2Bits;  // 15

enum Perm : u32 {
    PermNone = 0,
    PermRead = 1,
    PermWrite = 2,
    PermExec = 4,
    PermRW = PermRead | PermWrite,
    PermRX = PermRead | PermExec,
    PermRWX = PermRead | PermWrite | PermExec,
};
// Internal entry flag: page contains code held in the translation cache.
constexpr u32 kFlagCodeWatch = 8;
constexpr u32 kEntryFlagMask = 0xFFF;

// Subset of Horizon MemoryState values used by svcQueryMemory.
enum class MemState : u32 {
    Free = 0x00,
    Io = 0x01,
    Static = 0x02,
    Code = 0x03,
    CodeData = 0x04,
    Normal = 0x05,  // heap
    Shared = 0x06,
    Stack = 0x0B,
    ThreadLocal = 0x0C,
};

struct Region {
    VAddr base = 0;
    u64 size = 0;
    u32 perm = PermNone;
    MemState state = MemState::Free;
};

enum class FaultKind { None, Unmapped, Permission };
struct Fault {
    FaultKind kind = FaultKind::None;
    VAddr addr = 0;
    bool write = false;
};

class AddressSpace {
public:
    AddressSpace();
    ~AddressSpace();
    AddressSpace(const AddressSpace&) = delete;
    AddressSpace& operator=(const AddressSpace&) = delete;

    // Allocate zero-filled backing memory and map it. base/size must be page aligned.
    bool Map(VAddr base, u64 size, u32 perm, MemState state);
    // Map caller-owned host memory (must stay alive while mapped, 4 KiB aligned).
    bool MapHost(VAddr base, u64 size, u8* host, u32 perm, MemState state);
    // Map dst to the same backing pages as src (svcMapMemory style alias).
    bool Alias(VAddr dst, VAddr src, u64 size, u32 perm, MemState state);
    bool Unmap(VAddr base, u64 size);
    bool Protect(VAddr base, u64 size, u32 perm);
    // Region containing addr (a Free region spanning the gap if unmapped).
    Region Query(VAddr addr) const;
    std::vector<Region> Regions() const;

    bool IsMapped(VAddr addr) const;
    // Host pointer to the byte at addr, or nullptr (ignores permissions).
    u8* HostPointer(VAddr addr) const;

    // Checked accessors used by the CPU. On failure 'fault' is filled.
    template <typename T>
    bool Read(VAddr addr, T& out, Fault* fault = nullptr, bool exec = false) const;
    template <typename T>
    bool Write(VAddr addr, T value, Fault* fault = nullptr);

    // Bulk helpers for loaders / HLE (no permission checks, fail on unmapped).
    bool ReadBlock(VAddr addr, void* dst, u64 size) const;
    bool WriteBlock(VAddr addr, const void* src, u64 size);
    bool ZeroBlock(VAddr addr, u64 size);
    std::string ReadCString(VAddr addr, size_t max_len = 4096) const;

    // Translation-cache integration: pages marked as watched trigger the
    // callback (with the page base) when guest code writes to them.
    void SetCodeWriteCallback(std::function<void(VAddr)> cb) { code_write_cb_ = std::move(cb); }
    void WatchCodePage(VAddr addr);
    void UnwatchAll();

    // Exclusive monitor (LDXR/STXR). Single global monitor, as on one core.
    void ExclusiveMark(VAddr addr, u64 size);
    bool ExclusiveCheckAndClear(VAddr addr, u64 size);
    void ExclusiveClear();

    u64 MappedBytes() const { return mapped_bytes_; }
    std::shared_mutex& Mutex() const { return map_mutex_; }

private:
    using Entry = uintptr_t;  // host page pointer | flags
    using L2Table = std::array<Entry, 1u << kL2Bits>;

    Entry GetEntry(VAddr addr) const {
        if (addr >= kAddressSpaceSize) return 0;
        const u64 page = addr >> kPageBits;
        const L2Table* l2 = l1_[page >> kL2Bits].get();
        return l2 ? (*l2)[page & ((1u << kL2Bits) - 1)] : 0;
    }
    Entry* EntryRef(VAddr addr, bool create);
    bool RangeFree(VAddr base, u64 size) const;
    void OnCodeWrite(VAddr addr);
    template <typename T>
    bool SlowRead(VAddr addr, T& out, Fault* fault, bool exec) const;
    template <typename T>
    bool SlowWrite(VAddr addr, T value, Fault* fault);

    std::vector<std::unique_ptr<L2Table>> l1_;
    struct Block {
        u8* data;
        u64 size;
    };
    std::map<VAddr, Block> owned_blocks_;
    std::map<VAddr, Region> regions_;
    u64 mapped_bytes_ = 0;
    std::function<void(VAddr)> code_write_cb_;
    mutable std::shared_mutex map_mutex_;

    std::mutex monitor_mutex_;
    bool monitor_valid_ = false;
    VAddr monitor_addr_ = 0;
};

// ---- inline fast paths ----
template <typename T>
inline bool AddressSpace::Read(VAddr addr, T& out, Fault* fault, bool exec) const {
    const Entry e = GetEntry(addr);
    const u32 need = exec ? PermExec : PermRead;
    if ((addr & kPageMask) + sizeof(T) <= kPageSize && (e & need)) [[likely]] {
        std::memcpy(&out, reinterpret_cast<const u8*>(e & ~Entry(kEntryFlagMask)) + (addr & kPageMask),
                    sizeof(T));
        return true;
    }
    return SlowRead(addr, out, fault, exec);
}

template <typename T>
inline bool AddressSpace::Write(VAddr addr, T value, Fault* fault) {
    const Entry e = GetEntry(addr);
    if ((addr & kPageMask) + sizeof(T) <= kPageSize && (e & PermWrite) && !(e & kFlagCodeWatch)) [[likely]] {
        std::memcpy(reinterpret_cast<u8*>(e & ~Entry(kEntryFlagMask)) + (addr & kPageMask), &value,
                    sizeof(T));
        return true;
    }
    return SlowWrite(addr, value, fault);
}

}  // namespace zp::memory
