import type { SceneSkin } from './sceneSkin';
import { STRIDE } from './petGait';
import { page, pose, readingBeat, smooth } from './skinMotion';

export type SpriteName = 'hello' | 'idle' | 'listen' | 'think' | 'talk' | 'nod' | 'read' | 'question' | 'eye' | 'walk' | 'celebrate' | 'jump' | 'signature';
type Brush = CanvasRenderingContext2D;
const { PI, sin, cos } = Math;
const tau = PI*2;
const pulse = (x: number, a: number, b: number, c: number, d: number) =>
  smooth((x-a)/(b-a)) * (1-smooth((x-c)/(d-c)));

// Source rectangles in the 1254px study costume sheet. The two outfits
// share a skeleton, with the origin at the midpoint between the shoes.
const parts = {
  reading: { head:[99,6,494,461], coat:[42,504,373,343], arm:[457,525,147,321], leg:[81,895,219,341] },
  coach: { head:[644,6,518,461], coat:[638,504,387,343], arm:[1049,525,161,321], leg:[946,895,228,341] }
} as const;
type Rect = readonly [number,number,number,number];

// Preserve the two portraits' different expressions at rest. The gaze moves
// inside the frames and the catchlight follows the upper lid during a blink.
function expression(c: Brush, p: ReturnType<typeof pose>, reader:boolean, smile:number) {
  const x=p.gaze*.82, y=p.lookY*.8;
  for (const side of [-1,1]) {
    c.save();
    c.translate(18*side+x,y);
    c.lineCap='round';
    if (p.closed>.77) {
      c.strokeStyle='#2a2439'; c.lineWidth=2.35;
      c.beginPath(); c.moveTo(-5.4,0);
      c.quadraticCurveTo(0,p.happy?-5:4.5,5.4,0); c.stroke();
    } else {
      c.scale(1,1-p.closed);
      const ink=c.createLinearGradient(0,-7,0,7);
      ink.addColorStop(0,'#19182c'); ink.addColorStop(.54,'#292940'); ink.addColorStop(1,'#474867');
      c.fillStyle=ink;
      c.beginPath(); c.ellipse(0,0,6.6,7.25,0,0,tau); c.fill();
      c.strokeStyle='#211e34'; c.lineWidth=.65; c.stroke();
      c.fillStyle='#fff';
      c.beginPath(); c.arc(2.35,-3.3,1.8,0,tau); c.fill();
    }
    c.restore();
    c.fillStyle='rgba(255,245,236,.92)';
    c.beginPath(); c.ellipse(side*25,8,1.55,1.25,0,0,tau); c.fill();
  }
  c.save();
  c.translate(x*.22,9.7+y*.25);
  const open=p.mouth;
  const width=(reader?1.85:3.8)+(reader?3.5:2.8)*open;
  const h=(reader?2:.35)+open*(reader?3:5.8);
  const lip=c.createLinearGradient(0,-h,0,h);
  lip.addColorStop(0,'#a53030'); lip.addColorStop(.6,'#ef655b'); lip.addColorStop(1,'#ff9991');
  c.strokeStyle='#b9493c'; c.lineWidth=.65; c.fillStyle=lip;
  c.beginPath();
  c.moveTo(-width,-h*.7);
  c.bezierCurveTo(-width,-h*1.45,-width*.32,-h*.8,0,-h*.8);
  c.bezierCurveTo(width*.32,-h*.8,width,-h*1.45,width,-h*.7);
  c.bezierCurveTo(width,h*1.57,-width,h*1.57,-width,-h*.7);
  if (reader && open<.055) {
    c.beginPath(); c.ellipse(0,0,2,2.2,0,0,tau);
  }
  c.fill(); c.stroke();
  if (!reader && open>.35) {
    c.save(); c.clip(); c.fillStyle='#ff988e';
    c.beginPath(); c.ellipse(0,h*.77,width*.79,h*.66,0,0,tau); c.fill(); c.restore();
  }
  if (smile>.1 && reader) {
    c.fillStyle='#ffaca2'; c.beginPath(); c.ellipse(0,h*.42,width*.62,h*.37,0,0,tau); c.fill();
  }
  c.restore();
}

function spectacles(c: Brush, lift: number) {
  c.save();
  c.translate(0,.3-2*lift);
  const gold = c.createLinearGradient(0,-13,0,13);
  for (const [i,color] of ['#8f5318','#ffe6a4','#ab6922','#ffda79','#935622'].entries()) gold.addColorStop(i/4,color);
  c.lineWidth=1.15;
  c.strokeStyle=gold;
  c.beginPath();
  c.moveTo(-6,0); c.quadraticCurveTo(0,-5,6,0);
  for (const s of [-1,1]) {
    c.moveTo(s*30,-1); c.lineTo(s*34,-3);
    c.moveTo(s*18+12,0); c.arc(s*18,0,12,0,tau);
  }
  c.stroke();
  c.strokeStyle='rgba(255,255,255,.78)';
  for (const s of [-1,1]) {
    c.beginPath(); c.arc(s*18,0,10,3.7,4.4); c.stroke();
  }
  c.restore();
}

// One clock per pet. Retain the actual last pose, including a half-finished
// gesture, so a hover, click or incoming message can interrupt any movement.
export class StudyPlayer {
  private motion?: SpriteName;
  private started = 0;
  private last = new Map<string,number>();
  private from = new Map<string,number>();
  age = 0;
  variation = 0;
  quarter?: HTMLImageElement;
  folded?: HTMLImageElement;
  pointer?: { x:number; y:number };
  private eyeX=0;
  private eyeY=0;
  private lean=0;
  private previous=0;
  follow = { x:0, y:0, tilt:0 };

  // The shared hover timer requests eye tracking after one greeting.
  // Study outfits already track the pointer while waving.
  hoverMotion(request: SpriteName): SpriteName {
    return request==='eye' && this.motion==='hello' ? 'hello' : request;
  }

  tick(motion: SpriteName, now: number, stride: number) {
    const dt=Math.max(0,Math.min(60,now-this.previous));
    this.previous=now;
    const aim=motion==='eye' || motion==='hello' ? this.pointer : undefined;
    const speed=1-Math.exp(-dt/60);
    this.eyeX+=((aim?.x ?? 0)-this.eyeX)*speed;
    this.eyeY+=((aim?.y ?? 0)-this.eyeY)*speed;
    this.lean+=(this.eyeX-this.lean)*(1-Math.exp(-dt/145));
    this.follow={x:this.eyeX*3.7,y:this.eyeY*2.8,tilt:this.lean*.055};
    if (this.motion !== motion) {
      this.from = motion === 'walk' ? new Map() : new Map(this.last);
      if (motion==='hello' || (this.motion==='hello' && motion!=='jump' && motion!=='celebrate')) {
        // Cut directly between the waving sleeve and the next pose.
        for (const key of this.from.keys()) {
          if (/^(armAngle|elbowX|elbowY|reach|straight|curl|hug)-?1$/.test(key)) this.from.delete(key);
        }
      }
      if (this.motion==='walk') this.from.set('book',0);
      this.last.clear();
      this.started = now;
      this.motion = motion;
    }
    this.age = Math.max(0,now-this.started);
    if (motion==='walk') return stride;
    if (motion==='jump') return Math.min(17,this.age/30);
    if (motion!=='idle') return (this.age/50)%72;
    const durations = [4860,5680,4330,5250];
    const rest = durations.reduce((sum,n)=>sum+n,0)*4;
    let t = this.age%(rest+1920);
    if (t>=rest) return 48+23*(t-rest)/1920;
    let i=0;
    while (t>=durations[i%4]) { t-=durations[i%4]; i++; }
    this.variation=i%4;
    return 48*t/durations[i%4];
  }

  armAngle(side:number, target:number, ms:number) {
    const key='armAngle'+side;
    const start=this.from.get(key) ?? target;
    const arc=Math.atan2(sin(target-start),cos(target-start));
    const angle=start+arc*smooth(this.age/ms);
    this.last.set(key,angle);
    return angle;
  }

  blend(key:string, target:number, ms:number) {
    const start=this.from.get(key) ?? target;
    const value=start+(target-start)*smooth(this.age/ms);
    this.last.set(key,value);
    return value;
  }
}

// Solve in a shoulder-local plane (positive x points out on either side).
// An arm reaching towards the viewer is foreshortened. Guide the palm
// inside the elbow during that part of the arc so the cuff never flips.
export function studyArm(x:number, y:number, pad=0) {
  const low=smooth((y-31)/20);
  const high=smooth((-y-3)/23);
  const cross=smooth((33-x)/17);
  const bend=pulse(y,-13,12,18,39);
  const reach=Math.max(0,x-42);
  const handX=x-bend*Math.max(0,x-26);
  const elbowX=43-7*low-12*high-8*cross + reach*(.23+.29*high) - 5*pad;
  const elbowY=15+9*low-8*high+5*cross-3*smooth(reach/15)-2*pad;
  // As a hand reaches above the ear, let the elbow follow rather than
  // elongating the forearm. Ease into the limit over the last four pixels.
  const dx=handX-elbowX, dy=y-elbowY;
  const distance=Math.hypot(dx,dy);
  const over=Math.max(0,distance-27);
  const follow=(over<4 ? over*over/8 : over-2)/Math.max(1,distance);
  return { elbowX:elbowX+dx*follow, elbowY:elbowY+dy*follow, handX, handY:y };
}

// Body-local coordinates, mirrored at the spine. All front poses share
// these sockets, including the transition frames between sleeve types.
function shoulder(reader:boolean) {
  return reader ? {x:28,y:0} : {x:28.5,y:1};
}

// The greeting uses a single continuous shoulder-to-palm sprite. Rotate
// around a socket inside the jacket, never around a moving wrist target.
function waveSwing(frame:number) {
  const cycle=tau*frame/72;
  return sin(4*cycle+.22*sin(cycle));
}

export function greetingArm(frame:number, reader:boolean) {
  const angle=(reader ? .665 : .66)+.235*waveSwing(frame);
  return straightArm(angle,reader);
}

function straightArm(angle:number,reader:boolean) {
  const {x:elbowX,y:elbowY}=shoulder(reader);
  const reach=40;
  return {elbowX,elbowY,handX:elbowX+reach*sin(angle),handY:elbowY-reach*cos(angle)};
}

type Arm = ReturnType<typeof studyArm> & { side:number; straight:number; curl:number; hug:number };

// Register each folded sprite at its shoulder and aim the palm at its target.
function foldedArm(c:Brush, sheet:HTMLImageElement, skin:SceneSkin, arm:Arm, hug:boolean, behindBook=false) {
  const reader=skin==='reading';
  const {side,handX,handY}=arm;
  const chin=!reader && hug;
  const rect:Rect = chin ? [622,708,616,472] : hug ? [0,700,613,480]
    : (reader?[72,100,510,524]:[641,42,519,586]);
  const palm = chin ? [735,1006] : hug ? [125,1006] : reader ? [188,239] : [1035,158];
  const scale = hug ? .078 : reader ? .076 : .083;
  c.save();
  c.scale(side,1);
  if (!reader && !chin) {
    c.beginPath(); c.moveTo(21,-50); c.lineTo(21,-6);
    c.quadraticCurveTo(22,10,32,22); c.lineTo(50,65); c.lineTo(70,-50);
    c.closePath(); c.clip();
  }
  const socket=shoulder(reader);
  const seam=chin ? [1074,870] : hug ? [425,825] : reader ? [437,362] : [786,397];
  const width=hug ? .82 : reader ? .91 : 1;
  const dx=(palm[0]-seam[0])*scale*width,dy=(palm[1]-seam[1])*scale;
  const tx=handX-socket.x,ty=handY-socket.y;
  const stretch=Math.max(.84,Math.min(1.16,Math.hypot(tx,ty)/Math.hypot(dx,dy)));
  c.translate(socket.x,socket.y);
  c.rotate(Math.atan2(ty,tx));
  c.scale(stretch,1);
  c.rotate(-Math.atan2(dy,dx));
  c.scale(width,1);
  if (reader && hug && !behindBook) {
    // Only the forearm crosses the cover. Keep the upper arm behind it.
    c.beginPath();
    c.moveTo(-38,3);
    c.bezierCurveTo(-12,6,4,-3,10,13);
    c.lineTo(19,17);
    c.lineTo(19,36); c.lineTo(-38,36);
    c.closePath(); c.clip();
  }
  const k=sheet.naturalWidth/1254;
  const [x,y,w,h]=rect;
  c.drawImage(sheet,x*k,y*k,w*k,h*k,(x-seam[0])*scale,(y-seam[1])*scale,w*scale,h*scale);
  c.restore();
}

// The atlas coat includes the edge of a lowered arm. Cover that edge with
// matching knit, rounding the underside of the raised sleeve into the torso.
function shoulderKnit(c:Brush,img:HTMLImageElement,skin:SceneSkin,joint:Arm) {
  const reader=skin==='reading';
  const [u,v,w]=parts[skin].arm;
  const swing=Math.max(0,(joint.handX-joint.elbowX)/40);
  const y=reader ? 11 : 13;
  c.save();
  c.scale(joint.side,1);
  c.beginPath();
  c.moveTo(reader ? 21 : 24,-8);
  const edge=36+3*smooth(swing/.55);
  c.bezierCurveTo(29,-17,edge,-10,edge,y-10+6*swing);
  if (reader) {
    c.bezierCurveTo(36,10+3*swing,34,14,37,23);
    c.quadraticCurveTo(22,17,21,-8);
  } else {
    c.bezierCurveTo(36,9+4*swing,32.5,13,35,19);
    c.lineTo(33,20);
    c.quadraticCurveTo(19,9,24,-8);
  }
  c.closePath();
  c.clip();
  c.drawImage(img,u+w*.22,v+77,w*.56,126,20,-15,21,39);
  if (!reader) {
    const shadow=c.createLinearGradient(0,9,0,20);
    shadow.addColorStop(0,'rgba(99,64,64,.11)');
    shadow.addColorStop(1,'rgba(99,64,64,0)');
    c.fillStyle=shadow;
    c.fillRect(20,-15,21,39);
  }
  c.restore();
}

function straightSleeve(c:Brush, img:HTMLImageElement, skin:SceneSkin, joint:Arm) {
  const {side,elbowX,elbowY,handX,handY}=joint;
  const [x,y,w,h]=parts[skin].arm;
  const scale=Math.hypot(handX-elbowX,handY-elbowY)/219;
  const width=skin==='coach'?32:29;
  c.save();
  c.scale(side,1);
  const socket=shoulder(skin==='reading');
  c.translate(socket.x,socket.y);
  c.rotate(Math.atan2(elbowX-handX,handY-elbowY));
  c.drawImage(img,x,y,w,h,-width/2,-59*scale,width,h*scale);
  c.restore();
}

function sleeve(c:Brush, img:HTMLImageElement, skin:SceneSkin, joint:Arm, forearm:boolean) {
  const {side,elbowX,elbowY,handX,handY}=joint;
  const [u,v,w]=parts[skin].arm;
  const coach=skin==='coach';
  const socket=shoulder(!coach);
  const sx=forearm?elbowX:socket.x, sy=forearm?elbowY:socket.y;
  const dx=(forearm?handX:elbowX)-sx, dy=(forearm?handY:elbowY)-sy;
  const length=Math.hypot(dx,dy);
  const r=coach ? 13.4 : 12;
  const cuff = coach ? 12.6 : 11.6;
  c.save();
  c.scale(side,1);
  c.translate(sx,sy);
  c.rotate(-Math.atan2(dx,dy));
  // Rounded sleeve ends overlap along the bend. The weave runs down the
  // limb and the hand and ribbed cuff share a single unscaled source cut.
  const end=forearm ? length-8 : length;
  const start=forearm ? -r : -9;
  c.save();
  c.beginPath();
  c.moveTo(-r,0);
  c.bezierCurveTo(-r,start*1.32,r,start*1.32,r,0);
  c.quadraticCurveTo(r+2,end*.58,cuff,end);
  if (forearm) c.lineTo(-cuff,end);
  else c.bezierCurveTo(cuff,end+r*1.25,-cuff,end+r*1.25,-cuff,end);
  c.quadraticCurveTo(-r-2,end*.58,-r,0);
  c.closePath();
  c.clip();
  c.drawImage(img,u+w*.14,v+88,w*.72,107,-r-2,start,2*r+4,end-start+(forearm?1:r));
  const shade=c.createLinearGradient(-r,0,r,0);
  shade.addColorStop(0,'rgba(52,25,45,.23)');
  shade.addColorStop(.38,'rgba(255,255,255,.04)');
  shade.addColorStop(1,'rgba(52,25,45,.11)');
  c.fillStyle=shade;
  c.fillRect(-r-1,start,2*r+2,end-start+r);
  if (forearm) {
    const fold=c.createLinearGradient(0,start,0,3);
    fold.addColorStop(0,'rgba(59,32,58,.22)');
    fold.addColorStop(1,'rgba(59,32,58,0)');
    c.fillStyle=fold;
    c.fillRect(-r-1,start,2*r+2,3-start);
  }
  c.restore();
  if (forearm) {
    const scale=.194;
    const cut=coach ? 209 : 210;
    c.beginPath();
    c.roundRect(-cuff-.2,length-13.5,2*cuff+.4,24,4);
    c.clip();
    c.drawImage(img,u,v+cut,w,321-cut,-w*scale/2,length-(278-cut)*scale,w*scale,(321-cut)*scale);
  }
  c.restore();
}

export function paintScene(c: Brush, img: HTMLImageElement, skin: SceneSkin, motion: SpriteName, frame: number, reduced: boolean, elapsed=Infinity, profile?: HTMLImageElement, player?: StudyPlayer) {
  const art = parts[skin], reader = skin==='reading';
  const draw = (r: Rect,x:number,y:number,w:number,h:number) => c.drawImage(img,...r,x,y,w,h);
  const f = reduced ? 0 : frame;
  const mix = (key:string, value:number, ms:number) =>
    player && !reduced ? player.blend(key,value,ms) : value;
  const idle = motion==='idle';
  const walking = !reduced && motion==='walk' && f<2*STRIDE;
  const dir = walking ? (f<STRIDE ? 1 : -1) : motion==='walk' && !reduced ? (f-2*STRIDE-1)*.65 : 0;
  if (walking && profile) {
    walkSide(c,img,profile,skin,f);
    return;
  }
  if (motion==='walk' && !walking && dir && player?.quarter) {
    c.save();
    c.translate(72,268);
    c.scale(Math.sign(dir),1);
    c.fillStyle='rgba(48,67,109,.14)';
    c.beginPath(); c.ellipse(0,0,41,4,0,0,tau); c.fill();
    c.drawImage(player.quarter,reader?55:627,0,570,1244,-61,-232,122,234);
    c.restore();
    return;
  }
  const phase = tau*(f%STRIDE)/STRIDE;
  const step = walking ? sin(phase) : 0;
  const p = pose(motion,f,reduced);
  const sleepy = idle && f>=48 ? sin(PI*(f-48)/23)**2 : 0;
  const cycle = idle ? (f<48 ? f*1.5 : 0) : f;
  const beat = readingBeat(cycle,reduced);
  const a = reduced || walking ? 0 : tau*cycle/72;
  const time = reduced ? Infinity : elapsed;
  const variant = idle && !reduced && f<48 ? player?.variation ?? 0 : 0;
  const glance = variant===1 ? pulse(f,5,8,18,23) : variant===3 ? -pulse(f,17,20,30,33) : 0;
  const perk = variant===2 ? pulse(f,6,13,22,30) : 0;
  const adjust = idle || motion==='eye' ? pulse(time,420,820,1020,1490) : 0;
  const listen = motion==='listen' ? (reduced ? .8 : pulse(f,0,12,53,71)) : 0;
  const touch = Math.max(listen,adjust,perk);
  const hello = motion==='hello' ? 1 : 0;
  const party = motion==='celebrate' ? (reduced ? 1 : pulse(f,0,8,56,66)) : 0;
  const cheer = !reader && !reduced && motion==='nod' ? pulse(f,0,9,22,35) : 0;
  const home = idle || motion==='eye';
  const read = motion==='read';
  const hold = reader && !read && (home || motion==='hello' || motion==='jump' || motion==='listen' || p.think || motion==='talk' || motion==='nod');
  const closedBook = mix('cover',hold ? 1 : 0,285);
  const cups = !reader && (home || motion==='hello');
  const ear = !reader && (home || motion==='listen' || motion==='hello');
  const book = mix('book',read ? 1 : 0,285);
  const focus = read ? (1-touch)*(reduced ? 1 : 1-Math.max(pulse(cycle,55,63,66,72),Math.abs(glance))) : 0;
  const nod = motion==='nod' ? pulse(f,1,8,10,18)+.55*pulse(f,18,24,25,34) : 0;
  const bow = nod + .5*cheer + sleepy;
  const hop = (start:number, length:number) => {
    const u = Math.min(1,Math.max(0,(f-start)/length));
    return 4*u*(1-u);
  };
  const jumping=motion==='jump';
  const flight=jumping ? hop(3,10) : 0;
  const joy=party ? hop(5,13)+.73*hop(23,11)+.45*hop(39,10) : 0;
  const squash = jumping ? 6*pulse(f,0,2.5,3,5)+5*pulse(f,11,13.5,14,17) :
    party ? 4*(pulse(f,0,4,5,7)+pulse(f,16,18,19,22)+pulse(f,32,34,35,38)) : 0;
  p.jump=flight;
  const rise = 18*flight+15*joy+2.2*step**2;
  const wave = hello*waveSwing(f);
  const shift = mix('shift',(reader?-2.8:2.8)*hello-1.9*listen+1.4*glance+party*2*sin(a*2),210);
  const sway = walking ? 2.6*cos(phase) : shift;
  const breath = mix('body',1.6*sin(a)+3*bow+.8*p.mouth+1.7*focus-1.6*hello,180)+squash;
  const turn = dir;
  c.save();
  c.translate(72,268);
  c.fillStyle='rgba(48,67,109,.14)';
  c.beginPath(); c.ellipse(0,0,41-rise*.6,4,0,0,tau); c.fill();
  c.translate(0,-rise);
  for (const side of [-1,1]) {
    const swing = side*step;
    const lift = Math.max(0,swing);
    const stride = dir*side*sin(phase-.72);
    c.save();
    c.translate(side*(reader ? 15 : 17)+sway*.25,-64);
    c.rotate(-.018*side-.13*stride-.18*side*p.jump);
    const shoe = 65+rise*(walking?1:0)-lift*9-Math.max(0,side)*3*flight;
    const [lx,ly,lw,lh]=art.leg;
    draw([lx,ly,lw,174],reader?-20:-25,-3,reader?40:50,shoe-28);
    draw([lx,ly+165,lw,lh-165],reader?-19:-22,shoe-34,reader?38:44,34);
    c.restore();
  }
  c.translate(sway,-108+breath);
  const follow = !reduced && player?.pointer && (motion==='eye' || motion==='hello') ? player.follow : undefined;
  const tilt = mix('tilt',reduced ? 0 : walking ? -.036*dir+.02*step :
    p.tilt + (follow?.tilt ?? 0) + .055*touch - .035*focus + (reader?1:-1)*(.067*hello-.022*wave) + .046*glance + .045*party*sin(2*a),190);
  const headBob = mix('head',3*focus+5*bow+2*touch+.65*sin(a-.8)-1.7*hello,140);
  const neck=-12+headBob+.42*squash;
  const y=12+5*touch-1.8*focus-beat.lift*focus;
  const arms: Arm[] = [];
  for (const side of [-1,1]) {
    const waveHand=reader ? 1 : -1;
    const lift=side<0 && p.question ? 1 : 0;
    const greeting=side===waveHand ? hello : 0;
    let x=39+1.3*sin(a)+5*dir*step, handY=51-2*Math.abs(step);
    if (hold && side===-1) {
      x=17; handY=19;
    } else if (hold && (home || motion==='hello' || motion==='listen')) {
      x=18+13*touch; handY=neck+1-14*touch+24*tilt;
    } else if (ear && (side===1 || cups)) {
      // Keep palms on the ear pads, following the head, not the torso.
      const padY=-5-4*adjust-2*perk;
      x=46*cos(tilt)-side*padY*sin(tilt);
      handY=neck+side*46*sin(tilt)+padY*cos(tilt);
    }
    if (read) {
      x=34;
      handY=y+26;
    }
    if (lift) {
      const swing=3*sin(2*a);
      x+=(51-x)*lift+6*sin(PI*lift)+swing;
      handY-=lift*(handY+27+3*cos(3*a+side*.35));
    } else if (side===1 && p.think) {
      x=9+2*sin(a); handY=-8+sin(a);
    } else if (side===1 && (touch || cheer) && !ear && !(hold && (home || motion==='listen'))) {
      x+=(reader ? 34-x : 50-x)*touch+10*sin(PI*touch)-2*cheer;
      handY-=(handY+20)*touch+58*cheer;
    } else if (side===(reader?1:-1) && motion==='talk') {
      const explain=pulse(f,3,12,20,30)+.75*pulse(f,39,49,52,65);
      x+=13*explain; handY-=39*explain;
    }
    const carrying=hold && side===-1;
    const pad=ear && (side===1 || cups) ? 1-greeting : 0;
    const target=studyArm(Math.min(59,x),handY,pad);
    const leap=jumping && !carrying ? 1 : 0;
    const straight=Math.max(greeting,motion==='celebrate' ? 1 : 0,leap);
    if (straight) {
      const raised=leap ? straightArm(2.88-.58*flight,reader) :
        motion==='celebrate' ? straightArm(.74-.28*joy+.08*sin(3*a+side*.55)+
          (reduced ? 0 : 2.14*smooth((f-55)/11)),reader) :
        greetingArm(reduced?0:f,reader);
      for (const key of ['elbowX','elbowY','handX','handY'] as const) {
        target[key]+=(raised[key]-target[key])*straight;
      }
    }
    // Follow the shorter arc when switching between lifted and lowered arms.
    const duration=jumping ? 130 : 305;
    const elbowX=mix('elbowX'+side,target.elbowX,duration-45);
    const elbowY=mix('elbowY'+side,target.elbowY,duration-45);
    const dx=target.elbowX-target.handX, dy=target.elbowY-target.handY;
    const aim=Math.atan2(dy,dx);
    const angle=player && !reduced ? player.armAngle(side,aim,duration) : aim;
    const reach=mix('reach'+side,Math.hypot(dx,dy),duration);
    const joint={side,elbowX,elbowY,handX:Math.min(60,elbowX-reach*cos(angle)),handY:elbowY-reach*sin(angle),
      straight:mix('straight'+side,straight,duration),
      hug:mix('hug'+side,(carrying || (!reader && side===1 && p.think)) && player?.folded ? 1 : 0,duration),
      curl:mix('curl'+side,player?.folded ? (reader ?
        (side===1 && hold && (home || p.think || motion==='hello' || motion==='listen') ? 1-greeting : 0)
        : pad) : 0,duration)};

    // Unfold on the outside of the shoulder. Interpolating the folded
    // elbow instead would sweep the hand through the chest and book.
    const socket=shoulder(reader);
    const outside=Math.atan2(Math.max(8,target.handX-socket.x),socket.y-target.handY);
    const swing=mix('swing'+side,outside,duration);
    if (straight) {
      const raised=greeting ? target : straightArm(swing,reader);
      const length=Math.min(1,(60-socket.x)/Math.max(1,raised.handX-socket.x));
      joint.elbowX=socket.x;
      joint.elbowY=socket.y;
      joint.handX=socket.x+(raised.handX-socket.x)*length;
      joint.handY=socket.y+(raised.handY-socket.y)*length;
      joint.straight=1;
      joint.curl=joint.hug=0;
    }

    arms.push(joint);
    if (Math.max(joint.straight,joint.curl,joint.hug)<.5) sleeve(c,img,skin,joint,false);
  }
  if (reader) draw(art.coat,-41+turn*3,-28,82,88-breath*.7);
  else draw(art.coat,-46+turn*3,-22,92,95-breath*.7);
  c.save();
  for (const joint of arms) {
    if (joint.straight || joint.curl || joint.hug || joint.handY<0) {
      c.save();
      c.globalAlpha*=Math.max(joint.straight,joint.curl,joint.hug,smooth(-joint.handY/18));
      shoulderKnit(c,img,skin,joint);
      c.restore();
    }
  }
  c.translate(turn*6,neck);
  c.rotate(tilt);
  draw(art.head,reader?-63:-66,-114,reader?126:132,118);
  c.translate(9*turn,(reader?-27:-25)+focus*2+bow*2);
  c.scale(1.045,1);
  const look = motion==='eye' ? 3.5*(pulse(f,0,3,19,24)-pulse(f,25,28,49,54)) :
    p.think ? -2.7+1.5*pulse(f,26,29,40,43) : p.gaze;
  p.gaze = mix('gaze',follow?.x ?? (turn ? dir*3 : 3.4*glance+beat.gaze*focus+look*(1-focus)),75);
  p.lookY = mix('lookY',follow?.y ?? (focus*(2.6+beat.line) - Math.abs(glance)*1.7 +
    (motion==='eye' ? -2*pulse(f,0,4,25,31) : 0)),95);
  const blink = idle ? pulse(f,21,21.7,22,23) : pulse(f,41,42.6,43,45);
  const smile = Math.max(nod,joy,flight,hello*pulse(f,9,13,20,26));
  p.closed = reduced ? 0 : Math.max(blink,sleepy,1-smooth((time-350)/220),touch*.13,smile);
  if (walking) p.closed=0;
  p.happy = smile>.35;
  if (motion==='talk') {
    const syllable = (f%24);
    p.mouth=.85*pulse(syllable,0,2,3,6)+.44*pulse(syllable,6,8,9,11)+pulse(syllable,12,15,16,21);
  } else if (!p.question) p.mouth = .83*joy+.56*flight+.48*hello*pulse(f,8,14,26,37);
  if (!reader && read) p.mouth=.32;
  if (!reader && motion!=='talk' && !p.question && !p.think && !read) {
    p.mouth=Math.max(p.mouth,(.91+.06*sin(a))*(1-sleepy));
  }
  p.mouth=mix('mouth',p.mouth,105);
  if (p.mouth<.055) p.mouth=0;
  expression(c,p,reader,smile);
  if (reader) spectacles(c,pulse(time,740,890,1080,1410)+.45*touch);
  c.restore();

  if (reader && player?.folded) {
    for (const joint of arms) {
      if (joint.hug<.5) continue;
      foldedArm(c,player.folded,skin,joint,true,true);
    }
  }

  // One physical book. Its back stays in the left arm as the spine
  // travels to the centre. The right cover swings out from the binding.
  const presence=Math.min(1,book+closedBook);
  if (presence>.001) {
    const spread=book/presence;
    c.save();
    c.translate(-22*(1-spread)+18*(1-presence),7+(y+19)*spread+22*(1-presence));
    c.rotate((-.31+.024*sin(a))*(1-spread)+beat.tilt*focus+.065*touch*spread);
    c.globalAlpha*=smooth(presence/.95);
    c.scale(.68+.32*presence,.82+.18*presence);
    c.translate(-17*(1-spread),-27);
    if (read && !reduced && spread>.98) {
      c.save(); c.translate(0,15); c.scale(1,.74); page(c,33,10,beat.turn); c.restore();
    }
    if (spread>=.999) draw([384,892,482,333],-39,-2,78,52);
    else {
      const width=34+5*spread;
      c.translate(width*(1-spread),0);
      c.save();
      c.transform(1,-.18*(1-spread),0,1,0,0);
      draw([384,892,241,333],-width,-2,width,52);
      c.restore();
      if (spread>.005) draw([625,892,241,333],0,-2,39*spread,52);
    }
    c.restore();
  }
  for (const joint of arms) {
    const bent=Math.max(joint.hug,joint.curl);
    const extended=joint.straight>=.5 && joint.straight>=bent;
    if (extended) straightSleeve(c,img,skin,joint);
    else if (player?.folded && bent>=.5) foldedArm(c,player.folded,skin,joint,joint.hug>joint.curl);
    else sleeve(c,img,skin,joint,true);
    if (extended || (!reader && joint.straight<1)) {
      // Tuck the sleeve behind the lapel or overall strap below the chin.
      const tucked=extended ? 1 : smooth((joint.handX-30)/12)*smooth(-joint.handY/11)*(1-joint.straight);
      if (tucked>0) {
        c.save();
        c.globalAlpha*=tucked;
        c.scale(joint.side,1);
        c.beginPath();
        c.moveTo(13,-9);
        if (extended) {
          if (reader) c.bezierCurveTo(23,-12,23,9,31-12*smooth((joint.handY+8)/31),22);
          else {
            c.quadraticCurveTo(23,-10,25,-13);
            const underarm=smooth((joint.handY+8)/31);
            c.bezierCurveTo(21,6,21,10,34-14*underarm,21);
          }
        } else {
          c.lineTo(25,-12);
          c.bezierCurveTo(21,6,21,10,34,21);
        }
        c.lineTo(13,25);
        c.closePath(); c.clip();
        c.scale(joint.side,1);
        if (reader) draw(art.coat,-41,-28,82,88-breath*.7);
        else draw(art.coat,-46+turn*3,-22,92,95-breath*.7);
        c.restore();
      }
    }
  }

  if (p.question || p.think) {
    const mark = p.question ? '?' : '…';
    c.font='bold 30px sans-serif';
    c.strokeStyle='#fff'; c.lineWidth=4; c.fillStyle='#3878c4';
    c.strokeText(mark,34,-107+2*sin(2*a));
    c.fillText(mark,34,-107+2*sin(2*a));
  }
  c.restore();
}

// Overlapping wisps hide the costume seam, then drift up and apart.
const wisps = [
  [-21,-69,47], [21,-46,48], [-26,3,44], [24,38,46], [-19,68,46],
  [9,84,36], [-28,43,36], [24,-83,34], [-5,-21,57], [2,24,50]
];
export function paintPuffs(c: Brush, ms:number) {
  if (ms<100 || ms>=820) return;
  const t=(ms-100)/720;
  c.save();
  for (const [i,[dx,dy,radius]] of wisps.entries()) {
    const drift=smooth((t-.29-i%3*.03)/.65);
    const grow=smooth((t-.03*(i%3))/.27);
    const x=72+dx*(.64+.42*grow+.77*drift)+6*sin(i*5)*drift;
    const y=157+dy*(.6+.41*grow)-drift*(27+4*i);
    const r=radius*grow*(1-.47*drift);
    if (r<.1) continue;
    c.globalAlpha=1-smooth((t-.36-.025*(i%4))/.48);
    const g=c.createRadialGradient(x,y-r*.08,0,x,y,r);
    g.addColorStop(0,'#ffffff'); g.addColorStop(.63,'#f8fcff');
    g.addColorStop(.86,'rgba(229,245,255,.88)'); g.addColorStop(1,'rgba(207,236,255,0)');
    c.fillStyle=g;
    c.fillRect(x-r,y-r,r*2,r*2);
  }
  c.restore();
}

// Use the same 36-frame stride as PetGait. At frame 0 and half stride
// both feet are down, so coasting can settle before the three-quarter turn.
function walkSide(c: Brush, front: HTMLImageElement, side: HTMLImageElement, skin: SceneSkin, frame: number) {
  const reader = skin==='reading';
  const phase=tau*(frame%STRIDE)/STRIDE;
  const rise=3.6*sin(phase)**2;
  const head: Rect=reader ? [148,8,398,420] : [697,8,398,420];
  const torso: Rect=reader ? [187,464,317,362] : [725,463,326,364];
  const leg: Rect=reader ? [212,878,255,365] : [751,878,269,365];
  function foot(sign:number) {
    // Move the support foot back at a constant speed. The free foot
    // passes it on an arc; only that shoe tips at the ankle.
    const t=((phase/tau+(sign<0 ? .5 : 0))%1)*2;
    const u=Math.min(1,t);
    const lift=t<1 ? sin(PI*u)**2 : 0;
    const x=17*(t<1 ? 2*smooth(u)-1 : 3-2*t);
    const ankle=62+rise-12*lift;
    const [lx,ly,lw,lh]=leg;
    const cut=reader ? 225 : 202;
    const height=reader ? 26 : 30;
    c.save();
    c.translate(-5,-62);
    c.save();
    const angle=Math.atan2(x,ankle-height+9);
    c.rotate(-angle);
    c.drawImage(side,lx,ly,lw,cut+14,-19,-6,46,(ankle-height+9)/cos(angle)+6);
    c.restore();
    c.translate(x,ankle-height);
    c.rotate(.24*lift*cos(PI*u));
    c.drawImage(side,lx,ly+cut,lw,lh-cut,-19,0,46,height+1);
    c.restore();
  }
  function sleeve(sign:number) {
    c.save();
    c.translate(sign>0 ? (reader ? -7 : -10) : 12,reader ? -104 : -102);
    c.rotate(-.17-.65*sign*cos(phase-.21));
    const [x,y,w,h] = parts[skin].arm;
    const width=reader ? 27 : 30;
    c.drawImage(front,x,y,w,h,-width/2,-13,width,62);
    c.restore();
  }
  c.save(); c.translate(72,268); c.scale(frame<STRIDE ? 1 : -1,1);
  c.fillStyle='rgba(48,67,109,.14)';
  c.beginPath(); c.ellipse(0,0,40-rise,4,0,0,tau); c.fill();
  c.translate(0,-rise);
  foot(-1); foot(1);
  sleeve(-1);
  c.drawImage(side,...torso,-37,-131,74,85);
  sleeve(1);
  c.save(); c.translate(2,-111); c.rotate(.035+.018*sin(phase*2));
  c.drawImage(side,...head,-57,-121,115,124); c.restore();
  c.restore();
}
