#include "memory/address_space.h"
#include "tests/test.h"

using namespace zp;
using namespace zp::memory;

TEST(Memory, MapQueryUnmap) {
    AddressSpace as;
    EXPECT_TRUE(as.Map(0x100000, 0x3000, PermRW, MemState::Normal));
    EXPECT_TRUE(!as.Map(0x101000, 0x1000, PermRW, MemState::Normal));  // overlap rejected
    Region r = as.Query(0x101234);
    EXPECT_EQ(r.base, 0x100000u);
    EXPECT_EQ(r.size, 0x3000u);
    EXPECT_TRUE(r.state == MemState::Normal);
    Region f = as.Query(0x200000);
    EXPECT_TRUE(f.state == MemState::Free);
    EXPECT_EQ(f.base, 0x103000u);
    EXPECT_TRUE(as.Unmap(0x101000, 0x1000));
    EXPECT_TRUE(!as.IsMapped(0x101000));
    EXPECT_TRUE(as.IsMapped(0x100000) && as.IsMapped(0x102000));
    EXPECT_EQ(as.Regions().size(), 2u);
}

TEST(Memory, PermissionsAndFaults) {
    AddressSpace as;
    as.Map(0x10000, 0x2000, PermRW, MemState::Normal);
    Fault f;
    u64 v = 0;
    EXPECT_TRUE(as.Write<u64>(0x10000, 0x1122334455667788ULL, &f));
    EXPECT_TRUE(as.Protect(0x10000, 0x1000, PermRead));
    EXPECT_TRUE(!as.Write<u32>(0x10000, 1, &f));
    EXPECT_TRUE(f.kind == FaultKind::Permission && f.write);
    EXPECT_TRUE(as.Read<u64>(0x10000, v, &f));
    EXPECT_EQ(v, 0x1122334455667788ULL);
    EXPECT_TRUE(!as.Read<u32>(0x50000, *reinterpret_cast<u32*>(&v), &f));
    EXPECT_TRUE(f.kind == FaultKind::Unmapped);
    u32 x = 0;
    EXPECT_TRUE(!as.Read(0x10000, x, &f, true));  // not executable
}

TEST(Memory, CrossPageAccessAndBlocks) {
    AddressSpace as;
    as.Map(0x20000, 0x2000, PermRW, MemState::Normal);
    EXPECT_TRUE(as.Write<u64>(0x20FFC, 0xA1A2A3A4B1B2B3B4ULL));
    u64 v = 0;
    EXPECT_TRUE(as.Read<u64>(0x20FFC, v));
    EXPECT_EQ(v, 0xA1A2A3A4B1B2B3B4ULL);
    std::vector<u8> buf(0x1800, 0x5A);
    EXPECT_TRUE(as.WriteBlock(0x20400, buf.data(), buf.size()));
    std::vector<u8> back(buf.size());
    EXPECT_TRUE(as.ReadBlock(0x20400, back.data(), back.size()));
    EXPECT_TRUE(back == buf);
    EXPECT_TRUE(!as.ReadBlock(0x21800, back.data(), 0x1000));  // runs off the end
    as.WriteBlock(0x20000, "hello", 6);
    EXPECT_TRUE(as.ReadCString(0x20000) == "hello");
}

TEST(Memory, AliasSharesBacking) {
    AddressSpace as;
    as.Map(0x30000, 0x1000, PermRW, MemState::Normal);
    EXPECT_TRUE(as.Alias(0x90000, 0x30000, 0x1000, PermRW, MemState::Stack));
    as.Write<u32>(0x90010, 0xCAFEBABE);
    u32 v = 0;
    as.Read<u32>(0x30010, v);
    EXPECT_EQ(v, 0xCAFEBABEu);
}

TEST(Memory, CodeWatchCallback) {
    AddressSpace as;
    as.Map(0x40000, 0x1000, PermRW, MemState::Code);
    int hits = 0;
    as.SetCodeWriteCallback([&](VAddr) { ++hits; });
    as.WatchCodePage(0x40000);
    as.Write<u32>(0x40004, 1);
    as.Write<u32>(0x40008, 1);  // watch cleared after the first write
    EXPECT_EQ(hits, 1);
}
