#include <cstring>

#include "common/log.h"
#include "tests/test.h"

namespace zp::test {
std::vector<Case>& Registry() {
    static std::vector<Case> r;
    return r;
}
int g_failures = 0;
}  // namespace zp::test

int main(int argc, char** argv) {
    zp::log::SetMinLevel(zp::log::Level::Error);
    const char* filter = argc > 1 ? argv[1] : nullptr;
    int run = 0, failed_cases = 0;
    for (auto& c : zp::test::Registry()) {
        const std::string full = std::string(c.suite) + "." + c.name;
        if (filter && full.find(filter) == std::string::npos) continue;
        const int before = zp::test::g_failures;
        std::printf("[ RUN  ] %s\n", full.c_str());
        c.fn();
        ++run;
        if (zp::test::g_failures != before) {
            ++failed_cases;
            std::printf("[ FAIL ] %s\n", full.c_str());
        } else {
            std::printf("[  OK  ] %s\n", full.c_str());
        }
    }
    std::printf("\n%d test cases, %d failed, %d failed expectations\n", run, failed_cases, zp::test::g_failures);
    return failed_cases ? 1 : 0;
}
