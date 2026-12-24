/* Lights and colours the hands: soft studio light with real soft shadows.

   A lamp or a sky isn't a point, so its shadows have no hard edge. Here each is made of many small
   lights, each with its own shadow map, added up: a big soft lamp up and to the left, the sky all
   round, and light bounced up from below. That gives smooth light across the hands, shade that
   gathers where things come close (between fingers, under the thumb, behind the notes), and shadows
   that are crisp where a hand touches the notes and melt away further off.

   Two steps:
     1. how much light from the lamp / sky / bounce reaches each pixel (added up in a float buffer)
     2. the colour that light makes of each material. Skin gets its depth from light passing through
        it: in shade it turns a richer orange instead of grey, as in the emoji.
   Step 2 works on that buffer, so colours can be tuned without redoing the light.

   Drawn at `ss` times the size and averaged down. Frames are rendered ahead of time, so taking a
   moment per frame is fine. */
import * as THREE from 'three';

const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

/* The lights: where they come from (world space; the camera looks down at 45°, so "up" on screen is
   (0, 0.7, −0.7) and towards you is (0, 0.7, 0.7)), how wide they spread (cosine of the widest angle
   off the axis; 0 = a whole half-sphere), and how many small lights each is made of. */
const LIGHTS = [
  { name: 'lamp', dir: v3(-0.6, 0.8, 0.26), spread: 0.9, count: 40 },
  { name: 'sky', dir: v3(-0.1, 0.92, 0.42), spread: 0.0, count: 72 },
  { name: 'bounce', dir: v3(0.25, -0.35, 0.85), spread: 0.45, count: 24 },
];

const VERT = /* glsl */`
  invariant gl_Position;
  varying vec3 vN; varying vec3 vP; varying vec3 vWorld; varying vec2 vUv2;
  void main() {
    vN = normalize(mat3(modelMatrix) * normal);
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vUv2 = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vP = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;

// step 1: one small light
const LIGHT_FRAG = /* glsl */`
  varying vec3 vN; varying vec3 vWorld;
  uniform vec3 toLight; uniform vec4 gain; uniform mat4 toMap; uniform sampler2D map; uniform float texel; uniform float wrap;
  void main() {
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    float nl = dot(n, toLight);
    float lit = max(0.0, (nl + wrap) / (1.0 + wrap));
    if (lit <= 0.0) discard;
    // looked up a little off the surface, more so at grazing angles, so it doesn't shade itself
    vec3 p = vWorld + n * mix(0.0022, 0.0007, clamp(nl, 0.0, 1.0));
    vec3 s = (toMap * vec4(p, 1.0)).xyz * 0.5 + 0.5;
    float seen = 1.0;
    if (all(greaterThan(s, vec3(0.0))) && all(lessThan(s, vec3(1.0)))) {
      seen = 0.0;
      for (int i = 0; i < 4; i++) {
        vec2 o = vec2(float(i & 1) - 0.5, float(i >> 1) - 0.5) * texel * 1.5;
        seen += step(s.z - 0.0004, texture2D(map, s.xy + o).r) * 0.25;
      }
    }
    gl_FragColor = gain * (lit * seen);
  }`;

// step 2: light → colour. L: x lamp, y sky, z bounce (1 = all of it, facing it squarely)
const COLOUR_FRAG = /* glsl */`
  varying vec3 vN; varying vec3 vP; varying vec3 vWorld; varying vec2 vUv2;
  uniform sampler2D light; uniform vec2 size; uniform vec3 base; uniform vec3 toLamp; uniform vec3 depth;
  uniform vec3 mixE; uniform vec3 lift; uniform float shine; uniform float floorE; uniform float edge; uniform vec3 edgeTint; uniform vec3 eye;
  #ifdef MAP
    uniform sampler2D map;
  #endif
  void main() {
    vec3 L = texture2D(light, gl_FragCoord.xy / size).xyz;
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    vec3 v = normalize(eye - vWorld);
    vec3 c = base;
    #ifdef MAP
      c *= texture2D(map, vUv2).rgb;
    #endif
    float e = mix(dot(L, mixE), 1.0, floorE); // some light always gets into the gaps, through the skin
    // each colour of light fades at its own rate as it gets darker (light bouncing around inside
    // and between surfaces keeps their own colour): shade goes deeper and richer, not grey
    c *= pow(vec3(max(e, 1e-4)), depth);
    // edges turning away from you go a little warmer and deeper
    float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.2);
    c *= mix(vec3(1.0), edgeTint, rim * edge);
    // a broad, satin sheen from the lamp: a paler yellow, not white
    vec3 h = normalize(toLamp + v);
    float gloss = pow(max(dot(n, h), 0.0), 9.0) * shine * L.x * L.x;
    c += vec3(0.9, 0.9, 0.45) * gloss + lift * min(e, 1.0);
    gl_FragColor = vec4(c, 1.0);
  }`;

const RESOLVE_FRAG = /* glsl */`
  varying vec2 vUv2; uniform sampler2D map; uniform vec2 px; uniform int ss;
  vec3 enc(vec3 c) { return mix(12.92 * c, 1.055 * pow(max(c, vec3(0.0031308)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
  void main() {
    vec4 s = vec4(0.0);
    for (int y = 0; y < ss; y++) for (int x = 0; x < ss; x++) {
      vec4 t = texture2D(map, vUv2 + (vec2(float(x), float(y)) - 0.5 * float(ss - 1)) * px);
      s += vec4(enc(clamp(t.rgb, 0.0, 1.0)) * t.a, t.a); // averaged as the eye sees it, so edges stay smooth
    }
    gl_FragColor = s / float(ss * ss);
  }`;

/* How each material takes the light. mixE: how much lamp / sky / bounce counts; depth: how fast red,
   green and blue fade in shade; lift: a pale bloom over the colour, as on soft cloth. */
export const LOOKS = {
  skin: { mixE: [0.66, 0.4, 0.2], depth: [0.25, 0.86, 3.3], shine: 0.1, floor: 0.07, edge: 0.6, edgeTint: [0.96, 0.76, 0.3] },
  sleeve: { mixE: [0.66, 0.42, 0.12], depth: [1.15, 0.92, 0.72], shine: 0.02, edge: 0.35, edgeTint: [0.8, 0.85, 0.92], lift: [0.062, 0.082, 0.03] },
  note: { mixE: [0.6, 0.42, 0.06], depth: [1.0, 0.86, 1.05], shine: 0, edge: 0, edgeTint: [1, 1, 1] },
};

// Points spread evenly over a cap round `dir` (a golden-angle spiral). cosine: denser towards the
// middle, as the sky counts for a surface facing it.
function cap(dir, spread, count) {
  const q = new THREE.Quaternion().setFromUnitVectors(v3(0, 0, 1), dir.clone().normalize());
  const out = [];
  for (let i = 0; i < count; i++) {
    const z = 1 - (1 - spread) * ((i + 0.5) / count), r = Math.sqrt(1 - z * z), a = i * 2.399963;
    out.push(v3(r * Math.cos(a), r * Math.sin(a), z).applyQuaternion(q));
  }
  return out;
}

export function createStudio(gl, { size, ss = 2, shadowMap = 1536, box = 0.27, target = v3(0, 0, 0), quality = 1 } = {}) {
  const W = size * ss;
  const float = { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
  const lightRT = new THREE.WebGLRenderTarget(W, W, float);
  const colourRT = new THREE.WebGLRenderTarget(W, W, { ...float, type: THREE.HalfFloatType });
  const mapRT = new THREE.WebGLRenderTarget(shadowMap, shadowMap, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  mapRT.depthTexture = new THREE.DepthTexture(shadowMap, shadowMap, THREE.UnsignedIntType);

  const lamps = [];
  LIGHTS.forEach((l, ch) => {
    const dirs = cap(l.dir, l.spread, Math.max(4, Math.round(l.count * quality)));
    // a surface squarely facing the light, with nothing in the way, gets 1
    const full = dirs.reduce((s, d) => s + Math.max(0, d.dot(l.dir.clone().normalize())), 0);
    for (const d of dirs) lamps.push({ d, gain: [0, 1, 2, 3].map((c) => (c === ch ? 1 / full : 0)), wrap: l.name === 'lamp' ? 0.12 : 0.05 });
  });

  const cam1 = new THREE.OrthographicCamera(-box, box, box, -box, 0.05, 1.45);
  const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  const flat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }', side: THREE.DoubleSide });
  const lightMat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: LIGHT_FRAG, side: THREE.DoubleSide,
    transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    depthFunc: THREE.EqualDepth, depthWrite: false,
    uniforms: { toLight: { value: v3(0, 1, 0) }, gain: { value: new THREE.Vector4() }, toMap: { value: new THREE.Matrix4() }, map: { value: mapRT.depthTexture }, texel: { value: 1 / shadowMap }, wrap: { value: 0 } },
  });

  const looks = new Map(); // a mesh's own material → its colouring material
  const colourOf = (m, look) => {
    if (looks.has(m)) { const k = looks.get(m); k.uniforms.base.value.copy(m.color); return k; }
    const L = LOOKS[look];
    const defines = {};
    if (m.map) defines.MAP = '';
    const k = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: COLOUR_FRAG, defines, side: THREE.DoubleSide,
      uniforms: {
        light: { value: lightRT.texture }, size: { value: new THREE.Vector2(W, W) }, base: { value: m.color.clone() }, map: { value: m.map || null },
        toLamp: { value: LIGHTS[0].dir.clone().normalize() }, eye: { value: v3(0, 0, 0) },
        mixE: { value: v3(...L.mixE) }, lift: { value: v3(...(L.lift || [0, 0, 0])) }, depth: { value: v3(...L.depth) }, shine: { value: L.shine }, floorE: { value: L.floor || 0 }, edge: { value: L.edge }, edgeTint: { value: v3(...L.edgeTint) },
      },
    });
    looks.set(m, k);
    return k;
  };

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv2; void main() { vUv2 = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: RESOLVE_FRAG,
    uniforms: { map: { value: colourRT.texture }, px: { value: new THREE.Vector2(1 / W, 1 / W) }, ss: { value: ss } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  }));
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene(); quadScene.add(quad);
  const quadCam = new THREE.Camera();

  /* Draws the scene into the renderer's canvas (premultiplied alpha, clear background). Every mesh's
     look comes from mesh.userData.look (skin / sleeve / note). */
  function render(scene, cam) {
    const keep = { auto: gl.autoClear, tone: gl.toneMapping, map: gl.shadowMap.enabled, rt: gl.getRenderTarget() };
    gl.autoClear = false; gl.toneMapping = THREE.NoToneMapping; gl.shadowMap.enabled = false;
    gl.setClearColor(0x000000, 0);
    scene.updateMatrixWorld(true);
    cam.updateMatrixWorld(true);
    scene.matrixWorldAutoUpdate = false;

    // what's visible, then add the light up on just that
    gl.setRenderTarget(lightRT); gl.clear();
    scene.overrideMaterial = flat; gl.render(scene, cam);
    const u = lightMat.uniforms;
    for (const l of lamps) {
      cam1.position.copy(target).addScaledVector(l.d, 0.75);
      cam1.up.set(0, 0, 1);
      if (Math.abs(l.d.z) > 0.95) cam1.up.set(1, 0, 0);
      cam1.lookAt(target);
      cam1.updateMatrixWorld(true);
      gl.setRenderTarget(mapRT); gl.clear();
      scene.overrideMaterial = depthOnly; gl.render(scene, cam1);
      u.toLight.value.copy(l.d); u.gain.value.set(...l.gain); u.wrap.value = l.wrap;
      u.toMap.value.multiplyMatrices(cam1.projectionMatrix, cam1.matrixWorldInverse);
      gl.setRenderTarget(lightRT);
      scene.overrideMaterial = lightMat; gl.render(scene, cam);
    }
    scene.overrideMaterial = null;

    // colour it
    const own = [];
    scene.traverse((o) => {
      if (!o.isMesh) return;
      own.push([o, o.material]);
      const look = o.userData.look || 'skin';
      const swap = (m) => { const k = colourOf(m, look); k.uniforms.eye.value.setFromMatrixPosition(cam.matrixWorld); return k; };
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    });
    gl.setRenderTarget(colourRT); gl.clear();
    gl.render(scene, cam);
    for (const [o, m] of own) o.material = m;
    scene.matrixWorldAutoUpdate = true;

    gl.setRenderTarget(keep.rt); gl.clear();
    gl.render(quadScene, quadCam);
    gl.autoClear = keep.auto; gl.toneMapping = keep.tone; gl.shadowMap.enabled = keep.map;
  }
  return { render, lightRT, colourRT, looks };
}
