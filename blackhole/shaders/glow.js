// The two steps that make the glow around the disk.
import { DISK } from './disk.js';

// a small copy of the picture without its streaks: what the glow around it is made from
export const MEAN = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uA, uB; uniform float uStep;
out vec4 o;
${DISK}
vec3 one(ivec2 at) {
  vec4 a = texelFetch(uA, at, 0), b = texelFetch(uB, at, 0);
  vec3 c = vec3(0.0); float through = 1.0;
  if (a.x > 0.0) c += layer(a.x, b.x, a.y - front(), vec2(0.1, 0.0), 0.0, through);
  if (a.z > 0.0) c += layer(a.z, b.y, a.w - front(), vec2(0.1, 0.0), 1.0, through);
  return c + through * b.a * tint(5.0);
}
void main() {
  vec3 c = vec3(0.0);
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) c += one(ivec2((floor(gl_FragCoord.xy) + (vec2(i, j) + (vec2(j, i) + 0.5) / 4.0) / 4.0) * uStep));
  c /= 16.0;
  float l = dot(c, vec3(0.3, 0.6, 0.1));
  o = vec4(mix(c * 0.25, vec3(l), smoothstep(1.0, 8.0, l)), 1.0);   // light strong enough to burn out glows white
}`;

// a soft blur, used to shrink the glow picture step by step and then add the steps back together
export const BLUR = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uT, uBase; uniform vec2 uSize, uTexel; uniform float uMix; uniform vec3 uGain;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize, s = uTexel;
  vec4 c = texture(uT, uv) * 4.0;
  c += (texture(uT, uv + vec2(s.x, 0.0)) + texture(uT, uv - vec2(s.x, 0.0)) + texture(uT, uv + vec2(0.0, s.y)) + texture(uT, uv - vec2(0.0, s.y))) * 2.0;
  c += texture(uT, uv + s) + texture(uT, uv - s) + texture(uT, uv + vec2(s.x, -s.y)) + texture(uT, uv + vec2(-s.x, s.y));
  o = uMix * c / 16.0 + vec4(uGain, 1.0) * texture(uBase, uv);
}`;
