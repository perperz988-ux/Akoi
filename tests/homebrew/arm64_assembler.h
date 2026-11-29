// ZperSwitch - minimal AArch64 assembler used to build ZperSwitch's own
// synthetic test programs (and CPU unit tests). Produces raw A64 words.
#pragma once
#include <string>
#include <vector>

#include "common/types.h"

namespace zp::testprog {

enum Cond : u32 { EQ = 0, NE, CS, CC, MI, PL, VS, VC, HI, LS, GE, LT, GT, LE, AL };
constexpr u32 XZR = 31;
constexpr u32 SP = 31;

class Assembler {
public:
    struct Label {
        int id = -1;
    };

    Label NewLabel();
    void Bind(Label l);          // bind to current code position
    Label NewDataLabel(size_t size, size_t align = 8);  // reserve zeroed data
    Label DataBytes(const void* data, size_t size, size_t align = 8);
    Label DataString(const std::string& s);

    size_t Pos() const { return code_.size() * 4; }
    void Emit(u32 w) { code_.push_back(w); }

    // ---- data processing ----
    void Movz(u32 rd, u32 imm16, u32 shift = 0, bool sf = true);
    void Movk(u32 rd, u32 imm16, u32 shift = 0, bool sf = true);
    void Movn(u32 rd, u32 imm16, u32 shift = 0, bool sf = true);
    void Mov64(u32 rd, u64 imm);
    void AddI(u32 rd, u32 rn, u32 imm12, bool sf = true, bool lsl12 = false);
    void SubI(u32 rd, u32 rn, u32 imm12, bool sf = true, bool lsl12 = false);
    void AddsI(u32 rd, u32 rn, u32 imm12, bool sf = true);
    void SubsI(u32 rd, u32 rn, u32 imm12, bool sf = true);
    void CmpI(u32 rn, u32 imm12, bool sf = true) { SubsI(XZR, rn, imm12, sf); }
    void AddR(u32 rd, u32 rn, u32 rm, u32 lsl = 0, bool sf = true);
    void SubR(u32 rd, u32 rn, u32 rm, u32 lsl = 0, bool sf = true);
    void AddsR(u32 rd, u32 rn, u32 rm, bool sf = true);
    void SubsR(u32 rd, u32 rn, u32 rm, bool sf = true);
    void CmpR(u32 rn, u32 rm, bool sf = true) { SubsR(XZR, rn, rm, sf); }
    void AndR(u32 rd, u32 rn, u32 rm, bool sf = true);
    void OrrR(u32 rd, u32 rn, u32 rm, u32 lsl = 0, bool sf = true);
    void EorR(u32 rd, u32 rn, u32 rm, bool sf = true);
    void AndsR(u32 rd, u32 rn, u32 rm, bool sf = true);
    void MovR(u32 rd, u32 rm, bool sf = true) { OrrR(rd, XZR, rm, 0, sf); }
    void MovSp(u32 rd, u32 rn) { AddI(rd, rn, 0); }  // mov to/from SP
    void AndI(u32 rd, u32 rn, u64 imm, bool sf = true);
    void OrrI(u32 rd, u32 rn, u64 imm, bool sf = true);
    void Madd(u32 rd, u32 rn, u32 rm, u32 ra);
    void Msub(u32 rd, u32 rn, u32 rm, u32 ra);
    void Mul(u32 rd, u32 rn, u32 rm) { Madd(rd, rn, rm, XZR); }
    void Umulh(u32 rd, u32 rn, u32 rm);
    void Smulh(u32 rd, u32 rn, u32 rm);
    void Udiv(u32 rd, u32 rn, u32 rm);
    void Sdiv(u32 rd, u32 rn, u32 rm);
    void Lslv(u32 rd, u32 rn, u32 rm);
    void Lsrv(u32 rd, u32 rn, u32 rm);
    void Asrv(u32 rd, u32 rn, u32 rm);
    void Ubfm(u32 rd, u32 rn, u32 immr, u32 imms);
    void Sbfm(u32 rd, u32 rn, u32 immr, u32 imms);
    void LslI(u32 rd, u32 rn, u32 sh) { Ubfm(rd, rn, (64 - sh) & 63, 63 - sh); }
    void LsrI(u32 rd, u32 rn, u32 sh) { Ubfm(rd, rn, sh, 63); }
    void AsrI(u32 rd, u32 rn, u32 sh) { Sbfm(rd, rn, sh, 63); }
    void Ubfx(u32 rd, u32 rn, u32 lsb, u32 width) { Ubfm(rd, rn, lsb, lsb + width - 1); }
    void Sbfx(u32 rd, u32 rn, u32 lsb, u32 width) { Sbfm(rd, rn, lsb, lsb + width - 1); }
    void Rev(u32 rd, u32 rn);
    void Clz(u32 rd, u32 rn);
    void Rbit(u32 rd, u32 rn);
    void Csel(u32 rd, u32 rn, u32 rm, Cond c);
    void Csinc(u32 rd, u32 rn, u32 rm, Cond c);
    void Cset(u32 rd, Cond c) { Csinc(rd, XZR, XZR, static_cast<Cond>(c ^ 1)); }

    // ---- memory ----
    void LdrX(u32 rt, u32 rn, u32 offset = 0);
    void StrX(u32 rt, u32 rn, u32 offset = 0);
    void LdrW(u32 rt, u32 rn, u32 offset = 0);
    void StrW(u32 rt, u32 rn, u32 offset = 0);
    void LdrH(u32 rt, u32 rn, u32 offset = 0);
    void StrH(u32 rt, u32 rn, u32 offset = 0);
    void LdrB(u32 rt, u32 rn, u32 offset = 0);
    void StrB(u32 rt, u32 rn, u32 offset = 0);
    void LdrXReg(u32 rt, u32 rn, u32 rm, bool scaled);
    void StrWReg(u32 rt, u32 rn, u32 rm, bool scaled);
    void LdrSW(u32 rt, u32 rn, u32 offset = 0);
    void StpPre(u32 rt, u32 rt2, u32 rn, s32 offset);
    void LdpPost(u32 rt, u32 rt2, u32 rn, s32 offset);
    void Stp(u32 rt, u32 rt2, u32 rn, s32 offset);
    void Ldp(u32 rt, u32 rt2, u32 rn, s32 offset);
    void StrXPost(u32 rt, u32 rn, s32 offset);
    void StrWPost(u32 rt, u32 rn, s32 offset);
    void Ldxr(u32 rt, u32 rn);
    void Stxr(u32 rs, u32 rt, u32 rn);
    void StrQ(u32 qt, u32 rn, u32 offset = 0);
    void LdrQ(u32 qt, u32 rn, u32 offset = 0);
    void MoviZero2D(u32 vd);

    // ---- branches / system ----
    void B(Label l);
    void Bl(Label l);
    void Bcond(Cond c, Label l);
    void Cbz(u32 rt, Label l);
    void Cbnz(u32 rt, Label l);
    void Ret(u32 rn = 30);
    void Blr(u32 rn);
    void Br(u32 rn);
    void Adr(u32 rd, Label l);
    void Svc(u32 imm);
    void Brk(u32 imm);
    void Nop();
    void MrsCntvct(u32 rt);
    void MrsTpidrro(u32 rt);
    void MsrTpidr(u32 rt);
    void MrsTpidr(u32 rt);

    // ---- floating point (double) ----
    void FmovDX(u32 dd, u32 xn);
    void FmovXD(u32 xd, u32 dn);
    void ScvtfDX(u32 dd, u32 xn);
    void FcvtzsXD(u32 xd, u32 dn);
    void Fadd(u32 dd, u32 dn, u32 dm);
    void Fsub(u32 dd, u32 dn, u32 dm);
    void Fmul(u32 dd, u32 dn, u32 dm);
    void Fdiv(u32 dd, u32 dn, u32 dm);

    // Finalize: resolve labels. 'data_base' is the byte offset of the data
    // section relative to the start of the code.
    bool Finish(u64 data_base, std::string* error);
    const std::vector<u32>& Code() const { return code_; }
    const std::vector<u8>& Data() const { return data_; }
    u64 LabelOffset(Label l) const;  // after Finish: offset from code start

private:
    enum class FixKind { B26, B19, Adr21 };
    struct Fix {
        size_t index;
        int label;
        FixKind kind;
    };
    struct LabelInfo {
        bool bound = false;
        bool data = false;
        u64 offset = 0;
    };
    void AddFix(Label l, FixKind k);
    std::vector<u32> code_;
    std::vector<u8> data_;
    std::vector<LabelInfo> labels_;
    std::vector<Fix> fixes_;
    u64 data_base_ = 0;
};

// Encodes a logical immediate; returns false if not encodable.
bool EncodeBitmaskImm(u64 imm, bool sf, u32& n, u32& immr, u32& imms);

// Builds an NRO image: [header + code (text)] [ro (empty)] [data] + bss + ASET(NACP).
std::vector<u8> BuildNro(const Assembler& a, u64 bss_size, const std::string& title, const std::string& author);

}  // namespace zp::testprog
