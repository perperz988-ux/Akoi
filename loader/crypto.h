// ZperSwitch - AES-128 primitives (ECB, CTR, Nintendo-variant XTS).
// Software implementation; used only on user-provided content with
// user-provided keys. No keys are embedded in ZperSwitch.
#pragma once
#include <array>
#include <vector>

#include "common/types.h"

namespace zp::crypto {

using Key128 = std::array<u8, 16>;
using Key256 = std::array<u8, 32>;

class Aes128 {
public:
    explicit Aes128(const Key128& key);
    void EncryptBlock(const u8 in[16], u8 out[16]) const;
    void DecryptBlock(const u8 in[16], u8 out[16]) const;

private:
    std::array<u8, 176> round_keys_{};
};

void EcbDecrypt(const Key128& key, u8* data, size_t size);
// AES-CTR with a 16-byte big-endian counter; 'offset' must be 16-aligned.
void CtrTransform(const Key128& key, const u8 iv[16], u64 offset, u8* data, size_t size);
// Builds the NCA section counter: upper 8 bytes from section ctr, lower = offset/16 (big endian).
void MakeNcaCtr(u64 section_ctr, u64 offset, u8 out[16]);
// Nintendo XTS: big-endian sector tweak, 0x200 byte sectors by default.
void XtsDecrypt(const Key256& key, u8* data, size_t size, u64 first_sector, size_t sector_size = 0x200);
void XtsEncrypt(const Key256& key, u8* data, size_t size, u64 first_sector, size_t sector_size = 0x200);

bool ParseHex(const std::string& hex, std::vector<u8>& out);

}  // namespace zp::crypto
