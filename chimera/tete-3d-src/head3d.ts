/**
 * La tête 3D de CHIMERA (le rendu filaire de l'appli, src/ui/render/anatomy3d.ts) pour la roue des voyelles.
 * Le moteur doit être prêt avant de charger le rendu (engine.ts lit son catalogue au chargement) : d'où l'import différé.
 */
import { initChimera } from "../../src/chimera-vocal-synth/src/wasm/chimera.ts";

export async function createHead(wrap: HTMLElement, wasm: BufferSource, female: number) {
  await initChimera(wasm);
  const impl = await import("./head3d-impl.ts");
  return impl.mount(wrap, female);
}
(window as any).ChimeraHead = { createHead };
