#include "loader/keys.h"

#include <cctype>
#include <cstdio>
#include <fstream>
#include <sstream>

#include "common/log.h"

namespace zp::loader {

namespace {
std::string Trim(const std::string& s) {
    size_t a = 0, b = s.size();
    while (a < b && std::isspace(static_cast<unsigned char>(s[a]))) ++a;
    while (b > a && std::isspace(static_cast<unsigned char>(s[b - 1]))) --b;
    return s.substr(a, b - a);
}
std::string Lower(std::string s) {
    for (auto& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return s;
}
template <typename F>
size_t ParseLines(const std::string& text, F&& fn) {
    std::istringstream in(text);
    std::string line;
    size_t n = 0;
    while (std::getline(in, line)) {
        const auto eq = line.find('=');
        if (eq == std::string::npos || line[0] == '#' || line[0] == ';') continue;
        std::vector<u8> v;
        if (!crypto::ParseHex(Trim(line.substr(eq + 1)), v)) continue;
        if (fn(Lower(Trim(line.substr(0, eq))), v)) ++n;
    }
    return n;
}
std::string ReadText(const std::string& path) {
    std::ifstream f(path);
    if (!f) return {};
    std::stringstream ss;
    ss << f.rdbuf();
    return ss.str();
}
}  // namespace

size_t KeyManager::LoadProdKeys(const std::string& text) {
    return ParseLines(text, [&](const std::string& name, const std::vector<u8>& v) {
        keys_[name] = v;
        if (name == "header_key" && v.size() == 32) {
            crypto::Key256 k;
            std::memcpy(k.data(), v.data(), 32);
            header_key_ = k;
        }
        return true;
    });
}

size_t KeyManager::LoadTitleKeys(const std::string& text) {
    return ParseLines(text, [&](const std::string& name, const std::vector<u8>& v) {
        if (name.size() != 32 || v.size() != 16) return false;
        crypto::Key128 k;
        std::memcpy(k.data(), v.data(), 16);
        title_keys_[name] = k;
        return true;
    });
}

bool KeyManager::LoadFromDirectory(const std::string& dir) {
    const size_t p = LoadProdKeys(ReadText(dir + "/prod.keys"));
    const size_t t = LoadTitleKeys(ReadText(dir + "/title.keys"));
    LOG_INFO("Keys", "loaded %zu keys and %zu title keys from %s", p, t, dir.c_str());
    return p > 0;
}

void KeyManager::Clear() {
    keys_.clear();
    title_keys_.clear();
    header_key_.reset();
}

std::optional<crypto::Key128> KeyManager::Get128(const std::string& name) const {
    auto it = keys_.find(name);
    if (it == keys_.end() || it->second.size() != 16) return std::nullopt;
    crypto::Key128 k;
    std::memcpy(k.data(), it->second.data(), 16);
    return k;
}

std::optional<crypto::Key128> KeyManager::KeyAreaKey(unsigned kind, unsigned gen) const {
    static const char* kinds[] = {"application", "ocean", "system"};
    if (kind > 2) return std::nullopt;
    char name[64];
    std::snprintf(name, sizeof name, "key_area_key_%s_%02x", kinds[kind], gen);
    return Get128(name);
}

std::optional<crypto::Key128> KeyManager::TitleKek(unsigned gen) const {
    char name[32];
    std::snprintf(name, sizeof name, "titlekek_%02x", gen);
    return Get128(name);
}

std::optional<crypto::Key128> KeyManager::TitleKey(const u8 rights_id[16]) const {
    char hex[33];
    for (int i = 0; i < 16; ++i) std::snprintf(hex + i * 2, 3, "%02x", rights_id[i]);
    auto it = title_keys_.find(hex);
    if (it == title_keys_.end()) return std::nullopt;
    return it->second;
}

}  // namespace zp::loader
