// ZperSwitch - input: controller state, host->guest mapping, touch.
// Bluetooth and USB controllers both arrive through Android's InputDevice
// API as key codes + motion axes; the mapping layer here is platform-neutral.
// STATUS: state/mapping implemented and exposed to test programs; the hid
// IPC service + shared memory layout used by real software is NOT yet.
#pragma once
#include <atomic>
#include <map>
#include <mutex>
#include <string>

#include "common/types.h"

namespace zp::input {

// Bit positions follow the Switch HID npad button layout.
enum Button : u32 {
    A = 0, B, X, Y, LStick, RStick, L, R, ZL, ZR, Plus, Minus, DLeft, DUp, DRight, DDown,
    ButtonCount
};
const char* ButtonName(u32 b);

enum class Axis : u32 { LeftX, LeftY, RightX, RightY, Count };

struct ControllerState {
    u64 buttons = 0;
    s32 axes[4] = {};  // -32768..32767, +Y = up
    bool touch_active = false;
    s32 touch_x = 0, touch_y = 0;  // in 1280x720 guest space
};

struct AxisBinding {
    int host_axis = -1;
    Axis target = Axis::LeftX;
    bool invert = false;
};

class MappingProfile {
public:
    static MappingProfile AndroidDefault();
    void BindKey(int host_keycode, u32 button);
    void UnbindButton(u32 button);
    int KeyFor(u32 button) const;
    bool Lookup(int host_keycode, u32& button) const;
    std::string Serialize() const;
    bool Parse(const std::string& text);

    std::map<int, u32> keys;
    std::map<int, AxisBinding> axes;  // host axis id -> binding
    int trigger_left_axis = 17, trigger_right_axis = 18;  // AXIS_LTRIGGER / AXIS_RTRIGGER
    int hat_x_axis = 15, hat_y_axis = 16;
    float deadzone = 0.12f;
    float trigger_threshold = 0.5f;
};

class InputManager {
public:
    InputManager() : profile_(MappingProfile::AndroidDefault()) {}
    // Host events
    void OnKey(int keycode, bool pressed);
    void OnAxis(int axis, float value);  // value -1..1
    void SetButton(u32 button, bool pressed);  // touch overlay
    void SetStick(Axis a, float value);
    void SetTouch(bool active, s32 x, s32 y);

    ControllerState Snapshot() const;
    void SetProfile(const MappingProfile& p);
    MappingProfile Profile() const;
    int LastHostKey() const { return last_key_; }

private:
    mutable std::mutex mutex_;
    MappingProfile profile_;
    ControllerState state_;
    u64 digital_from_axes_ = 0;
    std::atomic<int> last_key_{-1};
};

}  // namespace zp::input
