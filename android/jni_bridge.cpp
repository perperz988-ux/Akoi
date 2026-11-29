// ZperSwitch - JNI bridge between the Kotlin UI and the C++ emulator core.
#include <jni.h>

#include <android/native_window_jni.h>
#include <unistd.h>

#include <atomic>
#include <cstdio>
#include <fstream>
#include <memory>
#include <mutex>
#include <thread>

#include "audio/aaudio_sink.h"
#include "common/log.h"
#include "core/system.h"
#include "gpu/vulkan/vk_presenter.h"

using namespace zp;

namespace {
System* g_sys = nullptr;
audio::AAudioSink g_audio;

struct PresenterThread {
    std::mutex mutex;
    std::thread thread;
    std::atomic<bool> run{false};
    ANativeWindow* window = nullptr;
    std::string error;
    std::string device_info;
    std::atomic<bool> options_dirty{false};
} g_present;

std::string J2S(JNIEnv* env, jstring s) {
    if (!s) return {};
    const char* c = env->GetStringUTFChars(s, nullptr);
    std::string r(c);
    env->ReleaseStringUTFChars(s, c);
    return r;
}
jstring S2J(JNIEnv* env, const std::string& s) { return env->NewStringUTF(s.c_str()); }

gpu::vk::PresenterOptions OptionsFromConfig() {
    const Config& c = g_sys->ActiveConfig();
    gpu::vk::PresenterOptions o;
    o.vsync = c.vsync;
    o.prefer_mailbox = c.vulkan_mailbox;
    o.linear_filter = c.texture_filter == 1;
    o.validation = c.vulkan_validation;
    o.scale = c.resolution_scale;
    o.pipeline_cache_path = c.shader_cache ? g_sys->Layout().ShaderCacheDir() + "/vk_pipeline.bin" : "";
    return o;
}

void PresenterLoop(ANativeWindow* window) {
    gpu::vk::VkPresenter presenter;
    std::string err;
    if (!presenter.Init(window, OptionsFromConfig(), &err)) {
        std::lock_guard lk(g_present.mutex);
        g_present.error = "Vulkan initialisation failed: " + err;
        LOG_ERROR("Vulkan", "%s", g_present.error.c_str());
        return;
    }
    {
        std::lock_guard lk(g_present.mutex);
        g_present.device_info = presenter.DeviceInfo();
        g_present.error.clear();
    }
    gpu::Frame frame;
    while (g_present.run) {
        if (g_present.options_dirty.exchange(false)) presenter.SetOptions(OptionsFromConfig());
        // Nothing new: the swapchain keeps showing the last presented frame.
        if (!g_sys->Frames().WaitForFrame(frame, 50)) continue;
        presenter.Present(frame);
        if (presenter.GpuTimeValid()) g_sys->Perf().SetGpuTime(presenter.LastGpuMs());
    }
    presenter.Shutdown();
}

void StopPresenter() {
    g_present.run = false;
    if (g_present.thread.joinable()) g_present.thread.join();
    if (g_present.window) {
        ANativeWindow_release(g_present.window);
        g_present.window = nullptr;
    }
}

std::string ResultString(const loader::LoadResult& r) {
    if (r.ok()) return "OK";
    return std::string("ERR:") + loader::LoadStatusName(r.status) + ":" + r.message;
}
}  // namespace

#define JNI(ret, name) extern "C" JNIEXPORT ret JNICALL Java_com_zperswitch_emu_NativeLib_##name

JNI(jboolean, init)(JNIEnv* env, jobject, jstring root) {
    if (!g_sys) g_sys = new System();
    const bool ok = g_sys->SetDataRoot(J2S(env, root));
    g_sys->ApplyConfig(g_sys->GlobalConfig());
    return ok;
}

JNI(jstring, systemStatus)(JNIEnv* env, jobject) {
    const auto& k = g_sys->Keys();
    const auto& f = g_sys->Firmware();
    std::string s = "keys=" + std::to_string(k.Count()) + "\nheader_key=" + (k.HasHeaderKey() ? "1" : "0") +
                    "\ntitle_keys=" + std::to_string(k.TitleKeyCount()) + "\nfirmware_present=" + (f.present ? "1" : "0") +
                    "\nfirmware_summary=" + f.summary + "\ndata_root=" + g_sys->Layout().Root();
    return S2J(env, s);
}

JNI(void, reloadSystemFiles)(JNIEnv*, jobject) { g_sys->ReloadSystemComponents(); }

JNI(jstring, probeFile)(JNIEnv* env, jobject, jint fd, jstring name, jstring icon_path) {
    auto file = std::make_shared<fs::FdFile>(dup(fd), J2S(env, name));
    const auto md = g_sys->Probe(file);
    if (!md.icon.empty()) {
        std::ofstream o(J2S(env, icon_path), std::ios::binary | std::ios::trunc);
        o.write(reinterpret_cast<const char*>(md.icon.data()), static_cast<std::streamsize>(md.icon.size()));
    }
    std::string s = std::string(loader::FileTypeName(md.type)) + "\n" + md.title + "\n" + md.publisher + "\n" + md.version +
                    "\n" + fs::Hex16(md.title_id) + "\n" + (md.needs_keys ? "1" : "0") + "\n" + (md.icon.empty() ? "0" : "1");
    return S2J(env, s);
}

JNI(jstring, loadGame)(JNIEnv* env, jobject, jint fd, jstring name, jstring key) {
    auto file = std::make_shared<fs::FdFile>(fd, J2S(env, name));  // takes ownership of the detached fd
    return S2J(env, ResultString(g_sys->Load(file, J2S(env, key))));
}

JNI(jstring, loadSelfTest)(JNIEnv* env, jobject) { return S2J(env, ResultString(g_sys->LoadSelfTest())); }

JNI(jboolean, start)(JNIEnv*, jobject) {
    if (g_sys->ActiveConfig().audio_enabled) g_audio.Start(&g_sys->Mixer());
    return g_sys->Start();
}
JNI(void, pause)(JNIEnv*, jobject) { g_sys->Pause(); }
JNI(void, resume)(JNIEnv*, jobject) { g_sys->Resume(); }
JNI(void, stop)(JNIEnv*, jobject) {
    g_sys->Stop();
    g_audio.Stop();
}
JNI(jint, state)(JNIEnv*, jobject) { return static_cast<jint>(g_sys->State()); }
JNI(jstring, statusMessage)(JNIEnv* env, jobject) { return S2J(env, g_sys->StatusMessage()); }
JNI(jstring, crashLogPath)(JNIEnv* env, jobject) { return S2J(env, g_sys->LastCrashLogPath()); }

JNI(void, surfaceChanged)(JNIEnv* env, jobject, jobject surface) {
    StopPresenter();
    g_present.window = ANativeWindow_fromSurface(env, surface);
    if (!g_present.window) return;
    g_present.run = true;
    ANativeWindow* w = g_present.window;
    g_present.thread = std::thread([w] { PresenterLoop(w); });
}
JNI(void, surfaceDestroyed)(JNIEnv*, jobject) { StopPresenter(); }
JNI(jstring, presenterError)(JNIEnv* env, jobject) {
    std::lock_guard lk(g_present.mutex);
    return S2J(env, g_present.error);
}
JNI(jstring, vulkanInfo)(JNIEnv* env, jobject) {
    std::lock_guard lk(g_present.mutex);
    return S2J(env, g_present.device_info.empty() ? "(Vulkan device is initialised when a game is running)" : g_present.device_info);
}

// ---- configuration ----
JNI(jstring, getGlobalConfig)(JNIEnv* env, jobject) { return S2J(env, g_sys->GlobalConfig().Serialize()); }
JNI(void, setGlobalConfig)(JNIEnv* env, jobject, jstring text) {
    g_sys->GlobalConfig().Apply(J2S(env, text));
    g_sys->SaveGlobalConfig();
    g_sys->ApplyConfig(g_sys->GlobalConfig());
    g_present.options_dirty = true;
}
JNI(jstring, gameConfigPath)(JNIEnv* env, jobject, jstring key) { return S2J(env, g_sys->GameConfigPath(J2S(env, key))); }

// ---- input ----
JNI(void, onKey)(JNIEnv*, jobject, jint code, jboolean down) { g_sys->Input().OnKey(code, down); }
JNI(void, onAxis)(JNIEnv*, jobject, jint axis, jfloat v) { g_sys->Input().OnAxis(axis, v); }
JNI(void, setButton)(JNIEnv*, jobject, jint b, jboolean down) { g_sys->Input().SetButton(static_cast<u32>(b), down); }
JNI(void, setStick)(JNIEnv*, jobject, jint axis, jfloat v) { g_sys->Input().SetStick(static_cast<input::Axis>(axis), v); }
JNI(void, setTouch)(JNIEnv*, jobject, jboolean active, jint x, jint y) { g_sys->Input().SetTouch(active, x, y); }
JNI(jstring, getMapping)(JNIEnv* env, jobject) { return S2J(env, g_sys->Input().Profile().Serialize()); }
JNI(jboolean, setMapping)(JNIEnv* env, jobject, jstring text) {
    input::MappingProfile p;
    if (!p.Parse(J2S(env, text))) return false;
    g_sys->Input().SetProfile(p);
    return true;
}
JNI(void, bindKey)(JNIEnv*, jobject, jint code, jint button) {
    auto p = g_sys->Input().Profile();
    p.BindKey(code, static_cast<u32>(button));
    g_sys->Input().SetProfile(p);
}
JNI(void, resetMapping)(JNIEnv*, jobject) { g_sys->Input().SetProfile(input::MappingProfile::AndroidDefault()); }

// ---- performance ----
JNI(jdoubleArray, perfStats)(JNIEnv* env, jobject) {
    const auto s = g_sys->Perf().Snapshot();
    const auto a = g_sys->Mixer().Stats();
    const double v[] = {s.fps, s.frame_time_ms, s.emu_cpu_usage, s.gpu_usage, s.gpu_time_valid ? 1.0 : 0.0, s.gpu_time_ms,
                        s.guest_mips, static_cast<double>(s.guest_ram_bytes), static_cast<double>(s.host_rss_bytes),
                        static_cast<double>(s.frames), static_cast<double>(s.svc_calls), static_cast<double>(s.jit_blocks),
                        s.jit_hit_rate, static_cast<double>(a.underruns), g_audio.LatencyMs(), s.frame_time_max_ms};
    jdoubleArray arr = env->NewDoubleArray(sizeof v / sizeof v[0]);
    env->SetDoubleArrayRegion(arr, 0, sizeof v / sizeof v[0], v);
    return arr;
}

// ---- developer tools ----
JNI(jstring, cpuRegisters)(JNIEnv* env, jobject) {
    const auto st = g_sys->CpuSnapshot();
    std::string out;
    char b[96];
    for (int i = 0; i < 31; ++i) {
        std::snprintf(b, sizeof b, "X%-2d %016llx%s", i, (unsigned long long)st.x[i], i % 2 ? "\n" : "   ");
        out += b;
    }
    std::snprintf(b, sizeof b, "\nSP  %016llx   PC  %016llx\nNZCV %c%c%c%c  FPCR %08x  FPSR %08x\n", (unsigned long long)st.sp,
                  (unsigned long long)st.pc, (st.nzcv >> 31) & 1 ? 'N' : '-', (st.nzcv >> 30) & 1 ? 'Z' : '-',
                  (st.nzcv >> 29) & 1 ? 'C' : '-', (st.nzcv >> 28) & 1 ? 'V' : '-', st.fpcr, st.fpsr);
    out += b;
    std::snprintf(b, sizeof b, "TPIDRRO %016llx\nretired %llu\n", (unsigned long long)st.tpidrro_el0,
                  (unsigned long long)st.instructions_retired);
    out += b;
    for (int i = 0; i < 8; ++i) {
        std::snprintf(b, sizeof b, "Q%-2d %016llx%016llx\n", i, (unsigned long long)st.v[i].hi, (unsigned long long)st.v[i].lo);
        out += b;
    }
    return S2J(env, out);
}
JNI(jlong, programCounter)(JNIEnv*, jobject) { return static_cast<jlong>(g_sys->CpuSnapshot().pc); }
JNI(jstring, disassemble)(JNIEnv* env, jobject, jlong addr, jint n) { return S2J(env, g_sys->Disassembly(addr, n)); }
JNI(jstring, memoryDump)(JNIEnv* env, jobject, jlong addr, jint n) { return S2J(env, g_sys->MemoryDump(addr, n)); }
JNI(jstring, memoryRegions)(JNIEnv* env, jobject) { return S2J(env, g_sys->RegionsDescription()); }
JNI(jstring, threads)(JNIEnv* env, jobject) { return S2J(env, g_sys->ThreadsDescription()); }
JNI(jstring, instructionTrace)(JNIEnv* env, jobject, jint n) { return S2J(env, g_sys->TraceDescription(n)); }
JNI(jstring, gpuInfo)(JNIEnv* env, jobject) { return S2J(env, g_sys->GpuDescription()); }
JNI(void, setInstructionLogging)(JNIEnv*, jobject, jboolean on) { g_sys->SetInstructionLogging(on); }
JNI(jboolean, step)(JNIEnv*, jobject, jint n) { return g_sys->StepInstructions(n); }
JNI(void, addBreakpoint)(JNIEnv*, jobject, jlong a) { g_sys->AddBreakpoint(a); }
JNI(void, removeBreakpoint)(JNIEnv*, jobject, jlong a) { g_sys->RemoveBreakpoint(a); }
JNI(jstring, recentLog)(JNIEnv* env, jobject, jint n) {
    std::string out;
    for (auto& l : log::Recent(n)) out += l + "\n";
    return S2J(env, out);
}
JNI(jstring, guestOutput)(JNIEnv* env, jobject) { return S2J(env, g_sys->GuestDebugOutput()); }
JNI(jstring, testReports)(JNIEnv* env, jobject) {
    std::string out;
    for (auto& t : g_sys->TestReports())
        out += std::to_string(t.id) + "|" + (t.passed ? "1" : "0") + "|" + std::to_string(t.detail) + "\n";
    return S2J(env, out);
}

// ---- save states ----
JNI(jstring, saveState)(JNIEnv* env, jobject, jint slot) {
    std::string err;
    return S2J(env, g_sys->SaveState(slot, &err) ? "" : (err.empty() ? "save failed" : err));
}
JNI(jstring, loadState)(JNIEnv* env, jobject, jint slot) {
    std::string err;
    return S2J(env, g_sys->LoadState(slot, &err) ? "" : (err.empty() ? "load failed" : err));
}
