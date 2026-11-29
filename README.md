# ZperSwitch

An experimental, from-scratch Nintendo Switch emulator foundation for **Android ARM64**
(C++20 core, Kotlin UI, CMake + Gradle, Vulkan presentation, AAudio output).

> ZperSwitch does **not** include, download or distribute Nintendo firmware, games,
> encryption keys or any other proprietary files. Users must provide their own legally
> obtained dumps. If a required component is missing the app shows:
> *"Required system components are missing. Please provide legally obtained files."*

## What actually works today

| Area | Status |
|---|---|
| ARM64 CPU | ✅ A64 integer ISA used at EL0 (data processing, branches, all load/store forms incl. pairs + exclusives, system registers, DC ZVA/IC), scalar FP (S/D arithmetic, FMA, conversions, compares), Advanced SIMD subset (MOVI/MVNI/ORR/BIC imm, DUP/INS/UMOV/SMOV, vector logic, integer ADD/SUB/CMEQ/CMTST). Unimplemented encodings trap as *Undefined* with the exact word reported. |
| Execution tiers | ✅ Tier 0 interpreter, ✅ Tier 1 translation cache (pre-decoded basic blocks, page write-watch invalidation). ⏳ Tier 2 native JIT: interface (`NativeBackend`) only. |
| Memory | ✅ 39-bit guest address space, 2-level page table with packed permissions, fast paths, faults, aliasing, regions for `svcQueryMemory`, exclusive monitor, lazily committed host memory. |
| Kernel (HLE) | ✅ heap, memory query/map, threads + priority round-robin scheduler, sleep/timeouts, mutex/condvar arbitration, thread waits, ticks, TLS, GetInfo, Break, debug output. ⏳ IPC services (sm, fs, hid, vi, nvdrv, audren…) are **not** implemented: requests are logged and fail. |
| Loader | ✅ NRO (+ASET/NACP title & icon), ✅ NSO (LZ4), ✅ NCA header (AES-XTS) / key area / title keys / AES-CTR ExeFS, ✅ NSP (PFS0), ✅ XCI (HFS0 secure partition). ⏳ RomFS, BKTR updates. |
| GPU | ✅ Pushbuffer method decoding, subchannel binding, engine register files, software test raster engine, frame queue, Vulkan presenter (blit, filtering, VSync/MAILBOX/IMMEDIATE, timestamps, persistent pipeline cache). ⏳ Maxwell 3D/compute execution and shader translation (SPH decoder + shader cache exist; translator returns *not implemented*). |
| Audio | ✅ lock-free ring, mixer (voices, resampling, clipping), AAudio low-latency stream with reconnect. ⏳ audren/audout services. |
| Input | ✅ touch overlay, Bluetooth/USB gamepads via Android InputDevice, sticks, triggers, D-pad hats, rebindable mapping. ⏳ hid service/shared memory. |
| Save system | ✅ global + per-game config, user save directories, save states (threads + full address space), crash logs. |
| Developer mode | ✅ registers, disassembly, step, breakpoints, memory viewer, regions, threads, instruction log, GPU info, perf counters, logs, crash logs. |

**Realistic expectation:** the built-in self-test and simple homebrew that only use raw
SVCs run end-to-end. libnx homebrew and commercial games stop at the first IPC service
call with a clear message, because the HLE services are the next milestone.

## Layout

```
android/      Gradle project (Kotlin UI) + jni_bridge.cpp
cpu/          decoder, interpreter, translation cache, CPU core
memory/       address space / page tables
gpu/          command processor, frame queue, shader/, vulkan/ presenter
audio/        mixer, ring buffer, AAudio sink
input/        controller state + mapping
kernel/       HLE Horizon kernel, ZDBG test-device SVCs
filesystem/   VFS, PFS0/HFS0, save-data layout
loader/       NRO/NSO/NCA/NSP/XCI, AES, keys, firmware scan
debug/        perf counters, hexdump
core/         System orchestration, configuration, save states
shaders/      host GLSL for future presenter pipelines
tests/        host test suite + original synthetic homebrew (assembler + self-test NRO)
```

## Building

Host tests (Linux/macOS):

```sh
cmake -S . -B build -G Ninja && cmake --build build && ./build/zptests
```

Android APK (needs SDK 35, NDK 27.2.12479018, CMake 3.22.1):

```sh
cd android && ./gradlew assembleRelease
```

CI (`.github/workflows/zperswitch.yml`) runs the host tests, builds the ARM64 APKs and
publishes them as the `zperswitch-dev` pre-release.

## The self-test

`tests/homebrew/selftest_program.cpp` assembles an original NRO at runtime that checks
13 CPU/memory behaviours, then renders a CPU gradient plus GPU-command rectangles,
plays a square wave (pitch rises while **A** is held), moves a square with the stick or
D-pad and exits on **Plus+Minus**. Green squares = passed tests, red = failed.
It talks to the emulator through the ZperSwitch-only *ZDBG* SVCs (0x80–0x85) — see
`kernel/zdbg.h`; real software never uses them.
