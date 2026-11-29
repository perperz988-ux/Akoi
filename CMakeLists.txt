cmake_minimum_required(VERSION 3.18)
project(ZperSwitch CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

# ---------------------------------------------------------------------------
# zpcore: the portable emulator core (no Android dependencies)
# ---------------------------------------------------------------------------
add_library(zpcore STATIC
  common/log.cpp
  memory/address_space.cpp
  cpu/decoder.cpp
  cpu/interpreter.cpp
  cpu/translation_cache.cpp
  cpu/cpu_core.cpp
  kernel/kernel.cpp
  filesystem/vfs.cpp
  filesystem/partition_fs.cpp
  filesystem/save_data.cpp
  loader/crypto.cpp
  loader/keys.cpp
  loader/nca.cpp
  loader/firmware.cpp
  loader/nro_nso.cpp
  loader/loader.cpp
  gpu/framebuffer_queue.cpp
  gpu/command_processor.cpp
  gpu/shader/shader_translator.cpp
  audio/audio.cpp
  input/input.cpp
  debug/perf.cpp
  core/config.cpp
  core/system.cpp
  tests/homebrew/arm64_assembler.cpp
  tests/homebrew/selftest_program.cpp
)
target_include_directories(zpcore PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
target_compile_options(zpcore PRIVATE -Wall -Wextra -Wno-unused-parameter)
find_package(Threads REQUIRED)
target_link_libraries(zpcore PUBLIC Threads::Threads)
if(ANDROID)
  target_link_libraries(zpcore PUBLIC log)
endif()

# ---------------------------------------------------------------------------
# Host unit/integration tests (not built for Android)
# ---------------------------------------------------------------------------
option(ZP_BUILD_TESTS "Build host tests" ON)
if(ZP_BUILD_TESTS AND NOT ANDROID)
  enable_testing()
  add_executable(zptests
    tests/test_main.cpp
    tests/test_cpu.cpp
    tests/test_memory.cpp
    tests/test_loader.cpp
    tests/test_gpu.cpp
    tests/test_audio_input.cpp
    tests/test_system.cpp
  )
  target_link_libraries(zptests PRIVATE zpcore)
  add_test(NAME zptests COMMAND zptests)
endif()
