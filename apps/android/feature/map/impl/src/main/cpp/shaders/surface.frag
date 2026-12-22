#version 450

// Tap feedback (MapSurfaceImpulse.kt): the finished frame, resampled through a warp. Runs only while
// an impulse is live. The web's SURFACE_FS (map-renderer-webgl.ts), in Vulkan's frame space, whose
// y points down where GL's points up: the centres come in y down, and the light from the top left
// is (-1, -1) here where the web's is (-1, 1).
layout(set = 0, binding = 0) uniform sampler2D u_scene;

layout(push_constant) uniform Surface {
    // xy: centre in surface px, z: press radius in surface px, w: ripple progress or press depth.
    vec4 imp[4];
    // 0 = ripple, 1 = press, by impulse.
    vec4 kind;
    // xy: the frame's size in px, z: px to the dp, w: how many impulses.
    vec4 view;
} s;

layout(location = 0) out vec4 outColor;

// MapSurfaceImpulse.kt's RIPPLE_MAX_RADIUS_DP, RIPPLE_WIDTH_DP, RIPPLE_AMPLITUDE_DP, PRESS_PULL and
// PRESS_SHADE.
const float RIPPLE_MAX_RADIUS = 90.0;
const float RIPPLE_WIDTH = 14.0;
const float RIPPLE_AMPLITUDE = 2.0;
const float PRESS_PULL = 0.16;
const float PRESS_SHADE = 0.1;
const float PI = 3.14159265;
const vec2 LIGHT = vec2(-0.70710678, -0.70710678);

void main() {
    vec2 p = gl_FragCoord.xy;
    float dpr = s.view.z;
    int count = int(s.view.w);
    vec2 offset = vec2(0.0);
    float light = 0.0;
    for (int i = 0; i < 4; i++) {
        if (i >= count) break;
        vec2 d = p - s.imp[i].xy;
        float amount = s.imp[i].w;
        if (s.kind[i] < 0.5) {
            float dist = length(d);
            float x = (dist - RIPPLE_MAX_RADIUS * dpr * amount) / (RIPPLE_WIDTH * dpr);
            float fade = (1.0 - amount) * (1.0 - amount);
            if (dist > 0.0) offset += (d / dist) * sin(x * PI) * exp(-x * x) * RIPPLE_AMPLITUDE * dpr * fade;
        } else {
            float r = s.imp[i].z;
            float g = exp(-dot(d, d) / (r * r));
            offset += d * PRESS_PULL * amount * g;
            // Height is -amount * g, so its slope points outward; the wall facing away from a top-left light darkens.
            light -= dot(2.0 * amount * g * d / r, LIGHT) * PRESS_SHADE;
            light -= 0.35 * PRESS_SHADE * amount * g;
        }
    }
    vec3 col = texture(u_scene, (p + offset) / s.view.xy).rgb;
    col = light >= 0.0 ? mix(col, vec3(1.0), light) : col * (1.0 + light);
    outColor = vec4(col, 1.0);
}
