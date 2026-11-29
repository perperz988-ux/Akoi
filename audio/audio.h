// ZperSwitch - audio: lock-free sample ring, software mixer and sink interface.
//
// Data flow: guest (test device SubmitAudio / future audren HLE) -> stream
// ring -> Mixer (stream + voices, volume, clipping) -> AudioSink callback
// (AAudio low-latency stream on Android).
// STATUS: ring/mixer/sink implemented; the audren/audout IPC services that
// real software uses are NOT implemented yet.
#pragma once
#include <atomic>
#include <memory>
#include <mutex>
#include <vector>

#include "common/types.h"

namespace zp::audio {

constexpr u32 kSampleRate = 48000;
constexpr u32 kChannels = 2;

// Single-producer single-consumer ring of interleaved stereo s16 frames.
class SampleRing {
public:
    explicit SampleRing(size_t capacity_frames = kSampleRate / 4);
    size_t Push(const s16* frames, size_t count);  // returns frames written
    size_t Pop(s16* frames, size_t count);         // returns frames read
    size_t Available() const;
    size_t Capacity() const { return cap_; }
    void Clear();

private:
    std::vector<s16> buf_;
    size_t cap_;
    std::atomic<size_t> head_{0}, tail_{0};
};

struct Voice {
    std::vector<s16> samples;  // stereo interleaved
    double position = 0;
    double rate = 1.0;  // resampling ratio (source frames per output frame)
    float volume = 1.0f;
    bool loop = false;
    bool active = true;
};

struct AudioStats {
    u64 frames_mixed = 0;
    u64 underruns = 0;
    u64 frames_dropped = 0;
    float peak = 0;
};

class Mixer {
public:
    Mixer();
    // Producer side (emulation thread).
    size_t SubmitStream(const s16* frames, size_t count);
    int AddVoice(Voice v);
    void StopVoice(int id);
    void SetMasterVolume(float v) { master_ = v; }
    // Consumer side (audio callback): mix 'count' frames.
    void Mix(s16* out, size_t count);
    AudioStats Stats() const;
    size_t Buffered() const { return stream_.Available(); }

private:
    SampleRing stream_;
    std::mutex voice_mutex_;
    std::vector<Voice> voices_;
    std::atomic<float> master_{1.0f};
    std::vector<s16> scratch_;
    mutable std::mutex stats_mutex_;
    AudioStats stats_;
};

class AudioSink {
public:
    virtual ~AudioSink() = default;
    virtual const char* Name() const = 0;
    virtual bool Start(Mixer* mixer) = 0;
    virtual void Stop() = 0;
    virtual double LatencyMs() const { return 0; }
};

}  // namespace zp::audio
