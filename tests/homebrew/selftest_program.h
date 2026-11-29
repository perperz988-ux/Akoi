// ZperSwitch - original synthetic self-test program (homebrew NRO built at
// runtime by ZperSwitch's assembler; contains no third-party code).
//
// It verifies CPU instructions (integer, flags, bitfield, division,
// exclusives, FP, recursion), memory (heap, QueryMemory, TLS, loads/stores),
// then enters a frame loop that renders through the CPU and the GPU command
// processor, outputs audio, reacts to input and paces itself on VSync.
#pragma once
#include <vector>

#include "common/types.h"

namespace zp::testprog {

constexpr u32 kSelfTestCount = 13;
constexpr u32 kSelfTestWidth = 320;
constexpr u32 kSelfTestHeight = 180;
constexpr u32 kSelfTestAudioFramesPerVideoFrame = 800;

// max_frames = 0 runs until the user presses Plus+Minus.
std::vector<u8> BuildSelfTestNro(u32 max_frames);
const char* SelfTestName(u32 id);

}  // namespace zp::testprog
