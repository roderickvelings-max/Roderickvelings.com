/*
 * La voix CHIMERA pour la roue des voyelles : une voyelle chantée par un conduit vocal simulé
 * (poumons, plis vocaux, gorge, bouche), au lieu d'un son de synthé filtré.
 * Moteur : CHIMERA de Jameson Hodge (https://github.com/jamesondh/chimera-vocal-synth, licence MIT,
 * voir LICENSE-chimera.txt), compilé par .github/workflows/chimera-wasm.yml.
 *
 * window.ChimeraVoice.preload()                     charge le moteur à l'avance (sans son)
 * window.ChimeraVoice.sing(ipa, midi, opts) → bool  chante ; false si le moteur est indisponible
 *   opts : {female: 0..1, dur: secondes, onFail: () => …}  (onFail : le moteur n'a pas pu chanter)
 * window.ChimeraVoice.attachCutaway(svg)            dessine dans ce <svg> la coupe du conduit vocal,
 *   animée par la position réelle des articulateurs du moteur (secours sans WebGL)
 * window.ChimeraVoice.sing(ipa, midi, {mouthOf: ipa2, jawPlus: cm})  garde la voyelle ipa, ouvre la bouche comme pour ipa2
 * window.ChimeraVoice.setTwang(0 | 1 | 2, dose)    sans twang, twang oral, twang nasal ; dose de 0 à 1 (notes suivantes)
 * window.ChimeraVoice.attachHead(div, female) → Promise<tête>  la tête 3D filaire de CHIMERA dans ce <div>
 *   (tete-3d.js : le rendu de l'appli CHIMERA, avec three.js) ; tête.view('side' | 'home'), tête.setBody(0 | 1)
 */
(function () {
  const BASE = new URL('.', document.currentScript.src).href;
  const VIBRATO = 35; // cents, la valeur par défaut de CHIMERA
  let mod = null, bytes = null, x = null, loading = null, failed = false;
  let ctx = null, node = null, nodeReady = null;
  let cat = null, exhale = null, body = null, nextTag = 1, sounding = null, offTimer = null;
  const tails = [];

  const enc = new TextEncoder(), dec = new TextDecoder();
  function call(fn, args) {
    const bytes = enc.encode(JSON.stringify(Object.assign({ fn }, args || {})));
    const p = x.chimera_alloc(bytes.length);
    new Uint8Array(x.memory.buffer, p, bytes.length).set(bytes);
    const status = x.chimera_call(p, bytes.length);
    x.chimera_free(p, bytes.length);
    const v = JSON.parse(dec.decode(new Uint8Array(x.memory.buffer, x.chimera_result_ptr(), x.chimera_result_len())));
    if (status !== 0) throw new Error('CHIMERA ' + fn + ' : ' + v.error);
    return v;
  }

  function preload() {
    if (loading) return loading;
    loading = (async () => {
      if (!window.AudioWorkletNode || !window.WebAssembly) throw new Error('navigateur trop ancien');
      const res = await fetch(BASE + 'chimera.wasm');
      if (!res.ok) throw new Error('moteur absent (HTTP ' + res.status + ')');
      bytes = await res.arrayBuffer();
      mod = await WebAssembly.compile(bytes);
      x = (await WebAssembly.instantiate(mod, {})).exports;
      cat = call('catalog');
      exhale = cat.exhaleLabel;
    })();
    loading.catch(() => { failed = true; });
    return loading;
  }

  // Le contexte audio naît et reprend pendant le geste (iPhone : sinon il reste muet).
  function ensureContext() {
    if (!ctx) {
      try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) {}
      try { ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 }); }
      catch (e) { ctx = new (window.AudioContext || window.webkitAudioContext)(); }
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  }

  function ensureNode() {
    if (nodeReady) return nodeReady;
    nodeReady = (async () => {
      await preload();
      await ctx.audioWorklet.addModule(BASE + 'worklet.js');
      node = new AudioWorkletNode(ctx, 'chimera-roue', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { module: mod } });
      node.port.onmessage = (e) => {
        if (e.data.type === 'error') { failed = true; console.warn(e.data.message); }
        else if (e.data.type === 'tele') {
          const b = e.data.block;
          if (cut) showArtic(Array.from(b.subarray(16, 16 + b[11])));
          if (head) head.telemetry(b, e.data.labels, e.data.body);
        }
      };
      const gain = ctx.createGain(); gain.gain.value = 0.9;
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4;
      node.connect(gain).connect(comp).connect(ctx.destination);
    })();
    nodeReady.catch(() => { failed = true; });
    return nodeReady;
  }

  const send = (m) => node.port.postMessage(m);
  const syllable = (ipa) => ({ text: ipa, onset: [], nucleus: { ipa, stress: 1 }, coda: [], wordEnd: true, phraseEnd: false });

  function noteOff() {
    const s = sounding;
    if (!s) return;
    sounding = null;
    send({ type: 'release', tag: s.tag });
    send({ type: 'release', tag: s.tag + 1 });
    const gs = call('planNoteOff', { syl: s.syl, midi: s.midi, body });
    if (!gs.length) return;
    const tag = nextTag; nextTag += 2;
    send({ type: 'schedule', gestures: gs.map((g) => Object.assign({}, g, { tag: g.label === exhale ? tag + 1 : tag })), lead: 0.006 });
    tails.push(tag); if (tails.length > 8) tails.shift();
  }

  function noteOn(ipa, midi, female, dur, mouthOf, jawPlus) {
    if (!body || body.female !== female) {
      if (sounding) { clearTimeout(offTimer); noteOff(); }
      body = { female, child: 0 };
      send({ type: 'body', female, child: 0 });
      cutBody = female;
      if (head) head.setBody(female);
    }
    // la respiration de fin de la note d'avant ne doit pas rouvrir les plis sur cette attaque
    for (const t of tails.splice(0)) send({ type: 'release', tag: t + 1 });
    const syl = syllable(ipa), from = sounding;
    clearTimeout(offTimer);
    if (from) { send({ type: 'release', tag: from.tag }); send({ type: 'release', tag: from.tag + 1 }); }
    const tag = nextTag; nextTag += 2;
    const options = { body, vibrato: VIBRATO, tag };
    if (from) options.legatoFrom = { syl: from.syl, midi: from.midi };
    let gs = call('planNoteOn', { syl, midi, options });
    if ((mouthOf && mouthOf !== ipa) || jawPlus) gs = mouthify(gs, mouthOf && mouthOf !== ipa ? call('planNoteOn', { syl: syllable(mouthOf), midi, options: { body, vibrato: VIBRATO, tag: 99990 } }) : null, jawPlus || 0);
    send({ type: 'schedule', gestures: twangify(gs), lead: 0.01 });
    sounding = { tag, syl, midi };
    offTimer = setTimeout(noteOff, dur * 1000);
  }

  /* Ouvrir ou fermer la bouche sans changer de voyelle : on garde la langue et la forme des lèvres de la voyelle,
     on prend l'ouverture de la mâchoire et des lèvres d'une autre voyelle (plus ouverte ou plus fermée). */
  const vowelOf = (gs) => gs.find((g) => g.targets && 'jaw' in g.targets);
  function mouthify(gs, ref, jawPlus) {
    const rv = ref && vowelOf(ref);
    return gs.map((g) => {
      if (!g.targets || !('jaw' in g.targets)) return g;
      const t = Object.assign({}, g.targets);
      if (rv) { t.jaw = rv.targets.jaw; if ('lipAp' in rv.targets) t.lipAp = Math.max(t.lipAp ?? 0, rv.targets.lipAp); }
      if (jawPlus) { t.jaw = clamp('jaw', t.jaw + jawPlus); t.lipAp = clamp('lipAp', (t.lipAp ?? cat.neutral.lipAp) + jawPlus * 0.5); }
      return Object.assign({}, g, { targets: t });
    });
  }

  /* Le twang : on modifie le geste de la voyelle (celui qui règle la mâchoire, la langue, les lèvres).
     Épilarynx resserré (l'entonnoir au-dessus des plis vocaux), fausses cordes écartées, larynx plus haut,
     dos de langue plus haut et racine un peu en arrière (gorge en mégaphone), bouche plus large ;
     voile fermé pour le twang oral, ouvert pour le twang nasal. */
  let twang = 0, dose = 1;
  const clamp = (k, v) => { const sp = cat && cat.articSpecs && cat.articSpecs[k]; return sp ? Math.min(sp.max, Math.max(sp.min, v)) : v; };
  function twangify(gs) {
    if (!twang) return gs;
    return gs.map((g) => {
      if (!g.targets || !('jaw' in g.targets)) return g;
      const t = Object.assign({}, g.targets), n = cat.neutral, d = dose;
      t.epilarynx = 0.95 * d;
      t.ventricular = 0;
      t.larynx = clamp('larynx', (t.larynx ?? n.larynx) + 1.1 * d);
      t.root = clamp('root', (t.root ?? n.root) - 0.35 * d);
      t.tbY = clamp('tbY', (t.tbY ?? n.tbY) + 0.45 * d);
      const lw = t.lipWidth ?? n.lipWidth;
      t.lipWidth = lw + (Math.max(lw, 0.85) - lw) * d;
      t.lipAp = clamp('lipAp', (t.lipAp ?? n.lipAp) + 0.15 * d);
      t.velum = twang === 2 ? 0.25 + 0.65 * d : -0.25;
      return Object.assign({}, g, { targets: t });
    });
  }
  function setTwang(v, d) { twang = v | 0; if (d != null) dose = Math.max(0, Math.min(1, +d)); }

  function sing(ipa, midi, opts) {
    if (failed) return false;
    opts = opts || {};
    try { ensureContext(); } catch (e) { failed = true; return false; }
    ensureNode()
      .then(() => { if (!failed) noteOn(ipa, midi, opts.female ? 1 : 0, opts.dur || 1.2, opts.mouthOf, opts.jawPlus); else throw new Error('moteur arrêté'); })
      .catch((e) => { failed = true; console.warn('CHIMERA indisponible :', e); if (opts.onFail) opts.onFail(); });
    return true;
  }

  /* ---------- la coupe du conduit vocal (vue de profil, le visage tourné vers la droite) ---------- */
  let cut = null, cutBody = 0, model = null, pending = null, raf = 0;
  const VB = { x0: -2.6, x1: 8.8, y0: -0.7, y1: 11.7 }; // cm, glotte en (0, 0)
  const pts = (a) => a.map((p) => p.x.toFixed(2) + ',' + (-p.y).toFixed(2)).join(' ');

  function modelFor(female) {
    const sr = ctx ? ctx.sampleRate : 48000, key = female + '/' + sr;
    if (model && model.key === key) return model.id;
    if (model) { try { call('dropModel', { model: model.id }); } catch (e) {} }
    model = { key, id: call('model', { body: { female, child: 0 }, sampleRate: sr }).model };
    return model.id;
  }

  function draw(artic) {
    raf = 0;
    if (!cut || !x) return;
    const a = {};
    cat.articKeys.forEach((k, i) => (a[k] = artic ? artic[i] : cat.neutral[k]));
    const f = call('frame', { model: modelFor(cutBody), artic: a });
    const air = pts(f.outer) + ' ' + pts(f.inner.slice().reverse());
    cut.innerHTML =
      `<defs><clipPath id="cpClip"><rect x="${VB.x0}" y="${-VB.y1}" width="${VB.x1 - VB.x0}" height="${VB.y1 - VB.y0}"/></clipPath></defs>` +
      `<g clip-path="url(#cpClip)" stroke-linejoin="round" stroke-linecap="round">` +
      `<polygon class="cp-air" points="${air}"/>` +
      `<polygon class="cp-nose" points="${pts(f.nasalCavity)}"/>` +
      `<polyline class="cp-jaw" points="${pts(f.jawBone)}"/>` +
      `<polyline class="cp-wall" points="${pts(f.outer)}"/><polyline class="cp-wall" points="${pts(f.inner)}"/>` +
      `<polygon class="cp-tongue" points="${pts(f.tongue)}"/>` +
      `<polyline class="cp-velum" points="${pts(f.velum)}"/>` +
      `<polyline class="cp-teeth" points="${pts(f.upperTeeth)}"/><polyline class="cp-teeth" points="${pts(f.lowerTeeth)}"/>` +
      `<polygon class="cp-lip" points="${pts(f.upperLip)}"/><polygon class="cp-lip" points="${pts(f.lowerLip)}"/>` +
      `<polyline class="cp-wall" points="${pts(f.epiglottis)}"/>` +
      `<circle class="cp-glottis" cx="${f.glottis.x}" cy="${-f.glottis.y}" r="0.28"/></g>`;
  }
  function showArtic(artic) { pending = artic; if (cut && !raf) raf = requestAnimationFrame(() => draw(pending)); }

  function attachCutaway(svg, female) {
    cut = svg;
    cut.setAttribute('viewBox', `${VB.x0} ${-VB.y1} ${VB.x1 - VB.x0} ${VB.y1 - VB.y0}`);
    if (!sounding) cutBody = female ? 1 : 0;
    return preload().then(() => draw(pending));
  }

  /* ---------- la tête 3D ---------- */
  let head = null, headLoading = null;
  function loadScript(src) {
    return new Promise((ok, ko) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ko(new Error(src)); document.head.appendChild(s); });
  }
  function attachHead(div, female) {
    if (headLoading) return headLoading;
    headLoading = (async () => {
      await preload();
      if (!window.ChimeraHead) await loadScript(BASE + 'tete-3d.js');
      head = await window.ChimeraHead.createHead(div, bytes.slice(0), female ? 1 : 0);
      return head;
    })();
    return headLoading;
  }

  window.ChimeraVoice = { preload, sing, setTwang, attachCutaway, attachHead, get failed() { return failed; }, get loaded() { return !!x; } };
})();
