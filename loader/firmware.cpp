#include "loader/firmware.h"

#include "filesystem/vfs.h"
#include "loader/nca.h"

namespace zp::loader {

FirmwareStatus ScanFirmware(const std::string& dir, const KeyManager& keys) {
    FirmwareStatus st;
    fs::HostDirectory d(dir);
    for (const auto& name : d.List()) {
        if (!fs::EndsWithNoCase(name, ".nca")) continue;
        ++st.nca_count;
        if (keys.HasHeaderKey() && !st.system_version_found) {
            if (auto f = d.Open(name)) {
                std::string err;
                if (auto nca = Nca::Open(f, keys, &err); nca && nca->ProgramId() == 0x0100000000000809ULL)
                    st.system_version_found = true;
            }
        }
    }
    st.present = st.nca_count > 0;
    if (!st.present) st.summary = "No firmware provided";
    else if (!keys.HasHeaderKey()) st.summary = std::to_string(st.nca_count) + " NCAs (keys needed to verify)";
    else st.summary = std::to_string(st.nca_count) + " NCAs, SystemVersion " +
                      (st.system_version_found ? "found" : "NOT found");
    return st;
}

}  // namespace zp::loader
