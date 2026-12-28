/** MSDF text. A halo is the same glyph with its edge moved outward. */
export const TEXT_VS = `#version 300 es
in vec2 a_position;
in vec2 a_uv;
in vec4 a_color;
in float a_expand;
uniform mat3 u_matrix;
out vec2 v_uv;
flat out vec4 v_color;
flat out float v_expand;
void main() {
  gl_Position = vec4((u_matrix * vec3(a_position, 1.0)).xy, 0.0, 1.0);
  v_uv = a_uv;
  v_color = a_color;
  v_expand = a_expand;
}`

export const TEXT_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
flat in vec4 v_color;
flat in float v_expand;
uniform sampler2D u_atlas;
uniform float u_range;
out vec4 color;
void main() {
  vec3 s = texture(u_atlas, v_uv).rgb;
  float sd = max(min(s.r, s.g), min(max(s.r, s.g), s.b)) - 0.5;
  vec2 unit = vec2(u_range) / vec2(textureSize(u_atlas, 0));
  float pixels = max(0.5 * dot(unit, vec2(1.0) / fwidth(v_uv)), 1.0);
  float alpha = clamp((sd + v_expand) * pixels + 0.5, 0.0, 1.0) * v_color.a;
  if (alpha <= 0.0) discard;
  color = vec4(v_color.rgb * alpha, alpha);
}`
