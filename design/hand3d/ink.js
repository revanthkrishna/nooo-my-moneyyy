/* Ink renderer: toon fills + a thick silhouette outline (OutlineEffect) + thinner inner lines
   found by edge detection on normals and depth (finger gaps, knuckles, the edges of the notes). */
import * as THREE from 'three';
import { OutlineEffect } from 'three/addons/effects/OutlineEffect.js';

const INK_LINEAR = [0.008, 0.008, 0.008];

const EDGE_FRAG = /* glsl */`
  uniform sampler2D tNormal;
  uniform sampler2D tDepth;
  uniform vec2 texel;
  uniform float cameraNear;
  uniform float cameraFar;
  uniform float normalEdge;
  uniform float depthEdge;
  uniform float width;
  uniform vec3 inkColor;
  varying vec2 vUv;

  float linDepth(vec2 uv) {
    float z = texture2D(tDepth, uv).x;
    float ndc = z * 2.0 - 1.0;
    return (2.0 * cameraNear * cameraFar) / (cameraFar + cameraNear - ndc * (cameraFar - cameraNear));
  }
  vec3 nrm(vec2 uv) { return texture2D(tNormal, uv).xyz * 2.0 - 1.0; }
  float hasGeo(vec2 uv) { return texture2D(tNormal, uv).a; }

  void main() {
    vec2 o = texel * width;
    vec3 n0 = nrm(vUv);
    float d0 = linDepth(vUv);
    float g0 = hasGeo(vUv);
    float e = 0.0;
    // Compare with 8 neighbours.
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398;
      vec2 uv = vUv + vec2(cos(a), sin(a)) * o;
      float g = hasGeo(uv);
      if (g0 < 0.5) continue;                  // outside the hands: the outline pass handles it
      if (g < 0.5) { e = 1.0; continue; }      // a hand's edge against a note or the background
      float dn = 1.0 - dot(n0, nrm(uv));
      float dd = abs(d0 - linDepth(uv)) / d0;
      e = max(e, smoothstep(normalEdge, normalEdge * 1.6, dn));
      e = max(e, smoothstep(depthEdge, depthEdge * 1.6, dd));
    }
    gl_FragColor = vec4(inkColor, e);
  }
`;

const VERT = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export class InkRenderer {
  constructor(renderer, { outline = 0.012, normalEdge = 0.32, depthEdge = 0.035, width = 1.2 } = {}) {
    this.renderer = renderer;
    this.outline = new OutlineEffect(renderer, { defaultThickness: outline, defaultColor: INK_LINEAR });
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.rt = new THREE.WebGLRenderTarget(size.x, size.y, { samples: 0 });
    this.rt.depthTexture = new THREE.DepthTexture(size.x, size.y);
    this.normalMat = new THREE.MeshNormalMaterial();
    this.depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
    this.maskMat = new THREE.ShaderMaterial({
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
      blending: THREE.NoBlending,
    });
    this.quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: EDGE_FRAG,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          tNormal: { value: this.rt.texture },
          tDepth: { value: this.rt.depthTexture },
          texel: { value: new THREE.Vector2(1 / size.x, 1 / size.y) },
          cameraNear: { value: 0.05 },
          cameraFar: { value: 10 },
          normalEdge: { value: normalEdge },
          depthEdge: { value: depthEdge },
          width: { value: width },
          inkColor: { value: new THREE.Color(0x161616) },
        },
      }),
    );
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quad);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  setOutline(t) {
    this.outline = new OutlineEffect(this.renderer, { defaultThickness: t, defaultColor: INK_LINEAR });
  }

  render(scene, camera) {
    const r = this.renderer;
    const u = this.quad.material.uniforms;
    u.cameraNear.value = camera.near;
    u.cameraFar.value = camera.far;
    // 1. normals + depth (alpha marks where there is geometry)
    // Notes (layer 1) draw no inner lines of their own (their ink border is part of their drawing),
    // but they still cover whatever is behind them: paint them as "no geometry" over the hands.
    camera.layers.set(0);
    scene.overrideMaterial = this.normalMat;
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, true);
    r.render(scene, camera);
    camera.layers.set(1);
    scene.overrideMaterial = this.maskMat;
    const auto0 = r.autoClear;
    r.autoClear = false;
    r.render(scene, camera);
    r.autoClear = auto0;
    scene.overrideMaterial = null;
    camera.layers.enable(0);
    camera.layers.enable(1);
    // 2. colour + silhouette
    r.setRenderTarget(null);
    r.setClearColor(0xffffff, 0);
    r.clear(true, true, true);
    this.outline.render(scene, camera);
    // 2b. Outlines of fingers lying under a note would poke through it (the outline shell is fatter
    // than the gap). Draw the notes again, hidden only by real hand surfaces in front of them.
    const auto1 = r.autoClear;
    r.autoClear = false;
    r.clearDepth();
    camera.layers.set(0);
    scene.overrideMaterial = this.depthOnly;
    r.render(scene, camera);
    scene.overrideMaterial = null;
    camera.layers.set(1);
    r.render(scene, camera);
    camera.layers.enable(0);
    camera.layers.enable(1);
    r.autoClear = auto1;
    // 3. inner lines on top
    const auto = r.autoClear;
    r.autoClear = false;
    r.render(this.quadScene, this.quadCam);
    r.autoClear = auto;
  }
}
