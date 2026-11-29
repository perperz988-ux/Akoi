#include "audio/audio.h"

#include <algorithm>
#include <cmath>

namespace zp::audio {

SampleRing::SampleRing(size_t cap) : buf_((cap + 1) * kChannels), cap_(cap + 1) {}

size_t SampleRing::Available() const {
    const size_t h = head_.load(std::memory_order_acquire), t = tail_.load(std::memory_order_acquire);
    return (h + cap_ - t) % cap_;
}

size_t SampleRing::Push(const s16* frames, size_t count) {
    size_t h = head_.load(std::memory_order_relaxed);
    const size_t t = tail_.load(std::memory_order_acquire);
    const size_t free = cap_ - 1 - (h + cap_ - t) % cap_;
    count = std::min(count, free);
    for (size_t i = 0; i < count; ++i) {
        buf_[h * 2] = frames[i * 2];
        buf_[h * 2 + 1] = frames[i * 2 + 1];
        h = (h + 1) % cap_;
    }
    head_.store(h, std::memory_order_release);
    return count;
}

size_t SampleRing::Pop(s16* frames, size_t count) {
    size_t t = tail_.load(std::memory_order_relaxed);
    const size_t h = head_.load(std::memory_order_acquire);
    count = std::min(count, (h + cap_ - t) % cap_);
    for (size_t i = 0; i < count; ++i) {
        frames[i * 2] = buf_[t * 2];
        frames[i * 2 + 1] = buf_[t * 2 + 1];
        t = (t + 1) % cap_;
    }
    tail_.store(t, std::memory_order_release);
    return count;
}

void SampleRing::Clear() { tail_.store(head_.load()); }

Mixer::Mixer() = default;

size_t Mixer::SubmitStream(const s16* frames, size_t count) {
    const size_t n = stream_.Push(frames, count);
    if (n < count) {
        std::lock_guard lk(stats_mutex_);
        stats_.frames_dropped += count - n;
    }
    return n;
}

int Mixer::AddVoice(Voice v) {
    std::lock_guard lk(voice_mutex_);
    for (size_t i = 0; i < voices_.size(); ++i)
        if (!voices_[i].active) {
            voices_[i] = std::move(v);
            return static_cast<int>(i);
        }
    voices_.push_back(std::move(v));
    return static_cast<int>(voices_.size() - 1);
}

void Mixer::StopVoice(int id) {
    std::lock_guard lk(voice_mutex_);
    if (id >= 0 && static_cast<size_t>(id) < voices_.size()) voices_[id].active = false;
}

void Mixer::Mix(s16* out, size_t count) {
    std::vector<float> acc(count * 2, 0.0f);
    scratch_.resize(count * 2);
    const size_t got = stream_.Pop(scratch_.data(), count);
    for (size_t i = 0; i < got * 2; ++i) acc[i] = scratch_[i];
    {
        std::lock_guard lk(voice_mutex_);
        for (auto& v : voices_) {
            if (!v.active || v.samples.empty()) continue;
            const size_t frames = v.samples.size() / 2;
            for (size_t i = 0; i < count; ++i) {
                size_t i0 = static_cast<size_t>(v.position);
                if (i0 >= frames) {
                    if (!v.loop) { v.active = false; break; }
                    v.position = std::fmod(v.position, static_cast<double>(frames));
                    i0 = static_cast<size_t>(v.position);
                }
                const size_t i1 = (i0 + 1 < frames) ? i0 + 1 : (v.loop ? 0 : i0);
                const float frac = static_cast<float>(v.position - i0);
                for (int c = 0; c < 2; ++c) {
                    const float s = v.samples[i0 * 2 + c] * (1 - frac) + v.samples[i1 * 2 + c] * frac;
                    acc[i * 2 + c] += s * v.volume;
                }
                v.position += v.rate;
            }
        }
    }
    const float m = master_.load();
    float peak = 0;
    for (size_t i = 0; i < count * 2; ++i) {
        const float s = std::clamp(acc[i] * m, -32768.0f, 32767.0f);
        peak = std::max(peak, std::fabs(s) / 32768.0f);
        out[i] = static_cast<s16>(s);
    }
    std::lock_guard lk(stats_mutex_);
    stats_.frames_mixed += count;
    if (got < count) ++stats_.underruns;
    stats_.peak = peak;
}

AudioStats Mixer::Stats() const {
    std::lock_guard lk(stats_mutex_);
    return stats_;
}

}  // namespace zp::audio
