// ZperSwitch test-device interface ("ZDBG").
//
// These SVC numbers (0x80-0x8F) are outside Horizon's SVC table (max 0x7F)
// and therefore never used by real Switch software. They exist only so that
// ZperSwitch's own synthetic test programs can exercise the GPU presentation
// path, audio output and input before the real HLE services (vi, nvdrv,
// audren, hid) are implemented. Real software uses IPC services instead.
#pragma once
#include "common/types.h"

namespace zp::kernel::zdbg {

enum : u32 {
    PresentFramebuffer = 0x80,  // x0=addr x1=width x2=height x3=stride(pixels), RGBA8888
    GetInput = 0x81,            // x0=addr of InputSnapshot
    SubmitAudio = 0x82,         // x0=addr of s16 stereo frames, x1=frame count -> x0=frames accepted
    ReportTest = 0x83,          // x0=test id, x1=passed, x2=detail
    WaitVSync = 0x84,           // blocks until next presented frame
    SubmitGpuCommands = 0x85,   // x0=addr of u32 command words, x1=word count, x2=target framebuffer addr
};

struct InputSnapshot {
    u64 buttons;
    s32 lx, ly, rx, ry;
    u32 touch_count;
    s32 touch_x, touch_y;
    u32 reserved;
};
static_assert(sizeof(InputSnapshot) == 40);

}  // namespace zp::kernel::zdbg
