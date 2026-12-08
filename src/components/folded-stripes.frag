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
  // The mask is rasterised at drawing-buffer scale. Implicit mip selection across
  // the bounds check can bleed distant glyphs into an otherwise transparent edge.
  return textureLod(uLettering, vec2(uv.x, 1.0 - uv.y), 0.0).a;
}

#ifdef MARBLED_INK
mat2 inkRotation(float angle) {
  float c = cos(angle), s = sin(angle);
  return mat2(c, s, -s, c);
}

// Pull a patch of dye around a centre. The turn falls away outside the patch,
// stretching its boundaries into tapered ribbons rather than concentric rings.
vec2 pullInk(vec2 uv, vec2 centre, vec2 radii, float turn) {
  vec2 p = (uv - centre) / radii;
  float angle = turn * exp(-dot(p, p));
  return centre + radii * (inkRotation(angle) * p);
}

#ifdef DISC_FINISH
vec3 discHighlight(vec3 ink, float level, float hover) {
  // Concentric tracks extend from a hub just outside the print. Use paper
  // proportions so they remain circular when the viewport crops the sheet.
  vec2 radial = (vUv - vec2(-0.16, 0.30 + 0.09*uFoldSeed.y)) * vec2(682.0/1200.0, 1.0);
  float radius = length(radial);
  float track = 215.0 * radius;
  float resolved = 1.0 - smoothstep(0.22, 0.5, fwidth(track));
  float grooves = resolved * cos(TAU*track);

  // The marbling bends one reflection shared by the paper and its palette negative.
  float tilt = 0.54 + 0.32*sin(6.7*level) + 0.19*sin(0.24*uTime + uFoldSeed.x)
             + 0.12*hover;
  float sweep = dot(radial/radius, vec2(-sin(tilt), cos(tilt)));
  // Only pale ink catches the light. Keep the colour split within the glint.
  float brightness = dot(ink, vec3(0.2126, 0.7152, 0.0722));
  float highlight = smoothstep(0.37, 0.49, brightness);
  vec3 offset = (sweep - vec3(0.018, 0.0, -0.018)) / 0.045;
  return exp(-offset*offset) * highlight * (0.58 + 0.025*grooves);
}
#endif

vec3 marbledInk(float hover) {
  float drift = sin(0.21*uTime);
  vec2 uv = vUv + hover * vec2(0.018, -0.012);
  // Keep one pull in each half, but let them trade breadth, position and handedness.
  vec2 lowerCentre = vec2(0.33, 0.30) + vec2(0.25, 0.14)*uFoldSeed.xy;
  vec2 upperCentre = vec2(0.60, 0.72) + vec2(0.26, 0.15)*uFoldSeed.zw;
  vec2 lowerRadii = vec2(0.46, 0.23) + vec2(0.14, 0.09)*uFoldSeed.zw;
  vec2 upperRadii = vec2(0.49, 0.25) - vec2(0.15, 0.09)*uFoldSeed.xy;
  float handedness = uFoldSeed.x < 0.0 ? -1.0 : 1.0;
  vec2 dye = pullInk(uv, lowerCentre, lowerRadii, handedness*(2.65 + 2.15*uFoldSeed.z + 0.28*drift));
  dye = pullInk(dye, upperCentre, upperRadii, handedness*(-2.9 + 2.0*uFoldSeed.y + 0.31*drift));
  // Some sheets get a third curl where the streams meet; others keep that area open.
  vec2 meeting = vec2(0.5) + vec2(0.30, 0.13)*uFoldSeed.yx;
  dye = pullInk(dye, meeting, vec2(0.36, 0.21), 3.4*uFoldSeed.z*abs(uFoldSeed.z));
  dye = 0.5 + inkRotation(1.4*uFoldSeed.w) * (dye - 0.5);
  float level = dye.x + 0.63*dye.y + 0.10*sin(7.4*dye.y + 0.19*uTime);

  // Two pigment boundaries and a diffuse wash; all three follow the same pull.
  float pool = smoothstep(-0.80, 0.72, sin(8.6*level - 0.5));
  float bleed = smoothstep(-0.65, 0.80, sin(7.0*dye.y + 2.4*dye.x));
  float feather = fwidth(level);
  float vein = (1.0 - smoothstep(0.004, 0.014 + 0.047*bleed + feather, abs(level - 0.99))) * (1.0 - 0.72*bleed);
  float lip = 1.0 - smoothstep(0.003, 0.022 + feather, abs(level - 0.59));
  float blush = 0.72*exp(-85.0*pow(abs(level - 1.23), 2.0)) + 0.24*bleed;
  vec3 violet = vec3(0.69, 0.07, 0.76), red = vec3(0.95, 0.055, 0.23);
  vec3 rose = vec3(1.0, 0.36, 0.56), indigo = vec3(0.48, 0.10, 0.70);
  vec3 ink = mix(mix(violet, red, pool), rose, blush);
  ink = mix(ink, red, lip);
  vec3 negative = mix(mix(rose, violet, pool), red, blush);

#ifdef DISC_FINISH
  // Remap every paper pigment, including the red lip (red → violet).
  // C keeps its original palette; D's negative follows the complete ink field.
  negative = mix(negative, violet, lip);
#endif
  ink = mix(ink, indigo, vein);
  negative = mix(negative, rose, vein);
#ifdef DISC_FINISH
  // Derive the light from the unmasked paper, never from the glyph's remapped
  // brightness. The same colour split, tracks and sweep continue through letters.
  vec3 glint = discHighlight(ink, level, hover);
  ink = mix(ink, vec3(1.0, 0.98, 1.0), glint);
  // The pearly stop also has a palette negative, so the brightest glint stays ink.
  negative = mix(negative, indigo, glint);
#endif
  vec3 print = mix(ink, negative, glyphCoverage());
  // Fixed to the paper rather than the moving dye so the grain never flickers.
  vec2 paper = floor(vUv * vec2(682.0, 1200.0));
  float grain = fract(52.9829189 * fract(dot(paper, vec2(0.06711056, 0.00583715)))) - 0.5;
  return print + (0.035 + 0.030*bleed)*grain;
}
#endif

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

#ifdef INFRARED_PINK
float layerHeat(vec2 phases) {
  // Slightly different pitches make the soft bands merge and separate along the fold.
  return 0.5 + dot(cos(phases), vec2(0.28, 0.22));
}

vec2 emission(vec2 phases) {
  float heat = layerHeat(phases);
  return smoothstep(0.57, 0.91, vec2(heat, 1.0 - heat));
}

vec3 infraredInk(float heat, float bloom, vec3 highlight) {
  vec3 ink = mix(vec3(0.75, 0.08, 0.46), vec3(0.98, 0.25, 0.57), smoothstep(0.02, 0.40, heat));
  ink = mix(ink, vec3(0.99, 0.48, 0.66), smoothstep(0.28, 0.59, heat));
  // Tint the light itself: saturated bands keep their colour at the edge of a halo.
  return mix(ink, highlight, smoothstep(0.51, 1.0, heat + 0.22*bloom));
}

vec3 infraredPrint(float angle, float footprint, vec2 viewportPx) {
  vec2 phases = vec2(angle + 0.45*sin(7.0*vUv.y + 0.2*uTime),
                     0.87*angle + 2.8*sin(9.0*vUv.y - 4.0*vUv.x + 0.17*uTime));
  // Blur just the emissive ridges across their normal, in the existing draw pass.
  // The second emission channel is the same treatment for the name's negative.
  vec2 dx = dFdx(phases), dy = dFdy(phases);
  vec2 normal = vec2(dx.x, dy.x);
  normal /= max(length(normal), 0.0001);
  vec2 tap = (dx*normal.x + dy*normal.y) * clamp(0.007*min(viewportPx.x, viewportPx.y), 2.0, 7.0);
  vec2 bloom = 0.40*emission(phases)
             + 0.24*(emission(phases - tap) + emission(phases + tap))
             + 0.06*(emission(phases - 2.0*tap) + emission(phases + 2.0*tap));

  // Where individual lines get too fine to resolve, retain the broad interference pattern.
  float compressed = smoothstep(0.18, 0.66, footprint);
  float envelope = 0.43 + 0.17*cos(phases.x - phases.y);
  float heat = mix(layerHeat(phases), envelope, compressed);
  bloom = mix(bloom, vec2(0.14), compressed);
  float warmth = smoothstep(-0.8, 0.8, sin(6.0*vUv.y + 3.0*vUv.x + 0.12*uTime));
  vec3 highlight = mix(vec3(0.96, 0.82, 0.99), vec3(0.99, 0.97, 0.92), warmth);
  return mix(infraredInk(heat, bloom.x, highlight), infraredInk(1.0 - heat, bloom.y, highlight), glyphCoverage());
}
#endif

void main() {
  vec2 offsetPx = (vUv - uPointer) * uBufferSize;
  vec2 viewportPx = uBufferSize * uVisibleArea;
  float radiusPx = 0.23 * min(viewportPx.x, viewportPx.y);
  float hover = uHover * (1.0 - smoothstep(0.0, radiusPx, length(offsetPx)));
#ifdef MARBLED_INK
  gl_FragColor = vec4(marbledInk(hover), 1.0);
#else
  float phase = 25.0*stripeCoordinate(vUv, uTime) + 0.5*hover - 0.25*uTime;
  float angle = TAU*phase;
  float footprint = fwidth(phase);
#ifdef INFRARED_PINK
  gl_FragColor = vec4(infraredPrint(angle, footprint, viewportPx), 1.0);
#else
  float edge = clamp(1.7*footprint, 0.09, 0.72);

  float redShift = 0.22*sin(0.91*uTime - 4.0*vUv.x);
  float pinkShift = 0.18*sin(0.71*uTime + 5.0*vUv.y);
  float violetShift = 0.36*sin(0.58*uTime + 3.0*vUv.x + 4.0*vUv.y);
  float red = smoothstep(-edge, edge, cos(angle + redShift) + 0.03);
  float pink = (1.0 - red) * (0.94 + 0.06*cos(angle + pinkShift));
  float fringe = smoothstep(-edge, edge, cos(angle - 1.95 + violetShift) - 0.48);
  float margin = min(vScreenUv.y, 1.0 - vScreenUv.y);
  // Soften the violet towards the frame without cutting off the individual lines.
  float edgeFade = mix(0.45, 1.0, smoothstep(0.0, 0.10, margin));
  float violetFade = 0.25 + 0.75*smoothstep(-0.4, 0.6, sin(14.0*vUv.y - 7.0*vUv.x + violetShift));
  float violet = fringe*violetFade*edgeFade;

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
#endif
#endif
}
