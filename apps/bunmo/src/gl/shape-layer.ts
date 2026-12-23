/**
 * Capsules, discs and rings as distance fields, sharp at any zoom. An inner
 * radius of -1 makes square ends, and -2 a hairline; an outer one below zero
 * is a plain triangle.
 */
export const SHAPE_VS = `#version 300 es
in vec2 a_quad;
in vec4 a_axis;
in vec2 a_radii;
in vec4 a_color;
uniform mat3 u_matrix;
uniform float u_soft; // world units per half pixel of softening
out vec2 v_at;
flat out vec4 v_axis;
flat out vec2 v_radii;
flat out vec4 v_color;
void main() {
  vec2 axis = a_axis.zw - a_axis.xy;
  float len = length(axis);
  vec2 dir = len > 0.0 ? axis / len : vec2(1.0, 0.0);
  float reach = (a_radii.y < -1.5 ? u_soft : a_radii.x) + u_soft * 2.0;
  v_at = a_radii.x < 0.0 ? a_quad : (a_axis.xy + a_axis.zw) * 0.5 + dir * a_quad.x * (len * 0.5 + reach) + vec2(-dir.y, dir.x) * a_quad.y * reach;
  gl_Position = vec4((u_matrix * vec3(v_at, 1.0)).xy, 0.0, 1.0);
  v_axis = a_axis;
  v_radii = a_radii;
  v_color = a_color;
}`

export const SHAPE_FS = `#version 300 es
precision highp float;
in vec2 v_at;
flat in vec4 v_axis;
flat in vec2 v_radii;
flat in vec4 v_color;
uniform float u_soft;
out vec4 color;
void main() {
  if (v_radii.x < 0.0) {
    color = vec4(v_color.rgb * v_color.a, v_color.a);
    return;
  }
  vec2 ab = v_axis.zw - v_axis.xy;
  vec2 ap = v_at - v_axis.xy;
  float l2 = dot(ab, ab);
  float t = l2 > 0.0 ? clamp(dot(ap, ab) / l2, 0.0, 1.0) : 0.0;
  float d = length(ap - ab * t);
  float alpha = 1.0 - smoothstep(-u_soft, u_soft, d - (v_radii.y < -1.5 ? u_soft : v_radii.x));
  if (v_radii.y < -1.5) alpha *= min(1.0, v_radii.x / u_soft);
  else if (v_radii.y < 0.0) {
    float len = sqrt(l2);
    vec2 dir = len > 0.0 ? ab / len : vec2(1.0, 0.0);
    float along = abs(dot(ap, dir) - len * 0.5) - len * 0.5;
    float across = abs(dot(ap, vec2(-dir.y, dir.x))) - v_radii.x;
    alpha = (1.0 - smoothstep(-u_soft, u_soft, along)) * (1.0 - smoothstep(-u_soft, u_soft, across));
  }
  if (v_radii.y > 0.0) alpha *= smoothstep(-u_soft, u_soft, d - v_radii.y);
  alpha *= v_color.a;
  if (alpha <= 0.0) discard;
  color = vec4(v_color.rgb * alpha, alpha);
}`

/** The snapping grid, as dots. */
export const GRID_VS = `#version 300 es
in vec2 a_quad;
uniform mat3 u_inverse;
out vec2 v_at;
void main() {
  v_at = (u_inverse * vec3(a_quad, 1.0)).xy;
  gl_Position = vec4(a_quad, 0.0, 1.0);
}`

export const GRID_FS = `#version 300 es
precision highp float;
in vec2 v_at;
uniform float u_step;
uniform float u_pixel; // world units per pixel
out vec4 color;
void main() {
  vec2 off = abs(v_at - round(v_at / u_step) * u_step);
  float alpha = (1.0 - smoothstep(0.9, 1.7, length(off) / u_pixel)) * 0.32;
  if (alpha <= 0.0) discard;
  color = vec4(vec3(0.42, 0.47, 0.54) * alpha, alpha);
}`
