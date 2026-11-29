import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Anatomy3D } from "../../src/chimera-vocal-synth/src/ui/render/anatomy3d.ts";
import { Glow } from "../../src/chimera-vocal-synth/src/ui/render/vector.ts";
import { VoiceModel } from "../../src/chimera-vocal-synth/src/ui/analysis.ts";
import { NEUTRAL, type HumanArtic } from "../../src/chimera-vocal-synth/src/wasm/engine.ts";
import { TELE_HEADER, TELE_LABELS, decodeTelemetry } from "../../src/chimera-vocal-synth/src/worklet/telemetry.ts";
import type { TelemetryMessage } from "../../src/chimera-vocal-synth/src/worklet/protocol.ts";

const VIEW = { pressure: true, particles: true, grid: false, calipers: false };
/** cadrage serré sur le conduit vocal (gorge et bouche) plutôt que sur toute la tête : glotte en (0, 0), lèvres vers x 6,5 */
const ZOOM = 0.56;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function mount(wrap: HTMLElement, female0: number) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%";
  wrap.appendChild(canvas);
  const ctx = canvas.getContext("2d")!;
  const glCanvas = document.createElement("canvas");
  const gl = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: false });
  gl.outputColorSpace = THREE.LinearSRGBColorSpace;
  gl.setClearColor(0x000000, 1);
  const r = new Anatomy3D();
  r.centred = true;
  const glow = new Glow();
  const camera = r.camera;
  // tourner à la souris ; au doigt, la page doit pouvoir défiler : on tourne avec les boutons de vue
  const touch = matchMedia("(pointer: coarse)").matches;
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.rotateSpeed = 0.7;
  controls.enableZoom = !touch;
  controls.enablePan = false;
  controls.minDistance = 20;
  controls.maxDistance = 220;
  if (touch) { controls.enabled = false; canvas.style.touchAction = "pan-y"; }

  let female = female0, model = new VoiceModel({ female, child: 0 }, 48000), posed: VoiceModel | null = null;
  let tele: TelemetryMessage | null = null, artic: HumanArtic = { ...NEUTRAL };
  const tween = { on: false, t: 0, dur: 1, p0: new THREE.Vector3(), q0: new THREE.Vector3(), p1: new THREE.Vector3(), q1: new THREE.Vector3() };
  const s0 = new THREE.Spherical(), s1 = new THREE.Spherical(), off = new THREE.Vector3();
  const moveTo = (pos: THREE.Vector3, target: THREE.Vector3, dur: number) => {
    tween.p0.copy(camera.position); tween.q0.copy(controls.target); tween.p1.copy(pos); tween.q1.copy(target);
    tween.t = 0; tween.dur = dur; tween.on = true;
  };
  const stepTween = (dt: number) => {
    if (!tween.on) return;
    tween.t = Math.min(1, tween.t + dt / tween.dur);
    const e = ease(tween.t);
    s0.setFromVector3(off.copy(tween.p0).sub(tween.q0));
    s1.setFromVector3(off.copy(tween.p1).sub(tween.q1));
    let dth = s1.theta - s0.theta;
    dth -= Math.round(dth / (2 * Math.PI)) * 2 * Math.PI;
    s0.set(s0.radius + (s1.radius - s0.radius) * e, s0.phi + (s1.phi - s0.phi) * e, s0.theta + dth * e);
    controls.target.lerpVectors(tween.q0, tween.q1, e);
    camera.position.copy(controls.target).add(off.setFromSpherical(s0));
    if (tween.t >= 1) tween.on = false;
  };
  controls.addEventListener("start", () => (tween.on = false));

  const poses = (m: VoiceModel) => {
    const p = r.poses(m), k = m.tract.scale, target = new THREE.Vector3(3.2 * k, 5.6 * k, 0);
    const at = (q: THREE.Vector3) => target.clone().add(q.clone().sub(p.target).multiplyScalar(ZOOM));
    return { target, home: at(p.home), side: at(p.side) };
  };
  let w = 0, h = 0, dpr = 1;
  const fit = () => {
    const b = wrap.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = b.width; h = b.height;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    gl.setPixelRatio(dpr);
    gl.setSize(Math.max(1, w), Math.max(1, h), false);
    r.resize(Math.max(1, w), Math.max(1, h));
    if (posed) { const p = poses(posed); moveTo(view === "side" ? p.side : p.home, p.target, 0.3); }
  };
  const ro = new ResizeObserver(fit);
  ro.observe(wrap);

  // dessine seulement quand la tête est à l'écran
  let visible = true;
  const io = new IntersectionObserver((es) => { visible = es[0].isIntersecting; if (visible && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } });
  io.observe(wrap);

  let view: "home" | "side" = "side";
  let raf = 0, last = performance.now();
  const loop = (now: number) => {
    raf = 0;
    if (!visible || document.hidden) return;
    const dt = Math.min(0.05, (now - last) / 1000), elapsed = Math.min(0.5, (now - last) / 1000);
    last = now;
    const t = tele && tele.body.female === female ? tele : null;
    const a = t ? VoiceModel.articFromArray(t.t.artic) : artic;
    r.face.update(t, elapsed);
    if (w > 0 && h > 0) {
      if (posed !== model) {
        const p = poses(model);
        if (!posed) { camera.position.copy(p.home); controls.target.copy(p.target); moveTo(p.side, p.target, 1.6); }
        else moveTo(view === "side" ? p.side : p.home, p.target, 0.6);
        posed = model;
      }
      stepTween(dt);
      controls.update(dt);
      r.update(model, model.frame(a), a, t, VIEW, dt);
      gl.render(r.scene, camera);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(glCanvas, 0, 0, canvas.width, canvas.height);
      glow.apply(canvas, ctx, dpr);
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && visible && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } });

  return {
    /** le bloc de télémétrie brut du worklet (copie), ses étiquettes, et le corps qui chante */
    telemetry(block: Float64Array, labels: Uint8Array, body: { female: number; child: number }) {
      const { t, nPh, nOr } = decodeTelemetry(block, labels);
      tele = { type: "telemetry", t, load: 0, body, nPh, nOr, beatStep: -1 };
    },
    setBody(f: number) {
      if (f === female) return;
      female = f;
      const old = model;
      model = new VoiceModel({ female, child: 0 }, 48000);
      queueMicrotask(() => old.dispose());
    },
    /** "side" : de profil (comme la vidéo) ; "home" : de trois quarts */
    view(v: "home" | "side") {
      view = v;
      const p = poses(model);
      moveTo(v === "side" ? p.side : p.home, p.target, 0.9);
    },
    TELE_HEADER, TELE_LABELS,
  };
}
