#include "loader/nca.h"

#include <algorithm>

#include "common/log.h"
#include "filesystem/partition_fs.h"

namespace zp::loader {

namespace {
class CtrFile final : public fs::File {
public:
    CtrFile(fs::FilePtr parent, u64 base, u64 size, crypto::Key128 key, u64 ctr)
        : parent_(std::move(parent)), base_(base), size_(size), key_(key), ctr_(ctr) {}
    u64 Size() const override { return size_; }
    u64 Read(u64 offset, void* dst, u64 size) const override {
        if (offset >= size_) return 0;
        size = std::min(size, size_ - offset);
        const u64 abs = base_ + offset;
        const u64 aligned = abs & ~15ULL;
        const u64 lead = abs - aligned;
        std::vector<u8> buf(static_cast<size_t>((lead + size + 15) & ~15ULL));
        const u64 got = parent_->Read(aligned, buf.data(), buf.size());
        u8 iv[16];
        crypto::MakeNcaCtr(ctr_, aligned, iv);
        crypto::CtrTransform(key_, iv, 0, buf.data(), static_cast<size_t>(got));
        const u64 n = got > lead ? std::min<u64>(size, got - lead) : 0;
        std::memcpy(dst, buf.data() + lead, n);
        return n;
    }

private:
    fs::FilePtr parent_;
    u64 base_, size_;
    crypto::Key128 key_;
    u64 ctr_;
};
}  // namespace

bool Nca::HasRightsId() const {
    return std::any_of(rights_id_.begin(), rights_id_.end(), [](u8 b) { return b != 0; });
}

std::optional<Nca> Nca::Open(fs::FilePtr file, const KeyManager& keys, std::string* error) {
    auto fail = [&](const std::string& m) -> std::optional<Nca> {
        if (error) *error = m;
        return std::nullopt;
    };
    if (!keys.HasHeaderKey()) return fail("header_key missing from prod.keys");
    std::vector<u8> hdr = file->ReadRange(0, 0xC00);
    if (hdr.size() != 0xC00) return fail("NCA too small");
    crypto::XtsDecrypt(*keys.HeaderKey(), hdr.data(), hdr.size(), 0);
    if (std::memcmp(hdr.data() + 0x200, "NCA3", 4) != 0) {
        if (std::memcmp(hdr.data() + 0x200, "NCA2", 4) == 0) return fail("NCA2 archives are not supported yet");
        return fail("NCA header did not decrypt (wrong header_key or not an NCA)");
    }
    Nca n;
    n.file_ = file;
    n.content_type_ = static_cast<NcaContentType>(hdr[0x205]);
    const u8 gen_old = hdr[0x206], gen_new = hdr[0x220];
    n.key_generation_ = std::max(gen_old, gen_new);
    n.key_index_ = hdr[0x207];
    std::memcpy(&n.program_id_, hdr.data() + 0x210, 8);
    std::memcpy(n.rights_id_.data(), hdr.data() + 0x230, 16);
    for (int i = 0; i < 4; ++i) {
        u32 start, end;
        std::memcpy(&start, hdr.data() + 0x240 + i * 0x10, 4);
        std::memcpy(&end, hdr.data() + 0x244 + i * 0x10, 4);
        if (end <= start) continue;
        NcaSection& s = n.sections_[i];
        const u8* fh = hdr.data() + 0x400 + i * 0x200;
        s.present = true;
        s.offset = static_cast<u64>(start) * 0x200;
        s.size = static_cast<u64>(end - start) * 0x200;
        s.fs_type = fh[2];
        s.hash_type = fh[3];
        s.encryption = fh[4];
        std::memcpy(&s.ctr, fh + 0x140, 8);
        if (s.fs_type == 1 && s.hash_type == 2) std::memcpy(&s.pfs_offset, fh + 0x8 + 0x38, 8);
    }
    const unsigned rev = n.key_generation_ ? n.key_generation_ - 1 : 0;
    if (n.HasRightsId()) {
        auto tk = keys.TitleKey(n.rights_id_.data());
        auto kek = keys.TitleKek(rev);
        if (!tk) n.key_error_ = "title key for this rights ID is missing (title.keys)";
        else if (!kek) n.key_error_ = "titlekek for key generation is missing (prod.keys)";
        else {
            crypto::Key128 k = *tk;
            crypto::EcbDecrypt(*kek, k.data(), 16);
            n.ctr_key_ = k;
        }
    } else {
        auto kak = keys.KeyAreaKey(n.key_index_, rev);
        if (!kak) {
            n.key_error_ = "key_area_key for key generation " + std::to_string(rev) + " missing (prod.keys)";
        } else {
            u8 area[0x40];
            std::memcpy(area, hdr.data() + 0x300, 0x40);
            crypto::EcbDecrypt(*kak, area, 0x40);
            crypto::Key128 k;
            std::memcpy(k.data(), area + 0x20, 16);  // key slot 2 = AES-CTR key
            n.ctr_key_ = k;
        }
    }
    return n;
}

fs::FilePtr Nca::OpenSectionData(int i, std::string* error) const {
    auto fail = [&](const std::string& m) -> fs::FilePtr {
        if (error) *error = m;
        return nullptr;
    };
    if (i < 0 || i > 3 || !sections_[i].present) return fail("section not present");
    const NcaSection& s = sections_[i];
    if (s.encryption == 1) return std::make_shared<fs::SubFile>(file_, s.offset, s.size);
    if (s.encryption == 4) return fail("BKTR (patch) sections are not implemented");
    if (s.encryption != 3) return fail("unsupported section encryption type " + std::to_string(s.encryption));
    if (!ctr_key_) return fail(key_error_);
    return std::make_shared<CtrFile>(file_, s.offset, s.size, *ctr_key_, s.ctr);
}

std::shared_ptr<fs::Directory> Nca::OpenPartition(int i, std::string* error) const {
    fs::FilePtr data = OpenSectionData(i, error);
    if (!data) return nullptr;
    if (sections_[i].fs_type != 1) {
        if (error) *error = "section is RomFS; RomFS mounting is not implemented yet";
        return nullptr;
    }
    return fs::PartitionFs::Parse(data, sections_[i].pfs_offset, error);
}

}  // namespace zp::loader
