import type { Skin } from './petSkin';
import { STRIDE } from './petGait';

type Outfit = Exclude<Skin, 'cloud'>;
type Brush = CanvasRenderingContext2D;
export interface SkinRig { bear: HTMLImageElement; penguin: HTMLImageElement; sakura: HTMLImageElement; space: HTMLImageElement; books: HTMLImageElement; bearPoses: HTMLImageElement; heads: HTMLImageElement; suits: HTMLImageElement; profile: HTMLImageElement }
const slots = { bear: 0, penguin: 1, sakura: 2, space: 3 };
const centers = [177, 526, 879, 1241];
const suitX = [5, 314, 625, 944];
const armX = [159, 468, 781, 1093];
const tau = Math.PI * 2;
const { sin, cos, PI } = Math;

export async function loadRig(): Promise<SkinRig> {
  const [bear, penguin, sakura, space, books, bearPoses, heads, suits, profile] = await Promise.all(['bear','penguin','sakura','space','books','bearPoses','heads','suits','profile'].map(async name => {
    const img = new Image();
    img.src = './ice/skins/' + name + '.webp';
    await img.decode();
    return img;
  }));
  return { bear, penguin, sakura, space, books, bearPoses, heads, suits, profile };
}

function smooth(x: number) {
  const t = Math.min(1,Math.max(0,x));
  return t*t*(3-2*t);
}

function sparkle(c: Brush, x: number, y: number, size: number) {
  c.save();
  c.translate(x,y);
  c.scale(size,size);
  c.fillStyle = '#ffca59';
  c.beginPath();
  for (let i=0; i<10; i++) {
    const a = i*PI/5-PI/2;
    const r = i%2 ? .47 : 1;
    c.lineTo(r*cos(a),r*sin(a));
  }
  c.closePath();
  c.fill();
  c.restore();
}

function blossom(c: Brush, x: number, y: number, a: number, scale: number) {
  c.save();
  c.translate(x,y);
  c.rotate(a);
  c.scale(scale,scale);
  for (let i=0; i<5; i++) {
    c.rotate(tau/5);
    dot(c,0,-6,4.6,6.5,'#ee92ac');
    dot(c,0,-5.5,3.9,5.8,'#ffd2de');
  }
  dot(c,0,0,3,3,'#ffbb5a');
  c.restore();
}

export function relaxedArm(a: number, side: number) {
  const shoulder = 31.5 + side*.4;
  const angle = -.37 + side*.034 - .021*sin(a + side*.45);
  const wrist = .095 + side*.028 + .022*sin(a-.65 + side*.35);
  return { shoulder, angle, bend: wrist-angle, drop: side*1.3 + .65*sin(a-.6) };
}

function dot(c: Brush, x: number, y: number, w: number, h: number, color: string) {
  c.beginPath();
  c.ellipse(x, y, w, h, 0, 0, tau);
  c.fillStyle = color;
  c.fill();
}

// The forearm follows the upper arm. Blend the joint over a short sleeve section.
// Coordinates start at the shoulder, so a raised mitten never stretches the face.
function sleeve(c: Brush, rig: SkinRig, slot: number, x: number, y: number, angle: number, bend: number, rest = 0) {
  c.save();
  c.translate(x,y);
  c.rotate(angle);
  c.scale(1-.06*rest,1+.09*rest);
  const width = slot === 0 ? 32 : 28;
  let px = 0, py = 0;
  for (let v = -12; v < 54;) {
    const end = v < 0 ? 0 : v < 14 ? 14 : v < 30 ? v + 2 : 54;
    const h = end - v;
    const t = Math.min(1, Math.max(0, ((v + end) / 2 - 14) / 16));
    const turn = bend * t * t * (3 - 2*t);
    c.save();
    c.translate(px,py);
    c.rotate(turn);
    const top = v < 0 ? -12 : 0;
    c.beginPath();
    c.rect(-width / 2, top - .8, width, h + 1.6);
    c.clip();
    c.drawImage(rig.suits,armX[slot]-81,804,162,360,-width/2,top-v-12,width,66);
    c.restore();
    if (v >= 0) { px -= h * sin(turn); py += h * cos(turn); }
    v = end;
  }
  c.restore();
}

function run(c: Brush, rig: SkinRig, slot: number, frame: number) {
  const a = frame % STRIDE / STRIDE * tau;
  const hip = 208 + 5.5 * cos(a*2-1.25);
  const x = centers[slot];
  c.save();
  c.translate(67,hip);
  if (frame >= STRIDE) { c.translate(10,0); c.scale(-1,1); }
  sleeve(c,rig,slot,12,-49,.4-.79*cos(a-.15),-1.02);
  for (const side of [-1,1]) {
    const b = a + (side < 0 ? PI : 0);
    const lift = Math.max(0,-sin(b+.65));
    c.save();
    c.translate(0,-15*lift);
    c.rotate(-.44*cos(b-.2)+.43*lift);
    if (side < 0) c.filter = 'brightness(86%)';
    c.drawImage(rig.profile,x-74,412,157,126,-32,-16,70,79);
    c.restore();
  }
  c.save();
  c.rotate(.14);
  c.beginPath(); c.roundRect(-33,-76,69,93,23); c.clip();
  c.drawImage(rig.suits,suitX[slot],249,230,310,-35,-77,74,93);
  c.restore();
  sleeve(c,rig,slot,-6,-49,.5+.66*cos(a-.16),-.95-.18*sin(a));
  c.translate(6,-60);
  c.rotate(.045+.019*sin(a*2));
  c.drawImage(rig.profile,x-160,0,320,282,-66,-127,132,132);
  c.restore();
}

export function pose(motion: string, frame: number, reduced: boolean) {
  const f = reduced ? 0 : frame;
  const idle = motion === 'idle';
  const a = tau * f / (idle ? 48 : 72);
  const sleepy = idle && f >= 48 ? sin(PI * (f-48)/23) ** 2 : 0;
  const jump = motion === 'jump' ? sin(PI*f/17) ** 2 : 0;
  const cheer = motion === 'celebrate' ? sin(a*2) ** 2 : 0;
  const nod = motion === 'nod' && f < 36 ? sin(a*2) ** 2 : 0;
  const blink = Math.max(0,1-Math.abs(f-(idle ? 22 : 43))/2.5);
  const happy = jump > .28 || cheer > .4 || nod > .65;
  const think = motion === 'think', question = motion === 'question', read = motion === 'read';
  const rise = 14*jump+14*cheer;
  const tilt = think ? -.085+.025*sin(a) : question ? .083*cos(a) : motion === 'listen' ? .07+.019*sin(a) : .012*sin(a);
  const gaze = read ? 3*sin(a*3) : think ? -2 : motion === 'eye' ? 3*sin(a) : 0;
  const mouth = motion === 'talk' ? .15+.85*Math.abs(sin(a*5)*cos(a*2)) : question ? .44 : happy ? .9 : 0;
  return { a, rise, tilt, gaze, lookY: 0, mouth, happy, think, question, read, jump, cheer,
    closed: Math.max(blink,sleepy,happy ? 1 : 0),
    dip: 7*nod+6*sleepy+(read ? 4+sin(2*a) : 0)+1.45*sin(a) };
}

function face(c: Brush, p: ReturnType<typeof pose>) {
  const ink = '#24233d';
  c.lineCap = 'round';
  for (const sign of [-1,1]) {
    const x = sign*18+p.gaze, y = p.read ? 2 : p.think ? -1.6 : p.lookY;
    if (p.closed > .72) {
      c.strokeStyle = ink;
      c.lineWidth = 2.7;
      c.beginPath();
      c.moveTo(x-5.4,y+1);
      c.quadraticCurveTo(x,y+(p.happy ? -5 : 5),x+5.4,y+1);
      c.stroke();
    } else {
      const h = 7*(1-p.closed);
      dot(c,x,y,6.5,h,ink);
      dot(c,x,y+h*.45,4,h*.36,'#3e4061');
      dot(c,x+1.7,y-h*.38,1.85,h*.26,'white');
    }
    dot(c,sign*26,8,1.35,1.1,'#fff2ee');
  }
  c.strokeStyle = '#ac4541';
  c.lineWidth = 1.4;
  if (p.mouth) {
    dot(c,0,8,3.4+2*p.mouth,1+5*p.mouth,'#a4383a');
    dot(c,0,9+1.6*p.mouth,2.4+1.4*p.mouth,2.9*p.mouth,'#fc8983');
  } else {
    c.beginPath();
    c.moveTo(-5,6);
    c.quadraticCurveTo(-3,10,0,6.5);
    c.quadraticCurveTo(3,10,5,6);
    c.stroke();
  }
}

// Shoulder spacing, joint heights and reach follow each costume's seams.
// Keep the run rig independent: it uses the profile drawings.
const fit = {
  bear:    { shoulder: 31, seam: 28, reach: .92, chin: 1.47, jump: 12 },
  penguin: { shoulder: 29, seam: 30, reach: .96, chin: 1.49, jump: 16 },
  sakura:  { shoulder: 32, seam: 29, reach: .94, chin: 1.54, jump: 11 },
  space:   { shoulder: 33, seam: 32, reach: .90, chin: 1.36, jump: 14 }
};

export function usesPortrait(motion: string, skin: Skin) {
  if (skin === 'cloud') return motion === 'hello';
  return motion === 'idle' || motion === 'eye' || motion === 'hello';
}

// Anchors are in the original 480 px high wardrobe artwork. Hands, props and
// sleeves that are not moving stay in the same layer as the body.
const portraits = {
  cloud:   { x:166, foot:438, scale:.535, eyes:[[135,171],[207,173]] },
  bear:    { x:154, foot:464, scale:.505, eyes:[[122,174]] },
  penguin: { x:184, foot:469, scale:.472, eyes:[[148,183],[221,183]] },
  sakura:  { x:142, foot:464, scale:.51, eyes:[[105,172],[179,170]] },
  space:   { x:184, foot:471, scale:.49, eyes:[[148,183],[221,183]] }
};

function piece(c: Brush, img: HTMLImageElement, path: Path2D, x: number, y: number, angle: number) {
  c.save();
  c.translate(x,y);
  c.rotate(angle);
  c.translate(-x,-y);
  c.clip(path);
  c.drawImage(img,0,0);
  c.restore();
}

function without(c: Brush, img: HTMLImageElement, path: Path2D) {
  c.save();
  const rest = new Path2D();
  rest.rect(-5,-5,380,490);
  rest.addPath(path);
  c.clip(rest,'evenodd');
  c.drawImage(img,0,0);
  c.restore();
}

function paws(c: Brush, img: HTMLImageElement, t: number, amount: number) {
  // The cuffs stay attached to the elbows. Rotate each paw about its own
  // cuff with a slight delay, keeping the pads facing the viewer.
  c.drawImage(img,0,0);
  for (const side of [-1,1]) {
    const x = side < 0 ? 76 : 232;
    const phase = 2.25*t*tau + side*.83;
    const angle = side*amount*(.06+.32*sin(phase));
    const paw = new Path2D();
    paw.ellipse(x,228,33,31,0,0,tau);
    c.save();
    c.translate(x,230);
    c.rotate(angle);
    c.translate(-x,-230);
    c.clip(paw);
    c.drawImage(img,0,0);
    c.restore();
  }
}

export function paintPortrait(c: Brush, img: HTMLImageElement, skin: Skin, motion: string, frame: number, reduced: boolean, rig?: SkinRig) {
  const model = portraits[skin];
  const hello = motion === 'hello' && !reduced && (skin === 'cloud' || !!rig);
  const t = hello ? frame/71 : 0;
  const amount = smooth(t*6)*smooth((1-t)*5);
  const sway = (cycles: number) => amount*sin(tau*cycles*t);
  const breath = reduced ? 0 : sin(tau*frame/(motion === 'idle' ? 48 : 72));
  c.save();
  dot(c,72,268,45,4,'rgba(40,69,113,.14)');
  c.translate(72,268);
  c.scale(model.scale,model.scale*(1+.004*breath));
  c.translate(-model.x,-model.foot);
  if (hello && skin === 'cloud') {
    const sleeve = new Path2D('M57 203 C57 180 88 181 95 197 L108 199 Q112 220 124 241 Q123 265 103 274 Q72 265 58 224Z');
    without(c,img,sleeve);
    c.save();
    c.clip(sleeve);
    c.save();
    c.clip(new Path2D('M58 181 L91 181 L93 206 L70 206 Q57 201 58 181Z'));
    c.drawImage(img,61,153,27,30,56,181,36,26);
    c.restore();
    dot(c,86,202,15,15,'#e7b29f');
    c.restore();
    c.save(); c.clip(sleeve); c.drawImage(img,93,202,16,45,79,198,33,53); c.restore();
    dot(c,103,247,19,24,'#6293df');
    piece(c,img,sleeve,101,251,.205*sway(2.6));
  } else if (hello && skin === 'bear') {
    paws(c,img,t,amount);
  } else if (hello && skin === 'penguin') {
    const wing = new Path2D('M55 256 L110 258 L148 276 Q132 310 115 358 L55 365Z');
    without(c,img,wing);
    c.save(); c.clip(wing);
    c.clip(new Path2D('M89 249 L156 249 L157 360 L95 360 Q107 311 122 288Z'));
    c.fillStyle='#272e50';
    c.fillRect(92,250,60,112);
    c.drawImage(img,100,365,21,22,95,300,30,60);
    c.clip(new Path2D('M167 264 Q144 303 126 365 L165 366Z'));
    c.drawImage(img,146,301,18,54,127,263,30,104);
    c.restore();
    c.save();
    c.translate(125,278);
    c.scale(1.94,1.76);
    sleeve(c,rig!,1,0,0,1.98+.22*sway(3),.62+.14*sway(3));
    c.restore();
  } else if (hello && skin === 'space') {
    const arm = new Path2D('M52 258 L109 259 L134 266 L116 309 L105 362 L48 362Z');
    without(c,img,arm);
    c.save(); c.clip(arm);
    c.clip(new Path2D('M110 260 L135 260 L125 344 L98 362Z'));
    c.drawImage(img,109,312,21,44,96,278,38,85);
    c.restore();
    c.save();
    c.translate(119,278);
    c.scale(1.99,1.92);
    sleeve(c,rig!,3,0,0,2.07+.12*amount,.79+.41*amount+.16*sway(2));
    c.restore();
  } else if (hello && skin === 'sakura') {
    const arm = new Path2D('M37 233 L87 233 L99 251 L117 258 L142 272 L140 308 Q115 316 91 315 L41 322Z');
    without(c,img,arm);
    c.save(); c.clip(arm);
    c.clip(new Path2D('M85 241 L150 246 L150 327 L61 333 Q73 301 73 281Z'));
    c.drawImage(rig!.suits,659,337,112,70,65,243,80,81);
    c.drawImage(img,119,319,20,22,119,298,21,22);
    c.restore();
    c.save();
    c.translate(93,269);
    c.scale(1.91,1.8);
    sleeve(c,rig!,2,0,0,2.36+.07*sway(2),.75+.31*sway(2.2));
    c.restore();
    const flower = new Path2D('M94 242 Q97 218 123 218 Q142 188 163 222 Q207 224 174 259 Q176 290 141 273 Q100 289 106 259Z');
    piece(c,img,flower,141,257,0);
  } else c.drawImage(img,0,0);

  const blink = reduced ? 0 : Math.max(0,1-Math.abs(frame-(hello ? 38 : 22))/2);
  if (blink > .4) {
    for (const [x,y] of model.eyes) {
      c.save();
      const skinTone = c.createLinearGradient(x,y-16,x,y+16);
      skinTone.addColorStop(0,'#f3cbbd');
      skinTone.addColorStop(1,'#ffdbd1');
      c.fillStyle = skinTone;
      c.beginPath(); c.ellipse(x,y,14.5,15.6,0,0,tau); c.fill();
      c.beginPath();
      c.moveTo(x-11,y+2);
      c.quadraticCurveTo(x,y-11,x+11,y+2);
      c.lineWidth = 5; c.strokeStyle = '#29233e'; c.lineCap = 'round'; c.stroke();
      c.restore();
    }
  }
  c.restore();
}

export function readingBeat(frame: number, reduced: boolean) {
  const f = reduced ? 0 : frame % 72;
  const turn = smooth((f-51)/18);
  const line = f < 26 ? f : f - 26;
  const gaze = f < 51 ? -3 + 6*smooth(line/22) : 3 - 6*turn;
  return { turn, gaze };
}

// Coordinates of the spine and top page edge in each painted book.
const books = [
  [329,596,279,210,153,72], [924,596,287,218,145,72],
  [335,1225,848,775,139,667], [923,1225,861,793,144,666]
];

function readBook(c: Brush, rig: SkinRig, slot: number, p: ReturnType<typeof pose>, frame: number, reduced: boolean) {
  const [x,foot,spine,edge,half,neck] = books[slot];
  const { turn, gaze } = readingBeat(frame,reduced);
  const curl = sin(PI*turn);
  const scale = 137/(foot-neck);
  p.gaze = gaze;
  p.tilt = gaze*.012;
  p.dip = 5 + 1.4*sin(p.a*2) - 2*curl;
  p.closed = reduced ? 0 : Math.max(0,1-Math.abs(frame-25)/2);
  c.save();
  c.scale(scale,scale);
  c.translate(-x,-foot);
  c.drawImage(rig.books,x-256,neck-12,512,foot-neck+18,x-256,neck-12,512,foot-neck+18);
  if (turn > 0 && turn < 1) {
    // The page pivots around the binding. Its free corner leads the lower
    // edge and the changing curvature reveals the underside.
    c.translate(x,spine);
    const u = cos(PI*turn);
    const tip = half*u + 32*curl;
    const h = edge-spine;
    const lift = 54*curl;
    const sheet = new Path2D();
    sheet.moveTo(0,0);
    sheet.bezierCurveTo(tip*.09+18*curl,-32-lift*.44,tip*.64+21*curl,h-lift,tip,h-lift);
    sheet.quadraticCurveTo(tip-45*curl,h-lift+6,tip*.94-65*curl,h-lift*.68+26);
    sheet.bezierCurveTo(tip*.56-32*curl,h-lift*.84+28,tip*.14-16*curl,-17-lift*.24,0,5);
    sheet.closePath();
    c.shadowColor = 'rgba(53,31,22,.25)';
    c.shadowBlur = 2;
    c.shadowOffsetY = 1;
    const paper = c.createLinearGradient(0,0,tip,h-lift);
    paper.addColorStop(0,'#dbc3a7');
    paper.addColorStop(.42,'#fffefa');
    paper.addColorStop(1,'#fff1d9');
    c.fillStyle = paper;
    c.fill(sheet);
  }
  c.restore();
}

export function bearPose(motion: string) {
  switch (motion) {
    case 'think': return 1;
    case 'talk': return 2;
    case 'question': return 3;
    case 'jump': case 'celebrate': return 4;
    case 'signature': return 5;
    default: return 0;
  }
}

// Full shoulder-to-paw silhouettes keep the elbow inside the teddy costume.
function teddy(c: Brush, rig: SkinRig, motion: string, p: ReturnType<typeof pose>, front: boolean) {
  const id = bearPose(motion);
  const x = [280,763,1236,280,763,1236][id];
  const foot = id < 3 ? 467 : 985;
  const s = .296;
  c.save();
  c.scale(s,s);
  c.translate(-x,-foot);
  const body = () => {
    // Keep the crop inside this cell, including at the top of the atlas.
    const y = Math.max(0,foot-480);
    c.drawImage(rig.bearPoses,x-220,y,460,foot+7-y,x-220,y,460,foot+7-y);
  };
  const limbs: [Path2D, number, number, number][] = [];
  if (id === 2) {
    limbs.push([new Path2D('M1316 79 L1356 38 H1475 V214 H1363 L1324 175Z'),
      1334,146,.11*sin(3*p.a)+.055*sin(5*p.a)]);
  } else if (id === 3) {
    limbs.push([new Path2D('M180 585 H60 V723 H161 L192 685Z'),171,651,.14*sin(p.a*2)]);
    limbs.push([new Path2D('M376 583 H499 V725 H403 L363 681Z'),392,650,-.14*sin(p.a*2-.65)]);
  } else if (id === 4) {
    const reach = p.jump*.14 + p.cheer*.18;
    limbs.push([new Path2D('M707 550 L665 503 H542 V634 L637 695 L687 676Z'),668,623,reach]);
    limbs.push([new Path2D('M819 550 L861 503 H988 V636 L890 697 L842 677Z'),861,623,-reach]);
  }
  if (!front) {
    const mask = new Path2D();
    mask.rect(x-220,0,460,1024);
    for (const [path] of limbs) mask.addPath(path);
    c.save();
    c.clip(mask,'evenodd');
    body();
    c.restore();
  }
  if (!front || id === 4) {
    for (const [path,px,py,rotation] of limbs) {
      c.save();
      c.translate(px,py);
      c.rotate(rotation);
      c.translate(-px,-py);
      c.clip(path);
      body();
      c.restore();
    }
  }
  if (front && id === 1) {
    c.beginPath();
    c.ellipse(751,82,39,41,.47,0,tau);
    c.clip();
    body();
  }
  c.restore();
}

export function paintSkin(c: Brush, rig: SkinRig, skin: Outfit, motion: string, frame: number, reduced: boolean) {
  if (usesPortrait(motion,skin)) {
    paintPortrait(c,rig[skin],skin,motion,frame,reduced,rig);
    return;
  }
  const slot = slots[skin];
  const cut = fit[skin];
  const special = motion === 'signature' && !reduced;
  const t = special ? frame/59 : 0;
  const amount = smooth(t*4)*smooth((1-t)*4);
  const wave = sin(tau*t*2)*amount;
  const p = special ? pose('idle',32,false) : pose(motion,frame,reduced);
  p.rise += (cut.jump-14)*p.jump;
  let rock = 0;
  const starX = 52*cos(PI*t);
  if (special) {
    if (skin === 'bear') {
      p.dip += 5*amount + 1.5*wave;
      p.tilt += .05*wave;
      p.happy = true;
      p.closed = smooth((t-.2)*7)*smooth((.8-t)*7);
    } else if (skin === 'penguin') {
      rock = .021*wave;
      p.tilt += .044*wave;
      p.rise += 3*amount*Math.abs(sin(tau*t*2));
      p.mouth = .55*amount;
      p.gaze = 2*wave;
    } else if (skin === 'sakura') {
      p.gaze = 2.5*amount;
      p.lookY = amount*(4*smooth(t/.65)-2);
      p.tilt += .07*amount;
      p.dip += 4*smooth((t-.54)*6)*amount;
      p.happy = true;
      p.closed = smooth((t-.63)*16)*smooth((.83-t)*16);
    } else {
      p.rise = 14*sin(PI*t)**2;
      p.gaze = starX*.06*amount;
      p.lookY = -1.9*amount;
      p.tilt -= .06*wave;
      rock = .018*wave;
      p.mouth = .45*amount;
    }
  }
  c.save();
  dot(c,72,268,45-p.rise*.55,4,'rgba(40,69,113,.14)');
  if (motion === 'walk' && !reduced && frame < STRIDE*2) {
    run(c,rig,slot,frame);
    c.restore();
    return;
  }
  c.translate(72,268-p.rise);
  if (rock) c.rotate(rock);
  const bodyY = -140 + p.dip*.45;
  if (skin === 'bear' && motion === 'listen') {
    p.tilt = .046*sin(p.a+.45);
    p.dip += 2.2*sin(p.a*2);
  }
  if (p.read) readBook(c,rig,slot,p,frame,reduced);
  else if (skin === 'bear') teddy(c,rig,motion,p,false);
  else c.drawImage(rig.suits,suitX[slot],249,300,476,-42,bodyY,84,-bodyY);
  const arm = (side: number) => {
    if (skin === 'bear' || p.read) return;
    const chin = p.think && side === 1;
    const raised = motion === 'celebrate' || (p.question && side === -1);
    if (!chin && !raised && !p.read) {
      const { shoulder,angle,bend,drop } = relaxedArm(p.a,side);
      const lift = p.jump;
      const swing = angle*(1-lift) - .62*lift;
      const rest = 1-lift;
      const x = side * (shoulder*rest + 32*lift);
      const y = bodyY + 27 + (3+drop)*rest;
      c.save();
      c.translate(x+side*2,y+29);
      c.scale(1,2.25);
      const shade = c.createRadialGradient(0,0,0,0,0,15);
      shade.addColorStop(0,'rgba(57,34,51,.25)');
      shade.addColorStop(1,'rgba(57,34,51,0)');
      c.fillStyle = shade;
      c.globalAlpha = rest;
      c.fillRect(-15,-15,30,30);
      c.restore();
      if (skin === 'penguin' && special) {
        const flap = amount*(.435+.25*sin(tau*t*3+side*.3));
        sleeve(c,rig,slot,x-side*flap*14,y,side*(angle-flap),side*(bend-.17*flap),1-flap*.45);
      } else if (skin === 'sakura' && special && side === 1) {
        const reach = smooth((t-.15)*3)*smooth((1-t)*5);
        sleeve(c,rig,slot,x,y,swing+.39*reach,bend+.66*reach,1-.32*reach);
      } else if (skin === 'space' && special) {
        const float = amount*(.34+.16*side*cos(PI*t));
        sleeve(c,rig,slot,x-side*float*12,y,side*(angle-float),side*(bend-.35*float),1-.5*float);
      } else {
        sleeve(c,rig,slot,x,y,side*swing,side*(bend*rest+.38*lift),rest);
      }
      return;
    }
    const waveAngle = raised ? .27*sin(p.a*3+side*.4) : 0;
    const swing = chin ? cut.chin : -2.76+waveAngle;
    const bend = chin ? 1.1+.06*sin(p.a) : -.4;
    c.save();
    c.translate(side*cut.shoulder,bodyY+cut.seam);
    c.scale(cut.reach,cut.reach);
    sleeve(c,rig,slot,0,0,side*swing,side*bend);
    c.restore();
  };
  if (!p.question && motion !== 'celebrate') arm(-1);
  if (!p.think && motion !== 'celebrate') arm(1);
  c.save();
  c.translate(0,-124+p.dip);
  c.rotate(p.tilt);
  const bottom = slot === 3 ? 12 : 11;
  c.drawImage(rig.heads,slot%2 ? 615 : 0,slot<2 ? 0 : 620,slot%2 ? 639 : 615,slot<2 ? 617 : 634,-65,bottom-133,130,133);
  c.translate(slot === 3 ? -1 : 0,bottom-37);
  face(c,p);
  c.restore();
  if (skin === 'bear' && !p.read) teddy(c,rig,motion,p,true);
  if (p.question || motion === 'celebrate') arm(-1);
  if (p.think || motion === 'celebrate') arm(1);
  if (special && skin === 'space') {
    sparkle(c,starX,-202-24*sin(PI*t),10*amount);
    sparkle(c,starX+9,-188-24*sin(PI*t),4*amount);
  } else if (special && skin === 'sakura') {
    const fall = smooth(t/.65);
    blossom(c,49-40*smooth((fall-.54)/.46)+6*sin(tau*t*2)*(1-fall),-217+138*fall,fall*4,amount);
  }
  if (p.question || p.think) {
    c.fillStyle = '#4165a0';
    c.strokeStyle = '#fff';
    c.lineWidth = 4;
    c.font = 'bold 30px sans-serif';
    const mark = p.question ? '?' : '…';
    const y = -220+2*sin(p.a*2);
    c.strokeText(mark,34,y);
    c.fillText(mark,34,y);
  }
  c.restore();
}
