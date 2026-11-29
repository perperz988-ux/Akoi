// ZperSwitch - hand-off of finished guest frames from the emulation thread to
// the presentation (Vulkan) thread. Latest-frame-wins triple buffering.
#pragma once
#include <condition_variable>
#include <mutex>
#include <vector>

#include "common/types.h"

namespace zp::gpu {

struct Frame {
    u32 width = 0;
    u32 height = 0;
    std::vector<u32> pixels;  // RGBA8888, tightly packed
    u64 sequence = 0;
    u64 produced_ns = 0;
};

class FramebufferQueue {
public:
    // Producer: copy a guest framebuffer (stride in pixels).
    void Push(const u32* src, u32 width, u32 height, u32 stride, u64 now_ns);
    // Consumer: returns true and swaps in a new frame if one arrived since the last call.
    bool AcquireLatest(Frame& out);
    // Consumer: block up to timeout for a new frame.
    bool WaitForFrame(Frame& out, u64 timeout_ms);
    void Reset();
    u64 Produced() const { return sequence_; }
    u64 Dropped() const { return dropped_; }

private:
    std::mutex mutex_;
    std::condition_variable cv_;
    Frame pending_;
    bool has_pending_ = false;
    u64 sequence_ = 0;
    u64 dropped_ = 0;
};

// Presentation backend interface (Vulkan on Android, null/capture in tests).
class VideoOutput {
public:
    virtual ~VideoOutput() = default;
    virtual const char* Name() const = 0;
    virtual bool Present(const Frame& frame) = 0;
};

}  // namespace zp::gpu
