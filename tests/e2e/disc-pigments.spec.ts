import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";

test.use({launchOptions: {args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]}});

const fragment = await readFile(new URL("../../src/components/folded-stripes.frag", import.meta.url), "utf8");

// Independently remap the complete pigment weights, but reuse the actual light
// field instead of duplicating its math. Its mask independence is checked below.
const start = fragment.indexOf("  vec3 ink = mix(");
const end = fragment.indexOf("  // Fixed to the paper", start);
if (start < 0 || end < 0) throw new Error("Cannot locate the marbled pigment block");
const reference = fragment.slice(0, start) + `
  vec3 violet = vec3(176, 18, 194)/255.0, red = vec3(242, 14, 59)/255.0;
  vec3 rose = vec3(255, 92, 143)/255.0, indigo = vec3(122, 26, 179)/255.0;
  vec4 weights = vec4((1.0 - pool)*(1.0 - blush), pool*(1.0 - blush), blush, 0.0);
  weights *= 1.0 - lip;
  weights.y += lip;
  weights *= 1.0 - vein;
  weights.w = vein;
  vec3 paperInk = mat4x3(violet, red, rose, indigo) * weights;
  vec3 nameInk = mat4x3(rose, violet, red, rose) * weights;

  float grooves;
  vec3 glint = discHighlight(paperInk, level, hover, grooves);
  vec3 print = mix(mix(paperInk, vec3(255, 250, 255)/255.0, glint), mix(nameInk, indigo, glint), glyphCoverage());
` + fragment.slice(end);
const grainReturn = "  return print + (0.035 + 0.030*bleed)*grain;";
if (!fragment.includes(grainReturn)) throw new Error("Cannot locate the final grain mixture");
const lightField = fragment.replace(grainReturn, "  return glint;");

const still = {width: 682, height: 1200, time: 0, seed: [0, 0, 0, 0], hover: 0};

async function render(page: Page, source: string, frame: typeof still, masks: number[], sweep = 0) {
  return page.evaluate(({source, frame, masks, sweep}) => {
    const canvas = document.createElement("canvas");
    canvas.width = frame.width;
    canvas.height = frame.height;
    const gl = canvas.getContext("webgl2", {alpha: false, antialias: false, preserveDrawingBuffer: true});
    if (!gl) throw new Error("The deterministic disc regression requires WebGL2");
    const program = gl.createProgram()!;
    const attach = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader)!);
      gl.attachShader(program, shader);
    };
    attach(gl.VERTEX_SHADER, `#version 300 es
      out vec2 vUv; out vec2 vScreenUv;
      void main() {
        vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2);
        vUv = p; vScreenUv = vec2(p.x, 1.0-p.y);
        gl_Position = vec4(p*2.0-1.0, 0.0, 1.0);
      }`);
    attach(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float;
      #define varying in
      #define texture2D texture
      out vec4 fragColor;
      #define gl_FragColor fragColor
      ${source}`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program)!);
    gl.useProgram(program);
    const location = (name: string) => gl.getUniformLocation(program, name);
    gl.uniform1f(location("uTime"), frame.time);
    gl.uniform1f(location("uNameSweep"), sweep);
    gl.uniform4fv(location("uFoldSeed"), frame.seed);
    gl.uniform2f(location("uBufferSize"), frame.width, frame.height);
    gl.uniform2f(location("uVisibleArea"), 1, 1);
    gl.uniform4f(location("uHeadingRect"), 0, 0, 1, 1);
    gl.uniform2f(location("uPointer"), 0.4, 0.6);
    gl.uniform1f(location("uHover"), frame.hover);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const images = masks.map(alpha => {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, alpha]));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return canvas.toDataURL().split(",")[1]!;
    });
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return images;
  }, {source, frame, masks, sweep});
}

async function pixelDifference(left: Buffer, right: Buffer) {
  const decode = (image: Buffer) => sharp(image).removeAlpha().raw().toBuffer();
  const [a, b] = await Promise.all([decode(left), decode(right)]);
  expect(a.length).toBe(b.length);
  let max = 0, total = 0, above12 = 0;
  for (let i = 0; i < a.length; i++) {
    const difference = Math.abs(a[i]! - b[i]!);
    max = Math.max(max, difference);
    total += difference;
    if (difference > 12) above12++;
  }
  return {max, mean: total / a.length, outlierFraction: above12 / a.length};
}

test("the marbling remaps every pigment and pearl to indigo using one mask-independent reflection", async ({ page }) => {
  const frames = [
    still,
    {width: 341, height: 600, time: 2.3, seed: [-0.7, 0.4, 0.8, -0.2], hover: 0.75},
    {width: 341, height: 600, time: 8.1, seed: [0.6, -0.8, -0.5, 0.9], hover: 0.5},
  ];
  let brightest = 0;
  for (const frame of frames) {
    const glints = await render(page, lightField, frame, [0, 255, 128]);
    expect(glints[1]).toBe(glints[0]);
    expect(glints[2]).toBe(glints[0]);
    const {channels} = await sharp(Buffer.from(glints[0]!, "base64")).stats();
    brightest = Math.max(brightest, ...channels.slice(0, 3).map(channel => channel.max));
    const actual = await render(page, fragment, frame, [0, 255, 128]);
    const expected = await render(page, reference, frame, [0, 255, 128]);
    for (let mask = 0; mask < actual.length; mask++) {
      const {max} = await pixelDifference(Buffer.from(actual[mask]!, "base64"), Buffer.from(expected[mask]!, "base64"));
      expect(max, `seed=${frame.seed}, time=${frame.time}, mask=${[0, 255, 128][mask]}`).toBeLessThanOrEqual(1);
    }
  }
  expect(brightest, "exercise a strong glint, not only unlit pigment").toBeGreaterThan(128);
});

test("a pearly reflection crosses only the letters and leaves the original ink behind", async ({page}) => {
  const frame = {...still, width:600, height:108};
  const initial = await render(page, fragment, frame, [0, 255]);
  const pixels = (image: string) => sharp(Buffer.from(image, "base64")).greyscale().raw().toBuffer();
  const before = await pixels(initial[1]!);
  for (const progress of [0.25, 0.5, 0.75]) {
    const [paper, name] = await render(page, fragment, frame, [0, 255], progress);
    expect(paper).toBe(initial[0]);
    const after = await pixels(name!);
    let lit = 0, x = 0;
    for (let i = 0; i < after.length; i++) {
      if (after[i]! - before[i]! < 40) continue;
      lit++;
      x += i % frame.width;
    }
    expect(lit / before.length).toBeGreaterThan(0.05);
    expect(lit / before.length).toBeLessThan(0.25);
    expect(Math.abs(x / lit / frame.width - progress)).toBeLessThan(0.13);
  }
  expect(await render(page, fragment, frame, [0, 255], 1)).toEqual(initial);
});

test("the fallback pair is encoded from the same zero-time artwork", async ({ page }) => {
  const images = await render(page, fragment, still, [0, 255]);
  for (const [index, suffix] of ["", "-name"].entries()) {
    const asset = await readFile(new URL(`../../src/assets/marbled-disc${suffix}.webp`, import.meta.url));
    // Apply the documented encoding settings before comparing decoded pixels.
    const encoded = await sharp(Buffer.from(images[index]!, "base64")).webp({quality: 90}).toBuffer();
    const metadata = await sharp(asset).metadata();
    expect([metadata.width, metadata.height]).toEqual([still.width, still.height]);
    const {max, mean, outlierFraction} = await pixelDifference(asset, encoded);
    // SwiftShader on Linux and macOS can round grain differently before lossy
    // WebP encoding. Keep the 12-level limit for 99.999% of RGB samples.
    expect(outlierFraction, suffix || "paper").toBeLessThanOrEqual(0.00001);
    expect(max, suffix || "paper").toBeLessThanOrEqual(24);
    expect(mean, suffix || "paper").toBeLessThan(0.5);
  }
});

test("seven deterministic references preserve the curl, paper and glints", async ({ page }) => {
  const frames = [
    {seed: [0, 0, 0, 0], time: 0},
    {seed: [-0.7, 0.4, 0.8, -0.2], time: 2.3},
    {seed: [0.6, -0.8, -0.5, 0.9], time: 8.1},
    {seed: [-0.83, -0.28, -0.72, 0.35], time: 4},
    {seed: [0.46, 0.73, 0.29, -0.85], time: 6.9},
    {seed: [0.23, -0.47, 0.91, 0.11], time: 11},
    {seed: [-0.39, 0.88, -0.19, -0.66], time: 15},
  ];
  const width = 170, height = 300;
  const samples = [];
  for (const [index, frame] of frames.entries()) {
    const [image] = await render(page, fragment, {...still, ...frame, width, height}, [0]);
    samples.push({input: Buffer.from(image!, "base64"), left: index * width, top: 0});
  }
  const composite = await sharp({
    create: {width: width * frames.length, height, channels: 3, background: "black"},
  }).composite(samples).webp({quality: 90}).toBuffer();
  const reference = await readFile(new URL("../fixtures/artwork-reference.webp", import.meta.url));
  const {mean, outlierFraction} = await pixelDifference(reference, composite);
  expect(mean).toBeLessThan(0.5);
  expect(outlierFraction).toBeLessThanOrEqual(0.00001);
});
