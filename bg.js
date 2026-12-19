/**
 * WebGL 动态背景（three.js + 全屏着色器 + 浮动粒子）。
 * 明亮 / 暗黑两套调色板，默认跟随系统 prefers-color-scheme；
 * 系统主题切换时用 GSAP 平滑过渡颜色。popup 与设置页共用。
 * three.min.js、gsap.min.js 必须在此之前加载。
 */
(function () {
  'use strict';
  if (!window.THREE) return;

  var canvas = document.getElementById('bg-canvas');
  if (!canvas) return;

  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true });
  } catch (e) {
    return; // WebGL 不可用时静默降级为 CSS 渐变光晕
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);

  var scene = new THREE.Scene();
  var camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  /* 两套调色板：[base, c1, c2, c3] 均为 rgb 0~1；粒子颜色为 hex */
  /* 按设计稿：抖音粉 #FE2C55 / 紫 #A855F7 / 青 #25F4EE 三团缓慢流动的光斑，
     暗色深紫底、明亮浅粉青底，强度收敛让内容层始终清晰。 */
  var PALETTES = {
    light: {
      base: [0.985, 0.965, 0.985],
      c1: [1.00, 0.62, 0.75],   // 淡粉
      c2: [0.84, 0.72, 1.00],   // 淡紫
      c3: [0.56, 0.92, 0.91],   // 淡青
      particle: 0xd28ab8,
      opacity: 0.30,
      glow: 0.62
    },
    dark: {
      base: [0.075, 0.055, 0.105],
      c1: [0.99, 0.17, 0.33],   // #FE2C55
      c2: [0.66, 0.33, 0.97],   // #A855F7
      c3: [0.145, 0.956, 0.933],// #25F4EE
      particle: 0xff9ac0,
      opacity: 0.42,
      glow: 1.0
    }
  };

  var mql = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  // 主题由 lib/theme.js 统一驱动：优先读已写入的 data-theme，否则跟随系统。
  var initialTheme = document.documentElement.dataset.theme || ((mql && mql.matches) ? 'dark' : 'light');
  var mode = initialTheme === 'dark' ? 'dark' : 'light';
  var pal = PALETTES[mode];

  var uniforms = {
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uBase: { value: new THREE.Vector3().fromArray(pal.base) },
    uC1: { value: new THREE.Vector3().fromArray(pal.c1) },
    uC2: { value: new THREE.Vector3().fromArray(pal.c2) },
    uC3: { value: new THREE.Vector3().fromArray(pal.c3) },
    uGlow: { value: pal.glow }
  };

  var gradient = new THREE.ShaderMaterial({
    uniforms: uniforms,
    transparent: true,
    vertexShader: [
      'varying vec2 vUv;',
      'void main(){ vUv = uv; gl_Position = vec4(position, 1.0); }'
    ].join('\n'),
    fragmentShader: [
      'precision highp float;',
      'varying vec2 vUv;',
      'uniform float uTime;',
      'uniform vec2 uRes;',
      'uniform vec3 uBase, uC1, uC2, uC3;',
      'uniform float uGlow;',
      'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
      'float noise(vec2 p){',
      '  vec2 i = floor(p), f = fract(p);',
      '  vec2 u = f * f * (3.0 - 2.0 * f);',
      '  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),',
      '             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);',
      '}',
      'float fbm(vec2 p){',
      '  float v = 0.0, a = 0.5;',
      '  for(int i = 0; i < 4; i++){ v += a * noise(p); p *= 2.0; a *= 0.5; }',
      '  return v;',
      '}',
      'float glowAt(vec2 uv, vec2 c, float k){',
      '  float d = distance(uv, c);',
      '  return exp(-d * d * k);',
      '}',
      'void main(){',
      '  vec2 uv = vUv;',
      '  float aspect = uRes.x / max(uRes.y, 1.0);',
      '  vec2 p = uv;',
      '  float t = uTime * 0.055;',
      '  float n = fbm(uv * 2.1 + vec2(t * 0.5, -t * 0.4));',
      // 三团缓慢漂移的品牌光斑
      '  float g1 = glowAt(p, vec2(0.12 + 0.10 * sin(t), 0.92 + 0.08 * cos(t * 0.7)), 5.2);',
      '  float g2 = glowAt(p, vec2(0.95 + 0.10 * cos(t * 0.8), 0.15 + 0.08 * sin(t * 0.6)), 6.0);',
      '  float g3 = glowAt(p, vec2(1.05 + 0.12 * sin(t * 0.5), 0.80 + 0.07 * cos(t)), 7.0);',
      '  float wob = 0.82 + 0.30 * n;',
      '  vec3 col = uBase;',
      '  col += uC1 * g1 * 0.52 * wob * uGlow;',
      '  col += uC2 * (g1 * 0.26 + g2 * 0.34) * wob * uGlow;',
      '  col += uC3 * g3 * 0.42 * wob * uGlow;',
      '  col = mix(col, uBase, 0.12 + 0.10 * n);',
      '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);',
      '}'
    ].join('\n')
  });
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), gradient));

  // 浮动粒子
  var COUNT = 36;
  var positions = new Float32Array(COUNT * 3);
  var phases = [];
  for (var i = 0; i < COUNT; i++) {
    positions[i * 3] = Math.random() * 2 - 1;
    positions[i * 3 + 1] = Math.random() * 2 - 1;
    positions[i * 3 + 2] = 0;
    phases.push(Math.random() * Math.PI * 2);
  }
  var pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  var pMat = new THREE.PointsMaterial({
    color: pal.particle, size: 2.6, sizeAttenuation: false,
    transparent: true, opacity: pal.opacity, depthWrite: false
  });
  var points = new THREE.Points(pGeo, pMat);
  scene.add(points);

  function resize() {
    var w = window.innerWidth || 322;
    var h = window.innerHeight || 400;
    renderer.setSize(w, h, false);
    uniforms.uRes.value.set(w, h);
  }
  resize();
  window.addEventListener('resize', resize);

  /* 主题切换：GSAP 平滑过渡颜色；无 GSAP 时直接切换 */
  function applyPalette(name, animate) {
    var p = PALETTES[name];
    if (!p) return;
    var keys = [['uBase', 'base'], ['uC1', 'c1'], ['uC2', 'c2'], ['uC3', 'c3']];
    keys.forEach(function (pair) {
      var u = uniforms[pair[0]].value;
      var a = p[pair[1]];
      if (animate && window.gsap) {
        window.gsap.to(u, { x: a[0], y: a[1], z: a[2], duration: .9, ease: 'power2.inOut' });
      } else {
        u.set(a[0], a[1], a[2]);
      }
    });
    if (animate && window.gsap) {
      window.gsap.to(uniforms.uGlow, { value: p.glow, duration: .9, ease: 'power2.inOut' });
      window.gsap.to(pMat, { opacity: p.opacity, duration: .9, ease: 'power2.inOut' });
      var target = new THREE.Color(p.particle);
      window.gsap.to(pMat.color, {
        r: target.r, g: target.g, b: target.b, duration: .9, ease: 'power2.inOut'
      });
    } else {
      uniforms.uGlow.value = p.glow;
      pMat.opacity = p.opacity;
      pMat.color.setHex(p.particle);
    }
  }

  // 供 lib/theme.js 在用户手动切换时调用；系统主题变化也由 theme.js 统一处理。
  window.__dySetTheme = function (name) {
    var next = name === 'dark' ? 'dark' : 'light';
    if (next === mode) return;
    mode = next;
    applyPalette(mode, true);
  };

  var raf = 0;
  function frame() {
    uniforms.uTime.value += 0.016;
    var t = uniforms.uTime.value;
    var arr = pMat ? points.geometry.attributes.position.array : null;
    if (arr) {
      for (var i = 0; i < COUNT; i++) {
        arr[i * 3 + 1] += 0.0016 + 0.0012 * (i % 3);
        if (arr[i * 3 + 1] > 1) arr[i * 3 + 1] = -1;
        arr[i * 3] += Math.sin(t * 0.5 + phases[i]) * 0.0007;
      }
      points.geometry.attributes.position.needsUpdate = true;
    }
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }
  frame();

  window.addEventListener('pagehide', function () {
    cancelAnimationFrame(raf);
    pGeo.dispose();
    pMat.dispose();
    gradient.dispose();
    renderer.dispose();
  });
})();
