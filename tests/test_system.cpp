// End-to-end: run the original synthetic homebrew self-test through the whole
// stack (loader -> kernel -> CPU tiers -> GPU command processor -> frame queue,
// audio mixer, input), plus save states.
#include <unistd.h>

#include "core/system.h"
#include "tests/homebrew/arm64_assembler.h"
#include "tests/homebrew/selftest_program.h"
#include "tests/test.h"

using namespace zp;

namespace {
std::string TempRoot() {
    char tmpl[] = "/tmp/zpsysXXXXXX";
    return mkdtemp(tmpl);
}

void RunSelfTest(PerformanceMode mode, bool hold_right) {
    System sys;
    sys.SetDataRoot(TempRoot());
    Config c;
    c.fps_limit = 0;
    c.performance_mode = mode;
    sys.GlobalConfig() = c;
    if (hold_right) sys.Input().SetButton(input::DRight, true);
    auto img = testprog::BuildSelfTestNro(3);
    auto r = sys.Load(std::make_shared<fs::MemoryFile>(img, "selftest.nro"), "");
    ASSERT_TRUE(r.ok());
    const EmuState st = sys.RunHeadless(20000);
    EXPECT_TRUE(st == EmuState::Exited);
    if (st != EmuState::Exited) std::printf("    status: %s\n", sys.StatusMessage().c_str());
    auto reports = sys.TestReports();
    EXPECT_EQ(reports.size(), static_cast<size_t>(testprog::kSelfTestCount));
    for (auto& t : reports) {
        if (!t.passed) std::printf("    guest test %u (%s) failed, detail=0x%llx\n", t.id, testprog::SelfTestName(t.id),
                                   (unsigned long long)t.detail);
        EXPECT_TRUE(t.passed);
    }
    EXPECT_TRUE(sys.GuestDebugOutput().find("tests complete") != std::string::npos);
    gpu::Frame f;
    EXPECT_TRUE(sys.Frames().AcquireLatest(f));
    EXPECT_EQ(f.width, testprog::kSelfTestWidth);
    EXPECT_EQ(sys.Frames().Produced(), 3u);
    // Player square: starts at (150,80), moves 2px/frame right when D-Right is held.
    const u32 px = hold_right ? 150 + 2 * 3 + 19 : 150;
    EXPECT_EQ(f.pixels[85 * f.width + px], 0xFFFFFFFFu);
    EXPECT_EQ(f.pixels[85 * f.width + (hold_right ? 150 : 170)] == 0xFFFFFFFFu, false);
    // Status squares are green.
    EXPECT_EQ(f.pixels[8 * f.width + 8], 0xFF00C000u);
    // Background pixel from the CPU-rendered gradient.
    EXPECT_EQ(f.pixels[0] & 0xFFFF0000u, 0xFF400000u);
    EXPECT_EQ(sys.Mixer().Buffered(), 3u * testprog::kSelfTestAudioFramesPerVideoFrame);
}
}  // namespace

TEST(System, SelfTestCachedTier) { RunSelfTest(PerformanceMode::Balanced, false); }
TEST(System, SelfTestInterpreterTierWithInput) { RunSelfTest(PerformanceMode::Accuracy, true); }

TEST(System, MissingComponentsMessage) {
    System sys;
    sys.SetDataRoot(TempRoot());
    std::vector<u8> xci(0x2000, 0);
    std::memcpy(xci.data() + 0x100, "HEAD", 4);
    auto r = sys.Load(std::make_shared<fs::MemoryFile>(xci, "game.xci"), "");
    EXPECT_TRUE(r.status == loader::LoadStatus::MissingSystemComponents);
    EXPECT_TRUE(r.message.find("Required system components are missing. Please provide legally obtained files.") == 0);
    EXPECT_TRUE(sys.State() == EmuState::Idle);
}

TEST(System, SaveStateRoundTrip) {
    System sys;
    sys.SetDataRoot(TempRoot());
    auto r = sys.Load(std::make_shared<fs::MemoryFile>(testprog::BuildSelfTestNro(1), "s.nro"), "");
    ASSERT_TRUE(r.ok());
    std::string err;
    EXPECT_TRUE(sys.SaveState(0, &err));
    EXPECT_TRUE(sys.LoadState(0, &err));
    EXPECT_TRUE(!sys.LoadState(5, &err));
    sys.GlobalConfig().fps_limit = 0;
    EXPECT_TRUE(sys.RunHeadless(20000) == EmuState::Exited);
    EXPECT_EQ(sys.TestReports().size(), static_cast<size_t>(testprog::kSelfTestCount));
}

TEST(System, CrashIsReportedWithLog) {
    System sys;
    const std::string root = TempRoot();
    sys.SetDataRoot(root);
    testprog::Assembler a;
    a.Emit(0xFFFFFFFF);
    std::string e;
    a.Finish(0x1000, &e);
    auto img = testprog::BuildNro(a, 0, "crash", "t");
    ASSERT_TRUE(sys.Load(std::make_shared<fs::MemoryFile>(img, "c.nro"), "").ok());
    EXPECT_TRUE(sys.RunHeadless(2000) == EmuState::Crashed);
    EXPECT_TRUE(sys.StatusMessage().find("undefined instruction") != std::string::npos);
    EXPECT_TRUE(access(sys.LastCrashLogPath().c_str(), F_OK) == 0);
}
