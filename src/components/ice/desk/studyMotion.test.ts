import { expect, it } from 'vitest';
import { StudyPlayer, greetingArm, studyArm, paintScene, type SpriteName } from './studyMotion';
import type { SceneSkin } from './sceneSkin';

const motions = ['idle','hello','eye','jump','walk','read','think','listen','talk','nod','question','celebrate'] as const;
const front = {} as HTMLImageElement, profile = {} as HTMLImageElement;

function render(skin: SceneSkin, motion: SpriteName, frame: number, reduced=false, player?: StudyPlayer) {
  const commands: unknown[][] = [];
  const ctx = new Proxy({}, {
    get: (_, key) => (...args: unknown[]) => {
      commands.push([key,...args]);
      if (key==='createLinearGradient') return { addColorStop() {} };
    }
  }) as CanvasRenderingContext2D;
  paintScene(ctx,front,skin,motion,frame,reduced,Infinity,profile,player);
  return commands;
}

for (const skin of ['reading','coach'] as const) {
  it(skin+' animates all desktop states and holds still with reduced motion', () => {
    for (const motion of motions) {
      expect(render(skin,motion,3)).not.toEqual(render(skin,motion,11));
      expect(render(skin,motion,3,true)).toEqual(render(skin,motion,11,true));
    }
  });
  it(skin+' uses side art for both directions and faces forward at rest', () => {
    for (const f of [8,44]) {
      const calls=render(skin,'walk',f);
      expect(calls).toContainEqual(['scale',f===8 ? 1 : -1,1]);
      expect(calls.some(call => call[1]===profile)).toBe(true);
    }
    expect(render(skin,'walk',73).some(call => call[1]===profile)).toBe(false);
  });
  it(skin+' keeps the reading cover in one hand, opens it to read and frees both hands to celebrate', () => {
    for (const [motion,mark] of [['think','…'],['question','?']] as const) {
      expect(render(skin,motion,18).some(call => call[0]==='fillText' && call[1]===mark)).toBe(true);
    }
    const book = (motion: SpriteName) => render(skin,motion,55).some(call => call[0]==='drawImage' && call[2]===384);
    expect(book('read')).toBe(true);
    expect(book('idle')).toBe(skin==='reading');
    expect(book('hello')).toBe(skin==='reading');
    expect(book('jump')).toBe(skin==='reading');
    const open = (motion: SpriteName) => render(skin,motion,12).some(call =>
      call[0]==='drawImage' && call[2]===384 && call[4]===482);
    expect(open('idle')).toBe(false);
    expect(open('read')).toBe(true);
    expect(book('celebrate')).toBe(false);
    expect(render(skin,'idle',60)).not.toEqual(render(skin,'idle',0));
  });
}

it('resumes an interrupted gesture from the last rendered pose', () => {
  const pet = new StudyPlayer();
  pet.tick('idle',0,0);
  expect(pet.blend('hand',51,200)).toBe(51);
  pet.tick('hello',400,0);
  expect(pet.blend('hand',-25,200)).toBe(51);
  pet.tick('hello',500,0);
  const midway = pet.blend('hand',-25,200);
  expect(midway).toBe(13);
  pet.tick('jump',510,0);
  expect(pet.blend('hand',30,170)).toBe(midway);
  expect(pet.tick('jump',1020,0)).toBe(17);
  expect(pet.blend('hand',30,170)).toBe(30);
});

it('uses elapsed time for idle variation and gives the gait control of turn frames', () => {
  const pet = new StudyPlayer();
  pet.tick('idle',0,0);
  expect(pet.tick('idle',2430,0)).toBe(24);
  expect(pet.tick('idle',4860,0)).toBe(0);
  expect(pet.variation).toBe(1);
  expect(pet.tick('walk',5120,74)).toBe(74);
  pet.tick('idle',5300,0);
  expect(pet.blend('book',1,285)).toBe(0);
});

it('looks toward the pointer before leaning and settles back after hover', () => {
  const pet=new StudyPlayer();
  pet.pointer={x:1,y:-1};
  pet.tick('eye',30,0);
  expect(pet.follow.x).toBeGreaterThan(0);
  expect(pet.follow.y).toBeLessThan(0);
  expect(pet.follow.tilt/.055).toBeLessThan(pet.follow.x/3.7);
  for (let i=1;i<=24;i++) pet.tick('idle',30+50*i,0);
  expect(pet.follow.tilt).toBeCloseTo(0,3);
});

it('keeps cuffs from flipping through the elbow across the reachable wrist arc', () => {
  let min=Infinity, max=0, largestTurn=0;
  for (let x=7;x<=59;x++) {
    let previous=0;
    for (let y=-33;y<=53;y++) {
      const {elbowX,elbowY,handX,handY}=studyArm(x,y);
      const dx=elbowX-handX, dy=elbowY-handY;
      const length=Math.hypot(dx,dy);
      const angle=Math.atan2(dy,dx);
      min=Math.min(min,length);
      max=Math.max(max,length);
      if (y>-33) largestTurn=Math.max(largestTurn,Math.abs(angle-previous));
      previous=angle;
    }
  }
  expect(min).toBeGreaterThan(13);
  expect(max).toBeLessThanOrEqual(29.001);
  expect(largestTurn).toBeLessThan(.2);
});

it('tucks the Coach elbows inside the ear pads without moving the contact point', () => {
  for (const x of [42,46,49]) {
    for (const y of [-26,-20,-14]) {
      const arm=studyArm(x,y,1);
      expect(arm.handX).toBe(x);
      expect(arm.handY).toBe(y);
      expect(arm.elbowX).toBeLessThan(x);
      expect(arm.elbowY).toBeGreaterThan(y);
    }
  }
});

for (const skin of ['reading','coach'] as const) {
  it(skin+' anchors the waving sleeve at the shoulder and draws it in one piece', () => {
    const reader=skin==='reading';
    const start=greetingArm(0,reader);
    expect(greetingArm(72,reader).handX).toBeCloseTo(start.handX);
    const player=new StudyPlayer();
    player.folded=front;
    render(skin,'idle',player.tick('idle',0,0),false,player);
    let left=Infinity, right=-Infinity;
    for(let f=0;f<72;f++) {
      const {elbowX,elbowY,handX,handY}=greetingArm(f,reader);
      expect(elbowX).toBe(start.elbowX);
      expect(elbowY).toBe(start.elbowY);
      expect(Math.hypot(handX-elbowX,handY-elbowY)).toBeCloseTo(40);
      expect(handX).toBeLessThan(61);
      left=Math.min(left,handX);
      right=Math.max(right,handX);
      const whole=render(skin,'hello',player.tick('hello',500+50*f,0),false,player).filter(call =>
        call[0]==='drawImage' && call[1]===front && call[2]===(reader?457:1049) &&
        call[3]===525 && call[5]===321);
      expect(whole).toHaveLength(1);
    }
    expect(right-left).toBeGreaterThan(14);
    const rest=render(skin,'idle',player.tick('idle',4100,0),false,player);
    expect(rest.some(call => call[1]===front && call[3]===525 && call[5]===321)).toBe(false);
  });
}

it('keeps waving across the hover timeout until the pointer leaves or another action starts', () => {
  const player=new StudyPlayer();
  expect(player.hoverMotion('eye')).toBe('eye');
  player.tick('hello',350,0);
  for (const now of [3950,4300,7550]) {
    const motion=player.hoverMotion('eye');
    expect(motion).toBe('hello');
    player.tick(motion,now,0);
    expect(player.age).toBe(now-350);
  }
  expect(player.hoverMotion('jump')).toBe('jump');
  player.tick(player.hoverMotion('idle'),7600,0);
  expect(player.hoverMotion('eye')).toBe('eye');
});

it('takes the outside arc from raised hands to a jump', () => {
  const player=new StudyPlayer();
  player.tick('hello',0,0);
  player.armAngle(1,2.1,130);
  player.tick('jump',100,0);
  player.tick('jump',165,0);
  expect(Math.cos(player.armAngle(1,-2.1,130))).toBeCloseTo(-1);
});

for(const skin of ['reading','coach'] as const) {
  it(skin+' uses complete sleeves for celebration, jumps and resting poses', () => {
    const count=(name:SpriteName,frame:number) => render(skin,name,frame).filter(call=>
      call[0]==='drawImage' && call[1]===front && call[3]===525 && call[5]===321).length;
    for (const f of [9,18,33,48,58]) expect(count('celebrate',f)).toBe(2);
    expect(count('jump',8)).toBe(skin==='reading'?1:2);
  });
}

it('uses intact bent arms for resting, carrying a book and supporting the chin', () => {
  const folded={naturalWidth:768} as HTMLImageElement;
  for (const skin of ['reading','coach'] as const) {
    const player=new StudyPlayer();
    player.folded=folded;
    for (const name of ['idle','think','hello','celebrate'] as const) {
      const calls=render(skin,name,15,false,player);
      const layers=calls.flatMap(([op,image],i)=>op==='drawImage' && image===folded ? [i] : []);
      const carries=skin==='reading' && name!=='celebrate';
      if (carries) {
        const book=calls.findIndex(call=>call[0]==='drawImage' && call[2]===384 && call[3]===892);
        expect(layers[0]).toBeLessThan(book);
        expect(layers[1]).toBeGreaterThan(book);
      }
      const sleeves=layers.length-Number(carries);
      expect(sleeves).toBe(name==='celebrate' ? 0 : name==='hello' || (skin==='coach' && name==='think') ? 1 : 2);
    }
  }
});

for (const skin of ['reading','coach'] as const) {
  it(skin+' keeps both upper sleeves on the body sockets across poses and interruptions', () => {
    const player=new StudyPlayer();
    player.folded={naturalWidth:1254} as HTMLImageElement;
    const [x,y]=skin==='reading' ? [28,0] : [28.5,1];
    let now=0;
    for (const motion of motions) {
      if (motion==='walk') continue;
      for (const ms of [0,80,190,320,900]) {
        const frame=player.tick(motion,now+ms,0);
        const calls=render(skin,motion,frame,false,player);
        const sockets=calls.filter(([op,a,b])=>op==='translate' && a===x && b===y);
        expect(sockets.length,motion+' at '+ms).toBeGreaterThanOrEqual(2);
      }
      now+=1000;
    }
  });
}
