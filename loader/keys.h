// ZperSwitch - user-provided key store (prod.keys / title.keys text format).
// ZperSwitch never ships or downloads keys; users supply their own dumps.
#pragma once
#include <map>
#include <optional>
#include <string>

#include "loader/crypto.h"

namespace zp::loader {

class KeyManager {
public:
    // Parse "name = hex" lines. Returns number of keys read.
    size_t LoadProdKeys(const std::string& text);
    size_t LoadTitleKeys(const std::string& text);
    bool LoadFromDirectory(const std::string& dir);
    void Clear();

    bool HasHeaderKey() const { return header_key_.has_value(); }
    std::optional<crypto::Key256> HeaderKey() const { return header_key_; }
    // kind: 0 application, 1 ocean, 2 system
    std::optional<crypto::Key128> KeyAreaKey(unsigned kind, unsigned generation) const;
    std::optional<crypto::Key128> TitleKek(unsigned generation) const;
    std::optional<crypto::Key128> TitleKey(const u8 rights_id[16]) const;
    size_t Count() const { return keys_.size(); }
    size_t TitleKeyCount() const { return title_keys_.size(); }

private:
    std::optional<crypto::Key128> Get128(const std::string& name) const;
    std::map<std::string, std::vector<u8>> keys_;
    std::map<std::string, crypto::Key128> title_keys_;
    std::optional<crypto::Key256> header_key_;
};

}  // namespace zp::loader
