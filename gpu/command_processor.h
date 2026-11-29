// ZperSwitch - GPU command processing.
//
// Decodes NVIDIA-style pushbuffer command words (the format consumed by the
// Switch's Tegra X1 GPU through GPFIFO): method headers with subchannel,
// method address, count and SEC_OP (incrementing, non-incrementing,
// immediate, increment-once). Methods are dispatched to engines bound per
// subchannel via method 0 (SetObject).
//
// STATUS:
//   * Command header decoding, subchannel binding, register files: implemented.
//   * Maxwell 3D (B197), compute (B1C0), Fermi 2D (902D), DMA (B0B5),
//     inline-to-memory (A140): register state recorded only; draws, copies
//     and dispatches are counted as unimplemented and NOT executed.
//   * ZperSwitch test raster engine (class 0x5A50, not a real NVIDIA class):
//     implemented in software for the synthetic test programs.
#pragma once
#include <array>
#include <functional>
#include <map>
#include <memory>
#include <string>
#include <vector>

#include "common/types.h"

namespace zp::gpu {

enum class SecOp : u32 { Grp0 = 0, IncMethod = 1, Grp2 = 2, NonIncMethod = 3, ImmdData = 4, OneInc = 5, Reserved = 6, EndSeg = 7 };

struct MethodHeader {
    u32 method;
    u32 subchannel;
    u32 count;  // or immediate data for ImmdData
    SecOp op;
};
MethodHeader DecodeHeader(u32 word);
u32 EncodeHeader(SecOp op, u32 subchannel, u32 method, u32 count);

namespace classes {
constexpr u32 kMaxwell3D = 0xB197;
constexpr u32 kMaxwellCompute = 0xB1C0;
constexpr u32 kFermi2D = 0x902D;
constexpr u32 kMaxwellDma = 0xB0B5;
constexpr u32 kInlineToMemory = 0xA140;
constexpr u32 kZpTestRaster = 0x5A50;
}  // namespace classes

// Memory interface for engines that touch guest memory.
struct GpuMemory {
    std::function<bool(VAddr, void*, u64)> read;
    std::function<bool(VAddr, const void*, u64)> write;
};

class Engine {
public:
    explicit Engine(u32 class_id) : class_id_(class_id) { regs_.fill(0); }
    virtual ~Engine() = default;
    u32 ClassId() const { return class_id_; }
    virtual void CallMethod(u32 method, u32 arg, bool last_in_batch);
    u32 Reg(u32 m) const { return m < regs_.size() ? regs_[m] : 0; }
    u64 unimplemented_triggers = 0;

protected:
    u32 class_id_;
    std::array<u32, 0x1000> regs_;
};

// Software rectangle engine used by ZperSwitch's own test programs.
class TestRasterEngine final : public Engine {
public:
    enum Method : u32 {
        FbAddrLo = 0x40, FbAddrHi = 0x41, FbWidth = 0x42, FbHeight = 0x43, FbStride = 0x44,
        Color = 0x48, RectX = 0x49, RectY = 0x4A, RectW = 0x4B, RectH = 0x4C, FillRect = 0x4D, Clear = 0x4E,
    };
    TestRasterEngine(GpuMemory mem) : Engine(classes::kZpTestRaster), mem_(std::move(mem)) {}
    void CallMethod(u32 method, u32 arg, bool last) override;
    u64 pixels_written = 0;

private:
    void Fill(u32 x, u32 y, u32 w, u32 h, u32 color);
    GpuMemory mem_;
};

struct CommandStats {
    u64 words = 0;
    u64 methods = 0;
    u64 binds = 0;
    u64 unimplemented = 0;
    u64 errors = 0;
};

class CommandProcessor {
public:
    explicit CommandProcessor(GpuMemory mem) : mem_(std::move(mem)) {}
    // Process a pushbuffer segment. Returns false on malformed input.
    bool Process(const u32* words, size_t count);
    Engine* Bound(u32 subchannel) const { return subchannel < 8 ? bound_[subchannel] : nullptr; }
    const CommandStats& Stats() const { return stats_; }
    std::string Describe() const;
    // For the test raster engine, the default framebuffer target.
    void SetDefaultTarget(VAddr addr, u32 w, u32 h, u32 stride);

private:
    Engine* GetOrCreate(u32 class_id);
    void Dispatch(u32 subchannel, u32 method, u32 arg, bool last);

    GpuMemory mem_;
    std::map<u32, std::unique_ptr<Engine>> engines_;
    Engine* bound_[8] = {};
    CommandStats stats_;
};

}  // namespace zp::gpu
