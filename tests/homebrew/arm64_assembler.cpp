#include "tests/homebrew/arm64_assembler.h"

#include <cstdio>

#include "cpu/interpreter.h"

namespace zp::testprog {

namespace {
inline u32 R(u32 r) { return r & 31; }
}  // namespace

Assembler::Label Assembler::NewLabel() {
    labels_.push_back({});
    return Label{static_cast<int>(labels_.size() - 1)};
}

void Assembler::Bind(Label l) {
    labels_[l.id].bound = true;
    labels_[l.id].offset = Pos();
}

Assembler::Label Assembler::NewDataLabel(size_t size, size_t align) {
    while (data_.size() % align) data_.push_back(0);
    Label l = NewLabel();
    labels_[l.id] = {true, true, data_.size()};
    data_.resize(data_.size() + size, 0);
    return l;
}

Assembler::Label Assembler::DataBytes(const void* d, size_t size, size_t align) {
    Label l = NewDataLabel(size, align);
    std::memcpy(data_.data() + labels_[l.id].offset, d, size);
    return l;
}

Assembler::Label Assembler::DataString(const std::string& s) { return DataBytes(s.c_str(), s.size() + 1, 1); }

void Assembler::Movz(u32 rd, u32 imm, u32 sh, bool sf) { Emit((sf ? 0xD2800000 : 0x52800000) | ((sh / 16) << 21) | ((imm & 0xFFFF) << 5) | R(rd)); }
void Assembler::Movk(u32 rd, u32 imm, u32 sh, bool sf) { Emit((sf ? 0xF2800000 : 0x72800000) | ((sh / 16) << 21) | ((imm & 0xFFFF) << 5) | R(rd)); }
void Assembler::Movn(u32 rd, u32 imm, u32 sh, bool sf) { Emit((sf ? 0x92800000 : 0x12800000) | ((sh / 16) << 21) | ((imm & 0xFFFF) << 5) | R(rd)); }

void Assembler::Mov64(u32 rd, u64 imm) {
    Movz(rd, imm & 0xFFFF, 0);
    for (u32 s = 16; s < 64; s += 16)
        if ((imm >> s) & 0xFFFF) Movk(rd, (imm >> s) & 0xFFFF, s);
}

static u32 AddSubImm(u32 base, u32 rd, u32 rn, u32 imm, bool sf, bool lsl12) {
    return (sf ? base : (base & 0x7FFFFFFF)) | (lsl12 ? 1u << 22 : 0) | ((imm & 0xFFF) << 10) | (R(rn) << 5) | R(rd);
}
void Assembler::AddI(u32 rd, u32 rn, u32 imm, bool sf, bool l) { Emit(AddSubImm(0x91000000, rd, rn, imm, sf, l)); }
void Assembler::SubI(u32 rd, u32 rn, u32 imm, bool sf, bool l) { Emit(AddSubImm(0xD1000000, rd, rn, imm, sf, l)); }
void Assembler::AddsI(u32 rd, u32 rn, u32 imm, bool sf) { Emit(AddSubImm(0xB1000000, rd, rn, imm, sf, false)); }
void Assembler::SubsI(u32 rd, u32 rn, u32 imm, bool sf) { Emit(AddSubImm(0xF1000000, rd, rn, imm, sf, false)); }

static u32 RegOp(u32 base, u32 rd, u32 rn, u32 rm, u32 amt, bool sf) {
    return (sf ? base : (base & 0x7FFFFFFF)) | (R(rm) << 16) | ((amt & 63) << 10) | (R(rn) << 5) | R(rd);
}
void Assembler::AddR(u32 rd, u32 rn, u32 rm, u32 l, bool sf) { Emit(RegOp(0x8B000000, rd, rn, rm, l, sf)); }
void Assembler::SubR(u32 rd, u32 rn, u32 rm, u32 l, bool sf) { Emit(RegOp(0xCB000000, rd, rn, rm, l, sf)); }
void Assembler::AddsR(u32 rd, u32 rn, u32 rm, bool sf) { Emit(RegOp(0xAB000000, rd, rn, rm, 0, sf)); }
void Assembler::SubsR(u32 rd, u32 rn, u32 rm, bool sf) { Emit(RegOp(0xEB000000, rd, rn, rm, 0, sf)); }
void Assembler::AndR(u32 rd, u32 rn, u32 rm, bool sf) { Emit(RegOp(0x8A000000, rd, rn, rm, 0, sf)); }
void Assembler::OrrR(u32 rd, u32 rn, u32 rm, u32 l, bool sf) { Emit(RegOp(0xAA000000, rd, rn, rm, l, sf)); }
void Assembler::EorR(u32 rd, u32 rn, u32 rm, bool sf) { Emit(RegOp(0xCA000000, rd, rn, rm, 0, sf)); }
void Assembler::AndsR(u32 rd, u32 rn, u32 rm, bool sf) { Emit(RegOp(0xEA000000, rd, rn, rm, 0, sf)); }

bool EncodeBitmaskImm(u64 imm, bool sf, u32& n_out, u32& immr_out, u32& imms_out) {
    const unsigned ds = sf ? 64 : 32;
    for (u32 n = 0; n <= (sf ? 1u : 0u); ++n)
        for (u32 imms = 0; imms < 64; ++imms)
            for (u32 immr = 0; immr < ds; ++immr) {
                u64 w, t;
                if (!cpu::DecodeBitMasks(n, imms, immr, true, ds, w, t)) continue;
                if (w == (sf ? imm : (imm & 0xFFFFFFFF))) {
                    n_out = n;
                    immr_out = immr;
                    imms_out = imms;
                    return true;
                }
            }
    return false;
}

static u32 LogImm(u32 base, u32 rd, u32 rn, u64 imm, bool sf) {
    u32 n = 0, r = 0, s = 0;
    if (!EncodeBitmaskImm(imm, sf, n, r, s)) return 0;  // 0 = invalid instruction marker
    return (sf ? base : (base & 0x7FFFFFFF)) | (n << 22) | (r << 16) | (s << 10) | (R(rn) << 5) | R(rd);
}
void Assembler::AndI(u32 rd, u32 rn, u64 imm, bool sf) { Emit(LogImm(0x92000000, rd, rn, imm, sf)); }
void Assembler::OrrI(u32 rd, u32 rn, u64 imm, bool sf) { Emit(LogImm(0xB2000000, rd, rn, imm, sf)); }

void Assembler::Madd(u32 rd, u32 rn, u32 rm, u32 ra) { Emit(0x9B000000 | (R(rm) << 16) | (R(ra) << 10) | (R(rn) << 5) | R(rd)); }
void Assembler::Msub(u32 rd, u32 rn, u32 rm, u32 ra) { Emit(0x9B008000 | (R(rm) << 16) | (R(ra) << 10) | (R(rn) << 5) | R(rd)); }
void Assembler::Umulh(u32 rd, u32 rn, u32 rm) { Emit(0x9BC07C00 | (R(rm) << 16) | (R(rn) << 5) | R(rd)); }
void Assembler::Smulh(u32 rd, u32 rn, u32 rm) { Emit(0x9B407C00 | (R(rm) << 16) | (R(rn) << 5) | R(rd)); }
void Assembler::Udiv(u32 rd, u32 rn, u32 rm) { Emit(0x9AC00800 | (R(rm) << 16) | (R(rn) << 5) | R(rd)); }
void Assembler::Sdiv(u32 rd, u32 rn, u32 rm) { Emit(0x9AC00C00 | (R(rm) << 16) | (R(rn) << 5) | R(rd)); }
void Assembler::Lslv(u32 rd, u32 rn, u32 rm) { Emit(0x9AC02000 | (R(rm) << 16) | (R(rn) << 5) | R(rd)); }
void Assembler::Lsrv(u32 rd, u32 rn, u32 rm) { Emit(0x9AC02400 | (R(rm) << 16) | (R(rn) << 5) | R(rd)); }
void Assembler::Asrv(u32 rd, u32 rn, u32 rm) { Emit(0x9AC02800 | (R(rm) << 16) | (R(rn) << 5) | R(rd)); }
void Assembler::Ubfm(u32 rd, u32 rn, u32 immr, u32 imms) { Emit(0xD3400000 | ((immr & 63) << 16) | ((imms & 63) << 10) | (R(rn) << 5) | R(rd)); }
void Assembler::Sbfm(u32 rd, u32 rn, u32 immr, u32 imms) { Emit(0x93400000 | ((immr & 63) << 16) | ((imms & 63) << 10) | (R(rn) << 5) | R(rd)); }
void Assembler::Rev(u32 rd, u32 rn) { Emit(0xDAC00C00 | (R(rn) << 5) | R(rd)); }
void Assembler::Clz(u32 rd, u32 rn) { Emit(0xDAC01000 | (R(rn) << 5) | R(rd)); }
void Assembler::Rbit(u32 rd, u32 rn) { Emit(0xDAC00000 | (R(rn) << 5) | R(rd)); }
void Assembler::Csel(u32 rd, u32 rn, u32 rm, Cond c) { Emit(0x9A800000 | (R(rm) << 16) | (c << 12) | (R(rn) << 5) | R(rd)); }
void Assembler::Csinc(u32 rd, u32 rn, u32 rm, Cond c) { Emit(0x9A800400 | (R(rm) << 16) | (c << 12) | (R(rn) << 5) | R(rd)); }

void Assembler::LdrX(u32 rt, u32 rn, u32 o) { Emit(0xF9400000 | ((o / 8) << 10) | (R(rn) << 5) | R(rt)); }
void Assembler::StrX(u32 rt, u32 rn, u32 o) { Emit(0xF9000000 | ((o / 8) << 10) | (R(rn) << 5) | R(rt)); }
void Assembler::LdrW(u32 rt, u32 rn, u32 o) { Emit(0xB9400000 | ((o / 4) << 10) | (R(rn) << 5) | R(rt)); }
void Assembler::StrW(u32 rt, u32 rn, u32 o) { Emit(0xB9000000 | ((o / 4) << 10) | (R(rn) << 5) | R(rt)); }
void Assembler::LdrH(u32 rt, u32 rn, u32 o) { Emit(0x79400000 | ((o / 2) << 10) | (R(rn) << 5) | R(rt)); }
void Assembler::StrH(u32 rt, u32 rn, u32 o) { Emit(0x79000000 | ((o / 2) << 10) | (R(rn) << 5) | R(rt)); }
void Assembler::LdrB(u32 rt, u32 rn, u32 o) { Emit(0x39400000 | (o << 10) | (R(rn) << 5) | R(rt)); }
void Assembler::StrB(u32 rt, u32 rn, u32 o) { Emit(0x39000000 | (o << 10) | (R(rn) << 5) | R(rt)); }
void Assembler::LdrSW(u32 rt, u32 rn, u32 o) { Emit(0xB9800000 | ((o / 4) << 10) | (R(rn) << 5) | R(rt)); }
void Assembler::LdrXReg(u32 rt, u32 rn, u32 rm, bool s) { Emit((s ? 0xF8607800 : 0xF8606800) | (R(rm) << 16) | (R(rn) << 5) | R(rt)); }
void Assembler::StrWReg(u32 rt, u32 rn, u32 rm, bool s) { Emit((s ? 0xB8207800 : 0xB8206800) | (R(rm) << 16) | (R(rn) << 5) | R(rt)); }
static u32 Pair(u32 base, u32 rt, u32 rt2, u32 rn, s32 off) {
    return base | ((static_cast<u32>(off / 8) & 0x7F) << 15) | (R(rt2) << 10) | (R(rn) << 5) | R(rt);
}
void Assembler::StpPre(u32 rt, u32 rt2, u32 rn, s32 o) { Emit(Pair(0xA9800000, rt, rt2, rn, o)); }
void Assembler::LdpPost(u32 rt, u32 rt2, u32 rn, s32 o) { Emit(Pair(0xA8C00000, rt, rt2, rn, o)); }
void Assembler::Stp(u32 rt, u32 rt2, u32 rn, s32 o) { Emit(Pair(0xA9000000, rt, rt2, rn, o)); }
void Assembler::Ldp(u32 rt, u32 rt2, u32 rn, s32 o) { Emit(Pair(0xA9400000, rt, rt2, rn, o)); }
void Assembler::StrXPost(u32 rt, u32 rn, s32 o) { Emit(0xF8000400 | ((static_cast<u32>(o) & 0x1FF) << 12) | (R(rn) << 5) | R(rt)); }
void Assembler::StrWPost(u32 rt, u32 rn, s32 o) { Emit(0xB8000400 | ((static_cast<u32>(o) & 0x1FF) << 12) | (R(rn) << 5) | R(rt)); }
void Assembler::Ldxr(u32 rt, u32 rn) { Emit(0xC85F7C00 | (R(rn) << 5) | R(rt)); }
void Assembler::Stxr(u32 rs, u32 rt, u32 rn) { Emit(0xC8007C00 | (R(rs) << 16) | (R(rn) << 5) | R(rt)); }
void Assembler::StrQ(u32 qt, u32 rn, u32 o) { Emit(0x3D800000 | ((o / 16) << 10) | (R(rn) << 5) | R(qt)); }
void Assembler::LdrQ(u32 qt, u32 rn, u32 o) { Emit(0x3DC00000 | ((o / 16) << 10) | (R(rn) << 5) | R(qt)); }
void Assembler::MoviZero2D(u32 vd) { Emit(0x6F00E400 | R(vd)); }

void Assembler::AddFix(Label l, FixKind k) { fixes_.push_back({code_.size(), l.id, k}); }
void Assembler::B(Label l) { AddFix(l, FixKind::B26); Emit(0x14000000); }
void Assembler::Bl(Label l) { AddFix(l, FixKind::B26); Emit(0x94000000); }
void Assembler::Bcond(Cond c, Label l) { AddFix(l, FixKind::B19); Emit(0x54000000 | c); }
void Assembler::Cbz(u32 rt, Label l) { AddFix(l, FixKind::B19); Emit(0xB4000000 | R(rt)); }
void Assembler::Cbnz(u32 rt, Label l) { AddFix(l, FixKind::B19); Emit(0xB5000000 | R(rt)); }
void Assembler::Ret(u32 rn) { Emit(0xD65F0000 | (R(rn) << 5)); }
void Assembler::Blr(u32 rn) { Emit(0xD63F0000 | (R(rn) << 5)); }
void Assembler::Br(u32 rn) { Emit(0xD61F0000 | (R(rn) << 5)); }
void Assembler::Adr(u32 rd, Label l) { AddFix(l, FixKind::Adr21); Emit(0x10000000 | R(rd)); }
void Assembler::Svc(u32 imm) { Emit(0xD4000001 | ((imm & 0xFFFF) << 5)); }
void Assembler::Brk(u32 imm) { Emit(0xD4200000 | ((imm & 0xFFFF) << 5)); }
void Assembler::Nop() { Emit(0xD503201F); }
void Assembler::MrsCntvct(u32 rt) { Emit(0xD53BE040 | R(rt)); }
void Assembler::MrsTpidrro(u32 rt) { Emit(0xD53BD060 | R(rt)); }
void Assembler::MsrTpidr(u32 rt) { Emit(0xD51BD040 | R(rt)); }
void Assembler::MrsTpidr(u32 rt) { Emit(0xD53BD040 | R(rt)); }

void Assembler::FmovDX(u32 d, u32 x) { Emit(0x9E670000 | (R(x) << 5) | R(d)); }
void Assembler::FmovXD(u32 x, u32 d) { Emit(0x9E660000 | (R(d) << 5) | R(x)); }
void Assembler::ScvtfDX(u32 d, u32 x) { Emit(0x9E620000 | (R(x) << 5) | R(d)); }
void Assembler::FcvtzsXD(u32 x, u32 d) { Emit(0x9E780000 | (R(d) << 5) | R(x)); }
void Assembler::Fadd(u32 d, u32 n, u32 m) { Emit(0x1E602800 | (R(m) << 16) | (R(n) << 5) | R(d)); }
void Assembler::Fsub(u32 d, u32 n, u32 m) { Emit(0x1E603800 | (R(m) << 16) | (R(n) << 5) | R(d)); }
void Assembler::Fmul(u32 d, u32 n, u32 m) { Emit(0x1E600800 | (R(m) << 16) | (R(n) << 5) | R(d)); }
void Assembler::Fdiv(u32 d, u32 n, u32 m) { Emit(0x1E601800 | (R(m) << 16) | (R(n) << 5) | R(d)); }

u64 Assembler::LabelOffset(Label l) const {
    const auto& li = labels_[l.id];
    return li.data ? data_base_ + li.offset : li.offset;
}

bool Assembler::Finish(u64 data_base, std::string* error) {
    data_base_ = data_base;
    for (u32 w : code_)
        if (w == 0) {
            if (error) *error = "unencodable instruction emitted";
            return false;
        }
    for (const Fix& f : fixes_) {
        const LabelInfo& li = labels_[f.label];
        if (!li.bound) {
            if (error) *error = "unbound label";
            return false;
        }
        const s64 target = static_cast<s64>(li.data ? data_base + li.offset : li.offset);
        const s64 delta = target - static_cast<s64>(f.index * 4);
        u32& w = code_[f.index];
        switch (f.kind) {
        case FixKind::B26: w |= static_cast<u32>((delta >> 2) & 0x3FFFFFF); break;
        case FixKind::B19: w |= static_cast<u32>(((delta >> 2) & 0x7FFFF) << 5); break;
        case FixKind::Adr21:
            if (delta < -(1 << 20) || delta >= (1 << 20)) {
                if (error) *error = "ADR target out of range";
                return false;
            }
            w |= static_cast<u32>((delta & 3) << 29) | static_cast<u32>(((delta >> 2) & 0x7FFFF) << 5);
            break;
        }
    }
    return true;
}

std::vector<u8> BuildNro(const Assembler& a, u64 bss_size, const std::string& title, const std::string& author) {
    constexpr u64 kHeader = 0x80;
    auto align = [](u64 v) { return (v + 0xFFF) & ~0xFFFULL; };
    const u64 text_size = align(kHeader + a.Code().size() * 4);
    const u64 data_size = align(a.Data().size() ? a.Data().size() : 1);
    std::vector<u8> img(text_size + data_size, 0);
    auto put32 = [&](u64 off, u32 v) { std::memcpy(img.data() + off, &v, 4); };
    put32(0x00, 0x14000020);  // b +0x80: jump over the header to the code
    std::memcpy(img.data() + 0x10, "NRO0", 4);
    put32(0x18, static_cast<u32>(img.size()));
    put32(0x20, 0);
    put32(0x24, static_cast<u32>(text_size));
    put32(0x28, static_cast<u32>(text_size));  // ro: empty
    put32(0x2C, 0);
    put32(0x30, static_cast<u32>(text_size));
    put32(0x34, static_cast<u32>(data_size));
    put32(0x38, static_cast<u32>(align(bss_size)));
    std::memcpy(img.data() + kHeader, a.Code().data(), a.Code().size() * 4);
    std::memcpy(img.data() + text_size, a.Data().data(), a.Data().size());

    // Asset section with a NACP carrying the title.
    std::vector<u8> nacp(0x4000, 0);
    std::memcpy(nacp.data(), title.c_str(), std::min<size_t>(title.size(), 0x1FF));
    std::memcpy(nacp.data() + 0x200, author.c_str(), std::min<size_t>(author.size(), 0xFF));
    std::memcpy(nacp.data() + 0x3060, "1.0.0", 5);
    const u64 aset_off = img.size();
    std::vector<u8> aset(0x38, 0);
    std::memcpy(aset.data(), "ASET", 4);
    u64 nacp_off = aset.size(), nacp_size = nacp.size();
    std::memcpy(aset.data() + 0x18, &nacp_off, 8);
    std::memcpy(aset.data() + 0x20, &nacp_size, 8);
    img.insert(img.end(), aset.begin(), aset.end());
    img.insert(img.end(), nacp.begin(), nacp.end());
    (void)aset_off;
    return img;
}

}  // namespace zp::testprog
