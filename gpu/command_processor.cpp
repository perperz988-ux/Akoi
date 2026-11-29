#include "gpu/command_processor.h"

#include <algorithm>
#include <cstdio>

#include "common/log.h"

namespace zp::gpu {

MethodHeader DecodeHeader(u32 w) {
    return MethodHeader{w & 0x1FFF, (w >> 13) & 7, (w >> 16) & 0x1FFF, static_cast<SecOp>(w >> 29)};
}

u32 EncodeHeader(SecOp op, u32 sub, u32 method, u32 count) {
    return (static_cast<u32>(op) << 29) | ((count & 0x1FFF) << 16) | ((sub & 7) << 13) | (method & 0x1FFF);
}

void Engine::CallMethod(u32 method, u32 arg, bool) {
    if (method < regs_.size()) regs_[method] = arg;
    // Known "trigger" methods (draw/launch/copy) for the real engines. Their
    // semantics are not emulated yet, so count them for the developer UI.
    bool trigger = false;
    switch (class_id_) {
    case classes::kMaxwell3D: trigger = method == 0x585 /*VERTEX_END_GL*/ || method == 0x5F7 /*DRAW_INDEX_BUFFER*/; break;
    case classes::kMaxwellCompute: trigger = method == 0xAF /*LAUNCH*/; break;
    case classes::kFermi2D: trigger = method == 0x237 /*PIXELS_FROM_MEMORY_SRC_Y0_INT (blit trigger)*/; break;
    case classes::kMaxwellDma: trigger = method == 0xC0 /*LAUNCH_DMA*/; break;
    case classes::kInlineToMemory: trigger = method == 0x6C /*LAUNCH_DMA*/; break;
    default: break;
    }
    if (trigger) {
        ++unimplemented_triggers;
        LOG_WARN("GPU", "class 0x%04x trigger method 0x%x not implemented", class_id_, method);
    }
}

void TestRasterEngine::Fill(u32 x, u32 y, u32 w, u32 h, u32 color) {
    const VAddr base = (static_cast<u64>(regs_[FbAddrHi]) << 32) | regs_[FbAddrLo];
    const u32 fw = regs_[FbWidth], fh = regs_[FbHeight], stride = regs_[FbStride] ? regs_[FbStride] : fw;
    if (!base || !fw || !fh) return;
    if (x >= fw || y >= fh) return;
    w = std::min(w, fw - x);
    h = std::min(h, fh - y);
    std::vector<u32> row(w, color);
    for (u32 r = 0; r < h; ++r) mem_.write(base + (static_cast<u64>(y + r) * stride + x) * 4, row.data(), w * 4ULL);
    pixels_written += static_cast<u64>(w) * h;
}

void TestRasterEngine::CallMethod(u32 method, u32 arg, bool) {
    if (method < regs_.size()) regs_[method] = arg;
    if (method == FillRect) Fill(regs_[RectX], regs_[RectY], regs_[RectW], regs_[RectH], regs_[Color]);
    else if (method == Clear) Fill(0, 0, regs_[FbWidth], regs_[FbHeight], arg);
}

Engine* CommandProcessor::GetOrCreate(u32 class_id) {
    auto it = engines_.find(class_id);
    if (it != engines_.end()) return it->second.get();
    std::unique_ptr<Engine> e;
    if (class_id == classes::kZpTestRaster) e = std::make_unique<TestRasterEngine>(mem_);
    else e = std::make_unique<Engine>(class_id);
    Engine* raw = e.get();
    engines_[class_id] = std::move(e);
    return raw;
}

void CommandProcessor::SetDefaultTarget(VAddr addr, u32 w, u32 h, u32 stride) {
    Engine* e = GetOrCreate(classes::kZpTestRaster);
    e->CallMethod(TestRasterEngine::FbAddrLo, static_cast<u32>(addr), false);
    e->CallMethod(TestRasterEngine::FbAddrHi, static_cast<u32>(addr >> 32), false);
    e->CallMethod(TestRasterEngine::FbWidth, w, false);
    e->CallMethod(TestRasterEngine::FbHeight, h, false);
    e->CallMethod(TestRasterEngine::FbStride, stride, false);
}

void CommandProcessor::Dispatch(u32 sub, u32 method, u32 arg, bool last) {
    ++stats_.methods;
    if (method == 0) {  // SetObject: bind class to subchannel
        bound_[sub] = GetOrCreate(arg & 0xFFFF);
        ++stats_.binds;
        return;
    }
    if (method < 0x40) return;  // host/channel methods (semaphores, NOPs): no engine effect here
    Engine* e = bound_[sub];
    if (!e) {
        ++stats_.errors;
        LOG_WARN("GPU", "method 0x%x on unbound subchannel %u", method, sub);
        return;
    }
    const u64 before = e->unimplemented_triggers;
    e->CallMethod(method, arg, last);
    stats_.unimplemented += e->unimplemented_triggers - before;
}

bool CommandProcessor::Process(const u32* w, size_t count) {
    size_t i = 0;
    while (i < count) {
        const MethodHeader h = DecodeHeader(w[i++]);
        ++stats_.words;
        switch (h.op) {
        case SecOp::IncMethod:
        case SecOp::NonIncMethod:
        case SecOp::OneInc:
            if (i + h.count > count) { ++stats_.errors; return false; }
            for (u32 n = 0; n < h.count; ++n) {
                u32 m = h.method;
                if (h.op == SecOp::IncMethod) m += n;
                else if (h.op == SecOp::OneInc && n > 0) m += 1;
                Dispatch(h.subchannel, m, w[i++], n + 1 == h.count);
                ++stats_.words;
            }
            break;
        case SecOp::ImmdData:
            Dispatch(h.subchannel, h.method, h.count, true);
            break;
        case SecOp::EndSeg:
            return true;
        case SecOp::Grp0:
            if (w[i - 1] == 0) break;  // NOP word
            [[fallthrough]];
        default:
            ++stats_.errors;
            LOG_WARN("GPU", "unsupported pushbuffer opcode %u (word 0x%08x)", static_cast<unsigned>(h.op), w[i - 1]);
            return false;
        }
    }
    return true;
}

std::string CommandProcessor::Describe() const {
    char b[256];
    std::snprintf(b, sizeof b, "words=%llu methods=%llu binds=%llu unimplemented=%llu errors=%llu engines=%zu",
                  (unsigned long long)stats_.words, (unsigned long long)stats_.methods,
                  (unsigned long long)stats_.binds, (unsigned long long)stats_.unimplemented,
                  (unsigned long long)stats_.errors, engines_.size());
    return b;
}

}  // namespace zp::gpu
