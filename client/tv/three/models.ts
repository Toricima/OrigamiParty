import * as THREE from 'three';
import type { BoardItemId, PlushieDefinition, VillagerId } from '@shared/types';
import { applyOrigamiStyle, makeOrigamiMaterial } from './origami';

export interface VillagerRig {
  group: THREE.Group;
  body: THREE.Object3D;
  head: THREE.Object3D;
  leftFoot: THREE.Object3D;
  rightFoot: THREE.Object3D;
  animTime: number;
}

const ORIGAMI_MODEL_STYLE = {
  creaseColor: 0x2f2319,
  creaseOpacity: 0.44,
  thresholdAngle: 20,
} as const;

function makeMat(
  color: string | number,
  opts?: {
    roughness?: number;
    metalness?: number;
    emissive?: string | number;
    emissiveIntensity?: number;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
  }
): THREE.MeshStandardMaterial {
  return makeOrigamiMaterial(color, opts);
}

function enableShadows(root: THREE.Object3D, cast = true, receive = true): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = cast;
      obj.receiveShadow = receive;
    }
  });
}

function makeEye(radius = 0.068, whiteScale = 1): THREE.Group {
  const g = new THREE.Group();
  // Layered paper-cutout hexagonal eye discs for crisp Origami King charm
  const sclera = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * whiteScale, radius * whiteScale, radius * 0.42, 6),
    makeOrigamiMaterial('#fffdf7', { roughness: 0.72 })
  );
  sclera.rotation.x = Math.PI / 2;

  const pupil = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, radius * 0.36, 6),
    makeOrigamiMaterial('#1d2430', { roughness: 0.65 })
  );
  pupil.rotation.x = Math.PI / 2;
  pupil.position.set(0, 0, radius * 0.24);

  const sparkle = new THREE.Mesh(
    new THREE.OctahedronGeometry(radius * 0.24, 0),
    makeOrigamiMaterial('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.45, roughness: 0.4 })
  );
  sparkle.position.set(radius * 0.22, radius * 0.22, radius * 0.48);

  g.add(sclera, pupil, sparkle);
  return g;
}

/**
 * Creates one of the four charming origami-folded paper-craft villagers.
 */
export function createVillagerMesh(villagerId: VillagerId): VillagerRig {
  const group = new THREE.Group();
  const body = new THREE.Group();
  const head = new THREE.Group();
  const leftFoot = new THREE.Group();
  const rightFoot = new THREE.Group();

  body.position.set(0, 0.48, 0);
  head.position.set(0, 0.96, 0.02);
  leftFoot.position.set(-0.19, 0.12, 0.03);
  rightFoot.position.set(0.19, 0.12, 0.03);

  group.add(body, head, leftFoot, rightFoot);

  if (villagerId === 'frog') {
    // Pip: pastel green origami frog with perched diamond eyes, paper cheeks & folded party hat
    const green = makeMat('#58c964');
    const tummy = makeMat('#e9f7b5');
    const cheek = makeMat('#ff8fab');
    const footMat = makeMat('#42a84e');

    const torso = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 0), green);
    torso.scale.set(1.06, 0.96, 0.98);
    const belly = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), tummy);
    belly.position.set(0, -0.02, 0.17);
    belly.scale.set(0.96, 0.92, 0.52);

    const armGeo = new THREE.CylinderGeometry(0.068, 0.088, 0.26, 5);
    const leftArm = new THREE.Mesh(armGeo, green);
    leftArm.position.set(-0.34, 0.02, 0.05);
    leftArm.rotation.z = 0.58;
    const rightArm = new THREE.Mesh(armGeo, green);
    rightArm.position.set(0.34, 0.02, 0.05);
    rightArm.rotation.z = -0.58;
    body.add(torso, belly, leftArm, rightArm);

    const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.33, 0), green);
    skull.scale.set(1.16, 0.84, 1.02);
    head.add(skull);

    // Perched angular origami frog eyes on top
    const leftEyeMount = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), green);
    leftEyeMount.position.set(-0.18, 0.24, 0.12);
    const leftEye = makeEye(0.085, 1.08);
    leftEye.position.set(-0.18, 0.26, 0.22);

    const rightEyeMount = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), green);
    rightEyeMount.position.set(0.18, 0.24, 0.12);
    const rightEye = makeEye(0.085, 1.08);
    rightEye.position.set(0.18, 0.26, 0.22);

    // Folded paper cheeks & crisp origami smile
    const cheekGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.035, 6);
    const lCheek = new THREE.Mesh(cheekGeo, cheek);
    lCheek.rotation.x = Math.PI / 2;
    lCheek.scale.set(1.2, 1, 0.78);
    lCheek.position.set(-0.24, -0.02, 0.28);
    const rCheek = lCheek.clone();
    rCheek.position.x = 0.24;

    const smile = new THREE.Mesh(
      new THREE.TorusGeometry(0.11, 0.024, 4, 6, Math.PI),
      makeMat('#285e32')
    );
    smile.position.set(0, -0.02, 0.31);
    smile.rotation.z = Math.PI;

    // Festive 4-sided origami striped party hat with diamond pom-pom
    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.27, -0.02);
    hatGroup.rotation.z = -0.14;
    const hatBase = new THREE.Mesh(new THREE.ConeGeometry(0.21, 0.44, 4), makeMat('#ffe066'));
    hatBase.position.y = 0.21;
    const hatStripe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.16, 0.14, 4),
      makeMat('#ff6b6b')
    );
    hatStripe.position.y = 0.17;
    const hatBrim = new THREE.Mesh(
      new THREE.TorusGeometry(0.18, 0.034, 4, 6),
      makeMat('#4ecdc4')
    );
    hatBrim.rotation.x = Math.PI / 2;
    const pom = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), makeMat('#ff6b9d'));
    pom.position.y = 0.45;
    hatGroup.add(hatBase, hatStripe, hatBrim, pom);

    head.add(leftEyeMount, rightEyeMount, leftEye, rightEye, lCheek, rCheek, smile, hatGroup);

    const footGeo = new THREE.BoxGeometry(0.2, 0.1, 0.28);
    leftFoot.add(new THREE.Mesh(footGeo, footMat));
    rightFoot.add(new THREE.Mesh(footGeo, footMat));
  } else if (villagerId === 'cat') {
    // Mittens: angular orange origami tabby with folded triangular ears & 6-sided cardigan
    const orange = makeMat('#f2994a');
    const stripe = makeMat('#c86d24');
    const cream = makeMat('#fff1d6');
    const cardigan = makeMat('#2b7a78');
    const pink = makeMat('#ff9aa2');

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.36, 0.56, 6), cardigan);
    const belly = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.46, 0.18), cream);
    belly.position.set(0, -0.02, 0.24);

    // Folded hexagonal cardigan collar & button
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.06, 4, 6), makeMat('#3aa6a3'));
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.26, 0.02);
    const btn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 0.032, 6),
      makeMat('#ffd166', { metalness: 0.2, roughness: 0.65 })
    );
    btn.rotation.x = Math.PI / 2;
    btn.position.set(0, 0.05, 0.34);

    const armGeo = new THREE.CylinderGeometry(0.065, 0.082, 0.26, 5);
    const leftArm = new THREE.Mesh(armGeo, cardigan);
    leftArm.position.set(-0.34, 0.02, 0.04);
    leftArm.rotation.z = 0.45;
    const rightArm = new THREE.Mesh(armGeo, cardigan);
    rightArm.position.set(0.34, 0.02, 0.04);
    rightArm.rotation.z = -0.45;

    // Folded origami cat tail
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.082, 0.46, 4), orange);
    tail.position.set(0, 0.08, -0.35);
    tail.rotation.x = -0.7;
    const tailTip = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), stripe);
    tailTip.position.set(0, 0.26, -0.49);

    body.add(torso, belly, collar, btn, leftArm, rightArm, tail, tailTip);

    const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), orange);
    skull.scale.set(1.1, 0.96, 0.96);

    // Tabby forehead paper stripes
    for (const xOff of [-0.08, 0, 0.08]) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.13, 0.05), stripe);
      s.position.set(xOff, 0.22, 0.28);
      head.add(s);
    }

    // Crisp 3-sided origami cat ears
    const earGeo = new THREE.ConeGeometry(0.135, 0.27, 3);
    const innerGeo = new THREE.ConeGeometry(0.075, 0.16, 3);
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, orange);
      ear.position.set(side * 0.22, 0.31, 0);
      ear.rotation.z = -side * 0.24;
      const inner = new THREE.Mesh(innerGeo, pink);
      inner.position.set(side * 0.22, 0.29, 0.055);
      inner.rotation.z = -side * 0.24;
      head.add(ear, inner);
    }

    // Paper eyes + grumpy tilted folded eyebrows
    const leftEye = makeEye(0.07);
    leftEye.position.set(-0.13, 0.03, 0.3);
    const rightEye = makeEye(0.07);
    rightEye.position.set(0.13, 0.03, 0.3);

    const browGeo = new THREE.BoxGeometry(0.15, 0.038, 0.05);
    const browMat = makeMat('#6b3610');
    const lBrow = new THREE.Mesh(browGeo, browMat);
    lBrow.position.set(-0.13, 0.12, 0.34);
    lBrow.rotation.z = -0.34;
    const rBrow = new THREE.Mesh(browGeo, browMat);
    rBrow.position.set(0.13, 0.12, 0.34);
    rBrow.rotation.z = 0.34;

    const muzzle = new THREE.Mesh(new THREE.OctahedronGeometry(0.135, 0), cream);
    muzzle.scale.set(1.25, 0.85, 0.72);
    muzzle.position.set(0, -0.08, 0.28);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.055, 3), pink);
    nose.rotation.x = Math.PI / 2;
    nose.rotation.z = Math.PI;
    nose.position.set(0, -0.04, 0.38);

    head.add(skull, leftEye, rightEye, lBrow, rBrow, muzzle, nose);

    const pawGeo = new THREE.OctahedronGeometry(0.125, 0);
    const lPaw = new THREE.Mesh(pawGeo, cream);
    lPaw.scale.set(1, 0.72, 1.28);
    const rPaw = lPaw.clone();
    leftFoot.add(lPaw);
    rightFoot.add(rPaw);
  } else if (villagerId === 'duck') {
    // Waddles: folded paper duck with angular orange bill, 3-sided tufts & folded neckerchief
    const white = makeMat('#f9fbff');
    const orange = makeMat('#ff8c2b');
    const scarfMat = makeMat('#56ccf2');
    const scarfAccent = makeMat('#2d9cdb');

    const torso = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 0), white);
    torso.scale.set(1.04, 1.0, 1.12);

    // Crisp 3-sided origami duck tail
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.26, 3), white);
    tail.position.set(0, 0.05, -0.38);
    tail.rotation.x = -1.1;

    // Folded diamond wings
    const wingGeo = new THREE.OctahedronGeometry(0.175, 0);
    const lWing = new THREE.Mesh(wingGeo, white);
    lWing.scale.set(0.42, 1.05, 1.3);
    lWing.position.set(-0.36, 0.02, -0.02);
    lWing.rotation.z = 0.22;
    const rWing = lWing.clone();
    rWing.position.x = 0.36;
    rWing.rotation.z = -0.22;

    // Sky-blue origami neckerchief with 3-sided folded triangle bib
    const neckRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.06, 4, 6), scarfMat);
    neckRing.rotation.x = Math.PI / 2;
    neckRing.position.set(0, 0.27, 0.03);
    const bib = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.26, 3), scarfAccent);
    bib.rotation.z = Math.PI;
    bib.position.set(0, 0.14, 0.3);

    body.add(torso, tail, lWing, rWing, neckRing, bib);

    const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.31, 0), white);
    skull.scale.set(1.02, 1.0, 1.04);

    // Crisp 4-sided folded orange duck bill
    const upperBill = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.15, 0.24, 4), orange);
    upperBill.rotation.x = Math.PI / 2;
    upperBill.rotation.y = Math.PI / 4;
    upperBill.scale.set(1.2, 1, 0.45);
    upperBill.position.set(0, -0.04, 0.34);

    const leftEye = makeEye(0.068);
    leftEye.position.set(-0.14, 0.07, 0.27);
    const rightEye = makeEye(0.068);
    rightEye.position.set(0.14, 0.07, 0.27);

    // Jaunty 3-sided origami feather tufts
    const tuft1 = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.22, 3), white);
    tuft1.position.set(-0.03, 0.34, 0.02);
    tuft1.rotation.z = 0.25;
    const tuft2 = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.17, 3), white);
    tuft2.position.set(0.05, 0.33, -0.02);
    tuft2.rotation.z = -0.35;

    head.add(skull, upperBill, leftEye, rightEye, tuft1, tuft2);

    const webGeo = new THREE.BoxGeometry(0.22, 0.08, 0.3);
    leftFoot.add(new THREE.Mesh(webGeo, orange));
    rightFoot.add(new THREE.Mesh(webGeo, orange));
  } else {
    // Bruno: cozy folded brown origami bear with hexagonal ears, folded snout & crimson scarf
    const brown = makeMat('#b07d56');
    const darkBrown = makeMat('#805434');
    const tan = makeMat('#e6c39c');
    const scarfMat = makeMat('#d9534f');
    const noseMat = makeMat('#2b211c');

    const torso = new THREE.Mesh(new THREE.IcosahedronGeometry(0.39, 0), brown);
    torso.scale.set(1.08, 1.02, 1.02);
    const belly = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), tan);
    belly.position.set(0, -0.03, 0.22);
    belly.scale.set(1, 0.96, 0.52);

    const armGeo = new THREE.CylinderGeometry(0.08, 0.098, 0.28, 5);
    const leftArm = new THREE.Mesh(armGeo, brown);
    leftArm.position.set(-0.38, 0.02, 0.05);
    leftArm.rotation.z = 0.42;
    const rightArm = new THREE.Mesh(armGeo, brown);
    rightArm.position.set(0.38, 0.02, 0.05);
    rightArm.rotation.z = -0.42;

    // Cozy 6-sided folded crimson scarf + origami hanging ribbon end
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.075, 4, 6), scarfMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.set(0, 0.29, 0.02);
    const scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.055), scarfMat);
    scarfTail.position.set(0.16, 0.14, 0.31);
    scarfTail.rotation.z = -0.18;
    const scarfTip = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.12, 3), scarfMat);
    scarfTip.rotation.z = Math.PI - 0.18;
    scarfTip.position.set(0.19, -0.03, 0.31);

    const bearTail = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), brown);
    bearTail.position.set(0, -0.08, -0.38);

    body.add(torso, belly, leftArm, rightArm, scarf, scarfTail, scarfTip, bearTail);

    const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35, 0), brown);
    skull.scale.set(1.08, 0.98, 1.0);

    // Hexagonal paper-cutout bear ears
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.075, 6), brown);
      ear.rotation.x = Math.PI / 2;
      ear.position.set(side * 0.27, 0.27, 0);
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.04, 6), tan);
      pad.rotation.x = Math.PI / 2;
      pad.position.set(side * 0.27, 0.27, 0.045);
      head.add(ear, pad);
    }

    // Folded tan snout & angular nose
    const snout = new THREE.Mesh(new THREE.OctahedronGeometry(0.155, 0), tan);
    snout.scale.set(1.18, 0.88, 0.85);
    snout.position.set(0, -0.06, 0.28);
    const nose = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), noseMat);
    nose.scale.set(1.25, 0.85, 0.9);
    nose.position.set(0, -0.01, 0.41);

    // Eyes with folded sleepy eyelids
    const leftEye = makeEye(0.066);
    leftEye.position.set(-0.14, 0.06, 0.3);
    const rightEye = makeEye(0.066);
    rightEye.position.set(0.14, 0.06, 0.3);

    const lidGeo = new THREE.BoxGeometry(0.145, 0.052, 0.07);
    const lLid = new THREE.Mesh(lidGeo, darkBrown);
    lLid.position.set(-0.14, 0.1, 0.315);
    lLid.rotation.z = 0.08;
    const rLid = new THREE.Mesh(lidGeo, darkBrown);
    rLid.position.set(0.14, 0.1, 0.315);
    rLid.rotation.z = -0.08;

    head.add(skull, snout, nose, leftEye, rightEye, lLid, rLid);

    const pawGeo = new THREE.CylinderGeometry(0.12, 0.13, 0.14, 6);
    leftFoot.add(new THREE.Mesh(pawGeo, darkBrown));
    rightFoot.add(new THREE.Mesh(pawGeo, darkBrown));
  }

  applyOrigamiStyle(group, ORIGAMI_MODEL_STYLE);
  enableShadows(group, true, true);
  return {
    group,
    body,
    head,
    leftFoot,
    rightFoot,
    animTime: Math.random() * 10,
  };
}

/**
 * Animates a villager rig with idle breathing, waddle-hop movement, or joyful celebration.
 */
export function animateVillagerRig(
  rig: VillagerRig,
  dt: number,
  moving: boolean,
  celebrating = false
): void {
  rig.animTime += dt;
  const t = rig.animTime;

  if (celebrating) {
    const hop = Math.abs(Math.sin(t * 7.2));
    rig.body.position.y = 0.48 + hop * 0.34;
    rig.head.position.y = 0.96 + hop * 0.38;
    rig.body.rotation.y = Math.sin(t * 3.6) * 0.45;
    rig.head.rotation.y = Math.sin(t * 3.6) * 0.5;
    rig.body.rotation.z = Math.sin(t * 7.2) * 0.14;
    rig.head.rotation.z = -Math.sin(t * 7.2) * 0.12;
    rig.body.scale.set(1 - hop * 0.07, 1 + hop * 0.1, 1 - hop * 0.07);
    rig.leftFoot.position.y = 0.12 + hop * 0.28;
    rig.rightFoot.position.y = 0.12 + hop * 0.28;
    rig.leftFoot.rotation.x = Math.sin(t * 14.4) * 0.45;
    rig.rightFoot.rotation.x = -Math.sin(t * 14.4) * 0.45;
    return;
  }

  if (moving) {
    const stride = Math.sin(t * 14);
    const bounce = Math.abs(Math.cos(t * 14));
    rig.body.position.y = 0.48 + bounce * 0.13;
    rig.head.position.y = 0.96 + bounce * 0.15;
    rig.body.rotation.y = 0;
    rig.head.rotation.y = stride * 0.08;
    rig.body.rotation.z = stride * 0.14;
    rig.head.rotation.z = -stride * 0.08;
    rig.body.scale.set(1.03 - bounce * 0.04, 0.97 + bounce * 0.06, 1.03 - bounce * 0.04);

    rig.leftFoot.position.y = 0.12 + Math.max(0, stride) * 0.14;
    rig.leftFoot.position.z = 0.03 + stride * 0.12;
    rig.leftFoot.rotation.x = -stride * 0.35;

    rig.rightFoot.position.y = 0.12 + Math.max(0, -stride) * 0.14;
    rig.rightFoot.position.z = 0.03 - stride * 0.12;
    rig.rightFoot.rotation.x = stride * 0.35;
    return;
  }

  // Cozy idle breathing & subtle look-around
  const breath = Math.sin(t * 2.8);
  rig.body.position.y = 0.48 + breath * 0.018;
  rig.head.position.y = 0.96 + breath * 0.025;
  rig.body.rotation.y = 0;
  rig.body.rotation.z = Math.sin(t * 1.4) * 0.03;
  rig.head.rotation.y = Math.sin(t * 1.1) * 0.12;
  rig.head.rotation.z = Math.sin(t * 1.6) * 0.04;
  rig.body.scale.set(1 + breath * 0.025, 1 - breath * 0.022, 1 + breath * 0.025);

  rig.leftFoot.position.y = 0.12;
  rig.leftFoot.position.z = 0.03;
  rig.leftFoot.rotation.x = 0;
  rig.rightFoot.position.y = 0.12;
  rig.rightFoot.position.z = 0.03;
  rig.rightFoot.rotation.x = 0;
}

/**
 * Creates Mayor Barnaby — crisp origami-folded raccoon with eye mask, striped tail, mayor sash & top hat.
 */
export function createMayorBarnabyMesh(): THREE.Group {
  const group = new THREE.Group();

  const fur = makeMat('#7f8c9a');
  const darkFur = makeMat('#3a424d');
  const maskMat = makeMat('#22272e');
  const cream = makeMat('#f5efe0');
  const shirt = makeMat('#ffffff');
  const jacket = makeMat('#4b5d78');
  const sashGold = makeMat('#ffd32a', { metalness: 0.12 });
  const redTie = makeMat('#e74c3c');

  // Folded feet
  const footGeo = new THREE.OctahedronGeometry(0.145, 0);
  const lFoot = new THREE.Mesh(footGeo, darkFur);
  lFoot.scale.set(1, 0.65, 1.3);
  lFoot.position.set(-0.22, 0.1, 0.04);
  const rFoot = lFoot.clone();
  rFoot.position.x = 0.22;
  group.add(lFoot, rFoot);

  // Portly 6-sided folded suit torso
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.44, 0.68, 6), jacket);
  torso.position.y = 0.54;
  const shirtFront = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.52, 0.22), shirt);
  shirtFront.position.set(0, 0.55, 0.26);

  // Origami red tie
  const tieKnot = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), redTie);
  tieKnot.position.set(0, 0.76, 0.37);
  const tieBody = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.34, 4), redTie);
  tieBody.rotation.z = Math.PI;
  tieBody.scale.set(1, 1, 0.45);
  tieBody.position.set(0, 0.56, 0.38);

  // Diagonal Mayor sash + gold star badge
  const sash = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.72, 0.08), sashGold);
  sash.position.set(0.02, 0.57, 0.36);
  sash.rotation.z = -0.58;
  const badge = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.08, 0),
    makeMat('#fff275', { emissive: '#ffbe0b', emissiveIntensity: 0.28 })
  );
  badge.position.set(-0.18, 0.68, 0.39);

  // Arms (right arm tagged for waving animation!)
  const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.095, 0.32, 5), jacket);
  leftArm.position.set(-0.42, 0.56, 0.04);
  leftArm.rotation.z = 0.45;

  const waveArmPivot = new THREE.Group();
  waveArmPivot.position.set(0.38, 0.72, 0.04);
  const rightArm = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.095, 0.34, 5), jacket);
  rightArm.position.set(0.12, 0.12, 0.04);
  rightArm.rotation.z = -0.85;
  const paw = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), darkFur);
  paw.position.set(0.24, 0.24, 0.06);
  waveArmPivot.add(rightArm, paw);
  group.userData.waveArm = waveArmPivot;

  // Bushy 6-sided origami striped raccoon tail
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, 0.34, -0.4);
  tailGroup.rotation.x = -0.55;
  for (let i = 0; i < 5; i++) {
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14 - i * 0.014, 0.16 - i * 0.014, 0.16, 6),
      i % 2 === 0 ? fur : darkFur
    );
    seg.position.y = i * 0.13;
    tailGroup.add(seg);
  }

  // Head
  const head = new THREE.Group();
  head.position.set(0, 1.12, 0.02);

  const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.39, 0), fur);
  skull.scale.set(1.14, 0.94, 0.98);

  // Bandit eye mask
  const mask = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.18, 0.16), maskMat);
  mask.position.set(0, 0.05, 0.29);
  const leftEye = makeEye(0.072);
  leftEye.position.set(-0.15, 0.06, 0.36);
  const rightEye = makeEye(0.072);
  rightEye.position.set(0.15, 0.06, 0.36);

  // 4-sided origami cream snout & diamond nose
  const snout = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.3, 4), cream);
  snout.rotation.x = Math.PI / 2;
  snout.rotation.y = Math.PI / 4;
  snout.position.set(0, -0.07, 0.38);
  const nose = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), maskMat);
  nose.position.set(0, -0.04, 0.53);

  // Crisp 3-sided origami raccoon ears
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.25, 3), darkFur);
    ear.position.set(side * 0.24, 0.34, -0.02);
    ear.rotation.z = -side * 0.28;
    const earRim = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.16, 3), cream);
    earRim.position.set(side * 0.24, 0.32, 0.045);
    earRim.rotation.z = -side * 0.28;
    head.add(ear, earRim);
  }

  // Jaunty 6-sided folded Mayor top hat
  const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.045, 6), darkFur);
  hatBrim.position.set(0, 0.36, 0);
  const hatCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.175, 0.25, 6), darkFur);
  hatCrown.position.set(0, 0.49, 0);
  const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.055, 6), sashGold);
  hatBand.position.set(0, 0.41, 0);

  head.add(skull, mask, leftEye, rightEye, snout, nose, hatBrim, hatCrown, hatBand);
  group.add(torso, shirtFront, tieKnot, tieBody, sash, badge, leftArm, waveArmPivot, tailGroup, head);

  applyOrigamiStyle(group, ORIGAMI_MODEL_STYLE);
  enableShadows(group, true, true);
  return group;
}

/**
 * Creates a glowing stylized origami plushie figurine with rarity flair.
 */
export function createPlushieMesh(plushie: PlushieDefinition): THREE.Group {
  const group = new THREE.Group();
  const mainMat = makeMat(plushie.color, {
    emissive: plushie.color,
    emissiveIntensity: plushie.rarity === 'legendary' ? 0.26 : plushie.rarity === 'rare' ? 0.14 : 0.06,
  });
  const accentMat = makeMat(plushie.accent, {
    metalness: plushie.rarity === 'legendary' ? 0.15 : 0.04,
  });

  // Hexagonal origami display puck
  const baseColor =
    plushie.rarity === 'legendary'
      ? '#ffd700'
      : plushie.rarity === 'rare'
        ? '#c7ecee'
        : '#f7f1e3';
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.4, 0.1, 6),
    makeMat(baseColor, {
      metalness: plushie.rarity === 'common' ? 0.04 : 0.18,
    })
  );
  base.position.y = 0.05;
  group.add(base);

  // Cute angular origami plushie figurine
  const toy = new THREE.Group();
  toy.position.y = 0.1;

  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 0), mainMat);
  body.position.y = 0.24;
  body.scale.set(1.05, 0.96, 0.95);

  const tummy = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), accentMat);
  tummy.position.set(0, 0.22, 0.14);
  tummy.scale.set(1, 0.9, 0.52);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.21, 0), mainMat);
  head.position.y = 0.54;

  // Folded 3-sided origami ears
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.082, 0.16, 3), accentMat);
    ear.position.set(side * 0.15, 0.72, 0);
    ear.rotation.z = -side * 0.25;
    toy.add(ear);
  }

  // Faceted origami eyes + folded bowtie
  const btnMat = makeMat('#1f242d');
  const lEye = new THREE.Mesh(new THREE.OctahedronGeometry(0.038, 0), btnMat);
  lEye.position.set(-0.08, 0.56, 0.19);
  const rEye = lEye.clone();
  rEye.position.x = 0.08;

  const bow = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), accentMat);
  bow.position.set(0, 0.39, 0.21);
  bow.scale.set(1.4, 0.7, 0.5);

  toy.add(body, tummy, head, lEye, rEye, bow);
  group.add(toy);

  // Rarity halo / shimmer / folded golden crown
  const spinGroup = new THREE.Group();
  spinGroup.position.y = 0.45;
  group.userData.spinGroup = spinGroup;
  group.add(spinGroup);

  if (plushie.rarity === 'rare') {
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.028, 4, 8),
      makeMat('#dff9fb', {
        emissive: '#74b9ff',
        emissiveIntensity: 0.55,
      })
    );
    halo.rotation.x = Math.PI * 0.38;
    spinGroup.add(halo);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const spark = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.06, 0),
        makeMat('#ffffff', { emissive: '#74b9ff', emissiveIntensity: 0.8 })
      );
      spark.position.set(Math.cos(a) * 0.46, Math.sin(a) * 0.18, Math.sin(a) * 0.46);
      spinGroup.add(spark);
    }
  } else if (plushie.rarity === 'legendary') {
    const goldMat = makeMat('#ffd700', {
      emissive: '#ffaa00',
      emissiveIntensity: 0.5,
    });

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.038, 4, 8), goldMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.3;
    spinGroup.add(ring);

    // Floating folded golden origami crown
    const crown = new THREE.Group();
    crown.position.y = 0.52;
    const crownBand = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.09, 5), goldMat);
    crown.add(crownBand);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.11, 3), goldMat);
      spike.position.set(Math.cos(a) * 0.12, 0.08, Math.sin(a) * 0.12);
      crown.add(spike);
    }
    spinGroup.add(crown);

    // Translucent 8-sided golden light beam
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.52, 1.35, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#ffe066',
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    beam.position.y = 0.22;
    spinGroup.add(beam);
  }

  applyOrigamiStyle(group, ORIGAMI_MODEL_STYLE);
  enableShadows(group, true, true);
  return group;
}

/**
 * Generates a crisp arcade marquee sign texture for the Claw Booth.
 */
export function createClawSignTexture(flashSale: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 144;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = flashSale ? '#ff4757' : '#2f3542';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = flashSale ? '#ffeaa7' : '#ffd32a';
    ctx.lineWidth = 12;
    ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 54px "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(flashSale ? '50% FLASH SALE!' : 'PLUSHIE CLAW', canvas.width / 2, 68);

    ctx.fillStyle = '#ffd32a';
    ctx.font = 'bold 24px "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.fillText(flashSale ? 'HALF-PRICE PULLS!' : 'PERMIT APPROVED PRIZES', canvas.width / 2, 112);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates the roaming origami paper-craft arcade Claw Booth with 3-prong claw & prize anchor.
 */
export function createClawBoothMesh(): {
  group: THREE.Group;
  claw: THREE.Object3D;
  prizeAnchor: THREE.Group;
  signMesh: THREE.Mesh;
} {
  const group = new THREE.Group();

  const wood = makeMat('#c87d4b');
  const darkWood = makeMat('#8c4f2b');
  const cream = makeMat('#fff5dc');
  const gold = makeMat('#ffd32a', { metalness: 0.14 });
  const red = makeMat('#ff5e57');
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#d6f5ff',
    roughness: 0.12,
    metalness: 0.08,
    transparent: true,
    opacity: 0.26,
  });

  // Lower cabinet base
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.05, 1.55), wood);
  base.position.y = 0.525;
  group.add(base);

  const trim = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.14, 1.66), darkWood);
  trim.position.y = 1.05;
  group.add(trim);

  // Front console deck, faceted joystick & prize chute
  const chute = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.48, 0.12), darkWood);
  chute.position.set(-0.42, 0.42, 0.76);
  const joystickBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.05, 6), darkWood);
  joystickBase.position.set(0.32, 1.13, 0.64);
  const joystickStem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 5), gold);
  joystickStem.position.set(0.32, 1.21, 0.64);
  const joystickBall = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), red);
  joystickBall.position.set(0.32, 1.3, 0.64);
  const pushBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.05, 6), gold);
  pushBtn.position.set(0.58, 1.13, 0.64);
  group.add(chute, joystickBase, joystickStem, joystickBall, pushBtn);

  // Glowing interior prize floor
  const glowFloor = new THREE.Mesh(
    new THREE.BoxGeometry(1.52, 0.08, 1.32),
    makeMat('#fff3b0', { emissive: '#ffd166', emissiveIntensity: 0.45 })
  );
  glowFloor.position.y = 1.12;
  group.add(glowFloor);

  // Mini origami folded plushie polyhedra piled inside the display chamber
  const pileColors = ['#ff9ff3', '#58c964', '#ffd32a', '#56ccf2', '#ff6b6b', '#f2994a', '#a29bfe'];
  for (let i = 0; i < 9; i++) {
    const col = pileColors[i % pileColors.length];
    const geo =
      i % 2 === 0
        ? new THREE.OctahedronGeometry(0.19, 0)
        : new THREE.IcosahedronGeometry(0.18, 0);
    const orb = new THREE.Mesh(geo, makeMat(col));
    const angle = (i / 9) * Math.PI * 2;
    const rad = i < 3 ? 0.16 : 0.42;
    orb.position.set(Math.cos(angle) * rad, 1.27 + (i % 2) * 0.12, Math.sin(angle) * rad * 0.85);
    orb.rotation.set(i * 0.5, i * 0.8, 0);
    group.add(orb);
  }

  // Four corner wooden pillars for glass display chamber
  const pillarGeo = new THREE.BoxGeometry(0.14, 1.48, 0.14);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pillar = new THREE.Mesh(pillarGeo, darkWood);
      pillar.position.set(sx * 0.8, 1.84, sz * 0.7);
      group.add(pillar);
    }
  }

  // Glass window panes (front, left, right, back) — kept clear & un-matted
  const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 1.38), glassMat);
  frontGlass.position.set(0, 1.84, 0.72);
  const backGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 1.38), glassMat);
  backGlass.position.set(0, 1.84, -0.72);
  backGlass.rotation.y = Math.PI;
  const leftGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.28, 1.38), glassMat);
  leftGlass.position.set(-0.82, 1.84, 0);
  leftGlass.rotation.y = -Math.PI / 2;
  const rightGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.28, 1.38), glassMat);
  rightGlass.position.set(0.82, 1.84, 0);
  rightGlass.rotation.y = Math.PI / 2;
  for (const pane of [frontGlass, backGlass, leftGlass, rightGlass]) {
    pane.userData.__origamiStyled = true;
  }
  group.add(frontGlass, backGlass, leftGlass, rightGlass);

  // Upper roof box
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.24, 1.66), darkWood);
  roof.position.y = 2.66;
  group.add(roof);

  // Red & yellow striped origami awning folds
  const stripeCount = 6;
  const stripeWidth = 1.98 / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    const awningPiece = new THREE.Mesh(
      new THREE.BoxGeometry(stripeWidth, 0.12, 0.56),
      i % 2 === 0 ? red : gold
    );
    awningPiece.position.set(-0.99 + stripeWidth * (i + 0.5), 2.64, 0.96);
    awningPiece.rotation.x = 0.36;
    group.add(awningPiece);
  }

  // Marquee sign above the awning
  const signBack = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.52, 0.14), cream);
  signBack.position.set(0, 3.04, 0.62);
  group.add(signBack);

  const signMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.62, 0.44),
    new THREE.MeshStandardMaterial({
      map: createClawSignTexture(false),
      roughness: 0.35,
      emissive: '#fff4cc',
      emissiveIntensity: 0.22,
    })
  );
  signMesh.position.set(0, 3.04, 0.7);
  group.add(signMesh);

  // Mechanical 3-prong origami claw hanging inside cabinet
  const claw = new THREE.Group();
  claw.position.set(0, 2.38, 0);

  const steel = makeMat('#ced6e0', { metalness: 0.2 });
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.85, 5), steel);
  cable.position.y = 0.44;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.16, 6), gold);
  claw.add(cable, hub);

  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    const prongPivot = new THREE.Group();
    prongPivot.rotation.y = angle;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.22, 0.045), steel);
    upper.position.set(0.12, -0.14, 0);
    upper.rotation.z = 0.45;
    const lower = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.2, 0.04), steel);
    lower.position.set(0.14, -0.32, 0);
    lower.rotation.z = -0.38;
    prongPivot.add(upper, lower);
    claw.add(prongPivot);
  }

  const prizeAnchor = new THREE.Group();
  prizeAnchor.position.set(0, -0.58, 0);
  claw.add(prizeAnchor);

  group.add(claw);

  applyOrigamiStyle(group, ORIGAMI_MODEL_STYLE);
  enableShadows(group, true, true);
  // Glass panes shouldn't cast opaque shadows
  frontGlass.castShadow = false;
  backGlass.castShadow = false;
  leftGlass.castShadow = false;
  rightGlass.castShadow = false;

  return { group, claw, prizeAnchor, signMesh };
}

/**
 * Creates the ornate folded-paper gold Town Hall Vault Pedestal for 5-turn Legendary events.
 */
export function createVaultPedestalMesh(): THREE.Group {
  const group = new THREE.Group();
  const marble = makeMat('#f8f4e8');
  const gold = makeMat('#ffd700', {
    emissive: '#ff9f1a',
    emissiveIntensity: 0.3,
  });
  const velvet = makeMat('#c0392b');

  const step1 = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 0.2, 6), marble);
  step1.position.y = 0.1;
  const step2 = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.84, 0.18, 6), gold);
  step2.position.y = 0.29;
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.56, 0.85, 6), marble);
  column.position.y = 0.8;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.52, 0.18, 6), gold);
  cap.position.y = 1.3;
  const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.52, 0.14, 6), velvet);
  cushion.position.y = 1.44;
  group.add(step1, step2, column, cap, cushion);

  // Floating spinning golden origami vault gem + octagonal aura ring
  const spinCrown = new THREE.Group();
  spinCrown.position.y = 1.92;
  const gem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.28, 0),
    makeMat('#ffeaa7', {
      emissive: '#ffd32a',
      emissiveIntensity: 0.65,
    })
  );
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.04, 4, 8), gold);
  ring.rotation.x = Math.PI * 0.35;
  const haloBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.72, 2.2, 8, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#ffe066',
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  haloBeam.position.y = -0.35;
  spinCrown.add(gem, ring, haloBeam);
  group.userData.spinCrown = spinCrown;
  group.add(spinCrown);

  applyOrigamiStyle(group, ORIGAMI_MODEL_STYLE);
  enableShadows(group, true, true);
  haloBeam.castShadow = false;
  return group;
}

const dieFaceTexCache = new Map<number, THREE.CanvasTexture>();

function createDieFaceTexture(value: number): THREE.CanvasTexture {
  const existing = dieFaceTexCache.get(value);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm folded-cardstock die face with subtle paper creases
    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(0, 0, 256, 256);

    // Subtle diagonal origami fold creases
    ctx.strokeStyle = 'rgba(110, 86, 62, 0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(256, 256);
    ctx.moveTo(256, 0);
    ctx.lineTo(0, 256);
    ctx.stroke();

    const accentPalette = ['#ff5e57', '#3498db', '#2ecc71', '#f39c12', '#9b59b6', '#ff9f43'];
    const pipColor = accentPalette[(value - 1) % accentPalette.length];

    ctx.strokeStyle = '#f3d285';
    ctx.lineWidth = 18;
    ctx.strokeRect(12, 12, 232, 232);

    const pipCoords: Record<number, Array<[number, number]>> = {
      1: [[128, 128]],
      2: [
        [72, 72],
        [184, 184],
      ],
      3: [
        [70, 70],
        [128, 128],
        [186, 186],
      ],
      4: [
        [74, 74],
        [182, 74],
        [74, 182],
        [182, 182],
      ],
      5: [
        [72, 72],
        [184, 72],
        [128, 128],
        [72, 184],
        [184, 184],
      ],
      6: [
        [74, 64],
        [182, 64],
        [74, 128],
        [182, 128],
        [74, 192],
        [182, 192],
      ],
    };

    const radius = value === 1 ? 34 : 23;
    for (const [x, y] of pipCoords[value] ?? pipCoords[1]) {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = pipColor;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.stroke();

      // Glossy highlight dot
      ctx.beginPath();
      ctx.arc(x - radius * 0.28, y - radius * 0.28, radius * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  dieFaceTexCache.set(value, tex);
  return tex;
}

/**
 * Creates a colorful folded-paper 3D die with crisp canvas-textured faces 1..6.
 */
export function createDiceMesh(): { group: THREE.Group; setFace(value: number): void } {
  const group = new THREE.Group();

  // BoxGeometry face material indices: [+X, -X, +Y, -Y, +Z, -Z]
  const faceOrder = [3, 4, 2, 5, 1, 6];
  const materials = faceOrder.map(
    (num) =>
      new THREE.MeshStandardMaterial({
        map: createDieFaceTexture(num),
        roughness: 0.78,
        metalness: 0.03,
        flatShading: true,
      })
  );

  const cube = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.92, 0.92), materials);
  cube.castShadow = true;
  cube.receiveShadow = true;

  // Folded diamond corner accents for crisp origami silhouette
  const rimMat = makeMat('#ffd32a', { metalness: 0.12 });
  const corners = [-0.45, 0.45];
  for (const cx of corners) {
    for (const cy of corners) {
      for (const cz of corners) {
        const bead = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), rimMat);
        bead.position.set(cx, cy, cz);
        cube.add(bead);
      }
    }
  }

  group.add(cube);
  applyOrigamiStyle(group, ORIGAMI_MODEL_STYLE);

  const setFace = (value: number): void => {
    const v = Math.max(1, Math.min(6, Math.round(value)));
    // Rotate inner cube so requested face points toward +Z (toward camera)
    switch (v) {
      case 1:
        cube.rotation.set(0, 0, 0);
        break;
      case 2:
        cube.rotation.set(Math.PI / 2, 0, 0);
        break;
      case 3:
        cube.rotation.set(0, -Math.PI / 2, 0);
        break;
      case 4:
        cube.rotation.set(0, Math.PI / 2, 0);
        break;
      case 5:
        cube.rotation.set(-Math.PI / 2, 0, 0);
        break;
      case 6:
        cube.rotation.set(0, Math.PI, 0);
        break;
    }
  };

  setFace(1);
  return { group, setFace };
}

/**
 * Creates a crisp origami-folded turnip (white, gold, or rotten).
 */
export function createTurnipMesh(kind: 'white' | 'gold' | 'rotten'): THREE.Group {
  const group = new THREE.Group();

  const bulbMat =
    kind === 'gold'
      ? makeMat('#ffd700', {
          emissive: '#ffaa00',
          emissiveIntensity: 0.34,
        })
      : kind === 'rotten'
        ? makeMat('#6c3483', { emissive: '#4a235a', emissiveIntensity: 0.22 })
        : makeMat('#f8f5ec');

  const crownColor =
    kind === 'gold' ? '#ffb703' : kind === 'rotten' ? '#4a5d23' : '#d2a8e8';
  const leafColor =
    kind === 'gold' ? '#4cd137' : kind === 'rotten' ? '#513b56' : '#44bd32';

  const bulb = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), bulbMat);
  bulb.scale.set(1.06, 0.94, 1.06);
  bulb.position.y = 0.34;

  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 0.14, 6), makeMat(crownColor));
  crown.position.y = 0.54;

  const rootTip = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 4), bulbMat);
  rootTip.rotation.x = Math.PI;
  rootTip.position.y = 0.08;

  group.add(bulb, crown, rootTip);

  // Folded 3-sided origami leafy fronds on top
  const leafMat = makeMat(leafColor);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.3;
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.36, 3), leafMat);
    leaf.scale.set(1, 1, 0.45);
    leaf.position.set(Math.cos(a) * 0.11, 0.72, Math.sin(a) * 0.11);
    leaf.rotation.y = -a;
    leaf.rotation.z = kind === 'rotten' ? 0.9 : 0.42;
    group.add(leaf);
  }

  if (kind === 'rotten') {
    const stinkMat = makeMat('#8e44ad', {
      transparent: true,
      opacity: 0.65,
      emissive: '#6c3483',
      emissiveIntensity: 0.4,
    });
    const puff1 = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), stinkMat);
    puff1.position.set(0.22, 0.82, 0.1);
    const puff2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), stinkMat);
    puff2.position.set(-0.18, 0.94, -0.08);
    group.add(puff1, puff2);
  }

  applyOrigamiStyle(group, ORIGAMI_MODEL_STYLE);
  enableShadows(group, true, true);
  return group;
}

/**
 * Creates a crisp origami-folded berry with angular calyx & 3-sided leaf.
 */
export function createBerryMesh(color = '#ff4d6d'): THREE.Group {
  const group = new THREE.Group();

  const berryMat = makeMat(color, {
    emissive: color,
    emissiveIntensity: 0.14,
  });
  const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.25, 0), berryMat);
  body.scale.set(1.0, 1.12, 1.0);
  body.position.y = 0.25;

  const calyx = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.09, 4), makeMat('#2ecc71'));
  calyx.rotation.x = Math.PI;
  calyx.position.y = 0.48;

  const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.24, 3), makeMat('#44bd32'));
  leaf.scale.set(1, 1, 0.35);
  leaf.position.set(0.1, 0.54, 0);
  leaf.rotation.z = -0.85;

  group.add(body, calyx, leaf);
  applyOrigamiStyle(group, ORIGAMI_MODEL_STYLE);
  enableShadows(group, true, true);
  return group;
}

/**
 * Creates "Tiki", the adorable folded-paper Origami Owl Clerk wearing round spectacles,
 * a green cashier visor, and a little crimson bow tie. Exposes `userData.waveWing` for animation.
 */
export function createShopkeeperMesh(): THREE.Group {
  const group = new THREE.Group();

  const plumage = makeMat('#9c6b43');
  const darkFeather = makeMat('#6e472b');
  const cream = makeMat('#f6e8cc');
  const speckleMat = makeMat('#c4956a');
  const beakMat = makeMat('#ff9f1c');
  const goldMat = makeMat('#ffd166', { metalness: 0.2, roughness: 0.45 });
  const bowMat = makeMat('#e63946');
  const visorBandMat = makeMat('#fffaf0');
  const visorBrimMat = makeMat('#1db954', {
    emissive: '#108a3b',
    emissiveIntensity: 0.14,
    roughness: 0.52,
    transparent: true,
    opacity: 0.9,
  });

  // Little orange folded owl feet
  const footGeo = new THREE.BoxGeometry(0.14, 0.07, 0.19);
  for (const sx of [-1, 1]) {
    const foot = new THREE.Mesh(footGeo, beakMat);
    foot.position.set(sx * 0.14, 0.035, 0.06);
    group.add(foot);
  }

  // Plump folded origami owl torso
  const torso = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35, 0), plumage);
  torso.position.set(0, 0.44, 0);
  torso.scale.set(1.06, 1.06, 0.95);

  // Cream chest & cute diamond belly feather speckles
  const belly = new THREE.Mesh(new THREE.OctahedronGeometry(0.25, 0), cream);
  belly.position.set(0, 0.41, 0.18);
  belly.scale.set(0.96, 0.94, 0.52);

  for (const [sx, sy] of [
    [-0.08, 0.48],
    [0.08, 0.48],
    [0, 0.36],
  ]) {
    const speck = new THREE.Mesh(new THREE.OctahedronGeometry(0.035, 0), speckleMat);
    speck.scale.set(1.3, 0.7, 0.4);
    speck.position.set(sx, sy, 0.31);
    group.add(speck);
  }

  // Folded tail feathers behind
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.3, 3), darkFeather);
  tail.position.set(0, 0.24, -0.34);
  tail.rotation.x = -0.95;

  // Resting left folded wing
  const leftWing = new THREE.Mesh(new THREE.OctahedronGeometry(0.19, 0), darkFeather);
  leftWing.scale.set(0.42, 1.15, 0.95);
  leftWing.position.set(-0.35, 0.46, 0.01);
  leftWing.rotation.z = 0.24;

  // Animated waving right wing pivot!
  const waveWingPivot = new THREE.Group();
  waveWingPivot.position.set(0.31, 0.54, 0.04);
  const rightWingBlade = new THREE.Mesh(new THREE.OctahedronGeometry(0.19, 0), darkFeather);
  rightWingBlade.scale.set(0.46, 1.25, 0.85);
  rightWingBlade.position.set(0.12, 0.14, 0.02);
  rightWingBlade.rotation.z = -0.68;
  const wingTip = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.18, 3), plumage);
  wingTip.position.set(0.24, 0.28, 0.03);
  wingTip.rotation.z = -0.68;
  waveWingPivot.add(rightWingBlade, wingTip);
  group.userData.waveWing = waveWingPivot;

  // Little crimson origami bow tie at collar
  const bowGroup = new THREE.Group();
  bowGroup.position.set(0, 0.72, 0.29);
  const bowKnot = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), bowMat);
  const bowLeft = new THREE.Mesh(new THREE.ConeGeometry(0.072, 0.13, 3), bowMat);
  bowLeft.rotation.z = -Math.PI / 2;
  bowLeft.scale.set(1, 1, 0.48);
  bowLeft.position.x = -0.075;
  const bowRight = new THREE.Mesh(new THREE.ConeGeometry(0.072, 0.13, 3), bowMat);
  bowRight.rotation.z = Math.PI / 2;
  bowRight.scale.set(1, 1, 0.48);
  bowRight.position.x = 0.075;
  bowGroup.add(bowKnot, bowLeft, bowRight);

  // Owl head
  const head = new THREE.Group();
  head.position.set(0, 0.94, 0.02);

  const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.31, 0), plumage);
  skull.scale.set(1.12, 0.94, 0.98);

  // Heart-shaped pale facial feather discs & tufted ear plumes
  for (const side of [-1, 1]) {
    const faceDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.04, 6), cream);
    faceDisc.rotation.x = Math.PI / 2;
    faceDisc.position.set(side * 0.125, 0.03, 0.245);

    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.23, 3), darkFeather);
    tuft.position.set(side * 0.24, 0.27, -0.02);
    tuft.rotation.z = -side * 0.42;
    head.add(faceDisc, tuft);
  }

  // Expressive big owl eyes + gleaming round spectacles
  const lensMat = new THREE.MeshStandardMaterial({
    color: '#d8f6ff',
    roughness: 0.15,
    metalness: 0.1,
    transparent: true,
    opacity: 0.28,
  });

  for (const side of [-1, 1]) {
    const eye = makeEye(0.078, 1.08);
    eye.position.set(side * 0.13, 0.04, 0.27);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.017, 5, 14), goldMat);
    rim.position.set(side * 0.13, 0.04, 0.31);
    rim.userData.__origamiStyled = true;

    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.094, 12), lensMat);
    lens.position.set(side * 0.13, 0.04, 0.308);
    lens.userData.__origamiStyled = true;

    head.add(eye, rim, lens);
  }

  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.02), goldMat);
  bridge.position.set(0, 0.055, 0.31);
  head.add(bridge);

  // Cute hooked golden-orange origami beak
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.14, 3), beakMat);
  beak.rotation.x = Math.PI * 0.68;
  beak.position.set(0, -0.035, 0.33);

  // Cute green cashier visor with crisp white headband
  const visorGroup = new THREE.Group();
  visorGroup.position.set(0, 0.18, 0.01);
  visorGroup.rotation.x = 0.06;

  const headband = new THREE.Mesh(
    new THREE.CylinderGeometry(0.305, 0.315, 0.085, 8),
    visorBandMat
  );
  const brim = new THREE.Mesh(
    new THREE.CylinderGeometry(0.29, 0.38, 0.035, 8, 1, false, -Math.PI * 0.36, Math.PI * 0.72),
    visorBrimMat
  );
  brim.position.set(0, -0.02, 0.12);
  brim.rotation.x = 0.24;

  const brimTrim = new THREE.Mesh(
    new THREE.TorusGeometry(0.355, 0.015, 4, 8, Math.PI * 0.7),
    visorBandMat
  );
  brimTrim.rotation.x = Math.PI / 2 + 0.24;
  brimTrim.rotation.z = -Math.PI * 0.35;
  brimTrim.position.set(0, -0.035, 0.13);

  visorGroup.add(headband, brim, brimTrim);
  head.add(skull, beak, visorGroup);

  group.add(torso, belly, tail, leftWing, waveWingPivot, bowGroup, head);

  applyOrigamiStyle(group, ORIGAMI_MODEL_STYLE);
  enableShadows(group, true, true);
  return group;
}

/**
 * Creates charming, unmistakable 3D origami props for all 5 Permit Shop items.
 */
export function createShopItemMesh(itemId: BoardItemId): THREE.Group {
  const group = new THREE.Group();

  if (itemId === 'double_dice') {
    // Pair of cute miniature golden-trimmed origami dice tilted playfully together
    const faceOrder = [3, 4, 2, 5, 1, 6];
    const makeMiniDie = (): THREE.Group => {
      const dieGroup = new THREE.Group();
      const mats = faceOrder.map(
        (num) =>
          new THREE.MeshStandardMaterial({
            map: createDieFaceTexture(num),
            roughness: 0.74,
            metalness: 0.04,
            flatShading: true,
          })
      );
      const cube = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), mats);
      dieGroup.add(cube);

      const goldBeadMat = makeMat('#ffd32a', { metalness: 0.2, roughness: 0.45 });
      for (const cx of [-0.145, 0.145]) {
        for (const cy of [-0.145, 0.145]) {
          for (const cz of [-0.145, 0.145]) {
            const bead = new THREE.Mesh(new THREE.OctahedronGeometry(0.024, 0), goldBeadMat);
            bead.position.set(cx, cy, cz);
            dieGroup.add(bead);
          }
        }
      }
      return dieGroup;
    };

    const dieA = makeMiniDie();
    dieA.position.set(-0.14, 0.22, 0.04);
    dieA.rotation.set(0.34, 0.46, 0.24);

    const dieB = makeMiniDie();
    dieB.position.set(0.16, 0.35, -0.04);
    dieB.rotation.set(-0.38, -0.54, -0.28);

    const starSpark = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.068, 0),
      makeMat('#ffe066', { emissive: '#ffbe0b', emissiveIntensity: 0.75 })
    );
    starSpark.position.set(0.0, 0.58, 0.05);

    group.add(dieA, dieB, starSpark);
  } else if (itemId === 'claw_magnet') {
    // Classic chunky U-shaped red-and-silver origami magnet with sparkly arcs
    const magnetPivot = new THREE.Group();
    magnetPivot.position.set(0, 0.28, 0);
    magnetPivot.rotation.x = -0.2;
    magnetPivot.rotation.z = 0.08;

    const redMat = makeMat('#e63946', { emissive: '#b5172a', emissiveIntensity: 0.12 });
    const silverMat = makeMat('#e2eaf2', { metalness: 0.35, roughness: 0.35 });
    const sparkCyan = makeMat('#56ccf2', { emissive: '#38bdf8', emissiveIntensity: 0.9 });
    const sparkGold = makeMat('#ffe066', { emissive: '#ffbe0b', emissiveIntensity: 0.9 });

    // Bottom U-bend (curved upward)
    const bend = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.072, 5, 10, Math.PI), redMat);
    bend.rotation.z = Math.PI;
    bend.position.y = -0.02;

    // Two chunky red arms + gleaming silver pole tips
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.22, 0.125), redMat);
      arm.position.set(side * 0.165, 0.08, 0);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.132, 0.115, 0.132), silverMat);
      tip.position.set(side * 0.165, 0.245, 0);
      magnetPivot.add(arm, tip);
    }

    // Crackling magnetic spark arc & floating star sparks between the poles
    const bolt1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.03), sparkCyan);
    bolt1.position.set(-0.055, 0.34, 0.01);
    bolt1.rotation.z = 0.42;
    const bolt2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.03), sparkCyan);
    bolt2.position.set(0.055, 0.34, -0.01);
    bolt2.rotation.z = -0.42;

    const sparkCenter = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), sparkGold);
    sparkCenter.position.set(0, 0.39, 0.02);
    const sparkL = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 0), sparkCyan);
    sparkL.position.set(-0.11, 0.42, 0.03);
    const sparkR = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 0), sparkGold);
    sparkR.position.set(0.11, 0.43, -0.02);

    magnetPivot.add(bend, bolt1, bolt2, sparkCenter, sparkL, sparkR);
    group.add(magnetPivot);
  } else if (itemId === 'tax_audit') {
    // Wooden clipboard with cream paper form & big red wax stamp
    const boardGroup = new THREE.Group();
    boardGroup.position.set(0, 0.3, 0);
    boardGroup.rotation.x = -0.25;
    boardGroup.rotation.z = -0.06;

    const woodMat = makeMat('#a86834');
    const paperMat = makeMat('#fffaf0');
    const clipMat = makeMat('#ffd166', { metalness: 0.25, roughness: 0.38 });
    const inkMat = makeMat('#3b4c5e');
    const headerMat = makeMat('#2b7a78');
    const waxMat = makeMat('#d90429', { emissive: '#9b001d', emissiveIntensity: 0.25 });

    const board = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.54, 0.044), woodMat);
    const paper = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.44, 0.018), paperMat);
    paper.position.set(0, -0.015, 0.028);

    // Metallic brass clipboard clip at top
    const clipBar = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.075, 0.055), clipMat);
    clipBar.position.set(0, 0.24, 0.032);
    const clipRing = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.014, 4, 8), clipMat);
    clipRing.position.set(0, 0.295, 0.032);

    // Crisp printed form lines
    const header = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.01), headerMat);
    header.position.set(0, 0.145, 0.04);
    boardGroup.add(board, paper, clipBar, clipRing, header);

    for (let i = 0; i < 4; i++) {
      const w = i === 3 ? 0.14 : 0.26;
      const line = new THREE.Mesh(new THREE.BoxGeometry(w, 0.022, 0.008), inkMat);
      line.position.set(i === 3 ? -0.06 : 0, 0.075 - i * 0.065, 0.04);
      boardGroup.add(line);
    }

    // Big red wax stamp + twin ribbons on lower-right corner
    const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.1, 0.032, 8), waxMat);
    wax.rotation.x = Math.PI / 2;
    wax.position.set(0.09, -0.13, 0.046);
    const waxEmboss = new THREE.Mesh(new THREE.OctahedronGeometry(0.038, 0), makeMat('#ff6b6b'));
    waxEmboss.scale.set(1, 1, 0.45);
    waxEmboss.position.set(0.09, -0.13, 0.066);

    const ribbonL = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.1, 0.012), waxMat);
    ribbonL.position.set(0.06, -0.22, 0.038);
    ribbonL.rotation.z = -0.22;
    const ribbonR = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.1, 0.012), waxMat);
    ribbonR.position.set(0.12, -0.22, 0.038);
    ribbonR.rotation.z = 0.22;

    boardGroup.add(wax, waxEmboss, ribbonL, ribbonR);
    group.add(boardGroup);
  } else if (itemId === 'swap_whistle') {
    // Gleaming golden brass coach whistle with sky-blue ribbon lanyard
    const whistleGroup = new THREE.Group();
    whistleGroup.position.set(0, 0.28, 0);
    whistleGroup.rotation.y = 0.35;

    const brassMat = makeMat('#ffd166', {
      emissive: '#f59e0b',
      emissiveIntensity: 0.22,
      metalness: 0.3,
      roughness: 0.32,
    });
    const darkBrass = makeMat('#b87d14', { metalness: 0.25, roughness: 0.4 });
    const ventMat = makeMat('#241c15');
    const ribbonMat = makeMat('#56ccf2', { emissive: '#2d9cdb', emissiveIntensity: 0.15 });

    // Main faceted brass barrel
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.16, 8), brassMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(-0.07, 0.02, 0);

    // Side brass trim caps
    for (const sz of [-0.082, 0.082]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.018, 8), darkBrass);
      cap.rotation.x = Math.PI / 2;
      cap.position.set(-0.07, 0.02, sz);
      whistleGroup.add(cap);
    }

    // Tapered mouthpiece + dark air slot cutout
    const spout = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.095, 0.13), brassMat);
    spout.position.set(0.13, 0.09, 0);
    spout.rotation.z = 0.18;

    const airSlot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.032, 0.09), ventMat);
    airSlot.position.set(0.04, 0.145, 0);

    // Eyelet ring + flowing sky-blue origami lanyard loop
    const eyelet = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.016, 5, 10), darkBrass);
    eyelet.position.set(-0.24, 0.05, 0);

    const lanyard = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.028, 4, 12), ribbonMat);
    lanyard.scale.set(1.2, 0.72, 0.75);
    lanyard.position.set(-0.05, -0.09, -0.08);
    lanyard.rotation.x = 0.55;
    lanyard.rotation.y = -0.25;

    const clasp = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), brassMat);
    clasp.position.set(-0.21, 0.02, -0.02);

    whistleGroup.add(barrel, spout, airSlot, eyelet, lanyard, clasp);
    group.add(whistleGroup);
  } else {
    // 'requisition_order': fancy rolled parchment decree tied with red ribbon & golden seal!
    const scrollGroup = new THREE.Group();
    scrollGroup.position.set(0, 0.3, 0);
    scrollGroup.rotation.z = 0.32;
    scrollGroup.rotation.y = 0.18;

    const parchment = makeMat('#f8ebd0');
    const parchmentInner = makeMat('#d7be92');
    const rodGold = makeMat('#ffd166', { metalness: 0.25, roughness: 0.38 });
    const ribbonRed = makeMat('#d90429', { emissive: '#8d021f', emissiveIntensity: 0.16 });
    const sealGold = makeMat('#ffd700', {
      emissive: '#ffaa00',
      emissiveIntensity: 0.42,
      metalness: 0.3,
      roughness: 0.3,
    });

    // Main rolled parchment tube
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.56, 8), parchment);
    roll.rotation.z = Math.PI / 2;

    // Inner spiral core peeking at ends + ornate gold scroll rod & finials
    const innerCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075, 0.075, 0.59, 8),
      parchmentInner
    );
    innerCore.rotation.z = Math.PI / 2;

    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.72, 6), rodGold);
    rod.rotation.z = Math.PI / 2;

    for (const sx of [-0.37, 0.37]) {
      const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.058, 0), rodGold);
      finial.position.x = sx;
      scrollGroup.add(finial);
    }

    // Crimson ribbon band + two crisp folded ribbon tails
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.132, 0.09, 8), ribbonRed);
    band.rotation.z = Math.PI / 2;

    const tailL = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.16, 0.014), ribbonRed);
    tailL.position.set(-0.04, -0.16, 0.09);
    tailL.rotation.z = -0.3;
    const tailR = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.16, 0.014), ribbonRed);
    tailR.position.set(0.04, -0.16, 0.09);
    tailR.rotation.z = 0.3;

    // Gleaming golden royal wax seal stamped right in front!
    const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.094, 0.036, 6), sealGold);
    seal.rotation.x = Math.PI / 2;
    seal.position.set(0, 0, 0.135);
    const sealGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), makeMat('#fff4a3', {
      emissive: '#ffd32a',
      emissiveIntensity: 0.7,
    }));
    sealGem.scale.set(1, 1, 0.5);
    sealGem.position.set(0, 0, 0.16);

    scrollGroup.add(roll, innerCore, rod, band, tailL, tailR, seal, sealGem);
    group.add(scrollGroup);
  }

  applyOrigamiStyle(group, ORIGAMI_MODEL_STYLE);
  enableShadows(group, true, true);
  return group;
}
