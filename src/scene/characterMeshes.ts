import * as THREE from 'three';
import { ClassId } from '../config/classes';
import { createBdToonMaterial, createInkOutlineMaterial } from '../engine/shaders/bdMaterials';
import { getCharMaterial } from './characterTextures';

export interface HeroRigHandles {
  root: THREE.Group;
  pelvis: THREE.Group;
  spine: THREE.Group;
  chest: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  leftHand: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  rightHand: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  leftAnkle: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  rightAnkle: THREE.Group;
  weaponInHand: THREE.Group;
  weaponOnBack: THREE.Group | null;
  lanternPivot: THREE.Group;
  lanternLight: THREE.PointLight;
  lanternFlameMesh: THREE.Mesh;
  cloakMesh: THREE.Mesh;
  cloakBasePositions: Float32Array;
  secondarySwayParts: THREE.Object3D[];
  hitFlashMaterials: THREE.MeshToonMaterial[];
  dispose: () => void;
}

export interface YannRigHandles {
  root: THREE.Group;
  head: THREE.Group;
  rightArm: THREE.Group;
  leftArm: THREE.Group;
  torso: THREE.Group;
  dispose: () => void;
}

// ============================================================================
// RESOURCE TRACKER (Zero GPU leaks on class switch / unmount!)
// ============================================================================
interface RigBuilderContext {
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  hitFlashMaterials: THREE.MeshToonMaterial[];
  secondarySwayParts: THREE.Object3D[];
  outlineMat: THREE.MeshBasicMaterial;
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T, allowHitFlash?: boolean) => T;
  addSway: (
    pivot: THREE.Group,
    swayKind: 'braid' | 'hair' | 'scarf' | 'tasset' | 'coattail' | 'tabard' | 'ribbon' | 'rag',
    swayPhase: number
  ) => THREE.Group;
  addMesh: (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    opts?: {
      pos?: [number, number, number];
      rot?: [number, number, number];
      scale?: [number, number, number];
      castShadow?: boolean;
      receiveShadow?: boolean;
      outlineScale?: number | [number, number, number];
    }
  ) => THREE.Mesh;
  dispose: () => void;
}

function createRigContext(): RigBuilderContext {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const hitFlashMaterials: THREE.MeshToonMaterial[] = [];
  const secondarySwayParts: THREE.Object3D[] = [];
  const outlineMat = createInkOutlineMaterial('#0b0f11');

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  const trackMat = <T extends THREE.Material>(m: T, allowHitFlash = false): T => {
    materials.push(m);
    if (allowHitFlash && m instanceof THREE.MeshToonMaterial) {
      hitFlashMaterials.push(m);
    }
    return m;
  };

  const addSway = (
    pivot: THREE.Group,
    swayKind: 'braid' | 'hair' | 'scarf' | 'tasset' | 'coattail' | 'tabard' | 'ribbon' | 'rag',
    swayPhase: number
  ): THREE.Group => {
    pivot.userData = {
      swayKind,
      baseRotX: pivot.rotation.x,
      baseRotZ: pivot.rotation.z,
      swayPhase,
    };
    secondarySwayParts.push(pivot);
    return pivot;
  };

  const addMesh: RigBuilderContext['addMesh'] = (parent, geo, mat, opts) => {
    const mesh = new THREE.Mesh(geo, mat);
    if (opts?.pos) mesh.position.set(opts.pos[0], opts.pos[1], opts.pos[2]);
    if (opts?.rot) mesh.rotation.set(opts.rot[0], opts.rot[1], opts.rot[2]);
    if (opts?.scale) mesh.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
    mesh.castShadow = opts?.castShadow ?? true;
    mesh.receiveShadow = opts?.receiveShadow ?? true;
    parent.add(mesh);

    if (opts?.outlineScale !== undefined) {
      const out = new THREE.Mesh(geo, outlineMat);
      out.position.copy(mesh.position);
      out.rotation.copy(mesh.rotation);
      const os = opts.outlineScale;
      if (Array.isArray(os)) {
        out.scale.set(mesh.scale.x * os[0], mesh.scale.y * os[1], mesh.scale.z * os[2]);
      } else {
        out.scale.set(mesh.scale.x * os, mesh.scale.y * os, mesh.scale.z * os);
      }
      out.castShadow = false;
      out.receiveShadow = false;
      parent.add(out);
    }
    return mesh;
  };

  const dispose = () => {
    for (let i = 0; i < geometries.length; i++) geometries[i].dispose();
    for (let i = 0; i < materials.length; i++) materials[i].dispose();
    geometries.length = 0;
    materials.length = 0;
    hitFlashMaterials.length = 0;
    secondarySwayParts.length = 0;
  };

  return {
    geometries,
    materials,
    hitFlashMaterials,
    secondarySwayParts,
    outlineMat,
    trackGeo,
    trackMat,
    addSway,
    addMesh,
    dispose,
  };
}

// ============================================================================
// HIGH-POLY PROCEDURAL SCULPTING GEOMETRY FACTORIES
// ============================================================================

/**
 * Builds an organic smooth tapered tube along a 3D spline with arbitrary radius profile & oval flattening.
 * Used for braided hair locks, flowing skald hair, wolf-fur tufts, branching stag antlers, harp curves,
 * gnarled roots, ash staff, coiled rope & briar vines!
 */
function createTaperedTubeGeometry(
  ctx: RigBuilderContext,
  points: THREE.Vector3[],
  tubularSegments: number,
  radialSegments: number,
  radiusFn: (t: number, angle: number) => number,
  ovalScaleN = 1.0,
  ovalScaleB = 1.0
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const ringVerts = radialSegments + 1;
  const vertCount = (tubularSegments + 1) * ringVerts;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, pt);
    const N = frames.normals[i];
    const B = frames.binormals[i];

    for (let j = 0; j <= radialSegments; j++) {
      const u = j / radialSegments;
      const angle = u * Math.PI * 2;
      const r = Math.max(0.0012, radiusFn(t, angle));
      const cosA = Math.cos(angle) * ovalScaleN;
      const sinA = Math.sin(angle) * ovalScaleB;

      const idx = i * ringVerts + j;
      positions[idx * 3 + 0] = pt.x + r * (cosA * N.x + sinA * B.x);
      positions[idx * 3 + 1] = pt.y + r * (cosA * N.y + sinA * B.y);
      positions[idx * 3 + 2] = pt.z + r * (cosA * N.z + sinA * B.z);
      uvs[idx * 2 + 0] = u;
      uvs[idx * 2 + 1] = t;
    }
  }

  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringVerts + j;
      const b = (i + 1) * ringVerts + j;
      const c = (i + 1) * ringVerts + (j + 1);
      const d = i * ringVerts + (j + 1);
      // Frenet frames satisfy T x N = B => (d - a) x (b - a) points strictly OUTWARD!
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return ctx.trackGeo(geo);
}

/**
 * Creates a tracked LatheGeometry guaranteed to wind outward (enforcing bottom-to-top Y order).
 */
function createOutwardLathe(
  ctx: RigBuilderContext,
  pts: THREE.Vector2[],
  segments = 18,
  phiStart = 0,
  phiLength = Math.PI * 2
): THREE.LatheGeometry {
  const ordered = pts.length >= 2 && pts[0].y > pts[pts.length - 1].y ? [...pts].reverse() : pts;
  const geo = new THREE.LatheGeometry(ordered, segments, phiStart, phiLength);
  geo.computeVertexNormals();
  return ctx.trackGeo(geo);
}

/**
 * Builds a realistic vertex-sculpted human cranium & face mask (24 radial segments, 17 vertical stations):
 * anatomical occipital dome, flat facial plane, supraorbital brow ridge, sunken eye sockets,
 * prominent zygomatic cheekbones, pinched temples, strong sculpted jaw & angular chin!
 * `forwardSign = -1` for heroes facing -Z; `+1` for Yann facing +Z.
 */
function createSculptedHeadGeometry(
  ctx: RigBuilderContext,
  profile: 'warrior' | 'corsair' | 'skald' | 'yann',
  forwardSign: -1 | 1
): THREE.BufferGeometry {
  const jawBroad = profile === 'warrior' ? 1.07 : profile === 'yann' ? 1.04 : profile === 'skald' ? 0.91 : 0.97;
  const pts = [
    new THREE.Vector2(0.004, 0.0),
    new THREE.Vector2(0.036 * jawBroad, 0.008),
    new THREE.Vector2(0.062 * jawBroad, 0.028),
    new THREE.Vector2(0.078 * jawBroad, 0.058),
    new THREE.Vector2(0.086, 0.092),
    new THREE.Vector2(0.092, 0.125),
    new THREE.Vector2(0.095, 0.155),
    new THREE.Vector2(0.096, 0.184),
    new THREE.Vector2(0.09, 0.21),
    new THREE.Vector2(0.073, 0.232),
    new THREE.Vector2(0.044, 0.246),
    new THREE.Vector2(0.004, 0.252),
  ];

  const geo = new THREE.LatheGeometry(pts, 24);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);

    const zFwd = z * forwardSign;
    const yn = y / 0.252; // 0 (chin) .. 1 (crown)
    const rHoriz = Math.hypot(x, z) + 1e-5;
    const frontFactor = THREE.MathUtils.clamp(zFwd / rHoriz, 0, 1);
    const backFactor = THREE.MathUtils.clamp(-zFwd / rHoriz, 0, 1);

    // Overall elongated cranium depth + realistic side narrowing
    x *= 0.92;
    z *= 1.06;

    // Occipital skull projection at rear upper cranium (so rear 3/4 view reads as real human skull!)
    const occip = Math.exp(-Math.pow((yn - 0.62) / 0.24, 2)) * backFactor;
    z += -forwardSign * occip * 0.024;

    // Slight nape taper below occiput
    const nape = Math.exp(-Math.pow((yn - 0.18) / 0.16, 2)) * backFactor;
    z -= -forwardSign * nape * 0.022;

    // Chin & strong jaw projection on front lower face
    const chinBell = Math.exp(-Math.pow((yn - 0.11) / 0.11, 2)) * Math.pow(frontFactor, 1.8);
    z += forwardSign * chinBell * (profile === 'warrior' || profile === 'yann' ? 0.022 : 0.015);
    const jawAngle = Math.exp(-Math.pow((yn - 0.24) / 0.12, 2)) * Math.exp(-Math.pow((Math.abs(x) - 0.068) / 0.026, 2));
    x += Math.sign(x) * jawAngle * (profile === 'warrior' ? 0.009 : 0.005);

    // Subtle mouth & philtrum forward mound
    const mouthBell = Math.exp(-Math.pow((yn - 0.27) / 0.08, 2)) * Math.pow(frontFactor, 2.2);
    z += forwardSign * mouthBell * 0.011;

    // Prominent cheekbones (zygomatic arch)
    const cheekBell =
      Math.exp(-Math.pow((yn - 0.43) / 0.09, 2)) *
      Math.exp(-Math.pow((Math.abs(x) - 0.052) / 0.024, 2)) *
      frontFactor;
    x += Math.sign(x) * cheekBell * 0.01;
    z += forwardSign * cheekBell * 0.008;

    // Carved orbital eye socket hollows
    const eyeSocket =
      Math.exp(-Math.pow((yn - 0.54) / 0.065, 2)) *
      Math.exp(-Math.pow((Math.abs(x) - 0.034) / 0.022, 2)) *
      Math.pow(frontFactor, 1.5);
    z -= forwardSign * eyeSocket * 0.013;

    // Defined supraorbital brow ridge (heroic/grizzled Franco-Belgian brow!)
    const browRidge =
      Math.exp(-Math.pow((yn - 0.63) / 0.055, 2)) *
      Math.exp(-Math.pow(x / 0.065, 2)) *
      Math.pow(frontFactor, 1.6);
    z += forwardSign * browRidge * (profile === 'warrior' || profile === 'yann' ? 0.014 : 0.009);

    // Temple slight inward pinch
    const temple =
      Math.exp(-Math.pow((yn - 0.66) / 0.11, 2)) *
      Math.exp(-Math.pow((Math.abs(x) - 0.075) / 0.025, 2));
    x -= Math.sign(x) * temple * 0.006;

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return ctx.trackGeo(geo);
}

/**
 * Adds sculpted nose bridge, ears, eyebrows, and recessed realistic eyes onto a sculpted head group.
 */
function addSculptedFacialFeatures(
  ctx: RigBuilderContext,
  headGroup: THREE.Group,
  skinMat: THREE.Material,
  hairMat: THREE.Material,
  forwardSign: -1 | 1,
  opts?: {
    hideRightEye?: boolean;
    eyeColor?: string;
    heavyBrow?: boolean;
    beardStyle?: 'none' | 'warrior' | 'stubble' | 'yann';
    beardMat?: THREE.Material;
    tieMat?: THREE.Material;
  }
): void {
  const f = forwardSign;

  // Sculpted angular nose bridge & tip (beveled ExtrudeGeometry wedge, NOT a box!)
  const noseShape = new THREE.Shape();
  noseShape.moveTo(0, 0.0);
  noseShape.lineTo(0.017, -0.003);
  noseShape.lineTo(0.028, -0.025);
  noseShape.lineTo(0.024, -0.044);
  noseShape.lineTo(0.004, -0.049);
  noseShape.lineTo(0, -0.044);
  noseShape.closePath();

  const noseGeo = ctx.trackGeo(
    new THREE.ExtrudeGeometry(noseShape, {
      depth: 0.016,
      bevelEnabled: true,
      bevelThickness: 0.0055,
      bevelSize: 0.0045,
      bevelSegments: 2,
    })
  );
  noseGeo.translate(0, 0, -0.008);
  // Rotate so nose profile lies in Y-Z plane pointing along `forwardSign`
  noseGeo.rotateY(f === -1 ? Math.PI * 0.5 : -Math.PI * 0.5);
  ctx.addMesh(headGroup, noseGeo, skinMat, {
    pos: [0, 0.148, f * 0.09],
    castShadow: true,
  });

  // Sculpted curved ears
  const earShape = new THREE.Shape();
  earShape.moveTo(0, 0.026);
  earShape.quadraticCurveTo(0.018, 0.028, 0.02, 0.004);
  earShape.quadraticCurveTo(0.018, -0.024, 0.004, -0.028);
  earShape.quadraticCurveTo(-0.006, -0.02, -0.005, 0.01);
  earShape.closePath();
  const earGeo = ctx.trackGeo(
    new THREE.ExtrudeGeometry(earShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.003,
      bevelSegments: 2,
    })
  );
  earGeo.translate(0, 0, -0.004);

  for (const side of [-1, 1] as const) {
    ctx.addMesh(headGroup, earGeo, skinMat, {
      pos: [side * 0.086, 0.125, -f * 0.012],
      rot: [0, side * (f === -1 ? -1.25 : 1.25), side * 0.08],
      castShadow: false,
    });
  }

  // Sculpted curving eyebrows (tapered tubes)
  const browR = opts?.heavyBrow ? 0.0095 : 0.007;
  for (const side of [-1, 1] as const) {
    const browPts = [
      new THREE.Vector3(side * 0.012, 0.155, f * 0.094),
      new THREE.Vector3(side * 0.036, 0.163, f * 0.092),
      new THREE.Vector3(side * 0.062, 0.155, f * 0.078),
    ];
    const browGeo = createTaperedTubeGeometry(
      ctx,
      browPts,
      8,
      7,
      (t) => browR * (1 - 0.55 * Math.pow(t * 2 - 1, 2)),
      1.0,
      0.75
    );
    ctx.addMesh(headGroup, browGeo, hairMat, { castShadow: false });
  }

  // Sculpted expressive eyes (subtly tucked in orbital sockets)
  const scleraMat = ctx.trackMat(createBdToonMaterial('#b5b0a4', { rimStrength: 0 }));
  const irisMat = ctx.trackMat(createBdToonMaterial(opts?.eyeColor ?? '#34474e', { rimStrength: 0 }));
  const pupilMat = ctx.trackMat(createBdToonMaterial('#0e1215', { rimStrength: 0 }));
  const eyeGeo = ctx.trackGeo(new THREE.SphereGeometry(0.0135, 10, 8));
  const irisGeo = ctx.trackGeo(new THREE.SphereGeometry(0.0085, 8, 8));
  const pupilGeo = ctx.trackGeo(new THREE.SphereGeometry(0.0048, 6, 6));

  for (const side of [-1, 1] as const) {
    // For Yann facing +Z, his right eye is -X; for hero facing -Z, right eye is +X
    const isRightEye = f === 1 ? side === -1 : side === 1;
    if (opts?.hideRightEye && isRightEye) continue;
    ctx.addMesh(headGroup, eyeGeo, scleraMat, {
      pos: [side * 0.035, 0.137, f * 0.084],
      scale: [1.1, 0.78, 0.85],
      castShadow: false,
    });
    ctx.addMesh(headGroup, irisGeo, irisMat, {
      pos: [side * 0.035, 0.137, f * 0.093],
      scale: [1.0, 0.92, 0.65],
      castShadow: false,
    });
    ctx.addMesh(headGroup, pupilGeo, pupilMat, {
      pos: [side * 0.035, 0.137, f * 0.097],
      scale: [1.0, 1.0, 0.5],
      castShadow: false,
    });
  }

  // Sculpted beard / moustache options
  const bMat = opts?.beardMat ?? hairMat;
  if (opts?.beardStyle === 'warrior') {
    // Sculpted close-trimmed rugged Norse-Breton beard wrapping jaw & chin
    const beardArcPts = [
      new THREE.Vector3(-0.072, 0.095, f * 0.032),
      new THREE.Vector3(-0.062, 0.048, f * 0.064),
      new THREE.Vector3(-0.032, 0.016, f * 0.088),
      new THREE.Vector3(0.0, 0.006, f * 0.096),
      new THREE.Vector3(0.032, 0.016, f * 0.088),
      new THREE.Vector3(0.062, 0.048, f * 0.064),
      new THREE.Vector3(0.072, 0.095, f * 0.032),
    ];
    const jawBeardGeo = createTaperedTubeGeometry(
      ctx,
      beardArcPts,
      16,
      9,
      (t) => 0.02 + Math.sin(t * Math.PI) * 0.019,
      1.15,
      0.88
    );
    ctx.addMesh(headGroup, jawBeardGeo, bMat, { castShadow: true });

    // Chin point beard tuft
    const chinPts = [
      new THREE.Vector3(0, 0.042, f * 0.086),
      new THREE.Vector3(0, 0.008, f * 0.098),
      new THREE.Vector3(0, -0.032, f * 0.092),
    ];
    const chinGeo = createTaperedTubeGeometry(ctx, chinPts, 8, 8, (t) => 0.034 * (1 - t * 0.72), 1.35, 0.78);
    ctx.addMesh(headGroup, chinGeo, bMat, { castShadow: true });

    // Sweeping warrior moustache
    for (const side of [-1, 1] as const) {
      const stachePts = [
        new THREE.Vector3(0, 0.074, f * 0.096),
        new THREE.Vector3(side * 0.026, 0.068, f * 0.094),
        new THREE.Vector3(side * 0.048, 0.046, f * 0.082),
      ];
      const stacheGeo = createTaperedTubeGeometry(ctx, stachePts, 8, 7, (t) => 0.012 * (1 - t * 0.48), 1.0, 0.8);
      ctx.addMesh(headGroup, stacheGeo, bMat, { castShadow: false });
    }
  } else if (opts?.beardStyle === 'yann') {
    // Full rugged grizzled Breton mariner beard + sweeping moustache + braided chin-beard (yann-tavern.jpeg!)
    const cheekBeardPts = [
      new THREE.Vector3(-0.08, 0.115, f * 0.026),
      new THREE.Vector3(-0.072, 0.052, f * 0.066),
      new THREE.Vector3(-0.038, 0.008, f * 0.092),
      new THREE.Vector3(0.0, -0.006, f * 0.104),
      new THREE.Vector3(0.038, 0.008, f * 0.092),
      new THREE.Vector3(0.072, 0.052, f * 0.066),
      new THREE.Vector3(0.08, 0.115, f * 0.026),
    ];
    const cheekBeardGeo = createTaperedTubeGeometry(
      ctx,
      cheekBeardPts,
      18,
      10,
      (t) => 0.024 + Math.sin(t * Math.PI) * 0.026,
      1.2,
      0.92
    );
    ctx.addMesh(headGroup, cheekBeardGeo, bMat, { castShadow: true });

    // Layered shaggy cheek beard tufts
    for (let i = -2; i <= 2; i++) {
      const ang = i * 0.34;
      const sx = Math.sin(ang) * 0.064;
      const sz = f * (Math.cos(ang) * 0.084 + 0.012);
      const tPts = [
        new THREE.Vector3(sx, 0.046, sz),
        new THREE.Vector3(sx * 0.82, -0.015, sz + f * 0.016),
        new THREE.Vector3(sx * 0.45, -0.072 - (2 - Math.abs(i)) * 0.014, sz + f * 0.018),
      ];
      const tGeo = createTaperedTubeGeometry(ctx, tPts, 8, 7, (t) => 0.025 * (1 - t * 0.72));
      ctx.addMesh(headGroup, tGeo, bMat, { castShadow: true });
    }

    // Thick drooping mariner moustache
    for (const side of [-1, 1] as const) {
      const stachePts = [
        new THREE.Vector3(0, 0.076, f * 0.102),
        new THREE.Vector3(side * 0.032, 0.068, f * 0.098),
        new THREE.Vector3(side * 0.058, 0.036, f * 0.082),
      ];
      const stacheGeo = createTaperedTubeGeometry(ctx, stachePts, 8, 7, (t) => 0.016 * (1 - t * 0.45));
      ctx.addMesh(headGroup, stacheGeo, bMat, { castShadow: false });
    }

    // Braided chin beard plait with leather tie (matching yann-tavern.jpeg!)
    const plaitPts = [
      new THREE.Vector3(0, -0.038, f * 0.096),
      new THREE.Vector3(0, -0.095, f * 0.104),
      new THREE.Vector3(0, -0.155, f * 0.098),
      new THREE.Vector3(0, -0.205, f * 0.092),
    ];
    const plaitGeo = createTaperedTubeGeometry(
      ctx,
      plaitPts,
      14,
      8,
      (t) => (0.027 * (1 - t * 0.52)) * (1 + Math.sin(t * Math.PI * 10) * 0.14)
    );
    ctx.addMesh(headGroup, plaitGeo, bMat, { castShadow: true });

    const tieGeo = ctx.trackGeo(new THREE.TorusGeometry(0.018, 0.0055, 6, 12));
    ctx.addMesh(headGroup, tieGeo, opts.tieMat ?? bMat, {
      pos: [0, -0.165, f * 0.096],
      rot: [Math.PI * 0.5, 0, 0],
      castShadow: false,
    });
  }
}

/**
 * Builds sculpted anatomical upper torso (ribcage/chest) & lower torso (lumbar/waist) LatheGeometries
 * with real pectoral/dorsal sculpting and smooth joint overlap.
 */
function createSculptedTorsoParts(
  ctx: RigBuilderContext,
  style: 'broad' | 'athletic' | 'regal' | 'lean',
  forwardSign: -1 | 1
): { lumbarGeo: THREE.BufferGeometry; chestGeo: THREE.BufferGeometry; pelvisGeo: THREE.BufferGeometry } {
  const sx = style === 'broad' ? 1.1 : style === 'athletic' ? 1.0 : style === 'regal' ? 0.93 : 0.9;
  const sz = style === 'broad' ? 0.8 : style === 'athletic' ? 0.74 : style === 'regal' ? 0.7 : 0.68;

  // Pelvis anatomical hip basin
  const pelPts = [
    new THREE.Vector2(0.115, -0.09),
    new THREE.Vector2(0.158, -0.03),
    new THREE.Vector2(0.165, 0.03),
    new THREE.Vector2(0.152, 0.085),
    new THREE.Vector2(0.115, 0.105),
  ];
  const pelvisGeo = new THREE.LatheGeometry(pelPts, 20);
  pelvisGeo.scale(sx, 1.0, sz);
  pelvisGeo.computeVertexNormals();

  // Lower spine / waist (from y=-0.02 to y=+0.24, nested cleanly into pelvis & chest)
  const lumPts = [
    new THREE.Vector2(0.148, -0.03),
    new THREE.Vector2(0.146, 0.04),
    new THREE.Vector2(0.152, 0.12),
    new THREE.Vector2(0.168, 0.21),
    new THREE.Vector2(0.16, 0.26),
  ];
  const lumbarGeo = new THREE.LatheGeometry(lumPts, 22);
  lumbarGeo.scale(sx, 1.0, sz);
  lumbarGeo.computeVertexNormals();

  // Upper ribcage / chest / shoulders (y=-0.04 to y=+0.315 on `chest` bone!)
  const chestPts = [
    new THREE.Vector2(0.152, -0.04),
    new THREE.Vector2(0.172, 0.03),
    new THREE.Vector2(0.194, 0.12),
    new THREE.Vector2(0.208, 0.2),
    new THREE.Vector2(0.196, 0.255),
    new THREE.Vector2(0.135, 0.295),
    new THREE.Vector2(0.072, 0.315),
  ];
  const chestGeo = new THREE.LatheGeometry(chestPts, 24);
  chestGeo.scale(sx, 1.0, sz);

  // Subtle vertex sculpting for anatomical chest projection & dorsal spine valley
  const cPos = chestGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cPos.count; i++) {
    const x = cPos.getX(i);
    const y = cPos.getY(i);
    let z = cPos.getZ(i);
    const yn = THREE.MathUtils.clamp((y + 0.04) / 0.355, 0, 1);
    const zFwd = z * forwardSign;
    if (zFwd > 0) {
      // Pectoral chest swell
      const pec = Math.exp(-Math.pow((yn - 0.65) / 0.22, 2)) * Math.exp(-Math.pow((Math.abs(x) - 0.075) / 0.08, 2));
      z += forwardSign * pec * (style === 'broad' ? 0.022 : 0.014);
    } else {
      // Dorsal shoulder blade & subtle spine groove
      const scap = Math.exp(-Math.pow((yn - 0.68) / 0.22, 2)) * Math.exp(-Math.pow((Math.abs(x) - 0.085) / 0.07, 2));
      const spineDip = Math.exp(-Math.pow(x / 0.032, 2)) * Math.exp(-Math.pow((yn - 0.55) / 0.35, 2));
      z += -forwardSign * (scap * 0.012 - spineDip * 0.008);
    }
    cPos.setZ(i, z);
  }
  chestGeo.computeVertexNormals();

  return {
    pelvisGeo: ctx.trackGeo(pelvisGeo),
    lumbarGeo: ctx.trackGeo(lumbarGeo),
    chestGeo: ctx.trackGeo(chestGeo),
  };
}

/**
 * Builds sculpted anatomical limbs (upper arm, forearm/vambrace, gauntlet hand, thigh, boot shin, sculpted foot).
 */
function createSculptedLimbGeometries(
  ctx: RigBuilderContext,
  bulky: number,
  forwardSign: -1 | 1
) {
  // Upper arm (0 down to -0.28)
  const uArmPts = [
    new THREE.Vector2(0.012, 0.055),
    new THREE.Vector2(0.058 * bulky, 0.038),
    new THREE.Vector2(0.064 * bulky, -0.02),
    new THREE.Vector2(0.06 * bulky, -0.11),
    new THREE.Vector2(0.053 * bulky, -0.21),
    new THREE.Vector2(0.047 * bulky, -0.285),
    new THREE.Vector2(0.028, -0.305),
  ];
  const upperArmGeo = createOutwardLathe(ctx, uArmPts, 16);

  // Forearm with sculpted leather bracer / vambrace flare (0 down to -0.25)
  const fArmPts = [
    new THREE.Vector2(0.03, 0.018),
    new THREE.Vector2(0.052 * bulky, -0.01),
    new THREE.Vector2(0.055 * bulky, -0.055),
    new THREE.Vector2(0.048 * bulky, -0.145),
    new THREE.Vector2(0.042 * bulky, -0.22),
    new THREE.Vector2(0.038 * bulky, -0.255),
  ];
  const forearmGeo = createOutwardLathe(ctx, fArmPts, 16);

  // Sculpted medieval leather-gloved hand (beveled palm + curled fingers + thumb)
  const palmShape = new THREE.Shape();
  palmShape.moveTo(-0.028, 0.0);
  palmShape.lineTo(0.028, 0.0);
  palmShape.quadraticCurveTo(0.036, -0.042, 0.026, -0.088);
  palmShape.quadraticCurveTo(0.0, -0.098, -0.026, -0.086);
  palmShape.quadraticCurveTo(-0.036, -0.04, -0.028, 0.0);
  const handGeo = ctx.trackGeo(
    new THREE.ExtrudeGeometry(palmShape, {
      depth: 0.034,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.008,
      bevelSegments: 2,
    })
  );
  handGeo.translate(0, 0, -0.017);
  handGeo.rotateY(Math.PI * 0.5);

  // Muscular anatomical thigh (0 down to -0.45)
  const thighPts = [
    new THREE.Vector2(0.045, 0.045),
    new THREE.Vector2(0.094 * bulky, 0.01),
    new THREE.Vector2(0.096 * bulky, -0.09),
    new THREE.Vector2(0.085 * bulky, -0.23),
    new THREE.Vector2(0.072 * bulky, -0.37),
    new THREE.Vector2(0.064 * bulky, -0.455),
    new THREE.Vector2(0.04, -0.472),
  ];
  const thighGeo = createOutwardLathe(ctx, thighPts, 18);
  thighGeo.scale(0.96, 1.0, 1.06);
  thighGeo.computeVertexNormals();

  // Sculpted cuffed medieval leather boot shin (0 down to -0.40 on knee)
  const shinPts = [
    new THREE.Vector2(0.042, 0.018),
    new THREE.Vector2(0.072 * bulky, -0.012),
    new THREE.Vector2(0.086 * bulky, -0.03),
    new THREE.Vector2(0.083 * bulky, -0.1),
    new THREE.Vector2(0.074 * bulky, -0.115),
    new THREE.Vector2(0.07 * bulky, -0.2),
    new THREE.Vector2(0.056 * bulky, -0.32),
    new THREE.Vector2(0.05 * bulky, -0.405),
  ];
  const shinGeo = createOutwardLathe(ctx, shinPts, 18);

  // Sculpted medieval leather boot foot (on ankle at y=0; with bevelSize 0.01, sole lands flush at y=-0.09!)
  const footShape = new THREE.Shape();
  footShape.moveTo(-0.064, -0.08); // heel bottom (-0.09 with bevel)
  footShape.lineTo(0.142, -0.08); // sole front
  footShape.quadraticCurveTo(0.168, -0.076, 0.172, -0.054); // slightly upturned medieval leather toe
  footShape.quadraticCurveTo(0.148, -0.026, 0.07, -0.014); // sloped instep vamp
  footShape.lineTo(0.035, 0.01); // ankle front collar
  footShape.lineTo(-0.046, 0.01); // ankle back
  footShape.quadraticCurveTo(-0.064, -0.028, -0.064, -0.08); // heel curve
  footShape.closePath();

  const footGeo = ctx.trackGeo(
    new THREE.ExtrudeGeometry(footShape, {
      depth: 0.076 * bulky,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.01,
      bevelSegments: 2,
    })
  );
  footGeo.translate(0, 0, -0.038 * bulky);
  // Extrude profile +X is toe -> rotate so toe points along `forwardSign` Z!
  footGeo.rotateY(forwardSign === -1 ? Math.PI * 0.5 : -Math.PI * 0.5);

  return { upperArmGeo, forearmGeo, handGeo, thighGeo, shinGeo, footGeo };
}

/**
 * Builds a high-resolution 16x20 subdivided cloth PlaneGeometry for dynamic wind wave simulation!
 * Top row (row 0) sits cleanly pinned at y ≈ 0, draping smoothly down to -cloakLen with organic pleats & tattered hem.
 */
function createHighResCloakGeometry(
  ctx: RigBuilderContext,
  classId: ClassId
): { geo: THREE.PlaneGeometry; basePositions: Float32Array; cloakLen: number } {
  const segX = 16;
  const segY = 20;
  const geo = new THREE.PlaneGeometry(1.16, 1.36, segX, segY);
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const count = posAttr.count;

  const isHalfLeft = classId === 'passeur-ecume' || classId === 'garde-menhir';
  const isShroud = classId === 'ombrier-yeun';
  const isGarde = classId === 'garde-menhir';
  const cloakLen = isShroud ? 1.3 : isGarde ? 1.12 : 1.24;

  for (let i = 0; i < count; i++) {
    const col = i % (segX + 1);
    const row = Math.floor(i / (segX + 1));
    const u = col / segX; // 0 (left) .. 1 (right)
    const v = row / segY; // 0 (top pinned) .. 1 (bottom hem)
    const cu = u * 2 - 1; // -1 .. +1

    const topHalf = isHalfLeft ? 0.175 : 0.245;
    const botHalf = isGarde ? 0.39 : isHalfLeft ? 0.45 : isShroud ? 0.62 : 0.56;
    const halfW = THREE.MathUtils.lerp(topHalf, botHalf, Math.pow(v, 0.84));

    // Asymmetric left-shoulder drape for Garde-Menhir & Passeur d'Écume (keeps back armor/weapons/lantern crystal clear!)
    const asymShift = isGarde
      ? -0.14 - 0.16 * v
      : isHalfLeft
      ? -0.16 - 0.14 * v
      : -0.04 * v * v;

    const x = cu * halfW + asymShift;

    // Sculpted organic ragged/scalloped hem notches
    const notchAmp = isShroud ? 0.095 : isHalfLeft ? 0.058 : 0.028;
    const ragged =
      Math.sin(u * Math.PI * 5.0 + 0.5) * notchAmp +
      Math.cos(u * Math.PI * 9.0 - 0.4) * (notchAmp * 0.55) +
      Math.sin(u * Math.PI * 13.0) * (notchAmp * 0.24);
    const hemMask = v > 0.68 ? Math.pow((v - 0.68) / 0.32, 1.35) : 0;
    const y = -v * cloakLen + hemMask * ragged;

    // Natural shoulder wrap curvature + rich vertical draped cloth folds
    const shoulderCup = (1 - v) * (1 - v) * (-0.068 * cu * cu);
    const drapeZ = 0.022 + v * 0.092;
    const pleats =
      Math.sin(cu * Math.PI * 3.0) * 0.028 * Math.pow(v, 0.65) +
      Math.cos(cu * Math.PI * 5.0 + 0.7) * 0.011 * v;
    const z = drapeZ + shoulderCup + pleats;

    posAttr.setXYZ(i, x, y, z);
  }

  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
  const basePositions = new Float32Array(posAttr.array as Float32Array);

  return { geo: ctx.trackGeo(geo), basePositions, cloakLen };
}

/**
 * Builds the swinging wrought-iron & brass medieval belt lantern on right hip.
 * Amber flame (#eb9c38) for 3 classes; eerie spectral marsh-emerald (#4ff0b0) for Ombrier du Yeun!
 */
function buildBeltLantern(
  ctx: RigBuilderContext,
  pelvis: THREE.Group,
  isOmbrier: boolean,
  ironMat: THREE.Material,
  brassMat: THREE.Material
): {
  lanternPivot: THREE.Group;
  lanternLight: THREE.PointLight;
  lanternFlameMesh: THREE.Mesh;
} {
  const lanternHex = isOmbrier ? '#4ff0b0' : '#eb9c38';
  const anchor = new THREE.Group();
  anchor.position.set(0.215, -0.01, 0.055);
  pelvis.add(anchor);

  const lanternPivot = new THREE.Group();
  anchor.add(lanternPivot);

  // Suspension bail ring
  ctx.addMesh(lanternPivot, ctx.trackGeo(new THREE.TorusGeometry(0.024, 0.0055, 7, 14)), ironMat, {
    pos: [0, -0.018, 0],
    castShadow: false,
  });

  // Sculpted domed iron lantern chimney cap
  const capPts = [
    new THREE.Vector2(0.004, 0.0),
    new THREE.Vector2(0.026, -0.014),
    new THREE.Vector2(0.048, -0.036),
    new THREE.Vector2(0.072, -0.052),
    new THREE.Vector2(0.064, -0.062),
  ];
  const capGeo = createOutwardLathe(ctx, capPts, 8);
  ctx.addMesh(lanternPivot, capGeo, ironMat, { pos: [0, -0.03, 0] });

  // Glowing lantern flame & glass lantern core
  const flameMat = ctx.trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(lanternHex),
    })
  );
  const flameGeo = ctx.trackGeo(new THREE.CylinderGeometry(0.048, 0.04, 0.118, 6));
  const lanternFlameMesh = ctx.addMesh(lanternPivot, flameGeo, flameMat, {
    pos: [0, -0.145, 0],
    castShadow: false,
    receiveShadow: false,
  });

  // 4 forged wrought-iron protective corner ribs + cross guard
  const ribGeo = ctx.trackGeo(new THREE.CylinderGeometry(0.0055, 0.0055, 0.132, 6));
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    ctx.addMesh(lanternPivot, ribGeo, ironMat, {
      pos: [Math.cos(ang) * 0.052, -0.145, Math.sin(ang) * 0.052],
      castShadow: false,
    });
  }
  ctx.addMesh(lanternPivot, ctx.trackGeo(new THREE.TorusGeometry(0.05, 0.005, 6, 12)), brassMat, {
    pos: [0, -0.145, 0],
    rot: [Math.PI * 0.5, 0, 0],
    castShadow: false,
  });

  // Molded brass oil reservoir base
  const basePts = [
    new THREE.Vector2(0.058, 0.0),
    new THREE.Vector2(0.054, -0.022),
    new THREE.Vector2(0.042, -0.036),
    new THREE.Vector2(0.004, -0.04),
  ];
  ctx.addMesh(lanternPivot, createOutwardLathe(ctx, basePts, 8), brassMat, {
    pos: [0, -0.204, 0],
  });

  const lanternLight = new THREE.PointLight(lanternHex, isOmbrier ? 4.8 : 4.4, 11.5, 1.85);
  lanternLight.position.set(0.14, -0.14, 0.08);
  lanternPivot.add(lanternLight);

  return { lanternPivot, lanternLight, lanternFlameMesh };
}

/**
 * Helper to create a sculpted curved armor tasset / coat-tail / tabard strip pivoted cleanly at y=0.
 */
function createHangingClothOrPlateGeometry(
  ctx: RigBuilderContext,
  topW: number,
  botW: number,
  len: number,
  thickness: number,
  tattered = false
): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-topW * 0.5, 0);
  s.lineTo(topW * 0.5, 0);
  s.lineTo(botW * 0.5, -len * 0.92);
  if (tattered) {
    s.lineTo(botW * 0.28, -len * 0.8);
    s.lineTo(botW * 0.1, -len * 1.04);
    s.lineTo(-botW * 0.12, -len * 0.84);
    s.lineTo(-botW * 0.34, -len * 1.0);
  } else {
    s.quadraticCurveTo(0, -len * 1.06, -botW * 0.5, -len * 0.92);
  }
  s.lineTo(-botW * 0.5, -len * 0.92);
  s.closePath();

  const geo = ctx.trackGeo(
    new THREE.ExtrudeGeometry(s, {
      depth: thickness,
      bevelEnabled: true,
      bevelThickness: Math.min(0.006, thickness * 0.35),
      bevelSize: Math.min(0.006, thickness * 0.35),
      bevelSegments: 2,
    })
  );
  geo.translate(0, 0, -thickness * 0.5);
  return geo;
}

// ============================================================================
// CLASS-SPECIFIC ICONIC EQUIPMENT, HEADGEAR, HAIR & WEAPONS
// ============================================================================

function buildGardeMenhirDetails(
  ctx: RigBuilderContext,
  parts: {
    pelvis: THREE.Group;
    chest: THREE.Group;
    head: THREE.Group;
    leftKnee: THREE.Group;
    rightKnee: THREE.Group;
    weaponInHand: THREE.Group;
  },
  mats: {
    skin: THREE.Material;
    hair: THREE.Material;
    wolfFur: THREE.Material;
    brigandine: THREE.Material;
    leatherDark: THREE.Material;
    pauldronSteel: THREE.Material;
    runicSteel: THREE.Material;
    bladeSteel: THREE.Material;
    oakWood: THREE.Material;
    brass: THREE.Material;
    runeGlow: THREE.Material;
  }
): void {
  // 1. SCULPTED UNHOODED NORSE-BRETON WARRIOR HEAD + 4 BRAIDS + SWINGING PONYTAIL!
  const headGeo = createSculptedHeadGeometry(ctx, 'warrior', -1);
  ctx.addMesh(parts.head, headGeo, mats.skin, { outlineScale: 1.022 });
  addSculptedFacialFeatures(ctx, parts.head, mats.skin, mats.hair, -1, {
    heavyBrow: true,
    eyeColor: '#4f6d75',
    beardStyle: 'warrior',
    beardMat: mats.hair,
  });

  // Shaved temple buzz contour (subtle close-cropped side-fade hugging cranium cleanly)
  const buzzMat = ctx.trackMat(
    getCharMaterial('shavedHairBraids', '#6e5640', { repeat: [2, 2], rimColor: '#6b5744', rimStrength: 0.06 })
  );
  const buzzGeo = ctx.trackGeo(
    new THREE.SphereGeometry(0.091, 18, 12, 0, Math.PI * 2, 0.2, Math.PI * 0.44)
  );
  ctx.addMesh(parts.head, buzzGeo, buzzMat, {
    pos: [0, 0.168, 0.015],
    scale: [0.9, 0.88, 1.03],
    castShadow: false,
  });

  // Swept-back Norse-Breton upper hair crown (NOT a box — sculpted layered locks!)
  const crownLocks: Array<[number, number, number]> = [
    [-0.036, 0.228, 0.016],
    [-0.014, 0.244, 0.018],
    [0.014, 0.244, 0.018],
    [0.036, 0.228, 0.016],
  ];
  for (let i = 0; i < crownLocks.length; i++) {
    const [lx, ly, rad] = crownLocks[i];
    const pts = [
      new THREE.Vector3(lx * 0.9, 0.195 - Math.abs(lx) * 0.4, -0.072),
      new THREE.Vector3(lx * 1.15, ly + 0.012, -0.01),
      new THREE.Vector3(lx * 0.85, ly - 0.008, 0.068),
      new THREE.Vector3(lx * 0.3, 0.195, 0.112),
    ];
    const braidGeo = createTaperedTubeGeometry(
      ctx,
      pts,
      14,
      9,
      (t) => rad * (0.76 + Math.sin(t * Math.PI) * 0.48) * (1 + Math.sin(t * Math.PI * 10) * 0.1),
      1.15,
      0.85
    );
    ctx.addMesh(parts.head, braidGeo, mats.hair);
  }

  // 4 curving sculpted braided side-temple locks feeding into rear warrior knot!
  for (const side of [-1, 1] as const) {
    for (let row = 0; row < 2; row++) {
      const yOff = row === 0 ? 0.205 : 0.178;
      const pts = [
        new THREE.Vector3(side * 0.064, yOff - 0.008, -0.048 + row * 0.018),
        new THREE.Vector3(side * 0.088, yOff + 0.004, 0.005),
        new THREE.Vector3(side * 0.072, yOff - 0.004, 0.068),
        new THREE.Vector3(side * 0.016, 0.192 - row * 0.012, 0.114),
      ];
      const lockGeo = createTaperedTubeGeometry(
        ctx,
        pts,
        14,
        8,
        (t) => (0.0135 - row * 0.002) * (0.8 + Math.sin(t * Math.PI) * 0.3) * (1 + Math.sin(t * Math.PI * 12) * 0.12)
      );
      ctx.addMesh(parts.head, lockGeo, mats.hair);
    }
  }

  // Thick swinging braided warrior ponytail (pivoted cleanly at nape knot in secondarySwayParts!)
  const ponyPivot = new THREE.Group();
  ponyPivot.position.set(0, 0.188, 0.116);
  ponyPivot.rotation.set(0.18, 0, 0);
  parts.head.add(ponyPivot);
  ctx.addSway(ponyPivot, 'braid', 0.0);

  // Leather & brass knot tie ring
  ctx.addMesh(ponyPivot, ctx.trackGeo(new THREE.TorusGeometry(0.025, 0.008, 7, 14)), mats.leatherDark, {
    rot: [0.35, 0, 0],
    castShadow: false,
  });
  ctx.addMesh(ponyPivot, ctx.trackGeo(new THREE.TorusGeometry(0.027, 0.004, 6, 12)), mats.brass, {
    pos: [0, -0.012, 0.005],
    rot: [0.35, 0, 0],
    castShadow: false,
  });

  // Primary thick braided ponytail strand + 2 flanking mini braids
  const mainPonyPts = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, -0.085, 0.036),
    new THREE.Vector3(0.004, -0.185, 0.056),
    new THREE.Vector3(-0.004, -0.28, 0.062),
  ];
  const mainPonyGeo = createTaperedTubeGeometry(
    ctx,
    mainPonyPts,
    18,
    9,
    (t) => 0.028 * (1 - t * 0.68) * (1 + Math.sin(t * Math.PI * 14) * 0.14)
  );
  ctx.addMesh(ponyPivot, mainPonyGeo, mats.hair);

  for (const side of [-1, 1] as const) {
    const subPts = [
      new THREE.Vector3(side * 0.012, -0.008, 0.004),
      new THREE.Vector3(side * 0.028, -0.095, 0.032),
      new THREE.Vector3(side * 0.022, -0.195, 0.048),
    ];
    const subGeo = createTaperedTubeGeometry(ctx, subPts, 12, 7, (t) => 0.014 * (1 - t * 0.72));
    ctx.addMesh(ponyPivot, subGeo, mats.hair);
  }

  // 2. SHAGGY LAYERED WOLF-FUR MANTLE (26 organic tapered fur-tuft clusters — ZERO flat frisbee!)
  const furCollarGroup = new THREE.Group();
  furCollarGroup.position.set(0, 0.255, 0.015);
  parts.chest.add(furCollarGroup);

  // Soft sculpted draped inner pelt base hugging clavicle & upper spine
  const peltBasePts = [
    new THREE.Vector2(0.11, 0.055),
    new THREE.Vector2(0.185, 0.038),
    new THREE.Vector2(0.265, -0.025),
    new THREE.Vector2(0.285, -0.115),
    new THREE.Vector2(0.24, -0.165),
  ];
  const peltBaseGeo = createOutwardLathe(ctx, peltBasePts, 20);
  peltBaseGeo.scale(1.06, 1.0, 0.88);
  peltBaseGeo.computeVertexNormals();
  ctx.addMesh(furCollarGroup, peltBaseGeo, mats.wolfFur, { pos: [0, 0.01, 0.01] });

  // 26 overlapping organic tapered shaggy fur-tuft clusters in 3 natural tiers (dolmen-combat.jpeg!)
  // Tier A: 10 upright/swept thick neck-ruff fur locks framing nape & collar
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2;
    const sinA = Math.sin(ang);
    const cosA = Math.cos(ang);
    const rx = 0.148;
    const rz = 0.132;
    const isBack = cosA > -0.15;
    const len = isBack ? 0.165 : 0.115;
    const pts = [
      new THREE.Vector3(sinA * rx * 0.78, 0.055, cosA * rz * 0.78),
      new THREE.Vector3(sinA * (rx + 0.045), 0.025, cosA * (rz + 0.045)),
      new THREE.Vector3(sinA * (rx + 0.088), -len * 0.55, cosA * (rz + 0.082)),
      new THREE.Vector3(sinA * (rx + 0.105), -len, cosA * (rz + 0.095)),
    ];
    const tuftGeo = createTaperedTubeGeometry(
      ctx,
      pts,
      10,
      7,
      (t) => 0.044 * Math.sin(Math.pow(1 - t, 0.65) * Math.PI * 0.85 + 0.15) * (1 - t * 0.72),
      1.35,
      0.72
    );
    ctx.addMesh(furCollarGroup, tuftGeo, mats.wolfFur);
  }

  // Tier B: 10 wide shoulder & upper-back overlapping pelt drapes
  for (let i = 0; i < 10; i++) {
    const ang = ((i + 0.5) / 10) * Math.PI * 2;
    const sinA = Math.sin(ang);
    const cosA = Math.cos(ang);
    // Keep front-center chest strap open while cascading lushly down shoulders & back!
    const isFrontCenter = cosA < -0.68;
    const len = isFrontCenter ? 0.12 : cosA > 0.2 ? 0.29 : 0.21;
    const rx = 0.205;
    const rz = 0.165;
    const pts = [
      new THREE.Vector3(sinA * rx * 0.88, 0.02, cosA * rz * 0.85),
      new THREE.Vector3(sinA * (rx + 0.068), -len * 0.35, cosA * (rz + 0.06)),
      new THREE.Vector3(sinA * (rx + 0.082), -len * 0.75, cosA * (rz + 0.072)),
      new THREE.Vector3(sinA * (rx + 0.055), -len, cosA * (rz + 0.065)),
    ];
    const tuftGeo = createTaperedTubeGeometry(
      ctx,
      pts,
      10,
      7,
      (t) => 0.05 * (1 - t * 0.82),
      1.45,
      0.65
    );
    ctx.addMesh(furCollarGroup, tuftGeo, mats.wolfFur);
  }

  // Tier C: 6 lower dorsal V-tail shaggy wolf-pelt locks draping down mid-back (dolmen-combat.jpeg!)
  for (let i = 0; i < 6; i++) {
    const frac = (i / 5) * 2 - 1; // -1 .. +1
    const xBase = frac * 0.165;
    const drop = 0.34 - Math.abs(frac) * 0.11;
    const pts = [
      new THREE.Vector3(xBase, -0.05, 0.155),
      new THREE.Vector3(xBase * 0.92, -0.05 - drop * 0.45, 0.185 - Math.abs(frac) * 0.02),
      new THREE.Vector3(xBase * 0.75, -0.05 - drop, 0.172 - Math.abs(frac) * 0.02),
    ];
    const tailGeo = createTaperedTubeGeometry(
      ctx,
      pts,
      9,
      7,
      (t) => 0.044 * (1 - t * 0.85),
      1.4,
      0.58
    );
    ctx.addMesh(furCollarGroup, tailGeo, mats.wolfFur);
  }

  // 3. BROAD MUSCULAR 3-LAME RIVETED IRON & STUDDED LEATHER PAULDRONS
  const pauldronDomeGeo = ctx.trackGeo(
    new THREE.SphereGeometry(0.118, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)
  );
  const lameGeo = ctx.trackGeo(new THREE.CylinderGeometry(0.106, 0.118, 0.056, 16, 1, false, 0, Math.PI * 1.45));
  const rivetGeo = ctx.trackGeo(new THREE.SphereGeometry(0.011, 7, 6));

  for (const side of [-1, 1] as const) {
    const pGroup = new THREE.Group();
    pGroup.position.set(side * 0.258, 0.24, 0.0);
    pGroup.rotation.set(0, 0, -side * 0.24);
    parts.chest.add(pGroup);

    ctx.addMesh(pGroup, pauldronDomeGeo, mats.pauldronSteel, { outlineScale: 1.03 });
    ctx.addMesh(pGroup, lameGeo, mats.brigandine, {
      pos: [side * 0.02, -0.052, 0],
      rot: [0, side === 1 ? -Math.PI * 0.22 : Math.PI * 0.78, -side * 0.16],
    });
    ctx.addMesh(pGroup, lameGeo, mats.pauldronSteel, {
      pos: [side * 0.036, -0.102, 0],
      rot: [0, side === 1 ? -Math.PI * 0.22 : Math.PI * 0.78, -side * 0.24],
      scale: [0.92, 0.88, 0.92],
    });
    for (const rz of [-0.055, 0, 0.055]) {
      ctx.addMesh(pGroup, rivetGeo, mats.brass, {
        pos: [side * 0.095, -0.05, rz],
        castShadow: false,
      });
    }
  }

  // Crossed heavy leather baldric chest straps + forged iron harness ring
  for (const dir of [-1, 1] as const) {
    const strapPts = [
      new THREE.Vector3(dir * 0.16, 0.26, -0.12),
      new THREE.Vector3(dir * 0.02, 0.12, -0.168),
      new THREE.Vector3(-dir * 0.16, -0.05, -0.135),
    ];
    const strapGeo = createTaperedTubeGeometry(ctx, strapPts, 10, 6, () => 0.024, 1.3, 0.35);
    ctx.addMesh(parts.chest, strapGeo, mats.leatherDark);

    const backStrapPts = [
      new THREE.Vector3(dir * 0.16, 0.26, 0.12),
      new THREE.Vector3(dir * 0.02, 0.12, 0.155),
      new THREE.Vector3(-dir * 0.16, -0.05, 0.135),
    ];
    const backStrapGeo = createTaperedTubeGeometry(ctx, backStrapPts, 10, 6, () => 0.024, 1.3, 0.35);
    ctx.addMesh(parts.chest, backStrapGeo, mats.leatherDark);
  }
  ctx.addMesh(parts.chest, ctx.trackGeo(new THREE.TorusGeometry(0.036, 0.01, 7, 14)), mats.pauldronSteel, {
    pos: [0, 0.12, -0.172],
    castShadow: false,
  });

  // 4. 8 HANGING ARTICULATED STUDDED LEATHER WAR-TASSET STRIPS + WAIST POUCHES + HIP SHORT-SWORD!
  const tassetGeo = createHangingClothOrPlateGeometry(ctx, 0.125, 0.148, 0.39, 0.024, false);
  const tassetSpecs: Array<{
    pos: [number, number, number];
    rotY: number;
    baseRotX: number;
    baseRotZ: number;
    phase: number;
  }> = [
    // Front pair
    { pos: [-0.075, -0.01, -0.145], rotY: 0.16, baseRotX: -0.1, baseRotZ: -0.03, phase: 0.0 },
    { pos: [0.075, -0.01, -0.145], rotY: -0.16, baseRotX: -0.1, baseRotZ: 0.03, phase: 0.4 },
    // Front-side pair
    { pos: [-0.168, -0.01, -0.068], rotY: 1.05, baseRotX: -0.08, baseRotZ: -0.14, phase: 0.9 },
    { pos: [0.168, -0.01, -0.068], rotY: -1.05, baseRotX: -0.08, baseRotZ: 0.14, phase: 1.3 },
    // Back-side pair
    { pos: [-0.168, -0.01, 0.072], rotY: 2.05, baseRotX: 0.08, baseRotZ: -0.14, phase: 1.8 },
    { pos: [0.168, -0.01, 0.072], rotY: -2.05, baseRotX: 0.08, baseRotZ: 0.14, phase: 2.2 },
    // Back pair (dolmen-combat.jpeg iconic studded rear tassets!)
    { pos: [-0.078, -0.01, 0.148], rotY: Math.PI - 0.16, baseRotX: 0.14, baseRotZ: -0.04, phase: 2.7 },
    { pos: [0.078, -0.01, 0.148], rotY: -Math.PI + 0.16, baseRotX: 0.14, baseRotZ: 0.04, phase: 3.1 },
  ];

  for (const ts of tassetSpecs) {
    const holder = new THREE.Group();
    holder.position.set(ts.pos[0], ts.pos[1], ts.pos[2]);
    holder.rotation.y = ts.rotY;
    parts.pelvis.add(holder);

    const swayPivot = new THREE.Group();
    swayPivot.rotation.set(ts.baseRotX, 0, ts.baseRotZ);
    holder.add(swayPivot);
    ctx.addSway(swayPivot, 'tasset', ts.phase);

    ctx.addMesh(swayPivot, tassetGeo, mats.brigandine, { outlineScale: [1.03, 1.015, 1.08] });
  }

  // Stitched leather waist pouches (right-back & left-front)
  const pouchGeo = ctx.trackGeo(new THREE.BoxGeometry(0.11, 0.12, 0.072));
  const flapGeo = ctx.trackGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.076, 10, 1, false, 0, Math.PI));
  for (const [px, pz, ry] of [
    [0.14, 0.135, 0.55],
    [-0.14, -0.11, -0.6],
  ] as const) {
    const pg = new THREE.Group();
    pg.position.set(px, -0.035, pz);
    pg.rotation.y = ry;
    parts.pelvis.add(pg);
    ctx.addMesh(pg, pouchGeo, mats.leatherDark);
    ctx.addMesh(pg, flapGeo, mats.brigandine, { pos: [0, 0.035, 0], rot: [Math.PI * 0.5, 0, 0] });
    ctx.addMesh(pg, rivetGeo, mats.brass, { pos: [0, 0.01, 0.038], castShadow: false });
  }

  // Sheathed iron short-sword on left hip (dolmen-combat.jpeg!)
  const scabbard = new THREE.Group();
  scabbard.position.set(-0.225, -0.06, 0.065);
  scabbard.rotation.set(0.56, 0.16, 0.24);
  parts.pelvis.add(scabbard);
  const scabShape = new THREE.Shape();
  scabShape.moveTo(-0.028, 0.0);
  scabShape.lineTo(0.028, 0.0);
  scabShape.lineTo(0.018, -0.56);
  scabShape.lineTo(0, -0.64);
  scabShape.lineTo(-0.018, -0.56);
  scabShape.closePath();
  const scabGeo = ctx.trackGeo(
    new THREE.ExtrudeGeometry(scabShape, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 2 })
  );
  scabGeo.translate(0, 0, -0.011);
  ctx.addMesh(scabbard, scabGeo, mats.leatherDark);
  ctx.addMesh(scabbard, ctx.trackGeo(new THREE.ConeGeometry(0.024, 0.095, 6)), mats.pauldronSteel, {
    pos: [0, -0.63, 0],
    rot: [Math.PI, 0, 0],
  });
  ctx.addMesh(scabbard, ctx.trackGeo(new THREE.BoxGeometry(0.155, 0.022, 0.028)), mats.pauldronSteel, {
    pos: [0, 0.02, 0],
  });
  ctx.addMesh(scabbard, ctx.trackGeo(new THREE.CylinderGeometry(0.016, 0.019, 0.145, 8)), mats.oakWood, {
    pos: [0, 0.1, 0],
  });
  ctx.addMesh(scabbard, ctx.trackGeo(new THREE.OctahedronGeometry(0.026, 0)), mats.brass, {
    pos: [0, 0.18, 0],
  });

  // 5. SHAGGY WOLF-FUR BOOT CUFFS ON BOTH KNEES/SHINS
  for (const knee of [parts.leftKnee, parts.rightKnee]) {
    const cuffGroup = new THREE.Group();
    cuffGroup.position.set(0, -0.04, 0);
    knee.add(cuffGroup);
    ctx.addMesh(cuffGroup, ctx.trackGeo(new THREE.TorusGeometry(0.088, 0.026, 8, 16)), mats.wolfFur, {
      rot: [Math.PI * 0.5, 0, 0],
    });
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const pts = [
        new THREE.Vector3(Math.cos(a) * 0.092, 0.01, Math.sin(a) * 0.092),
        new THREE.Vector3(Math.cos(a) * 0.108, -0.045, Math.sin(a) * 0.108),
        new THREE.Vector3(Math.cos(a) * 0.098, -0.105, Math.sin(a) * 0.098),
      ];
      const fGeo = createTaperedTubeGeometry(ctx, pts, 6, 6, (t) => 0.022 * (1 - t * 0.78));
      ctx.addMesh(cuffGroup, fGeo, mats.wolfFur, { castShadow: false });
    }
  }

  // 6. BEVELED FLANGED DARK-STEEL RUNIC WARHAMMER (dolmen-combat.jpeg — extends cleanly along -Z!)
  const hammer = new THREE.Group();
  hammer.rotation.set(-0.18, 0, 0); // Natural battle-ready slight forward-down wrist cant
  parts.weaponInHand.add(hammer);

  // Carved ash haft extending forward along -Z (grip at z=0, pommel +0.28, head at -0.94)
  ctx.addMesh(hammer, ctx.trackGeo(new THREE.CylinderGeometry(0.022, 0.026, 1.24, 10)), mats.oakWood, {
    pos: [0, 0, -0.34],
    rot: [Math.PI * 0.5, 0, 0],
  });
  // Leather-wrapped handle grip & iron pommel spike with glowing cyan rune bead
  ctx.addMesh(hammer, ctx.trackGeo(new THREE.CylinderGeometry(0.029, 0.029, 0.28, 10)), mats.leatherDark, {
    pos: [0, 0, 0.0],
    rot: [Math.PI * 0.5, 0, 0],
  });
  ctx.addMesh(hammer, ctx.trackGeo(new THREE.ConeGeometry(0.036, 0.095, 6)), mats.pauldronSteel, {
    pos: [0, 0, 0.305],
    rot: [Math.PI * 0.5, 0, 0],
  });
  ctx.addMesh(hammer, ctx.trackGeo(new THREE.OctahedronGeometry(0.022, 0)), mats.runeGlow, {
    pos: [0, 0, 0.355],
    castShadow: false,
  });

  // Forged steel neck collar & side reinforcement langets
  ctx.addMesh(hammer, ctx.trackGeo(new THREE.CylinderGeometry(0.036, 0.03, 0.24, 8)), mats.pauldronSteel, {
    pos: [0, 0, -0.78],
    rot: [Math.PI * 0.5, 0, 0],
  });
  ctx.addMesh(hammer, ctx.trackGeo(new THREE.TorusGeometry(0.038, 0.008, 6, 12)), mats.runeGlow, {
    pos: [0, 0, -0.74],
    castShadow: false,
  });

  // Beveled heavy flanged warhammer head (ExtrudeGeometry octagonal chamfered iron block!)
  const headShape = new THREE.Shape();
  headShape.moveTo(-0.072, -0.095);
  headShape.lineTo(0.072, -0.095);
  headShape.lineTo(0.095, -0.072);
  headShape.lineTo(0.095, 0.072);
  headShape.lineTo(0.072, 0.095);
  headShape.lineTo(-0.072, 0.095);
  headShape.lineTo(-0.095, 0.072);
  headShape.lineTo(-0.095, -0.072);
  headShape.closePath();

  const hammerBlockGeo = ctx.trackGeo(
    new THREE.ExtrudeGeometry(headShape, {
      depth: 0.32,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.018,
      bevelSegments: 2,
    })
  );
  hammerBlockGeo.translate(0, 0, -0.16);
  // Orient striking faces vertically (+Y / -Y) perpendicular to haft (-Z)!
  hammerBlockGeo.rotateX(Math.PI * 0.5);
  ctx.addMesh(hammer, hammerBlockGeo, mats.runicSteel, {
    pos: [0, 0, -0.94],
    outlineScale: 1.04,
  });

  // Flanged beveled steel striking plates on top & bottom hammer faces
  const facePlateGeo = ctx.trackGeo(
    new THREE.ExtrudeGeometry(headShape, {
      depth: 0.038,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.016,
      bevelSegments: 2,
    })
  );
  facePlateGeo.translate(0, 0, -0.019);
  facePlateGeo.rotateX(Math.PI * 0.5);
  for (const fy of [-0.185, 0.185]) {
    ctx.addMesh(hammer, facePlateGeo, mats.bladeSteel, { pos: [0, fy, -0.94] });
  }

  // Raised glowing incised cyan diamond runes gleaming on BOTH cheeks & front face!
  const diamondGeo = ctx.trackGeo(new THREE.OctahedronGeometry(0.056, 0));
  for (const side of [-1, 1] as const) {
    ctx.addMesh(hammer, diamondGeo, mats.runeGlow, {
      pos: [side * 0.104, 0, -0.94],
      scale: [0.16, 1.15, 1.15],
      castShadow: false,
    });
  }
  // Crown spike cap on front tip of haft
  ctx.addMesh(hammer, ctx.trackGeo(new THREE.ConeGeometry(0.042, 0.085, 6)), mats.bladeSteel, {
    pos: [0, 0, -1.075],
    rot: [-Math.PI * 0.5, 0, 0],
  });
}

function buildPasseurEcumeDetails(
  ctx: RigBuilderContext,
  parts: {
    pelvis: THREE.Group;
    chest: THREE.Group;
    head: THREE.Group;
    leftKnee: THREE.Group;
    rightKnee: THREE.Group;
    weaponInHand: THREE.Group;
  },
  mats: {
    skin: THREE.Material;
    hairDark: THREE.Material;
    oilskin: THREE.Material;
    oilskinTrim: THREE.Material;
    seaScarf: THREE.Material;
    leatherMid: THREE.Material;
    leatherDark: THREE.Material;
    rope: THREE.Material;
    brass: THREE.Material;
    forgedSteel: THREE.Material;
    bladeSteel: THREE.Material;
    oakWood: THREE.Material;
    runeGlow: THREE.Material;
  }
): THREE.Group {
  // 1. SCULPTED WEATHERED CORSAIR HEAD + FOLDED BRETON SEA-CAP / RAIN-HOOD + SEA-SCARF!
  const headGeo = createSculptedHeadGeometry(ctx, 'corsair', -1);
  ctx.addMesh(parts.head, headGeo, mats.skin, { outlineScale: 1.022 });
  addSculptedFacialFeatures(ctx, parts.head, mats.skin, mats.hairDark, -1, {
    eyeColor: '#4a6a74',
  });

  // Windswept dark hair locks peeking beneath sea-cap along temples & nape
  for (let i = -3; i <= 3; i++) {
    const a = i * 0.42;
    const pts = [
      new THREE.Vector3(Math.sin(a) * 0.082, 0.16, Math.cos(a) * 0.088),
      new THREE.Vector3(Math.sin(a) * 0.095, 0.1, Math.cos(a) * 0.102),
      new THREE.Vector3(Math.sin(a) * 0.084, 0.055, Math.cos(a) * 0.098),
    ];
    const lockGeo = createTaperedTubeGeometry(ctx, pts, 8, 7, (t) => 0.017 * (1 - t * 0.55));
    ctx.addMesh(parts.head, lockGeo, mats.hairDark);
  }

  // Sculpted folded weathered waxed-canvas Breton sea-cap / half-back rain-hood!
  const capPts = [
    new THREE.Vector2(0.112, 0.145),
    new THREE.Vector2(0.118, 0.18),
    new THREE.Vector2(0.114, 0.222),
    new THREE.Vector2(0.094, 0.262),
    new THREE.Vector2(0.052, 0.282),
    new THREE.Vector2(0.006, 0.288),
  ];
  const seaCapGeo = ctx.trackGeo(new THREE.LatheGeometry(capPts, 22));
  // Sculpt asymmetric weathered slouch toward back-left
  const capPos = seaCapGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < capPos.count; i++) {
    const x = capPos.getX(i);
    const y = capPos.getY(i);
    let z = capPos.getZ(i);
    const topBias = THREE.MathUtils.clamp((y - 0.15) / 0.14, 0, 1);
    z = z * 1.12 + topBias * 0.042;
    capPos.setXYZ(i, x * 0.98 - topBias * 0.012, y - (z > 0 ? topBias * 0.018 : 0), z);
  }
  seaCapGeo.computeVertexNormals();
  ctx.addMesh(parts.head, seaCapGeo, mats.oilskin, { outlineScale: 1.028 });

  // Thick folded waxed-leather upturned sea-cap brim cuff
  const brimPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    brimPts.push(
      new THREE.Vector3(
        Math.cos(a) * 0.106,
        0.162 + Math.sin(a) * -0.018,
        Math.sin(a) * 0.115 + 0.012
      )
    );
  }
  const brimGeo = createTaperedTubeGeometry(ctx, brimPts, 24, 9, () => 0.022, 1.15, 0.85);
  ctx.addMesh(parts.head, brimGeo, mats.leatherDark);

  // Folded rain-hood drape resting behind nape
  const hoodFoldPts = [
    new THREE.Vector3(-0.085, 0.15, 0.065),
    new THREE.Vector3(-0.04, 0.105, 0.125),
    new THREE.Vector3(0.0, 0.095, 0.142),
    new THREE.Vector3(0.04, 0.105, 0.125),
    new THREE.Vector3(0.085, 0.15, 0.065),
  ];
  ctx.addMesh(
    parts.head,
    createTaperedTubeGeometry(ctx, hoodFoldPts, 14, 8, (t) => 0.032 + Math.sin(t * Math.PI) * 0.016),
    mats.oilskinTrim
  );

  // 2. LAYERED SALT-STAINED WOOL SEA-SCARF + TWO TRAILING WIND-BLOWN SCARF TAILS!
  const scarfGroup = new THREE.Group();
  scarfGroup.position.set(0, 0.285, 0.0);
  parts.chest.add(scarfGroup);
  for (let tier = 0; tier < 2; tier++) {
    const sPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = 0.112 + tier * 0.014;
      sPts.push(
        new THREE.Vector3(
          Math.cos(a) * r,
          tier * 0.038 + Math.sin(a * 2 + tier) * 0.008,
          Math.sin(a) * r * 1.05
        )
      );
    }
    ctx.addMesh(
      scarfGroup,
      createTaperedTubeGeometry(ctx, sPts, 20, 8, () => 0.028, 1.15, 0.85),
      mats.seaScarf
    );
  }

  // Two trailing scarf tails streaming behind right-back shoulder (secondarySwayParts!)
  const scarfTailGeo = createHangingClothOrPlateGeometry(ctx, 0.085, 0.108, 0.36, 0.014, true);
  const scarfTailGeoShort = createHangingClothOrPlateGeometry(ctx, 0.072, 0.092, 0.27, 0.012, true);
  const sPivot1 = new THREE.Group();
  sPivot1.position.set(0.085, 0.28, 0.128);
  sPivot1.rotation.set(0.24, 0.15, 0.12);
  parts.chest.add(sPivot1);
  ctx.addSway(sPivot1, 'scarf', 0.3);
  ctx.addMesh(sPivot1, scarfTailGeo, mats.seaScarf);

  const sPivot2 = new THREE.Group();
  sPivot2.position.set(0.115, 0.27, 0.115);
  sPivot2.rotation.set(0.18, 0.35, 0.22);
  parts.chest.add(sPivot2);
  ctx.addSway(sPivot2, 'scarf', 1.6);
  ctx.addMesh(sPivot2, scarfTailGeoShort, mats.seaScarf);

  // 3. TALL FOLDED UPTURNED STORM-COLLAR + SEGMENTED 3-LAME LEATHER SHOULDER PAULDRONS (cliff-menhir.jpeg!)
  const collarPts = [
    new THREE.Vector2(0.145, 0.0),
    new THREE.Vector2(0.168, 0.085),
    new THREE.Vector2(0.186, 0.155),
  ];
  const collarGeo = createOutwardLathe(ctx, collarPts, 18, -Math.PI * 0.72, Math.PI * 1.44);
  ctx.addMesh(parts.chest, collarGeo, mats.oilskinTrim, {
    pos: [0, 0.23, 0.01],
  });

  // Riveted brass coat buttons down front double-breasted placket + crossed leather bandolier
  const btnGeo = ctx.trackGeo(new THREE.SphereGeometry(0.012, 8, 6));
  for (let r = 0; r < 4; r++) {
    for (const bx of [-0.048, 0.048]) {
      ctx.addMesh(parts.chest, btnGeo, mats.brass, {
        pos: [bx, 0.02 + r * 0.068, -0.152 + r * 0.003],
        castShadow: false,
      });
    }
  }
  const bandPts = [
    new THREE.Vector3(-0.155, 0.26, -0.115),
    new THREE.Vector3(0.0, 0.11, -0.16),
    new THREE.Vector3(0.155, -0.04, -0.12),
  ];
  ctx.addMesh(parts.chest, createTaperedTubeGeometry(ctx, bandPts, 10, 6, () => 0.022, 1.35, 0.32), mats.leatherDark);

  // Segmented 3-lame weathered leather shoulder armor (cliff-menhir.jpeg!)
  const lPauldronTop = ctx.trackGeo(new THREE.SphereGeometry(0.104, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.54));
  const lLameGeo = ctx.trackGeo(new THREE.CylinderGeometry(0.092, 0.104, 0.046, 14, 1, false, 0, Math.PI * 1.35));
  for (const side of [-1, 1] as const) {
    const pg = new THREE.Group();
    pg.position.set(side * 0.232, 0.24, 0.0);
    pg.rotation.set(0, 0, -side * 0.24);
    parts.chest.add(pg);
    ctx.addMesh(pg, lPauldronTop, mats.leatherMid, { outlineScale: 1.028 });
    ctx.addMesh(pg, lLameGeo, mats.leatherDark, {
      pos: [side * 0.016, -0.044, 0],
      rot: [0, side === 1 ? -Math.PI * 0.2 : Math.PI * 0.8, -side * 0.16],
    });
    ctx.addMesh(pg, lLameGeo, mats.leatherMid, {
      pos: [side * 0.03, -0.088, 0],
      rot: [0, side === 1 ? -Math.PI * 0.2 : Math.PI * 0.8, -side * 0.24],
      scale: [0.92, 0.88, 0.92],
    });
  }

  // 4. KNOTTED HEMP ROPE WAIST-SASH + BRASS NAUTICAL ASTROLABE + SPLIT FLARED COAT-TAILS!
  for (let r = 0; r < 2; r++) {
    const ropePts: THREE.Vector3[] = [];
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      ropePts.push(
        new THREE.Vector3(
          Math.cos(a) * (0.172 + r * 0.005),
          0.045 - r * 0.032 + Math.sin(a * 4 + r) * 0.005,
          Math.sin(a) * 0.132
        )
      );
    }
    ctx.addMesh(
      parts.pelvis,
      createTaperedTubeGeometry(ctx, ropePts, 24, 8, (t) => 0.018 * (1 + Math.sin(t * Math.PI * 18) * 0.12)),
      mats.rope
    );
  }
  // Hanging knotted rope ends on front-left waist
  const ropeEndPts = [
    new THREE.Vector3(-0.08, 0.025, -0.138),
    new THREE.Vector3(-0.1, -0.08, -0.155),
    new THREE.Vector3(-0.095, -0.19, -0.148),
  ];
  ctx.addMesh(parts.pelvis, createTaperedTubeGeometry(ctx, ropeEndPts, 10, 7, () => 0.014), mats.rope);

  // Sculpted brass nautical astrolabe / compass hanging on left hip!
  const astrolabe = new THREE.Group();
  astrolabe.position.set(-0.185, -0.085, -0.045);
  astrolabe.rotation.set(0.08, 0.55, 0.14);
  parts.pelvis.add(astrolabe);
  ctx.addMesh(astrolabe, ctx.trackGeo(new THREE.TorusGeometry(0.052, 0.009, 7, 18)), mats.brass);
  ctx.addMesh(astrolabe, ctx.trackGeo(new THREE.TorusGeometry(0.034, 0.005, 6, 14)), mats.brass, { castShadow: false });
  ctx.addMesh(astrolabe, ctx.trackGeo(new THREE.BoxGeometry(0.096, 0.01, 0.008)), mats.brass, { rot: [0, 0, 0.55], castShadow: false });
  ctx.addMesh(astrolabe, ctx.trackGeo(new THREE.BoxGeometry(0.072, 0.008, 0.008)), mats.brass, { rot: [0, 0, -0.62], castShadow: false });
  ctx.addMesh(astrolabe, ctx.trackGeo(new THREE.TorusGeometry(0.014, 0.004, 6, 10)), mats.brass, { pos: [0, 0.064, 0], castShadow: false });

  // 4 split flared articulated oilskin storm coat-tails (in secondarySwayParts!)
  const frontTailGeo = createHangingClothOrPlateGeometry(ctx, 0.155, 0.215, 0.54, 0.018, false);
  const backTailGeo = createHangingClothOrPlateGeometry(ctx, 0.17, 0.245, 0.58, 0.02, false);
  const coatTails: Array<{
    geo: THREE.BufferGeometry;
    pos: [number, number, number];
    rotY: number;
    baseRotX: number;
    baseRotZ: number;
    phase: number;
  }> = [
    { geo: frontTailGeo, pos: [-0.095, -0.01, -0.132], rotY: 0.25, baseRotX: -0.07, baseRotZ: -0.08, phase: 0.2 },
    { geo: frontTailGeo, pos: [0.095, -0.01, -0.132], rotY: -0.25, baseRotX: -0.07, baseRotZ: 0.08, phase: 0.7 },
    { geo: backTailGeo, pos: [-0.092, -0.01, 0.132], rotY: Math.PI - 0.22, baseRotX: 0.12, baseRotZ: -0.08, phase: 1.5 },
    { geo: backTailGeo, pos: [0.092, -0.01, 0.132], rotY: -Math.PI + 0.22, baseRotX: 0.12, baseRotZ: 0.08, phase: 2.1 },
  ];
  for (const ct of coatTails) {
    const h = new THREE.Group();
    h.position.set(ct.pos[0], ct.pos[1], ct.pos[2]);
    h.rotation.y = ct.rotY;
    parts.pelvis.add(h);
    const sp = new THREE.Group();
    sp.rotation.set(ct.baseRotX, 0, ct.baseRotZ);
    h.add(sp);
    ctx.addSway(sp, 'coattail', ct.phase);
    ctx.addMesh(sp, ct.geo, mats.oilskin);
  }

  // Folded cuffed sea-boot collars
  const seaBootCuffGeo = ctx.trackGeo(new THREE.CylinderGeometry(0.094, 0.084, 0.09, 14));
  for (const knee of [parts.leftKnee, parts.rightKnee]) {
    ctx.addMesh(knee, seaBootCuffGeo, mats.leatherMid, { pos: [0, -0.045, 0] });
  }

  // 5. SCULPTED BARBED IRON WHALING HARPOON strapped diagonally across upper back!
  const harpoon = new THREE.Group();
  harpoon.position.set(-0.02, 0.12, 0.195);
  harpoon.rotation.set(0.05, 0, 0.56);
  parts.chest.add(harpoon);
  ctx.addMesh(harpoon, ctx.trackGeo(new THREE.CylinderGeometry(0.017, 0.021, 1.52, 9)), mats.oakWood);

  // Beveled forged-iron barbed harpoon head (ExtrudeGeometry)
  const harpShape = new THREE.Shape();
  harpShape.moveTo(0, 0.25);
  harpShape.lineTo(0.054, 0.04);
  harpShape.lineTo(0.024, 0.075);
  harpShape.lineTo(0.018, -0.04);
  harpShape.lineTo(-0.018, -0.04);
  harpShape.lineTo(-0.024, 0.075);
  harpShape.lineTo(-0.068, 0.01); // sweeping rear whaling toggle barb!
  harpShape.closePath();
  const harpHeadGeo = ctx.trackGeo(
    new THREE.ExtrudeGeometry(harpShape, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 2 })
  );
  harpHeadGeo.translate(0, 0, -0.007);
  ctx.addMesh(harpoon, harpHeadGeo, mats.bladeSteel, { pos: [0, 0.72, 0], outlineScale: 1.05 });

  // Coiled hemp harpoon line collar & steel butt-spike
  for (let c = 0; c < 3; c++) {
    ctx.addMesh(harpoon, ctx.trackGeo(new THREE.TorusGeometry(0.028, 0.007, 6, 12)), mats.rope, {
      pos: [0, 0.56 + c * 0.016, 0],
      rot: [Math.PI * 0.5, 0, 0],
    });
  }
  ctx.addMesh(harpoon, ctx.trackGeo(new THREE.ConeGeometry(0.022, 0.11, 6)), mats.forgedSteel, {
    pos: [0, -0.8, 0],
    rot: [Math.PI, 0, 0],
  });

  // 6. SCULPTED CURVED BOARDING SABER WITH ORNATE SWEPT BRASS BASKET-HILT (in hand + on back!)
  const buildSaberHilt = (parent: THREE.Group, alongMinusZ: boolean) => {
    const h = new THREE.Group();
    if (alongMinusZ) h.rotation.x = -Math.PI * 0.5; // +Y shaft points along -Z!
    parent.add(h);

    // Ribbed sharkskin/leather grip
    ctx.addMesh(h, ctx.trackGeo(new THREE.CylinderGeometry(0.016, 0.02, 0.21, 9)), mats.leatherDark, { pos: [0, 0.0, 0] });
    // Brass pommel cap
    ctx.addMesh(h, ctx.trackGeo(new THREE.SphereGeometry(0.028, 10, 8)), mats.brass, { pos: [0, -0.115, 0] });
    // Swept brass crossguard plate
    ctx.addMesh(h, ctx.trackGeo(new THREE.BoxGeometry(0.048, 0.022, 0.17)), mats.brass, { pos: [0, 0.115, 0] });

    // Ornate swept brass basket-hilt guard bars (3 curving TubeGeometry knuckle bows!)
    const mainBowPts = [
      new THREE.Vector3(0, 0.115, -0.085),
      new THREE.Vector3(0, 0.04, -0.115),
      new THREE.Vector3(0, -0.055, -0.095),
      new THREE.Vector3(0, -0.11, -0.022),
    ];
    ctx.addMesh(h, createTaperedTubeGeometry(ctx, mainBowPts, 14, 7, () => 0.0085), mats.brass);

    for (const side of [-1, 1] as const) {
      const sideBowPts = [
        new THREE.Vector3(side * 0.02, 0.11, -0.052),
        new THREE.Vector3(side * 0.056, 0.025, -0.075),
        new THREE.Vector3(side * 0.042, -0.065, -0.052),
        new THREE.Vector3(side * 0.01, -0.11, -0.016),
      ];
      ctx.addMesh(h, createTaperedTubeGeometry(ctx, sideBowPts, 12, 6, () => 0.0065), mats.brass, { castShadow: false });
    }
    return h;
  };

  // Drawn Boarding Saber in weaponInHand (extends cleanly forward along -Z!)
  const handSaberRoot = buildSaberHilt(parts.weaponInHand, true);
  // Gracefully curved single-edged boarding saber blade (ExtrudeGeometry)
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.028, 0.12);
  bladeShape.lineTo(0.032, 0.12);
  bladeShape.quadraticCurveTo(0.042, 0.48, 0.082, 0.84);
  bladeShape.quadraticCurveTo(0.098, 0.96, 0.068, 1.04); // clipped corsair tip
  bladeShape.quadraticCurveTo(0.025, 0.94, 0.012, 0.82);
  bladeShape.quadraticCurveTo(-0.018, 0.48, -0.028, 0.12);
  bladeShape.closePath();

  const bladeGeo = ctx.trackGeo(
    new THREE.ExtrudeGeometry(bladeShape, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.003, bevelSegments: 2 })
  );
  bladeGeo.translate(0, 0, -0.005);
  bladeGeo.rotateY(Math.PI * 0.5);
  ctx.addMesh(handSaberRoot, bladeGeo, mats.bladeSteel, { outlineScale: [1.08, 1.01, 1.04] });

  // Subtle sea-foam etched fuller line along blade
  const fullerPts = [
    new THREE.Vector3(0, 0.22, -0.01),
    new THREE.Vector3(0, 0.54, -0.026),
    new THREE.Vector3(0, 0.84, -0.056),
  ];
  ctx.addMesh(handSaberRoot, createTaperedTubeGeometry(ctx, fullerPts, 10, 5, () => 0.0055), mats.runeGlow, {
    castShadow: false,
  });

  // Back-scabbarded saber (`weaponOnBack` — child of chest, toggled by @bd-rigs between FOOT & BATTLE!)
  const scabbardBase = new THREE.Group();
  scabbardBase.position.set(0.045, 0.08, 0.175);
  scabbardBase.rotation.set(0.04, 0, -0.5);
  parts.chest.add(scabbardBase);

  // Permanent leather scabbard on back (stays even when saber is drawn)
  const sScabShape = new THREE.Shape();
  sScabShape.moveTo(-0.034, 0.42);
  sScabShape.lineTo(0.034, 0.42);
  sScabShape.quadraticCurveTo(0.04, 0.0, 0.072, -0.44);
  sScabShape.lineTo(0.022, -0.47);
  sScabShape.quadraticCurveTo(-0.018, -0.04, -0.034, 0.42);
  sScabShape.closePath();
  const sScabGeo = ctx.trackGeo(
    new THREE.ExtrudeGeometry(sScabShape, { depth: 0.024, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 2 })
  );
  sScabGeo.translate(0, 0, -0.012);
  ctx.addMesh(scabbardBase, sScabGeo, mats.leatherMid);
  ctx.addMesh(scabbardBase, ctx.trackGeo(new THREE.BoxGeometry(0.076, 0.04, 0.034)), mats.brass, { pos: [0, 0.41, 0] });
  ctx.addMesh(scabbardBase, ctx.trackGeo(new THREE.ConeGeometry(0.032, 0.09, 6)), mats.brass, {
    pos: [0.052, -0.49, 0],
    rot: [Math.PI, 0, 0.12],
  });

  // Toggleable hilt of sheathed saber on back (`weaponOnBack`!)
  const weaponOnBack = new THREE.Group();
  weaponOnBack.position.set(0, 0.54, 0);
  weaponOnBack.rotation.set(Math.PI, 0, 0); // pommel rises UP over right shoulder!
  scabbardBase.add(weaponOnBack);
  buildSaberHilt(weaponOnBack, false);

  return weaponOnBack;
}

function buildBardeTisseurDetails(
  ctx: RigBuilderContext,
  parts: {
    pelvis: THREE.Group;
    chest: THREE.Group;
    head: THREE.Group;
    leftKnee: THREE.Group;
    rightKnee: THREE.Group;
    weaponInHand: THREE.Group;
  },
  mats: {
    skin: THREE.Material;
    hairDark: THREE.Material;
    surcoat: THREE.Material;
    embroidery: THREE.Material;
    leatherDark: THREE.Material;
    gold: THREE.Material;
    silver: THREE.Material;
    oakWood: THREE.Material;
    harpWood: THREE.Material;
    runeGlow: THREE.Material;
  }
): void {
  // 1. SCULPTED UNHOODED POETIC HEAD + 10 CURVING DARK HAIR LOCKS + ANTIQUE-GOLD CELTIC CIRCLET!
  const headGeo = createSculptedHeadGeometry(ctx, 'skald', -1);
  ctx.addMesh(parts.head, headGeo, mats.skin, { outlineScale: 1.02 });
  addSculptedFacialFeatures(ctx, parts.head, mats.skin, mats.hairDark, -1, {
    eyeColor: '#567a74',
  });

  // Sculpted upper hair volume crown
  const hairCapGeo = ctx.trackGeo(new THREE.SphereGeometry(0.102, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62));
  ctx.addMesh(parts.head, hairCapGeo, mats.hairDark, {
    pos: [0, 0.162, 0.016],
    scale: [0.97, 0.96, 1.1],
  });

  // 10 layered curving shoulder-length dark hair locks framing face & flowing down neck/shoulders!
  const lockDefs: Array<{ ang: number; len: number; sway: boolean; rad: number; flare: number }> = [
    { ang: -2.05, len: 0.22, sway: false, rad: 0.02, flare: 0.02 },
    { ang: 2.05, len: 0.22, sway: false, rad: 0.02, flare: 0.02 },
    { ang: -1.55, len: 0.27, sway: true, rad: 0.024, flare: 0.032 },
    { ang: 1.55, len: 0.27, sway: true, rad: 0.024, flare: 0.032 },
    { ang: -1.08, len: 0.31, sway: true, rad: 0.026, flare: 0.038 },
    { ang: 1.08, len: 0.31, sway: true, rad: 0.026, flare: 0.038 },
    { ang: -0.62, len: 0.33, sway: true, rad: 0.028, flare: 0.044 },
    { ang: 0.62, len: 0.33, sway: true, rad: 0.028, flare: 0.044 },
    { ang: -0.2, len: 0.35, sway: true, rad: 0.03, flare: 0.048 },
    { ang: 0.2, len: 0.35, sway: true, rad: 0.03, flare: 0.048 },
  ];

  for (let i = 0; i < lockDefs.length; i++) {
    const ld = lockDefs[i];
    const sx = Math.sin(ld.ang);
    const sz = Math.cos(ld.ang); // +1 is +Z back, -1 is -Z front
    const rx = 0.092;
    const rz = 0.104;
    const rootX = sx * rx;
    const rootY = 0.185;
    const rootZ = sz * rz + 0.012;

    const lockPivot = new THREE.Group();
    lockPivot.position.set(rootX, rootY, rootZ);
    parts.head.add(lockPivot);
    if (ld.sway) {
      ctx.addSway(lockPivot, 'hair', i * 0.55);
    }

    const pts = [
      new THREE.Vector3(0, 0.015, 0),
      new THREE.Vector3(sx * 0.022, -ld.len * 0.34, sz * 0.025),
      new THREE.Vector3(sx * (0.018 + ld.flare * 0.6), -ld.len * 0.7, sz * (0.032 + ld.flare)),
      new THREE.Vector3(sx * (0.01 + ld.flare), -ld.len, sz * (0.02 + ld.flare * 1.1)),
    ];
    const lockGeo = createTaperedTubeGeometry(
      ctx,
      pts,
      12,
      8,
      (t) => ld.rad * (1.0 - t * 0.72),
      1.35,
      0.68
    );
    ctx.addMesh(lockPivot, lockGeo, mats.hairDark);
  }

  // Sculpted Tarnished Antique-Gold Celtic Spiral Circlet + Triskell brow crest!
  const circletGroup = new THREE.Group();
  circletGroup.position.set(0, 0.198, 0.008);
  circletGroup.rotation.set(-0.08, 0, 0);
  parts.head.add(circletGroup);

  ctx.addMesh(circletGroup, ctx.trackGeo(new THREE.TorusGeometry(0.104, 0.01, 8, 24)), mats.gold, {
    rot: [Math.PI * 0.5, 0, 0],
    scale: [0.96, 1.06, 1.0],
  });
  // Delicate Celtic side spiral filigree scrolls
  for (const side of [-1, 1] as const) {
    const scrollPts = [
      new THREE.Vector3(side * 0.022, 0.008, -0.106),
      new THREE.Vector3(side * 0.058, 0.02, -0.095),
      new THREE.Vector3(side * 0.085, 0.008, -0.068),
    ];
    ctx.addMesh(circletGroup, createTaperedTubeGeometry(ctx, scrollPts, 10, 6, (t) => 0.007 * (1 - t * 0.4)), mats.gold, {
      castShadow: false,
    });
  }
  // Central Celtic brow Triskell crest + glowing sea-mint gem
  ctx.addMesh(circletGroup, ctx.trackGeo(new THREE.TorusGeometry(0.02, 0.0055, 6, 14)), mats.gold, {
    pos: [0, 0.018, -0.112],
    castShadow: false,
  });
  ctx.addMesh(circletGroup, ctx.trackGeo(new THREE.OctahedronGeometry(0.013, 0)), mats.runeGlow, {
    pos: [0, 0.018, -0.115],
    castShadow: false,
  });

  // 2. WIDE DRAPED EMBROIDERED SHOULDER MANTLE + LOWERED COWL + LONG SPLIT TABARDS + SCROLL CASES!
  const mantlePts = [
    new THREE.Vector2(0.11, 0.06),
    new THREE.Vector2(0.18, 0.032),
    new THREE.Vector2(0.258, -0.04),
    new THREE.Vector2(0.295, -0.135),
    new THREE.Vector2(0.28, -0.165),
  ];
  const mantleGeo = createOutwardLathe(ctx, mantlePts, 24);
  mantleGeo.scale(1.06, 1.0, 0.86);
  // Add gentle vertical pleated cloth drapery waves around mantle hem
  const mPos = mantleGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < mPos.count; i++) {
    const x = mPos.getX(i);
    const y = mPos.getY(i);
    const z = mPos.getZ(i);
    const ang = Math.atan2(z, x);
    const hemW = THREE.MathUtils.clamp((0.06 - y) / 0.22, 0, 1);
    const pleat = Math.sin(ang * 8) * 0.012 * hemW;
    mPos.setXYZ(i, x + Math.cos(ang) * pleat, y, z + Math.sin(ang) * pleat);
  }
  mantleGeo.computeVertexNormals();
  ctx.addMesh(parts.chest, mantleGeo, mats.embroidery, { pos: [0, 0.24, 0.01], outlineScale: 1.024 });

  // Gold filigree shoulder-clasp brooch
  ctx.addMesh(parts.chest, ctx.trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.016, 12)), mats.gold, {
    pos: [0, 0.22, -0.165],
    rot: [Math.PI * 0.5, 0, 0],
  });

  // Long split embroidered scholar's front & back tabard panels (secondarySwayParts!)
  const frontTabGeo = createHangingClothOrPlateGeometry(ctx, 0.19, 0.23, 0.64, 0.016, false);
  const backTabGeo = createHangingClothOrPlateGeometry(ctx, 0.24, 0.3, 0.66, 0.018, false);

  const fTab = new THREE.Group();
  fTab.position.set(0, -0.01, -0.13);
  fTab.rotation.set(-0.06, 0, 0);
  parts.pelvis.add(fTab);
  ctx.addSway(fTab, 'tabard', 0.2);
  ctx.addMesh(fTab, frontTabGeo, mats.embroidery);

  const bTab = new THREE.Group();
  bTab.position.set(0, -0.01, 0.132);
  bTab.rotation.set(0.09, Math.PI, 0);
  parts.pelvis.add(bTab);
  ctx.addSway(bTab, 'tabard', 1.4);
  ctx.addMesh(bTab, backTabGeo, mats.embroidery);

  // Side surcoat skirts
  const sideSkirtGeo = createHangingClothOrPlateGeometry(ctx, 0.2, 0.24, 0.54, 0.015, false);
  for (const side of [-1, 1] as const) {
    const sh = new THREE.Group();
    sh.position.set(side * 0.155, -0.01, 0);
    sh.rotation.y = side * -Math.PI * 0.5;
    parts.pelvis.add(sh);
    const sp = new THREE.Group();
    sp.rotation.set(-0.08, 0, 0);
    sh.add(sp);
    ctx.addSway(sp, 'tabard', side === -1 ? 0.8 : 2.0);
    ctx.addMesh(sp, sideSkirtGeo, mats.surcoat);
  }

  // Belted leather parchment scroll-cases & wooden Breton flute on left hip!
  const gearHip = new THREE.Group();
  gearHip.position.set(-0.185, -0.04, 0.02);
  gearHip.rotation.set(0.32, 0.22, 0.18);
  parts.pelvis.add(gearHip);
  ctx.addMesh(gearHip, ctx.trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.26, 10)), mats.leatherDark);
  ctx.addMesh(gearHip, ctx.trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.028, 10)), mats.gold, { pos: [0, 0.125, 0] });
  ctx.addMesh(gearHip, ctx.trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.028, 10)), mats.gold, { pos: [0, -0.125, 0] });
  // Carved wooden flute tucked beside scroll case
  ctx.addMesh(gearHip, ctx.trackGeo(new THREE.CylinderGeometry(0.012, 0.015, 0.34, 8)), mats.harpWood, {
    pos: [-0.032, -0.02, -0.028],
    rot: [0.12, 0, 0.08],
  });

  // Elegant folded cuff on scholar boots
  const bCuffGeo = ctx.trackGeo(new THREE.CylinderGeometry(0.088, 0.078, 0.08, 14));
  for (const knee of [parts.leftKnee, parts.rightKnee]) {
    ctx.addMesh(knee, bCuffGeo, mats.embroidery, { pos: [0, -0.042, 0] });
  }

  // 3. SCULPTED MEDIEVAL BRETON CELTIC HARP (curved harmonic arch, soundbox, pillar & 9 golden strings!)
  const harp = new THREE.Group();
  harp.position.set(0.03, 0.14, 0.228); // Clear of cloak back!
  harp.rotation.set(0.06, 0, -0.26);
  parts.chest.add(harp);

  // Tapered beveled carved-wood soundbox (right spine of harp)
  const sbShape = new THREE.Shape();
  sbShape.moveTo(0.0, -0.27);
  sbShape.lineTo(0.085, -0.27);
  sbShape.lineTo(0.14, 0.24);
  sbShape.lineTo(0.082, 0.25);
  sbShape.closePath();
  const sbGeo = ctx.trackGeo(
    new THREE.ExtrudeGeometry(sbShape, { depth: 0.065, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.008, bevelSegments: 2 })
  );
  sbGeo.translate(0, 0, -0.0325);
  ctx.addMesh(harp, sbGeo, mats.harpWood, { outlineScale: 1.035 });

  // Carved acoustic soundhole rosettes in gold on soundbox
  for (const ry of [-0.12, 0.04]) {
    ctx.addMesh(harp, ctx.trackGeo(new THREE.TorusGeometry(0.02, 0.004, 6, 12)), mats.gold, {
      pos: [0.068 + ry * 0.1, ry, 0.042],
      castShadow: false,
    });
  }

  // Graceful arched Breton forepillar (bowed left pillar via tapered tube)
  const pillarPts = [
    new THREE.Vector3(0.015, -0.26, 0),
    new THREE.Vector3(-0.125, -0.14, 0),
    new THREE.Vector3(-0.175, 0.08, 0),
    new THREE.Vector3(-0.145, 0.29, 0),
  ];
  ctx.addMesh(harp, createTaperedTubeGeometry(ctx, pillarPts, 16, 9, (t) => 0.022 + Math.sin(t * Math.PI) * 0.006), mats.harpWood, {
    outlineScale: 1.04,
  });

  // Classic Celtic S-curved harmonic arch neck across top!
  const archPts = [
    new THREE.Vector3(-0.155, 0.295, 0),
    new THREE.Vector3(-0.07, 0.245, 0),
    new THREE.Vector3(0.02, 0.258, 0),
    new THREE.Vector3(0.115, 0.245, 0),
  ];
  ctx.addMesh(harp, createTaperedTubeGeometry(ctx, archPts, 16, 8, () => 0.024, 0.85, 1.25), mats.gold);

  // Carved base knee block
  ctx.addMesh(harp, ctx.trackGeo(new THREE.BoxGeometry(0.12, 0.055, 0.068)), mats.gold, { pos: [0.035, -0.27, 0] });

  // 9 taut gleaming golden Celtic harp strings spanning soundbox to harmonic arch!
  const stringGeo = ctx.trackGeo(new THREE.CylinderGeometry(0.0032, 0.0032, 1.0, 5));
  const archCurve = new THREE.CatmullRomCurve3(archPts);
  const topPt = new THREE.Vector3();
  for (let s = 0; s < 9; s++) {
    const f = (s + 0.7) / 9.8;
    archCurve.getPointAt(f, topPt);
    const botX = THREE.MathUtils.lerp(-0.005, 0.095, f);
    const botY = THREE.MathUtils.lerp(-0.23, 0.14, f);
    const len = Math.hypot(topPt.x - botX, topPt.y - botY);
    const midX = (topPt.x + botX) * 0.5;
    const midY = (topPt.y + botY) * 0.5;
    const tilt = Math.atan2(botX - topPt.x, topPt.y - botY);
    ctx.addMesh(harp, stringGeo, mats.gold, {
      pos: [midX, midY, 0],
      rot: [0, 0, tilt],
      scale: [1, Math.max(0.08, len), 1],
      castShadow: false,
    });
  }

  // 4. GNARLED TWISTING ASH WOOD STAFF + GLOWING CELTIC TRISKELL RING + 2 FLUTTERING RIBBONS!
  const staff = new THREE.Group();
  // Tilted upward (+0.88 rad from -Z toward +Y) so it stands nobly as a walking staff in idle & sweeps cleanly on cast!
  staff.rotation.set(0.88, 0, 0);
  parts.weaponInHand.add(staff);

  // Twisting organic ash wood shaft (extending along -Z inside staff group -> points forward-up!)
  const staffPts = [
    new THREE.Vector3(0, 0, 0.45),
    new THREE.Vector3(0.008, -0.005, 0.0),
    new THREE.Vector3(-0.012, 0.008, -0.45),
    new THREE.Vector3(0.015, -0.01, -0.88),
    new THREE.Vector3(0.0, 0.0, -1.16),
  ];
  ctx.addMesh(staff, createTaperedTubeGeometry(ctx, staffPts, 24, 9, (t) => 0.025 - t * 0.005), mats.oakWood, {
    outlineScale: 1.035,
  });

  // Leather grip & forged ferrule butt
  ctx.addMesh(staff, ctx.trackGeo(new THREE.CylinderGeometry(0.027, 0.027, 0.25, 10)), mats.leatherDark, {
    pos: [0.005, -0.003, 0.0],
    rot: [Math.PI * 0.5, 0, 0],
  });
  ctx.addMesh(staff, ctx.trackGeo(new THREE.ConeGeometry(0.025, 0.12, 7)), mats.silver, {
    pos: [0, 0, 0.5],
    rot: [Math.PI * 0.5, 0, 0],
  });

  // Forked gnarled cradle prongs holding the glowing golden-silver Celtic Triskell ring
  for (const side of [-1, 1] as const) {
    const prongPts = [
      new THREE.Vector3(0, 0, -1.14),
      new THREE.Vector3(side * 0.095, 0, -1.24),
      new THREE.Vector3(side * 0.135, 0, -1.39),
      new THREE.Vector3(side * 0.065, 0, -1.5),
    ];
    ctx.addMesh(staff, createTaperedTubeGeometry(ctx, prongPts, 12, 7, (t) => 0.018 * (1 - t * 0.58)), mats.oakWood);
  }

  // Sculpted glowing golden-silver Celtic Triskell ring crown!
  const crown = new THREE.Group();
  crown.position.set(0, 0, -1.37);
  staff.add(crown);
  ctx.addMesh(crown, ctx.trackGeo(new THREE.TorusGeometry(0.125, 0.016, 8, 22)), mats.gold, {
    rot: [Math.PI * 0.5, 0, 0],
  });
  // Three interlaced Triskell spiral arms inside the golden ring
  for (let arm = 0; arm < 3; arm++) {
    const a0 = (arm * Math.PI * 2) / 3;
    const armPts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(Math.cos(a0) * 0.048, 0, Math.sin(a0) * 0.048),
      new THREE.Vector3(Math.cos(a0 + 0.55) * 0.09, 0, Math.sin(a0 + 0.55) * 0.09),
      new THREE.Vector3(Math.cos(a0 + 1.15) * 0.068, 0, Math.sin(a0 + 1.15) * 0.068),
    ];
    ctx.addMesh(crown, createTaperedTubeGeometry(ctx, armPts, 10, 6, () => 0.009), mats.silver, { castShadow: false });
  }
  ctx.addMesh(crown, ctx.trackGeo(new THREE.OctahedronGeometry(0.044, 0)), mats.runeGlow, { castShadow: false });

  // Two fluttering embroidered linen ribbons below staff crown (in secondarySwayParts!)
  const ribbonGeo1 = createHangingClothOrPlateGeometry(ctx, 0.036, 0.022, 0.36, 0.006, true);
  const ribbonGeo2 = createHangingClothOrPlateGeometry(ctx, 0.028, 0.018, 0.28, 0.006, true);
  for (let r = 0; r < 2; r++) {
    const rp = new THREE.Group();
    rp.position.set(r === 0 ? 0.038 : -0.036, -0.015, -1.12);
    // Align ribbon downward (-Y) in world space by counter-tilting staff's +0.88 rad
    rp.rotation.set(-0.88, 0, r === 0 ? -0.22 : 0.24);
    staff.add(rp);
    ctx.addSway(rp, 'ribbon', r * 1.8);
    ctx.addMesh(rp, r === 0 ? ribbonGeo1 : ribbonGeo2, r === 0 ? mats.embroidery : mats.gold, { castShadow: false });
  }
}

function buildOmbrierYeunDetails(
  ctx: RigBuilderContext,
  parts: {
    pelvis: THREE.Group;
    chest: THREE.Group;
    head: THREE.Group;
    leftElbow: THREE.Group;
    weaponInHand: THREE.Group;
  },
  mats: {
    peatCloth: THREE.Material;
    peatDark: THREE.Material;
    hoodVoid: THREE.Material;
    antler: THREE.Material;
    rootWood: THREE.Material;
    briar: THREE.Material;
    bone: THREE.Material;
    rope: THREE.Material;
    forgedSteel: THREE.Material;
    emeraldGlow: THREE.Material;
  }
): void {
  // 1. SCULPTED DEEP SHADOW COWL & BRANCHING 6-TINE DARK STAG ANTLERS + HAWTHORN TWIGS!
  // Deep shadow face void nestled inside cowl
  ctx.addMesh(parts.head, ctx.trackGeo(new THREE.SphereGeometry(0.088, 14, 12)), mats.hoodVoid, {
    pos: [0, 0.125, -0.028],
    scale: [0.9, 1.08, 0.92],
    castShadow: false,
  });

  // Two faint eerie spectral sea-green/ghostly eyes peering from inside shadow cowl!
  const ghostEyeGeo = ctx.trackGeo(new THREE.SphereGeometry(0.012, 8, 8));
  for (const side of [-1, 1] as const) {
    ctx.addMesh(parts.head, ghostEyeGeo, mats.emeraldGlow, {
      pos: [side * 0.032, 0.138, -0.102],
      scale: [1.3, 0.65, 0.5],
      castShadow: false,
    });
  }

  // Richly folded layered medieval peat-cloth hood (sculpted asymmetric LatheGeometry + rolled brow folds!)
  const cowlPts = [
    new THREE.Vector2(0.145, -0.015),
    new THREE.Vector2(0.142, 0.045),
    new THREE.Vector2(0.14, 0.125),
    new THREE.Vector2(0.134, 0.2),
    new THREE.Vector2(0.106, 0.265),
    new THREE.Vector2(0.056, 0.305),
    new THREE.Vector2(0.008, 0.322),
  ];
  const cowlGeo = ctx.trackGeo(new THREE.LatheGeometry(cowlPts, 24));
  const cPos = cowlGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cPos.count; i++) {
    let x = cPos.getX(i);
    let y = cPos.getY(i);
    let z = cPos.getZ(i);
    const ang = Math.atan2(x, -z); // 0 = front (-Z)
    const frontOpen = Math.exp(-Math.pow(ang / 0.68, 2));
    const midFace = Math.exp(-Math.pow((y - 0.13) / 0.085, 2));
    // Carve arched medieval hood face opening on -Z while pulling overhanging brow beak forward!
    if (z < 0) {
      const browOverhang = Math.exp(-Math.pow((y - 0.225) / 0.045, 2)) * frontOpen;
      z -= browOverhang * 0.055;
      // Push side hood cheeks gracefully outward & hollow inner face window
      z += frontOpen * midFace * 0.068;
      x *= 1.0 + frontOpen * midFace * 0.14;
    } else {
      // Pull rear cowl crown into organic drooping medieval point
      const topBias = THREE.MathUtils.clamp((y - 0.14) / 0.18, 0, 1);
      z = z * 1.18 + topBias * 0.075;
      y -= topBias * 0.025;
    }
    // Natural vertical cloth fold creases
    const fold = Math.sin(ang * 7 + y * 9) * 0.009;
    cPos.setXYZ(i, x + Math.sin(ang) * fold, y, z + Math.cos(ang) * fold);
  }
  cowlGeo.computeVertexNormals();
  ctx.addMesh(parts.head, cowlGeo, mats.peatCloth, { pos: [0, 0, 0.015], outlineScale: 1.028 });

  // Sculpted draped hood lip & cheek cloth folds framing face cavity
  const lipPts = [
    new THREE.Vector3(-0.085, 0.025, -0.095),
    new THREE.Vector3(-0.105, 0.125, -0.105),
    new THREE.Vector3(-0.065, 0.22, -0.125),
    new THREE.Vector3(0.0, 0.242, -0.145),
    new THREE.Vector3(0.065, 0.22, -0.125),
    new THREE.Vector3(0.105, 0.125, -0.105),
    new THREE.Vector3(0.085, 0.025, -0.095),
  ];
  ctx.addMesh(parts.head, createTaperedTubeGeometry(ctx, lipPts, 20, 8, () => 0.018), mats.peatDark);

  // Draped pointed rear cowl tail
  const cowlTailPts = [
    new THREE.Vector3(0, 0.22, 0.135),
    new THREE.Vector3(0.01, 0.145, 0.215),
    new THREE.Vector3(-0.008, 0.045, 0.24),
  ];
  ctx.addMesh(parts.head, createTaperedTubeGeometry(ctx, cowlTailPts, 10, 8, (t) => 0.056 * (1 - t * 0.85)), mats.peatCloth);

  // Woven dried hawthorn twig crown entwining hood brow & antler bases
  for (let w = 0; w < 2; w++) {
    const twigPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      twigPts.push(
        new THREE.Vector3(
          Math.cos(a) * (0.124 + Math.sin(a * 3 + w) * 0.008),
          0.218 + w * 0.015 + Math.cos(a * 4 + w) * 0.01,
          Math.sin(a) * 0.138 + 0.012
        )
      );
    }
    ctx.addMesh(parts.head, createTaperedTubeGeometry(ctx, twigPts, 22, 6, () => 0.011), mats.rootWood);
  }

  // ORGANIC MULTI-TINED BRANCHING DARK STAG ANTLERS (6 curving tapered TubeGeometry branches!)
  for (const side of [-1, 1] as const) {
    // Branch 1 & 2: Sweeping main curved antler beams rising gracefully out & up
    const mainBeamPts = [
      new THREE.Vector3(side * 0.078, 0.23, 0.012),
      new THREE.Vector3(side * 0.165, 0.32, 0.028),
      new THREE.Vector3(side * 0.255, 0.45, -0.012),
      new THREE.Vector3(side * 0.275, 0.6, -0.052),
      new THREE.Vector3(side * 0.215, 0.71, -0.072),
    ];
    ctx.addMesh(
      parts.head,
      createTaperedTubeGeometry(ctx, mainBeamPts, 18, 8, (t) => 0.022 * (1 - t * 0.78)),
      mats.antler,
      { outlineScale: 1.04 }
    );

    // Branch 3 & 4: Forward-curving brow tines
    const browTinePts = [
      new THREE.Vector3(side * 0.145, 0.305, 0.024),
      new THREE.Vector3(side * 0.155, 0.365, -0.075),
      new THREE.Vector3(side * 0.125, 0.435, -0.145),
    ];
    ctx.addMesh(
      parts.head,
      createTaperedTubeGeometry(ctx, browTinePts, 10, 7, (t) => 0.014 * (1 - t * 0.8)),
      mats.antler
    );

    // Branch 5 & 6: Upper outer royal crown fork tines
    const royalTinePts = [
      new THREE.Vector3(side * 0.245, 0.44, -0.008),
      new THREE.Vector3(side * 0.345, 0.525, 0.032),
      new THREE.Vector3(side * 0.39, 0.635, 0.018),
    ];
    ctx.addMesh(
      parts.head,
      createTaperedTubeGeometry(ctx, royalTinePts, 10, 7, (t) => 0.013 * (1 - t * 0.82)),
      mats.antler
    );
  }

  // 2. GNARLED ROOT-WOOD SHOULDER MANTLE + LAYERED TATTERED PEAT COLLAR!
  const rootCollarPts = [
    new THREE.Vector2(0.115, 0.055),
    new THREE.Vector2(0.205, 0.02),
    new THREE.Vector2(0.275, -0.05),
    new THREE.Vector2(0.26, -0.15),
  ];
  const rootMantleGeo = createOutwardLathe(ctx, rootCollarPts, 18);
  rootMantleGeo.scale(1.04, 1.0, 0.86);
  rootMantleGeo.computeVertexNormals();
  ctx.addMesh(parts.chest, rootMantleGeo, mats.peatDark, { pos: [0, 0.245, 0.01] });

  // Intertwining gnarled dark bog-oak root tendrils gripping over BOTH shoulders!
  for (const side of [-1, 1] as const) {
    for (let r = 0; r < 3; r++) {
      const ro = r * 0.032;
      const rootPts = [
        new THREE.Vector3(side * 0.09, 0.285 - ro * 0.5, 0.08 - ro),
        new THREE.Vector3(side * 0.22, 0.27 - ro * 0.4, 0.02 - ro * 0.5),
        new THREE.Vector3(side * 0.265, 0.19 - ro, -0.03 + ro * 0.6),
        new THREE.Vector3(side * 0.21, 0.11 - ro, -0.095 + ro),
      ];
      ctx.addMesh(
        parts.chest,
        createTaperedTubeGeometry(ctx, rootPts, 14, 7, (t) => (0.019 - r * 0.003) * (1 - t * 0.55)),
        mats.rootWood
      );
    }
  }

  // 3. 6 HANGING ARTICULATED RAGGED SHROUD STRIPS + BONE & DRIED-HERB FETISH CHARMS!
  const ragGeo = createHangingClothOrPlateGeometry(ctx, 0.135, 0.155, 0.64, 0.013, true);
  const ragAngles = [0, 1.05, 2.1, 3.14, -2.1, -1.05];
  for (let i = 0; i < ragAngles.length; i++) {
    const a = ragAngles[i];
    const h = new THREE.Group();
    h.position.set(Math.sin(a) * 0.155, -0.01, -Math.cos(a) * 0.128);
    h.rotation.y = -a;
    parts.pelvis.add(h);
    const sp = new THREE.Group();
    sp.rotation.set(-0.08, 0, 0);
    h.add(sp);
    ctx.addSway(sp, 'rag', i * 0.9);
    ctx.addMesh(sp, ragGeo, i % 2 === 0 ? mats.peatCloth : mats.peatDark);
  }

  // Hanging bone & dried-herb fetish bundle on left hip
  const fetish = new THREE.Group();
  fetish.position.set(-0.188, -0.03, -0.025);
  parts.pelvis.add(fetish);
  ctx.addMesh(fetish, ctx.trackGeo(new THREE.CylinderGeometry(0.028, 0.036, 0.11, 8)), mats.peatDark);
  for (let b = 0; b < 3; b++) {
    const bPts = [
      new THREE.Vector3((b - 1) * 0.024, -0.04, (b % 2) * 0.022),
      new THREE.Vector3((b - 1) * 0.038, -0.17 - b * 0.018, (b % 2) * 0.032),
    ];
    ctx.addMesh(fetish, createTaperedTubeGeometry(ctx, bPts, 6, 6, (t) => 0.009 + Math.abs(t - 0.5) * 0.008), mats.bone);
  }
  ctx.addMesh(fetish, ctx.trackGeo(new THREE.OctahedronGeometry(0.024, 0)), mats.emeraldGlow, {
    pos: [-0.015, -0.095, -0.035],
    castShadow: false,
  });

  // 4. TWISTED DARK THORNY LIVE BRIAR VINES SPIRALING DOWN LEFT FOREARM & HAND!
  const briarPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const f = i / 24;
    const ang = f * Math.PI * 6.0;
    const rad = 0.058 - f * 0.015;
    briarPts.push(new THREE.Vector3(Math.cos(ang) * rad, -0.01 - f * 0.29, Math.sin(ang) * rad));
  }
  ctx.addMesh(
    parts.leftElbow,
    createTaperedTubeGeometry(ctx, briarPts, 28, 6, (t) => 0.0095 * (1 - t * 0.38)),
    mats.briar
  );
  // Thorns sprouting along briar vine
  const thornGeo = ctx.trackGeo(new THREE.ConeGeometry(0.006, 0.028, 4));
  for (let i = 3; i < 22; i += 3) {
    const p = briarPts[i];
    ctx.addMesh(parts.leftElbow, thornGeo, mats.rootWood, {
      pos: [p.x * 1.15, p.y, p.z * 1.15],
      rot: [0.5, i * 1.1, 0.8],
      castShadow: false,
    });
  }

  // 5. FORGED CRESCENT IRON RITUAL DRUID SICKLE wrapped in rune-carved bone (extends cleanly along -Z!)
  const sickle = new THREE.Group();
  parts.weaponInHand.add(sickle);

  // Curved carved bone-and-root haft extending forward along -Z
  const haftPts = [
    new THREE.Vector3(0, 0.01, 0.16),
    new THREE.Vector3(0, 0, 0.0),
    new THREE.Vector3(0, -0.012, -0.26),
    new THREE.Vector3(0, 0.008, -0.44),
  ];
  ctx.addMesh(sickle, createTaperedTubeGeometry(ctx, haftPts, 14, 8, () => 0.022), mats.rootWood);

  // Rune-carved bone grip bands & sinew bindings
  for (const bz of [-0.04, 0.05, -0.34]) {
    ctx.addMesh(sickle, ctx.trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.048, 8)), mats.bone, {
      pos: [0, 0, bz],
      rot: [Math.PI * 0.5, 0, 0],
    });
  }
  ctx.addMesh(sickle, ctx.trackGeo(new THREE.TorusGeometry(0.032, 0.009, 6, 12)), mats.bone, {
    pos: [0, 0.01, 0.18],
  });
  ctx.addMesh(sickle, ctx.trackGeo(new THREE.TorusGeometry(0.028, 0.009, 6, 10)), mats.rope, {
    pos: [0, 0.006, -0.42],
  });

  // Sculpted beveled crescent iron druid sickle blade (base tang starts at (0,0), welded into haft socket!)
  // Crescent arc centered at (cx=0.18, cy=-0.15) with R=0.234; t=0 at (0,0), sweeping forward (+px -> -Z) & hooking down!
  const bladeShape = new THREE.Shape();
  const cx = 0.18;
  const cy = -0.15;
  const aStart = Math.atan2(-cy, -cx); // ~+2.447 rad, places outer start right at (0, 0)
  const aEnd = -1.18;
  const outerSegs = 18;
  for (let i = 0; i <= outerSegs; i++) {
    const t = i / outerSegs;
    const a = THREE.MathUtils.lerp(aStart, aEnd, t);
    const r = 0.234 + Math.sin(t * Math.PI) * 0.028 - t * 0.015;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) bladeShape.moveTo(px, py);
    else bladeShape.lineTo(px, py);
  }
  // Tapered razor tip -> inner concave cutting edge returning smoothly into haft collar
  for (let i = outerSegs; i >= 0; i--) {
    const t = i / outerSegs;
    const a = THREE.MathUtils.lerp(aStart, aEnd, t);
    const width = 0.056 * (1 - Math.pow(t, 1.85) * 0.92);
    const r = 0.234 + Math.sin(t * Math.PI) * 0.028 - t * 0.015 - width;
    bladeShape.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  bladeShape.closePath();

  const sickleBladeGeo = ctx.trackGeo(
    new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.003,
      bevelSegments: 2,
    })
  );
  sickleBladeGeo.translate(0, 0, -0.006);
  // Rotate +X -> -Z so crescent sweeps forward (-Z) and hooks down (-Y)!
  sickleBladeGeo.rotateY(Math.PI * 0.5);
  ctx.addMesh(sickle, sickleBladeGeo, mats.forgedSteel, {
    pos: [0, 0.008, -0.43],
    outlineScale: 1.04,
  });

  // Glowing spectral emerald inner cutting edge welded along the exact concave crescent curve!
  const edgePts: THREE.Vector3[] = [];
  for (let i = 1; i <= 16; i++) {
    const t = i / 16;
    const a = THREE.MathUtils.lerp(aStart, aEnd, t);
    const width = 0.056 * (1 - Math.pow(t, 1.85) * 0.92);
    const r = 0.234 + Math.sin(t * Math.PI) * 0.028 - t * 0.015 - width;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    edgePts.push(new THREE.Vector3(0, py, -px));
  }
  ctx.addMesh(sickle, createTaperedTubeGeometry(ctx, edgePts, 18, 6, (t) => 0.0085 * (1 - t * 0.45)), mats.emeraldGlow, {
    pos: [0, 0.008, -0.43],
    castShadow: false,
  });
}

// ============================================================================
// PUBLIC HERO RIG FACTORY — `buildHeroRig(classId: ClassId): HeroRigHandles`
// ============================================================================
export function buildHeroRig(classId: ClassId): HeroRigHandles {
  const ctx = createRigContext();

  const isGarde = classId === 'garde-menhir';
  const isPasseur = classId === 'passeur-ecume';
  const isBarde = classId === 'barde-tisseur';
  const isOmbrier = classId === 'ombrier-yeun';

  // Class-specific realistic 7.5-head proportions (feet flush at y = 0!)
  const torsoStyle: 'broad' | 'athletic' | 'regal' | 'lean' = isGarde
    ? 'broad'
    : isPasseur
    ? 'athletic'
    : isBarde
    ? 'regal'
    : 'lean';
  const shoulderHalfW = isGarde ? 0.255 : isPasseur ? 0.232 : isBarde ? 0.218 : 0.216;
  const limbBulky = isGarde ? 1.12 : isPasseur ? 1.0 : isBarde ? 0.94 : 0.91;

  // Build rich hand-inked 512px character materials using characterTextures.ts!
  const skinMat = ctx.trackMat(
    getCharMaterial('weatheredSkin', '#b89278', {
      rimColor: '#916d56',
      rimStrength: 0.08,
    })
  );
  const hairWarriorMat = ctx.trackMat(
    getCharMaterial('shavedHairBraids', '#9e8266', {
      repeat: [1, 2],
      rimColor: '#7d664f',
      rimStrength: 0.08,
    })
  );
  const hairDarkMat = ctx.trackMat(
    getCharMaterial('darkSkaldHair', '#464a54', {
      repeat: [1, 2],
      rimColor: '#8d9ba8',
      rimStrength: 0.24,
    })
  );
  const wolfFurMat = ctx.trackMat(
    getCharMaterial('wolfFur', '#b4ada2', {
      repeat: [2, 2],
      rimColor: '#8d8b84',
      rimStrength: 0.16,
    }),
    true
  );
  const brigandineMat = ctx.trackMat(
    getCharMaterial('brigandineLeather', '#947862', {
      repeat: [2, 2],
      rimColor: '#786b60',
      rimStrength: 0.14,
    }),
    true
  );
  const oilskinMat = ctx.trackMat(
    getCharMaterial('maritimeOilskin', '#54707e', {
      repeat: [2, 2],
      rimColor: '#8aa8b6',
      rimStrength: 0.26,
      doubleSide: true,
    }),
    true
  );
  const oilskinTrimMat = ctx.trackMat(
    getCharMaterial('maritimeOilskin', '#3b505c', {
      repeat: [2, 2],
      rimColor: '#7e9ba8',
      rimStrength: 0.24,
      doubleSide: true,
    }),
    true
  );
  const seaScarfMat = ctx.trackMat(
    getCharMaterial('maritimeOilskin', '#879396', {
      repeat: [2, 2],
      rimColor: '#b4c2c4',
      rimStrength: 0.2,
      doubleSide: true,
    })
  );
  const skaldSurcoatMat = ctx.trackMat(
    getCharMaterial('skaldEmbroidery', '#c6b4c8', {
      repeat: [1, 1],
      rimColor: '#b99b7c',
      rimStrength: 0.25,
      doubleSide: true,
    }),
    true
  );
  const skaldEmbroMat = ctx.trackMat(
    getCharMaterial('skaldEmbroidery', '#e8d8ec', {
      repeat: [1, 1],
      rimColor: '#d9b566',
      rimStrength: 0.3,
      doubleSide: true,
    }),
    true
  );
  const peatClothMat = ctx.trackMat(
    getCharMaterial('marshPeatCloth', '#9fb098', {
      repeat: [2, 2],
      rimColor: '#6da890',
      rimStrength: 0.32,
      doubleSide: true,
    }),
    true
  );
  const peatDarkMat = ctx.trackMat(
    getCharMaterial('marshPeatCloth', '#6c7c68', {
      repeat: [2, 2],
      rimColor: '#5c967e',
      rimStrength: 0.28,
      doubleSide: true,
    }),
    true
  );
  const leatherDarkMat = ctx.trackMat(
    getCharMaterial('brigandineLeather', '#644f41', {
      repeat: [2, 2],
      rimColor: '#757c80',
      rimStrength: 0.16,
    }),
    true
  );
  const leatherMidMat = ctx.trackMat(
    getCharMaterial('brigandineLeather', '#967860', {
      repeat: [2, 2],
      rimColor: '#8c8072',
      rimStrength: 0.16,
    }),
    true
  );
  const breechesMat = ctx.trackMat(
    getCharMaterial('maritimeOilskin', isGarde ? '#595248' : isBarde ? '#4c4252' : isOmbrier ? '#465246' : '#434d54', {
      repeat: [2, 2],
      rimColor: '#758288',
      rimStrength: 0.16,
    })
  );
  const sleeveMat = ctx.trackMat(
    getCharMaterial(
      isPasseur ? 'maritimeOilskin' : isBarde ? 'skaldEmbroidery' : isOmbrier ? 'marshPeatCloth' : 'brigandineLeather',
      isGarde ? '#826c58' : isPasseur ? '#627985' : isBarde ? '#b6a0ba' : '#859680',
      { repeat: [2, 2], rimColor: '#7c888c', rimStrength: 0.14 }
    ),
    true
  );
  const pauldronSteelMat = ctx.trackMat(
    getCharMaterial('forgedRunicSteel', '#6a767e', {
      repeat: [2, 2],
      rimColor: '#92a6b0',
      rimStrength: 0.22,
      rimPower: 2.8,
    }),
    true
  );
  const runicSteelMat = ctx.trackMat(
    getCharMaterial('forgedRunicSteel', '#96a4ac', {
      repeat: [1, 1],
      useEmissiveMap: true,
      emissive: '#5ef5e8',
      emissiveIntensity: 1.45,
      rimColor: '#b0f0ea',
      rimStrength: 0.4,
    })
  );
  const bladeSteelMat = ctx.trackMat(
    createBdToonMaterial('#91a0a8', {
      hatch: false,
      rimColor: '#d4e6ec',
      rimStrength: 0.45,
      rimPower: 2.4,
    })
  );
  const oakWoodMat = ctx.trackMat(
    getCharMaterial('carvedOakWood', '#a08468', {
      repeat: [1, 2],
      rimColor: '#968776',
      rimStrength: 0.18,
    })
  );
  const harpWoodMat = ctx.trackMat(
    getCharMaterial('carvedOakWood', '#c49668', {
      repeat: [1, 2],
      rimColor: '#cfa77c',
      rimStrength: 0.22,
    })
  );
  const goldMat = ctx.trackMat(
    createBdToonMaterial('#d9b052', {
      emissive: '#593e12',
      emissiveIntensity: 0.34,
      rimColor: '#fae09e',
      rimStrength: 0.34,
    })
  );
  const silverMat = ctx.trackMat(
    createBdToonMaterial('#c2ced4', {
      rimColor: '#eaf6fa',
      rimStrength: 0.4,
    })
  );
  const brassMat = ctx.trackMat(
    createBdToonMaterial('#b89146', {
      emissive: '#3d2c0e',
      emissiveIntensity: 0.22,
      rimColor: '#e8c67c',
      rimStrength: 0.28,
    })
  );
  const ropeMat = ctx.trackMat(
    getCharMaterial('carvedOakWood', '#c2b08c', {
      repeat: [2, 2],
      rimColor: '#c9bc9d',
      rimStrength: 0.16,
    })
  );
  const boneMat = ctx.trackMat(
    createBdToonMaterial('#cec5ae', {
      hatch: false,
      rimColor: '#ebe4d2',
      rimStrength: 0.2,
    })
  );
  const antlerMat = ctx.trackMat(
    getCharMaterial('carvedOakWood', '#746c5e', {
      repeat: [1, 2],
      rimColor: '#a2b0a0',
      rimStrength: 0.3,
    })
  );
  const briarMat = ctx.trackMat(
    getCharMaterial('carvedOakWood', '#3f5a46', {
      emissive: '#2a8564',
      emissiveIntensity: 0.45,
      rimColor: '#66e0b0',
      rimStrength: 0.32,
    })
  );
  const hoodVoidMat = ctx.trackMat(createBdToonMaterial('#070a0b', { hatch: false, rimStrength: 0 }));
  const magicHex = isOmbrier ? '#5ef7be' : isBarde ? '#a9f5d8' : '#5ef5e8';
  const runeGlowMat = ctx.trackMat(
    createBdToonMaterial(magicHex, {
      emissive: magicHex,
      emissiveIntensity: 1.5,
      rimColor: '#ffffff',
      rimStrength: 0.25,
    })
  );

  // Class torso & cloak primary materials
  const primaryTorsoMat = isGarde
    ? brigandineMat
    : isPasseur
    ? oilskinMat
    : isBarde
    ? skaldSurcoatMat
    : peatClothMat;
  const cloakMat = ctx.trackMat(
    isGarde
      ? getCharMaterial('maritimeOilskin', '#5a6056', {
          repeat: [2, 2],
          doubleSide: true,
          rimColor: '#98a69c',
          rimStrength: 0.26,
        })
      : isPasseur
      ? getCharMaterial('maritimeOilskin', '#415a68', {
          repeat: [2, 2],
          doubleSide: true,
          rimColor: '#88a8b6',
          rimStrength: 0.28,
        })
      : isBarde
      ? getCharMaterial('skaldEmbroidery', '#c6acc8', {
          repeat: [1, 1],
          doubleSide: true,
          rimColor: '#cfa866',
          rimStrength: 0.28,
        })
      : getCharMaterial('marshPeatCloth', '#83997f', {
          repeat: [2, 2],
          doubleSide: true,
          rimColor: '#60b896',
          rimStrength: 0.32,
        }),
    true
  );

  // ============================================================================
  // BUILD FULL 18-JOINT ANATOMICAL SKELETON HIERARCHY
  // ============================================================================
  const root = new THREE.Group();
  root.name = `hero_${classId}`;

  const pelvis = new THREE.Group();
  pelvis.name = 'pelvis';
  pelvis.position.set(0, 0.96, 0);
  root.add(pelvis);

  const spine = new THREE.Group();
  spine.name = 'spine';
  spine.position.set(0, 0.06, 0);
  pelvis.add(spine);

  const chest = new THREE.Group();
  chest.name = 'chest';
  chest.position.set(0, 0.22, 0);
  spine.add(chest);

  const neck = new THREE.Group();
  neck.name = 'neck';
  neck.position.set(0, 0.3, -0.005);
  chest.add(neck);

  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.08, 0);
  neck.add(head);

  const leftShoulder = new THREE.Group();
  leftShoulder.name = 'leftShoulder';
  leftShoulder.position.set(-shoulderHalfW, 0.24, 0);
  chest.add(leftShoulder);

  const leftElbow = new THREE.Group();
  leftElbow.name = 'leftElbow';
  leftElbow.position.set(0, -0.28, 0);
  leftShoulder.add(leftElbow);

  const leftHand = new THREE.Group();
  leftHand.name = 'leftHand';
  leftHand.position.set(0, -0.25, 0);
  leftElbow.add(leftHand);

  const rightShoulder = new THREE.Group();
  rightShoulder.name = 'rightShoulder';
  rightShoulder.position.set(shoulderHalfW, 0.24, 0);
  chest.add(rightShoulder);

  const rightElbow = new THREE.Group();
  rightElbow.name = 'rightElbow';
  rightElbow.position.set(0, -0.28, 0);
  rightShoulder.add(rightElbow);

  const rightHand = new THREE.Group();
  rightHand.name = 'rightHand';
  rightHand.position.set(0, -0.25, 0);
  rightElbow.add(rightHand);

  const weaponInHand = new THREE.Group();
  weaponInHand.name = 'weaponInHand';
  weaponInHand.position.set(0, -0.045, -0.018);
  rightHand.add(weaponInHand);

  const leftHip = new THREE.Group();
  leftHip.name = 'leftHip';
  leftHip.position.set(-0.11, -0.02, 0);
  pelvis.add(leftHip);

  const leftKnee = new THREE.Group();
  leftKnee.name = 'leftKnee';
  leftKnee.position.set(0, -0.45, 0);
  leftHip.add(leftKnee);

  const leftAnkle = new THREE.Group();
  leftAnkle.name = 'leftAnkle';
  leftAnkle.position.set(0, -0.4, 0);
  leftKnee.add(leftAnkle);

  const rightHip = new THREE.Group();
  rightHip.name = 'rightHip';
  rightHip.position.set(0.11, -0.02, 0);
  pelvis.add(rightHip);

  const rightKnee = new THREE.Group();
  rightKnee.name = 'rightKnee';
  rightKnee.position.set(0, -0.45, 0);
  rightHip.add(rightKnee);

  const rightAnkle = new THREE.Group();
  rightAnkle.name = 'rightAnkle';
  rightAnkle.position.set(0, -0.4, 0);
  rightKnee.add(rightAnkle);

  // ============================================================================
  // ATTACH SCULPTED ANATOMICAL BODY MESHES
  // ============================================================================
  const { pelvisGeo, lumbarGeo, chestGeo } = createSculptedTorsoParts(ctx, torsoStyle, -1);
  ctx.addMesh(pelvis, pelvisGeo, breechesMat);
  ctx.addMesh(spine, lumbarGeo, primaryTorsoMat, { outlineScale: 1.022 });
  ctx.addMesh(chest, chestGeo, primaryTorsoMat, { outlineScale: 1.024 });

  // Sculpted neck column (hidden inside shadow hood for Ombrier)
  if (!isOmbrier) {
    const neckPts = [
      new THREE.Vector2(0.068, -0.015),
      new THREE.Vector2(0.056, 0.035),
      new THREE.Vector2(0.054, 0.095),
    ];
    ctx.addMesh(neck, ctx.trackGeo(new THREE.LatheGeometry(neckPts, 14)), skinMat);
  }

  // Waist leather belt & buckle (Passeur gets coiled hemp rope waist-sash instead!)
  if (!isPasseur) {
    const beltGeo = ctx.trackGeo(new THREE.CylinderGeometry(0.172, 0.178, 0.082, 18));
    beltGeo.scale(isGarde ? 1.08 : 0.96, 1, isGarde ? 0.84 : 0.78);
    ctx.addMesh(pelvis, beltGeo, isOmbrier ? ropeMat : leatherDarkMat, { pos: [0, 0.042, 0] });
    ctx.addMesh(pelvis, ctx.trackGeo(new THREE.BoxGeometry(0.072, 0.066, 0.028)), isBarde ? goldMat : pauldronSteelMat, {
      pos: [0, 0.042, isGarde ? -0.152 : -0.138],
    });
  }

  // Sculpted anatomical limbs (arms, vambraces, gauntleted hands, thighs, cuffed boots, sculpted feet!)
  const limbs = createSculptedLimbGeometries(ctx, limbBulky, -1);
  const vambraceMat = isGarde ? brigandineMat : isPasseur ? leatherDarkMat : isBarde ? leatherMidMat : peatDarkMat;
  const gloveMat = isBarde ? leatherMidMat : leatherDarkMat;

  for (const [sh, el, hd] of [
    [leftShoulder, leftElbow, leftHand],
    [rightShoulder, rightElbow, rightHand],
  ] as const) {
    ctx.addMesh(sh, limbs.upperArmGeo, sleeveMat, { outlineScale: 1.025 });
    ctx.addMesh(el, limbs.forearmGeo, vambraceMat, { outlineScale: 1.025 });
    ctx.addMesh(hd, limbs.handGeo, gloveMat);
  }

  for (const [hp, kn, an] of [
    [leftHip, leftKnee, leftAnkle],
    [rightHip, rightKnee, rightAnkle],
  ] as const) {
    ctx.addMesh(hp, limbs.thighGeo, breechesMat, { outlineScale: 1.022 });
    ctx.addMesh(kn, limbs.shinGeo, leatherDarkMat, { outlineScale: 1.024 });
    ctx.addMesh(an, limbs.footGeo, leatherDarkMat, { outlineScale: 1.028 });
  }

  // ============================================================================
  // BELT LANTERN + 16x20 FLOWING CLOAK + CELTIC BROOCH
  // ============================================================================
  const { lanternPivot, lanternLight, lanternFlameMesh } = buildBeltLantern(
    ctx,
    pelvis,
    isOmbrier,
    pauldronSteelMat,
    brassMat
  );

  // Embossed Celtic round bronze/gold cloak brooch
  const broochX = isPasseur || isGarde ? -0.155 : -0.02;
  const broochGroup = new THREE.Group();
  broochGroup.position.set(broochX, 0.245, 0.168);
  chest.add(broochGroup);
  ctx.addMesh(broochGroup, ctx.trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.022, 16)), isBarde ? goldMat : brassMat, {
    rot: [Math.PI * 0.5, 0, 0],
  });
  ctx.addMesh(broochGroup, ctx.trackGeo(new THREE.TorusGeometry(0.036, 0.0085, 6, 14)), leatherDarkMat, {
    pos: [0, 0, 0.012],
    castShadow: false,
  });

  // High-resolution 16x20 subdivided dynamic wind-wave cloak!
  const { geo: cloakGeo, basePositions: cloakBasePositions, cloakLen } = createHighResCloakGeometry(ctx, classId);
  const cloakMesh = ctx.addMesh(chest, cloakGeo, cloakMat, {
    pos: [0, 0.25, 0.145],
    castShadow: true,
    receiveShadow: true,
  });
  cloakMesh.name = 'heroCloak';
  cloakMesh.userData = { segX: 16, segY: 20, cloakLen };

  // ============================================================================
  // BUILD CLASS-EXCLUSIVE SCULPTED HEAD, GEAR & WEAPONS
  // ============================================================================
  let weaponOnBack: THREE.Group | null = null;

  if (isGarde) {
    buildGardeMenhirDetails(
      ctx,
      { pelvis, chest, head, leftKnee, rightKnee, weaponInHand },
      {
        skin: skinMat,
        hair: hairWarriorMat,
        wolfFur: wolfFurMat,
        brigandine: brigandineMat,
        leatherDark: leatherDarkMat,
        pauldronSteel: pauldronSteelMat,
        runicSteel: runicSteelMat,
        bladeSteel: bladeSteelMat,
        oakWood: oakWoodMat,
        brass: brassMat,
        runeGlow: runeGlowMat,
      }
    );
  } else if (isPasseur) {
    weaponOnBack = buildPasseurEcumeDetails(
      ctx,
      { pelvis, chest, head, leftKnee, rightKnee, weaponInHand },
      {
        skin: skinMat,
        hairDark: hairDarkMat,
        oilskin: oilskinMat,
        oilskinTrim: oilskinTrimMat,
        seaScarf: seaScarfMat,
        leatherMid: leatherMidMat,
        leatherDark: leatherDarkMat,
        rope: ropeMat,
        brass: brassMat,
        forgedSteel: pauldronSteelMat,
        bladeSteel: bladeSteelMat,
        oakWood: oakWoodMat,
        runeGlow: runeGlowMat,
      }
    );
  } else if (isBarde) {
    buildBardeTisseurDetails(
      ctx,
      { pelvis, chest, head, leftKnee, rightKnee, weaponInHand },
      {
        skin: skinMat,
        hairDark: hairDarkMat,
        surcoat: skaldSurcoatMat,
        embroidery: skaldEmbroMat,
        leatherDark: leatherDarkMat,
        gold: goldMat,
        silver: silverMat,
        oakWood: oakWoodMat,
        harpWood: harpWoodMat,
        runeGlow: runeGlowMat,
      }
    );
  } else {
    buildOmbrierYeunDetails(
      ctx,
      { pelvis, chest, head, leftElbow, weaponInHand },
      {
        peatCloth: peatClothMat,
        peatDark: peatDarkMat,
        hoodVoid: hoodVoidMat,
        antler: antlerMat,
        rootWood: oakWoodMat,
        briar: briarMat,
        bone: boneMat,
        rope: ropeMat,
        forgedSteel: pauldronSteelMat,
        emeraldGlow: runeGlowMat,
      }
    );
  }

  return {
    root,
    pelvis,
    spine,
    chest,
    neck,
    head,
    leftShoulder,
    leftElbow,
    leftHand,
    rightShoulder,
    rightElbow,
    rightHand,
    leftHip,
    leftKnee,
    leftAnkle,
    rightHip,
    rightKnee,
    rightAnkle,
    weaponInHand,
    weaponOnBack,
    lanternPivot,
    lanternLight,
    lanternFlameMesh,
    cloakMesh,
    cloakBasePositions,
    secondarySwayParts: ctx.secondarySwayParts,
    hitFlashMaterials: ctx.hitFlashMaterials,
    dispose: ctx.dispose,
  };
}

// ============================================================================
// PUBLIC YANN LE VEILLEUR SCULPTED BUILDER — `buildYannCharacterGroup()`
// Direct realistic Franco-Belgian match to `yann-tavern.jpeg`! Faces +Z forward.
// ============================================================================
export function buildYannCharacterGroup(): YannRigHandles {
  const ctx = createRigContext();

  const skinMat = ctx.trackMat(
    getCharMaterial('weatheredSkin', '#c29b82', {
      rimColor: '#9e7a64',
      rimStrength: 0.08,
    })
  );
  const grizzledHairMat = ctx.trackMat(
    getCharMaterial('darkSkaldHair', '#c4cbce', {
      repeat: [1, 2],
      rimColor: '#dce3e5',
      rimStrength: 0.16,
    })
  );
  const beardBraidMat = ctx.trackMat(
    getCharMaterial('darkSkaldHair', '#c8cfd1', {
      repeat: [1, 2],
      rimColor: '#dce3e5',
      rimStrength: 0.14,
    })
  );
  const coatMat = ctx.trackMat(
    getCharMaterial('maritimeOilskin', '#786e58', {
      repeat: [2, 2],
      rimColor: '#a69d88',
      rimStrength: 0.22,
      doubleSide: true,
    })
  );
  const coatTrimMat = ctx.trackMat(
    getCharMaterial('maritimeOilskin', '#5a5242', {
      repeat: [2, 2],
      rimColor: '#908876',
      rimStrength: 0.22,
      doubleSide: true,
    })
  );
  const vestMat = ctx.trackMat(
    getCharMaterial('brigandineLeather', '#8c7a62', {
      repeat: [2, 2],
      rimColor: '#a6967e',
      rimStrength: 0.16,
    })
  );
  const shirtMat = ctx.trackMat(
    getCharMaterial('maritimeOilskin', '#c8beaa', {
      repeat: [2, 2],
      rimStrength: 0.12,
    })
  );
  const trousersMat = ctx.trackMat(
    getCharMaterial('maritimeOilskin', '#424b52', {
      repeat: [2, 2],
      rimColor: '#6d7a82',
      rimStrength: 0.15,
    })
  );
  const leatherDarkMat = ctx.trackMat(
    getCharMaterial('brigandineLeather', '#644e3f', {
      repeat: [2, 2],
      rimColor: '#84786e',
      rimStrength: 0.2,
    })
  );
  const eyePatchMat = ctx.trackMat(createBdToonMaterial('#14171a', { hatch: false, rimColor: '#5a6368', rimStrength: 0.2 }));
  const brassMat = ctx.trackMat(
    createBdToonMaterial('#b89242', {
      rimColor: '#efd082',
      rimStrength: 0.26,
    })
  );

  const root = new THREE.Group();
  root.name = 'yann_le_veilleur';

  // Realistic 7.5-head legs grounded cleanly at y = 0 (facing +Z!)
  const limbs = createSculptedLimbGeometries(ctx, 1.05, 1);
  for (const [lx, lz] of [
    [-0.125, -0.02],
    [0.125, 0.02],
  ] as const) {
    const leg = new THREE.Group();
    leg.position.set(lx, 0.94, lz);
    root.add(leg);
    ctx.addMesh(leg, limbs.thighGeo, trousersMat, { outlineScale: 1.02 });
    const knee = new THREE.Group();
    knee.position.set(0, -0.45, 0);
    leg.add(knee);
    ctx.addMesh(knee, limbs.shinGeo, leatherDarkMat, { outlineScale: 1.022 });
    ctx.addMesh(knee, ctx.trackGeo(new THREE.CylinderGeometry(0.095, 0.086, 0.08, 14)), coatTrimMat, {
      pos: [0, -0.042, 0],
    });
    const ankle = new THREE.Group();
    ankle.position.set(0, -0.4, 0);
    knee.add(ankle);
    ctx.addMesh(ankle, limbs.footGeo, leatherDarkMat, { outlineScale: 1.025 });
  }

  // Pelvis & long open-front weathered oilskin sea-coat tails draping around knees
  const { pelvisGeo, lumbarGeo, chestGeo } = createSculptedTorsoParts(ctx, 'broad', 1);
  ctx.addMesh(root, pelvisGeo, trousersMat, { pos: [0, 0.96, 0] });

  const backCoatGeo = createHangingClothOrPlateGeometry(ctx, 0.36, 0.48, 0.72, 0.024, false);
  ctx.addMesh(root, backCoatGeo, coatMat, {
    pos: [0, 1.0, -0.145],
    rot: [-0.09, 0, 0],
    outlineScale: [1.02, 1.01, 1.06],
  });
  const sideCoatGeo = createHangingClothOrPlateGeometry(ctx, 0.2, 0.27, 0.68, 0.022, false);
  for (const side of [-1, 1] as const) {
    ctx.addMesh(root, sideCoatGeo, coatMat, {
      pos: [side * 0.165, 1.0, 0.04],
      rot: [0.04, side * 1.15, side * -0.07],
    });
  }

  // Articulated upper torso at y = 1.04 (matching YannNpc.tsx breathing anchor!)
  const torso = new THREE.Group();
  torso.name = 'torso';
  torso.position.set(0, 1.04, 0);
  root.add(torso);

  // Inner buttoned seafarer vest + laced Breton linen shirt visible down open front (+Z!)
  ctx.addMesh(torso, lumbarGeo, vestMat, { pos: [0, 0.0, 0.015], scale: [0.96, 1.0, 0.98] });
  ctx.addMesh(torso, chestGeo, vestMat, { pos: [0, 0.22, 0.02], scale: [0.94, 1.0, 1.0] });
  // Laced shirt neckline opening
  const shirtGeo = ctx.trackGeo(new THREE.CylinderGeometry(0.088, 0.068, 0.24, 12, 1, false, -Math.PI * 0.35, Math.PI * 0.7));
  ctx.addMesh(torso, shirtGeo, shirtMat, { pos: [0, 0.36, 0.105] });
  for (let b = 0; b < 3; b++) {
    ctx.addMesh(torso, ctx.trackGeo(new THREE.SphereGeometry(0.012, 7, 6)), brassMat, {
      pos: [0.025, 0.08 + b * 0.072, 0.165],
      castShadow: false,
    });
  }

  // Heavy outer open-front oilskin mariner coat wrapping shoulders & back
  const outerCoatGeo = ctx.trackGeo(new THREE.CylinderGeometry(0.228, 0.192, 0.56, 20, 1, false, Math.PI * 0.22, Math.PI * 1.56));
  outerCoatGeo.scale(1.12, 1.0, 0.84);
  ctx.addMesh(torso, outerCoatGeo, coatMat, { pos: [0, 0.24, -0.005], outlineScale: 1.022 });

  // Sculpted wide folded stitched coat lapels (yann-tavern.jpeg!) — clean positive winding on both sides
  for (const side of [-1, 1] as const) {
    const ls = new THREE.Shape();
    if (side === 1) {
      ls.moveTo(0, 0.26);
      ls.lineTo(0.115, 0.21);
      ls.lineTo(0.092, 0.03);
      ls.lineTo(0.04, -0.14);
      ls.lineTo(-0.015, -0.14);
      ls.lineTo(-0.025, 0.22);
    } else {
      ls.moveTo(0, 0.26);
      ls.lineTo(0.025, 0.22);
      ls.lineTo(0.015, -0.14);
      ls.lineTo(-0.04, -0.14);
      ls.lineTo(-0.092, 0.03);
      ls.lineTo(-0.115, 0.21);
    }
    ls.closePath();
    const lGeo = ctx.trackGeo(
      new THREE.ExtrudeGeometry(ls, {
        depth: 0.024,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.006,
        bevelSegments: 2,
      })
    );
    lGeo.translate(0, 0, -0.012);
    ctx.addMesh(torso, lGeo, coatTrimMat, {
      pos: [side * 0.095, 0.26, 0.155],
      rot: [0.08, side * -0.34, side * 0.12],
    });
  }

  // Folded upturned rear coat collar
  const yCollarPts = [
    new THREE.Vector2(0.152, 0.0),
    new THREE.Vector2(0.175, 0.085),
    new THREE.Vector2(0.195, 0.145),
  ];
  ctx.addMesh(torso, ctx.trackGeo(new THREE.LatheGeometry(yCollarPts, 18, Math.PI * 0.22, Math.PI * 1.56)), coatTrimMat, {
    pos: [0, 0.44, -0.02],
  });

  // Heavy leather belt, brass buckle & hanging mariner pouch
  const yBeltGeo = ctx.trackGeo(new THREE.CylinderGeometry(0.205, 0.205, 0.078, 18));
  yBeltGeo.scale(1.06, 1, 0.84);
  ctx.addMesh(torso, yBeltGeo, leatherDarkMat, { pos: [0, -0.02, 0] });
  ctx.addMesh(torso, ctx.trackGeo(new THREE.BoxGeometry(0.082, 0.072, 0.032)), brassMat, { pos: [0, -0.02, 0.175] });
  ctx.addMesh(torso, ctx.trackGeo(new THREE.BoxGeometry(0.08, 0.115, 0.095)), leatherDarkMat, {
    pos: [-0.21, -0.08, 0.06],
  });
  ctx.addMesh(torso, ctx.trackGeo(new THREE.SphereGeometry(0.016, 7, 6)), brassMat, {
    pos: [-0.245, -0.06, 0.06],
    castShadow: false,
  });

  // Sculpted articulated arms (+X is Yann's left arm, -X is Yann's right arm when facing +Z!)
  const leftArm = new THREE.Group();
  leftArm.name = 'leftArm';
  leftArm.position.set(0.258, 0.43, 0.01);
  torso.add(leftArm);
  ctx.addMesh(leftArm, limbs.upperArmGeo, coatMat, { outlineScale: 1.024 });
  const lFore = new THREE.Group();
  lFore.position.set(0, -0.28, 0.015);
  lFore.rotation.set(-0.78, -0.22, 0);
  leftArm.add(lFore);
  ctx.addMesh(lFore, limbs.forearmGeo, coatMat);
  ctx.addMesh(lFore, ctx.trackGeo(new THREE.CylinderGeometry(0.064, 0.058, 0.062, 12)), coatTrimMat, { pos: [0, -0.215, 0] });
  ctx.addMesh(lFore, limbs.handGeo, skinMat, { pos: [0, -0.245, 0.01] });

  const rightArm = new THREE.Group();
  rightArm.name = 'rightArm';
  rightArm.position.set(-0.258, 0.43, 0.01);
  torso.add(rightArm);
  ctx.addMesh(rightArm, limbs.upperArmGeo, coatMat, { outlineScale: 1.024 });
  const rFore = new THREE.Group();
  rFore.position.set(0, -0.28, 0.015);
  rFore.rotation.set(-0.68, 0.24, 0);
  rightArm.add(rFore);
  ctx.addMesh(rFore, limbs.forearmGeo, coatMat);
  ctx.addMesh(rFore, ctx.trackGeo(new THREE.CylinderGeometry(0.064, 0.058, 0.062, 12)), coatTrimMat, { pos: [0, -0.215, 0] });
  ctx.addMesh(rFore, limbs.handGeo, skinMat, { pos: [0, -0.245, 0.01] });

  // Sculpted weathered neck
  ctx.addMesh(torso, ctx.trackGeo(new THREE.CylinderGeometry(0.056, 0.068, 0.12, 12)), skinMat, {
    pos: [0, 0.54, 0.01],
  });

  // SCULPTED GRIZZLED SEAFARER HEAD (exact match to yann-tavern.jpeg!)
  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.58, 0.02);
  torso.add(head);

  const yHeadGeo = createSculptedHeadGeometry(ctx, 'yann', 1);
  ctx.addMesh(head, yHeadGeo, skinMat, { outlineScale: 1.022 });
  addSculptedFacialFeatures(ctx, head, skinMat, grizzledHairMat, 1, {
    hideRightEye: true,
    eyeColor: '#667c84',
    heavyBrow: true,
    beardStyle: 'yann',
    beardMat: beardBraidMat,
    tieMat: leatherDarkMat,
  });

  // Sculpted curved leather eye-patch & diagonal leather strap over Yann's right eye (-X, facing +Z!)
  const patchShape = new THREE.Shape();
  patchShape.absellipse(0, 0, 0.028, 0.024, 0, Math.PI * 2, false, 0);
  const patchGeo = ctx.trackGeo(
    new THREE.ExtrudeGeometry(patchShape, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 2 })
  );
  patchGeo.translate(0, 0, -0.005);
  ctx.addMesh(head, patchGeo, eyePatchMat, {
    pos: [-0.038, 0.136, 0.098],
    rot: [0.06, -0.28, 0.1],
  });
  const strapPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const x = Math.cos(a) * 0.096;
    const z = Math.sin(a) * 0.106;
    // Tilted diagonally across forehead (+Y on left temple +X, lower over right eye -X)
    const y = 0.155 + x * 0.42;
    strapPts.push(new THREE.Vector3(x, y, z));
  }
  ctx.addMesh(head, createTaperedTubeGeometry(ctx, strapPts, 24, 6, () => 0.0068), eyePatchMat, { castShadow: false });

  // Swept-back grizzled silver-grey hair crown + 10 flowing sculpted locks!
  const yHairCap = ctx.trackGeo(new THREE.SphereGeometry(0.102, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56));
  ctx.addMesh(head, yHairCap, grizzledHairMat, {
    pos: [0, 0.168, -0.016],
    scale: [0.98, 0.94, 1.12],
  });
  for (let i = -4; i <= 4; i++) {
    const frac = i / 4;
    const ang = frac * 1.45;
    const pts = [
      new THREE.Vector3(Math.sin(ang) * 0.065, 0.215 - Math.abs(frac) * 0.04, 0.045 - Math.abs(frac) * 0.025),
      new THREE.Vector3(Math.sin(ang) * 0.098, 0.19 - Math.abs(frac) * 0.045, -0.055),
      new THREE.Vector3(Math.sin(ang) * 0.094, 0.085 - Math.abs(frac) * 0.01, -0.112),
    ];
    ctx.addMesh(
      head,
      createTaperedTubeGeometry(ctx, pts, 12, 7, (t) => 0.021 * (1 - t * 0.45), 1.3, 0.72),
      grizzledHairMat
    );
  }

  return {
    root,
    head,
    rightArm,
    leftArm,
    torso,
    dispose: ctx.dispose,
  };
}
