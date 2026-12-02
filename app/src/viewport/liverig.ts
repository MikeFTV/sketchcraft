// Live render's drawing (#297). While the camera moves the view draws one fast frame straight to the canvas. When it
// stops, this rig takes over: it draws jittered samples of the picture through a post chain (ambient occlusion, bloom,
// tone mapping) and blends them, one per frame, into an accumulation buffer that is shown after each. Soft shadows
// (the sun's position shifts a little each sample), smooth edges and clean occlusion all come from that blend, so
// the picture sharpens for a moment and then stays. The logic of the samples is in live.ts.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { setupAO, skipAO, syncAO } from "./ao";
import { pixelJitter, sunDiscJitter } from "./live";

/** How much of the sky model's physical brightness the visible sky keeps. */
const SKY_GAIN = 0.25;
/** And how much of it lights the model: the sun is the key light, the sky the soft fill under it. */
const ENV_GAIN = 0.09;
/** How much of the sky's blue the light on the model keeps (1: all of it, a blue cast on every white wall). */
const ENV_SATURATION = 0.5;
/** The ground's bounce light below the horizon, against the horizon's brightness, and its warm colour. */
const ENV_BOUNCE = 1.0;
const GROUND_TINT = [1.0, 0.94, 0.84];

const VERT = "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }";

/** The sun's apparent size is half a degree; a few times that reads as a soft, natural shadow edge. */
const SUN_SPREAD = Math.tan(THREE.MathUtils.degToRad(1.6));

export interface SampleOptions {
  cam: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  /** how far the camera is from what it looks at (ambient occlusion's reach) */
  dist: number;
  ao: boolean;
  bloom: boolean;
  /** the sun, and where it sits for an unjittered picture */
  sun: THREE.DirectionalLight;
  sunAt: THREE.Vector3;
  /** how far the sun is from what it lights (the jitter is a fraction of it) */
  sunDist: number;
}

export class LiveRig {
  private composer: EffectComposer;
  private rp: RenderPass;
  private gt: GTAOPass;
  private bloom: UnrealBloomPass;
  private out: OutputPass;
  private accum: THREE.WebGLRenderTarget;
  private blend: THREE.ShaderMaterial;
  private show: THREE.ShaderMaterial;
  private quad: FullScreenQuad;
  /** samples blended into the picture so far */
  samples = 0;

  constructor(readonly renderer: THREE.WebGLRenderer, world: THREE.Scene, cam: THREE.Camera) {
    const css = renderer.getSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(css.x, css.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.renderToScreen = false; // the blend below puts it on the canvas
    this.rp = new RenderPass(world, cam);
    this.gt = new GTAOPass(world, cam, css.x, css.y);
    this.gt.output = GTAOPass.OUTPUT.Default;
    setupAO(this.gt);
    this.bloom = new UnrealBloomPass(css.clone(), 0.2, 0.4, 1.6);
    this.out = new OutputPass();
    for (const p of [this.rp, this.gt, this.bloom, this.out]) this.composer.addPass(p);
    this.accum = new THREE.WebGLRenderTarget(css.x, css.y, { type: THREE.HalfFloatType, depthBuffer: false });
    this.blend = new THREE.ShaderMaterial({
      uniforms: { tex: { value: null }, w: { value: 1 } },
      vertexShader: VERT,
      fragmentShader: "uniform sampler2D tex; uniform float w; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(tex, vUv).rgb, w); }",
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      depthTest: false,
      depthWrite: false,
    });
    this.show = new THREE.ShaderMaterial({
      uniforms: { tex: { value: null } },
      vertexShader: VERT,
      fragmentShader: "uniform sampler2D tex; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(tex, vUv).rgb, 1.0); }",
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.blend);
    this.resize();
  }

  /** The canvas changed size or pixel ratio: size every buffer to it, and start the picture again. */
  resize() {
    const r = this.renderer;
    const css = r.getSize(new THREE.Vector2());
    const px = r.getPixelRatio();
    this.composer.setPixelRatio(px);
    this.composer.setSize(css.x, css.y);
    const buf = r.getDrawingBufferSize(new THREE.Vector2());
    this.accum.setSize(buf.x, buf.y);
    this.samples = 0;
  }

  /** Something changed: the next sample starts a new picture. */
  reset() {
    this.samples = 0;
  }

  /** Draw the next sample and show the blend so far. */
  sample(o: SampleOptions) {
    const r = this.renderer;
    const buf = r.getDrawingBufferSize(new THREE.Vector2());
    const i = this.samples;
    const [jx, jy] = pixelJitter(i);
    // the sample's own sub-pixel shift (a view offset the size of the canvas moves the picture, not the frame)
    o.cam.setViewOffset(buf.x, buf.y, jx, jy, buf.x, buf.y);
    // the sun a little off its place, round a disc: shadows blend into a soft edge
    if (i > 0) {
      const [dx, dy] = sunDiscJitter(i);
      const toSun = o.sunAt.clone().sub(o.sun.target.position).normalize();
      const side = new THREE.Vector3().crossVectors(toSun, new THREE.Vector3(0, 0, 1));
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      side.normalize();
      const up = new THREE.Vector3().crossVectors(side, toSun).normalize();
      o.sun.position.copy(o.sunAt).addScaledVector(side, dx * o.sunDist * SUN_SPREAD).addScaledVector(up, dy * o.sunDist * SUN_SPREAD);
    }
    this.rp.camera = o.cam;
    this.gt.enabled = o.ao;
    this.bloom.enabled = o.bloom;
    syncAO(this.gt, o.cam, o.dist);
    this.composer.render();
    o.cam.clearViewOffset();
    o.sun.position.copy(o.sunAt);
    // blend it in: the picture so far weighs i/(i+1), this sample 1/(i+1)
    const w = 1 / (i + 1);
    this.blend.uniforms.tex.value = this.composer.readBuffer.texture;
    this.blend.uniforms.w.value = w;
    this.quad.material = this.blend;
    const was = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(this.accum);
    this.quad.render(r);
    r.autoClear = was;
    this.samples++;
    this.present();
  }

  /** Put the blended picture on the canvas. */
  present() {
    const r = this.renderer;
    this.show.uniforms.tex.value = this.accum.texture;
    this.quad.material = this.show;
    r.setRenderTarget(null);
    this.quad.render(r);
  }

  dispose() {
    this.composer.dispose();
    this.accum.dispose();
    this.blend.dispose();
    this.show.dispose();
    this.quad.dispose();
  }
}

/** A physically based sky for the sun's place: it lights the model (through a reflection map) and is drawn behind it. */
export class LiveSky {
  /** the visible sky, drawn behind the model and following the camera (Z up) */
  readonly group = new THREE.Group();
  private readonly sky = new Sky();
  /** the ground the model stands on, out to the horizon: a flat, matte plane that takes the sun's shadows */
  readonly ground = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), new THREE.MeshStandardMaterial({ color: 0xc9ccbd, roughness: 1, metalness: 0 }));
  private readonly envScene = new THREE.Scene();
  private readonly envSky = new Sky();
  private pmrem: THREE.PMREMGenerator | null = null;
  private target: THREE.WebGLRenderTarget | null = null;
  private key = "";

  constructor() {
    this.group.add(this.sky);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1000;
    this.sky.raycast = () => {};
    skipAO(this.sky);
    skipAO(this.group);
    skipAO(this.ground);
    this.ground.receiveShadow = true;
    this.ground.visible = false;
    this.ground.raycast = () => {}; // clicks go through to the model's own ground and faces
    this.ground.material.polygonOffset = true;
    this.ground.material.polygonOffsetFactor = 8;
    this.ground.material.polygonOffsetUnits = 16;
    this.group.visible = false;
    this.envScene.add(this.envSky);
    for (const s of [this.sky, this.envSky]) {
      // three's Sky works in a Y-up world; the model's is Z up: read every world position as (x, z, -y)
      s.material.vertexShader = s.material.vertexShader.replace("vWorldPosition = worldPosition.xyz;", "vWorldPosition = vec3(worldPosition.x, worldPosition.z, -worldPosition.y);");
      s.material.fragmentShader = s.material.fragmentShader.replace("vWorldPosition - cameraPosition", "vWorldPosition - vec3(cameraPosition.x, cameraPosition.z, -cameraPosition.y)");
      const u = s.material.uniforms;
      u.turbidity.value = 4.5;
      u.rayleigh.value = 0.7;
      u.mieCoefficient.value = 0.004;
      u.mieDirectionalG.value = 0.8;
    }
    // the picture's sky is scaled to a screen's range: left at physical brightness, bloom would glow over the whole view
    this.sky.material.fragmentShader = this.sky.material.fragmentShader.replace("gl_FragColor = vec4( texColor, 1.0 );", `gl_FragColor = vec4( texColor * ${SKY_GAIN.toFixed(3)}, 1.0 );`);
    // The light the model gets is not the sky as seen: a pure blue dome tints every white wall blue, and a sky below the
    // horizon leaves nothing to light the undersides. So the lighting sky is partly grey, and below the horizon it is
    // the sunlit ground bouncing a warm light back up (as bright as the horizon, in the ground's own colour).
    const envU = this.envSky.material.uniforms;
    envU.skySat = { value: ENV_SATURATION };
    envU.bounce = { value: ENV_BOUNCE };
    this.envSky.material.fragmentShader = this.envSky.material.fragmentShader
      .replace("uniform float showSunDisc;", "uniform float showSunDisc;\nuniform float skySat;\nuniform float bounce;")
      .replace(
        "gl_FragColor = vec4( texColor, 1.0 );",
        `float lum = dot( texColor, vec3( 0.2126, 0.7152, 0.0722 ) );
        vec3 lit = mix( vec3( lum ), texColor, skySat );
        if ( direction.y < 0.0 ) lit = vec3( ${GROUND_TINT.map((v) => v.toFixed(3)).join(", ")} ) * lum * bounce;
        gl_FragColor = vec4( lit * ${ENV_GAIN.toFixed(4)}, 1.0 );`
      );
    this.sky.material.uniforms.showSunDisc.value = true;
    this.envSky.material.uniforms.showSunDisc.value = false;
  }

  /** The sun is `dir` (a unit vector in the model's Z-up world). Rebuilds the reflection map when it moved. */
  setSun(renderer: THREE.WebGLRenderer, dir: THREE.Vector3): THREE.Texture {
    // the sky's own coordinates are Y up: (x, y, z) in the model is (x, z, -y) there
    const local = new THREE.Vector3(dir.x, dir.z, -dir.y);
    this.sky.material.uniforms.sunPosition.value.copy(local);
    this.envSky.material.uniforms.sunPosition.value.copy(local);
    const key = [dir.x, dir.y, dir.z].map((v) => v.toFixed(3)).join(",");
    if (!this.pmrem) this.pmrem = new THREE.PMREMGenerator(renderer);
    if (key !== this.key || !this.target) {
      this.key = key;
      this.target?.dispose();
      this.envSky.scale.setScalar(1000);
      this.target = this.pmrem.fromScene(this.envScene, 0, 0.1, 2000);
    }
    return this.target.texture;
  }

  /** Follow the camera, with a size that stays inside its far plane. */
  follow(cam: THREE.Camera, size: number) {
    this.group.position.copy(cam.position);
    this.sky.scale.setScalar(size);
  }

  dispose() {
    this.target?.dispose();
    this.target = null;
    this.pmrem?.dispose();
    this.pmrem = null;
    this.key = "";
    this.ground.geometry.dispose();
    this.ground.material.dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.envSky.geometry.dispose();
    this.envSky.material.dispose();
  }
}
