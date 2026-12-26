/**
 * Shaders for the dots. Add the quad corner in clip space, so dots stay round at any tilt and
 * shrink with distance.
 */

/** The field. Wordmark cells are the same dots, only brighter. */
export const FIELD_VS = /* glsl */ `#version 300 es
in vec2 a_quad;
in vec3 a_offset;
in float a_isLogo;    // 0/1
uniform mat4 u_viewProj;
uniform vec2 u_proj;
uniform float u_radius;
uniform float u_logoMix; // 0..1 wordmark reveal
out vec2 v_quad;
out float v_logo;
void main() {
  v_logo = a_isLogo * u_logoMix;
  vec4 clip = u_viewProj * vec4(a_offset, 1.0);
  // Grow lit cells; alpha alone can't make them stand out.
  float r = u_radius * mix(1.0, 2.1, v_logo);
  clip.xy += a_quad * r * u_proj;
  v_quad = a_quad;
  gl_Position = clip;
}
`

export const FIELD_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_quad;
in float v_logo;
uniform vec3 u_color;
uniform vec3 u_logoColor;
out vec4 outColor;
void main() {
  float d = length(v_quad);
  float alpha = 1.0 - smoothstep(0.85, 1.0, d);
  if (alpha <= 0.001) discard;
  vec3 color = mix(u_color, u_logoColor, v_logo);
  float a = clamp(alpha, 0.0, 1.0);
  outColor = vec4(color * a, a);
}
`

/** Line dots: colour, draw-in order and highlight. */
export const DOT_VS = /* glsl */ `#version 300 es
in vec2 a_quad;
in vec3 a_offset;
in vec3 a_color;
in float a_radius;
in float a_order;      // 0..1 along the line
in float a_isHighlight; // 0/1
uniform mat4 u_viewProj;
uniform vec2 u_proj;
uniform float u_progress;     // 0..1 draw-in
uniform float u_highlightMix; // 0..1 topology emphasis
uniform float u_muteMix;      // 0..1 greys the map in the jpm beat
out vec2 v_quad;
out vec3 v_color;
out float v_alpha;
void main() {
  // Appears once u_progress passes a_order * 0.85.
  float reveal = clamp((u_progress - a_order * 0.85) / 0.15, 0.0, 1.0);
  // Dim the rest, brighten the highlighted.
  float dim = mix(1.0, mix(0.3, 1.0, a_isHighlight), u_highlightMix);
  float bright = mix(1.0, mix(1.0, 1.4, a_isHighlight), u_highlightMix);
  float lum = dot(a_color, vec3(0.299, 0.587, 0.114));
  v_color = mix(a_color * bright, vec3(lum) * 0.55, u_muteMix);
  v_alpha = 0.95 * reveal * dim * mix(1.0, 0.8, u_muteMix);

  vec4 clip = u_viewProj * vec4(a_offset, 1.0);
  // Highlighted dots grow a little.
  float r = a_radius * mix(1.0, mix(1.0, 1.25, a_isHighlight), u_highlightMix);
  clip.xy += a_quad * r * u_proj;
  v_quad = a_quad;
  gl_Position = clip;
}
`

export const DOT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_quad;
in vec3 v_color;
in float v_alpha;
out vec4 outColor;
void main() {
  if (v_alpha <= 0.001) discard;
  float d = length(v_quad);
  float a = (1.0 - smoothstep(0.8, 1.0, d)) * v_alpha;
  if (a <= 0.001) discard;
  outColor = vec4(v_color * a, a);
}
`

/** Stations, interchanges included. */
export const STATION_VS = /* glsl */ `#version 300 es
in vec2 a_quad;
in vec3 a_offset;
in float a_radius;
in float a_isHighlight;
uniform mat4 u_viewProj;
uniform vec2 u_proj;
uniform float u_progress;
uniform float u_highlightMix;
out vec2 v_quad;
out float v_alpha;
out float v_emphasis;
void main() {
  float dim = mix(1.0, mix(0.35, 1.0, a_isHighlight), u_highlightMix);
  v_alpha = 0.9 * clamp(u_progress, 0.0, 1.0) * dim;
  v_emphasis = a_isHighlight * u_highlightMix;

  vec4 clip = u_viewProj * vec4(a_offset, 1.0);
  float r = a_radius * mix(1.0, mix(1.0, 1.2, a_isHighlight), u_highlightMix);
  clip.xy += a_quad * r * u_proj;
  v_quad = a_quad;
  gl_Position = clip;
}
`

export const STATION_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_quad;
in float v_alpha;
in float v_emphasis;
uniform vec3 u_stationColor; // solid dot color
out vec4 outColor;
void main() {
  if (v_alpha <= 0.001) discard;
  float d = length(v_quad);
  float disc = 1.0 - smoothstep(0.82, 1.0, d);
  if (disc <= 0.001) discard;

  // Whiten the middle of highlighted stations.
  vec3 color = mix(u_stationColor, vec3(1.0), v_emphasis * 0.3 * (1.0 - smoothstep(0.0, 0.6, d)));
  float a = disc * v_alpha;
  outColor = vec4(color * a, a);
}
`

/** Trains, with a soft glow. */
export const TRAIN_VS = /* glsl */ `#version 300 es
in vec2 a_quad;
in vec3 a_offset;
in vec3 a_color;
uniform mat4 u_viewProj;
uniform vec2 u_proj;
uniform float u_radius;
out vec2 v_quad;
out vec3 v_color;
void main() {
  vec4 clip = u_viewProj * vec4(a_offset, 1.0);
  // Room for the glow.
  clip.xy += a_quad * u_radius * 2.3 * u_proj;
  v_quad = a_quad;
  v_color = a_color;
  gl_Position = clip;
}
`

export const TRAIN_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_quad;
in vec3 v_color;
uniform float u_fade; // 0 during the jpm beat
out vec4 outColor;
void main() {
  float d = length(v_quad);
  // A solid middle with a glow.
  float core = 1.0 - smoothstep(0.40, 0.46, d);
  float glow = exp(-d * 3.2) * 0.3;
  float a = clamp(core + glow, 0.0, 1.0) * u_fade;
  if (a <= 0.002) discard;
  outColor = vec4(v_color * a, a);
}
`

/**
 * The JPM structure. Lerp each dot from the flat map (a_flat) to 3D (a_solid). Draw nothing at
 * morph 0, and start out grey.
 */
export const JPM_VS = /* glsl */ `#version 300 es
in vec2 a_quad;
in vec3 a_flat;
in vec3 a_solid;
in vec3 a_color;
in float a_radius;
in float a_level;      // 0..1 height rank of the SOLID position
uniform mat4 u_viewProj;
uniform vec2 u_proj;
uniform float u_morph; // 0..1, eased CPU-side toward the scroll-driven target
out vec2 v_quad;
out vec3 v_color;
out float v_alpha;
void main() {
  // Stagger the unfold by level: low parts move first, the LRT deck last.
  float e = smoothstep(0.0, 1.0, clamp(u_morph * 1.25 - a_level * 0.25, 0.0, 1.0));
  vec3 p = mix(a_flat, a_solid, e);

  float aIn = smoothstep(0.0, 0.15, u_morph);
  float sat = smoothstep(0.10, 0.60, u_morph);
  v_color = mix(vec3(0.290, 0.318, 0.376), a_color, sat);
  v_alpha = 0.95 * aIn;

  vec4 clip = u_viewProj * vec4(p, 1.0);
  clip.xy += a_quad * a_radius * u_proj;
  v_quad = a_quad;
  gl_Position = clip;
}
`

export const JPM_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_quad;
in vec3 v_color;
in float v_alpha;
out vec4 outColor;
void main() {
  if (v_alpha <= 0.001) discard;
  float d = length(v_quad);
  float a = (1.0 - smoothstep(0.8, 1.0, d)) * v_alpha;
  if (a <= 0.001) discard;
  outColor = vec4(v_color * a, a);
}
`
