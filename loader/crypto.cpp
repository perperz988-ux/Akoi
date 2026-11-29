#include "loader/crypto.h"

#include <cctype>
#include <string>

namespace zp::crypto {

namespace {
struct Tables {
    u8 sbox[256];
    u8 inv[256];
    Tables() {
        // Generate the AES S-box from GF(2^8) inverses + affine transform.
        u8 p = 1, q = 1;
        do {
            p = static_cast<u8>(p ^ (p << 1) ^ ((p & 0x80) ? 0x1B : 0));
            q ^= q << 1;
            q ^= q << 2;
            q ^= q << 4;
            if (q & 0x80) q ^= 0x09;
            const u8 x = static_cast<u8>(q ^ Rotl(q, 1) ^ Rotl(q, 2) ^ Rotl(q, 3) ^ Rotl(q, 4) ^ 0x63);
            sbox[p] = x;
        } while (p != 1);
        sbox[0] = 0x63;
        for (int i = 0; i < 256; ++i) inv[sbox[i]] = static_cast<u8>(i);
    }
    static u8 Rotl(u8 x, int s) { return static_cast<u8>((x << s) | (x >> (8 - s))); }
};
const Tables& T() {
    static const Tables t;
    return t;
}

inline u8 Xtime(u8 x) { return static_cast<u8>((x << 1) ^ ((x & 0x80) ? 0x1B : 0)); }
inline u8 Mul(u8 a, u8 b) {
    u8 r = 0;
    while (b) {
        if (b & 1) r ^= a;
        a = Xtime(a);
        b >>= 1;
    }
    return r;
}

void GfDouble(u8 t[16]) {  // multiply tweak by x (little-endian byte order)
    u8 carry = 0;
    for (int i = 0; i < 16; ++i) {
        const u8 nc = t[i] >> 7;
        t[i] = static_cast<u8>((t[i] << 1) | carry);
        carry = nc;
    }
    if (carry) t[0] ^= 0x87;
}

void XtsCommon(const Key256& key, u8* data, size_t size, u64 sector, size_t sector_size, bool decrypt) {
    Key128 k1, k2;
    std::memcpy(k1.data(), key.data(), 16);
    std::memcpy(k2.data(), key.data() + 16, 16);
    const Aes128 a1(k1), a2(k2);
    for (size_t off = 0; off + sector_size <= size; off += sector_size, ++sector) {
        u8 tweak[16];
        u64 s = sector;
        for (int i = 15; i >= 0; --i) {
            tweak[i] = static_cast<u8>(s & 0xFF);
            s >>= 8;
        }
        a2.EncryptBlock(tweak, tweak);
        for (size_t b = 0; b < sector_size; b += 16) {
            u8* blk = data + off + b;
            u8 tmp[16];
            for (int i = 0; i < 16; ++i) tmp[i] = blk[i] ^ tweak[i];
            if (decrypt) a1.DecryptBlock(tmp, tmp);
            else a1.EncryptBlock(tmp, tmp);
            for (int i = 0; i < 16; ++i) blk[i] = tmp[i] ^ tweak[i];
            GfDouble(tweak);
        }
    }
}
}  // namespace

Aes128::Aes128(const Key128& key) {
    const auto& t = T();
    std::memcpy(round_keys_.data(), key.data(), 16);
    u8 rcon = 1;
    for (int i = 16; i < 176; i += 4) {
        u8 tmp[4] = {round_keys_[i - 4], round_keys_[i - 3], round_keys_[i - 2], round_keys_[i - 1]};
        if (i % 16 == 0) {
            const u8 first = tmp[0];
            tmp[0] = static_cast<u8>(t.sbox[tmp[1]] ^ rcon);
            tmp[1] = t.sbox[tmp[2]];
            tmp[2] = t.sbox[tmp[3]];
            tmp[3] = t.sbox[first];
            rcon = Xtime(rcon);
        }
        for (int j = 0; j < 4; ++j) round_keys_[i + j] = round_keys_[i - 16 + j] ^ tmp[j];
    }
}

void Aes128::EncryptBlock(const u8 in[16], u8 out[16]) const {
    const auto& t = T();
    u8 s[16];
    for (int i = 0; i < 16; ++i) s[i] = in[i] ^ round_keys_[i];
    for (int round = 1; round <= 10; ++round) {
        u8 n[16];
        // SubBytes + ShiftRows (state is column-major: s[col*4 + row])
        for (int c = 0; c < 4; ++c)
            for (int r = 0; r < 4; ++r) n[c * 4 + r] = t.sbox[s[((c + r) % 4) * 4 + r]];
        if (round != 10) {
            for (int c = 0; c < 4; ++c) {
                u8* col = n + c * 4;
                const u8 a0 = col[0], a1 = col[1], a2 = col[2], a3 = col[3];
                col[0] = static_cast<u8>(Xtime(a0) ^ (Xtime(a1) ^ a1) ^ a2 ^ a3);
                col[1] = static_cast<u8>(a0 ^ Xtime(a1) ^ (Xtime(a2) ^ a2) ^ a3);
                col[2] = static_cast<u8>(a0 ^ a1 ^ Xtime(a2) ^ (Xtime(a3) ^ a3));
                col[3] = static_cast<u8>((Xtime(a0) ^ a0) ^ a1 ^ a2 ^ Xtime(a3));
            }
        }
        for (int i = 0; i < 16; ++i) s[i] = n[i] ^ round_keys_[round * 16 + i];
    }
    std::memcpy(out, s, 16);
}

void Aes128::DecryptBlock(const u8 in[16], u8 out[16]) const {
    const auto& t = T();
    u8 s[16];
    for (int i = 0; i < 16; ++i) s[i] = in[i] ^ round_keys_[160 + i];
    for (int round = 9; round >= 0; --round) {
        u8 n[16];
        // InvShiftRows + InvSubBytes
        for (int c = 0; c < 4; ++c)
            for (int r = 0; r < 4; ++r) n[((c + r) % 4) * 4 + r] = t.inv[s[c * 4 + r]];
        for (int i = 0; i < 16; ++i) n[i] ^= round_keys_[round * 16 + i];
        if (round != 0) {
            for (int c = 0; c < 4; ++c) {
                u8* col = n + c * 4;
                const u8 a0 = col[0], a1 = col[1], a2 = col[2], a3 = col[3];
                col[0] = static_cast<u8>(Mul(a0, 14) ^ Mul(a1, 11) ^ Mul(a2, 13) ^ Mul(a3, 9));
                col[1] = static_cast<u8>(Mul(a0, 9) ^ Mul(a1, 14) ^ Mul(a2, 11) ^ Mul(a3, 13));
                col[2] = static_cast<u8>(Mul(a0, 13) ^ Mul(a1, 9) ^ Mul(a2, 14) ^ Mul(a3, 11));
                col[3] = static_cast<u8>(Mul(a0, 11) ^ Mul(a1, 13) ^ Mul(a2, 9) ^ Mul(a3, 14));
            }
        }
        std::memcpy(s, n, 16);
    }
    std::memcpy(out, s, 16);
}

void EcbDecrypt(const Key128& key, u8* data, size_t size) {
    const Aes128 a(key);
    for (size_t i = 0; i + 16 <= size; i += 16) a.DecryptBlock(data + i, data + i);
}

void CtrTransform(const Key128& key, const u8 iv[16], u64 offset, u8* data, size_t size) {
    const Aes128 a(key);
    u8 ctr[16];
    std::memcpy(ctr, iv, 16);
    // add offset/16 to the big-endian counter
    u64 add = offset >> 4;
    for (int i = 15; i >= 0 && add; --i) {
        const unsigned v = ctr[i] + static_cast<unsigned>(add & 0xFF);
        ctr[i] = static_cast<u8>(v);
        add = (add >> 8) + (v >> 8);
    }
    for (size_t i = 0; i < size; i += 16) {
        u8 ks[16];
        a.EncryptBlock(ctr, ks);
        const size_t n = std::min<size_t>(16, size - i);
        for (size_t j = 0; j < n; ++j) data[i + j] ^= ks[j];
        for (int j = 15; j >= 0; --j)
            if (++ctr[j] != 0) break;
    }
}

void MakeNcaCtr(u64 section_ctr, u64 offset, u8 out[16]) {
    for (int i = 0; i < 8; ++i) out[i] = static_cast<u8>(section_ctr >> (56 - 8 * i));
    const u64 blk = offset >> 4;
    for (int i = 0; i < 8; ++i) out[8 + i] = static_cast<u8>(blk >> (56 - 8 * i));
}

void XtsDecrypt(const Key256& key, u8* data, size_t size, u64 first_sector, size_t sector_size) {
    XtsCommon(key, data, size, first_sector, sector_size, true);
}
void XtsEncrypt(const Key256& key, u8* data, size_t size, u64 first_sector, size_t sector_size) {
    XtsCommon(key, data, size, first_sector, sector_size, false);
}

bool ParseHex(const std::string& hex, std::vector<u8>& out) {
    out.clear();
    std::string h;
    for (char c : hex)
        if (!std::isspace(static_cast<unsigned char>(c))) h.push_back(c);
    if (h.size() % 2) return false;
    for (size_t i = 0; i < h.size(); i += 2) {
        auto nib = [](char c) -> int {
            if (c >= '0' && c <= '9') return c - '0';
            c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
            if (c >= 'a' && c <= 'f') return c - 'a' + 10;
            return -1;
        };
        const int a = nib(h[i]), b = nib(h[i + 1]);
        if (a < 0 || b < 0) return false;
        out.push_back(static_cast<u8>(a * 16 + b));
    }
    return true;
}

}  // namespace zp::crypto
