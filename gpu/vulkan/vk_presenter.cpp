#include "gpu/vulkan/vk_presenter.h"

#include <algorithm>
#include <cstdio>
#include <fstream>
#include <iterator>

#include <android/native_window.h>
#include <vulkan/vulkan_android.h>

#include "common/log.h"

namespace zp::gpu::vk {

namespace {
#define VK_TRY(expr, msg)                                   \
    do {                                                    \
        VkResult _r = (expr);                               \
        if (_r != VK_SUCCESS) {                             \
            if (error) *error = std::string(msg) + " (VkResult " + std::to_string(_r) + ")"; \
            LOG_ERROR("Vulkan", "%s failed: %d", msg, _r);  \
            return false;                                   \
        }                                                   \
    } while (0)

void Barrier(VkCommandBuffer cmd, VkImage img, VkImageLayout from, VkImageLayout to, VkAccessFlags src_access,
             VkAccessFlags dst_access, VkPipelineStageFlags src, VkPipelineStageFlags dst) {
    VkImageMemoryBarrier b{VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER};
    b.srcAccessMask = src_access;
    b.dstAccessMask = dst_access;
    b.oldLayout = from;
    b.newLayout = to;
    b.srcQueueFamilyIndex = b.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    b.image = img;
    b.subresourceRange = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1};
    vkCmdPipelineBarrier(cmd, src, dst, 0, 0, nullptr, 0, nullptr, 1, &b);
}
}  // namespace

bool VkPresenter::Init(ANativeWindow* window, const PresenterOptions& opt, std::string* error) {
    opt_ = opt;
    window_ = window;
    VkApplicationInfo app{VK_STRUCTURE_TYPE_APPLICATION_INFO};
    app.pApplicationName = "ZperSwitch";
    app.applicationVersion = 1;
    app.pEngineName = "ZperSwitch";
    app.apiVersion = VK_API_VERSION_1_1;
    const char* inst_ext[] = {VK_KHR_SURFACE_EXTENSION_NAME, VK_KHR_ANDROID_SURFACE_EXTENSION_NAME};
    std::vector<const char*> layers;
    if (opt.validation) {
        u32 n = 0;
        vkEnumerateInstanceLayerProperties(&n, nullptr);
        std::vector<VkLayerProperties> props(n);
        vkEnumerateInstanceLayerProperties(&n, props.data());
        for (auto& p : props)
            if (std::string(p.layerName) == "VK_LAYER_KHRONOS_validation") layers.push_back("VK_LAYER_KHRONOS_validation");
        if (layers.empty()) LOG_WARN("Vulkan", "validation requested but VK_LAYER_KHRONOS_validation is not installed");
    }
    VkInstanceCreateInfo ici{VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO};
    ici.pApplicationInfo = &app;
    ici.enabledExtensionCount = 2;
    ici.ppEnabledExtensionNames = inst_ext;
    ici.enabledLayerCount = static_cast<u32>(layers.size());
    ici.ppEnabledLayerNames = layers.data();
    VK_TRY(vkCreateInstance(&ici, nullptr, &instance_), "vkCreateInstance");

    VkAndroidSurfaceCreateInfoKHR sci{VK_STRUCTURE_TYPE_ANDROID_SURFACE_CREATE_INFO_KHR};
    sci.window = window;
    VK_TRY(vkCreateAndroidSurfaceKHR(instance_, &sci, nullptr, &surface_), "vkCreateAndroidSurfaceKHR");

    u32 count = 0;
    vkEnumeratePhysicalDevices(instance_, &count, nullptr);
    if (!count) {
        if (error) *error = "no Vulkan physical device";
        return false;
    }
    std::vector<VkPhysicalDevice> devs(count);
    vkEnumeratePhysicalDevices(instance_, &count, devs.data());
    for (VkPhysicalDevice d : devs) {
        u32 qn = 0;
        vkGetPhysicalDeviceQueueFamilyProperties(d, &qn, nullptr);
        std::vector<VkQueueFamilyProperties> qp(qn);
        vkGetPhysicalDeviceQueueFamilyProperties(d, &qn, qp.data());
        for (u32 i = 0; i < qn; ++i) {
            VkBool32 present = VK_FALSE;
            vkGetPhysicalDeviceSurfaceSupportKHR(d, i, surface_, &present);
            if (present && (qp[i].queueFlags & VK_QUEUE_GRAPHICS_BIT)) {
                phys_ = d;
                queue_family_ = i;
                timestamps_ok_ = qp[i].timestampValidBits > 0;
                break;
            }
        }
        if (phys_) break;
    }
    if (!phys_) {
        if (error) *error = "no queue family with graphics + present support";
        return false;
    }
    VkPhysicalDeviceProperties props;
    vkGetPhysicalDeviceProperties(phys_, &props);
    timestamp_period_ = props.limits.timestampPeriod;
    if (props.limits.timestampComputeAndGraphics == VK_FALSE) timestamps_ok_ = false;
    char info[512];
    std::snprintf(info, sizeof info, "%s\nVulkan %u.%u.%u, driver 0x%x, vendor 0x%04x device 0x%04x\nmaxImageDimension2D %u",
                  props.deviceName, VK_VERSION_MAJOR(props.apiVersion), VK_VERSION_MINOR(props.apiVersion),
                  VK_VERSION_PATCH(props.apiVersion), props.driverVersion, props.vendorID, props.deviceID,
                  props.limits.maxImageDimension2D);
    device_info_ = info;

    const float prio = 1.0f;
    VkDeviceQueueCreateInfo qci{VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO};
    qci.queueFamilyIndex = queue_family_;
    qci.queueCount = 1;
    qci.pQueuePriorities = &prio;
    const char* dev_ext[] = {VK_KHR_SWAPCHAIN_EXTENSION_NAME};
    VkDeviceCreateInfo dci{VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO};
    dci.queueCreateInfoCount = 1;
    dci.pQueueCreateInfos = &qci;
    dci.enabledExtensionCount = 1;
    dci.ppEnabledExtensionNames = dev_ext;
    VK_TRY(vkCreateDevice(phys_, &dci, nullptr, &device_), "vkCreateDevice");
    vkGetDeviceQueue(device_, queue_family_, 0, &queue_);

    VkCommandPoolCreateInfo pci{VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO};
    pci.flags = VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT;
    pci.queueFamilyIndex = queue_family_;
    VK_TRY(vkCreateCommandPool(device_, &pci, nullptr, &pool_), "vkCreateCommandPool");
    VkCommandBufferAllocateInfo cai{VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO};
    cai.commandPool = pool_;
    cai.level = VK_COMMAND_BUFFER_LEVEL_PRIMARY;
    cai.commandBufferCount = 1;
    VK_TRY(vkAllocateCommandBuffers(device_, &cai, &cmd_), "vkAllocateCommandBuffers");
    VkFenceCreateInfo fci{VK_STRUCTURE_TYPE_FENCE_CREATE_INFO};
    fci.flags = VK_FENCE_CREATE_SIGNALED_BIT;
    VK_TRY(vkCreateFence(device_, &fci, nullptr, &fence_), "vkCreateFence");
    VkSemaphoreCreateInfo semi{VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO};
    VK_TRY(vkCreateSemaphore(device_, &semi, nullptr, &acquire_sem_), "vkCreateSemaphore");
    VK_TRY(vkCreateSemaphore(device_, &semi, nullptr, &render_sem_), "vkCreateSemaphore");
    if (timestamps_ok_) {
        VkQueryPoolCreateInfo qpi{VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO};
        qpi.queryType = VK_QUERY_TYPE_TIMESTAMP;
        qpi.queryCount = 2;
        if (vkCreateQueryPool(device_, &qpi, nullptr, &queries_) != VK_SUCCESS) timestamps_ok_ = false;
    }
    // Persistent pipeline cache (consumed by the future 3D renderer pipelines).
    std::vector<char> cache_data;
    if (!opt.pipeline_cache_path.empty()) {
        std::ifstream f(opt.pipeline_cache_path, std::ios::binary);
        cache_data.assign(std::istreambuf_iterator<char>(f), {});
    }
    VkPipelineCacheCreateInfo pcci{VK_STRUCTURE_TYPE_PIPELINE_CACHE_CREATE_INFO};
    pcci.initialDataSize = cache_data.size();
    pcci.pInitialData = cache_data.empty() ? nullptr : cache_data.data();
    if (vkCreatePipelineCache(device_, &pcci, nullptr, &pipeline_cache_) != VK_SUCCESS) {
        pcci.initialDataSize = 0;
        pcci.pInitialData = nullptr;
        vkCreatePipelineCache(device_, &pcci, nullptr, &pipeline_cache_);
    }
    if (!CreateSwapchain(error)) return false;
    LOG_INFO("Vulkan", "presenter ready on %s (%ux%u)", props.deviceName, extent_.width, extent_.height);
    return true;
}

bool VkPresenter::CreateSwapchain(std::string* error) {
    VkSurfaceCapabilitiesKHR caps;
    VK_TRY(vkGetPhysicalDeviceSurfaceCapabilitiesKHR(phys_, surface_, &caps), "surface capabilities");
    if (!(caps.supportedUsageFlags & VK_IMAGE_USAGE_TRANSFER_DST_BIT)) {
        if (error) *error = "swapchain images cannot be transfer destinations on this device";
        return false;
    }
    u32 n = 0;
    vkGetPhysicalDeviceSurfaceFormatsKHR(phys_, surface_, &n, nullptr);
    std::vector<VkSurfaceFormatKHR> formats(n);
    vkGetPhysicalDeviceSurfaceFormatsKHR(phys_, surface_, &n, formats.data());
    VkSurfaceFormatKHR fmt = formats.empty() ? VkSurfaceFormatKHR{VK_FORMAT_R8G8B8A8_UNORM, VK_COLOR_SPACE_SRGB_NONLINEAR_KHR} : formats[0];
    for (auto& f : formats)
        if (f.format == VK_FORMAT_R8G8B8A8_UNORM || f.format == VK_FORMAT_B8G8R8A8_UNORM) { fmt = f; break; }
    vkGetPhysicalDeviceSurfacePresentModesKHR(phys_, surface_, &n, nullptr);
    std::vector<VkPresentModeKHR> modes(n);
    vkGetPhysicalDeviceSurfacePresentModesKHR(phys_, surface_, &n, modes.data());
    auto has = [&](VkPresentModeKHR m) { return std::find(modes.begin(), modes.end(), m) != modes.end(); };
    VkPresentModeKHR mode = VK_PRESENT_MODE_FIFO_KHR;
    if (!opt_.vsync) {
        if (opt_.prefer_mailbox && has(VK_PRESENT_MODE_MAILBOX_KHR)) mode = VK_PRESENT_MODE_MAILBOX_KHR;
        else if (has(VK_PRESENT_MODE_IMMEDIATE_KHR)) mode = VK_PRESENT_MODE_IMMEDIATE_KHR;
        else if (has(VK_PRESENT_MODE_MAILBOX_KHR)) mode = VK_PRESENT_MODE_MAILBOX_KHR;
    }
    extent_ = caps.currentExtent;
    if (extent_.width == 0xFFFFFFFF) {
        extent_.width = static_cast<u32>(ANativeWindow_getWidth(window_));
        extent_.height = static_cast<u32>(ANativeWindow_getHeight(window_));
    }
    VkCompositeAlphaFlagBitsKHR alpha = VK_COMPOSITE_ALPHA_OPAQUE_BIT_KHR;
    if (!(caps.supportedCompositeAlpha & alpha)) alpha = VK_COMPOSITE_ALPHA_INHERIT_BIT_KHR;
    VkSwapchainCreateInfoKHR ci{VK_STRUCTURE_TYPE_SWAPCHAIN_CREATE_INFO_KHR};
    ci.surface = surface_;
    ci.minImageCount = std::max(caps.minImageCount, 2u);
    if (caps.maxImageCount) ci.minImageCount = std::min(ci.minImageCount + 1, caps.maxImageCount);
    ci.imageFormat = fmt.format;
    ci.imageColorSpace = fmt.colorSpace;
    ci.imageExtent = extent_;
    ci.imageArrayLayers = 1;
    ci.imageUsage = VK_IMAGE_USAGE_TRANSFER_DST_BIT | VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT;
    ci.imageSharingMode = VK_SHARING_MODE_EXCLUSIVE;
    ci.preTransform = (caps.supportedTransforms & VK_SURFACE_TRANSFORM_IDENTITY_BIT_KHR) ? VK_SURFACE_TRANSFORM_IDENTITY_BIT_KHR
                                                                                         : caps.currentTransform;
    ci.compositeAlpha = alpha;
    ci.presentMode = mode;
    ci.clipped = VK_TRUE;
    ci.oldSwapchain = swapchain_;
    VkSwapchainKHR sc;
    VK_TRY(vkCreateSwapchainKHR(device_, &ci, nullptr, &sc), "vkCreateSwapchainKHR");
    if (swapchain_) vkDestroySwapchainKHR(device_, swapchain_, nullptr);
    swapchain_ = sc;
    swap_format_ = fmt.format;
    vkGetSwapchainImagesKHR(device_, swapchain_, &n, nullptr);
    swap_images_.resize(n);
    vkGetSwapchainImagesKHR(device_, swapchain_, &n, swap_images_.data());
    need_recreate_ = false;
    return true;
}

void VkPresenter::DestroySwapchain() {
    if (swapchain_) vkDestroySwapchainKHR(device_, swapchain_, nullptr);
    swapchain_ = VK_NULL_HANDLE;
    swap_images_.clear();
}

u32 VkPresenter::FindMemory(u32 bits, VkMemoryPropertyFlags flags) const {
    VkPhysicalDeviceMemoryProperties mp;
    vkGetPhysicalDeviceMemoryProperties(phys_, &mp);
    for (u32 i = 0; i < mp.memoryTypeCount; ++i)
        if ((bits & (1u << i)) && (mp.memoryTypes[i].propertyFlags & flags) == flags) return i;
    return ~0u;
}

void VkPresenter::DestroyUpload() {
    if (!device_) return;
    if (staging_ptr_) vkUnmapMemory(device_, staging_mem_);
    if (staging_) vkDestroyBuffer(device_, staging_, nullptr);
    if (staging_mem_) vkFreeMemory(device_, staging_mem_, nullptr);
    if (upload_) vkDestroyImage(device_, upload_, nullptr);
    if (upload_mem_) vkFreeMemory(device_, upload_mem_, nullptr);
    staging_ = VK_NULL_HANDLE;
    staging_mem_ = upload_mem_ = VK_NULL_HANDLE;
    upload_ = VK_NULL_HANDLE;
    staging_ptr_ = nullptr;
    upload_w_ = upload_h_ = 0;
}

bool VkPresenter::EnsureUpload(u32 w, u32 h) {
    if (w == upload_w_ && h == upload_h_ && upload_) return true;
    vkDeviceWaitIdle(device_);
    DestroyUpload();
    const VkDeviceSize size = static_cast<VkDeviceSize>(w) * h * 4;
    VkBufferCreateInfo bci{VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO};
    bci.size = size;
    bci.usage = VK_BUFFER_USAGE_TRANSFER_SRC_BIT;
    if (vkCreateBuffer(device_, &bci, nullptr, &staging_) != VK_SUCCESS) return false;
    VkMemoryRequirements req;
    vkGetBufferMemoryRequirements(device_, staging_, &req);
    VkMemoryAllocateInfo mai{VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO};
    mai.allocationSize = req.size;
    mai.memoryTypeIndex = FindMemory(req.memoryTypeBits, VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT);
    if (mai.memoryTypeIndex == ~0u || vkAllocateMemory(device_, &mai, nullptr, &staging_mem_) != VK_SUCCESS) return false;
    vkBindBufferMemory(device_, staging_, staging_mem_, 0);
    vkMapMemory(device_, staging_mem_, 0, size, 0, &staging_ptr_);

    VkImageCreateInfo ici{VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO};
    ici.imageType = VK_IMAGE_TYPE_2D;
    ici.format = VK_FORMAT_R8G8B8A8_UNORM;
    ici.extent = {w, h, 1};
    ici.mipLevels = 1;
    ici.arrayLayers = 1;
    ici.samples = VK_SAMPLE_COUNT_1_BIT;
    ici.tiling = VK_IMAGE_TILING_OPTIMAL;
    ici.usage = VK_IMAGE_USAGE_TRANSFER_DST_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT;
    ici.initialLayout = VK_IMAGE_LAYOUT_UNDEFINED;
    if (vkCreateImage(device_, &ici, nullptr, &upload_) != VK_SUCCESS) return false;
    vkGetImageMemoryRequirements(device_, upload_, &req);
    mai.allocationSize = req.size;
    mai.memoryTypeIndex = FindMemory(req.memoryTypeBits, VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT);
    if (mai.memoryTypeIndex == ~0u || vkAllocateMemory(device_, &mai, nullptr, &upload_mem_) != VK_SUCCESS) return false;
    vkBindImageMemory(device_, upload_, upload_mem_, 0);
    upload_w_ = w;
    upload_h_ = h;
    return true;
}

void VkPresenter::SetOptions(const PresenterOptions& opt) {
    const bool swap_change = opt.vsync != opt_.vsync || opt.prefer_mailbox != opt_.prefer_mailbox;
    opt_ = opt;
    if (swap_change) need_recreate_ = true;
}

bool VkPresenter::Present(const Frame& frame) {
    if (!device_ || frame.width == 0 || frame.height == 0) return false;
    vkWaitForFences(device_, 1, &fence_, VK_TRUE, UINT64_MAX);
    if (timestamps_ok_ && pending_queries_) {
        u64 ts[2] = {};
        if (vkGetQueryPoolResults(device_, queries_, 0, 2, sizeof ts, ts, 8, VK_QUERY_RESULT_64_BIT) == VK_SUCCESS)
            last_gpu_ms_ = static_cast<double>(ts[1] - ts[0]) * timestamp_period_ / 1e6;
        pending_queries_ = false;
    }
    if (need_recreate_) {
        vkDeviceWaitIdle(device_);
        std::string err;
        if (!CreateSwapchain(&err)) return false;
    }
    u32 index = 0;
    VkResult r = vkAcquireNextImageKHR(device_, swapchain_, UINT64_MAX, acquire_sem_, VK_NULL_HANDLE, &index);
    if (r == VK_ERROR_OUT_OF_DATE_KHR) {
        need_recreate_ = true;
        return false;
    }
    if (r != VK_SUCCESS && r != VK_SUBOPTIMAL_KHR) return false;
    if (!EnsureUpload(frame.width, frame.height)) return false;
    std::memcpy(staging_ptr_, frame.pixels.data(), frame.pixels.size() * 4);
    vkResetFences(device_, 1, &fence_);

    VkCommandBufferBeginInfo bi{VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO};
    bi.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
    vkResetCommandBuffer(cmd_, 0);
    vkBeginCommandBuffer(cmd_, &bi);
    if (timestamps_ok_) {
        vkCmdResetQueryPool(cmd_, queries_, 0, 2);
        vkCmdWriteTimestamp(cmd_, VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, queries_, 0);
    }
    Barrier(cmd_, upload_, VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 0, VK_ACCESS_TRANSFER_WRITE_BIT,
            VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
    VkBufferImageCopy copy{};
    copy.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1};
    copy.imageExtent = {frame.width, frame.height, 1};
    vkCmdCopyBufferToImage(cmd_, staging_, upload_, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &copy);
    Barrier(cmd_, upload_, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
            VK_ACCESS_TRANSFER_WRITE_BIT, VK_ACCESS_TRANSFER_READ_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT,
            VK_PIPELINE_STAGE_TRANSFER_BIT);
    VkImage dst = swap_images_[index];
    Barrier(cmd_, dst, VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 0, VK_ACCESS_TRANSFER_WRITE_BIT,
            VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
    VkClearColorValue black{};
    black.float32[3] = 1.0f;
    VkImageSubresourceRange range{VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1};
    vkCmdClearColorImage(cmd_, dst, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, &black, 1, &range);
    // Aspect-preserving fit, optionally capped by the scale option.
    const double sx = static_cast<double>(extent_.width) / frame.width, sy = static_cast<double>(extent_.height) / frame.height;
    double s = std::min(sx, sy);
    if (opt_.scale > 0 && opt_.scale < 1.0f) s *= opt_.scale;
    const s32 w = static_cast<s32>(frame.width * s), h = static_cast<s32>(frame.height * s);
    const s32 x0 = (static_cast<s32>(extent_.width) - w) / 2, y0 = (static_cast<s32>(extent_.height) - h) / 2;
    VkImageBlit blit{};
    blit.srcSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1};
    blit.srcOffsets[1] = {static_cast<s32>(frame.width), static_cast<s32>(frame.height), 1};
    blit.dstSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1};
    blit.dstOffsets[0] = {x0, y0, 0};
    blit.dstOffsets[1] = {x0 + w, y0 + h, 1};
    vkCmdBlitImage(cmd_, upload_, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, dst, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &blit,
                   opt_.linear_filter ? VK_FILTER_LINEAR : VK_FILTER_NEAREST);
    Barrier(cmd_, dst, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, VK_IMAGE_LAYOUT_PRESENT_SRC_KHR, VK_ACCESS_TRANSFER_WRITE_BIT, 0,
            VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT);
    if (timestamps_ok_) vkCmdWriteTimestamp(cmd_, VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT, queries_, 1);
    vkEndCommandBuffer(cmd_);

    const VkPipelineStageFlags wait_stage = VK_PIPELINE_STAGE_TRANSFER_BIT;
    VkSubmitInfo si{VK_STRUCTURE_TYPE_SUBMIT_INFO};
    si.waitSemaphoreCount = 1;
    si.pWaitSemaphores = &acquire_sem_;
    si.pWaitDstStageMask = &wait_stage;
    si.commandBufferCount = 1;
    si.pCommandBuffers = &cmd_;
    si.signalSemaphoreCount = 1;
    si.pSignalSemaphores = &render_sem_;
    if (vkQueueSubmit(queue_, 1, &si, fence_) != VK_SUCCESS) return false;
    pending_queries_ = timestamps_ok_;
    VkPresentInfoKHR pi{VK_STRUCTURE_TYPE_PRESENT_INFO_KHR};
    pi.waitSemaphoreCount = 1;
    pi.pWaitSemaphores = &render_sem_;
    pi.swapchainCount = 1;
    pi.pSwapchains = &swapchain_;
    pi.pImageIndices = &index;
    r = vkQueuePresentKHR(queue_, &pi);
    if (r == VK_ERROR_OUT_OF_DATE_KHR || r == VK_SUBOPTIMAL_KHR) need_recreate_ = true;
    return r == VK_SUCCESS || r == VK_SUBOPTIMAL_KHR;
}

void VkPresenter::Shutdown() {
    if (device_) {
        vkDeviceWaitIdle(device_);
        if (pipeline_cache_) {
            size_t size = 0;
            if (!opt_.pipeline_cache_path.empty() && vkGetPipelineCacheData(device_, pipeline_cache_, &size, nullptr) == VK_SUCCESS && size) {
                std::vector<char> data(size);
                vkGetPipelineCacheData(device_, pipeline_cache_, &size, data.data());
                std::ofstream(opt_.pipeline_cache_path, std::ios::binary | std::ios::trunc).write(data.data(), static_cast<std::streamsize>(size));
            }
            vkDestroyPipelineCache(device_, pipeline_cache_, nullptr);
        }
        DestroyUpload();
        DestroySwapchain();
        if (queries_) vkDestroyQueryPool(device_, queries_, nullptr);
        if (acquire_sem_) vkDestroySemaphore(device_, acquire_sem_, nullptr);
        if (render_sem_) vkDestroySemaphore(device_, render_sem_, nullptr);
        if (fence_) vkDestroyFence(device_, fence_, nullptr);
        if (pool_) vkDestroyCommandPool(device_, pool_, nullptr);
        vkDestroyDevice(device_, nullptr);
    }
    if (surface_) vkDestroySurfaceKHR(instance_, surface_, nullptr);
    if (instance_) vkDestroyInstance(instance_, nullptr);
    device_ = VK_NULL_HANDLE;
    surface_ = VK_NULL_HANDLE;
    instance_ = VK_NULL_HANDLE;
    pipeline_cache_ = VK_NULL_HANDLE;
    queries_ = VK_NULL_HANDLE;
    acquire_sem_ = render_sem_ = VK_NULL_HANDLE;
    fence_ = VK_NULL_HANDLE;
    pool_ = VK_NULL_HANDLE;
    cmd_ = VK_NULL_HANDLE;
    phys_ = VK_NULL_HANDLE;
}

}  // namespace zp::gpu::vk
