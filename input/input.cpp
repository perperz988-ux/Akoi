#include "input/input.h"

#include <cmath>
#include <sstream>

namespace zp::input {

namespace {
// Android KeyEvent codes
enum : int {
    KEYCODE_DPAD_UP = 19, KEYCODE_DPAD_DOWN = 20, KEYCODE_DPAD_LEFT = 21, KEYCODE_DPAD_RIGHT = 22,
    KEYCODE_BUTTON_A = 96, KEYCODE_BUTTON_B = 97, KEYCODE_BUTTON_X = 99, KEYCODE_BUTTON_Y = 100,
    KEYCODE_BUTTON_L1 = 102, KEYCODE_BUTTON_R1 = 103, KEYCODE_BUTTON_L2 = 104, KEYCODE_BUTTON_R2 = 105,
    KEYCODE_BUTTON_THUMBL = 106, KEYCODE_BUTTON_THUMBR = 107, KEYCODE_BUTTON_START = 108, KEYCODE_BUTTON_SELECT = 109,
};
s32 ToAxis(float v) { return static_cast<s32>(std::lround(std::fmax(-1.0f, std::fmin(1.0f, v)) * 32767.0f)); }
}  // namespace

const char* ButtonName(u32 b) {
    static const char* n[] = {"A", "B", "X", "Y", "L-Stick", "R-Stick", "L", "R", "ZL", "ZR",
                              "Plus", "Minus", "D-Left", "D-Up", "D-Right", "D-Down"};
    return b < ButtonCount ? n[b] : "?";
}

MappingProfile MappingProfile::AndroidDefault() {
    MappingProfile p;
    // Positional layout: the bottom face button on Xbox-style pads is Switch B.
    p.keys = {{KEYCODE_BUTTON_A, B}, {KEYCODE_BUTTON_B, A}, {KEYCODE_BUTTON_X, Y}, {KEYCODE_BUTTON_Y, X},
              {KEYCODE_BUTTON_L1, L}, {KEYCODE_BUTTON_R1, R}, {KEYCODE_BUTTON_L2, ZL}, {KEYCODE_BUTTON_R2, ZR},
              {KEYCODE_BUTTON_THUMBL, LStick}, {KEYCODE_BUTTON_THUMBR, RStick},
              {KEYCODE_BUTTON_START, Plus}, {KEYCODE_BUTTON_SELECT, Minus},
              {KEYCODE_DPAD_UP, DUp}, {KEYCODE_DPAD_DOWN, DDown}, {KEYCODE_DPAD_LEFT, DLeft}, {KEYCODE_DPAD_RIGHT, DRight}};
    // MotionEvent AXIS_X=0, AXIS_Y=1, AXIS_Z=11, AXIS_RZ=14 (Android Y axis grows downward)
    p.axes = {{0, {0, Axis::LeftX, false}}, {1, {1, Axis::LeftY, true}},
              {11, {11, Axis::RightX, false}}, {14, {14, Axis::RightY, true}}};
    return p;
}

void MappingProfile::BindKey(int code, u32 button) {
    UnbindButton(button);
    keys[code] = button;
}

void MappingProfile::UnbindButton(u32 button) {
    for (auto it = keys.begin(); it != keys.end();)
        it = it->second == button ? keys.erase(it) : std::next(it);
}

int MappingProfile::KeyFor(u32 button) const {
    for (auto& [k, b] : keys)
        if (b == button) return k;
    return -1;
}

bool MappingProfile::Lookup(int code, u32& button) const {
    auto it = keys.find(code);
    if (it == keys.end()) return false;
    button = it->second;
    return true;
}

std::string MappingProfile::Serialize() const {
    std::ostringstream o;
    o << "deadzone=" << deadzone << "\n";
    for (auto& [k, b] : keys) o << "key." << k << "=" << b << "\n";
    for (auto& [a, bnd] : axes) o << "axis." << a << "=" << static_cast<u32>(bnd.target) << "," << (bnd.invert ? 1 : 0) << "\n";
    return o.str();
}

bool MappingProfile::Parse(const std::string& text) {
    std::istringstream in(text);
    std::string line;
    MappingProfile p;
    p.keys.clear();
    p.axes.clear();
    bool any = false;
    while (std::getline(in, line)) {
        const auto eq = line.find('=');
        if (eq == std::string::npos) continue;
        const std::string k = line.substr(0, eq), v = line.substr(eq + 1);
        try {
            if (k == "deadzone") p.deadzone = std::stof(v);
            else if (k.rfind("key.", 0) == 0) { p.keys[std::stoi(k.substr(4))] = static_cast<u32>(std::stoul(v)); any = true; }
            else if (k.rfind("axis.", 0) == 0) {
                const int a = std::stoi(k.substr(5));
                const auto comma = v.find(',');
                AxisBinding b{a, static_cast<Axis>(std::stoul(v.substr(0, comma))), comma != std::string::npos && v.substr(comma + 1) == "1"};
                p.axes[a] = b;
            }
        } catch (...) {
            return false;
        }
    }
    if (!any) return false;
    *this = p;
    return true;
}

void InputManager::OnKey(int code, bool pressed) {
    if (pressed) last_key_ = code;
    std::lock_guard lk(mutex_);
    u32 b;
    if (!profile_.Lookup(code, b)) return;
    if (pressed) state_.buttons |= 1ULL << b;
    else state_.buttons &= ~(1ULL << b);
}

void InputManager::OnAxis(int axis, float v) {
    std::lock_guard lk(mutex_);
    auto set_digital = [&](u32 button, bool on) {
        if (on) digital_from_axes_ |= 1ULL << button;
        else digital_from_axes_ &= ~(1ULL << button);
    };
    if (axis == profile_.trigger_left_axis) { set_digital(ZL, v > profile_.trigger_threshold); return; }
    if (axis == profile_.trigger_right_axis) { set_digital(ZR, v > profile_.trigger_threshold); return; }
    if (axis == profile_.hat_x_axis) { set_digital(DLeft, v < -0.5f); set_digital(DRight, v > 0.5f); return; }
    if (axis == profile_.hat_y_axis) { set_digital(DUp, v < -0.5f); set_digital(DDown, v > 0.5f); return; }
    auto it = profile_.axes.find(axis);
    if (it == profile_.axes.end()) return;
    if (std::fabs(v) < profile_.deadzone) v = 0;
    if (it->second.invert) v = -v;
    state_.axes[static_cast<u32>(it->second.target)] = ToAxis(v);
}

void InputManager::SetButton(u32 button, bool pressed) {
    if (button >= ButtonCount) return;
    std::lock_guard lk(mutex_);
    if (pressed) state_.buttons |= 1ULL << button;
    else state_.buttons &= ~(1ULL << button);
}

void InputManager::SetStick(Axis a, float v) {
    std::lock_guard lk(mutex_);
    state_.axes[static_cast<u32>(a)] = ToAxis(v);
}

void InputManager::SetTouch(bool active, s32 x, s32 y) {
    std::lock_guard lk(mutex_);
    state_.touch_active = active;
    state_.touch_x = x;
    state_.touch_y = y;
}

ControllerState InputManager::Snapshot() const {
    std::lock_guard lk(mutex_);
    ControllerState s = state_;
    s.buttons |= digital_from_axes_;
    return s;
}

void InputManager::SetProfile(const MappingProfile& p) {
    std::lock_guard lk(mutex_);
    profile_ = p;
}

MappingProfile InputManager::Profile() const {
    std::lock_guard lk(mutex_);
    return profile_;
}

}  // namespace zp::input
