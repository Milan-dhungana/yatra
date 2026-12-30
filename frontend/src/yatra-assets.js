// Three.js helper for the Yatra Nepal v4 pack. Units: metres, Y up, models face +Z.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export async function loadYatra(base = "/models/yatra/") {
  const manifest = await (await fetch(base + "manifest.json")).json();
  const loader = new GLTFLoader();
  const cache = {};
  const load = (name) => (cache[name] ??= loader.loadAsync(base + manifest[name].file));

  async function spawn(name) {
    const gltf = await load(name);
    const object = gltf.scene.clone(true); // geometry and material are shared
    const wheels = manifest[name].wheels.map((n) => object.getObjectByName(n));
    let mixer = null, current = null;
    if (gltf.animations.length) mixer = new THREE.AnimationMixer(object);

    function play(clipName) {
      const clip = mixer && THREE.AnimationClip.findByName(gltf.animations, clipName);
      if (!clip) return;
      const next = mixer.clipAction(clip);
      if (next === current) return;
      current?.fadeOut(0.25);
      current = next.reset().fadeIn(0.25).play();
    }
    function update(dt, speed = 0) { // speed in m/s
      for (const w of wheels) w.rotation.x += (speed * dt) / w.position.y;
      mixer?.update(dt);
    }
    play("idle");
    return { object, play, update };
  }
  return { manifest, spawn };
}
