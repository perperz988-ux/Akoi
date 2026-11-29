// ZperSwitch - Android AAudio low-latency output (API 26+).
#pragma once
#include <atomic>
#include <mutex>

#include <aaudio/AAudio.h>

#include "audio/audio.h"

namespace zp::audio {

class AAudioSink final : public AudioSink {
public:
    ~AAudioSink() override { Stop(); }
    const char* Name() const override { return "AAudio"; }
    bool Start(Mixer* mixer) override;
    void Stop() override;
    double LatencyMs() const override;
    bool Exclusive() const { return exclusive_; }

private:
    static aaudio_data_callback_result_t DataCallback(AAudioStream*, void* user, void* data, int32_t frames);
    static void ErrorCallback(AAudioStream*, void* user, aaudio_result_t error);
    bool Open();
    std::mutex mutex_;
    AAudioStream* stream_ = nullptr;
    Mixer* mixer_ = nullptr;
    bool exclusive_ = false;
    std::atomic<bool> restarting_{false};
};

}  // namespace zp::audio
