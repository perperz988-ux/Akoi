#version 450
// Fullscreen-triangle presentation vertex shader (for the planned
// pipeline-based presenter; the current presenter uses vkCmdBlitImage).
layout(location = 0) out vec2 v_uv;
layout(push_constant) uniform Push { vec4 rect; } pc;  // x, y, w, h in NDC
void main() {
    vec2 pos = vec2((gl_VertexIndex << 1) & 2, gl_VertexIndex & 2);
    v_uv = pos;
    gl_Position = vec4(pc.rect.xy + pos * pc.rect.zw, 0.0, 1.0);
}
