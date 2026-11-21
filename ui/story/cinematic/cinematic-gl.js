/* 模型之间 · 电影模式 —— WebGL 背景（两遍渲染）
   第 1 遍（1/3 分辨率）：体积光。它本来就是糊的，低分辨率算完再放大，看不出差别，开销降到 1/9。
   第 2 遍（全分辨率）：画面本身 + 换景溶解 + 色散 / 动态模糊 + 光标透镜，
                       再把原来的 CSS 叠层（压暗、背光、手电、CG 光、尘埃、暗角、颗粒）一起算掉，
                       整个背景每帧只填一次屏。
   另有自适应分辨率：连续掉帧会自动降低渲染倍率，恢复后再升回去。
   不支持 WebGL 时返回 null，引擎退回 DOM 图层。 */
window.CineGL = (() => {
  'use strict';

  const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main(){ vUv = aPos * .5 + .5; gl_Position = vec4(aPos, 0., 1.); }`;

  // 两遍共用：便宜的哈希 / 噪声，屏幕 → 图片坐标
  const COMMON = `
precision highp float;
varying vec2 vUv;
uniform vec2 uRes, uTilt;
uniform vec3 uCam;
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
}
vec2 toImg(vec2 uv, vec2 size){
  float rs = uRes.x / uRes.y, ri = size.x / size.y;
  vec2 p = uCam.xy + (uv - uCam.xy) / (uCam.z * 1.05);
  float depth = .3 + .7 * smoothstep(.1, 1., uv.y);
  p -= uTilt * vec2(.02, .013) * depth;
  if (rs > ri) p.y = (p.y - .5) * ri / rs + .5; else p.x = (p.x - .5) * rs / ri + .5;
  return clamp(p, vec2(.001), vec2(.999));
}`;

  const PT_VERT = `
attribute vec4 aP;            // x, y（0..1，y 向下）, 像素大小, 亮度
varying float vA;
void main(){ vA = aP.w; gl_PointSize = aP.z; gl_Position = vec4(aP.x * 2. - 1., 1. - aP.y * 2., 0., 1.); }`;
  const PT_FRAG = `
precision mediump float;
varying float vA;
void main(){ float a = (1. - smoothstep(.1, .5, length(gl_PointCoord - .5))) * vA; gl_FragColor = vec4(vec3(.925, .9, .84) * a, 1.); }`;

  const RAYS = COMMON + `
uniform sampler2D uA, uB;
uniform vec2 uSizeA, uSizeB, uLightA, uLightB;
uniform float uMix, uRayA, uRayB;
vec3 rays(sampler2D t, vec2 size, vec2 uv, vec2 light){
  vec2 p = toImg(uv, size);
  vec2 d = (light - p) / 12.;
  vec2 q = p; float dec = 1.; vec3 acc = vec3(0.);
  for (int i = 0; i < 12; i++){
    q += d;
    vec3 s = texture2D(t, clamp(q, vec2(.001), vec2(.999))).rgb;
    acc += s * max(0., dot(s, vec3(.3, .59, .11)) - .62) * dec;
    dec *= .87;
  }
  return acc * .36;
}
void main(){
  vec2 uv = vec2(vUv.x, 1. - vUv.y);
  vec3 c = rays(uB, uSizeB, uv, uLightB) * uRayB * uMix;
#if MIX
  c += rays(uA, uSizeA, uv, uLightA) * uRayA * (1. - uMix);
#endif
  gl_FragColor = vec4(c * .5, 1.);
}`;

  const MAIN = COMMON + `
uniform sampler2D uA, uB, uRays;
uniform vec2 uSizeA, uSizeB, uMouse;
uniform vec3 uGradeA, uGradeB;          // 亮度, 饱和度, -
uniform float uMix, uTime, uVel;
uniform float uVeil, uLeft, uTorch, uTintAmt, uCgGrad, uCgAmt, uCgX, uMotes;
uniform vec3 uTint, uCgCol;

vec3 layer(sampler2D t, vec2 size, vec2 uv, vec2 dir, float v, vec3 grade){
  vec2 p = toImg(uv, size);
#if BLUR
  float ca = .006 * v;
  vec3 c = vec3(texture2D(t, p + dir * ca).r, texture2D(t, p).g, texture2D(t, p - dir * ca).b);
  vec3 acc = c;
  for (int i = 1; i < 4; i++){ acc += texture2D(t, toImg(uv - dir * (float(i) * .014 * v), size)).rgb; }
  c = acc / 4.;
#else
  vec3 c = texture2D(t, p).rgb;
#endif
  float l = dot(c, vec3(.3, .59, .11));
  return mix(vec3(l), c, grade.y) * grade.x;
}

void main(){
  vec2 uv = vec2(vUv.x, 1. - vUv.y);
  vec2 asp = vec2(uRes.x / uRes.y, 1.);
  vec2 dm = (uv - uMouse) * asp;
  float lens = exp(-dot(dm, dm) * 22.);
  vec2 uvl = uv - (uv - uMouse) * lens * .045;
  float v = clamp(abs(uVel) * 16., 0., 1.);
  vec2 dir = uvl - .5;

  vec3 c;
  float eg = 0.;
#if MIX
  {
    // 换景：噪声溶解，从光标处先化开，交界发光并扭曲
    float n = noise(uv * vec2(3.4, 2.4) + uTime * .04) * .6 + noise(uv * vec2(7., 5.) - uTime * .05) * .4;
    float near = 1. - clamp(length(dm) * .85, 0., 1.);
    float field = n * .55 + near * .45;
    float th = 1.12 - uMix * 1.3;
    float mB = smoothstep(th, th + .04, field);
    eg = (1. - smoothstep(0., .05, abs(field - th - .02))) * step(.001, uMix);
    vec2 warp = vec2(noise(uv * 9. + uTime * .3), noise(uv * 9. - uTime * .3)) - .5;
    vec2 uvw = uvl + warp * eg * .04;
    c = mix(layer(uA, uSizeA, uvw, dir, v, uGradeA), layer(uB, uSizeB, uvw, dir, v, uGradeB), mB);
  }
#else
  c = layer(uB, uSizeB, uvl, dir, v, uGradeB);
#endif
  float flick = .92 + .08 * sin(uTime * 1.3 + uv.x * 7.);
  c += texture2D(uRays, vUv).rgb * 2. * flick;
  c += eg * vec3(1., .9, .76) * 1.1;
  c += lens * .035;
  // 高光软压缩：超过 .78 的部分逐渐饱和，而不是直接切成纯白
  vec3 over = max(c - .78, 0.);
  c = min(c, vec3(.78)) + .22 * (1. - exp(-over / .22));

  vec3 ink = vec3(.031, .043, .09);
  float vmax = max(uRes.x, uRes.y);

  // 说话者的背光
  float tl = length((uv - vec2(.7, .42)) / vec2(.6, .75));
  c = mix(c, uTint, uTintAmt * .26 * (1. - smoothstep(0., .7, tl)));

  // 上下压暗（普通 / CG），整体压暗，台词在左时左侧压暗
  float gN = uv.y < .3 ? mix(.25, 0., uv.y / .3) : (uv.y < .78 ? mix(0., .55, (uv.y - .3) / .48) : mix(.55, .92, (uv.y - .78) / .22));
  float gC = uv.y < .22 ? mix(.35, 0., uv.y / .22) : (uv.y < .55 ? 0. : (uv.y < .88 ? mix(0., .88, (uv.y - .55) / .33) : mix(.88, .96, (uv.y - .88) / .12)));
  c = mix(c, ink, mix(gN, gC, uCgGrad));
  c = mix(c, ink, uVeil);
  float lg = uv.x < .3 ? mix(1., .6, uv.x / .3) : mix(.6, 0., clamp((uv.x - .3) / .28, 0., 1.));
  c = mix(c, ink, uLeft * .55 * lg);

  // 手电
  float dv = length((uv - uMouse) * uRes) / vmax * 100.;
  c = mix(c, vec3(.024, .031, .07), uTorch * .62 * clamp((dv - 7.) / 23., 0., 1.));
  float br = dv < 9. ? mix(.10, .04, dv / 9.) : mix(.04, 0., clamp((dv - 9.) / 7., 0., 1.));
  c = mix(c, vec3(1., .925, .8), uTorch * br);

  // CG 光
  if (uCgAmt > .001){
    vec2 q = (uv - vec2(uCgX, .41)) * uRes / vmax * 100.;
    float k = .55 * (1. - smoothstep(0., .75, length(q / vec2(12., 20.)))) + .45 * (1. - smoothstep(0., .72, length(q / vec2(24., 36.))));
    c = 1. - (1. - c) * (1. - uCgCol * k * uCgAmt);
  }

  // 暗角 + 颗粒
  float vl = length((uv - vec2(.5, .45)) / vec2(1.2, .9));
  c = mix(c, vec3(.016, .024, .055), .75 * clamp((vl - .5) / .5, 0., 1.));
  c += (hash(uv * uRes + fract(uTime * 7.) * 91.7) - .5) * .05;
  gl_FragColor = vec4(c, 1.);
}`;

  function create(canvas, urls) {
    let gl;
    try { gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' }); } catch (e) { gl = null; }
    if (!gl) return null;

    const sh = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn('[CineGL]', gl.getShaderInfoLog(s)); return null; }
      return s;
    };
    const program = (fsrc, names) => {
      const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, fsrc);
      if (!vs || !fs) return null;
      const p = gl.createProgram();
      gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn('[CineGL]', gl.getProgramInfoLog(p)); return null; }
      const U = {};
      names.forEach((n) => { U[n] = gl.getUniformLocation(p, n); });
      return { p, U, aPos: gl.getAttribLocation(p, 'aPos') };
    };
    const common = ['uRes', 'uTilt', 'uCam', 'uA', 'uB', 'uSizeA', 'uSizeB', 'uMix'];
    // Windows 上 WebGL 会被翻译成 D3D，运行时 if 常被「两边都算」，所以按情况编译不同变体
    const defs = (mix, blur) => `#define MIX ${mix}\n#define BLUR ${blur}\n`;
    const rayNames = [...common, 'uLightA', 'uLightB', 'uRayA', 'uRayB'];
    const mainNames = [...common, 'uRays', 'uMouse', 'uGradeA', 'uGradeB', 'uTime', 'uVel',
      'uVeil', 'uLeft', 'uTorch', 'uTintAmt', 'uCgGrad', 'uCgAmt', 'uCgX', 'uMotes', 'uTint', 'uCgCol'];
    const RP = [program(defs(0, 0) + RAYS, rayNames), program(defs(1, 0) + RAYS, rayNames)];
    const MP = [[program(defs(0, 0) + MAIN, mainNames), program(defs(0, 1) + MAIN, mainNames)],
                [program(defs(1, 0) + MAIN, mainNames), program(defs(1, 1) + MAIN, mainNames)]];
    if (RP.some((p) => !p) || MP.flat().some((p) => !p)) return null;
    // 尘埃的点精灵程序
    const PT = (() => {
      const vs = sh(gl.VERTEX_SHADER, PT_VERT), fs = sh(gl.FRAGMENT_SHADER, PT_FRAG);
      if (!vs || !fs) return null;
      const p = gl.createProgram(); gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
      return { p, aP: gl.getAttribLocation(p, 'aP'), buf: gl.createBuffer() };
    })();

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const bindQuad = (P) => { gl.enableVertexAttribArray(P.aPos); gl.vertexAttribPointer(P.aPos, 2, gl.FLOAT, false, 0, 0); };

    const texParams = () => {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    };

    // 体积光的离屏缓冲
    const rayTex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    let rw = 1, rh = 1;

    const tex = {};
    function load(key) {
      if (tex[key]) return tex[key].ready;
      const entry = { t: gl.createTexture(), w: 1, h: 1 };
      gl.bindTexture(gl.TEXTURE_2D, entry.t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([8, 11, 23, 255]));
      texParams();
      entry.ready = new Promise((res) => {
        const img = new Image();
        img.onload = () => {
          gl.bindTexture(gl.TEXTURE_2D, entry.t);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          entry.w = img.naturalWidth; entry.h = img.naturalHeight;
          res();
        };
        img.onerror = res;
        img.src = urls[key];
      });
      tex[key] = entry;
      return entry.ready;
    }

    const qs = new URLSearchParams(location.search);
    const fixedScale = qs.has('q') ? +qs.get('q') : null;
    const MAX = Math.min(1.25, devicePixelRatio || 1);
    let scale = fixedScale || Math.min(MAX, 1);
    function resize() {
      canvas.width = Math.max(2, Math.round(innerWidth * scale));
      canvas.height = Math.max(2, Math.round(innerHeight * scale));
      rw = Math.max(2, Math.round(canvas.width / 3)); rh = Math.max(2, Math.round(canvas.height / 3));
      gl.bindTexture(gl.TEXTURE_2D, rayTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, rw, rh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      texParams();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, rayTex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    resize();
    addEventListener('resize', resize);

    // 自适应分辨率：每秒看一次平均帧率
    let acc = 0, frames = 0, lastT = 0, cool = 0, good = 0;
    function adapt(t) {
      if (fixedScale) return;
      if (lastT) { acc += t - lastT; frames++; }
      lastT = t;
      if (acc < 1000) return;
      const fps = frames * 1000 / acc;
      acc = 0; frames = 0;
      if (cool > 0) { cool--; return; }
      const top = Math.min(MAX, 1);
      let next = scale;
      // 低于 54 就降；连续 3 秒都满帧才升，避免来回跳
      if (fps < 54 && scale > .5) { next = Math.max(.5, scale * (fps < 40 ? .78 : .9)); good = 0; }
      else if (fps > 59) { if (++good >= 3 && scale < top) { next = Math.min(top, scale * 1.06); good = 0; } }
      else good = 0;
      if (Math.abs(next - scale) > .01) { scale = next; resize(); cool = 1; }
    }
    document.addEventListener('visibilitychange', () => { lastT = 0; acc = 0; frames = 0; });

    let lost = false;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });

    const setCommon = (P, st, A, B) => {
      gl.uniform2f(P.U.uRes, canvas.width, canvas.height);
      gl.uniform2f(P.U.uTilt, st.tilt[0], st.tilt[1]);
      gl.uniform3f(P.U.uCam, st.cam[0], st.cam[1], st.cam[2]);
      gl.uniform1i(P.U.uA, 0); gl.uniform1i(P.U.uB, 1);
      gl.uniform2f(P.U.uSizeA, A.w, A.h); gl.uniform2f(P.U.uSizeB, B.w, B.h);
      gl.uniform1f(P.U.uMix, st.mix);
    };

    function frame(st) {
      if (lost) return;
      adapt(performance.now());
      const A = tex[st.a] || tex[st.b], B = tex[st.b];
      if (!A || !B) return;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, A.t);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, B.t);

      const mixing = st.mix < .999 ? 1 : 0, blur = Math.abs(st.vel) * 16 > .02 ? 1 : 0;
      const P1 = RP[mixing], P2 = MP[mixing][blur];
      // 第 1 遍：体积光（1/3 分辨率）
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, rw, rh);
      gl.useProgram(P1.p); bindQuad(P1);
      setCommon(P1, st, A, B);
      gl.uniform2f(P1.U.uLightA, st.lightA[0], st.lightA[1]);
      gl.uniform2f(P1.U.uLightB, st.lightB[0], st.lightB[1]);
      gl.uniform1f(P1.U.uRayA, st.gradeA[2]);
      gl.uniform1f(P1.U.uRayB, st.gradeB[2]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // 第 2 遍：画面 + 后期
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(P2.p); bindQuad(P2);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, rayTex);
      setCommon(P2, st, A, B);
      gl.uniform1i(P2.U.uRays, 2);
      gl.uniform2f(P2.U.uMouse, st.mouse[0], st.mouse[1]);
      gl.uniform3f(P2.U.uGradeA, st.gradeA[0], st.gradeA[1], 0);
      gl.uniform3f(P2.U.uGradeB, st.gradeB[0], st.gradeB[1], 0);
      gl.uniform1f(P2.U.uTime, st.time);
      gl.uniform1f(P2.U.uVel, st.vel);
      const p = st.post;
      gl.uniform1f(P2.U.uVeil, p.veil); gl.uniform1f(P2.U.uLeft, p.left); gl.uniform1f(P2.U.uTorch, p.torch);
      gl.uniform1f(P2.U.uTintAmt, p.tintAmt); gl.uniform1f(P2.U.uCgGrad, p.cgGrad); gl.uniform1f(P2.U.uCgAmt, p.cgAmt);
      gl.uniform1f(P2.U.uCgX, p.cgX); gl.uniform1f(P2.U.uMotes, p.motes);
      gl.uniform3f(P2.U.uTint, p.tint[0], p.tint[1], p.tint[2]);
      gl.uniform3f(P2.U.uCgCol, p.cgCol[0], p.cgCol[1], p.cgCol[2]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // 第 3 步：尘埃（加法混合的点）
      if (PT && st.points && st.pointCount) {
        gl.useProgram(PT.p);
        gl.bindBuffer(gl.ARRAY_BUFFER, PT.buf);
        gl.bufferData(gl.ARRAY_BUFFER, st.points.subarray(0, st.pointCount * 4), gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(PT.aP);
        gl.vertexAttribPointer(PT.aP, 4, gl.FLOAT, false, 0, 0);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        gl.drawArrays(gl.POINTS, 0, st.pointCount);
        gl.disable(gl.BLEND);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      }
    }
    // 释放不再需要的背景纹理（正式剧情有 12 张背景 + 27 张 CG，不能全留在显存里）
    function unload(key) { const e = tex[key]; if (!e) return; gl.deleteTexture(e.t); delete tex[key]; }
    return { load, unload, frame, resize, get scale() { return scale; } };
  }
  return { create };
})();
