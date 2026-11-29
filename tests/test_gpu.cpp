#include "gpu/command_processor.h"
#include "gpu/framebuffer_queue.h"
#include "gpu/shader/shader_translator.h"
#include "memory/address_space.h"
#include "tests/test.h"

#include <unistd.h>

using namespace zp;
using namespace zp::gpu;

TEST(Gpu, HeaderEncoding) {
    const u32 w = EncodeHeader(SecOp::IncMethod, 3, 0x48, 5);
    const MethodHeader h = DecodeHeader(w);
    EXPECT_EQ(h.method, 0x48u);
    EXPECT_EQ(h.subchannel, 3u);
    EXPECT_EQ(h.count, 5u);
    EXPECT_TRUE(h.op == SecOp::IncMethod);
}

TEST(Gpu, TestRasterRendersIntoGuestMemory) {
    memory::AddressSpace mem;
    const VAddr fb = 0x100000;
    mem.Map(fb, 0x10000, memory::PermRW, memory::MemState::Normal);
    CommandProcessor cp({[&](VAddr a, void* d, u64 n) { return mem.ReadBlock(a, d, n); },
                         [&](VAddr a, const void* d, u64 n) { return mem.WriteBlock(a, d, n); }});
    std::vector<u32> cmd = {
        EncodeHeader(SecOp::IncMethod, 0, 0, 1), classes::kZpTestRaster,
        EncodeHeader(SecOp::IncMethod, 0, 0x40, 5), static_cast<u32>(fb), 0, 64, 64, 64,
        EncodeHeader(SecOp::ImmdData, 0, 0x4E, 0x0),  // clear to 0
        EncodeHeader(SecOp::IncMethod, 0, 0x48, 5), 0xFF00FF00, 10, 20, 4, 3,
        EncodeHeader(SecOp::ImmdData, 0, 0x4D, 0),
    };
    EXPECT_TRUE(cp.Process(cmd.data(), cmd.size()));
    u32 px = 0;
    mem.ReadBlock(fb + (20 * 64 + 10) * 4, &px, 4);
    EXPECT_EQ(px, 0xFF00FF00u);
    mem.ReadBlock(fb + (23 * 64 + 10) * 4, &px, 4);  // just below the rect
    EXPECT_EQ(px, 0u);
    EXPECT_EQ(cp.Stats().binds, 1u);
    EXPECT_EQ(cp.Stats().errors, 0u);
}

TEST(Gpu, RealEnginesRecordStateAndReportUnimplemented) {
    CommandProcessor cp({[](VAddr, void*, u64) { return false; }, [](VAddr, const void*, u64) { return false; }});
    std::vector<u32> cmd = {EncodeHeader(SecOp::IncMethod, 1, 0, 1), classes::kMaxwell3D,
                            EncodeHeader(SecOp::NonIncMethod, 1, 0x585, 2), 1, 1};
    EXPECT_TRUE(cp.Process(cmd.data(), cmd.size()));
    EXPECT_EQ(cp.Stats().unimplemented, 2u);
    EXPECT_EQ(cp.Bound(1)->ClassId(), classes::kMaxwell3D);
    std::vector<u32> bad = {EncodeHeader(SecOp::IncMethod, 2, 0x100, 1), 5};  // unbound subchannel
    cp.Process(bad.data(), bad.size());
    EXPECT_EQ(cp.Stats().errors, 1u);
    std::vector<u32> trunc = {EncodeHeader(SecOp::IncMethod, 1, 0x100, 4), 5};
    EXPECT_TRUE(!cp.Process(trunc.data(), trunc.size()));
}

TEST(Gpu, FramebufferQueueLatestWins) {
    FramebufferQueue q;
    std::vector<u32> a(4, 1), b(4, 2);
    q.Push(a.data(), 2, 2, 2, 1);
    q.Push(b.data(), 2, 2, 2, 2);
    Frame f;
    EXPECT_TRUE(q.AcquireLatest(f));
    EXPECT_EQ(f.pixels[0], 2u);
    EXPECT_EQ(q.Dropped(), 1u);
    EXPECT_TRUE(!q.AcquireLatest(f));
}

TEST(Gpu, ShaderHeaderAndCache) {
    u32 sph[20] = {};
    sph[0] = 2 | (3 << 5) | (6 << 10);  // PS
    auto h = shader::DecodeProgramHeader(sph, 20);
    EXPECT_TRUE(h.has_value() && h->stage == shader::Stage::Fragment);
    shader::ShaderTranslator t;
    EXPECT_TRUE(!t.Translate(nullptr, 0, shader::Stage::Vertex).ok);
    char path[] = "/tmp/zpscXXXXXX";
    int fd = mkstemp(path);
    close(fd);
    shader::ShaderCache c(path);
    c.Put(42, {1, 2, 3});
    EXPECT_TRUE(c.Save());
    shader::ShaderCache d(path);
    EXPECT_TRUE(d.Load());
    EXPECT_TRUE(d.Get(42).has_value() && (*d.Get(42))[2] == 3);
    unlink(path);
}
