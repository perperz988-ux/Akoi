// ZperSwitch - tiny self-contained test framework (no external dependencies).
#pragma once
#include <cstdio>
#include <functional>
#include <string>
#include <vector>

namespace zp::test {

struct Case {
    const char* suite;
    const char* name;
    std::function<void()> fn;
};
std::vector<Case>& Registry();
extern int g_failures;

struct Registrar {
    Registrar(const char* s, const char* n, std::function<void()> f) { Registry().push_back({s, n, std::move(f)}); }
};

}  // namespace zp::test

#define ZP_CAT2(a, b) a##b
#define ZP_CAT(a, b) ZP_CAT2(a, b)
#define TEST(suite, name)                                                                  \
    static void suite##_##name();                                                          \
    static ::zp::test::Registrar ZP_CAT(reg_, __LINE__)(#suite, #name, suite##_##name);    \
    static void suite##_##name()

#define EXPECT_TRUE(c)                                                                     \
    do {                                                                                   \
        if (!(c)) {                                                                        \
            std::printf("    FAILED %s:%d: %s\n", __FILE__, __LINE__, #c);                \
            ++::zp::test::g_failures;                                                      \
        }                                                                                  \
    } while (0)
#define EXPECT_EQ(a, b)                                                                    \
    do {                                                                                   \
        auto _va = (a);                                                                    \
        auto _vb = (b);                                                                    \
        if (!(_va == _vb)) {                                                               \
            std::printf("    FAILED %s:%d: %s == %s (0x%llx vs 0x%llx)\n", __FILE__, __LINE__, #a, #b, \
                        (unsigned long long)_va, (unsigned long long)_vb);                 \
            ++::zp::test::g_failures;                                                      \
        }                                                                                  \
    } while (0)
#define ASSERT_TRUE(c)                                                                     \
    do {                                                                                   \
        if (!(c)) {                                                                        \
            std::printf("    FAILED %s:%d: %s (fatal)\n", __FILE__, __LINE__, #c);        \
            ++::zp::test::g_failures;                                                      \
            return;                                                                        \
        }                                                                                  \
    } while (0)
