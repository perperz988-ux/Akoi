#include "filesystem/partition_fs.h"
#include "loader/crypto.h"
#include "loader/firmware.h"
#include "loader/loader.h"
#include "loader/nca.h"
#include "tests/homebrew/selftest_program.h"
#include "tests/test.h"

#include <unistd.h>

using namespace zp;

namespace {
std::vector<u8> BuildPfs0(const std::vector<std::pair<std::string, std::vector<u8>>>& files) {
    std::string strings;
    std::vector<u32> name_offs;
    for (auto& f : files) {
        name_offs.push_back(static_cast<u32>(strings.size()));
        strings += f.first;
        strings.push_back('\0');
    }
    while (strings.size() % 16) strings.push_back('\0');
    std::vector<u8> out(0x10 + 0x18 * files.size() + strings.size());
    std::memcpy(out.data(), "PFS0", 4);
    const u32 n = static_cast<u32>(files.size()), sz = static_cast<u32>(strings.size());
    std::memcpy(out.data() + 4, &n, 4);
    std::memcpy(out.data() + 8, &sz, 4);
    u64 off = 0;
    for (size_t i = 0; i < files.size(); ++i) {
        u8* e = out.data() + 0x10 + i * 0x18;
        const u64 size = files[i].second.size();
        std::memcpy(e, &off, 8);
        std::memcpy(e + 8, &size, 8);
        std::memcpy(e + 16, &name_offs[i], 4);
        off += size;
    }
    std::memcpy(out.data() + 0x10 + 0x18 * files.size(), strings.data(), strings.size());
    for (auto& f : files) out.insert(out.end(), f.second.begin(), f.second.end());
    return out;
}
}  // namespace

TEST(Crypto, Aes128Fips197) {
    crypto::Key128 key;
    for (int i = 0; i < 16; ++i) key[i] = static_cast<u8>(i);
    const u8 pt[16] = {0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff};
    const u8 expect[16] = {0x69, 0xc4, 0xe0, 0xd8, 0x6a, 0x7b, 0x04, 0x30, 0xd8, 0xcd, 0xb7, 0x80, 0x70, 0xb4, 0xc5, 0x5a};
    crypto::Aes128 aes(key);
    u8 ct[16], back[16];
    aes.EncryptBlock(pt, ct);
    EXPECT_TRUE(std::memcmp(ct, expect, 16) == 0);
    aes.DecryptBlock(ct, back);
    EXPECT_TRUE(std::memcmp(back, pt, 16) == 0);
}

TEST(Crypto, XtsAndCtrRoundTrip) {
    crypto::Key256 k;
    for (int i = 0; i < 32; ++i) k[i] = static_cast<u8>(i * 7 + 1);
    std::vector<u8> data(0x600), orig;
    for (size_t i = 0; i < data.size(); ++i) data[i] = static_cast<u8>(i * 13);
    orig = data;
    crypto::XtsEncrypt(k, data.data(), data.size(), 0);
    EXPECT_TRUE(data != orig);
    crypto::XtsDecrypt(k, data.data(), data.size(), 0);
    EXPECT_TRUE(data == orig);
    crypto::Key128 ck{};
    ck[3] = 9;
    u8 iv[16];
    crypto::MakeNcaCtr(0x0102030405060708ULL, 0x4000, iv);
    EXPECT_EQ(iv[0], 0x01);
    EXPECT_EQ(iv[15], 0x00);
    EXPECT_EQ(iv[14], 0x04);
    crypto::CtrTransform(ck, iv, 0, data.data(), data.size());
    crypto::CtrTransform(ck, iv, 0, data.data(), data.size());
    EXPECT_TRUE(data == orig);
}

TEST(Loader, Lz4) {
    // literal "abcd" then match offset 4 length 8 -> "abcdabcdabcd", then final literals "xyz"
    const u8 src[] = {0x44, 'a', 'b', 'c', 'd', 0x04, 0x00, 0x30, 'x', 'y', 'z'};
    u8 dst[15];
    EXPECT_TRUE(loader::Lz4DecompressBlock(src, sizeof src, dst, sizeof dst));
    EXPECT_TRUE(std::memcmp(dst, "abcdabcdabcdxyz", 15) == 0);
    EXPECT_TRUE(!loader::Lz4DecompressBlock(src, sizeof src, dst, 10));  // output overflow detected
}

TEST(Loader, PartitionFs) {
    auto img = BuildPfs0({{"main", {1, 2, 3}}, {"main.npdm", {4, 5}}});
    auto file = std::make_shared<fs::MemoryFile>(img, "x.nsp");
    std::string err;
    auto pfs = fs::PartitionFs::Parse(file, 0, &err);
    ASSERT_TRUE(pfs != nullptr);
    EXPECT_EQ(pfs->Entries().size(), 2u);
    auto f = pfs->Open("main.npdm");
    ASSERT_TRUE(f != nullptr);
    EXPECT_EQ(f->Size(), 2u);
    u8 b[2];
    f->ReadExact(0, b, 2);
    EXPECT_EQ(b[1], 5);
    EXPECT_TRUE(loader::IdentifyFile(*file) == loader::FileType::Nsp);
}

TEST(Loader, NroIdentifyLoadAndMetadata) {
    auto img = testprog::BuildSelfTestNro(1);
    ASSERT_TRUE(!img.empty());
    auto file = std::make_shared<fs::MemoryFile>(img, "selftest.nro");
    EXPECT_TRUE(loader::IdentifyFile(*file) == loader::FileType::Nro);
    auto md = loader::ProbeMetadata(file, {});
    EXPECT_TRUE(md.title == "ZperSwitch Self-Test");
    EXPECT_TRUE(md.publisher == "ZperSwitch project");
    memory::AddressSpace mem;
    auto r = loader::LoadNro(*file, mem, 0x80000000);
    EXPECT_TRUE(r.ok());
    EXPECT_EQ(r.entry, 0x80000000ULL);
    EXPECT_TRUE(mem.Query(0x80000000).perm == memory::PermRX);
    u32 first = 0;
    mem.ReadBlock(0x80000000, &first, 4);
    EXPECT_EQ(first, 0x14000020u);
}

TEST(Loader, CommercialFormatsRequireUserComponents) {
    // An NSP (PFS0 with an NCA) without keys/firmware must report the exact message.
    auto img = BuildPfs0({{"0123456789abcdef0123456789abcdef.nca", std::vector<u8>(0xC00, 0)}});
    auto file = std::make_shared<fs::MemoryFile>(img, "game.nsp");
    memory::AddressSpace mem;
    loader::KeyManager keys;
    auto r = loader::LoadProgram(file, mem, 0x80000000, {&keys, false});
    EXPECT_TRUE(r.status == loader::LoadStatus::MissingSystemComponents);
    EXPECT_TRUE(r.message.rfind(loader::kMissingComponentsMessage, 0) == 0);
    auto nca = std::make_shared<fs::MemoryFile>(std::vector<u8>(0x1000, 0), "program.nca");
    EXPECT_TRUE(loader::IdentifyFile(*nca) == loader::FileType::Nca);
    r = loader::LoadProgram(nca, mem, 0x80000000, {&keys, true});
    EXPECT_TRUE(r.status == loader::LoadStatus::MissingSystemComponents);
    auto junk = std::make_shared<fs::MemoryFile>(std::vector<u8>(64, 0x11), "junk.bin");
    EXPECT_TRUE(loader::IdentifyFile(*junk) == loader::FileType::Unknown);
}

TEST(Loader, KeyFileParsing) {
    loader::KeyManager k;
    std::string text = "# comment\nheader_key = " + std::string(64, 'a') + "\nkey_area_key_application_00 = " +
                       std::string(32, '1') + "\nbroken = xyz\n";
    EXPECT_EQ(k.LoadProdKeys(text), 2u);
    EXPECT_TRUE(k.HasHeaderKey());
    EXPECT_TRUE(k.KeyAreaKey(0, 0).has_value());
    EXPECT_TRUE(!k.KeyAreaKey(0, 1).has_value());
    EXPECT_EQ(k.LoadTitleKeys("0100000000001000000000000000000 = 00\n" + std::string(32, 'f') + " = " + std::string(32, '0') + "\n"), 1u);
}

TEST(Loader, NcaWithWrongKeyIsRejected) {
    loader::KeyManager k;
    k.LoadProdKeys("header_key = " + std::string(64, '0') + "\n");
    auto f = std::make_shared<fs::MemoryFile>(std::vector<u8>(0x1000, 0x42), "x.nca");
    std::string err;
    EXPECT_TRUE(!loader::Nca::Open(f, k, &err).has_value());
    EXPECT_TRUE(err.find("did not decrypt") != std::string::npos);
}

TEST(Loader, FirmwareScanEmptyDir) {
    char tmpl[] = "/tmp/zpfwXXXXXX";
    const char* dir = mkdtemp(tmpl);
    ASSERT_TRUE(dir != nullptr);
    loader::KeyManager k;
    auto st = loader::ScanFirmware(dir, k);
    EXPECT_TRUE(!st.present);
    rmdir(dir);
}
