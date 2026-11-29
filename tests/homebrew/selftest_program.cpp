#include "tests/homebrew/selftest_program.h"

#include "common/log.h"
#include "gpu/command_processor.h"
#include "tests/homebrew/arm64_assembler.h"

namespace zp::testprog {

namespace {
u64 DBits(double d) {
    u64 b;
    std::memcpy(&b, &d, 8);
    return b;
}
}  // namespace

const char* SelfTestName(u32 id) {
    static const char* names[] = {"?", "integer multiply-add", "loop + conditional branch", "udiv/sdiv/msub",
                                  "NZCV flags + conditions", "bitfield/rev/clz/logical imm", "loads/stores + stack pairs",
                                  "exclusive monitor (LDXR/STXR)", "floating point", "recursion (BL/RET)",
                                  "heap (svcSetHeapSize)", "svcQueryMemory", "TLS (TPIDRRO_EL0)", "system tick"};
    return id <= kSelfTestCount ? names[id] : "?";
}

std::vector<u8> BuildSelfTestNro(u32 max_frames) {
    Assembler a;
    using L = Assembler::Label;
    L results = a.NewDataLabel(4 * 16);
    L input = a.NewDataLabel(40);
    L maxf = a.DataBytes(&max_frames, 4, 4);
    const std::string msg_text = "ZperSwitch self-test: CPU/memory tests complete\n";
    L msg = a.DataString(msg_text);
    L scratch = a.NewDataLabel(256, 16);
    L counter = a.NewDataLabel(8);
    L fact = a.NewLabel();

    auto report = [&](u32 id, u32 vr, u32 er) {
        a.CmpR(vr, er);
        a.Cset(1, EQ);
        a.MovR(2, vr);
        a.Movz(0, id);
        a.Svc(0x83);
        a.StrW(1, 19, id * 4);
    };

    a.Adr(19, results);

    // T1: multiply-add
    a.Mov64(1, 123456789);
    a.Mov64(2, 987);
    a.Mul(3, 1, 2);
    a.AddI(3, 3, 42);
    a.Mov64(4, 123456789ULL * 987 + 42);
    report(1, 3, 4);

    // T2: loop
    {
        L loop = a.NewLabel();
        a.Movz(3, 0);
        a.Movz(5, 1000);
        a.Bind(loop);
        a.AddR(3, 3, 5);
        a.SubsI(5, 5, 1);
        a.Bcond(NE, loop);
        a.Mov64(4, 500500);
        report(2, 3, 4);
    }

    // T3: division
    a.Mov64(1, 1000003);
    a.Movz(2, 7);
    a.Udiv(3, 1, 2);
    a.Msub(6, 3, 2, 1);
    a.Movn(7, 99);  // -100
    a.Sdiv(8, 7, 2);
    a.LslI(9, 3, 4);
    a.AddR(9, 9, 6);
    a.AddR(9, 9, 8);
    a.Mov64(4, static_cast<u64>(static_cast<s64>((1000003 / 7) * 16 + (1000003 % 7) + (-100 / 7))));
    report(3, 9, 4);

    // T4: flags
    a.Movn(1, 0);  // -1
    a.Movz(2, 5);
    a.CmpR(1, 2);
    a.Cset(6, LT);
    a.Cset(7, HI);
    a.Cset(8, EQ);
    a.AddsI(10, 1, 1);
    a.Cset(11, CS);
    a.Cset(12, EQ);
    a.MovR(5, 6);
    a.OrrR(5, 5, 7, 1);
    a.OrrR(5, 5, 8, 2);
    a.OrrR(5, 5, 11, 3);
    a.OrrR(5, 5, 12, 4);
    a.Movz(4, 0b11011);
    report(4, 5, 4);

    // T5: bitfield / rev / clz / logical immediate
    const u64 v5 = 0xDEADBEEFCAFEBABEULL;
    a.Mov64(1, v5);
    a.Ubfx(3, 1, 16, 16);
    a.Rev(4, 1);
    a.Movz(5, 1);
    a.LslI(5, 5, 40);
    a.Clz(6, 5);
    a.Sbfx(7, 1, 60, 4);
    a.LsrI(8, 1, 60);
    a.AndI(10, 1, 0xFF00FF00FF00FF00ULL);
    a.EorR(9, 3, 4);
    a.EorR(9, 9, 6);
    a.EorR(9, 9, 7);
    a.EorR(9, 9, 8);
    a.EorR(9, 9, 10);
    {
        const u64 e = 0xCAFEULL ^ __builtin_bswap64(v5) ^ 23ULL ^ static_cast<u64>(static_cast<s64>(-3)) ^ 0xDULL ^
                      (v5 & 0xFF00FF00FF00FF00ULL);
        a.Mov64(4, e);
    }
    report(5, 9, 4);

    // T6: loads/stores
    const u64 p0 = 0x1122334455667788ULL, p1 = 0x99AABBCCDDEEFF00ULL;
    a.Adr(1, scratch);
    a.Mov64(2, p0);
    a.Mov64(3, p1);
    a.Stp(2, 3, 1, 0);
    a.LdrB(4, 1, 1);
    a.LdrW(5, 1, 8);
    a.LdrX(6, 1, 8);
    a.Movz(7, 1);
    a.LdrXReg(8, 1, 7, true);
    a.StrW(5, 1, 16);
    a.LdrSW(9, 1, 16);
    a.AddR(10, 4, 5);
    a.AddR(10, 10, 6);
    a.AddR(10, 10, 8);
    a.AddR(10, 10, 9);
    a.StpPre(2, 3, SP, -16);
    a.LdpPost(11, 12, SP, 16);
    a.EorR(11, 11, 12);
    a.AddR(10, 10, 11);
    {
        const u64 e = 0x77ULL + 0xDDEEFF00ULL + p1 + p1 + static_cast<u64>(static_cast<s64>(static_cast<s32>(0xDDEEFF00u))) +
                      (p0 ^ p1);
        a.Mov64(4, e);
    }
    report(6, 10, 4);

    // T7: exclusives
    {
        L excl = a.NewLabel();
        a.Adr(1, counter);
        a.Movz(2, 5);
        a.Bind(excl);
        a.Ldxr(3, 1);
        a.AddI(3, 3, 1);
        a.Stxr(4, 3, 1);
        a.Cbnz(4, excl);
        a.SubsI(2, 2, 1);
        a.Bcond(NE, excl);
        a.LdrX(3, 1);
        a.Movz(4, 5);
        report(7, 3, 4);
    }

    // T8: floating point
    a.Movz(1, 7);
    a.ScvtfDX(0, 1);
    a.Mov64(2, DBits(1.5));
    a.FmovDX(1, 2);
    a.Fmul(2, 0, 1);
    a.Mov64(2, DBits(0.25));
    a.FmovDX(3, 2);
    a.Fadd(2, 2, 3);
    a.Movz(2, 4);
    a.ScvtfDX(4, 2);
    a.Fmul(2, 2, 4);
    a.Fdiv(5, 2, 4);
    a.FcvtzsXD(3, 2);
    a.FmovXD(5, 5);
    a.Mov64(6, DBits(10.75));
    a.CmpR(5, 6);
    a.Csel(3, 3, XZR, EQ);  // 43 only if the division result is exact
    a.Movz(4, 43);
    report(8, 3, 4);

    // T9: recursion
    a.Movz(0, 10);
    a.Bl(fact);
    a.MovR(3, 0);
    a.Mov64(4, 3628800);
    report(9, 3, 4);

    // T10: heap
    {
        a.Mov64(1, 0x400000);
        a.Svc(0x01);
        a.MovR(25, 1);
        L fill = a.NewLabel(), sum = a.NewLabel();
        a.Movz(2, 0);
        a.Movz(5, 4096);
        a.Bind(fill);
        a.AddR(6, 2, 2, 1);  // 3*i
        a.StrWReg(6, 25, 2, true);
        a.AddI(2, 2, 1);
        a.CmpR(2, 5);
        a.Bcond(NE, fill);
        a.MovR(7, 25);
        a.Movz(3, 0);
        a.Bind(sum);
        a.LdrW(6, 7);
        a.AddR(3, 3, 6);
        a.AddI(7, 7, 4);
        a.SubsI(5, 5, 1);
        a.Bcond(NE, sum);
        a.Mov64(4, 3ULL * (4095ULL * 4096 / 2));
        report(10, 3, 4);
    }
    // T11: QueryMemory on the heap
    a.Adr(0, scratch);
    a.AddI(0, 0, 64);
    a.MovR(2, 25);
    a.Svc(0x06);
    a.Adr(9, scratch);
    a.LdrW(3, 9, 64 + 16);
    a.Movz(4, 5);
    report(11, 3, 4);

    // T12: TLS
    a.MrsTpidrro(1);
    a.Mov64(2, 0xC0FFEE);
    a.StrX(2, 1, 0x100);
    a.LdrX(3, 1, 0x100);
    a.MsrTpidr(3);
    a.MrsTpidr(3);
    report(12, 3, 2);

    // T13: ticks advance
    {
        L spin = a.NewLabel();
        a.MrsCntvct(5);
        a.Movz(6, 2000);
        a.Bind(spin);
        a.SubsI(6, 6, 1);
        a.Bcond(NE, spin);
        a.Svc(0x1E);
        a.CmpR(0, 5);
        a.Cset(3, HI);
        a.Movz(4, 1);
        report(13, 3, 4);
    }

    // Debug output
    a.Adr(0, msg);
    a.Movz(1, static_cast<u32>(msg_text.size()));
    a.Svc(0x27);

    // ---------------- frame loop ----------------
    a.Mov64(9, 0x100000);
    a.AddR(26, 25, 9);  // framebuffer
    a.Mov64(9, 0x200000);
    a.AddR(27, 25, 9);  // command buffer
    a.Mov64(9, 0x280000);
    a.AddR(28, 25, 9);  // audio buffer
    a.Movz(20, 0);
    a.Movz(21, 150);
    a.Movz(22, 80);
    a.Movz(24, 0);

    L frame = a.NewLabel(), exit = a.NewLabel();
    a.Bind(frame);
    // input
    a.Adr(0, input);
    a.Svc(0x81);
    a.Adr(9, input);
    a.LdrX(10, 9, 0);
    a.LdrSW(11, 9, 8);
    a.LdrSW(12, 9, 12);
    a.AsrI(13, 11, 13);
    a.AddR(21, 21, 13);
    a.AsrI(13, 12, 13);
    a.SubR(22, 22, 13);
    a.Ubfx(13, 10, 14, 1);  a.AddR(21, 21, 13, 1);  // D-Right
    a.Ubfx(13, 10, 12, 1);  a.SubR(21, 21, 13, 1);  // D-Left
    a.Ubfx(13, 10, 13, 1);  a.SubR(22, 22, 13, 1);  // D-Up
    a.Ubfx(13, 10, 15, 1);  a.AddR(22, 22, 13, 1);  // D-Down
    a.CmpR(21, XZR);
    a.Csel(21, XZR, 21, LT);
    a.Movz(13, kSelfTestWidth - 20);
    a.CmpR(21, 13);
    a.Csel(21, 13, 21, GT);
    a.CmpR(22, XZR);
    a.Csel(22, XZR, 22, LT);
    a.Movz(13, kSelfTestHeight - 20);
    a.CmpR(22, 13);
    a.Csel(22, 13, 22, GT);

    // CPU-rendered background gradient
    {
        L row = a.NewLabel(), col = a.NewLabel();
        a.MovR(1, 26);
        a.Movz(2, 0);
        a.Bind(row);
        a.LslI(8, 2, 1);
        a.AndI(8, 8, 0xFF);
        a.LslI(8, 8, 8);
        a.Mov64(7, 0xFF400000);
        a.OrrR(8, 8, 7);
        a.Movz(3, 0);
        a.Bind(col);
        a.AddR(5, 3, 20);
        a.AndI(5, 5, 0xFF);
        a.OrrR(5, 5, 8);
        a.StrWPost(5, 1, 4);
        a.AddI(3, 3, 1);
        a.CmpI(3, kSelfTestWidth);
        a.Bcond(NE, col);
        a.AddI(2, 2, 1);
        a.CmpI(2, kSelfTestHeight);
        a.Bcond(NE, row);
    }

    // GPU command stream for the test raster engine
    using gpu::EncodeHeader;
    using gpu::SecOp;
    auto emitc = [&](u32 w) {
        a.Mov64(5, w);
        a.StrWPost(5, 1, 4);
    };
    a.MovR(1, 27);
    emitc(EncodeHeader(SecOp::IncMethod, 0, 0, 1));
    emitc(gpu::classes::kZpTestRaster);
    emitc(EncodeHeader(SecOp::IncMethod, 0, 0x40, 5));
    a.StrWPost(26, 1, 4);
    a.LsrI(5, 26, 32);
    a.StrWPost(5, 1, 4);
    emitc(kSelfTestWidth);
    emitc(kSelfTestHeight);
    emitc(kSelfTestWidth);
    // player square: yellow while A is held, else white
    emitc(EncodeHeader(SecOp::IncMethod, 0, 0x48, 5));
    a.Mov64(5, 0xFF00FFFF);
    a.Mov64(6, 0xFFFFFFFF);
    a.AndI(7, 10, 1);
    a.CmpR(7, XZR);
    a.Csel(5, 5, 6, NE);
    a.StrWPost(5, 1, 4);
    a.StrWPost(21, 1, 4);
    a.StrWPost(22, 1, 4);
    emitc(20);
    emitc(20);
    emitc(EncodeHeader(SecOp::ImmdData, 0, 0x4D, 0));
    // test status squares
    {
        L sq = a.NewLabel();
        a.Movz(2, 1);
        a.Bind(sq);
        emitc(EncodeHeader(SecOp::IncMethod, 0, 0x48, 5));
        a.AddR(6, 19, 2, 2);
        a.LdrW(6, 6);
        a.Mov64(5, 0xFF00C000);
        a.Mov64(7, 0xFF0000E0);
        a.CmpR(6, XZR);
        a.Csel(5, 5, 7, NE);
        a.StrWPost(5, 1, 4);
        a.Movz(6, 12);
        a.Mul(6, 6, 2);
        a.SubI(6, 6, 8);  // x = 4 + (id-1)*12
        a.StrWPost(6, 1, 4);
        emitc(4);
        emitc(10);
        emitc(10);
        emitc(EncodeHeader(SecOp::ImmdData, 0, 0x4D, 0));
        a.AddI(2, 2, 1);
        a.CmpI(2, kSelfTestCount + 1);
        a.Bcond(NE, sq);
    }
    a.SubR(5, 1, 27);
    a.LsrI(1, 5, 2);
    a.MovR(0, 27);
    a.Svc(0x85);

    // present
    a.MovR(0, 26);
    a.Movz(1, kSelfTestWidth);
    a.Movz(2, kSelfTestHeight);
    a.Movz(3, kSelfTestWidth);
    a.Svc(0x80);

    // audio: square wave, 440 Hz (880 Hz while A held)
    {
        L samp = a.NewLabel();
        a.Movz(14, 54);
        a.Movz(15, 27);
        a.AndI(7, 10, 1);
        a.CmpR(7, XZR);
        a.Csel(14, 15, 14, NE);
        a.MovR(1, 28);
        a.Movz(2, kSelfTestAudioFramesPerVideoFrame);
        a.Movz(16, 3000);
        a.Movn(17, 2999);
        a.Bind(samp);
        a.AddI(24, 24, 1);
        a.Udiv(5, 24, 14);
        a.AndI(5, 5, 1);
        a.CmpR(5, XZR);
        a.Csel(6, 16, 17, NE);
        a.StrH(6, 1, 0);
        a.StrH(6, 1, 2);
        a.AddI(1, 1, 4);
        a.SubsI(2, 2, 1);
        a.Bcond(NE, samp);
        a.MovR(0, 28);
        a.Movz(1, kSelfTestAudioFramesPerVideoFrame);
        a.Svc(0x82);
    }

    a.Svc(0x84);  // wait vsync
    a.AddI(20, 20, 1);
    a.AndI(5, 10, 0xC00);
    a.CmpI(5, 0xC00);
    a.Bcond(EQ, exit);
    a.Adr(5, maxf);
    a.LdrW(5, 5);
    a.Cbz(5, frame);
    a.CmpR(20, 5);
    a.Bcond(CC, frame);
    a.Bind(exit);
    a.Svc(0x07);

    // factorial(n) recursive
    {
        L base = a.NewLabel();
        a.Bind(fact);
        a.CmpI(0, 1);
        a.Bcond(LS, base);
        a.StpPre(0, 30, SP, -16);
        a.SubI(0, 0, 1);
        a.Bl(fact);
        a.LdpPost(1, 30, SP, 16);
        a.Mul(0, 0, 1);
        a.Ret();
        a.Bind(base);
        a.Movz(0, 1);
        a.Ret();
    }

    const u64 text_size = (0x80 + a.Code().size() * 4 + 0xFFF) & ~0xFFFULL;
    std::string err;
    if (!a.Finish(text_size - 0x80, &err)) {
        LOG_ERROR("SelfTest", "assembler error: %s", err.c_str());
        return {};
    }
    return BuildNro(a, 0, "ZperSwitch Self-Test", "ZperSwitch project");
}

}  // namespace zp::testprog
