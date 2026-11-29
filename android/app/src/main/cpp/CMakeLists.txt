cmake_minimum_required(VERSION 3.18)
project(zperswitch_android CXX)

# Repository root holds the portable core (cpu/, memory/, gpu/, ...).
get_filename_component(ZP_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../../../.." ABSOLUTE)
set(ZP_BUILD_TESTS OFF CACHE BOOL "" FORCE)
add_subdirectory(${ZP_ROOT} zpcore_build)

add_library(zperswitch SHARED
  ${ZP_ROOT}/android/jni_bridge.cpp
  ${ZP_ROOT}/gpu/vulkan/vk_presenter.cpp
  ${ZP_ROOT}/audio/aaudio_sink.cpp
)
target_include_directories(zperswitch PRIVATE ${ZP_ROOT})
target_compile_definitions(zperswitch PRIVATE VK_USE_PLATFORM_ANDROID_KHR)
target_compile_options(zperswitch PRIVATE -Wall -Wno-unused-parameter)
target_link_libraries(zperswitch zpcore vulkan aaudio android log)
