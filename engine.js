import { t } from './learn/locale.js';
import * as T from './vendor/three.module.min.js';

const gapStart = 0.94;
const shellArc = 3.64;
const full = Math.PI * 2;

function material(color, roughness = .39, metalness = .55) {
  return new T.MeshStandardMaterial({ color, roughness, metalness, side: T.DoubleSide });
}

export function createEngine(container, labels, parts) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.36;
  container.append(renderer.domElement);
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 90);
  const body = new T.Group();
  scene.add(body);

  const fill = new T.HemisphereLight(0xc9eaff, 0x5d637c, 2.45);
  scene.add(fill);
  for (const [color, intensity, position] of [
    [0xe8f5ff, 3.5, [-4, 7, 5]],
    [0x79d7ff, 2.6, [0, 1, -5]],
    [0xf8a367, 1.8, [5, 2, 4]],
  ]) {
    const light = new T.DirectionalLight(color, intensity);
    light.position.set(...position);
    scene.add(light);
  }

  const shell = material(0x688190, .32);
  const shellDark = material(0x273b4d, .43);
  const steel = material(0xa6bac4, .3);
  const polished = material(0xcfe8eb, .26);
  const fanMetal = material(0x7d9bac, .27, .47);
  const blue = material(0x3f6576, .34);
  const dark = material(0x233440, .47);
  const rim = material(0x99cad7, .31);
  const copper = material(0xa95d37, .42, .34);
  const bronze = material(0x9f775b, .35);
  const hotMetal = material(0xb99273, .37);
  const heatMaterials = [
    new T.MeshStandardMaterial({ color: 0xf68b32, emissive: 0xff5911, emissiveIntensity: 0, roughness: .62 }),
    new T.MeshStandardMaterial({ color: 0xeeab53, emissive: 0xff9827, emissiveIntensity: 0, roughness: .6 }),
  ];

  function profile(points, mat, group = body, start = 0, arc = full) {
    const curve = points.map(([x, r]) => new T.Vector2(r, x));
    const geometry = new T.LatheGeometry(curve, Math.ceil(72 * arc / full), start, arc);
    geometry.rotateZ(-Math.PI / 2);
    const mesh = new T.Mesh(geometry, mat);
    group.add(mesh);
    return mesh;
  }

  function band(x, radius, width, thickness, mat, group = body, start = 0, arc = full) {
    return profile([
      [x - width / 2, radius - thickness], [x - width / 2, radius],
      [x + width / 2, radius], [x + width / 2, radius - thickness],
    ], mat, group, start, arc);
  }

  function radial(radius, angle) {
    return [-Math.sin(angle) * radius, Math.cos(angle) * radius];
  }

  function tube(points, thickness, mat, group = body) {
    const curve = new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p)));
    const mesh = new T.Mesh(new T.TubeGeometry(curve, Math.max(12, points.length * 3), thickness, 7, false), mat);
    group.add(mesh);
    return mesh;
  }

  function boltRing(x, radius, count, size, mat, group = body, start = 0, arc = full) {
    const geometry = new T.CylinderGeometry(size, size, .055, 6);
    geometry.rotateZ(-Math.PI / 2);
    const bolts = new T.InstancedMesh(geometry, mat, count);
    const matrix = new T.Matrix4();
    for (let i = 0; i < count; i++) {
      const [y, z] = radial(radius, start + arc * (i + .5) / count);
      bolts.setMatrixAt(i, matrix.makeTranslation(x, y, z));
    }
    group.add(bolts);
  }

  function bladeRow(group, x, inner, outer, count, chord, sweep, mat, twist) {
    const shape = new T.Shape();
    shape.moveTo(inner - .035, -chord * .31);
    shape.bezierCurveTo(inner * .52 + outer * .48, -chord * .29, outer * .91, sweep - chord * .58, outer, sweep - chord * .45);
    shape.quadraticCurveTo(outer * 1.01, sweep, outer * .968, sweep + chord * .4);
    shape.bezierCurveTo(outer * .78, sweep + chord * .55, inner * .85 + outer * .15, chord * .48, inner - .035, chord * .35);
    shape.closePath();
    const depth = Math.max(.028, chord * .21);
    const geometry = new T.ExtrudeGeometry(shape, {
      depth, bevelEnabled: chord > .2, bevelSize: depth * .23, bevelThickness: depth * .24,
      bevelSegments: 1, steps: 1, curveSegments: chord > .2 ? 5 : 3,
    });
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const radius = pos.getX(i);
      const side = pos.getY(i);
      const axial = pos.getZ(i) - depth / 2;
      pos.setXYZ(i, axial + (radius - inner) * .14 + side * twist, radius, side);
    }
    geometry.computeVertexNormals();
    const blades = new T.InstancedMesh(geometry, mat, count);
    const matrix = new T.Matrix4();
    for (let i = 0; i < count; i++) {
      matrix.makeRotationX(full * i / count);
      matrix.setPosition(x, 0, 0);
      blades.setMatrixAt(i, matrix);
    }
    group.add(blades);
  }

  // The cut removes a longitudinal wedge from the casing and combustion liner.
  const exposed = new T.Group();
  const closed = new T.Group();
  body.add(exposed, closed);
  const outline = [
    [-4.16, 1.61], [-4.12, 1.74], [-4, 1.87], [-3.76, 1.96],
    [-2.9, 1.96], [-2.65, 1.89], [-2.17, 1.77], [-1.76, 1.54],
    [-1.25, 1.32], [-.65, 1.22], [.43, 1.23], [1.32, 1.31],
    [2.28, 1.26], [3.05, 1.16], [3.82, 1.00], [4.1, .89],
  ];
  profile(outline, shell, exposed, gapStart, shellArc);
  profile(outline, shell, closed);
  for (const [x, r, w] of [[-3.68, 1.99, .075], [-3.04, 1.99, .12], [-2.15, 1.81, .11],
    [-1.57, 1.49, .08], [-.72, 1.26, .10], [.31, 1.27, .075], [1.23, 1.35, .11],
    [2.29, 1.30, .11], [3.04, 1.20, .09], [3.85, 1.03, .06]]) {
    band(x, r, w, .08, steel, exposed, gapStart, shellArc);
    band(x, r, w, .08, steel, closed);
    boltRing(x + w * .55, r - .035, 27, .026, dark, exposed, gapStart, shellArc);
    boltRing(x + w * .55, r - .035, 44, .026, dark, closed);
  }
  for (const angle of [gapStart, gapStart + shellArc]) {
    const edge = outline.map(([x, r]) => [x, ...radial(r, angle)]);
    tube(edge, .04, rim, exposed);
  }

  profile([[-4.2, 1.58], [-4.24, 1.65], [-4.19, 1.73], [-4.12, 1.77], [-4.03, 1.74]], polished);
  profile([[-4.2, 1.58], [-3.98, 1.67], [-3.77, 1.72]], shellDark);
  boltRing(-4.152, 1.71, 48, .022, dark);
  profile([[3.46, .71], [3.74, .82], [4.13, .86], [4.17, .9], [4.09, .916]], polished);
  band(4.01, .925, .085, .06, blue);
  boltRing(4.09, .88, 30, .019, dark);

  // Two independent spools. Their speed is driven by N1 and N2.
  const low = new T.Group();
  const high = new T.Group();
  body.add(low, high);
  profile([[-4.47, 0], [-4.41, .16], [-4.28, .27], [-4.05, .37], [-3.59, .40], [-3.36, .34]], dark, low);
  band(-3.87, .407, .078, .07, polished, low);
  band(-3.53, .42, .11, .13, blue, low);
  bladeRow(low, -3.72, .36, 1.70, 30, .28, -.39, fanMetal, -.64);
  bladeRow(low, -3.11, .39, 1.12, 36, .18, -.12, steel, -.64);
  bladeRow(low, -2.80, .41, 1.02, 39, .15, -.11, fanMetal, -.65);
  profile([[-3.73, .33], [-2.22, .39], [1.9, .29], [3.91, .21], [4.12, .02]], dark, low);
  profile([[-2.65, .42], [-2.08, .50], [-1.01, .51], [-.1, .47], [.89, .42], [1.64, .37], [2.33, .34]], blue, high);

  for (let i = 0; i < 7; i++) {
    const x = -2.62 + i * .29;
    const r = 1.02 - i * .036;
    const hub = .41 + i * .011;
    band(x, hub + .045, .12, .074, dark, high);
    bladeRow(high, x, hub, r, 37 + i * 2, .15, -.10, i % 2 ? polished : steel, -.75);
    if (i < 6) bladeRow(body, x + .133, hub + .03, r - .028, 38 + i * 2, .095, .07, blue, .66);
  }

  const lining = [[-.69, .80], [-.43, .99], [-.14, 1.055], [.62, 1.045], [1.02, .94], [1.34, .82]];
  profile(lining, copper, exposed, gapStart, shellArc);
  profile(lining, copper, closed);
  for (let i = 0; i < 5; i++) {
    const x = -.25 + i * .238;
    const r = 1.063 - Math.max(0, i - 2) * .02;
    band(x, r, .048, .058, hotMetal, exposed, gapStart, shellArc);
    boltRing(x + .018, r - .04, 20, .022, dark, exposed, gapStart, shellArc);
  }
  for (let i = 0; i < 12; i++) {
    const a = i * full / 12;
    const burner = new T.Group();
    burner.position.set(-.31, ...radial(.70, a));
    burner.rotation.x = a;
    body.add(burner);
    profile([[-.17, .08], [-.12, .12], [.12, .13], [.22, .11], [.22, .065]], bronze, burner);
    band(.12, .138, .046, .044, hotMetal, burner);
    const glow = new T.Mesh(new T.SphereGeometry(.09, 10, 7), heatMaterials[i % 2]);
    glow.position.x = .18;
    glow.scale.set(1.75, .85, .85);
    burner.add(glow);
  }

  for (let i = 0; i < 6; i++) {
    const x = 1.36 + i * .37;
    const r = .84 - i * .014;
    const spool = i < 2 ? high : low;
    band(x, .41, .14, .097, bronze, spool);
    bladeRow(spool, x, .37, r, 41 + i, .16, .095, i % 2 ? hotMetal : steel, .64);
    if (i < 5) bladeRow(body, x + .17, .39, r - .015, 45, .087, -.08, bronze, -.7);
  }
  profile([[3.18, .34], [3.46, .36], [3.81, .31], [4.20, .18], [4.29, 0]], hotMetal, low);

  for (const assembly of [exposed, closed]) {
    for (const a of [2.29, 2.55, 3.37, 4.18]) {
      tube([[-2.7, ...radial(1.93, a)], [-2.1, ...radial(1.83, a)], [-1.57, ...radial(1.51, a)],
        [-.92, ...radial(1.29, a)], [.28, ...radial(1.27, a)], [1.31, ...radial(1.37, a)],
        [2.26, ...radial(1.33, a)]], .032, a === 2.55 ? bronze : dark, assembly);
    }
  }

  const flares = [0x75edff, 0xff9a53].map(color => {
    const mat = new T.MeshBasicMaterial({ color, transparent: true, opacity: .8, depthWrite: false });
    const stream = new T.InstancedMesh(new T.SphereGeometry(1, 7, 5), mat, 54);
    stream.frustumCulled = false;
    body.add(stream);
    return stream;
  });
  const matrix = new T.Matrix4();

  let yaw = -.50;
  let pitch = .23;
  let zoom = 1;
  let size = { width: 1, height: 1 };
  let pointer;
  let cutaway = true;
  let showFlow = true;
  let activePart = 0;
  let lowAngle = 0;
  let highAngle = 0;
  let progress = 0;
  let needsDraw = true;
  const tags = parts.map(({ label }, i) => {
    const tag = document.createElement('span');
    tag.textContent = label;
    tag.className = 'annotation' + (i % 2 ? ' below' : '');
    labels.append(tag);
    return tag;
  });

  function positionCamera() {
    const span = Math.max(6.4, 10.1 * size.height / size.width) / zoom;
    const halfWidth = span * size.width / size.height / 2;
    camera.left = -halfWidth;
    camera.right = halfWidth;
    camera.top = span / 2;
    camera.bottom = -span / 2;
    camera.position.set(17 * Math.cos(pitch) * Math.sin(yaw), 17 * Math.sin(pitch), 17 * Math.cos(pitch) * Math.cos(yaw));
    camera.lookAt(0, .04, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    needsDraw = true;
  }

  const adjustZoom = factor => {
    zoom = T.MathUtils.clamp(zoom * factor, .73, 2.7);
    positionCamera();
  };

  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', t('Silnik 3D. Obracaj strzałkami. Zmieniaj zbliżenie klawiszami plus i minus.', '3D engine. Rotate with the arrow keys. Zoom with plus and minus.'));
  canvas.addEventListener('keydown', event => {
    switch (event.key) {
      case 'ArrowLeft': yaw += .13; break;
      case 'ArrowRight': yaw -= .13; break;
      case 'ArrowUp': pitch = Math.min(1.35, pitch + .13); break;
      case 'ArrowDown': pitch = Math.max(-1.35, pitch - .13); break;
      case '+': zoom = Math.min(2.7, zoom * 1.13); break;
      case '-': zoom = Math.max(.73, zoom / 1.13); break;
      default: return;
    }
    event.preventDefault();
    positionCamera();
  });
  canvas.addEventListener('pointerdown', event => {
    if (pointer || event.button !== 0) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (pointer?.id !== event.pointerId) return;
    yaw -= (event.clientX - pointer.x) * .008;
    pitch = T.MathUtils.clamp(pitch + (event.clientY - pointer.y) * .008, -1.35, 1.35);
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    positionCamera();
  });
  canvas.addEventListener('lostpointercapture', event => {
    if (pointer?.id === event.pointerId) pointer = undefined;
  });
  canvas.addEventListener('wheel', event => {
    if (document.activeElement !== canvas) return;
    event.preventDefault();
    adjustZoom(Math.exp(-event.deltaY * .0012));
  }, { passive: false });

  function resize() {
    size = { width: Math.max(1, container.clientWidth), height: Math.max(1, container.clientHeight) };
    renderer.setSize(size.width, size.height, false);
    positionCamera();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  const projection = new T.Vector3();
  const resetView = () => {
    yaw = -.50;
    pitch = .23;
    zoom = 1;
    positionCamera();
  };

  function draw(dt, simulation) {
    const { n1, n2, fuel, flame = fuel > 0 } = simulation;
    if (!needsDraw && (!dt || n1 + n2 === 0)) return;
    needsDraw = false;
    lowAngle += dt * n1 * .115;
    highAngle -= dt * n2 * .157;
    progress += dt * (.21 + n2 * .016);
    low.rotation.x = lowAngle;
    high.rotation.x = highAngle;
    heatMaterials.forEach(mat => { mat.emissiveIntensity = flame ? .8 + fuel * .75 : 0; });
    exposed.visible = cutaway;
    closed.visible = !cutaway;

    for (let k = 0; k < flares.length; k++) {
      const stream = flares[k];
      stream.visible = showFlow && (k === 0 ? n2 > 2 : flame);
      if (!stream.visible) continue;
      for (let i = 0; i < stream.count; i++) {
        const t = (progress * (k ? 1.25 : 1) + i * .734923) % 1;
        const bypass = k === 0 && i % 3 !== 0;
        const x = k ? -.3 + t * 5.85 : -5.42 + t * (bypass ? 4.1 : 5.45);
        const angle = i * 2.39996 + t * (k ? .6 : 1.15);
        const spread = ((i * 13) % 29) / 29;
        const radius = k ? .24 + t * .37 : bypass ? 1.12 + spread * .42 - t * .18 : (.43 + spread * .75) * (1 - .4 * t);
        const [y, z] = radial(radius, angle);
        const width = .019 + (i % 4) * .004;
        matrix.makeScale(width * (k ? 4.1 : 3.8), width, width);
        matrix.setPosition(x, y, z);
        stream.setMatrixAt(i, matrix);
      }
      stream.instanceMatrix.needsUpdate = true;
    }

    labels.hidden = !cutaway || Math.cos(yaw) < .57 || pitch < -.5;
    if (!labels.hidden) {
      parts.forEach(({ anchor }, i) => {
        projection.set(...anchor).project(camera);
        const x = (projection.x + 1) * size.width / 2;
        const y = (1 - projection.y) * size.height / 2;
        const tag = tags[i];
        tag.hidden = x < 42 || x > size.width - 42 || y < 52 || y > size.height - 44;
        tag.classList.toggle('active', i === activePart);
        if (!tag.hidden) tag.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px) translateX(-50%)';
      });
    }
    renderer.render(scene, camera);
  }

  return {
    draw, resetView, adjustZoom,
    cut(value) { cutaway = value; needsDraw = true; },
    flow(value) { showFlow = value; needsDraw = true; },
    select(i) { activePart = i; needsDraw = true; },
    invalidate() { needsDraw = true; },
    resetMotion() { lowAngle = 0; highAngle = 0; progress = 0; needsDraw = true; },
  };
}
