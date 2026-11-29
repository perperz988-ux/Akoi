#include "audio/audio.h"
#include "input/input.h"
#include "tests/test.h"

using namespace zp;

TEST(Audio, RingWrapAround) {
    audio::SampleRing r(4);
    s16 in[10] = {1, -1, 2, -2, 3, -3, 4, -4, 5, -5};
    EXPECT_EQ(r.Push(in, 5), 4u);  // capacity 4 frames
    s16 out[10] = {};
    EXPECT_EQ(r.Pop(out, 2), 2u);
    EXPECT_EQ(out[2], 2);
    EXPECT_EQ(r.Push(in, 2), 2u);
    EXPECT_EQ(r.Available(), 4u);
    EXPECT_EQ(r.Pop(out, 4), 4u);
    EXPECT_EQ(out[0], 3);
    EXPECT_EQ(out[6], 2);
}

TEST(Audio, MixerStreamVoiceAndClipping) {
    audio::Mixer m;
    std::vector<s16> stream(200, 30000);
    m.SubmitStream(stream.data(), 100);
    audio::Voice v;
    v.samples = std::vector<s16>(20, 10000);
    v.loop = true;
    m.AddVoice(v);
    std::vector<s16> out(2 * 120);
    m.Mix(out.data(), 120);
    EXPECT_EQ(out[0], 32767);     // 30000 + 10000 clipped
    EXPECT_EQ(out[2 * 110], 10000);  // stream exhausted, voice keeps looping
    EXPECT_EQ(m.Stats().underruns, 1u);
}

TEST(Input, MappingAndAxes) {
    input::InputManager im;
    im.OnKey(96, true);  // KEYCODE_BUTTON_A -> Switch B (positional)
    EXPECT_TRUE(im.Snapshot().buttons & (1ULL << input::B));
    im.OnKey(96, false);
    EXPECT_EQ(im.Snapshot().buttons, 0u);
    im.OnAxis(1, -1.0f);  // stick up (Android -Y) -> guest +Y
    EXPECT_EQ(im.Snapshot().axes[1], 32767);
    im.OnAxis(0, 0.05f);  // inside deadzone
    EXPECT_EQ(im.Snapshot().axes[0], 0);
    im.OnAxis(18, 0.9f);  // right trigger
    EXPECT_TRUE(im.Snapshot().buttons & (1ULL << input::ZR));
    im.OnAxis(15, 1.0f);  // hat right
    EXPECT_TRUE(im.Snapshot().buttons & (1ULL << input::DRight));
}

TEST(Input, ProfileRebindAndSerialize) {
    auto p = input::MappingProfile::AndroidDefault();
    p.BindKey(62, input::A);  // space -> A, removes previous A binding
    EXPECT_EQ(p.KeyFor(input::A), 62);
    input::MappingProfile q;
    EXPECT_TRUE(q.Parse(p.Serialize()));
    u32 b = 99;
    EXPECT_TRUE(q.Lookup(62, b) && b == input::A);
    EXPECT_TRUE(!q.Lookup(97, b));
}
