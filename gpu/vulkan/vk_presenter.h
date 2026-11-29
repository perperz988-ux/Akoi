// ZperSwitch - Vulkan presentation backend (Android).
// Uploads finished guest frames to a device image and blits them (aspect
// preserving, nearest/linear filtering) into the swapchain. Measures GPU time
// with timestamp queries and keeps a persistent VkPipelineCache for the
// future 3D renderer pipelines.
#pragma once
#include <string>
#include <vector>

#include <vulkan/vulkan.h>

#include "gpu/framebuffer_queue.h"

struct ANativeWindow;

namespace zp::gpu::vk {

struct PresenterOptions {
    bool vsync = true;
    bool prefer_mailbox = false;
    bool linear_filter = true;
    bool validation = false;
    float scale = 1.0f;  // cap on integer-ish upscale of the guest frame (1 = fit to screen)
    std::string pipeline_cache_path;
};

class VkPresenter final : public VideoOutput {
public:
    VkPresenter() = default;
    ~VkPresenter() override { Shutdown(); }
    bool Init(ANativeWindow* window, const PresenterOptions& opt, std::string* error);
    void Shutdown();
    const char* Name() const override { return "Vulkan"; }
    bool Present(const Frame& frame) override;
    void SetOptions(const PresenterOptions& opt);
    double LastGpuMs() const { return last_gpu_ms_; }
    bool GpuTimeValid() const { return timestamps_ok_; }
    std::string DeviceInfo() const { return device_info_; }

private:
    bool CreateSwapchain(std::string* error);
    void DestroySwapchain();
    bool EnsureUpload(u32 w, u32 h);
    void DestroyUpload();
    u32 FindMemory(u32 type_bits, VkMemoryPropertyFlags flags) const;

    PresenterOptions opt_;
    ANativeWindow* window_ = nullptr;
    VkInstance instance_ = VK_NULL_HANDLE;
    VkSurfaceKHR surface_ = VK_NULL_HANDLE;
    VkPhysicalDevice phys_ = VK_NULL_HANDLE;
    VkDevice device_ = VK_NULL_HANDLE;
    VkQueue queue_ = VK_NULL_HANDLE;
    u32 queue_family_ = 0;
    VkSwapchainKHR swapchain_ = VK_NULL_HANDLE;
    VkFormat swap_format_ = VK_FORMAT_UNDEFINED;
    VkExtent2D extent_{};
    std::vector<VkImage> swap_images_;
    VkCommandPool pool_ = VK_NULL_HANDLE;
    VkCommandBuffer cmd_ = VK_NULL_HANDLE;
    VkFence fence_ = VK_NULL_HANDLE;
    VkSemaphore acquire_sem_ = VK_NULL_HANDLE, render_sem_ = VK_NULL_HANDLE;
    VkQueryPool queries_ = VK_NULL_HANDLE;
    VkPipelineCache pipeline_cache_ = VK_NULL_HANDLE;
    bool timestamps_ok_ = false;
    bool pending_queries_ = false;
    float timestamp_period_ = 1.0f;
    double last_gpu_ms_ = 0;

    VkBuffer staging_ = VK_NULL_HANDLE;
    VkDeviceMemory staging_mem_ = VK_NULL_HANDLE;
    void* staging_ptr_ = nullptr;
    VkImage upload_ = VK_NULL_HANDLE;
    VkDeviceMemory upload_mem_ = VK_NULL_HANDLE;
    u32 upload_w_ = 0, upload_h_ = 0;
    bool need_recreate_ = false;
    std::string device_info_;
};

}  // namespace zp::gpu::vk
