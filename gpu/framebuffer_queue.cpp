#include "gpu/framebuffer_queue.h"

#include <chrono>

namespace zp::gpu {

void FramebufferQueue::Push(const u32* src, u32 width, u32 height, u32 stride, u64 now_ns) {
    std::lock_guard lk(mutex_);
    if (has_pending_) ++dropped_;
    pending_.width = width;
    pending_.height = height;
    pending_.pixels.resize(static_cast<size_t>(width) * height);
    for (u32 y = 0; y < height; ++y)
        std::memcpy(pending_.pixels.data() + static_cast<size_t>(y) * width, src + static_cast<size_t>(y) * stride, width * 4);
    pending_.sequence = ++sequence_;
    pending_.produced_ns = now_ns;
    has_pending_ = true;
    cv_.notify_one();
}

bool FramebufferQueue::AcquireLatest(Frame& out) {
    std::lock_guard lk(mutex_);
    if (!has_pending_) return false;
    std::swap(out, pending_);
    has_pending_ = false;
    return true;
}

bool FramebufferQueue::WaitForFrame(Frame& out, u64 timeout_ms) {
    std::unique_lock lk(mutex_);
    if (!cv_.wait_for(lk, std::chrono::milliseconds(timeout_ms), [&] { return has_pending_; })) return false;
    std::swap(out, pending_);
    has_pending_ = false;
    return true;
}

void FramebufferQueue::Reset() {
    std::lock_guard lk(mutex_);
    has_pending_ = false;
    sequence_ = 0;
    dropped_ = 0;
}

}  // namespace zp::gpu
