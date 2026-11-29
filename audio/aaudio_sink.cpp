#include "audio/aaudio_sink.h"

#include <thread>

#include "common/log.h"

namespace zp::audio {

aaudio_data_callback_result_t AAudioSink::DataCallback(AAudioStream*, void* user, void* data, int32_t frames) {
    auto* self = static_cast<AAudioSink*>(user);
    self->mixer_->Mix(static_cast<s16*>(data), static_cast<size_t>(frames));
    return AAUDIO_CALLBACK_RESULT_CONTINUE;
}

void AAudioSink::ErrorCallback(AAudioStream*, void* user, aaudio_result_t error) {
    auto* self = static_cast<AAudioSink*>(user);
    LOG_WARN("Audio", "AAudio error %d (%s), reopening stream", error, AAudio_convertResultToText(error));
    if (error != AAUDIO_ERROR_DISCONNECTED || self->restarting_.exchange(true)) return;
    // Must not reopen from the callback thread.
    std::thread([self] {
        std::lock_guard lk(self->mutex_);
        if (self->stream_) {
            AAudioStream_close(self->stream_);
            self->stream_ = nullptr;
            self->Open();
        }
        self->restarting_ = false;
    }).detach();
}

bool AAudioSink::Open() {
    AAudioStreamBuilder* b = nullptr;
    if (AAudio_createStreamBuilder(&b) != AAUDIO_OK) return false;
    AAudioStreamBuilder_setDirection(b, AAUDIO_DIRECTION_OUTPUT);
    AAudioStreamBuilder_setPerformanceMode(b, AAUDIO_PERFORMANCE_MODE_LOW_LATENCY);
    AAudioStreamBuilder_setSharingMode(b, AAUDIO_SHARING_MODE_EXCLUSIVE);
    AAudioStreamBuilder_setFormat(b, AAUDIO_FORMAT_PCM_I16);
    AAudioStreamBuilder_setChannelCount(b, kChannels);
    AAudioStreamBuilder_setSampleRate(b, kSampleRate);
    AAudioStreamBuilder_setDataCallback(b, &AAudioSink::DataCallback, this);
    AAudioStreamBuilder_setErrorCallback(b, &AAudioSink::ErrorCallback, this);
    aaudio_result_t r = AAudioStreamBuilder_openStream(b, &stream_);
    if (r != AAUDIO_OK) {
        AAudioStreamBuilder_setSharingMode(b, AAUDIO_SHARING_MODE_SHARED);
        r = AAudioStreamBuilder_openStream(b, &stream_);
    }
    AAudioStreamBuilder_delete(b);
    if (r != AAUDIO_OK) {
        LOG_ERROR("Audio", "AAudio open failed: %s", AAudio_convertResultToText(r));
        stream_ = nullptr;
        return false;
    }
    exclusive_ = AAudioStream_getSharingMode(stream_) == AAUDIO_SHARING_MODE_EXCLUSIVE;
    // Two bursts of buffering: the usual low-latency sweet spot.
    AAudioStream_setBufferSizeInFrames(stream_, AAudioStream_getFramesPerBurst(stream_) * 2);
    if (AAudioStream_requestStart(stream_) != AAUDIO_OK) {
        AAudioStream_close(stream_);
        stream_ = nullptr;
        return false;
    }
    LOG_INFO("Audio", "AAudio started: %d Hz, burst %d, %s", AAudioStream_getSampleRate(stream_),
             AAudioStream_getFramesPerBurst(stream_), exclusive_ ? "exclusive" : "shared");
    return true;
}

bool AAudioSink::Start(Mixer* mixer) {
    std::lock_guard lk(mutex_);
    if (stream_) return true;
    mixer_ = mixer;
    return Open();
}

void AAudioSink::Stop() {
    std::lock_guard lk(mutex_);
    if (!stream_) return;
    AAudioStream_requestStop(stream_);
    AAudioStream_close(stream_);
    stream_ = nullptr;
}

double AAudioSink::LatencyMs() const {
    if (!stream_) return 0;
    return AAudioStream_getBufferSizeInFrames(stream_) * 1000.0 / kSampleRate;
}

}  // namespace zp::audio
