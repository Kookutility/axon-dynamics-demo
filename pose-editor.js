import * as T from './media/motions/rigs/three.module.min.js';

const $ = id => document.getElementById(id);
const V = T.Vector3, clamp = T.MathUtils.clamp;
const assets = new Map();
function read(name) {
  if (!assets.has(name)) {
    assets.set(name, fetch('media/motions/rigs/' + name).then(response => {
      if (!response.ok) throw Error('Missing model ' + name);
      return name.endsWith('.json') ? response.json() : response.arrayBuffer();
    }).catch(error => { assets.delete(name); throw error; }));
  }
  return assets.get(name);
}
export async function loadRig(id) {
  const { samples, models } = await read('rigs.json');
  const pose = samples[id];
  const [bytes, sequences, data] = await Promise.all([
    read(pose.model + '.bin'), read('timelines/sequences.json'), read('timelines/'+id+'.bin')
  ]);
  const sample={...pose,...sequences[id],id,track:new Float32Array(data)};
  return joint => mount(sample, models[pose.model], bytes, joint);
}

const parts = {hip:'고관절', knee:'무릎', ankle:'발목', shoulder:'어깨', elbow:'팔꿈치', wrist:'손목', waist:'허리'};
const rotations = {pitch:'굽힘', yaw:'회전', roll:'기울기'};
function jointName(key) {
  const tokens = key.split('_');
  const side = tokens[0] === 'left' ? '왼쪽 ' : tokens[0] === 'right' ? '오른쪽 ' : '';
  const part = parts[tokens[side ? 1 : 0]];
  return side + part + ' ' + (rotations[tokens.at(-2)] || '굽힘');
}
const quat = ([w,x,y,z]) => new T.Quaternion(x,y,z,w).normalize();

// Body transforms, hinge axes and limits come from the two MuJoCo models.
// Meshes are local to their link. Each part is stored as int16 XYZ followed by uint16 triangles.
function buildRobot(spec, bytes) {
  const root = new T.Group();
  const bodies = [root], joints = [], handles = [];
  const materials = new Map();
  let offset = 0;
  for (const def of spec) {
    const node = new T.Group();
    bodies[def.parent].add(node);
    bodies.push(node);
    node.name = def.name;
    node.position.fromArray(def.pos);
    node.quaternion.copy(quat(def.quat));
    if (def.joint) {
      const joint = {node, base:node.quaternion.clone(), axis:new V(...def.axis).normalize(),
        index:def.index, range:def.range, label:jointName(def.joint), key:def.joint};
      node.userData.hinge = joint;
      joints.push(joint);
    }
    for (const [count,size,color] of def.parts) {
      const data = new Int16Array(bytes,offset,count*3);
      offset += data.byteLength;
      const index = new Uint16Array(bytes,offset,size);
      offset += index.byteLength;
      const geometry = new T.BufferGeometry();
      geometry.setAttribute('position',new T.BufferAttribute(Float32Array.from(data,x=>x/50000),3));
      geometry.setIndex(new T.BufferAttribute(index,1));
      geometry.computeVertexNormals();
      if (!materials.has(color)) materials.set(color,new T.MeshStandardMaterial({color,metalness:.14,roughness:.58}));
      node.add(new T.Mesh(geometry,materials.get(color)));
    }
  }
  for (const side of ['left','right']) {
    const prefix = side === 'left' ? '왼' : '오른';
    for (const [name,label] of [['wrist','손'],['ankle','발목'],['knee','쪽 무릎'],['elbow','쪽 팔꿈치']]) {
      const key = side + '_' + name;
      const node = bodies.findLast(b => b.name.startsWith(key));
      const chain = [];
      // A hinge cannot move its own anchor. Start at the parent and stop at the torso.
      for (let b=node.parent; b.name.startsWith(side+'_'); b=b.parent) {
        if (b.userData.hinge) chain.push(b.userData.hinge);
      }
      // The K1 wrist roll axis is at the top of the forearm. Grip the palm.
      const offset=name==='wrist'?new V(node.name.includes('rubber_hand') ? .19 : .071,0,0):null;
      handles.push({node,chain,offset,label:prefix+label,key});
    }
  }
  function apply(q) {
    bodies[1].position.set(0,0,q[0]);
    bodies[1].quaternion.copy(quat(q.slice(1,5)));
    for (const j of joints) j.node.quaternion.setFromAxisAngle(j.axis,q[j.index]).premultiply(j.base);
    root.updateMatrixWorld(true);
  }
  return {root,joints,handles,apply};
}

const position = item => (item.offset?.clone() || new V()).applyMatrix4(item.node.matrixWorld);
// Damped least squares, using the world-space axis of each hinge.
// In free mode allow some depth change to follow the cursor with a bent limb.
function solve(rig, item, goal, start, normal) {
  const q = start.slice();
  let best = start, distance = Infinity;
  const weighted = v => normal ? v.addScaledVector(normal,-.85*v.dot(normal)) : v;
  for (let n=0; n<20; n++) {
    rig.apply(q);
    const point = position(item);
    const error = weighted(goal.clone().sub(point));
    if (error.length() < distance) { best = q.slice(); distance = error.length(); }
    if (distance < .0008) break;
    const columns = item.chain.map(j => {
      const axis = j.axis.clone().transformDirection(j.node.matrixWorld);
      return weighted(axis.cross(point.clone().sub(position(j))));
    });
    let xx=.0016, yy=.0016, zz=.0016, xy=0, xz=0, yz=0;
    for (const {x,y,z} of columns) {
      xx+=x*x; yy+=y*y; zz+=z*z; xy+=x*y; xz+=x*z; yz+=y*z;
    }
    const inverse = new T.Matrix3().set(xx,xy,xz,xy,yy,yz,xz,yz,zz).invert();
    error.applyMatrix3(inverse);
    item.chain.forEach(({index,range},i) => {
      q[index] = clamp(q[index]+clamp(columns[i].dot(error),-.16,.16),...range);
    });
  }
  return best;
}

function mount(sample,spec,bytes,initial) {
  const space=$('rig-space'), select=$('body-part'), axis=$('move-axis'), angle=$('joint-angle');
  const renderer = new T.WebGLRenderer({antialias:true,alpha:true});
  const scene = new T.Scene(), camera = new T.OrthographicCamera(-1,1,1,-1,.05,40);
  camera.up.set(0,0,1);
  const rig=buildRobot(spec,bytes);
  const sun=new T.DirectionalLight(0xfffafa,2.5);
  sun.position.set(3,-3,5);
  const rim=new T.DirectionalLight(0xbffaff,1.7);
  rim.position.set(-2,3,3);
  const grid = new T.GridHelper(16,64,0x506160,0x435051);
  grid.rotation.x=Math.PI/2;
  grid.material.transparent=true;
  grid.material.opacity=.48;
  scene.add(rig.root,grid,sun,rim,new T.HemisphereLight(0xffffff,0xadb7bd,1.65));
  const events = new AbortController();
  const listen = (target,type,fn) => target.addEventListener(type,fn,{signal:events.signal});
  const choices=[...rig.handles,...rig.joints];
  select.replaceChildren();
  for (const [label,items] of [['직접 이동',rig.handles],['개별 관절 회전',rig.joints]]) {
    const group=document.createElement('optgroup');
    group.label=label;
    for (const item of items) group.append(new Option(item.label,item.key));
    select.append(group);
  }
  const dots = rig.handles.map(item => {
    const dot=document.createElement('span');
    dot.className='rig-pin';
    dot.dataset.part=item.key;
    dot.dataset.label=item.label;
    return dot;
  });
  const knob=document.createElement('span');
  knob.className='rig-pin rotation-pin';
  renderer.domElement.setAttribute('aria-label','조작 가능한 3D 휴머노이드');
  space.replaceChildren(renderer.domElement,...dots,knob);
  const {start,tips,track,id}=sample;
  const stride=sample.original.length, last=track.length/(2*stride)-1;
  const originalAt = (n,goal=false) => {
    const offset=(2*n+Number(goal))*stride;
    return Array.from(track.subarray(offset,offset+stride));
  };
  const fps=50, radius=fps/2;
  const seconds=n=>(n/fps).toFixed(2)+'초';
  const percent=n=>n/last*100+'%';
  const undo=[], redo=[];
  let keys=new Map(), frame=start, q=originalAt(start), current, drag, yaw, pitch, zoom, width, height, before=false;
  let playback=null, raf, sliderStart;
  const seek=$('motion-time'), list=$('edit-list'), filmstrip=seek.parentElement;
  seek.max=last;
  filmstrip.style.backgroundImage='url("media/motions/rigs/timelines/'+id+'.webp")';
  $('motion-end').textContent='/ '+seconds(last);
  $('time-labels').replaceChildren();
  const tickStep=Math.ceil(last/(fps*6));
  for (let t=0;t<last/fps-.38;t+=tickStep) {
    const tick=document.createElement('span');
    tick.textContent=t+'초'; tick.style.left=percent(t*fps);
    $('time-labels').append(tick);
  }
  const endLabel=document.createElement('span');
  endLabel.textContent=seconds(last); endLabel.style.right='0';
  $('time-labels').append(endLabel);
  const hints=new Map(tips.map(t=>{
    const item=rig.handles.find(h=>h.node.name===t.node);
    const text=item.label+' '+Math.abs(t.delta)+'cm '+(t.delta>0?'올리기':'내리기');
    return [t.frame,{item,text,delta:t.delta}];
  }));
  // Blend offsets, not absolute poses, so the recorded motion continues between edits.
  // A neighbouring edit shortens the fade on its side and stays exact at its own frame.
  function poseAt(n) {
    const base=originalAt(n);
    if (keys.has(n)) return keys.get(n).pose.slice();
    let left, right;
    for (const key of keys.values()) {
      if (key.frame<n && (!left||key.frame>left.frame)) left=key;
      if (key.frame>n && (!right||key.frame<right.frame)) right=key;
    }
    const reach=left&&right ? Math.min(radius,right.frame-left.frame) : radius;
    for (const key of [left,right]) {
      if (!key) continue;
      const t=1-Math.abs(n-key.frame)/reach;
      if (t<=0) continue;
      const w=t*t*(3-2*t);
      for (let i=0;i<base.length;i++) base[i]+=key.delta[i]*w;
    }
    if (left||right) {
      for (const joint of rig.joints) base[joint.index]=clamp(base[joint.index],...joint.range);
      const length=Math.hypot(...base.slice(1,5))||1;
      for(let i=1;i<5;i++) base[i]/=length;
    }
    return base;
  }
  function drawTimeline() {
    seek.value=frame;
    seek.setAttribute('aria-valuetext',seconds(frame));
    $('frame-time').textContent=seconds(frame);
    $('time-cursor').style.left=percent(frame);
    const anchor=playback?.anchor??frame;
    const from=Math.max(0,anchor-radius),to=Math.min(last,anchor+radius);
    $('time-window').style.left=percent(from);
    $('time-window').style.width=percent(to-from);
    $('time-window').hidden=!!playback && playback.anchor==null;
    for (const button of list.children) {
      const selected=Number(button.dataset.frame)===anchor;
      if (button.getAttribute('aria-pressed')!==String(selected)) button.setAttribute('aria-pressed',String(selected));
    }
    const hint=hints.get(frame);
    const tag=$('rig-hint');
    const live = drag?.start && current.chain;
    tag.hidden=!!(playback || before || (!live && (drag || keys.has(frame) || hint?.item!==current)));
    if (!tag.hidden) {
      const p=position(current).project(camera);
      const x=(p.x+1)*width/2;
      tag.style.left=clamp(x+(p.x<0?-70:70),58,width-58)+'px';
      tag.style.top=clamp((1-p.y)*height/2,55,height-23)+'px';
      tag.textContent=live ? movement(position(current).sub(drag.start)) :
        (hint.delta>0?'↑ ':'↓ ')+Math.abs(hint.delta)+' cm';
    }
  }
  function renderEdits() {
    const rows=new Map([...hints,...keys]);
    const pins=$('key-pins');
    list.replaceChildren();
    pins.replaceChildren();
    for (const [n,entry] of [...rows].sort((a,b)=>a[0]-b[0])) {
      const edited=keys.has(n);
      const button=document.createElement('button');
      button.dataset.frame=n;
      button.classList.toggle('edited',edited);
      for (const label of [seconds(n),entry.text,edited?'수정됨':'추천']) {
        const span=document.createElement('span');
        span.textContent=label; button.append(span);
      }
      button.onclick=()=>jump(n,entry.item);
      list.append(button);
      const pin=document.createElement('button');
      pin.className=edited?'key-pin edited':'key-pin';
      pin.style.left=percent(n);
      pin.title=seconds(n)+' · '+entry.text;
      pin.setAttribute('aria-label',pin.title);
      pin.onclick=button.onclick;
      pins.append(pin);
    }
    const active=list.querySelector('[data-frame="'+frame+'"]');
    if (active) list.scrollTop=Math.max(0,active.offsetTop-active.offsetHeight);
  }
  function stop() {
    if (!playback) return;
    cancelAnimationFrame(raf);
    playback=null;
    space.classList.remove('playing');
    $('run-motion').setAttribute('aria-label','동작 재생');
    $('run-motion').querySelector('use').setAttribute('href','#play');
    $('play-window').setAttribute('aria-pressed','false');
    $('play-window').lastChild.textContent='이 구간 보기';
    draw();
  }
  function jump(n,item) {
    stop();
    frame=clamp(n,0,last);
    q=poseAt(frame);
    const focus=item || keys.get(frame)?.item || hints.get(frame)?.item;
    if (focus && !before) choose(focus);
    else draw();
  }
  function playMotion(local) {
    if (drag) return;
    if (playback) { stop(); return; }
    const anchor=local?frame:null;
    const from=local?Math.max(0,frame-radius):frame===last?0:frame;
    const end=local?Math.min(last,frame+radius):last;
    const began=performance.now();
    playback={anchor};
    space.classList.add('playing');
    $('run-motion').setAttribute('aria-label','동작 일시 정지');
    $('run-motion').querySelector('use').setAttribute('href','#pause');
    if (local) {
      $('play-window').setAttribute('aria-pressed','true');
      $('play-window').lastChild.textContent='일시 정지';
    }
    function tick(now) {
      if (!playback) return;
      const n=Math.min(end,from+Math.floor(Math.max(0,now-began)*fps*(local ? .5 : 1)/1000));
      if (n!==frame) {frame=n;q=poseAt(frame);draw();}
      if (frame===end) {jump(anchor??end);return;}
      raf=requestAnimationFrame(tick);
    }
    tick(began);
  }
  listen(seek,'input',()=>jump(Number(seek.value)));
  listen(seek,'pointerdown',stop);
  listen($('step-back'),'click',()=>jump(frame-1));
  listen($('step-next'),'click',()=>jump(frame+1));
  listen($('run-motion'),'click',()=>playMotion(false));
  listen($('play-window'),'click',()=>playMotion(true));
  const center = new V(0,0,.71);
  const cast=new T.Raycaster();
  function home() {
    yaw=T.MathUtils.degToRad(sample.azimuth-180);
    pitch=.12;
    zoom=1;
    center.set(0,0,.71);
    draw();
  }
  function pin(el,item) {
    const p=position(item).project(camera);
    el.style.left=((p.x+1)*50)+'%';
    el.style.top=((1-p.y)*50)+'%';
    el.classList.toggle('selected',item===current);
  }
  function draw() {
    if (!width || !height) return;
    const half=.93*Math.max(1,.86*height/width)/zoom;
    camera.top=half; camera.bottom=-half; camera.right=half*width/height; camera.left=-camera.right;
    camera.position.set(Math.cos(yaw)*Math.cos(pitch),Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch)).multiplyScalar(6).add(center);
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    rig.apply(before?originalAt(frame):q);
    renderer.render(scene,camera);
    dots.forEach((el,i)=>pin(el,rig.handles[i]));
    knob.hidden=!!current.chain;
    if (!current.chain) {
      pin(knob,current);
      angle.value=q[current.index];
    }
    space.classList.toggle('view-original',before);
    $('see-original').setAttribute('aria-pressed',String(before));
    const caption=before?'수정한 자세 보기':'수정 전 보기';
    if ($('see-original').textContent!==caption) $('see-original').textContent=caption;
    $('undo-pose').disabled=!undo.length;
    $('redo-pose').disabled=!redo.length;
    $('reset-rig').disabled=!keys.size;
    $('remove-key').disabled=!keys.has(frame);
    drawTimeline();
    const status=before?'수정 전':current.label;
    if ($('rig-status').textContent!==status) $('rig-status').textContent=status;
  }
  function resize() {
    width=space.clientWidth; height=space.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    renderer.setSize(width,height,false);
    draw();
  }
  function choose(item) {
    current=item;
    select.value=item.key;
    axis.hidden=!item.chain;
    angle.hidden=!!item.chain;
    if (!item.chain) [angle.min,angle.max]=item.range;
    before=false;
    draw();
  }
  function saveKeys(next) {
    undo.push({frame,keys,item:current});
    if (undo.length>60) undo.shift();
    redo.length=0;
    keys=next;
    renderEdits();
  }
  function describeChange(original,pose) {
    if (!current.chain) {
      const degrees=Math.round((pose[current.index]-original[current.index])*180/Math.PI);
      return current.label+' '+(degrees>0?'+':'')+degrees+'°';
    }
    rig.apply(original);
    const start=position(current);
    rig.apply(pose);
    const delta=position(current).sub(start);
    return current.label+' '+movement(delta);
  }
  function movement(delta) {
    const moves=[['z','아래로','위로'],['y','오른쪽으로','왼쪽으로'],['x','뒤로','앞으로']];
    const [dir,negative,positive]=moves.sort((a,b)=>Math.abs(delta[b[0]])-Math.abs(delta[a[0]]))[0];
    const cm=Math.round(Math.abs(delta[dir])*100);
    return cm ? (delta[dir]>0?positive:negative)+' '+cm+'cm' : '미세 조정';
  }
  function remember(previous,label) {
    if (!q.some((v,i)=>Math.abs(v-previous[i])>1e-7)) return;
    const original=originalAt(frame);
    const next=new Map(keys);
    const delta=q.map((v,i)=>v-original[i]);
    const changes=label ? new Map() : new Map(keys.get(frame)?.changes);
    const item=label ? (hints.get(frame)?.item || current) : current;
    changes.set(item.key,label || describeChange(original,q));
    const text=[...changes.values()].join(' · ');
    next.set(frame,{frame,item,pose:q.slice(),delta,text,changes});
    saveKeys(next);
  }
  function change(next,label) {
    stop();
    const previous=q;
    before=false; q=next.slice(); remember(previous,label); draw();
  }
  function restore(from,to) {
    if (!from.length || drag) return;
    stop();
    to.push({frame,keys,item:current});
    const saved=from.pop();
    keys=saved.keys;
    before=false;
    jump(saved.frame,saved.item);
    renderEdits(); draw();
  }
  function remove(all) {
    stop();
    const next=new Map(keys);
    if (all) next.clear();
    else next.delete(frame);
    if (next.size===keys.size) return;
    saveKeys(next);
    before=false; jump(frame);
  }
  function move(base, start, dx, dy, depth=0) {
    if (!current.chain) {
      const {index,range}=current;
      const next=base.slice();
      next[index]=clamp(base[index]+(dx-dy)*.012,...range);
      return next;
    }
    const factor=camera.top*2/height;
    const delta=new V(dx,-dy,depth).multiplyScalar(factor).applyQuaternion(camera.quaternion);
    const free=axis.value==='free';
    if (!free) {
      const dir=new V();
      dir[axis.value]=1;
      const projected=dir.clone().applyQuaternion(camera.quaternion.clone().invert());
      const length=Math.hypot(projected.x,projected.y);
      const pixels=length<.24 ? -dy : (dx*projected.x-dy*projected.y)/length;
      delta.copy(dir).multiplyScalar(pixels*factor);
    }
    const normal=free && !depth ? camera.getWorldDirection(new V()) : null;
    return solve(rig,current,start.clone().add(delta),base,normal);
  }
  function pick(e) {
    const rect=space.getBoundingClientRect();
    const x=e.clientX-rect.left,y=e.clientY-rect.top;
    const hitRadius=e.pointerType==='touch'?23:16;
    let nearest=null, distance=hitRadius;
    for (const item of before?[]:[current,...rig.handles]) {
      const p=position(item).project(camera);
      const delta=Math.hypot((p.x+1)*width/2-x,(1-p.y)*height/2-y);
      if (delta<distance) { nearest=item;distance=delta; }
    }
    if (nearest) return nearest;
    cast.setFromCamera(new T.Vector2(2*x/width-1,1-2*y/height),camera);
    const node=cast.intersectObject(rig.root,true)[0]?.object.parent;
    if (!node) return null;
    if (node===current.node) return current;
    const tip=rig.handles.find(item=>item.node===node);
    return tip || node.userData.hinge || null;
  }
  listen(space,'pointerdown',e=>{
    if (drag || e.button!==0) return;
    stop();
    space.focus({preventScroll:true});
    const item=before?null:pick(e);
    if (item) choose(item);
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch,q,start:item&&position(item)};
    space.setPointerCapture(e.pointerId);
    space.classList.add('grabbing');
  });
  listen(space,'pointermove',e=>{
    if (drag?.id!==e.pointerId) return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if (drag.start) {
      q=move(drag.q,drag.start,dx,dy);
    } else {
      yaw=drag.yaw-dx*.009;
      pitch=clamp(drag.pitch+dy*.008,-1.25,1.25);
    }
    draw();
  });
  function release(e) {
    if (drag?.id!==e.pointerId) return;
    if (e.type==='pointercancel') q=drag.q;
    else if (drag.start) remember(drag.q);
    drag=null;
    space.classList.remove('grabbing');
    draw();
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) listen(space,type,release);
  function magnify(scale, x=0, y=0) {
    const old=zoom;
    zoom=clamp(zoom*scale,.7,3);
    const v=new V(x,y,0).applyQuaternion(camera.quaternion);
    center.addScaledVector(v,(1-old/zoom)*camera.top*2/height);
    draw();
  }
  listen(space,'wheel',e=>{
    e.preventDefault();
    const r=space.getBoundingClientRect();
    magnify(Math.exp(-e.deltaY*.0014), e.clientX-r.left-width/2, height/2-e.clientY+r.top);
  });
  listen(space,'keydown',e=>{
    if (drag) return;
    if (e.code==='Space') {e.preventDefault();playMotion(false);return;}
    stop();
    const d={ArrowUp:[0,-6],ArrowDown:[0,6],ArrowLeft:[-6,0],ArrowRight:[6,0],PageUp:[0,0,6],PageDown:[0,0,-6]}[e.key];
    if (d && !before) {e.preventDefault();change(move(q,position(current),...d));}
    if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z') {
      e.preventDefault(); e.shiftKey?restore(redo,undo):restore(undo,redo);
    }
  });
  listen(select,'change',()=>{stop();choose(choices.find(j=>j.key===select.value));});
  listen(angle,'pointerdown',stop);
  listen(angle,'input',()=>{
    const value=Number(angle.value);
    stop();
    sliderStart??=q;
    before=false;
    q=q.slice(); q[current.index]=value;
    draw();
  });
  listen(angle,'change',()=>{if(sliderStart)remember(sliderStart);sliderStart=null;draw();});
  listen($('align'),'click',()=>{
    const hint=hints.get(frame);
    change(originalAt(frame,true),hint ? hint.text : '목표 자세 적용');
  });
  listen($('reset-rig'),'click',()=>remove(true));
  listen($('remove-key'),'click',()=>remove(false));
  listen($('undo-pose'),'click',()=>restore(undo,redo));
  listen($('redo-pose'),'click',()=>restore(redo,undo));
  listen($('see-original'),'click',()=>{before=!before;draw();});
  listen($('zoom-in'),'click',()=>magnify(1.2));
  listen($('zoom-out'),'click',()=>magnify(1/1.2));
  listen($('home-view'),'click',home);
  axis.value='free';
  renderEdits();
  choose(rig.handles.find(h=>h.node.name===initial)||rig.handles[0]);
  home();
  resize();
  const observer=new ResizeObserver(resize);
  observer.observe(space);
  return {dispose(){
    stop();
    list.replaceChildren(); $('key-pins').replaceChildren();
    space.classList.remove('playing');
    observer.disconnect();
    events.abort();
    scene.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
    renderer.dispose();
    renderer.forceContextLoss();
    space.replaceChildren();
    space.classList.remove('grabbing','view-original');
  }};
}
