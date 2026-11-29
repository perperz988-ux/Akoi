// CPU tests: decoder, interpreter semantics, both execution tiers, exceptions,
// translation-cache invalidation, debugger stepping/breakpoints.
#include <cmath>

#include "cpu/cpu_core.h"
#include "tests/homebrew/arm64_assembler.h"
#include "tests/test.h"

using namespace zp;
using namespace zp::testprog;

namespace {
constexpr VAddr kCode = 0x10000, kData = 0x40000, kStack = 0x80000;

struct Rig {
    memory::AddressSpace mem;
    cpu::CpuCore cpu{mem};
    Rig() {
        mem.Map(kCode, 0x10000, memory::PermRX, memory::MemState::Code);
        mem.Map(kData, 0x10000, memory::PermRW, memory::MemState::Normal);
        mem.Map(kStack, 0x10000, memory::PermRW, memory::MemState::Stack);
    }
    cpu::ExceptionInfo Run(Assembler& a, cpu::ExecutionMode mode, u64 budget = 1'000'000) {
        a.Brk(0);
        std::string err;
        a.Finish(0x40000 - 0x10000 - 0, &err);  // data labels unused in these tests
        mem.WriteBlock(kCode, a.Code().data(), a.Code().size() * 4);
        cpu.SetMode(mode);
        cpu.State().pc = kCode;
        cpu.State().sp = kStack + 0x10000;
        return cpu.Run(budget);
    }
    u64 X(int n) const { return cpu.State().x[n]; }
};

template <typename F>
void BothTiers(F&& body) {
    for (auto mode : {cpu::ExecutionMode::Interpreter, cpu::ExecutionMode::CachedInterpreter}) body(mode);
}
}  // namespace

TEST(Decoder, ClassifiesCommonEncodings) {
    EXPECT_TRUE(cpu::Classify(0xD65F03C0) == cpu::Op::Ret);
    EXPECT_TRUE(cpu::Classify(0xD503201F) == cpu::Op::Hint);
    EXPECT_TRUE(cpu::Classify(0xD4000001) == cpu::Op::Svc);
    EXPECT_TRUE(cpu::Classify(0x91000420) == cpu::Op::AddSubImm);   // add x0, x1, #1
    EXPECT_TRUE(cpu::Classify(0xAA0103E0) == cpu::Op::LogicalShifted);  // mov x0, x1
    EXPECT_TRUE(cpu::Classify(0xF9400020) == cpu::Op::LdStUImm);    // ldr x0, [x1]
    EXPECT_TRUE(cpu::Classify(0xA9BF7BFD) == cpu::Op::LdStPair);    // stp x29, x30, [sp, #-16]!
    EXPECT_TRUE(cpu::Classify(0x9B027C20) == cpu::Op::DataProc3);   // mul x0, x1, x2
    EXPECT_TRUE(cpu::Classify(0x1E602820) == cpu::Op::FpDp2);       // fadd d0, d1, d0
    EXPECT_TRUE(cpu::Classify(0x00000000) == cpu::Op::Invalid);
    EXPECT_TRUE(cpu::Disassemble(0xD65F03C0, 0) == "ret x30");
}

TEST(Decoder, BitMasks) {
    u64 w, t;
    EXPECT_TRUE(cpu::DecodeBitMasks(1, 0b000111, 0, true, 64, w, t));
    EXPECT_EQ(w, 0xFFULL);
    EXPECT_TRUE(cpu::DecodeBitMasks(0, 0b100111, 0, true, 64, w, t));  // 0x00FF00FF...
    EXPECT_EQ(w, 0x00FF00FF00FF00FFULL);
    u32 n, r, s;
    EXPECT_TRUE(EncodeBitmaskImm(0xFF00FF00FF00FF00ULL, true, n, r, s));
    EXPECT_TRUE(!EncodeBitmaskImm(0x1234, true, n, r, s));
}

TEST(Cpu, ArithmeticAndFlags) {
    BothTiers([](cpu::ExecutionMode m) {
        Rig rig;
        Assembler a;
        a.Mov64(1, 0x7FFFFFFFFFFFFFFFULL);
        a.AddsI(2, 1, 1);       // signed overflow
        a.Cset(3, VS);
        a.Cset(4, MI);
        a.Movz(5, 3);
        a.SubsI(6, 5, 3);       // zero, carry set (no borrow)
        a.Cset(7, EQ);
        a.Cset(8, CS);
        a.Movz(9, 2);
        a.SubsI(10, 9, 3);      // borrow
        a.Cset(11, CC);
        a.Mov64(12, 0xFFFFFFFF);
        a.AddI(13, 12, 1, false);  // 32-bit wraps to 0, upper cleared
        auto e = rig.Run(a, m);
        EXPECT_TRUE(e.reason == cpu::HaltReason::Brk);
        EXPECT_EQ(rig.X(2), 0x8000000000000000ULL);
        EXPECT_EQ(rig.X(3), 1u);
        EXPECT_EQ(rig.X(4), 1u);
        EXPECT_EQ(rig.X(7), 1u);
        EXPECT_EQ(rig.X(8), 1u);
        EXPECT_EQ(rig.X(10), 0xFFFFFFFFFFFFFFFFULL);
        EXPECT_EQ(rig.X(11), 1u);
        EXPECT_EQ(rig.X(13), 0u);
    });
}

TEST(Cpu, MultiplyDivide) {
    BothTiers([](cpu::ExecutionMode m) {
        Rig rig;
        Assembler a;
        a.Mov64(1, 0xFFFFFFFFFFFFFFFFULL);
        a.Mov64(2, 0xFFFFFFFFFFFFFFFFULL);
        a.Umulh(3, 1, 2);    // 0xFFFFFFFFFFFFFFFE
        a.Smulh(4, 1, 2);    // (-1*-1)>>64 = 0
        a.Movz(5, 0);
        a.Udiv(6, 1, 5);     // divide by zero -> 0
        a.Mov64(7, 0x8000000000000000ULL);
        a.Sdiv(8, 7, 1);     // INT64_MIN / -1 = INT64_MIN
        a.Movz(9, 100);
        a.Movz(10, 7);
        a.Msub(11, 9, 10, 9);  // 100 - 700... (x9 - x9*x10) = 100 - 700
        auto e = rig.Run(a, m);
        EXPECT_TRUE(e.reason == cpu::HaltReason::Brk);
        EXPECT_EQ(rig.X(3), 0xFFFFFFFFFFFFFFFEULL);
        EXPECT_EQ(rig.X(4), 0u);
        EXPECT_EQ(rig.X(6), 0u);
        EXPECT_EQ(rig.X(8), 0x8000000000000000ULL);
        EXPECT_EQ(static_cast<s64>(rig.X(11)), -600);
    });
}

TEST(Cpu, BitfieldAndShifts) {
    BothTiers([](cpu::ExecutionMode m) {
        Rig rig;
        Assembler a;
        a.Mov64(1, 0x8000000000000F0FULL);
        a.Ubfx(2, 1, 8, 4);    // 0xF
        a.Sbfx(3, 1, 63, 1);   // -1
        a.LslI(4, 1, 4);
        a.LsrI(5, 1, 60);      // 8
        a.AsrI(6, 1, 60);      // 0xFFFFFFFFFFFFFFF8
        a.Rbit(7, 1);
        a.Clz(8, 5);           // clz(8) = 60
        auto e = rig.Run(a, m);
        EXPECT_TRUE(e.reason == cpu::HaltReason::Brk);
        EXPECT_EQ(rig.X(2), 0xFu);
        EXPECT_EQ(rig.X(3), 0xFFFFFFFFFFFFFFFFULL);
        EXPECT_EQ(rig.X(4), 0x000000000000F0F0ULL);
        EXPECT_EQ(rig.X(5), 8u);
        EXPECT_EQ(rig.X(6), 0xFFFFFFFFFFFFFFF8ULL);
        EXPECT_EQ(rig.X(7), 0xF0F0000000000001ULL);
        EXPECT_EQ(rig.X(8), 60u);
    });
}

TEST(Cpu, LoadsStoresWriteback) {
    BothTiers([](cpu::ExecutionMode m) {
        Rig rig;
        Assembler a;
        a.Mov64(1, kData);
        a.Mov64(2, 0xAABBCCDD11223344ULL);
        a.StrXPost(2, 1, 8);   // [kData] = x2, x1 += 8
        a.StrWPost(2, 1, 4);   // [kData+8] = low32, x1 += 4
        a.Mov64(3, kData);
        a.LdrB(4, 3, 7);       // 0xAA
        a.LdrH(5, 3, 0);       // 0x3344
        a.LdrW(6, 3, 8);       // 0x11223344
        a.StpPre(2, 2, SP, -16);
        a.LdpPost(7, 8, SP, 16);
        a.MoviZero2D(0);
        a.StrQ(0, 3, 16);
        a.LdrX(9, 3, 16);
        auto e = rig.Run(a, m);
        EXPECT_TRUE(e.reason == cpu::HaltReason::Brk);
        EXPECT_EQ(rig.X(1), kData + 12);
        EXPECT_EQ(rig.X(4), 0xAAu);
        EXPECT_EQ(rig.X(5), 0x3344u);
        EXPECT_EQ(rig.X(6), 0x11223344u);
        EXPECT_EQ(rig.X(7), 0xAABBCCDD11223344ULL);
        EXPECT_EQ(rig.X(8), 0xAABBCCDD11223344ULL);
        EXPECT_EQ(rig.X(9), 0u);
        EXPECT_EQ(rig.cpu.State().sp, kStack + 0x10000);
    });
}

TEST(Cpu, ExclusiveMonitor) {
    Rig rig;
    Assembler a;
    a.Mov64(1, kData);
    a.Movz(2, 7);
    a.Stxr(3, 2, 1);   // no monitor -> fails (w3 = 1)
    a.Ldxr(4, 1);
    a.Stxr(5, 2, 1);   // succeeds (w5 = 0)
    a.LdrX(6, 1);
    auto e = rig.Run(a, cpu::ExecutionMode::Interpreter);
    EXPECT_TRUE(e.reason == cpu::HaltReason::Brk);
    EXPECT_EQ(rig.X(3), 1u);
    EXPECT_EQ(rig.X(5), 0u);
    EXPECT_EQ(rig.X(6), 7u);
}

TEST(Cpu, FloatingPoint) {
    BothTiers([](cpu::ExecutionMode m) {
        Rig rig;
        Assembler a;
        a.Movz(1, 10);
        a.ScvtfDX(0, 1);
        a.Movz(2, 4);
        a.ScvtfDX(1, 2);
        a.Fdiv(2, 0, 1);      // 2.5
        a.Fsub(3, 2, 1);      // -1.5
        a.FmovXD(3, 2);
        a.FcvtzsXD(4, 3);     // trunc(-1.5) = -1
        auto e = rig.Run(a, m);
        EXPECT_TRUE(e.reason == cpu::HaltReason::Brk);
        double d;
        u64 bits = rig.X(3);
        std::memcpy(&d, &bits, 8);
        EXPECT_TRUE(d == 2.5);
        EXPECT_EQ(static_cast<s64>(rig.X(4)), -1);
    });
}

TEST(Cpu, UndefinedAndAborts) {
    {
        Rig rig;
        Assembler a;
        a.Emit(0xFFFFFFFF);  // unallocated
        auto e = rig.Run(a, cpu::ExecutionMode::CachedInterpreter);
        EXPECT_TRUE(e.reason == cpu::HaltReason::Undefined);
        EXPECT_EQ(e.pc, kCode);
    }
    {
        Rig rig;
        Assembler a;
        a.Mov64(1, 0x123456000);
        a.LdrX(2, 1);
        auto e = rig.Run(a, cpu::ExecutionMode::Interpreter);
        EXPECT_TRUE(e.reason == cpu::HaltReason::DataAbort);
        EXPECT_EQ(e.fault_addr, 0x123456000ULL);
    }
    {
        Rig rig;
        Assembler a;
        a.Mov64(1, kCode);
        a.StrX(1, 1);  // code is read-only
        auto e = rig.Run(a, cpu::ExecutionMode::Interpreter);
        EXPECT_TRUE(e.reason == cpu::HaltReason::DataAbort);
        EXPECT_TRUE(e.fault_write);
    }
}

TEST(Cpu, SvcReturnsToNextInstruction) {
    Rig rig;
    Assembler a;
    a.Svc(0x27);
    a.Movz(1, 5);
    auto e = rig.Run(a, cpu::ExecutionMode::CachedInterpreter);
    EXPECT_TRUE(e.reason == cpu::HaltReason::Svc);
    EXPECT_EQ(e.imm, 0x27u);
    EXPECT_EQ(rig.cpu.State().pc, kCode + 4);
    e = rig.cpu.Run(100);
    EXPECT_TRUE(e.reason == cpu::HaltReason::Brk);
    EXPECT_EQ(rig.X(1), 5u);
}

TEST(Cpu, TranslationCacheInvalidation) {
    Rig rig;
    Assembler a;
    a.Movz(0, 1);
    auto e = rig.Run(a, cpu::ExecutionMode::CachedInterpreter);
    EXPECT_TRUE(e.reason == cpu::HaltReason::Brk);
    EXPECT_EQ(rig.X(0), 1u);
    EXPECT_TRUE(rig.cpu.Cache().Stats().blocks >= 1);
    // Patch the first instruction (as a loader / JIT-ing guest would) and rerun.
    Assembler b;
    b.Movz(0, 2);
    rig.mem.WriteBlock(kCode, b.Code().data(), 4);
    rig.cpu.State().pc = kCode;
    e = rig.cpu.Run(100);
    EXPECT_EQ(rig.X(0), 2u);
    EXPECT_TRUE(rig.cpu.Cache().Stats().invalidations >= 1);
}

TEST(Cpu, BreakpointAndStep) {
    Rig rig;
    Assembler a;
    a.Movz(0, 1);
    a.Movz(1, 2);
    a.Movz(2, 3);
    rig.cpu.AddBreakpoint(kCode + 8);
    auto e = rig.Run(a, cpu::ExecutionMode::CachedInterpreter);
    EXPECT_TRUE(e.reason == cpu::HaltReason::Breakpoint);
    EXPECT_EQ(rig.cpu.State().pc, kCode + 8);
    EXPECT_EQ(rig.X(1), 2u);
    EXPECT_EQ(rig.X(2), 0u);
    e = rig.cpu.Step();
    EXPECT_TRUE(e.reason == cpu::HaltReason::StepComplete);
    EXPECT_EQ(rig.X(2), 3u);
}

TEST(Cpu, InterruptStopsExecution) {
    Rig rig;
    Assembler a;
    auto loop = a.NewLabel();
    a.Bind(loop);
    a.B(loop);
    rig.cpu.RequestInterrupt();
    auto e = rig.Run(a, cpu::ExecutionMode::CachedInterpreter, ~0ULL);
    EXPECT_TRUE(e.reason == cpu::HaltReason::Interrupt);
    e = rig.cpu.Run(1000);
    EXPECT_TRUE(e.reason == cpu::HaltReason::InstructionLimit);
}
