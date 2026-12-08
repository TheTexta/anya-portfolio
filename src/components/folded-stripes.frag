// Procedural folded sheet. The only sampled texture is the H1's glyph mask.
uniform float uTime;
uniform vec4 uFoldSeed;
uniform vec2 uBufferSize;
uniform vec2 uVisibleArea;
uniform vec2 uPointer;
uniform float uHover;
uniform sampler2D uLettering;
uniform vec4 uHeadingRect;
varying vec2 vUv;
varying vec2 vScreenUv;
const float TAU = 6.2831853;
const vec3 PINK = vec3(1.0, 0.34, 0.57);
const vec3 SCARLET = vec3(0.92, 0.005, 0.14);
const vec3 VIOLET = vec3(0.61, 0.015, 0.60);

float glyphCoverage() {
  vec2 uv = (vScreenUv - uHeadingRect.xy) / uHeadingRect.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 0.0;
  return texture2D(uLettering, vec2(uv.x, 1.0 - uv.y)).a;
}

float stripeCoordinate(vec2 uv, float t) {
  float x = uv.x - 0.5;
  float y = uv.y;
  float spine = 0.422 + 0.064*uFoldSeed.y
              + 0.065*sin(5.8*x + 0.3 + 1.2*uFoldSeed.x + 0.19*sin(t))
              + 0.032*sin(11.0*x - 1.1 + uFoldSeed.z);
  float d = y - spine;
  float fold = 1.15 * (2.0 / (1.0 + exp(-2.0*d/(0.17 + 0.035*uFoldSeed.w))) - 1.0);
  vec2 left = (uv - vec2(0.22 + 0.17*uFoldSeed.z, 0.46 + 0.07*uFoldSeed.x + 0.012*sin(t))) / vec2(0.22 + 0.06*uFoldSeed.w, 0.12);
  vec2 right = (uv - vec2(0.80 + 0.16*uFoldSeed.w, 0.43 + 0.08*uFoldSeed.y + 0.013*cos(t))) / vec2(0.19, 0.11 + 0.03*uFoldSeed.z);
  fold += (0.31 + 0.07*uFoldSeed.y)*exp(-dot(left,left)) - (0.24 + 0.06*uFoldSeed.x)*exp(-dot(right,right));
  fold += 0.090*sin(13.0*x - 22.0*y + 0.2*cos(t))*exp(-d*d/0.034);
  fold += 0.055*sin(9.3*y + 3.4*x + 0.35*sin(t));
  return x + fold;
}

void main() {
  vec2 offsetPx = (vUv - uPointer) * uBufferSize;
  vec2 viewportPx = uBufferSize * uVisibleArea;
  float radiusPx = 0.23 * min(viewportPx.x, viewportPx.y);
  float hover = uHover * (1.0 - smoothstep(0.0, radiusPx, length(offsetPx)));
  float phase = 25.0*stripeCoordinate(vUv, uTime) + 0.5*hover;
  float angle = TAU*phase;
  float footprint = fwidth(phase);
  float edge = clamp(1.7*footprint, 0.09, 0.72);

  float redShift = 0.22*sin(0.91*uTime - 4.0*vUv.x);
  float pinkShift = 0.18*sin(0.71*uTime + 5.0*vUv.y);
  float violetShift = 0.36*sin(0.58*uTime + 3.0*vUv.x + 4.0*vUv.y);
  float red = smoothstep(-edge, edge, cos(angle + redShift) + 0.03);
  float pink = (1.0 - red) * (0.94 + 0.06*cos(angle + pinkShift));
  float fringe = smoothstep(-edge, edge, cos(angle - 1.95 + violetShift) - 0.48);
  float margin = min(vUv.y, 1.0 - vUv.y);
  float border = smoothstep(0.040, 0.045, margin) * (1.0 - smoothstep(0.076, 0.081, margin));
  float violetFade = 0.25 + 0.75*smoothstep(-0.4, 0.6, sin(14.0*vUv.y - 7.0*vUv.x + violetShift));
  float violet = max(0.78*border, fringe*violetFade*smoothstep(0.04, 0.10, margin));

  // Keep the ink proportions before optical compression merges the fine bands.
  vec3 weights = vec3(pink*(1.0 - violet), 1.0 - pink, pink*violet);
  vec3 print = mat3(PINK, SCARLET, VIOLET) * weights;
  vec2 printGradient = vec2(dFdx(phase), dFdy(phase))*uBufferSize/vec2(682.0, 1200.0);
  float undersampled = smoothstep(0.36, 0.68, footprint);
  float fade = max(smoothstep(0.065, 0.38, length(printGradient)), undersampled);
  print = mix(print, vec3(0.88, 0.048, 0.34), fade);

  // Three-stop negative: pink → violet, scarlet → pink, violet → scarlet.
  // Remapping the ink weights preserves transitions that nearest-RGB rounding loses.
  vec3 negative = mat3(VIOLET, PINK, SCARLET) * weights;
  negative = mix(negative, 0.5*(VIOLET + PINK), undersampled);
  float overprint = 0.42*weights.z*(1.0 - fade);
  vec3 nameInk = mix(negative, VIOLET, overprint);
  gl_FragColor = vec4(mix(print, nameInk, glyphCoverage()), 1.0);
}
