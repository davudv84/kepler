/** WebGL2 renderer: pass 1 draws star + planet into a mip-mapped texture; pass 2 shows it sharp inside the
 *  stage window, lights the rest of the canvas with a dim, enlarged, out-of-focus copy, and renders each glass
 *  panel by sampling that backdrop through a lens profile. */

export interface Panel { x: number; y: number; w: number; h: number; r: number; tint: number; alpha: number }
export interface Frame {
  /** CSS px */ star: { x: number; y: number; r: number };
  planet: { x: number; y: number; r: number; ghost: boolean };
  /** star colour at disc centre and at the limb, linear RGB */ hot: [number, number, number]; limb: [number, number, number];
  /** CSS px: the window the scene is shown in at full strength */ stage: { x: number; y: number; w: number; h: number; r: number };
  time: number;
  panels: Panel[];
}

const VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

const PLANET = `
// Solid planets are a pure silhouette. A "ghost" (signal that is not a planet) is an outline only.
vec3 planet(vec3 col, vec2 p, vec4 pl, float ghost, vec2 starC, float starR, float px){
  vec2 d = p - pl.xy; float dist = length(d);
  float a = smoothstep(pl.z + .6 * px, pl.z - .6 * px, dist);
  if (ghost > .5) {
    float ring = smoothstep(1.3 * px, .3 * px, abs(dist - pl.z));
    float dash = step(.5, fract(atan(d.y, d.x) * 14. / 6.2831853));
    return mix(mix(col, col * .62, a), vec3(.86, .92, 1.), ring * dash * .85);
  }
  // faint starlit edge so the night side can still be found once it leaves the disc (illustrative)
  float off = smoothstep(.96, 1.12, length(pl.xy - starC) / starR);
  float lit = pow(max(dot(normalize(d + 1e-4), normalize(starC - pl.xy)), 0.), 3.);
  float edge = smoothstep(pl.z - 2.5 * px, pl.z - .2 * px, dist) * a;
  return mix(col, vec3(.004, .005, .008), a) + vec3(1., .62, .3) * edge * lit * off * .22;
}`;

const SCENE = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform vec3 uStar; uniform vec4 uPlanet; uniform float uGhost, uTime, uPx;
uniform vec3 uHot, uLimb;
out vec4 o;
vec3 hash3(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  float a = mix(mix(hash3(i).x, hash3(i + vec3(1,0,0)).x, f.x), mix(hash3(i + vec3(0,1,0)).x, hash3(i + vec3(1,1,0)).x, f.x), f.y);
  float b = mix(mix(hash3(i + vec3(0,0,1)).x, hash3(i + vec3(1,0,1)).x, f.x), mix(hash3(i + vec3(0,1,1)).x, hash3(i + vec3(1,1,1)).x, f.x), f.y);
  return mix(a, b, f.z);
}
// Cellular noise with slowly orbiting feature points: convection cells that boil.
vec2 cells(vec3 p, float t){
  vec3 ip = floor(p), fp = fract(p); float f1 = 9., f2 = 9.;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(x, y, z), h = hash3(ip + g);
    vec3 d = g + .5 + .42 * sin(t * (.6 + h.zxy) + 6.2831853 * h) - fp; float dd = dot(d, d);
    if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) f2 = dd;
  }
  return sqrt(vec2(f1, f2));
}
${PLANET}
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 q = (p - uStar.xy) / uStar.z; float r = length(q), d = r - 1.;
  vec3 col = vec3(.0021, .0024, .0027);                                   // #070809
  // light falling off into space: hairline rim, inner corona, broad halo
  float e = max(d, 0.);
  col += uLimb * (2.1 * exp(-e / .0035) + .30 * exp(-e / .03) + .045 * exp(-e / .15)) + mix(uLimb, vec3(.8, .8, .82), .6) * .008 / (1. + pow(e / .5, 2.));
  if (r < 1. + 2. / uStar.z) {
    float mu = sqrt(max(1. - r * r, 0.));
    float ang = uTime * .004; mat2 R = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
    vec3 n = vec3(q, mu); n.xz = R * n.xz;
    float freq = uStar.z / (5.6 * uPx);                       // granules stay ~6 px whatever the zoom
    vec2 c = cells(n * freq, uTime * .22);
    float lanes = smoothstep(.0, .34, c.y - c.x);
    float gran = mix(.70, 1.04, lanes) * (1.08 - .26 * c.x);
    float mott = vnoise(n * 5. + uTime * .01) * .6 + vnoise(n * 13. - uTime * .013) * .4;
    float fine = mix(1., gran, .7 * smoothstep(.05, .5, mu)) * (.95 + .10 * mott);
    float fac = pow(vnoise(n * 34. + 7.), 5.) * (1. - mu) * .7;     // bright network toward the limb
    float ld = 1. - .62 * (1. - mu) - .24 * (1. - mu) * (1. - mu);     // illustrative limb darkening
    vec3 disc = mix(uLimb, uHot, pow(mu, .85)) * ld * .98 * (fine + fac);
    disc += uLimb * 1.7 * pow(1. - mu, 14.);                             // incandescent edge
    col = mix(col, disc, smoothstep(1. + 1. / uStar.z * uPx, 1. - 1. / uStar.z * uPx, r));
  }
  float lum = dot(col, vec3(.2126, .7152, .0722));                       // shoulder on luminance only, so highlights stay gold
  col = min(col * (1. - exp(-lum * 1.75)) / max(lum, 1e-5), 1.);
  col = pow(col, vec3(1. / 2.2));
  o = vec4(planet(col, p, uPlanet, uGhost, uStar.xy, uStar.z, uPx), 1.);
}`;

const MAXP = 4;
const GLASS = `#version 300 es
precision highp float;
uniform sampler2D uScene; uniform vec2 uRes; uniform float uPx, uGhost; uniform vec3 uStar; uniform vec4 uPlanet;
uniform vec4 uRect[${MAXP}]; uniform vec3 uProp[${MAXP}]; uniform int uCount; uniform vec4 uStage; uniform float uStageR;
out vec4 o;
${PLANET}
float sdBox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
vec3 tex(vec2 p, float lod){ return textureLod(uScene, vec2(p.x, uRes.y - p.y) / uRes, lod).rgb; }
// mip chain + a small rotated disc of taps: a smooth, cheap blur with no visible texel blocks
vec3 blur(vec2 p, float lod){
  float rad = exp2(lod) * .75; vec3 s = vec3(0.);
  for (int i = 0; i < 8; i++) { float a = float(i) * 2.39996 + .5, rr = sqrt((float(i) + .5) / 8.) * rad; s += tex(p + rr * vec2(cos(a), sin(a)), lod); }
  return s / 8.;
}
// Outside the window: the same scene, enlarged about the window's centre, far out of focus and dimmed, so the star lights the canvas.
vec2 wide(vec2 p){ vec2 c = uStage.xy + vec2(.48 * uStage.z, 0.); return c + (p - c) / 2.9; }   // off-centre, so the enlarged limb falls behind the rail
vec3 ambient(vec2 p){ vec3 a = blur(wide(p), 4.7 + log2(uPx)); return a * .34; }
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float win = sdBox(p - uStage.xy, uStage.zw, uStageR);
  vec3 col = win < 0. ? planet(tex(p, 0.), p, uPlanet, uGhost, uStar.xy, uStar.z, uPx) : ambient(p);   // silhouette re-cut at full resolution
  for (int i = 0; i < ${MAXP}; i++) {
    if (i >= uCount) break;
    vec2 c = uRect[i].xy, hb = uRect[i].zw; float rad = uProp[i].x, tint = uProp[i].y, alpha = uProp[i].z;
    float d = sdBox(p - c, hb, rad);
    // soft contact shadow, dropped slightly below the panel
    float sh = sdBox(p - c - vec2(0., 10. * uPx), hb, rad);
    col *= 1. - .4 * alpha * smoothstep(.0, .4, tint) * exp(-max(sh, 0.) / (14. * uPx)) * step(0., d);
    if (d < 0.) {
      vec2 eps = vec2(uPx, 0.);
      vec2 n = normalize(vec2(sdBox(p - c + eps.xy, hb, rad) - sdBox(p - c - eps.xy, hb, rad),
                              sdBox(p - c + eps.yx, hb, rad) - sdBox(p - c - eps.yx, hb, rad)) + 1e-5);
      float bevel = min(rad * .95, 15. * uPx);              // displacement stays in the rim
      float e = clamp(1. + d / bevel, 0., 1.);            // 0 across the calm centre, 1 at the rim
      float lens = pow(e, 2.2);
      // rays bend toward the slab: the rim shows content pulled in from outside the edge
      vec2 off = n * lens * 22. * uPx;
      float smoke = smoothstep(.0, .4, tint);                 // 0 = clear lens, 1 = smoked body
      vec3 g = ambient(p + off);
      if (lens > .004) { g.r = ambient(p + off * 1.07).r; g.b = ambient(p + off * .93).b; }   // restrained dispersion, rim only
      float lum = dot(tex(wide(p), 6.5 + log2(uPx)), vec3(.3, .59, .11)) * .34;      // how bright is the backdrop behind this panel
      // enough tint for contrast, a little more when the star is behind; the rim stays clearer
      float t = clamp(tint + mix(.62, .25, smoke) * smoothstep(.12, .75, lum), 0., .9) * (1. - .78 * lens);   // more tint over the star, never so much that brighter turns darker
      g = mix(g, vec3(.030, .033, .037), t) + .010 * smoke;
      g *= 1. + .5 * (1. - smoke) * (1. - smoothstep(.05, .4, lum));   // a clear lens gathers a little light, in the dark only
      g *= min(1., .3 / max(dot(g, vec3(.3, .59, .11)), 1e-3));   // labels keep their contrast whatever lies behind
      vec2 L = normalize(uStar.xy - p + 1e-4);
      float facing = dot(n, L);
      float near = 1. / (1. + pow(max(length(uStar.xy - p) / uStar.z - 1., 0.) / .9, 2.));
      float line = smoothstep(1.3 * uPx, .15 * uPx, abs(d + .8 * uPx));
      g += vec3(1., .92, .8) * line * (pow(max(facing, 0.), 2.) * (.30 + .6 * near) + mix(.2, .085, smoke));   // thin highlight, strongest facing the star, fading round the rim
      g *= 1. - .45 * smoothstep(5. * uPx, 0., -d) * max(-facing, 0.) - .16 * e * e * smoke;      // darker far rim, gentle inner shading
      col = mix(col, g, alpha * smoothstep(0., -1.2 * uPx, d));
    }
  }
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;   // dither the dark gradients
  o = vec4(col, 1.);
}`;

function program(gl: WebGL2RenderingContext, fs: string) {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
  const u = new Map<string, WebGLUniformLocation | null>();
  return { p, u: (name: string) => { if (!u.has(name)) u.set(name, gl.getUniformLocation(p, name)); return u.get(name)!; } };
}

export class Scene {
  private gl: WebGL2RenderingContext;
  private scene; private glass;
  private fbo: WebGLFramebuffer; private tex: WebGLTexture;
  private fw = 0; private fh = 0;
  /** scene-texture resolution relative to the canvas; lowered automatically on slow GPUs */
  quality = 1;
  private slow = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    this.scene = program(gl, SCENE); this.glass = program(gl, GLASS);
    this.fbo = gl.createFramebuffer()!; this.tex = gl.createTexture()!;
    gl.bindVertexArray(gl.createVertexArray());
  }

  /** Feed frame times; drops the scene resolution one step after a sustained slow stretch. */
  pace(dtMs: number) {
    this.slow = dtMs > 26 ? this.slow + 1 : Math.max(0, this.slow - 2);
    if (this.slow > 45 && this.quality > 0.5) { this.quality -= 0.25; this.slow = 0; }
  }

  render(f: Frame) {
    const { gl, canvas } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const q = Math.min(1, 1.5 / dpr) * this.quality;      // scene at <= 1.5x CSS px; glass + silhouette at full res
    const fw = Math.max(2, Math.round(w * q)), fh = Math.max(2, Math.round(h * q));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    if (fw !== this.fw || fh !== this.fh) {
      this.fw = fw; this.fh = fh;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, fw, fh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
    }
    const common = (pr: ReturnType<typeof program>, s: number, rw: number, rh: number) => {
      gl.useProgram(pr.p);
      gl.uniform2f(pr.u("uRes"), rw, rh); gl.uniform1f(pr.u("uPx"), s);
      gl.uniform3f(pr.u("uStar"), f.star.x * s, f.star.y * s, f.star.r * s);
      gl.uniform4f(pr.u("uPlanet"), f.planet.x * s, f.planet.y * s, f.planet.r * s, 0);
      gl.uniform1f(pr.u("uGhost"), f.planet.ghost ? 1 : 0);
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.viewport(0, 0, fw, fh);
    common(this.scene, dpr * q, fw, fh);
    gl.uniform1f(this.scene.u("uTime"), f.time);
    gl.uniform3fv(this.scene.u("uHot"), f.hot); gl.uniform3fv(this.scene.u("uLimb"), f.limb);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.generateMipmap(gl.TEXTURE_2D);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h);
    common(this.glass, dpr, w, h);
    gl.uniform1i(this.glass.u("uScene"), 0);
    const panels = f.panels.filter((p) => p.alpha > 0.003 && p.w > 0).slice(0, MAXP);
    const rect = new Float32Array(MAXP * 4), prop = new Float32Array(MAXP * 3);
    panels.forEach((p, i) => {
      rect.set([(p.x + p.w / 2) * dpr, (p.y + p.h / 2) * dpr, (p.w / 2) * dpr, (p.h / 2) * dpr], i * 4);
      prop.set([Math.min(p.r, p.w / 2, p.h / 2) * dpr, p.tint, p.alpha], i * 3);
    });
    gl.uniform4fv(this.glass.u("uRect"), rect); gl.uniform3fv(this.glass.u("uProp"), prop);
    gl.uniform1i(this.glass.u("uCount"), panels.length);
    const st = f.stage;
    gl.uniform4f(this.glass.u("uStage"), (st.x + st.w / 2) * dpr, (st.y + st.h / 2) * dpr, (st.w / 2) * dpr, (st.h / 2) * dpr); gl.uniform1f(this.glass.u("uStageR"), st.r * dpr);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

/** Disc-centre and limb colours for an effective temperature (illustrative mapping, not photometric). */
export function starColours(teff: number | null): { hot: [number, number, number]; limb: [number, number, number] } {
  const x = Math.min(1, Math.max(0, ((teff ?? 5778) - 4600) / (6800 - 4600)));
  const mix = (a: number[], b: number[]) => a.map((v, i) => v + (b[i] - v) * x) as [number, number, number];
  return { hot: mix([1.0, 0.66, 0.31], [1.0, 0.80, 0.52]), limb: mix([0.95, 0.27, 0.06], [1.0, 0.42, 0.12]) };   // champagne centre, amber edge
}
