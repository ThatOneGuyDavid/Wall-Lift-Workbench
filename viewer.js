import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const cutaway = document.body.dataset.model === 'cutaway';
const canvas = document.querySelector('canvas');
const status = document.querySelector('#status');
const travel = document.querySelector('#travel');
const phase = document.querySelector('#phase');

async function openWorkbench() {
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x202626);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(33, 1, 0.005, 100);
  const controls = new OrbitControls(camera, canvas);
  controls.zoomToCursor = true;
  controls.minDistance = 0.12;
  controls.maxDistance = 28;
  const render = () => renderer.render(scene, camera);
  controls.addEventListener('change', render);
  scene.add(new THREE.HemisphereLight(0xfffaf1, 0xa2adb0, 2));
  const key = new THREE.DirectionalLight(0xfff4df, 2);
  key.position.set(-4, 8, 6);
  scene.add(key);
  if (matchMedia('(pointer: coarse)').matches) {
    document.querySelector('#hint').textContent = 'Drag to orbit · Pinch to zoom · Two fingers to pan';
  }

  const loader = new GLTFLoader();
  const drumViews = {
    full: {asset:'./drum-full.glb', scale:1, direction:[1,.55,.8]},
    section: {asset:'./drum-section.glb', scale:1, direction:[.65,-1,.75]},
    pockets: {asset:'./drum-anchor-cutaway.glb', scale:.001, direction:[.08,.05,-1]}
  };
  let model, animations;
  const selector = document.querySelector('#drum-view');
  if (cutaway) {
    controls.minDistance = .015;
    camera.near = .0005;
    camera.add(new THREE.DirectionalLight(0xffffff,1.5));
    scene.add(camera);
  } else {
    ({scene:model, animations} = await loader.loadAsync('./workbench.glb'));
    scene.add(model);
    const clip = animations[0];
    if (!clip?.duration) throw new Error('Missing workbench animation');
    const mixer = new THREE.AnimationMixer(model);
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    function seek() {
      const percent = travel.valueAsNumber;
      action.paused = false;
      mixer.setTime(clip.duration * percent / 100);
      const state = percent === 0 ? 'Deployed' : percent < 20 ? 'Leg folding' :
        percent === 20 ? 'Leg folded' : percent < 30 ? 'Manual tip travel' : percent < 100 ? 'Frame in travel' : 'Stored';
      phase.value = state + ' · ' + Number(percent.toFixed(1)) + '%';
      travel.setAttribute('aria-valuetext', phase.value);
      render();
    }

    travel.addEventListener('input', seek);
    seek();
    travel.disabled = false;
  }

  // Frame the actual garage geometry in both wide and narrow viewports.
  let bounds, center, direction, inverse, previousFit;
  function frame(vector) {
    bounds = new THREE.Box3().setFromObject(model);
    center = bounds.getCenter(new THREE.Vector3());
    direction = new THREE.Vector3(...vector).normalize();
    controls.target.copy(center);
    camera.position.copy(center).add(direction);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    inverse = camera.quaternion.clone().invert();
    previousFit = undefined;
    resize();
  }
  function fittedDistance(aspect) {
    const slope = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    let distance = 0;
    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) {
          const corner = new THREE.Vector3(x,y,z).sub(center).applyQuaternion(inverse);
          distance = Math.max(distance, corner.z + Math.max(Math.abs(corner.x)/(slope*aspect), Math.abs(corner.y)/slope));
        }
      }
    }
    return distance * 1.04;
  }
  function resize() {
    if (!bounds) return;
    const {width,height} = canvas.getBoundingClientRect();
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    const fit = fittedDistance(camera.aspect);
    if (previousFit === undefined) camera.position.copy(controls.target).addScaledVector(direction, fit);
    else camera.position.sub(controls.target).multiplyScalar(fit / previousFit).add(controls.target);
    previousFit = fit;
    controls.update();
    render();
  }
  new ResizeObserver(resize).observe(canvas);
  if (cutaway) {
    const cache = new Map();
    let revision = 0;
    async function selectDrum() {
      const token = ++revision;
      const choice = drumViews[selector.value];
      status.textContent = 'Loading drum…';
      status.hidden = false;
      try {
        if (!cache.has(choice.asset)) cache.set(choice.asset,loader.loadAsync(choice.asset));
        const gltf = await cache.get(choice.asset);
        if (token !== revision) return;
        if (model) scene.remove(model);
        model = gltf.scene;
        model.scale.setScalar(choice.scale);
        model.traverse(part => { if (part.isMesh) part.material.metalness = .15; });
        scene.add(model);
        frame(choice.direction);
        status.hidden = true;
      } catch (error) {
        cache.delete(choice.asset);
        if (token === revision) status.textContent = 'Could not load this drum view. Select it again to retry.';
        console.error(error);
      }
    }
    selector.addEventListener('change',selectDrum);
    if (location.hash === '#pockets') selector.value = 'pockets';
    await selectDrum();
  } else {
    frame([-.72,.47,1]);
    status.hidden = true;
  }
}
openWorkbench().catch(error => {
  console.error(error);
  status.textContent = 'The 3D model could not open. Reload the page in a browser with WebGL 2 enabled.';
});
