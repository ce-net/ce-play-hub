export const cruiseLimit=320
// Land packets contain a fixed-width list of close players and a UTF-8 patch.
// Distant players, labels and slow settlement state reuse the last received baseline.
const stride=26, writer=new TextEncoder(),reader=new TextDecoder()
export function packMotion(rows,metadata){
 const tail=writer.encode(metadata)
 const frame=new Uint8Array(2+stride*rows.length+tail.length)
 const view=new DataView(frame.buffer)
 view.setUint16(0,rows.length,true)
 for(let i=0;i<rows.length;i++){
 let [id,,crew,x,y,z,yaw,mode,hp,hunger,awake,pitch,roll,bearing]=rows[i],at=2+i*stride
 view.setUint32(at,id,true)
 view.setInt32(at+4,Math.round(x*1000),true)
 view.setInt16(at+8,Math.round(y*500),true)
 view.setInt32(at+10,Math.round(z*1000),true)
 view.setInt16(at+14,Math.round(yaw*4000),true)
 view.setUint8(at+16,crew)
 view.setUint8(at+17,mode+(awake?128:0))
 view.setUint8(at+18,Math.round(Math.max(0,Math.min(100,hp))))
 view.setUint8(at+19,Math.round(Math.max(0,Math.min(100,hunger))))
 view.setInt16(at+20,Math.round(pitch*4000),true)
 view.setInt16(at+22,Math.round(roll*4000),true)
 view.setInt16(at+24,Math.round(bearing*4000),true)
 }
 frame.set(tail,2+rows.length*stride)
 return frame
}
export function unpackMotion(buffer,previous){
 const view=new DataView(buffer),count=view.getUint16(0,true)
 let d={...previous,...JSON.parse(reader.decode(new Uint8Array(buffer,2+count*stride)))}
 d.people=new Array(count)
 for(let i=0;i<count;i++){
 let at=2+i*stride,id=view.getUint32(at,true),flags=view.getUint8(at+17)
 d.people[i]=[id,d.names[id],view.getUint8(at+16),view.getInt32(at+4,true)/1000,view.getInt16(at+8,true)/500,
 view.getInt32(at+10,true)/1000,view.getInt16(at+14,true)/4000,flags&127,view.getUint8(at+18),view.getUint8(at+19),
 !!(flags&128),view.getInt16(at+20,true)/4000,view.getInt16(at+22,true)/4000,view.getInt16(at+24,true)/4000]
 }
 // A crossing player can still exist in the slower distant sample.
 if(d.far?.length)for(let row of d.far)if(!Object.hasOwn(d.names,row[0]))d.people.push(row)
 return d
}

// Render hulls, riders and camera on one clock. Hold the last sample on stalls.
export function motionBuffer(hz){
 const frames=[]
 let offset,shown=-Infinity
 return {
 push(d,now){
 const lag=now*.001-d.t,prior=frames.at(-1)
 if(!prior||d.t<=prior.t||d.t-prior.t>.25||Math.abs(lag-offset)>.25){
 frames.length=0;offset=lag;shown=-Infinity
 }else offset=Math.min(lag,offset+.00008)
 frames.push({t:d.t,rows:new Map(d.people.map(row=>[row[0],row]))})
 if(frames.length>12)frames.shift()
 },
 sample(now){
 const last=frames.at(-1)
 shown=Math.max(shown,Math.min(last.t,now*.001-offset-2/hz))
 while(frames.length>2&&frames[1].t<=shown)frames.shift()
 const [a,b]=frames
 const f=b?Math.max(0,Math.min(1,(shown-a.t)/(b.t-a.t))):0
 return row=>{
 const key=row[0],u=a.rows.get(key),v=b?.rows.get(key)
 if(!u||!v||u[7]!==row[7]||v[7]!==row[7]||u[2]!==row[2]||v[2]!==row[2]||
 Math.hypot(u[3]-row[3],u[4]-row[4],u[5]-row[5])>12)return row
 const r=row.slice()
 for(let j of [3,4,5,6,11,12,13]){
 let diff=v[j]-u[j]
 if(j>=6&&Math.abs(diff)>Math.PI)diff=Math.atan2(Math.sin(diff),Math.cos(diff))
 r[j]=u[j]+diff*f}
 return r
 }
 }
 }
}
import * as T from 'three'
import * as C from 'cannon-es'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import font from '@fontsource/barlow/files/barlow-latin-600-normal.woff2'
import condensed from '@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2'
for(let [name,url] of [['B',font],['C',condensed]]){let face=new FontFace(name,'url('+url+')');document.fonts.add(face);face.load()}
const $=id=>document.getElementById(id),V=T.Vector3,pi=Math.PI
const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true}), canvas=renderer.domElement
document.body.prepend(canvas)
renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap
const scene=new T.Scene(),camera=new T.PerspectiveCamera(39,1,.2,155)
scene.background=new T.Color(0xaad9de);scene.fog=new T.FogExp2(0xb6d9db,.022)
function lights(s){
 s.add(new T.HemisphereLight(0xfffaff,0xb4c5db,1.68))
 let sun=new T.DirectionalLight(0xffedc4,2.16);sun.position.set(-12,21,8);s.add(sun);return sun
}
let sun=lights(scene);sun.castShadow=true;Object.assign(sun.shadow.camera,{left:-22,right:22,top:22,bottom:-22,near:.1,far:75});sun.shadow.mapSize.set(2048,2048);sun.shadow.normalBias=.025;sun.shadow.bias=-.00025
const cube=new T.BoxGeometry(),rock=new T.DodecahedronGeometry(1),mats={},cyls={}
function group(p,x=0,y=0,z=0){let g=new T.Group();p.add(g);g.position.set(x,y,z);return g}
function mesh(p,geo,c,x,y,z,w,h,d){
 let m=new T.Mesh(geo,typeof c==='object'?c:mats[c]??=new T.MeshStandardMaterial({color:c,flatShading:true}))
 m.position.set(x,y,z);m.scale.set(w,h,d);m.castShadow=m.receiveShadow=true;p.add(m);return m
}
const box=(p,c,x,y,z,w,h,d)=>mesh(p,cube,c,x,y,z,w,h,d)
function cyl(p,c,x,y,z,r,h,t=1,n=12){let k=t+'_'+n;return mesh(p,cyls[k]??=new T.CylinderGeometry(t,1,1,n),c,x,y,z,r,h,r)}
const dark=0x243039,iron=0x526374,rim=0x9baaae,white=0xf5efdb,orange=0xff780e,yellow=0xffbb20,black=0x13212a,cyan=0x4affde,red=0xdc4033
const mergedMaterial=new T.MeshStandardMaterial({vertexColors:true,flatShading:true})
function batch(g){
 g.updateWorldMatrix(true,true);let inv=g.matrixWorld.clone().invert(),geos=[]
 g.traverse(m=>{if(!m.isMesh)return
 let a=m.geometry.index?m.geometry.toNonIndexed():m.geometry.clone()
 a.applyMatrix4(new T.Matrix4().multiplyMatrices(inv,m.matrixWorld))
 a.deleteAttribute('uv');let colors=new Float32Array(a.attributes.position.count*3)
 for(let i=0;i<colors.length;i+=3)m.material.color.toArray(colors,i)
 a.setAttribute('color',new T.BufferAttribute(colors,3));geos.push(a)})
 g.clear();if(geos.length)mesh(g,mergeGeometries(geos),mergedMaterial,0,0,0,1,1,1)
}
const names=['Conveyor','Drill','Smelter','Turbine','Cannon','Barrier','Salvage'],cost=[1,8,9,5,8,2,0],watts=[1,5,6,-20,4,0,0]
function machine(k){
 let root=new T.Group(),g=group(root)
 if(k!==6)for(let i of [-1,1])for(let j of [-1,1]){
 box(g,dark,.73*i,.16,.71*j,.32,.32,.36)
 box(g,rim,.73*i,.12,.71*j,.34,.07,.38)}
 if(k===0){
 box(g,black,0,.31,0,2,.23,1.55)
 for(let j of [-1,1]){
 box(g,iron,0,.41,j*.78,2,.21,.15)
 box(g,yellow,0,.53,j*.78,1.63,.05,.12)
 for(let i of [-1,1])box(g,dark,i*.86,.46,j*.79,.21,.23,.18)
 box(g,white,0,.515,j*.19,.14,.025,.52).rotation.y=j*.63}
 for(let i=-4;i<=4;i++)box(g,iron,i*.22,.46,0,.18,.067,1.37)
 }else if(k===1||k===2){
 box(g,dark,0,.36,0,1.96,.27,1.91)
 for(let i of [-1,1])for(let j of [-1,1]){
 box(g,iron,i*.77,.99,j*.74,.27,1.3,.29)
 box(g,orange,i*.77,1.53,j*.74,.31,.67,.33)
 box(g,white,i*.77,1.32,j*.74,.32,.1,.34)
 cyl(g,rim,i*.77,1.93,j*.74,.085,.12)}
 if(k===1){
 cyl(g,rim,0,1,0,.38,1.42)
 for(let i=0;i<6;i++)cyl(g,dark,0,.57+i*.15,0,.52,.1,.8)
 box(g,dark,0,1.82,0,1.91,.24,1.88)
 cyl(g,orange,0,2.11,0,.81,.47,1,8);cyl(g,yellow,0,2.37,0,.8,.09,1,8)
 let drill=group(root,0,2.5,0);root.spin=drill
 cyl(drill,iron,0,0,0,.51,.24,1,8)
 for(let i=0;i<4;i++)box(drill,dark,0,.12,0,.13,.1,1.05).rotation.y=i*pi/4
 cyl(drill,yellow,0,.2,0,.27,.14,1,8)
 }else{
 cyl(g,orange,0,1.26,0,.97,1.52,1,8)
 for(let y of [.68,1.69,2.03])cyl(g,dark,0,y,0,1,.14,1,8)
 cyl(g,iron,0,2.21,0,.91,.27,.63,8)
 for(let i of [-1,1]){
 let h=i===1?1.21:.77
 cyl(g,dark,i*.38,2.3+h/2,-.22,.25,h)
 cyl(g,orange,i*.38,2.13+h,-.22,.27,.32)
 cyl(g,white,i*.38,2.13+h,-.22,.275,.12)
 cyl(g,iron,i*.38,2.32+h,-.22,.31,.11)
 cyl(g,black,i*.38,2.38+h,-.22,.215,.03)}
 box(g,black,0,1.18,.92,1.15,.79,.19)
 for(let i=-2;i<=2;i++)box(g,0xffb221,i*.2,1.19,1.03,.12,.53,.04)
 }
 box(g,orange,0,.72,.94,1.2,.42,.23)
 for(let i=-2;i<=2;i++)box(g,black,i*.2,.72,1.065,.11,.3,.02).rotation.z=-.4
 box(g,black,.78,1.72,.94,.29,.28,.13);box(g,cyan,.78,1.72,1.02,.19,.11,.05)
 }else if(k===3){
 cyl(g,dark,0,.28,0,.84,.56,.8,8);cyl(g,orange,0,.76,0,.56,.51,.78)
 cyl(g,white,0,2.45,0,.36,3.2,.48);cyl(g,orange,0,1.3,0,.36,.31)
 box(g,dark,0,4,0,.63,.62,1.05);box(g,white,0,4.16,0,.69,.42,1.1)
 let rotor=group(root,0,4,.67);root.spin=rotor
 for(let i=0;i<3;i++){let arm=group(rotor);arm.rotation.z=i*2*pi/3
 box(arm,white,0,1.12,0,.23,2.1,.1).rotation.y=.36;box(arm,orange,0,2.08,0,.24,.31,.12)}
 cyl(rotor,orange,0,0,0,.37,.49,.7).rotation.x=pi/2
 }else if(k===4){
 cyl(g,dark,0,.47,0,.96,.46,.81,8);cyl(g,orange,0,.81,0,.68,.27)
 let head=group(root,0,1.2,0);root.spin=head
 box(head,iron,0,0,0,1.15,.71,1.07)
 for(let i of [-1,1]){box(head,orange,0,.06,.49*i,1.18,.77,.29)
 cyl(head,black,.81,.14,i*.26,.15,1.59).rotation.z=pi/2
 cyl(head,rim,1.44,.14,i*.26,.17,.22).rotation.z=pi/2}
 box(head,red,0,.42,0,.35,.16,.32)
 }else if(k===5){
 box(g,iron,0,.88,0,1.96,1.33,.67)
 for(let i of [-1,1])box(g,dark,i*.75,.81,0,.25,1.6,.83)
 box(g,yellow,0,1.56,0,2,.14,.8)
 }else{
 box(g,orange,0,0,0,.28,2,.28);box(g,iron,0,.87,0,1.51,.58,.56)
 box(g,dark,0,-.77,0,.35,.64,.35);g.rotation.z=-.72}
 batch(g);if(root.spin)batch(root.spin);return root
}
const templates=names.map((_,i)=>machine(i))
function copy(k){let o=templates[k].clone();o.spin=o.children[1];return o}
renderer.setSize(168,168,false)
names.forEach((name,k)=>{
 let s=new T.Scene(),c=new T.OrthographicCamera(-1,1,1,-1,.1,50),o=copy(k);lights(s);s.add(o)
 let bounds=new T.Box3().setFromObject(o),size=bounds.getSize(new V()),radius=Math.max(size.y*.56,size.x*.69)
 o.position.sub(bounds.getCenter(new V()));c.position.set(4,3.3,6);c.lookAt(0,0,0);c.zoom=1/radius;c.updateProjectionMatrix()
 renderer.setClearColor(0,0);renderer.render(s,c)
 let b=document.createElement('button');b.innerHTML='<i>'+(k+1)+'</i><img draggable=false src="'+canvas.toDataURL()+'">'+name;b.title=name+' • '+cost[k]+' steel';b.onclick=()=>select(k);document.querySelector('nav').append(b)
})
let seed=1983
function rand(){seed=seed*16807%2147483647;return seed/2147483647}
const pick=a=>a[Math.floor(rand()*a.length)]
let land=group(scene)
function river(x){return -7.8-.28*x+1.1*Math.sin(x*.46)}
function height(x,z){
 let d=z-river(x)
 if(d<0&&d>-4)return -1.6
 if(d<=-4)return Math.min(12,(-d-4)*(.37+.18*Math.cos(x*.38))+.5*Math.sin(x+z))
 return Math.max(0,Math.abs(x)-10,z-8)*.39
}
let plane=new T.PlaneGeometry(80,72,160,144).rotateX(-pi/2).toNonIndexed(),pos=plane.attributes.position,colors=[]
for(let i=0;i<pos.count;i+=3){
 let x=pos.getX(i),z=pos.getZ(i),d=z-river(x),v=.5+.25*Math.sin(x*1.5+z)+.15*Math.cos(2*z-x*.5)+rand()*.19
 let col=new T.Color(0x82ab49).lerp(new T.Color(0xc3cf66),v)
 if(Math.abs(z+.17*Math.sin(x))<1.8+rand()*.55&&Math.abs(x)<5.5+rand()||Math.abs(d)<.7||Math.abs(d+4)<.7)col.set(0xc59b63).lerp(new T.Color(0xebcf8c),rand()*.68)
 for(let j=i;j<i+3;j++){pos.setY(j,height(pos.getX(j),pos.getZ(j))-.025);colors.push(col.r,col.g,col.b)}
}
plane.setAttribute('color',new T.Float32BufferAttribute(colors,3));plane.computeVertexNormals()
let ground=new T.Mesh(plane,mergedMaterial);scene.add(ground);ground.receiveShadow=true
box(land,0x24bace,0,-.52,-10,80,.12,49)
function stone(g,x,y,z,s,c){let m=mesh(g,rock,c,x,y,z,s,s*(.61+rand()*.53),s*.92);m.rotation.set(rand(),rand(),rand());return m}
function pine(x,y,z,s){
 cyl(land,0x694635,x,y+s*.35,z,.085*s,.72*s,.68,6)
 let tint=pick([[0x155343,0x227456,0x419558],[0x184e46,0x226455,0x33806a],[0x205a39,0x388044,0x62a046]])
 for(let i=0;i<3;i++)cyl(land,tint[i],x,y+s*(.43+.22*i),z,s*(.32-i*.052),s*.55,.025,7).rotation.y=rand()*3
}
for(let i=0;i<240;i++){
 let x=rand()*66-33,z=river(x)-6-rand()*20,y=height(x,z),s=1+rand()*3,h=s*(1+rand()*2)
 cyl(land,pick([0x627783,0x82929a,0x576d79,0x98a4a4]),x,y+h*.29,z,s,h,.78,6)
 cyl(land,0x779457,x,y+h*.79,z,.79*s,.21,.96,6)
 if(i%2)pine(x,y+h*.79,z,s)
}
batch(land);land=group(scene)
for(let i=0;i<950;i++){
 let x=rand()*52-26,z=rand()*38-22,d=z-river(x),y=height(x,z)
 if(d<0&&d>-4){box(land,0x88e4e1,x,-.45,z,.13+rand()*.91,.012,.04).rotation.y=.27;continue}
 if(d>0&&Math.abs(x)<9.6&&z<7.8&&z>-5)continue
 if(rand()<.64)pine(x,y,z,1+rand()*4.3)
 else stone(land,x,y,z,.23+rand()*1.36,pick([0x586268,0x858781,0xa6a493]))
}
for(let i=0;i<180;i++){
 let x=rand()*40-20,z=river(x)+(i%2?-4:0)+rand()*.9-.45
 stone(land,x,-.43,z,rand()*.71+.25,pick([0x69777b,0x92958b,0x575e61]))
}
batch(land);land=group(scene)
const deposits=[[-4,0],[6,4],[-8,4],[2,-4]]
for(let [x,z] of deposits){
 for(let i=0;i<27;i++){let a=i*2.4,r=.55+rand()*.99;stone(land,x+r*Math.cos(a),.07,z+r*Math.sin(a),.19+rand()*.39,pick([0x89462f,0xde692c,0xed924a,0x5d5857]))}
}
for(let i=0;i<1900;i++){
 let x=rand()*25-12,z=rand()*19-8,y=height(x,z)
 if(y<0)continue
 if(Math.abs(z)<2&&Math.abs(x)<6){if(rand()<.25)stone(land,x,.005,z,rand()*.09,0xa17d54);continue}
 let c=pick([0x66933a,0x719c37,0xaac74f,0xdad95d])
 for(let j=-1;j<=1;j++)cyl(land,c,x+.06*j,y+.063,z,.046,rand()*.21+.09,0,3).rotation.z=-j*.39
 if(rand()<.15)stone(land,x,y+.18,z,.074,pick([0xfff8d4,0xffb321,0xff8323]))
}
batch(land)
const world=new C.World({gravity:new C.Vec3(0,-12,0)})
world.defaultContactMaterial.friction=.12
const floor=new C.Body({shape:new C.Plane()});floor.quaternion.setFromEuler(-pi/2,0,0);world.addBody(floor)
const cells=new Map(),ore=[],drones=[],shots=[],dust=[],dirs=[[1,0],[0,1],[-1,0],[0,-1]],snap=x=>Math.round(x/2)*2
const key=(x,z)=>x+','+z,at=(x,z)=>cells.get(key(snap(x),snap(z)))
let steel=20,delivered=0,wave=0,hp=100,waiting=0,spawn=0,kills=0,selected=-1,rot=0,demand,capacity,paused=false,over=false,clock=0
let toastTime
function toast(t){$('toast').textContent=t;$('toast').hidden=false;clearTimeout(toastTime);toastTime=setTimeout(()=>$('toast').hidden=true,2200)}
function add(k,x,z,r=0,locked=false){
 let o=copy(k);scene.add(o);o.position.set(x,0,z);o.rotation.y=-r*pi/2
 let m={k,x,z,r,locked,o,t:0,h:5};cells.set(key(x,z),m)
 if(k===0||k===5){
 m.body=new C.Body({shape:new C.Box(new C.Vec3(1,k?.8:.24,k?.42:.76)),position:new C.Vec3(x,k?.8:.24,z)})
 m.body.quaternion.setFromEuler(0,-r*pi/2,0);world.addBody(m.body)}
}
function remove(m){cells.delete(key(m.x,m.z));scene.remove(m.o);if(m.body)world.removeBody(m.body)}
function save(){
 if(over)return
 try{localStorage.setItem('ridge-v1',JSON.stringify({steel,delivered,wave,layout:[...cells.values()].map(({k,x,z,r,locked})=>[k,x,z,r,locked])}))}catch{}
}
let data
try{data=JSON.parse(localStorage.getItem('ridge-v1'))}catch{}
if(data){({steel,delivered,wave}=data);data.layout.forEach(a=>add(...a))}
else{add(1,-4,0,0,true);add(0,-2,0,0,true);add(2,4,0,0,true);add(3,-6,-2,0,true)}
function hud(){
 demand=capacity=0
 for(let {k} of cells.values()){if(watts[k]>0)demand+=watts[k];else capacity-=watts[k]}
 $('steel').textContent=steel+' steel';$('power').textContent=demand+' / '+capacity+' kW';$('power').style.color=demand>capacity?'#ff7358':''
 let stage=delivered<5?0:wave===0&&!waiting&&!spawn&&!drones.length?1:2
 let [phase,goal,desc,label,n,max]=[
 ['01  /  PRODUCTION','First steel','Place two conveyors in the marked gap to feed the smelter.','Ore delivered',delivered,5],
 ['02  /  FORTIFY','Secure the valley','Build a cannon near the smelter. A powered cannon starts the first raid.','Cannons',[...cells.values()].filter(m=>m.k===4).length,1],
 ['03  /  DEFENSE','Drone wave '+(wave+1),waiting?'Incoming in '+Math.ceil(waiting)+'s. Expand production and reinforce the smelter.':'Protect the smelter. '+(drones.length+spawn)+' drones remaining.','Smelter integrity',hp,100]][stage]
 if(stage===0&&at(0,0)&&at(2,0))desc='Check the arrows. Ore must travel from the drill to the smelter.'
 if(demand>capacity)desc='Overload! Add a turbine or salvage equipment to restore power.'
 $('phase').textContent=phase;$('goal').textContent=goal;$('desc').textContent=desc
 $('progress').innerHTML='<span>'+label+'</span><span>'+n+' / '+max+'</span>';$('bar').style.width=Math.min(100,n/max*100)+'%'
}
function select(k){
 if(selected===k&&k>=0)rot=(rot+1)%4
 else rot=0
 selected=k
 document.querySelectorAll('nav button').forEach((b,i)=>b.classList.toggle('active',i===k))
 $('info').innerHTML=k<0?'Select a part to build':k===6?'Salvage • Click a player-built part to refund it':'<strong>'+names[k]+'</strong>　'+cost[k]+' steel　'+(watts[k]<0?'+':'')+Math.abs(watts[k])+' kW　'+['E →','S ↓','W ←','N ↑'][rot]
 preview()
}
function valid(x,z,k){
 let m=at(x,z)
 if(k<0)return 'Choose a part first'
 if(k===6)return !m?'Select a machine':m.locked?'Starter equipment is fixed':''
 if(m)return 'Occupied • Use Salvage to remove'
 if(Math.abs(x)>8||z>6||z< -4||z<river(x)+1)return 'Outside the build area'
 if(k===1&&!deposits.some(([a,b])=>a===x&&b===z))return 'Drills need orange ore deposits'
 if(steel<cost[k])return 'Need more steel • Salvage a part'
 return ''
}
function build(x,z){
 let err=valid(x,z,selected)
 if(err)return toast(err)
 if(selected===6){let m=at(x,z);steel+=cost[m.k];remove(m)}
 else{steel-=cost[selected];add(selected,x,z,rot)}
 save();hud();preview()
}
const pellet=new T.IcosahedronGeometry(.31,0)
function emit(m){
 let [a,b]=dirs[m.r],x=m.x+a*1.27,z=m.z+b*1.27
 if(ore.length>=42||ore.some(q=>q.body.position.distanceTo(new C.Vec3(x,.85,z))<.71))return
 let body=new C.Body({mass:1,shape:new C.Sphere(.31),position:new C.Vec3(x,1.12,z)})
 body.velocity.set(a,0,b);world.addBody(body);ore.push({body,o:mesh(scene,pellet,0xb55629,x,1,z,1,1,1),life:16})
}
function puff(x,y,z,c,v){
 let o=mesh(scene,rock,c,x,y,z,.12,.12,.12);o.castShadow=false;dust.push({o,v,t:1})
}
const enemy=new T.Group()
box(enemy,dark,0,0,0,.96,.53,.77);box(enemy,red,0,.21,0,.89,.28,.7);box(enemy,0xff401d,0,0,.41,.66,.12,.08)
for(let i of [-1,1]){cyl(enemy,black,i*.62,0,0,.34,.23);cyl(enemy,red,i*.62,.13,0,.31,.05)}
batch(enemy)
function fire(m,target){
 if(!target||m.t>0||demand>capacity)return
 let p=new V(m.x,1.42,m.z),v=target.position.clone().sub(p),d=v.length()
 if(d>9)return
 m.o.spin.rotation.y=m.r*pi/2-Math.atan2(v.z,v.x);m.t=.66
 v.normalize().multiplyScalar(14);v.y+=d/14*2
 shots.push({o:mesh(scene,rock,0xffba27,p.x,p.y,p.z,.17,.17,.17),v,t:1})
}
function step(dt){
 clock+=dt
 let on=demand<=capacity,armed=false
 for(let m of cells.values()){
 m.t-=dt
 if(m.k===3)m.o.spin.rotation.z+=dt*1.23
 if(!on)continue
 if(m.k===1){m.o.spin.rotation.y+=dt*3;if(m.t<=0){emit(m);m.t=1.47}}
 if(m.k===2&&m.t<=0){puff(m.x+.38,3.95,m.z-.22,0xe4e7de,new V(.54,1.13,-.2));m.t=.24}
 if(m.k===4){armed=true;let p=m.o.position;fire(m,drones.slice().sort((a,b)=>a.position.distanceTo(p)-b.position.distanceTo(p))[0])}
 }
 for(let q of ore.slice()){
 let b=q.body,p=b.position,m=at(p.x,p.z)
 if(on&&m?.k===0&&p.y>.44){
 let [a,c]=dirs[m.r],v=b.velocity
 v.x+=dt*9*(a*2.4-(a?0:(p.x-m.x)*5)-v.x)
 v.z+=dt*9*(c*2.4-(c?0:(p.z-m.z)*5)-v.z)}
 let arrive=on&&m?.k===2&&p.y>.48
 if(arrive||(q.life-=dt)<0){
 if(arrive){delivered++;steel+=3;save();hud()}
 world.removeBody(b);scene.remove(q.o);ore.splice(ore.indexOf(q),1)
 }}
 world.step(dt)
 for(let q of ore){q.o.position.copy(q.body.position);q.o.quaternion.copy(q.body.quaternion)}
 if(delivered>=5&&(wave||armed)&&!waiting&&!spawn&&!drones.length){waiting=wave?25:10;hud()}
 if(waiting>0){let last=Math.ceil(waiting);waiting=Math.max(0,waiting-dt);if(!waiting)spawn=4+wave*2;if(last!==Math.ceil(waiting))hud()}
 if(spawn&&Math.floor(clock/1.65)!==Math.floor((clock-dt)/1.65)){
 let o=enemy.clone();o.position.set(Math.random()*14-6,1.53,-12);o.health=2+Math.floor(wave/2);o.hit=0;scene.add(o);drones.push(o);spawn--;hud()}
 for(let d of drones.slice()){
 let p=d.position,v=new V(4,1.5,0).sub(p);d.hit-=dt
 let wall=at(p.x,p.z)
 if(v.length()<1.27||wall?.k===5){
 if(d.hit<0){d.hit=.84;if(wall?.k===5){if(--wall.h<=0)remove(wall)}else{hp=Math.max(0,hp-10);hud();if(!hp){over=true;paused=true;$('paused').textContent='Smelter lost · Click to retry';$('paused').hidden=false;return}}}}
 else p.addScaledVector(v.normalize(),dt*Math.min(2.3,1+wave*.11))
 }
 for(let q of shots.slice()){
 q.v.y-=4*dt;q.o.position.addScaledVector(q.v,dt)
 let d=drones.find(d=>d.position.distanceTo(q.o.position)<.78)
 if(d&&--d.health<=0){
 for(let i=0;i<9;i++)puff(...d.position.toArray(),i%2?orange:dark,new V(Math.random()*3-1.5,Math.random()*2,Math.random()*3-1.5))
 scene.remove(d);drones.splice(drones.indexOf(d),1);steel++
 if(!spawn&&!drones.length){wave++;hp=100;steel+=10;toast('Wave cleared • +10 steel');save()}
 hud()}
 if(d||(q.t-=dt)<=0){scene.remove(q.o);shots.splice(shots.indexOf(q),1)}
 }
 for(let q of dust.slice()){
 q.o.position.addScaledVector(q.v,dt);q.t-=dt*.68;q.o.scale.setScalar(.09+.19*Math.sin(q.t*pi))
 if(q.t<=0){scene.remove(q.o);dust.splice(dust.indexOf(q),1)}}
}

let yaw=.47,pitch=.68,dist=21,focus=new V(),drag=null,hover=null,ghost,keys=new Set()
const ray=new T.Raycaster(),floorPlane=new T.Plane(new V(0,1,0),0)
function view(){
 let d=dist*Math.max(1,1.35/camera.aspect)
 camera.position.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).multiplyScalar(d).add(focus)
 camera.lookAt(focus);camera.updateMatrixWorld()
}
function resize(){
 renderer.setPixelRatio(Math.min(1.5,devicePixelRatio,1920/innerWidth))
 renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();view()
}
onresize=resize;resize()
function tile(e){
 ray.setFromCamera(new T.Vector2(2*e.clientX/innerWidth-1,1-2*e.clientY/innerHeight),camera)
 let p=ray.ray.intersectPlane(floorPlane,new V())
 return p?[snap(p.x),snap(p.z)]:null
}
let guides=[0,2].map(x=>{
 let o=group(scene,x,.12,0)
 for(let a of [-1,1]){
 for(let i=-2;i<=2;i++){
 box(o,yellow,a*.9,0,i*.36,.066,.052,.25)
 box(o,yellow,i*.36,0,a*.9,.25,.052,.066)}
 box(o,white,0,.025,a*.19,.12,.055,.56).rotation.y=a*.69}
 batch(o);return o
})
let grid=new T.GridHelper(18,9,0xfff6c3,0xfff6c3);grid.position.y=.035;grid.material.transparent=true;grid.material.opacity=.24;scene.add(grid)
let previewMat=new T.MeshBasicMaterial({color:cyan,transparent:true,opacity:.48,depthWrite:false})
function preview(){
 if(ghost)scene.remove(ghost)
 grid.visible=!!hover&&selected>=0&&!drag
 if(!grid.visible||!hover)return
 let [x,z]=hover
 if(Math.abs(x)>8||z< -4||z>6)return
 ghost=selected===6||at(x,z)?new T.Mesh(cube,previewMat):copy(selected)
 if(ghost.isMesh)ghost.scale.set(1.94,.06,1.94)
 ghost.position.set(x,.09,z);ghost.rotation.y=-rot*pi/2
 previewMat.color.set(valid(x,z,selected)||selected===6?red:cyan)
 ghost.traverse(m=>{if(m.isMesh){m.material=previewMat;m.castShadow=false}})
 scene.add(ghost)
}
function pan(x,z){
 focus.x=T.MathUtils.clamp(focus.x+x*Math.cos(yaw)+z*Math.sin(yaw),-9,9)
 focus.z=T.MathUtils.clamp(focus.z+z*Math.cos(yaw)-x*Math.sin(yaw),-6,7)
}
canvas.oncontextmenu=e=>e.preventDefault()
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,b:e.button,moved:false}}
canvas.onpointermove=e=>{
 if(drag){
 let dx=e.clientX-drag.x,dy=e.clientY-drag.y
 if(!drag.moved&&Math.hypot(dx,dy)<5)return
 drag.moved=true;drag.x=e.clientX;drag.y=e.clientY
 if(drag.b===0){yaw-=dx*.007;pitch=T.MathUtils.clamp(pitch+dy*.005,.32,1.42)}
 else pan(-dx*dist/950,-dy*dist/690)
 view();hover=null
 }else hover=tile(e)
 preview()
}
canvas.onpointerleave=()=>{hover=null;preview()}
canvas.onpointercancel=()=>{drag=null}
canvas.onpointerup=e=>{
 if(drag&&!drag.moved&&drag.b===0&&!over&&$('menu').hidden){let p=tile(e);if(p)build(...p)}
 drag=null
}
canvas.ondblclick=e=>{let p=tile(e),m=p&&at(...p);if(m?.k===4&&drones.length){m.t=0;fire(m,drones.slice().sort((a,b)=>a.position.distanceTo(m.o.position)-b.position.distanceTo(m.o.position))[0])}}
canvas.onwheel=e=>{dist=T.MathUtils.clamp(dist*Math.exp(e.deltaY*.001),8,35);view();hover=null;preview()}
$('center').onclick=()=>{yaw=.47;pitch=.68;dist=21;focus.set(0,0,0);view();$('menu').hidden=true}
$('quality').onclick=()=>{renderer.shadowMap.enabled=!renderer.shadowMap.enabled;$('quality').textContent='Shadows '+(renderer.shadowMap.enabled?'on':'off')}
$('pause').onclick=()=>{if(over)return;paused=!paused;$('paused').hidden=!paused;$('pause').textContent=paused?'▶':'Ⅱ'}
$('help').onclick=$('resume').onclick=()=>{$('menu').hidden=!$('menu').hidden}
$('restart').onclick=()=>{if(confirm('Reset this valley and all progress?')){try{localStorage.removeItem('ridge-v1')}catch{}location.reload()}}
$('paused').onclick=()=>over?location.reload():$('pause').click()
onkeydown=e=>{
 let k=e.key.toLowerCase();keys.add(k)
 if(e.repeat)return
 if(k==='escape'){$('menu').hidden?select(-1):$('menu').hidden=true;return}
 if(!$('menu').hidden)return
 if(k===' '){e.preventDefault();$('pause').click()}
 if(k==='r'&&selected>=0)select(selected)
 if(/^[1-7]$/.test(k)&&selected!==+k-1)select(+k-1)
}
onkeyup=e=>keys.delete(e.key.toLowerCase());onblur=()=>keys.clear()
hud();select(0)
let last=performance.now(),acc=0
function frame(t){
 let dt=Math.min(.1,(t-last)/1000);last=t
 if(!paused&&$('menu').hidden&&!document.hidden){
 acc+=dt;while(acc>=1/60&&!over){step(1/60);acc-=1/60}
 }
 let dx=keys.has('d')-keys.has('a'),dz=keys.has('s')-keys.has('w')
 if(dx||dz){pan(dx*dt*8,dz*dt*8);view();hover=null;preview()}
 for(let g of guides)g.visible=!at(g.position.x,0)&&delivered<5
 renderer.render(scene,camera);requestAnimationFrame(frame)
}
if(location.hash==='#test')window.ridge={project(x,z){let v=new V(x,0,z).project(camera);return [(v.x+1)*innerWidth/2,(1-v.y)*innerHeight/2]},advance(n){for(let i=0;i<n*60&&!over;i++)step(1/60);return {steel,delivered,wave,hp,demand,capacity}}}

function sandbox(){
let orbitalWS=null,spaceID=0,orbitActive=false,spaceOre=0,lastMsg=0,remoteShips=new Map(),oreBodies=[]
const designs=new Map()
let publication=0,published=null,sharedYard=null,freightNode=0,clockTarget=null,myCrew=0
function publishHull(){
 let body=piloting?ship:null
 if(published===body||!spaceID)return
 published=body;publication++
 let cells=body?[...map.values()].filter(p=>p.b===body).map(p=>[p.x-core.x,p.y-core.y,p.z-core.z,p.k,p.d]):null
 if(cells?.length>384){toast('Hull too large to share · 384 welded parts maximum');cells=null}
 spaceSend({op:'hull',cells})
}
function remoteModel(n,version){
 const m=group(s),blueprint=designs.get(n)
 if(version&&blueprint?.version===version){
 for(let [x,y,z,k,d] of blueprint.cells){
 let block=parts[k].clone();block.position.set(x,y,z);block.quaternion.setFromUnitVectors(front,axes[d]);m.add(block)}
 }else{
 box(m,iron,0,0,0,.68,1,.55);box(m,orange,0,.75,0,.58,.55,.56);box(m,cyan,0,.75,-.3,.47,.2,.09)
 for(let j of [-1,1])box(m,dark,j*.18,-.65,0,.22,.65,.28)}
 m.version=version;m.to=vec();m.orientation=new T.Quaternion()
 m.beam=new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({color:0xff8359}))
 m.beam.frustumCulled=false;s.add(m.beam)
 return m
}
function forget(n,m){
 s.remove(m,m.beam);m.beam.geometry.dispose();m.beam.material.dispose();remoteShips.delete(n)
}
function glidePeers(dt,center){
 for(let m of remoteShips.values()){
 m.position.lerp(m.to,1-Math.exp(-dt*23));m.quaternion.slerp(m.orientation,1-Math.exp(-dt*22))
 let target=remoteShips.get(m.firing)
 m.beam.visible=!!target
 if(target)m.beam.geometry.setFromPoints([m.position,target.position])
 m.visible=m.position.distanceToSquared(center)>2.25
 }}
function spaceSend(data){
 if(orbitalWS?.readyState===1)orbitalWS.send(JSON.stringify(data))
 else if(['replace','commission','mine'].includes(data.op)&&scenario==='launch')toast('Waiting for the orbital link')}
function correctPosition(at){
 let target=vec(...at)
 if(piloting&&ship){
 let delta=target.sub(core.m.position)
 let assembly=new Set([ship])
 for(let b of assembly)for(let j of [...links,...hinges]){
 if(j.bodyA===b&&j.bodyB.mass)assembly.add(j.bodyB)
 if(j.bodyB===b&&j.bodyA.mass)assembly.add(j.bodyA)}
 for(let b of assembly){b.position.vadd(cv(delta),b.position);b.velocity.setZero();b.aabbNeedsUpdate=true}
 for(let p of map.values())if(assembly.has(p.b))p.m.position.copy(pos(p))
 flightSetting('assist')
 }else{eye.copy(target);vel.set(0,0,0)}
}
function connectedSpace(){
 if(!location.host||location.protocol==='about:'||location.protocol==='file:')return
 orbitalWS=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/mp')
 orbitalWS.onmessage=e=>{
 if(typeof e.data!=='string')return
 let d=JSON.parse(e.data)
 if(d.design){designs.set(d.design,d);return}
 if(d.impulse){
 if(piloting&&publication===d.version){ship.applyImpulse(new C.Vec3(...d.impulse));toast('Hull contact')}
 return}
 if(d.correct)correctPosition(d.correct)
 if(d.notice){toast(d.notice);return}
 if(d.hit){life-=12;hitAt=simTime;return}
 if(d.down){stop();toast('Ship lost in battle');return}
 if(d.id){
 spaceID=d.id;spaceSend({op:'join',n:Number(sessionStorage.getItem('crew'))||0});spaceSend({op:'flight'})
 if(!oreBodies.length)for(let r of d.rocks){
 let g=group(s,r.x,r.y,r.z)
 mesh(g,rock,0x48596e,0,0,0,r.r,r.r,r.r)
 for(let j=0;j<8;j++)cyl(g,0x6dece3,Math.sin(j*2.4)*r.r*.71,0,Math.cos(j*2.4)*r.r*.71,r.r*.19,r.r*1.72,.65,5).rotation.z=j*.7
 batch(g)
 let b=new C.Body({position:new C.Vec3(r.x,r.y,r.z),shape:new C.Sphere(r.r*.87)})
 sim.addBody(b);oreBodies.push({g,r,b})}
 return}
 if(!d.fleet)return
 let restored=!orbitActive
 if(restored||Math.abs(planetTime-d.t)>1)alignClock(d.t)
 orbitActive=true;spaceOre=d.crystal;sharedYard=d.yard;clockTarget=d.t
 if(restored&&!$('colony').hidden)colonyPanel()
 oreBodies.forEach((r,i)=>{r.g.visible=d.remaining[i]>0;r.b.collisionFilterMask=r.g.visible?-1:0})
 let active=new Set()
 for(let [n,c,x,y,z,heading,hp,q,version,role,load,built,fire,pitch] of d.fleet){
 if(n===spaceID){myCrew=c;continue}
 active.add(n)
 let m=remoteShips.get(n)
 if(m&&m.version!==version){forget(n,m);m=null}
 if(!m){m=remoteModel(n,version);m.position.set(x,y,z);remoteShips.set(n,m)}
 m.to.set(x,y,z);m.firing=fire
 if(q)m.orientation.fromArray(q)
 else m.orientation.setFromEuler(new T.Euler(pitch||0,-heading,0,'YXZ'))
 if(role)for(let [i,b] of m.children.entries())b.visible=i<=built*m.children.length
 }
 for(let [n,m] of remoteShips)if(!active.has(n)){forget(n,m);designs.delete(n)}
 }
 orbitalWS.onclose=()=>{
 for(let [n,m] of remoteShips)forget(n,m)
 designs.clear();published=null;publication=0;spaceID=0;orbitActive=false;clockTarget=null;sharedYard=null
 for(let a of oreBodies){a.g.visible=false;a.b.collisionFilterMask=0}
 $('ore-guide').hidden=true
 if(!$('colony').hidden)colonyPanel()
 toast('Reconnecting to shared orbit…');setTimeout(connectedSpace,1800)}
}
function mineSpace(e){
 let ray=new T.Raycaster()
 let point=document.pointerLockElement?new T.Vector2():new T.Vector2(e.clientX/innerWidth*2-1,1-e.clientY/innerHeight*2)
 ray.setFromCamera(point,cam)
 let hit=ray.intersectObjects(oreBodies.filter(a=>a.g.visible).map(a=>a.g),true)[0]
 if(!hit)return false
 let node=oreBodies.findIndex(a=>a.g===hit.object.parent)
 spaceSend({op:'mine',node});return true}
 function orbitalFrame(t,center){
 if(!orbitalWS||!orbitActive||t-lastMsg<100)return
 lastMsg=t
 publishHull()
 spaceSend({op:'pose',pilot:piloting,velocity:piloting?tv(ship.velocity).toArray():null,q:piloting?quat(ship.quaternion).toArray():null,x:center.x,y:center.y,z:center.z,face:Math.atan2(aim.x,-aim.z),docked:!running})
 let closest=oreBodies.filter(a=>a.g.visible).sort((a,b)=>a.g.position.distanceTo(center)-b.g.position.distanceTo(center))[0]
 $('ore-guide').hidden=!closest
 if(closest){
 let p=closest.g.position.clone().project(cam),d=closest.g.position.distanceTo(center)-closest.r.r
 $('panel').innerHTML+='<br>'+[...remoteShips.keys()].filter(n=>n>0).length+' other pilots · '+spaceOre+' crystal<br>Y · Mine　'+Math.max(0,d).toFixed(0)+' m'
 let el=$('ore-guide')
 el.hidden=Math.abs(p.x)>.9||Math.abs(p.y)>.78||p.z>1||d<1
 el.style.left=(1+p.x)*50+'%';el.style.top=(1-p.y)*50+'%'}
}
 previewMat.opacity=.19
 const s=new T.Scene(),cam=new T.PerspectiveCamera(68,innerWidth/innerHeight,.045,12000),sim=new C.World({allowSleep:false})
 const lamp=lights(s);lamp.castShadow=true;lamp.shadow.mapSize.set(1536,1536);lamp.shadow.normalBias=.025;lamp.shadow.bias=-.0004
 Object.assign(lamp.shadow.camera,{left:-17,right:17,top:17,bottom:-17,near:1,far:80});lamp.shadow.camera.updateProjectionMatrix();s.add(lamp.target)
 sim.solver.iterations=18;sim.defaultContactMaterial.friction=.48;sim.defaultContactMaterial.restitution=.055
 sim.broadphase=new C.SAPBroadphase(sim)
 const vec=(x=0,y=0,z=0)=>new V(x,y,z),cv=v=>new C.Vec3(v.x,v.y,v.z),tv=v=>vec().copy(v),quat=q=>new T.Quaternion().copy(q),up=vec(0,1,0),front=vec(0,0,-1)
 let sys=scenario==='launch'?731:Number(localStorageSafe('rw-system'))||731
 function localStorageSafe(k){try{return localStorage.getItem(k)}catch{}}
 seed=sys
 const bodies=[],stars=[],scenery=group(s)
 for(let i=0;i<5200;i++){let v=vec(rand()-.5,rand()-.5,rand()-.5).normalize().multiplyScalar(5500);stars.push(...v.toArray())}
 const haze=group(s)
 for(let i=0;i<24;i++){
 let a=rand()*6.28,h=18+rand()*12
 for(let j=0;j<6;j++){
 let cloud=mesh(haze,rock,0xfff7de,Math.sin(a)*104+j*3,h+rand()*2,Math.cos(a)*104,5+rand()*5,1.5+rand()*2,4)
 cloud.castShadow=false
 }}
 batch(haze);haze.children[0].material=new T.MeshBasicMaterial({color:0xfff6df,transparent:true,opacity:.18,depthWrite:false});haze.children[0].castShadow=false
 let stargeo=new T.BufferGeometry();stargeo.setAttribute('position',new T.Float32BufferAttribute(stars,3))
 const sky=new T.Points(stargeo,new T.PointsMaterial({color:0xf3f9ff,size:1.6,sizeAttenuation:false}));s.add(sky)
 const dome=new T.Mesh(new T.SphereGeometry(4600,40,24),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,uniforms:{zenith:{value:up.clone()},air:{value:1}},vertexShader:'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'varying vec3 v;uniform vec3 zenith;uniform float air;void main(){vec3 p=normalize(v);float h=max(0.,dot(p,zenith));vec3 c=mix(vec3(.61,.84,.92),vec3(.055,.19,.39),pow(h,.45));vec3 base=mix(vec3(.013,.025,.085),vec3(.18,.095,.26),pow(1.-abs(dot(p,normalize(vec3(.4,.85,-.3)))),9.));gl_FragColor=vec4(mix(base,c,air),1.);}' }))
 dome.renderOrder=-10;s.add(dome)
 function planet(name,p,r,palette,rate=0){
 let geo=new T.SphereGeometry(r,80,48).toNonIndexed(),a=geo.attributes.position,cl=[],phase=rand()*8
 for(let i=0;i<a.count;i+=3){
 let q=vec().fromBufferAttribute(a,i).normalize(),n=Math.sin(q.x*9+phase)+Math.cos(q.z*7+q.y*6)+Math.sin(q.y*19+q.x*5)*.48+Math.cos(q.z*26)*.21
 let c=new T.Color(palette[n<-.6?0:n<-.36?1:n<.65?2:3]).multiplyScalar(.89+rand()*.16)
 for(let k=0;k<3;k++)cl.push(c.r,c.g,c.b)}
 geo.setAttribute('color',new T.Float32BufferAttribute(cl,3))
 let g=group(s);g.position.copy(p)
 let m=new T.Mesh(geo,mergedMaterial);m.receiveShadow=true;g.add(m)
 let b=new C.Body({type:rate?C.Body.KINEMATIC:C.Body.STATIC,shape:new C.Sphere(r),position:cv(p)});sim.addBody(b)
 let obj={name,g,b,r,rate,base:p,palette};bodies.push(obj)
 let props=group(g)
 for(let i=0;i<420;i++){
 let n=vec(rand()-.5,rand()-.5,rand()-.5).normalize();if(n.y>.98)continue
 let root=group(props);root.position.copy(n.multiplyScalar(r-.3));root.quaternion.setFromUnitVectors(up,n.normalize())
 let size=r*(.006+rand()*.029)
 cyl(root,pick(palette.slice(1)),0,size*.4,0,size,size*(1+rand()),.25,6)}
 batch(props);props.children[0].castShadow=false
 return obj
 }
 let home=planet('Juniper',vec(0,-265,0),265,[0x36869d,0xe8bb70,0x91b94b,0x6ba74d])
 let terra=planet('Saffron',vec(-197,545,-1740),365,[0x9a4051,0xf79455,0xde6841,0xffbb68],.0009)
 let ice=planet('Lumen',vec(1320,1340,-1130),255,[0x4084bf,0x87e6ed,0xd9e8fa,0x779dc8],-.0014)
 planet('Violet',vec(-1820,-335,800),305,[0x493685,0x9779d6,0xd265a4,0x924696],.0011)
 for(let i=0;i<5;i++){let ring=new T.Mesh(new T.RingGeometry(470+i*32,495+i*32,110),new T.MeshBasicMaterial({color:i%2?0xffbb77:0xffdead,transparent:true,opacity:.5-i*.04,side:T.DoubleSide}));ring.rotation.set(1.25,.21,-.23);terra.g.add(ring)}
 for(let i=0;i<61;i++){
 let a=rand()*pi*2,r=720+rand()*450,p=vec(r*Math.sin(a),180+rand()*290,r*Math.cos(a)),rad=4+rand()*24
 let g=mesh(s,rock,pick([0x76636b,0x84778d,0xb59786]),...p.toArray(),rad,rad,rad)
 let b=new C.Body({type:C.Body.KINEMATIC,position:cv(p),shape:new C.Sphere(rad*.9)});sim.addBody(b)
 b.angularVelocity.set(.03,rand()*.18,0);bodies.push({name:'Asteroid',g,b,r:rad*.9,rate:.0015,base:p})}
 let pad=group(s)
 for(let x=-7;x<=7;x++)for(let z=-7;z<=7;z++){
 box(pad,(x+z)%2?0x64737b:0x6e8085,x,-.05,z,.989,.1,.989)
 if(Math.abs(x)===7||Math.abs(z)===7)box(pad,yellow,x,.005,z,.77,.01,.11).rotation.y=Math.abs(x)===7?pi/2:0
 if(Math.abs(x)===3&&Math.abs(z)<4)box(pad,white,x,.006,z,.09,.012,.84)}
 batch(pad)
 sim.addBody(new C.Body({shape:new C.Box(new C.Vec3(7.5,.35,7.5)),position:new C.Vec3(0,-.35,0)}))
 for(let i=0;i<130;i++){
 let a=rand()*2*pi,r=11+rand()*41,x=r*Math.cos(a),z=r*Math.sin(a),y=Math.sqrt(265**2-r*r)-265,h=1.3+rand()*5
 if(i%3){cyl(scenery,0x71422a,x,y+h*.25,z,.22,h*.55)
 for(let j=0;j<3;j++)cyl(scenery,[0x16634e,0x26835e,0x55a562][j],x,y+h*(.48+.24*j),z,h*(.33-j*.047),h*.63,.035,7)}
 else stone(scenery,x,y,z,h*.4,0x758190)}
 batch(scenery)
 const labels=['Hull','Core','Engine','Motor','Wheel','Anchor','Belt','Feeder','Sensor','Cannon','Cargo','Ball','Glass','Weight','Hinge','Spring','Switch','Clock','AND','OR','NOT','XOR','Latch','Delay']
 const axes=[vec(0,0,-1),vec(1),vec(0,0,1),vec(-1),up,vec(0,-1)]
 const signals=['Always','Switch G','Sensor','Pulse','Forward ↑','Reverse ↓','Left ←','Right →']
 const activeKinds=[2,3,6,7,9],loose=[10,11],mass=[5,8,6,4,3,20,5,7,2,6,4,3,2,26,3,2,1,1,1,1,1,1,1,1]
 function part(k){
 let g=new T.Group()
 if(k>=16){
 let base=[0xfd9241,0x568afb,0x1eaca6,0x3c8fbc,0xdf4957,0xa36fd5,0x4bb875,0xffb847][k-16]
 box(g,dark,0,0,0,.96,.92,.96);box(g,base,0,0,0,1,.64,1)
 for(let i of [-1,1])for(let j of [-1,1])cyl(g,yellow,.29*i,.46,.29*j,.062,.09)
 box(g,black,0,.5,0,.53,.06,.53);box(g,cyan,0,.55,0,.36,.042,.12)
 box(g,white,0,0,-.51,.5,.13,.04)
 }else if(k===4||k===3||k===14){
 if(k===4)g.scale.set(1.25,1.25,1)
 cyl(g,k===4?black:iron,0,0,0,.49,.73,1,20).rotation.x=pi/2
 for(let j of [-1,1]){
 cyl(g,k===4?rim:orange,0,0,j*.38,.33,.11).rotation.x=pi/2
 cyl(g,dark,0,0,j*.44,.16,.1,1,6).rotation.x=pi/2}
 for(let i=0;i<12;i++){let t=group(g);t.rotation.z=i*pi/6;box(t,k===4?dark:yellow,0,.46,0,.13,.08,.76)}
 }else if(k===11)mesh(g,new T.IcosahedronGeometry(.44,1),orange,0,0,0,1,1,1)
 else if(k===6){let belt=copy(0);belt.scale.set(.5,1.4,.58);belt.rotation.y=pi/2;belt.position.y=-.39;return belt}
 else if(k===9){let gun=copy(4);gun.scale.setScalar(.49);gun.rotation.y=pi/2;gun.position.y=-.5;return gun}
 else if(k===15){for(let i=0;i<7;i++)cyl(g,yellow,0,0,i*.14-.42,.31,.065).rotation.x=pi/2}
 else{
 let c=[white,orange,iron,0,0,dark,0,yellow,0x2ab6a4,0,0xba6632,0,0x59cedc,iron][k]
 box(g,dark,0,0,0,.97,.97,.97)
 box(g,c,0,0,0,1,.85,.91);box(g,c,0,0,0,.87,1,.88)
 for(let i of [-1,1])box(g,c,0,0,i*.461,.86,.84,.076)
 if(k===1||k===12){
 box(g,0x184059,0,.12,0,1.025,.52,1.018);box(g,cyan,0,.27,-.52,.69,.072,.04);box(g,white,0,.45,0,.94,.12,.94)}
 if(k===2||k===7||k===8){
 cyl(g,black,0,0,-.47,.44,.23,.8,10).rotation.x=pi/2
 cyl(g,k===7?yellow:cyan,0,0,-.59,.31,.045).rotation.x=pi/2
 for(let j of [-1,1])box(g,orange,j*.5,0,0,.05,.68,.24)}
 if(k===5||k===10||k===13)for(let j of [-1,1])box(g,k===5?yellow:dark,j*.31,0,0,.1,1.01,1.01)
 }
 batch(g);return g
 }
 const parts=labels.map((_,k)=>part(k)),map=new Map(),history=[],items=[],hinges=[],flying=[],links=[]
 const fleet=[],crew=[],plots=[],bits=[],dock=vec(-9,3,-4),sheds=group(s)
let stock=110,deliveredOre=0,food=3,hunger=95,autofarm=true,autoeat=false,autoBuild=true,orders=[2,2],route=1,building=null,losses=0,chosen=0,library=[],fleetPlan,slotActive=false
try{library=JSON.parse(localStorageSafe('rw-plans'))||[]}catch{}
const dockPad=box(sheds,iron,-9,.02,-4,6,.32,6)
for(let x of [-11.6,-6.4])for(let z of [-6.6,-1.4]){
 box(sheds,dark,x,1.45,z,.33,3,.33);box(sheds,yellow,x,2.55,z,.38,.5,.38);box(sheds,cyan,x,3,z,.27,.35,.27)}
for(let i=0;i<3;i++){
 let g=group(s)
 box(g,i===2?orange:white,0,0,0,.68,.47,.5);box(g,black,0,.06,.24,.55,.23,.12);box(g,cyan,0,.08,.318,.3,.087,.05)
 for(let j of [-1,1]){if(i===2){box(g,black,j*.35,-.2,0,.22,.31,.75);box(g,yellow,j*.44,.09,0,.15,.5,.2)}
 else{cyl(g,dark,j*.43,.1,0,.235,.12);cyl(g,orange,j*.43,.19,0,.18,.09)}}
 batch(g);g.position.copy(dock);crew.push(g)
}
const beams=crew.map(()=>{let l=new T.Line(new T.BufferGeometry().setFromPoints([vec(),vec()]),new T.LineBasicMaterial({color:0x6effff}));s.add(l);l.frustumCulled=false;return l})
 for(let i=0;i<6;i++){
 let x=6+(i%2)*1.25,z=-3+Math.floor(i/2)*1.4
 box(sheds,0x99582d,x,.16,z,1.2,.39,1.28);box(sheds,0x503037,x,.37,z,1.11,.09,1.16)
 let g=group(s,x,.38,z)
 for(let j=-1;j<=1;j++){
 cyl(g,0x76ad35,j*.29,.39,0,.051,.8)
 for(let k of [-1,1]){let leaf=mesh(g,rock,0x8dd347,j*.29,.45,k*.13,.088,.24,.074);leaf.rotation.x=k*.72}
 mesh(g,rock,0xffab26,j*.29,.83,0,.15,.2,.16)}
 batch(g);plots.push({g,growth:.14*i,planted:true})}
batch(sheds)
function harvest(){
 let n=0;for(let p of plots)if(p.growth>=1){n++;p.growth=0;p.planted=false}
 food+=n;if(n)toast('Harvested '+n+' meals')
}
function eat(){if(food>0&&hunger<100){food--;hunger=Math.min(100,hunger+30);toast('Meal consumed')}else toast(food?'Already full':'No food in storage')}
function seedPlot(){for(let p of plots)p.planted=true}
function blueprint(){
 let plan=fleetPlan||JSON.parse(stamp())
 return plan.filter(a=>![5,10,11].includes(a[3]))
}
function order(){
 let role=[0,1].find(k=>fleet.filter(f=>f.role===k).length<orders[k])
 if(role===undefined)return
 let plan=blueprint(),price=Math.max(8,Math.ceil(plan.length*.72))
 if(stock<price||!plan.some(a=>a[3]===1)||!plan.some(a=>a[3]===2))return
 let root=group(s);root.position.copy(dock);let c=vec()
 for(let p of plan)c.add(vec(...p.slice(0,3)))
 c.divideScalar(plan.length)
 root.scale.setScalar(.68)
 stock-=price;building={root,plan,price,c,role,index:0,at:0}
}
function scrap(m){
 let center=m.position.clone()
 for(let i=0;i<11;i++){
 let o=mesh(s,rock,i%2?orange:dark,...center.toArray(),.27,.27,.27)
 bits.push({o,v:vec(rand()-.5,rand()-.3,rand()-.5).multiplyScalar(12),t:1.6})}
 s.remove(m)
}
function finishShip(){
 let {root,plan,role}=building
 const groupMass=plan.reduce((n,p)=>n+mass[p[3]],0)
 fleet.push({m:root,role,life:3+Math.ceil(plan.length/9),load:0,until:0,vel:vec(),guns:plan.filter(p=>p[3]===9).length,capacity:12+2*plan.filter(p=>p[3]===0).length,speed:T.MathUtils.clamp(3000*plan.filter(p=>p[3]===2).length/groupMass,34,165)})
 building=null
}
function resetFleet(){
 for(let f of [...fleet,...bits])s.remove(f.m||f.o)
 if(building)s.remove(building.root)
 building=null;fleet.length=bits.length=0;stock=110;food=3;hunger=95;losses=0;deliveredOre=0
 for(let [i,p] of plots.entries()){p.planted=true;p.growth=i*.14}
}
function colony(dt){
 if(running){
 hunger=Math.max(0,hunger-dt*.42)
 if(autoeat&&hunger<58&&food)eat()
 if(!hunger)life-=dt*6
 if(autoBuild&&!building&&scenario!=='launch')order()
 if(building&&crew[2].position.distanceTo(dock)<5&&(building.at-=dt)<=0){
 let b=building,[x,y,z,k,d]=b.plan[b.index],o=parts[k].clone()
 o.position.set(x,y,z).sub(b.c);o.quaternion.setFromUnitVectors(front,axes[d]);b.root.add(o)
 b.index++;b.at=Math.max(.035,5/b.plan.length)
 if(b.index>=b.plan.length)finishShip()
 }
 }
 for(let p of plots){
 if(running&&p.planted)p.growth=Math.min(1,p.growth+dt/32)
 p.g.scale.y=.05+p.growth*.95;p.g.visible=p.planted}
 let ready=plots.find(p=>p.growth>=1)
 for(let [i,g] of crew.entries()){
 let a=planetTime*(1+i*.2)+i*pi,goal=dock.clone().add(vec(Math.cos(a)*2.35,Math.sin(a*2)*.5,Math.sin(a)*2.35))
 if(i===2){goal.set(-6,.49,2+Math.sin(a*.42)*1.6)
 if(running&&autofarm&&ready){goal.copy(ready.g.position).add(vec(0,.2,.7));if(g.position.distanceTo(goal)<.8){harvest();seedPlot()}}
 else if(building)goal.set(-7,.54,-3+Math.sin(a)*1.4)}
 else if(building)goal.y=2.6+building.index/building.plan.length*1.35
 g.position.lerp(goal,Math.min(1,dt*(i===2?1.1:3)));g.lookAt(i===2?goal:dock)
 let ray=beams[i],weld=building?.root.children.at(-1);ray.visible=!!weld
 if(weld){let v=weld.position.clone().multiplyScalar(.68).add(dock);ray.geometry.setFromPoints([g.position,v]);g.lookAt(v)}
 }
 for(let f of fleet.slice()){
 let p=f.m.position
 if(f.life<=0){scrap(f.m);fleet.splice(fleet.indexOf(f),1);losses++;continue}
 let enemy=invaders.reduce((best,e)=>!best||e.m.position.distanceTo(p)<best.m.position.distanceTo(p)?e:best,null)
 let goal=dock.clone().add(vec(0,7,0)),dest=bodies[route]
 let mine=tv(dest.b.position).add(home.base.clone().sub(tv(dest.b.position)).normalize().multiplyScalar(dest.r+46))
 if(!f.role){
 if(!f.load){goal=mine;if(p.distanceTo(goal)<16)f.load=f.capacity}
 else if(p.distanceTo(goal)<17){stock+=f.load;deliveredOre+=f.load;f.load=0}
 }else{
 let leader=fleet.find(x=>!x.role)
 goal=leader?leader.m.position.clone().add(vec(7,4,8)):mine
 if(enemy&&enemy.m.position.distanceTo(p)<300)goal=enemy.m.position.clone().add(vec(0,8,18))}
 if(enemy&&f.guns&&enemy.m.position.distanceTo(p)<135&&simTime>f.until){
 let lead=enemy.m.position.clone().addScaledVector(enemy.vel,enemy.m.position.distanceTo(p)/196)
 firePulse(p,lead.sub(p).normalize(),false,f);f.until=simTime+1.12/Math.min(4,f.guns)}
 let delta=goal.sub(p),dv=delta.clone().multiplyScalar(1.5).clampLength(0,f.speed*(f.role?1.22:1))
 f.vel.lerp(dv,Math.min(1,dt*2.6))
 if(f.vel.length()>1)f.m.lookAt(p.clone().sub(f.vel))
 p.addScaledVector(f.vel,dt)
 for(let a of bodies){let q=tv(a.b.position),v=p.clone().sub(q);if(v.length()<a.r+3)p.copy(q).add(v.normalize().multiplyScalar(a.r+3))}
 }
 for(let b of bits.slice()){b.o.position.addScaledVector(b.v,dt);b.o.rotation.x+=dt*7;if((b.t-=dt)<0){s.remove(b.o);bits.splice(bits.indexOf(b),1)}}
}
function colonyPanel(){
 let el=$('colony')
 el.innerHTML='<b>COLONY / DOCK 01</b><h2>Shipyard</h2><p>Run starts construction. Haulers return ore and escorts engage nearby patrols. New orders replace losses up to the fleet targets.</p>'
 let line=document.createElement('p');line.id='resources';el.append(line)
 function btn(label,act){
 let b=document.createElement('button');b.textContent=label;b.onclick=()=>{act();colonyPanel()};el.append(b)}
 if(scenario==='launch'){
 el.querySelector('b').textContent='SHARED ORBIT'
 el.querySelector('p').textContent='Copy the ship you are piloting. Your crew supplies iron, steel and a CPU. Haulers return crystal to the islands. Escorts defend this route.'
 line.id='sharedResources'
 if(!orbitActive){line.textContent='Waiting for the orbital link…';btn('Close · K',()=>el.hidden=true);return}
 let cells=[...map.values()].filter(p=>piloting&&p.b===ship)
 let cost=document.createElement('p');cost.textContent=cells.length?'Each ship · '+Math.ceil(ship.mass/36)+' iron · '+Math.ceil(cells.length/32)+' steel · 1 CPU':'F · Pilot a build first';el.append(cost)
 btn('Rock '+(freightNode+1)+' · '+(oreBodies[freightNode]?.g.visible?'ready':'empty'),()=>freightNode=(freightNode+1)%40)
 btn('Nearest deposit',()=>{let here=piloting?core.m.position:eye
 let first=oreBodies.filter(o=>o.g.visible).sort((a,b)=>a.g.position.distanceTo(here)-b.g.position.distanceTo(here))[0]
 if(first)freightNode=oreBodies.indexOf(first)})
 for(let role of ['cargo','guard'])btn(role==='cargo'?'Build hauler':'Build escort',()=>spaceSend({op:'commission',role,node:freightNode}))
 btn('Toggle automatic replacement',()=>spaceSend({op:'replace'}))
 }else{
 btn('Auto-build '+(autoBuild?'on':'off'),()=>autoBuild=!autoBuild)
 btn('Route · '+bodies[route].name,()=>route=route%3+1)
 for(let i of [0,1]){btn((i?'Escorts ':'Haulers ')+orders[i]+'  +',()=>orders[i]=Math.min(8,orders[i]+1));btn('−',()=>orders[i]=Math.max(0,orders[i]-1))}
 }
 btn('Harvest',harvest);btn('Plant',seedPlot);btn('Robot farm '+(autofarm?'on':'off'),()=>autofarm=!autofarm);btn('Auto-eat '+(autoeat?'on':'off'),()=>autoeat=!autoeat);btn('Eat · N',eat)
 btn(raid?'Stop raids':'Start raid',()=>{if(!running)start();raid=!raid;raidDelay=1})
 el.insertAdjacentHTML('beforeend','<h2>Blueprints</h2><p>Save the pad, load it for editing, or send a design to the shipyard. Loading resets the simulation. Z undoes the load.</p>')
 for(let i=0;i<3;i++){
 let plan=library[i]
 btn('Save '+(i+1),()=>{if(!plan||confirm('Replace slot '+(i+1)+'?')){library[i]=JSON.parse(stamp());try{localStorage.setItem('rw-plans',JSON.stringify(library))}catch{toast('Storage unavailable')}}})
 if(plan){btn('Load · '+plan.length,()=>{if(running)stop();record();loadPlan(JSON.stringify(plan));homeView();el.hidden=true});if(scenario!=='launch')btn('Build '+(i+1),()=>{fleetPlan=plan;chosen=i+1;autoBuild=true})}}
 if(scenario!=='launch')btn('Use current pad',()=>{fleetPlan=null;chosen=0});btn('Close · K',()=>el.hidden=true)
}
function openColony(){document.exitPointerLock?.();$('colony').hidden=!$('colony').hidden;keys.clear();colonyPanel()}

let wiring=false,wireFrom=null,netTime=0,wireLines=[],life=100,score=0,nextShot=0,raid=false,raidDelay=12,hitAt=-10
const invaders=[],bolts=[]
function wireView(){
 for(let l of wireLines){s.remove(l);l.geometry.dispose();l.material.dispose()}
 wireLines=[]
 for(let p of map.values())for(let id of p.inputs||[]){
 let src=map.get(id);if(!src)continue
 let l=new T.Line(new T.BufferGeometry().setFromPoints([src.m.position,p.m.position]),new T.LineBasicMaterial({color:cyan,depthTest:false,transparent:true}))
 l.renderOrder=90;l.from=src;l.to=p;s.add(l);wireLines.push(l)}
}
function logic(){
 for(let p of map.values()){
 let vals=(p.inputs||[]).map(id=>!!map.get(id)?.out),a=vals[0]||false
 let any=vals.some(Boolean),all=vals.length>0&&vals.every(Boolean)
 switch(p.k){
 case 8:p.state=p.detect;break
 case 16:p.state=sw;break
 case 17:p.state=simTime%1<.5;break
 case 18:p.state=all;break
 case 19:p.state=any;break
 case 20:p.state=!a;break
 case 21:p.state=vals.filter(Boolean).length%2===1;break
 case 22:p.state=vals[1]?false:a?true:p.out;break
 case 23:p.buffer.push(a);p.state=p.buffer.length>10?p.buffer.shift():false;break
 default:p.state=vals.length?any:enabled(p)
 }
 }
 for(let p of map.values())p.out=!!p.state
}
function alien(a,i,attack=false){
 let m=group(s),r=attack?1.4:1.9
 mesh(m,rock,0x46264d,0,0,0,1,.74,.78)
 mesh(m,rock,0xdc4462,0,.37,0,.94,.42,.76)
 box(m,0xffe75b,0,.1,.7,1.12,.2,.16)
 for(let j of [-1,1]){
 box(m,0x392948,j*1.11,0,0,.55,.5,1.7)
 box(m,0xff4c59,j*1.11,.06,.87,.42,.3,.08)
 box(m,0xd261bb,j*.85,.62,0,.18,1,.14).rotation.z=-j*.6}
 batch(m);m.scale.setScalar(r)
 let offset=attack?vec(i*7-7,9,-59):home.base.clone().sub(a.base).normalize().multiplyScalar(a.r+40).add(vec((i-2)*19,18*Math.sin(i),0))
 m.position.copy(a.b.position).add(offset)
 invaders.push({a,i,m,attack,life:attack?2:3,until:simTime+1,offset,vel:vec()})
}
function resetCombat(){
 for(let q of [...bolts,...invaders])s.remove(q.m)
 invaders.length=bolts.length=0;life=100;score=0;raid=false;raidDelay=12;nextShot=0;hitAt=-10
 for(let a of bodies.slice(1,4))for(let i=0;i<5;i++)alien(a,i)
}
function firePulse(origin,dir,hostile=false,owner=null){
 let m=mesh(s,rock,hostile?0xff3655:0x31ffff,...origin.toArray(),.135,.135,.93)
 m.quaternion.setFromUnitVectors(front,dir)
 bolts.push({m,hostile,owner,vel:dir.clone().multiplyScalar(hostile?32:196),t:hostile?4:2.2})
}
function shoot(){
 if(!running||overhead||simTime<nextShot||!$('menu').hidden)return
 let guns=piloting?[...map.values()].filter(p=>p.k===9&&p.b===ship):[]
 if(piloting&&!guns.length){toast('Mount a Cannon on your ship');return}
 spaceSend({op:'salvo',dx:aim.x,dy:aim.y,dz:aim.z});nextShot=simTime+(piloting?.17:.26)
 if(piloting)for(let p of guns){
 let origin=p.m.position.clone().addScaledVector(aim,1)
 firePulse(origin,eye.clone().addScaledVector(aim,85).sub(origin).normalize(),false,ship)
 ship.applyImpulse(cv(aim.clone().multiplyScalar(-8)),cv(origin.sub(tv(ship.position))))}
 else firePulse(eye.clone().addScaledVector(aim,.52),aim)
}
function hitSegment(a,b,p,r){
 let ab=b.clone().sub(a),d=p.clone().sub(a).dot(ab)/Math.max(1e-8,ab.lengthSq())
 return a.clone().addScaledVector(ab,T.MathUtils.clamp(d,0,1)).distanceToSquared(p)<r*r
}
function battle(dt){
 if(raid&&(raidDelay-=dt)<=0){for(let i=0;i<3;i++)alien(home,i,true);raidDelay=24}
 let player=piloting?core.m.position:eye
 if(simTime-hitAt>6)life=Math.min(100,life+dt*3)
 for(let a of invaders){
 let p=a.m.position,prey=player
 for(let f of fleet)if(p.distanceTo(f.m.position)<p.distanceTo(prey))prey=f.m.position
 let d=prey.distanceTo(p),v=prey.clone().sub(p).normalize(),goal=tv(a.a.b.position).add(a.offset)
 if(d<390||a.attack){
 let side=v.clone().cross(normal).normalize().multiplyScalar(Math.sin(simTime*1.2+a.i)*6)
 a.vel.lerp(v.clone().multiplyScalar(T.MathUtils.clamp((d-31)*.8,-10,18)).add(side),dt*2)
 if(d<90&&a.until<simTime){a.until=simTime+2.3+rand()*.98;firePulse(p.clone(),v,true)}
 }else a.vel.lerp(goal.sub(p).clampLength(0,22),dt*3)
 p.addScaledVector(a.vel,dt)
 let q=tv(a.a.b.position),n=p.clone().sub(q)
 if(n.length()<a.a.r+4)p.copy(q).add(n.normalize().multiplyScalar(a.a.r+4))
 a.m.lookAt(prey)
 }
 for(let b of bolts.slice()){
 let p=b.m.position,start=p.clone(),end=p.clone().addScaledVector(b.vel,dt),gone=false
 b.vel.addScaledVector(gravity(p),dt*.12)
 for(let x of map.values()){
 if(x.b===b.owner||!hitSegment(start,end,x.m.position,.6))continue
 if(b.hostile&&piloting&&x.b===ship){life-=9;hitAt=simTime}
 if(x.b.mass)x.b.applyImpulse(cv(b.vel.clone().multiplyScalar(.1)),cv(end.clone().sub(tv(x.b.position))))
 gone=true;break}
 if(!gone&&b.hostile)for(let f of fleet)if(hitSegment(start,end,f.m.position,2.25)){f.life--;gone=true;break}
 if(!gone&&b.hostile&&hitSegment(start,end,player,piloting?1.65:1)){life-=9;hitAt=simTime;gone=true}
 if(!gone&&!b.hostile)for(let a of invaders)if(hitSegment(start,end,a.m.position,2.45)){
 gone=true;if(--a.life<=0){scrap(a.m);invaders.splice(invaders.indexOf(a),1);score++;toast('Interceptor down · '+score)}break}
 if(!gone)for(let a of bodies)if(end.distanceTo(a.b.position)<a.r){gone=true;break}
 p.copy(end)
 if(gone||(b.t-=dt)<0){s.remove(b.m);bolts.splice(bolts.indexOf(b),1)}
 }
 if(life<=0){stop();toast('Hull breached · Blueprint restored')}
}

 let running=false,piloting=false,jet=false,overhead=false,tool=0,dir=0,channel=0,reverse=false,sw=false,seen=false,brake=false,simTime=0
 const eye=vec(5.7,2.25,6.9),vel=vec(),normal=up.clone(),aim=vec(-.73,-.056,-1).normalize(),target=vec(0,1,0)
 let az=.53,elev=.75,zoom=14,down=null,pointer=new T.Vector2(),previewBlock,mark,core,ship,rootGroup,planetTime=0
 const hand=group(cam)
 s.add(cam)
 box(hand,black,0,-.065,0,.108,.17,.14)
 box(hand,orange,0,0,-.064,.15,.128,.36)
 box(hand,iron,0,0,-.23,.11,.105,.3)
 box(hand,cyan,0,.072,-.09,.055,.025,.163)
 cyl(hand,dark,0,0,-.38,.066,.12).rotation.x=pi/2
 batch(hand);hand.children[0].castShadow=false;hand.position.set(.32,-.245,-.46)
 const saveKey='ridge-workshop-'+sys+(scenario==='diagnostics'||scenario==='defense'||scenario==='launch'?'_'+scenario:'')
 function stamp(){return JSON.stringify([...map.values()].map(p=>[p.x,p.y,p.z,p.k,p.d,p.ch,p.rev,p.inputs]))}
 function record(){history.push(stamp());if(history.length>70)history.shift()}
 function persist(){wireView();try{localStorage.setItem(saveKey,stamp())}catch{}}
 function put(x,y,z,k,d=0,ch=0,rev=false,inputs=[]){
 let id=[x,y,z].join();if(map.has(id))return
 let m=parts[k].clone();m.position.set(x,y+.5,z);m.quaternion.setFromUnitVectors(front,axes[d]);s.add(m)
 let p={x,y,z,k,d,ch,rev,m,id,inputs,out:false,buffer:[]};map.set(id,p);m.traverse(o=>o.userData.cell=id);return p}
 function loadPlan(text){wireFrom=null;
 for(let p of map.values())s.remove(p.m);map.clear()
 for(let a of JSON.parse(text))put(...a)
 persist()
 }
 function example(n){
 loadPlan('[]')
 if(n===0){
 for(let z=-2;z<=2;z++)for(let x=-1;x<=1;x++)if(Math.abs(x)+Math.max(-z,0)<3)put(x,1,z,z===2?2:0,z===2?2:0,z===2?4:0)
 put(0,2,-1,1);put(0,2,0,12);put(0,2,1,0)
 for(let j of [-1,1]){
 for(let z=0;z<=2;z++)put(j*2,1,z,z===2?2:0,2,z===2?4:0)
 put(j*2,2,2,0);put(j,2,-1,9,0,2);put(j,0,1,2,5,1);put(j,0,-1,2,5,1)}
 }else if(n===1){
 for(let z=-1;z<=1;z++)put(0,0,z,0)
 put(0,1,0,1)
 for(let x of [-1,1])for(let z of [-1,1])put(x,0,z,4,x>0?1:3,4,x<0)
 }else if(n===2){
 for(let x=-4;x<=3;x++)put(x,0,0,6,1)
 put(-4,0,1,5);put(-4,1,1,7,0);put(2,1,1,8,0)
 put(4,0,1,5);put(4,1,1,9,0,2,false,['2,1,1'])
 }else if(n===3){
 put(0,0,0,5);put(0,1,0,3,4);for(let x=-3;x<=3;x++)put(x,2,0,x===3?13:0)
 }
 persist()
 }
 try{let old=localStorageSafe(saveKey);if(old!==null)loadPlan(old);else example(0)}catch{example(0)}
const xyz=p=>vec(p.x,p.y+.5,p.z),axis=p=>axes[p.d],neighbor=(p,v)=>map.get([p.x+v.x,p.y+v.y,p.z+v.z].join())
 const rotor=p=>[3,4,14,15].includes(p.k)
 function blocked(p,a){return loose.includes(p.k)||p.k===4||rotor(p)&&axis(p).equals(a)}
 function start(){
 if(!map.size)return toast('Place a block first')
 running=true;wiring=false;wireFrom=null;simTime=0;netTime=0;resetCombat();resetFleet();sw=false;seen=false;core=null;ship=null;hideGhost()
 for(let p of map.values()){p.b=null;p.out=false;p.buffer=[];p.next=0;p.joint=null;if(p.k===1&&!core)core=p}
 for(let p of map.values()){
 if(p.b)continue
 let list=[p],sum=0,c=vec(),fixed=false;p.b=true
 for(let t of list){
 sum+=mass[t.k];c.addScaledVector(xyz(t),mass[t.k]);fixed||=t.k===5
 for(let a of axes){
 let n=neighbor(t,a);if(!n||n.b||blocked(t,a)||blocked(n,a.clone().negate()))continue
 n.b=true;list.push(n)}}
 c.divideScalar(sum)
 let b=new C.Body({mass:fixed?0:sum,position:cv(c.clone().addScaledVector(up,[...map.values()].some(t=>t.k===4&&t.y===0)&&!fixed?.14:0)),linearDamping:.055,angularDamping:.32})
 for(let t of list){
 let off=xyz(t).sub(c),shape=new C.Box(new C.Vec3(.49,.49,.49))
 if(t.k===4)shape=new C.Cylinder(.62,.62,.72,20)
 if(t.k===11)shape=new C.Sphere(.44)
 if(t.k===6){shape=new C.Box(new C.Vec3(.49,.36,.49));off.y-=.13}
 if(t.k===15)shape=new C.Box(new C.Vec3(.24,.24,.24))
 let q=new C.Quaternion()
 if(t.k===4)q.setFromVectors(cv(up),cv(axis(t)))
 b.addShape(shape,cv(off),q)
 t.b=b;t.offset=xyz(t).sub(c);t.rest=t.m.quaternion.clone()
 }
 sim.addBody(b);items.push(b)
 }
 if(core)ship=core.b
 for(let p of map.values())if(rotor(p)){
 let a=axis(p),wheel=p.k===4
 let n=neighbor(p,a.clone().multiplyScalar(wheel?-1:1))
 if(!n||p.b===n.b||(!p.b.mass&&!n.b.mass))continue
 let base=wheel?n.b:p.b,end=wheel?p.b:n.b,loc=tv(p.b.position).add(p.offset).addScaledVector(a,wheel?-.5:.5)
 if(p.k===15){
 let sp=new C.Spring(base,end,{restLength:1,stiffness:185,damping:11,localAnchorA:cv(p.offset),localAnchorB:cv(n.offset)})
 links.push(sp);continue}
 let h=new C.HingeConstraint(base,end,{pivotA:cv(loc.clone().sub(tv(base.position))),pivotB:cv(loc.clone().sub(tv(end.position))),axisA:cv(a),axisB:cv(a),collideConnected:false,maxForce:2e5})
 if(p.k!==14){h.enableMotor();h.setMotorMaxForce(wheel?40:145)}
 p.joint=h;sim.addConstraint(h);hinges.push(h)
 }
 ui()
 }
 function stop(){
 flightMode='assist';running=false;piloting=false;ship=null;resetCombat();resetFleet();core=null
 for(let h of hinges)sim.removeConstraint(h)
 for(let b of items)sim.removeBody(b)
 for(let f of flying){sim.removeBody(f.b);s.remove(f.m)}
 hinges.length=items.length=flying.length=links.length=0
 for(let p of map.values()){p.b=null;p.m.position.copy(xyz(p));p.m.quaternion.setFromUnitVectors(front,axis(p))}
 homeView();ui()
 }
 function homeView(){eye.set(5.7,2.25,6.9);vel.set(0,0,0);normal.copy(up);aim.set(-.73,-.056,-1).normalize();target.set(0,1,0);jet=false;az=.53;elev=.75;zoom=14}
 function pos(p){return p.offset.clone().applyQuaternion(p.b.quaternion).add(tv(p.b.position))}
 function direction(p){return axis(p).clone().applyQuaternion(p.b.quaternion)}
 // The same time law moves the visible planet, collider and preview.
 function trackAt(a,seconds){
 if(!a.rate)return a.base.clone()
 let angle=a.rate*seconds,c=Math.cos(angle),s=Math.sin(angle)
 return vec(a.base.x*c+a.base.z*s,a.base.y,a.base.z*c-a.base.x*s)}
 function field(r,seconds){
 // Blend into a planet-relative two-body orbit near the surface. Include
 // the planet's translation acceleration so satellites follow their primary.
 const g=vec(),local=vec()
 let blend=0
 for(let a of bodies.slice(0,4)){
 let center=trackAt(a,seconds),d=center.clone().sub(r),radius=Math.max(a.r,d.length())
 d.normalize().multiplyScalar(9.81*(a.r/radius)**2);g.add(d)
 let influence=1-T.MathUtils.smoothstep(radius/a.r,1.65,2.25)
 if(influence>blend){
 blend=influence;local.copy(d)
 local.x-=center.x*a.rate*a.rate;local.z-=center.z*a.rate*a.rate}}
 return g.lerp(local,blend)}
 function orbitalState(r,v){
 let planet=bodies.slice(0,4).reduce((a,b)=>r.distanceToSquared(a.b.position)/a.r**2<r.distanceToSquared(b.b.position)/b.r**2?a:b)
 let axis=r.clone().sub(tv(planet.b.position)),radius=axis.length()
 axis.normalize()
 let relative=v.clone().sub(tv(planet.b.velocity)),climb=relative.dot(axis)
 let side=relative.addScaledVector(axis,-climb)
 let circular=Math.sqrt(9.81*planet.r**2/Math.max(1,radius))
 return {planet,axis,side,climb,circular,height:radius-planet.r}}
 function forecast(r,v,time,period){
 let points=[r.clone()],dt=Math.min(.5,period/180),impact=null
 for(let i=1;i<=180;i++){
 v.addScaledVector(field(r,time),dt*.5);r.addScaledVector(v,dt);time+=dt
 v.addScaledVector(field(r,time),dt*.5);points.push(r.clone())
 let ground=bodies.slice(0,4).find(a=>trackAt(a,time).distanceTo(r)<a.r+1)
 if(ground){impact=ground.name;break}}
 return {points,impact}}
 function gravity(r){
 return field(r,planetTime)
 }
 function nearest(r){
 let near=home,d=Infinity
 for(let a of bodies){let z=r.distanceTo(a.b.position)-a.r;if(z<d){near=a;d=z}}
 return [near,d]
 }
 function emitPart(p){
 if(flying.length>=90)return
 let gun=p.k===9,a=direction(p),r=pos(p).addScaledVector(a,gun?1.36:1.03)
 if(!gun&&flying.some(f=>r.distanceTo(f.b.position)<.74))return
 let b=new C.Body({mass:gun?.8:2,position:cv(r),shape:new C.Sphere(gun?.16:.34)})
 b.velocity.copy(p.b.velocity);let impulse=a.clone().multiplyScalar(gun?29:1.5)
 b.applyImpulse(cv(impulse));if(p.b.mass)p.b.applyImpulse(cv(impulse.negate()),cv(r.sub(tv(p.b.position))))
 let m=mesh(s,rock,gun?yellow:orange,0,0,0,gun?.17:.36,gun?.17:.36,gun?.17:.36)
 sim.addBody(b);flying.push({m,b,t:gun?5:18})
 }
 function enabled(p){return [true,sw,seen,simTime%2<.65,keys.has('arrowup'),keys.has('arrowdown'),keys.has('arrowleft'),keys.has('arrowright')][p.ch]}
 let flightMode='assist',traceAt=0,traceInfo=''
 const trace=new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({color:cyan,transparent:true,opacity:.92}))
 trace.visible=false;trace.frustumCulled=false;s.add(trace)
 function flightSetting(mode){
 if(!piloting)return
 if(mode==='circle'&&orbitalState(tv(ship.position),tv(ship.velocity)).height<25)return toast('Climb at least 25 m above the planet')
 flightMode=mode;traceAt=0;ui()}
 function plotFlight(t){
 trace.visible=piloting&&flightMode!=='assist'
 if(!trace.visible||t<traceAt)return
 traceAt=t+250
 let r=tv(ship.position),v=tv(ship.velocity),a=orbitalState(r,v)
 let prediction=forecast(r,v,planetTime,2*pi*(a.height+a.planet.r)/a.circular)
 let path=prediction.points
 trace.geometry.dispose();trace.geometry=new T.BufferGeometry().setFromPoints(path)
 trace.material.color.set(prediction.impact?orange:cyan)
 traceInfo=a.planet.name+' · sideways '+a.side.length().toFixed(1)+' / '+a.circular.toFixed(1)+' m/s · climb '+a.climb.toFixed(1)+' m/s'
 if(prediction.impact)traceInfo+=' · path meets '+prediction.impact
 }
 function alignClock(seconds){
 // Carry nearby objects along with their primary after a hidden tab or network pause.
 for(let a of bodies.slice(1,4)){
 const old=tv(a.b.position),next=trackAt(a,seconds),move=next.clone().sub(old)
 const deltaV=vec(a.rate*move.z,0,-a.rate*move.x)
 for(let b of [...items,...flying.map(f=>f.b)])if(b.mass&&old.distanceTo(b.position)<a.r*1.65){
 b.position.vadd(cv(move),b.position);b.velocity.vadd(cv(deltaV),b.velocity);b.aabbNeedsUpdate=true}
 if(eye.distanceTo(old)<a.r*1.65){eye.add(move);vel.add(deltaV)}
 a.b.position.copy(next);a.b.aabbNeedsUpdate=true;a.g.position.copy(next)
 }
 planetTime=seconds
 }
 function tick(dt){
 planetTime+=dt
 if(clockTarget!==null){clockTarget+=dt;planetTime+=T.MathUtils.clamp((clockTarget-planetTime)*dt*4,-.1*dt,.1*dt)}
 for(let a of bodies)if(a.rate){
 a.b.position.copy(trackAt(a,planetTime))
 let q=tv(a.b.position).sub(home.base);a.b.velocity.set(a.rate*q.z,0,-a.rate*q.x)}
 simTime+=dt
 let vehicle=piloting&&ship,ref=vehicle?tv(ship.position):eye
 let [near,h]=nearest(ref),outward=ref.clone().sub(tv(near.b.position)).normalize()
 if(h<90&&near.r>40){
 let prev=normal.clone()
 normal.lerp(outward,Math.min(dt*4,1)).normalize()
 aim.applyQuaternion(new T.Quaternion().setFromUnitVectors(prev,normal)).normalize()}
 let right=aim.clone().cross(normal).normalize(),forward=normal.clone().cross(right).normalize()
 let walk=forward.clone().multiplyScalar(+keys.has('w')-keys.has('s')).addScaledVector(right,+keys.has('d')-keys.has('a'))
 let vertical=+keys.has(' ')-keys.has('c')
 if(!vehicle){
 if(jet){
 let speed=keys.has('shift')?115:15
 let input=aim.clone().multiplyScalar(+keys.has('w')-keys.has('s')).addScaledVector(right,+keys.has('d')-keys.has('a')).addScaledVector(normal,vertical)
 vel.lerp(input.normalize().multiplyScalar(speed).add(tv(near.b.velocity)),1-Math.exp(-dt*4))
 }else{
 let fall=vel.dot(normal)
 vel.lerp(walk.normalize().multiplyScalar(keys.has('shift')?9:4.4).addScaledVector(normal,fall).add(tv(near.b.velocity)),1-Math.exp(-dt*13))
 vel.addScaledVector(gravity(eye),dt)
 if(h<1.85&&vertical>0)vel.addScaledVector(normal,5.7)
 }
 eye.addScaledVector(vel,dt)
 let height=eye.distanceTo(near.b.position)-near.r
 if(height<1.68){eye.addScaledVector(outward,1.68-height);vel.addScaledVector(outward,-Math.min(0,vel.dot(outward)))}
 if(Math.abs(eye.x)<7.6&&Math.abs(eye.z)<7.6&&eye.y<1.68&&eye.y>-.5){eye.y=1.68;vel.y=Math.max(vel.y,0)}
 for(let p of map.values()){
 let d=eye.clone().addScaledVector(normal,-.68).sub(p.m.position)
 if(d.lengthSq()>2.4)continue
 let q=p.m.quaternion.clone();d.applyQuaternion(q.clone().invert())
 let delta=d.clone().sub(d.clone().clampScalar(-.49,.49))
 if(delta.length()<.37&&delta.length()>.0001)eye.addScaledVector(delta.clone().normalize().applyQuaternion(q),.37-delta.length())
 }
 }
 if(running){
 for(let b of [...items,...flying.map(f=>f.b)])if(b.mass)b.force.vadd(cv(gravity(tv(b.position)).multiplyScalar(b.mass)),b.force)
 for(let link of links)link.applyForce()
 let movable=[...items.filter(b=>b.mass),...flying.map(f=>f.b)]
 seen=false
 for(let p of map.values())if(p.k===8){
 let r=pos(p).addScaledVector(direction(p),1.15)
 p.detect=movable.some(b=>b!==p.b&&r.distanceTo(b.position)<1.08)||invaders.some(a=>a.m.position.distanceTo(r)<12);if(p.detect)seen=true}
 if(simTime>=netTime){logic();netTime=simTime+.05}
 for(let p of map.values()){
 let active=p.inputs.length?p.out:enabled(p)
 if(p.joint&&p.k!==14){
 let speed=p.k===4?12:2.6
 if(p.k===4&&keys.has('arrowdown')){active=true;speed=-speed}
 if(p.k===4&&(keys.has('arrowleft')||keys.has('arrowright'))){active=true;speed=(keys.has('arrowleft')?1:-1)*axis(p).x*8}
 p.joint.setMotorSpeed(active?(p.rev?-1:1)*speed:0)}
 if(p.k===6&&active){
 let r=pos(p),d=direction(p).multiplyScalar(p.rev?-1:1),u=up.clone().applyQuaternion(p.b.quaternion)
 for(let b of movable)if(b!==p.b){
 let z=tv(b.position).sub(r),y=z.dot(u)
 if(y<.34||y>1.07||z.addScaledVector(u,-y).length()>.76)continue
 let dv=d.clone().multiplyScalar(3).add(tv(p.b.velocity)).sub(tv(b.velocity))
 dv.addScaledVector(u,-dv.dot(u));b.applyImpulse(cv(dv.multiplyScalar(Math.min(.32,dt*19)*b.mass)))}
 }
 if(p.k===9&&!(piloting&&p.b===ship)&&active&&simTime>p.next){let origin=pos(p),a=invaders.filter(a=>a.m.position.distanceTo(origin)<100).sort((a,b)=>a.m.position.distanceTo(origin)-b.m.position.distanceTo(origin))[0];if(a){firePulse(origin,a.m.position.clone().sub(origin).normalize(),false,p.b);p.next=simTime+.41}}
 if((p.k===7||p.k===9&&!(piloting&&p.b===ship))&&active&&simTime>p.next){emitPart(p);p.next=simTime+(p.k===9?.58:1.48)}
 if(p.k===2&&p.b.mass&&active&&!(vehicle&&p.b===ship)){
 let a=direction(p).multiplyScalar(p.rev?125:-125)
 p.b.applyForce(cv(a),cv(pos(p).sub(tv(p.b.position))))}
 }
 if(vehicle){
 let engines=[...map.values()].filter(p=>p.b===ship&&p.k===2)
 let desired=walk.normalize().addScaledVector(normal,vertical).normalize().multiplyScalar(keys.has('shift')?190:36)
 if(keys.has('w')||keys.has('s'))desired.addScaledVector(normal,aim.dot(normal)*(keys.has('w')?1:-1)*(keys.has('shift')?170:30))
 desired.add(tv(near.b.velocity))
 let limit=engines.length*500/ship.mass,accel
 ship.linearDamping=flightMode==='assist'?.055:0
 if(flightMode==='assist')accel=desired.sub(tv(ship.velocity)).multiplyScalar(2).sub(gravity(tv(ship.position))).clampLength(0,limit)
 else if(flightMode==='circle'){
 let a=orbitalState(tv(ship.position),tv(ship.velocity))
 let tangent=a.side.length()>.5?a.side.clone().normalize():aim.clone().projectOnPlane(a.axis).normalize()
 if(!tangent.lengthSq())tangent=right.clone().projectOnPlane(a.axis).normalize()
 let error=tangent.multiplyScalar(a.circular).sub(a.side).addScaledVector(a.axis,-a.climb)
 let fraction=Math.min(1,a.side.length()/a.circular)
 accel=error.clone().multiplyScalar(3).addScaledVector(a.axis,9.81*(a.planet.r/(a.height+a.planet.r))**2*(1-fraction*fraction)).clampLength(0,limit)
 if(error.length()<.06){flightSetting('coast');toast('On course · engines idle')}
 }else{
 let throttle=keys.has('shift')?1:.25
 accel=aim.clone().multiplyScalar(+keys.has('w')-keys.has('s')).addScaledVector(right,+keys.has('d')-keys.has('a')).addScaledVector(normal,vertical).clampLength(0,1).multiplyScalar(limit*throttle)
 }
 ship.force.vadd(cv(accel.multiplyScalar(ship.mass)),ship.force)
 let goal=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(vec(),aim,normal))
 let dq=goal.multiply(quat(ship.quaternion).invert())
 ship.angularVelocity.lerp(cv(vec(dq.x,dq.y,dq.z).multiplyScalar(Math.sign(dq.w)*5)),.15,ship.angularVelocity)
 }
 }
 colony(dt);if(running){battle(dt);if(keys.has('e'))shoot()}
 sim.step(dt)
 if(vehicle&&scenario==='launch'&&ship.velocity.length()>cruiseLimit)ship.velocity.scale(cruiseLimit/ship.velocity.length(),ship.velocity)
 for(let a of bodies)if(a.rate){a.g.position.copy(a.b.position);a.g.quaternion.copy(a.b.quaternion)}
 if(running){
 for(let p of map.values()){p.m.position.copy(pos(p));p.m.quaternion.copy(p.b.quaternion).multiply(p.rest)}
 for(let f of flying.slice()){f.m.position.copy(f.b.position);f.m.quaternion.copy(f.b.quaternion);if((f.t-=dt)<0){sim.removeBody(f.b);s.remove(f.m);flying.splice(flying.indexOf(f),1)}}
 if(vehicle)eye.copy(core.m.position).addScaledVector(normal,.62).addScaledVector(aim,.62)
 }
 }
document.querySelector('header').innerHTML='<h1>'+document.querySelector('h1').innerHTML+'</h1><button id="buildmode">Build</button><button id="launch">▶ Run</button><button id="bird">V · Orbit</button><button id="fleetbtn">K · Colony</button><button id="manual">?</button>'
 $('menu').innerHTML='<b>RIDGEWORKS / FREE BUILD</b><h2>Orbital workshop</h2><p>B toggles wiring. Click a source and then an input. Repeat to disconnect. Gates evaluate at 20 Hz. Latch uses set then reset. Delay stores 10 ticks. P starts raids. Click or hold E to fire while running. Click a face to attach a part. Right-click to remove. Drag to look or press L for mouse look. Scroll through parts. R turns the output, T changes its trigger, X reverses it. The arrow points out of the part.</p><p>Adjacent blocks weld together. Anchor fixes a structure. Motor and hinge connect to a separate assembly on their arrow side. Wheels attach by their back face. Cargo and balls stay loose.</p><p>Enter runs or resets. G toggles the switch. Sensors activate every part set to Sensor. Use arrow keys for wheels. F pilots the first free Core with engines. Flight assist allocates engine power by mass. Space climbs, C descends, Shift boosts. O cuts flight assist. In free orbit, hold W to thrust along your sight line and S to brake against it. Above 25 m, R aims for circular speed. V and zoom out to see the predicted coast. Orange means a planet is in your path. J toggles jetpack. H returns home.</p><b>Load a design · Z undoes</b><div id="designs"></div><button id="valley">Foundry Valley · Production & defense</button><button id="back">Back to workshop</button>'
 let style=document.createElement('style');style.textContent=`
 header button{width:auto;padding:0 14px;font-size:18px}#launch{background:#ffba42;color:#162527}#manual{width:44px}
 #reticle{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:9px;height:9px;border:2px solid white;box-shadow:0 0 3px #122;border-radius:50%;pointer-events:none}
 #designs{display:grid;grid-template-columns:1fr 1fr;gap:0 6px}#designs button,#menu button{font-size:17px}
 #panel{position:fixed;right:23px;top:82px;text-align:right;text-shadow:0 1px 3px #000;font:17px C;line-height:1.6;pointer-events:none}
 #menu{z-index:6;width:min(480px,96vw)}#info{pointer-events:auto;display:flex;gap:13px;align-items:center}#info button{font:14px B;box-shadow:none;padding:4px 8px}
 #info button:hover{color:var(--gold)}#info strong{font-size:16px}nav button{width:clamp(63px,6.7vw,90px)}
 #keys{pointer-events:none}.beacon{position:fixed;transform:translate(-50%,-50%);font:16px C;color:#fff9e9;text-shadow:0 2px 4px #112;pointer-events:none}
 @media(max-width:800px){nav button{width:10.5vw}header button{font-size:15px;padding:0 6px}#panel{display:none}#info{gap:4px}}
 `;document.head.append(style)
 document.body.insertAdjacentHTML('beforeend','<div id="reticle"></div><div id="panel"></div>')
 for(let a of bodies.slice(0,4)){a.label=document.createElement('div');a.label.className='beacon';document.body.append(a.label)}
 let nav=document.querySelector('nav'),thumbs=[]
 renderer.setSize(130,130,false)
 for(let part of parts){
 let sc=new T.Scene(),c=new T.OrthographicCamera(-.94,.94,.94,-.94,.05,20)
 lights(sc);sc.add(part.clone());c.position.set(-3,2.4,-4);c.lookAt(0,0,0);renderer.render(sc,c);thumbs.push(canvas.toDataURL())}
 document.body.insertAdjacentHTML('beforeend','<div id="colony" hidden></div>')
 style.textContent+='#colony{position:fixed;top:77px;right:14px;width:min(365px,96vw);max-height:calc(100vh - 90px);overflow:auto;padding:18px;background:#132226f5;border:1px solid #ffffff50;border-radius:12px;z-index:5}#colony button{display:inline-flex;margin:4px 4px 1px 0;padding:6px 10px;font:16px C}#colony h2{margin-top:9px}#resources{color:#ffd06a;margin:10px 0}#colony p{font-size:14px}#panel{color:#fff;text-shadow:0 1px 5px #000,0 0 3px #000}'
 $('fleetbtn').onclick=openColony
 let page=0,icons=''
 function ui(){
 $('buildmode').textContent=piloting?'F · Exit ship':jet?'J · Jetpack':'J · Walk'
 $('launch').textContent=running?'↺ Reset':'▶ Run'
 $('bird').textContent=overhead?'V · First person':'V · Bird’s eye'
 $('reticle').hidden=overhead
 let sig=tool+'/'+page+'/'+running
 if(icons!==sig){
 icons=sig;nav.innerHTML='';nav.style.display=running?'none':'flex'
 for(let j=page*8;j<page*8+8;j++){
 let b=document.createElement('button');b.innerHTML='<i>'+(j%8+1)+'</i><img draggable=false src="'+thumbs[j]+'">'+labels[j]
 b.classList.toggle('active',j===tool);b.onclick=()=>choose(j);nav.append(b)}}
 $('info').style.bottom=running?'31px':'115px'
 $('info').innerHTML=running?'<strong>'+(piloting?'Pilot':'Simulating')+'</strong><button id="fly">'+(piloting?'F · Exit':'F · Pilot')+'</button><button id="toggle">G · Switch '+(sw?'on':'off')+'</button>':'<strong>'+labels[tool]+'</strong><button id="turn">R · '+['North','East','South','West','Up','Down'][dir]+'</button><button id="signal">T · '+signals[channel]+'</button><button id="more">Q · '+(page+1)+'/3</button>'
 if(piloting){
 let b=document.createElement('button');b.textContent=flightMode==='assist'?'O · Coast':'O · Assist'
 b.onclick=()=>flightSetting(flightMode==='assist'?'coast':'assist');$('info').append(b)
 let r=document.createElement('button');r.textContent='R · Orbit';r.onclick=()=>flightSetting('circle');$('info').append(r)}
 if(!running){let b=document.createElement('button');b.textContent=wiring?(wireFrom?'B · Select input':'B · Select source'):'B · Wire';b.onclick=toggleWire;$('info').append(b)}
 if(running){$('fly').onclick=pilot;$('toggle').onclick=()=>{sw=!sw;ui()}}
 else{$('turn').onclick=turn;$('signal').onclick=trigger;$('more').onclick=()=>choose((tool+8)%24)}
 $('keys').innerHTML=running?'<kbd>Click / E</kbd> Fire <kbd>P</kbd> Raid <kbd>Space / C</kbd> Up / down <kbd>Shift</kbd> Boost <kbd>V</kbd> View <kbd>Enter</kbd> Reset':'<kbd>Click</kbd> Attach <kbd>Right click</kbd> Remove <kbd>Drag</kbd> Look <kbd>WASD</kbd> Move <kbd>Z</kbd> Undo <kbd>F</kbd> Pilot <kbd>?</kbd> Designs'
 }
 function choose(k){wiring=false;wireFrom=null;tool=k;page=Math.floor(k/8);hideGhost();ui()}
 function turn(){dir=(dir+1)%6;hideGhost();ui()}
 function trigger(){channel=(channel+1)%signals.length;ui()}
 function pilot(){
 if(piloting){flightMode='assist';ship.linearDamping=.055;piloting=false;jet=true;eye.addScaledVector(normal,2);vel.copy(ship.velocity);ui();return}
 let planCore=[...map.values()].find(p=>p.k===1)
 if(!planCore)return toast('Add a Core to pilot')
 if(!running)start()
 if(!ship?.mass||![...map.values()].some(p=>p.b===ship&&p.k===2))return toast('Connect engines to a Core and remove anchors')
 piloting=true;overhead=false;jet=false;aim.copy(front).applyQuaternion(ship.quaternion);normal.copy(up).applyQuaternion(ship.quaternion);ui()
 }
 function changeView(){overhead=!overhead;document.exitPointerLock?.();if(overhead){target.copy(piloting?core.m.position:eye.length()<16?vec(0,1,0):eye);zoom=14}hideGhost();ui()}
 function guide(){document.exitPointerLock?.();keys.clear();$('menu').hidden=!$('menu').hidden}
 function toggleJet(){if(piloting)return pilot();jet=!jet;ui();toast(jet?'Jetpack • Space lifts, Shift boosts':'Walking')}
 $('manual').onclick=$('back').onclick=guide;$('bird').onclick=changeView;$('launch').onclick=()=>running?stop():start();$('buildmode').onclick=toggleJet
 $('valley').onclick=()=>{location.hash='valley';location.reload()}
 for(let [i,name] of ['Starling ship','Scout rover','Sorting line','Rotary arm','Empty pad'].entries()){
 let b=document.createElement('button');b.textContent=name;b.onclick=()=>{if(running)stop();record();example(i);homeView();hideGhost();guide();ui()};$('designs').append(b)}
 const aimRay=new T.Raycaster(),padPlane=new T.Plane(up,0)
 let arrow=new T.ArrowHelper(front,vec(),1.05,0xffb432,.22,.17);s.add(arrow)
 let highlight=new T.Box3Helper(new T.Box3(),0xffcf48);s.add(highlight)
 function hideGhost(){if(previewBlock)s.remove(previewBlock);previewBlock=null;arrow.visible=highlight.visible=false;mark=null}
 function pickFace(){
 if(running||!$('menu').hidden||down?.moved){hideGhost();return}
 aimRay.setFromCamera(overhead?pointer:new T.Vector2(),cam)
 let hit=aimRay.intersectObjects([...map.values()].map(p=>p.m),true)[0],v,p
 if(hit){
 p=map.get(hit.object.userData.cell)
 let n=hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
 let a=axes.reduce((u,w)=>w.dot(n)>u.dot(n)?w:u)
 v=vec(p.x,p.y,p.z).add(a)
 }else{
 let f=aimRay.ray.intersectPlane(padPlane,new V());if(!f){hideGhost();return}v=f.round()
 }
 if(!overhead&&cam.position.distanceTo(v)>15||Math.abs(v.x)>32||Math.abs(v.z)>32||v.y<0||v.y>48){hideGhost();if(p)mark={p};return}
 let id=v.toArray().join()
 mark={p,v,id}
 if(!previewBlock){
 previewBlock=parts[tool].clone()
 previewBlock.traverse(m=>{if(m.isMesh){m.material=previewMat;m.castShadow=false}})
 s.add(previewBlock)}
 previewBlock.visible=!wiring&&!map.has(id);previewBlock.position.copy(v).addScaledVector(up,.5);previewBlock.quaternion.setFromUnitVectors(front,axes[dir])
 highlight.visible=!!p;if(p)highlight.box.setFromCenterAndSize(p.m.position,vec(1.04,1.04,1.04))
 arrow.visible=previewBlock.visible&&(activeKinds.includes(tool)||[4,8,14,15].includes(tool))
 arrow.position.copy(previewBlock.position);arrow.setDirection(axes[dir])
 }
 function toggleWire(){wiring=!wiring;wireFrom=null;hideGhost();ui()}
 function edit(remove){
 if(running)return toast('Reset to edit your blueprint')
 pickFace()
 if(wiring){
 let p=mark?.p
 if(!p)return toast('Select a part')
 if(!wireFrom){wireFrom=p;ui();return}
 if(wireFrom.id===p.id){wireFrom=null;ui();return}
 record();let i=p.inputs.indexOf(wireFrom.id)
 if(i<0)p.inputs.push(wireFrom.id);else p.inputs.splice(i,1)
 toast(i<0?'Connected':'Disconnected');wireFrom=null;persist();ui();return}
 if(remove&&mark?.p){record();map.delete(mark.p.id);for(let p of map.values())p.inputs=p.inputs.filter(x=>x!==mark.p.id);s.remove(mark.p.m)}
 else if(!remove&&mark?.v&&!map.has(mark.id)){record();put(...mark.v.toArray(),tool,dir,channel,reverse)}
 else return toast('Aim at a block face or the building pad')
 persist();hideGhost()
 }
 function look(dx,dy){
 if(overhead){az-=dx*.006;elev=T.MathUtils.clamp(elev+dy*.006,.16,1.54)}
 else{aim.applyAxisAngle(normal,-dx*.003)
 let pitch=Math.asin(T.MathUtils.clamp(aim.dot(normal),-1,1))
 aim.applyAxisAngle(aim.clone().cross(normal).normalize(),T.MathUtils.clamp(pitch-dy*.003,-1.52,1.52)-pitch).normalize()}
 }
 function point(e){pointer.set(e.clientX/innerWidth*2-1,1-e.clientY/innerHeight*2)}
 canvas.onpointerdown=e=>{if(!$('menu').hidden)return;point(e);down={x:e.clientX,y:e.clientY,b:e.button};if(!document.pointerLockElement)canvas.setPointerCapture(e.pointerId)}
 canvas.onpointermove=e=>{
 point(e)
 if(document.pointerLockElement){look(e.movementX,e.movementY);return}
 if(!down)return
 let dx=e.clientX-down.x,dy=e.clientY-down.y
 if(!down.moved&&Math.hypot(dx,dy)<4)return
 down.moved=true;down.x=e.clientX;down.y=e.clientY
 if(overhead&&down.b!==0)target.addScaledVector(vec(Math.cos(az),0,-Math.sin(az)),-dx*zoom*.0014).addScaledVector(vec(Math.sin(az),0,Math.cos(az)),-dy*zoom*.0014)
 else look(dx,dy)
 }
 canvas.onpointerup=e=>{let old=down;down=null;if(old&&!old.moved){if(running){if(old.b!==0||!mineSpace(e))shoot()}else edit(old.b===2)}}
 canvas.onpointerleave=()=>{};canvas.onpointercancel=()=>down=null;canvas.ondblclick=null
 canvas.onwheel=e=>{e.preventDefault();if(!overhead&&!e.ctrlKey){look(e.deltaX,e.deltaY);return}if(overhead)zoom=T.MathUtils.clamp(zoom*Math.exp(e.deltaY*.001),4,piloting?1800:95);else if(!running)choose((tool+24+Math.sign(e.deltaY))%24)}
 onkeydown=e=>{
 let k=e.key.toLowerCase();if([' ','enter','arrowup','arrowdown','arrowleft','arrowright'].includes(k))e.preventDefault()
 if(e.repeat)return
 if(k==='k'||k==='escape'&&!$('colony').hidden){openColony();return}
 if(k==='n')eat()
 if(k==='escape'||k==='?'||k==='m'){guide();return}
 if(!$('menu').hidden)return
 keys.add(k)
 if(k==='p'){if(!running)start();raid=!raid;raidDelay=1;toast(raid?'Raid active':'Reinforcements stopped')}
 if(k==='b'&&!running)toggleWire()
 if(k==='o'&&piloting)flightSetting(flightMode==='assist'?'coast':'assist')
 if(k==='r'&&piloting)flightSetting('circle')
 if(k==='y')spaceSend({op:'mine'});if(k==='v')changeView()
 if(k==='j')toggleJet()
 if(k==='f')pilot()
 if(k==='g'){sw=!sw;ui()}
 if(k==='enter')running?stop():start()
 if(k==='h'){if(piloting)pilot();homeView();overhead=false;ui()}
 if(k==='l'&&!overhead)document.pointerLockElement?document.exitPointerLock():canvas.requestPointerLock()
 if(running)return
 if(k==='z'&&history.length){wireFrom=null;loadPlan(history.pop());hideGhost();ui()}
 if(k==='q')choose((tool+8)%24)
 if(k==='t')trigger()
 if(k==='r')turn()
 if(k==='x'){reverse=!reverse;toast(reverse?'Direction reversed':'Normal direction')}
 if(/^[1-8]$/.test(k))choose(page*8+(+k)-1)
 }
 onblur=()=>{keys.clear();down=null};onfocus=()=>{if($('menu').hidden)canvas.focus({preventScroll:true})}
 onresize=()=>{resize();cam.aspect=innerWidth/innerHeight;cam.updateProjectionMatrix()}
 onresize();ui();hideGhost()
 let previous=performance.now(),lag=0,hudTime=0
 if(scenario==='defense'){example(0);pilot();raid=true;raidDelay=1}
 if(scenario==='launch'){document.body.insertAdjacentHTML('beforeend','<div class="beacon" id="ore-guide">◆ Crystal</div>');connectedSpace();pilot()}
 if(location.hash==='#diagnostics'){
 let report=document.createElement('output');report.id='report';document.body.append(report)
 let original=stamp()
 try{
 function check(x,label){report.textContent+=(x?'':'FAIL:')+label+' '}
 function run(n){for(let i=0;i<n;i++)tick(1/90)}
 example(0);check(map.size>=28,'ship');pilot();keys.add(' ');run(100);keys.clear();check(piloting&&ship.position.y>4,'lift')
 shoot();check(bolts.length===2,'guns');stop()
 example(1);start();check(hinges.length===4,'axles');keys.add('arrowup');run(270);keys.clear();check(Math.abs(ship.position.z)>1,'drive:'+ship.position.z.toFixed(1));stop()
 example(2);start();run(110);check(flying.length>0,'feeder');run(230);check(flying.some(f=>f.b.position.x>0),'conveyor');stop()
 example(3);start();let tip=map.get('3,2,0');run(100);check(Math.abs(tip.m.position.z)>.05,'motor');stop()
 example(4);put(0,0,0,16);let gate=put(1,0,0,20,0,0,false,['0,0,0']);start();run(8);check(gate.out,'inverter');sw=true;run(12);check(!gate.out,'wire');raid=true;raidDelay=0;run(2);check(invaders.length===18,'patrol');stop()
 changeView();check(overhead,'bird');changeView();toggleJet();keys.add(' ');run(60);keys.clear();check(eye.y>5,'jet');example(0);start();run(765);check(fleet.length===1,'construction')
 let f=fleet[0];if(f){f.m.position.copy(terra.b.position).add(home.base.clone().sub(tv(terra.b.position)).normalize().multiplyScalar(terra.r+46));run(1);check(f.load>0,'ore');f.m.position.copy(dock);run(1);check(deliveredOre>0,'return');f.life=0;run(1);check(losses===1,'loss')}
 hunger=60;eat();check(hunger===90,'meal');plots[0].growth=1;harvest();check(food>=3,'harvest');stop()
 example(0);let copyTest=stamp();record();example(4);loadPlan(history.pop());check(stamp()===copyTest,'blueprint')
 start();run(90*48);check(deliveredOre>0,'route:'+deliveredOre);check(fleet.length>1,'fleet:'+fleet.length);check(food>3,'robotFarm')
 let foe=invaders[0];if(!foe){alien(home,0,true);foe=invaders[0]}
 foe.m.position.copy(eye).addScaledVector(aim,-7);foe.life=1
 let kills=score;firePulse(eye,aim.clone().negate());run(6);check(score>kills,'hit');stop()
 if(!report.textContent.includes('FAIL'))report.textContent+='PASS'
 }catch(e){report.textContent+='FAIL '+e.message+' '+e.stack.slice(0,160)}
 finally{if(running)stop();loadPlan(original);homeView();ui()}
 }
 function render(t){
 let dt=Math.min(.12,(t-previous)*.001);previous=t
 if(($('menu').hidden||orbitActive)&&!document.hidden){lag+=dt;while(lag>=1/90){tick(1/90);lag-=1/90}}
 let center=piloting?core.m.position:eye
 if(overhead){
 if(piloting)target.copy(center)
 cam.position.set(Math.sin(az)*Math.cos(elev),Math.sin(elev),Math.cos(az)*Math.cos(elev)).multiplyScalar(zoom).add(target)
 cam.up.copy(up);cam.lookAt(target)
 }else{cam.position.copy(eye);cam.up.copy(normal);cam.lookAt(eye.clone().add(aim))}
 cam.updateMatrixWorld();pickFace()
 let [near,h]=nearest(center)
 dome.position.copy(cam.position);sky.position.copy(cam.position);dome.material.uniforms.zenith.value.copy(normal)
 let air=near.r>40?T.MathUtils.clamp(1-h/135,0,1):0
 dome.material.uniforms.air.value=air;sky.material.opacity=1-air*.8;sky.material.transparent=true
 lamp.position.copy(center).add(vec(-13,24,12));lamp.target.position.copy(center)
 for(let l of wireLines){l.visible=wiring||running;if(l.visible){l.geometry.setFromPoints([l.from.m.position,l.to.m.position]);l.material.color.set(wiring?yellow:l.from.out?cyan:iron);l.frustumCulled=false}}
 hand.visible=running&&!piloting&&!overhead
 hand.position.z=-.46+Math.max(0,nextShot-simTime)*.32
 haze.rotation.y=planetTime*.0015
 plotFlight(t)
 if(t>hudTime){
 hudTime=t+100
 $('phase').textContent=near.name.toUpperCase()+'  /  '+(running?'LIVE':'BUILD')
 $('goal').textContent=piloting?({assist:'Flight assist',coast:'Free orbit',circle:'Matching orbital speed'})[flightMode]:running?'Simulation':map.size+' parts'
 $('desc').textContent=piloting?'WASD moves. Drag to steer. Space climbs. C descends. Shift boosts.':running?'Enter resets the design. G toggles motors and engines on Switch.':jet?'Fly with WASD. Hold Shift to boost. Space climbs and C descends.':'F pilots the ship. J enables jetpack. V changes view. M opens designs.'
 $('progress').innerHTML='<span>'+Math.max(0,Math.round(h))+' m altitude</span><span>'+Math.round(piloting?ship.velocity.length():vel.length())+' m/s</span>'
 $('bar').style.width=Math.min(100,Math.max(h,0)/2)+'%'
 $('panel').innerHTML=running?(piloting?'FLIGHT':'SIMULATION')+'　'+simTime.toFixed(1)+' s<br>'+items.length+' rigid bodies　'+hinges.length+' joints<br>Sensor '+(seen?'ON':'OFF'):'<span style="color:#ffca62">WORKSHOP</span>　'+sys+'<br>'+(mark?.p?labels[mark.p.k]+' · '+signals[mark.p.ch]:'L · Mouse look')
 if(piloting&&flightMode!=='assist')$('desc').textContent=traceInfo+(scenario==='launch'&&ship.velocity.length()>cruiseLimit-.1?' · speed limit':'')
 if(running){$('panel').innerHTML+='<br>Hull '+Math.ceil(life)+'%　Kills '+score+(raid?'<br>Raid active':'');$('bar').style.width=life+'%';$('bar').style.background=life<35?'#ff504c':'#52ffce'}
 else{$('bar').style.background='';if(wiring)$('desc').textContent=wireFrom?'Click the destination part. Repeat a connection to remove it.':'Click a source, then a destination. B returns to building.'}
 let summary='Ore '+stock+'　Food '+food+'　Hunger '+Math.round(100-hunger)+'%'
 if(scenario==='launch'&&!orbitActive)$('panel').innerHTML+='<br>Orbital link offline · waiting for crew'
 else if(sharedYard){
 let y=sharedYard
 if($('sharedResources'))$('sharedResources').textContent=y.iron+' iron · '+y.steel+' steel · '+y.cpu+' CPUs · '+y.count+'/8 ships · '+y.delivered+' delivered · '+y.lost+' lost · Rebuild '+(y.replace?'on':'off')
 $('panel').innerHTML+='<br>'+y.count+' crew ships · '+y.delivered+' crystal delivered'
 }else if(running)$('panel').innerHTML+='<br>'+summary+'<br>'+fleet.length+' ships　'+losses+' lost'+(building?'<br>Building '+Math.round(100*building.index/building.plan.length)+'%':'')
 if($('resources'))$('resources').textContent=summary+' · '+fleet.length+' ships · '+deliveredOre+' ore delivered · '+(chosen?'Slot '+chosen:'Current pad')+' · '+(blueprint().some(p=>p[3]===1)&&blueprint().some(p=>p[3]===2)?Math.max(8,Math.ceil(blueprint().length*.72))+' ore per ship':'Needs Core and Engine')
 canvas.style.filter=simTime-hitAt<.19?'sepia(.65) saturate(2.5)':''
 for(let a of bodies.slice(0,4)){
 let p=tv(a.b.position),d=p.distanceTo(center)-a.r;p.project(cam)
 a.label.hidden=p.z>1||p.z< -1||Math.abs(p.x)>.92||Math.abs(p.y)>.8||d<100
 a.label.style.left=(p.x+1)*50+'%';a.label.style.top=(1-p.y)*50+'%';a.label.textContent=a.name+'  ·  '+(d/1000).toFixed(2)+' km'}
 }
 glidePeers(dt,center);orbitalFrame(t,center);renderer.render(s,cam);requestAnimationFrame(render)
 }
 requestAnimationFrame(render)
}

function islandRun(){
 const s=new T.Scene(),cam=new T.PerspectiveCamera(68,1,.06,3800),sun=lights(s)
 const v=(...a)=>new V(...a),X=Math.sin,Z=Math.cos,clamp=T.MathUtils.clamp
 s.background=new T.Color(0x8fd4ee);s.fog=new T.FogExp2(0xfcdab4,.0066)
 sun.color.set(0xffdaa8);sun.intensity=2.36;sun.castShadow=true;sun.shadow.mapSize.set(1536,1536);sun.shadow.normalBias=.018;sun.shadow.bias=-.0004
 Object.assign(sun.shadow.camera,{top:24,bottom:-24,left:-24,right:24,near:.1,far:100});sun.shadow.camera.updateProjectionMatrix();s.add(sun.target)
 function beachHeight(a,x,z){
 let dx=x-a.x,dz=z-a.z,r=Math.hypot(dx,dz),q=Math.atan2(dz,dx),u=r/a.radius
 let b=a.radius-r+Math.sin(q*3+a.id)*1.45+Math.cos(q*7)*.74+Math.sin(x*.87+z*.24)*.25
 return Math.min(1.7,b*.19)+Math.max(0,1-u*1.52)**1.6*(4.2+2*Math.sin(dx*.3)+2*Math.cos(dz*.35))
}
function gatherAt(a,i){
 if(i>=18){
 let n=i-18,q=n*2.4,r=a.radius*(.21+.48*(.5+.5*Math.sin(n*53+a.id*7)))
 return {x:a.x+Math.sin(q)*r,z:a.z+Math.cos(q)*r}}
 let q=i*2.39996,r=a.radius*(.7+.15*Math.sin(i*2))
 if(i===0)return {x:a.x+1.6,z:a.z-a.radius+4}
 if(i===1)return {x:a.x+4.9,z:a.z-a.radius+4.3}
 return {x:a.x+Math.sin(q)*r,z:a.z+Math.cos(q)*r}
}
const clouds=group(s),heavens=group(s)
 const skyDome=new T.Mesh(new T.SphereGeometry(1550,36,24),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,vertexShader:'varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:`
 varying vec3 dir;
 void main(){
 vec3 w=normalize(dir);float h=max(w.y,0.);float d=max(0.,dot(w,normalize(vec3(.14,.196,-1.))));
 vec3 sky=mix(vec3(1.,.83,.65),vec3(.31,.72,.88),smoothstep(0.,.31,h));
 sky=mix(sky,vec3(.05,.285,.60),smoothstep(.2,.92,h));
 sky+=pow(d,26.)*vec3(.42,.25,.08)+pow(d,550.)*vec3(.4,.45,.35)+smoothstep(.998,.9982,d);
 gl_FragColor=vec4(sky,1.);}`}))
 s.add(skyDome);skyDome.renderOrder=-20
 const water=new T.ShaderMaterial({uniforms:{clock:{value:0},isle:{value:new T.Vector4()}},vertexShader:`
 varying vec3 p;uniform float clock;
 void main(){vec3 a=position;vec3 w=(modelMatrix*vec4(a,1.)).xyz;
 w.y=.13*sin(w.x*.36+clock*1.4)+.09*cos(w.z*.64+clock)+.038*sin(dot(w.xz,vec2(.94,.45))+clock*2.);
 p=w;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,fragmentShader:`
 varying vec3 p;uniform vec4 isle;uniform float clock;
 float noise(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453);}
 void main(){
 vec2 a=p.xz-isle.xy;float r=length(a);float q=atan(a.y,a.x);
 float d=r-isle.z-1.45*sin(q*3.+isle.w)-.74*cos(q*7.)-.25*sin(p.x*.87+p.z*.24)+p.y*5.;
 float l=distance(cameraPosition,p);vec2 u=p.xz;
 float waves=sin(u.y*4.2+sin(u.x*1.8+clock)+clock*1.7)+cos(u.x*3.2+u.y*2.1+clock)+sin(u.y*12.+u.x*1.3+clock*3.);
 vec3 sea=mix(vec3(.44,.91,.84),vec3(.03,.67,.72),smoothstep(0.,11.,d+waves*.6));
 sea=mix(sea,vec3(.02,.28,.53),smoothstep(10.,88.,d+waves*2.));
 float foam=smoothstep(.55,-.25,d+waves*.2)+smoothstep(.91,1.,sin(d*2.6-clock*1.3+waves*.38))*smoothstep(6.,.6,d)*.72;
 vec3 look=normalize(p-cameraPosition);float shine=pow(max(dot(look,normalize(vec3(.14,-.15,-1.))),0.),22.);
 sea+=vec3(.07,.085,.08)*waves*.32+vec3(.96,.81,.54)*shine*(.24+smoothstep(1.31,2.2,waves));
 sea+=vec3(.29)*smoothstep(2.47,2.87,waves);
 sea=mix(sea,vec3(.9,1.,.97),clamp(foam,0.,1.));
 gl_FragColor=vec4(mix(sea,vec3(1.,.84,.69),smoothstep(62.,365.,l)),1.);}`})
 // One dynamic mesh for the visible wind. The ribbon tangent follows the host's local wind field.
 const threads=48,segments=14,windMesh=new T.BufferGeometry()
 const points=new T.BufferAttribute(new Float32Array(threads*(segments+1)*6),3).setUsage(T.DynamicDrawUsage)
 const faces=[]
 for(let j=0;j<threads;j++)for(let i=0;i<segments;i++){
 let n=2*(j*(segments+1)+i);faces.push(n,n+1,n+2,n+2,n+1,n+3)}
 windMesh.setAttribute('position',points);windMesh.setIndex(faces)
 const windTrails=new T.Mesh(windMesh,new T.MeshBasicMaterial({side:T.DoubleSide,color:0xe0fff4,transparent:true,opacity:.69,depthWrite:false}))
 windTrails.frustumCulled=false;s.add(windTrails)
 function drawWind(t,x,z){
 for(let j=0;j<threads;j++){
 const lane=Math.round(x/84)+Math.floor(j/16)-1
 const cx=lane*84+X(j*7.134)*20,cz=Math.round(z/38)*38+(j%8-3.5)*38+Z(j*3.22)*12
 const speed=-12*Z(cx*pi/84),phase=(t*.27+j*.618)%1
 const shore=world.islands.some(a=>(a.x-cx)**2+(a.z-cz)**2<(a.radius+14)**2)
 for(let i=0;i<=segments;i++){
 let f=i/segments,u=(phase-.5)*3.2+(f-.5)*1.4
 let width=shore?0:.115*X(pi*f)*X(pi*phase)
 let y=1.84+X(j*56)*.71+.26*X(f*5+j+t*.6)
 let n=(j*(segments+1)+i)*2
 points.setXYZ(n,cx+3*u,y-width,cz+speed*u)
 points.setXYZ(n+1,cx+3*u,y+width,cz+speed*u)
 }}
 points.needsUpdate=true}
 const sea=new T.Mesh(new T.PlaneGeometry(550,550,174,174).rotateX(-pi/2),water);s.add(sea)
 seed=731
 for(let i=0;i<25;i++){
 let a=i*2.4,y=15+rand()*26
 for(let j=-3;j<=3;j++)mesh(clouds,rock,white,X(a)*168+j*5,y+rand()*2,Z(a)*168,5+rand()*8,1.5+rand()*3,4)}
 batch(clouds);clouds.children[0].castShadow=false;clouds.children[0].material=new T.MeshBasicMaterial({color:0xfff0df,fog:false,transparent:true,opacity:.46,depthWrite:false})
 for(let [x,y,z,r,c] of [[142,54,-161,19,0xf5a276],[-71,39,-220,16,0x86a1e7],[155,38,50,22,0x9f78cb],[-125,82,155,27,0xc4d983]]){
 let o=group(heavens,x,y,z)
 let mat=new T.ShaderMaterial({transparent:true,uniforms:{tint:{value:new T.Color(c)}},vertexShader:'varying vec3 n;void main(){n=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'varying vec3 n;uniform vec3 tint;void main(){vec3 v=normalize(n);float lit=smoothstep(-.35,.38,dot(v,normalize(vec3(-1.,.44,.27))));vec3 col=mix(vec3(.29,.32,.5),sqrt(tint),lit);col+=vec3(.07,.055,.04)*sin(v.y*34.+v.x*3.)*lit;col+=vec3(.42,.49,.5)*pow(1.-max(0.,v.z),3.);gl_FragColor=vec4(col,.84);}'})
 let m=mesh(o,new T.SphereGeometry(1,52,36),mat,0,0,0,r,r,r);m.castShadow=false
 if(c===0xf5a276)for(let j=0;j<4;j++){let ring=new T.Mesh(new T.RingGeometry(r*1.25+j*2,r*1.31+j*2,100),new T.MeshBasicMaterial({color:0xffe7bc,transparent:true,opacity:.85,side:T.DoubleSide,fog:false}));o.add(ring);ring.rotation.set(1.26,.13,-.38)}}
 const colors=[0x8c5735,0x718a9f,0xec8144,0x70758e,0x7c4fe4]
 const terrain=new Map(),drops=new Map()
 function palm(o,x,y,z,h){
 let p=group(o,x,y-.28,z);p.rotation.y=rand()*6.28
 for(let i=0;i<9;i++){
 let w=i/9
 let seg=cyl(p,i%2?0x91613a:0x83512f,w*w*h*.22,h*(w+.055),0,h*(.043-.021*w),h*.14,.83,8)
 seg.rotation.z=-w*.44}
 let crown=group(p,h*.22,h,0)
 for(let j=0;j<12;j++){
 let frond=group(crown);frond.rotation.y=j*2.4;frond.rotation.z=.22+rand()*.7
 let tint=pick([0x196442,0x368d43,0x79b840,0x4a9f39,0x9ac23b])
 for(let i=0;i<11;i++){
 let u=i/11,f=u*.56*h,w=(.055+.155*X(pi*u))*h
 let leaf=box(frond,tint,f,-u*u*.32*h,0,.061*h,.011*h,w);leaf.rotation.z=-Math.atan(1.22*u);leaf.rotation.x=rand()*.31-.14
 }}
 for(let i=0;i<5;i++)stone(crown,rand()*.6-.3,-.21,rand()*.55-.25,h*.041,0x774020)
 }
 let treeModel
 function island(a){
 seed=a.id*659+731
 let o=group(s,a.x,0,a.z),r=a.radius,detail=a.tier===0?76:48
 let surf=new T.PlaneGeometry(r*2.6,r*2.6,detail,detail).rotateX(-pi/2).toNonIndexed(),att=surf.attributes.position,cols=[]
 for(let i=0;i<att.count;i+=3){
 let h=0;for(let j=0;j<3;j++){let k=i+j,y=beachHeight(a,att.getX(k)+a.x,att.getZ(k)+a.z);att.setY(k,y);h+=y/3}
 let c=new T.Color(0xd9a76a).lerp(new T.Color(0xffdf9e),clamp(h*1.6,0,1)).lerp(new T.Color(0x87b448),clamp((h-1.41+rand()*.18)*3.3,0,1)).multiplyScalar(.907+.104*rand())
 for(let k=0;k<3;k++)cols.push(c.r,c.g,c.b)}
 surf.setAttribute('color',new T.Float32BufferAttribute(cols,3));surf.computeVertexNormals()
 let land=new T.Mesh(surf,mergedMaterial);land.receiveShadow=true;o.add(land)
 let props=group(o)
 for(let i=0;i<(a.tier?250:840);i++){
 let angle=rand()*pi*2,rad=(.28+rand()*.79)*r,x=X(angle)*rad,z=Z(angle)*rad,y=beachHeight(a,x+a.x,z+a.z)
 if(y<.04)continue
 if(y<1.5){
 if(i%3===0)stone(props,x,y,z,.026+rand()*.085,pick([0xffebcd,0xaf8761,0xd29068]))
 continue}
 let leaf=mesh(props,rock,pick([0x398440,0x70ad3e,0xcdce4e]),x,y+.18,z,.13,.19+rand()*.34,.097)
 leaf.rotation.z=rand()*1.8-.9
 if(i%14===0)stone(props,x,y+.38,z,.12,pick([0xff6a33,0xffc120,0xfff8dc]))}
 batch(props)
 let loot=[]
 for(let i=0;i<18;i++){
 let q=gatherAt(a,i),m=group(o,q.x-a.x,beachHeight(a,q.x,q.z)+.08,q.z-a.z)
 if(!a.tier){
 for(let j=-1;j<=1;j++){let branch=cyl(m,j?0x825438:0xa17240,0,.09,j*.16,.091,1.48+rand()*.49,.68,7)
 branch.rotation.z=pi/2;branch.rotation.y=rand()*.49}
 }else for(let j=-1;j<=1;j++)stone(m,j*.4,.21,0,.58,colors[a.tier])
 batch(m);m.userData={island:a.id,node:i};loot.push(m)}
 for(let i=0;i<(a.tier?18:35);i++){
 let q=gatherAt(a,i+18),m=group(o,q.x-a.x,beachHeight(a,q.x,q.z),q.z-a.z)
 if(i%4===0){
 let quartz=i%8===4
 stone(m,0,0,0,1.2,quartz?0xbacada:0x454453)
 for(let j=0;j<6;j++)stone(m,X(j*2.4)*.65,.55,Z(j*2.4)*.65,.48,quartz?0xf7fafa:0x1e2630)
 batch(m)
 }else{
 if(!treeModel){treeModel=new T.Group();palm(treeModel,0,0,0,6);batch(treeModel)}
 m.add(treeModel.children[0].clone());m.scale.setScalar(.68+rand()*.66);m.rotation.y=rand()*6.28}
 m.userData={island:a.id,node:i+18,resource:i%4?'wood':i%8?'quartz':'coal'};loot.push(m)}
 drops.set(a.id,loot)
 return o
 }

 const templates=[]
 function actor(k){
 let o=new T.Group()
 if(k===0||k===5){
 if(k===5){
 box(o,yellow,0,.83,0,.56,.64,.49);box(o,black,0,1.36,0,.55,.4,.52);box(o,cyan,0,1.4,-.26,.35,.082,.06)
 for(let j of [-1,1])box(o,dark,j*.18,.34,0,.26,.67,.33)
 }else{
 const skin=0xa66848
 mesh(o,rock,skin,0,1.51,0,.196,.259,.197)
 mesh(o,rock,0x402421,0,1.65,.032,.218,.204,.225)
 cyl(o,0x286753,0,1.19,0,.22,.51,1.16,8)
 for(let i=0;i<12;i++){
 let a=i*pi/6,leaf=group(o);leaf.rotation.y=a
 mesh(leaf,rock,i%2?0x669f38:0x88be40,0,.84,.266,.107,.298,.051).rotation.x=-.32
 mesh(leaf,rock,i%2?0xa6cf45:0x66aa48,0,1.28,.208,.095,.168,.046).rotation.x=-.55}
 cyl(o,0xd9a255,0,1.035,0,.259,.082,.96,12)
 for(let j of [-1,1]){
 mesh(o,rock,0x2c2130,j*.071,1.515,-.179,.027,.035,.023)
 mesh(o,rock,skin,j*.29,.795,0,.113,.12,.124)
 cyl(o,0x729f32,j*.27,.946,0,.09,.085)}
 mesh(o,rock,0xa5d34a,.114,1.82,.01,.077,.177,.047).rotation.z=-.62
 cyl(o,0x405c50,0,.86,0,.29,.4,.8,8)
 for(let j of [-1,1]){
 cyl(o,skin,j*.255,1.1,0,.073,.59,1.17,7).rotation.z=j*.09
 cyl(o,skin,j*.124,.42,0,.083,.71,1.19,7)
 mesh(o,rock,0x734428,j*.128,.082,-.068,.096,.079,.163)}
 }
 }else if(k===1){
 for(let j=-2;j<=2;j++)cyl(o,0xc07b39,j*.53,.13,0,.29,4.1).rotation.x=pi/2
 for(let j of [-1,1])box(o,0x80472b,0,.41,j*1.34,2.75,.13,.27)
 cyl(o,dark,0,1.7,-.83,.067,3.3)
 box(o,white,.57,2.27,-.83,1.19,1.89,.07);box(o,orange,.57,2.22,-.79,1.2,.36,.08)
 }else if(k===2){
 const hull=new T.Shape()
 hull.moveTo(-1.19,-2.05);hull.lineTo(-1.19,1.07)
 hull.quadraticCurveTo(-1.11,2.03,0,2.64)
 hull.quadraticCurveTo(1.11,2.03,1.19,1.07);hull.lineTo(1.19,-2.05);hull.closePath()
 const section=new T.ExtrudeGeometry(hull,{depth:1,bevelEnabled:false,curveSegments:5}).rotateX(-pi/2)
 for(let [y,h,w,col] of [[-.55,.42,.86,dark],[-.13,.39,.96,orange],[.26,.17,1,white],[.43,.07,1.025,dark],[.5,.13,1,orange],[.63,.03,.925,0xc88748]])
 mesh(o,section,col,0,y,0,w,h,w)
 box(o,dark,0,.53,2.17,.68,1.22,.58);box(o,orange,0,1.11,2.17,.7,.12,.6)
 for(let i=0;i<3;i++)box(o,rim,0,.73+i*.085,2.47,.49,.035,.03)
 box(o,white,0,.88,-.78,1.66,.55,.43)
 for(const x of [-.79,.79])box(o,iron,x,1.33,-.91,.046,.43,.06).rotation.x=.29
 box(o,iron,0,1.53,-.85,1.64,.04,.055)
 mesh(o,new T.TorusGeometry(.178,.026,6,16),black,0,1.08,-.28,1,1,1).rotation.x=-.3
 for(let i=0;i<3;i++){
 const spoke=group(o,0,1.08,-.28);spoke.rotation.z=i*2*pi/3
 box(spoke,iron,0,.08,0,.034,.16,.04)}
 for(let i=-3;i<=3;i++)box(o,0x92542b,i*.29,.665,.3,.012,.012,3.14)
 for(let j of [-1,1]){
 box(o,white,j*1.105,.76,.45,.15,.27,3.2)
 for(let z of [-.63,1.25]){
 cyl(o,dark,j*1.26,.44,z,.11,.72)
 cyl(o,white,j*1.26,.4,z,.12,.49)}
 mesh(o,new T.TorusGeometry(.284,.084,7,20),orange,j*1.265,.59,.35,1,1,1).rotation.y=pi/2
 for(let k of [-1,1])box(o,white,j*1.265,.59,.35+.284*k,.18,.106,.165)
 for(let z of [-1.54,-.94])cyl(o,white,j*.96,.93,z,.039,.57)
 box(o,white,j*.96,1.22,-1.24,.066,.066,.68)
 mesh(o,rock,j<0?0xff5244:0x40fbb4,j*.96,1.29,-1.54,.085,.085,.085)}
 box(o,dark,0,1.25,-.54,.86,.22,.15)
 for(let i=0;i<3;i++)cyl(o,i===1?cyan:white,(i-1)*.245,1.27,-.45,.075,.036).rotation.x=pi/2
 box(o,white,0,.87,1.45,1.96,.25,.58);box(o,0x16758a,0,1.02,1.74,1.96,.54,.15)
 }else if(k===3){
 cyl(o,orange,0,1,0,.71,6.4,.28).rotation.x=pi/2;box(o,white,0,1,0,9.1,.25,1.74);box(o,dark,0,1.51,-.77,1,.7,1.67)
 box(o,orange,0,1.46,2.75,.2,1.86,1);box(o,white,0,1,2.61,3.6,.21,.82)
 }else{
 mesh(o,rock,0x733963,0,1.1,0,1.36,1.44,1.1)
 for(let j of [-1,1]){cyl(o,0xffc792,j*.74,2.48,0,.31,1.09,0).rotation.z=-.34*j;box(o,red,j*.37,1.57,.94,.44,.21,.23);box(o,black,j*.56,.43,0,.57,.66,1.38)}
 }
 batch(o)
 if(k===2){
 const glass=box(o,new T.MeshBasicMaterial({color:0x72deec,transparent:true,opacity:.23,depthWrite:false}),0,1.33,-.91,1.54,.4,.038)
 glass.rotation.x=.29;glass.castShadow=false}
 return o
 }
 for(let i=0;i<=5;i++)templates.push(actor(i))
 for(let k=0;k<5;k++){
 let o=group(new T.Group())
 if(k===0){for(let j=0;j<8;j++)stone(o,X(j*.785)*.55,.13,Z(j*.785)*.55,.18,iron);cyl(o,orange,0,.36,0,.4,.91,0,7);cyl(o,yellow,0,.31,0,.46,.54,0,6)}
 if(k===1){for(let j of [-1,1])box(o,0xa27439,j*.81,.9,0,.15,2.52,2.88).rotation.z=j*.75}
 if(k===2){for(let j=0;j<8;j++){box(o,0xbd864b,0,.58,-j,2.5,.16,.94);for(let z of [-1,1])cyl(o,0x765232,z*1.1,-.63,-j,.13,2.61)}}
 if(k===3){box(o,0x6f482b,0,.14,0,2,.25,2);for(let j=-2;j<=2;j++)for(let h=-2;h<=2;h++)cyl(o,0x86ae37,j*.36,.47,h*.36,.082,.62,.44)}
 if(k===4){box(o,0x926033,0,.84,0,2,.16,1);for(let i of [-1,1])box(o,0x57311e,i*.78,.4,0,.22,.8,.8)}
 batch(o);templates.push(o)}
 
 let launchRig=new T.Group()
 cyl(launchRig,white,0,4.5,0,1.18,7.9);cyl(launchRig,orange,0,9.55,0,1.18,2.2,0)
 for(let j of [-1,1]){cyl(launchRig,dark,j*1.14,2.46,0,.54,4.9);cyl(launchRig,orange,j*1.14,5.31,0,.54,1,0)}
 cyl(launchRig,iron,0,.22,0,2.5,.44);batch(launchRig);templates.push(launchRig)
 let plant=new T.Group()
 for(let j of [1,2,0,0]){let m=copy(j);m.position.x=plant.children.length*2-3;plant.add(m)}
 templates.push(plant)
 templates[13]=plant.clone()
 for(let i=8;i<=22;i++){
 let g=new T.Group(),c=[0x59848d,0x56a553,0xc99843,0x675952,orange,white,0x37afb6,0x328bca,0xc0c9cf,yellow,0xd97835,white,red,0x81b576,cyan][i-8]
 if(i===8){cyl(g,iron,0,.41,0,1,.85);cyl(g,0x40bad4,0,.86,0,.78,.06)
 for(let j of [-1,1])box(g,dark,j*.89,1.4,0,.15,2.2,.2)
 cyl(g,0x946446,0,2.68,0,1.52,.81,0)}
 else if(i===9){cyl(g,0x754335,0,1.1,0,.23,2.2);mesh(g,rock,c,0,2.57,0,1.69,1.59,1.63)
 for(let j=0;j<12;j++)stone(g,X(j*2)*1.4,2.12+X(j)*.66,Z(j*2)*1.39,.19,red)}
 else if([12,13,17,20].includes(i)){templates.push(copy(({12:2,13:3,17:1,20:4})[i]));continue}
 else{
 box(g,dark,0,.2,0,1.96,.4,1.95);box(g,c,0,.81,0,1.86,1.19,1.84);box(g,iron,0,1.48,0,2,.18,2)
 if(i===10||i===11){cyl(g,c,0,2,0,.85,1);cyl(g,dark,0,2.71,0,.97,.56,.23)}
 else if(i===19){box(g,red,0,.85,.94,.72,.22,.07);box(g,red,0,.85,.94,.22,.72,.07)}
 else if(i===15||i===18)cyl(g,rim,0,1.82,0,.65,.4).rotation.z=pi/2
 else for(let j of [-1,0,1]){box(g,black,j*.54,1.62,0,.31,.23,1.48);box(g,cyan,j*.54,1.76,0,.22,.1,1.31)}
 }
 batch(g);templates.push(g)}

 for(let k of [23,24,25,26]){
 let g=new T.Group()
 if(k===23){
 for(let side of [-1,1]){cyl(g,orange,side*1.1,.14,0,.31,3.35).rotation.x=pi/2;box(g,white,side*1.1,.48,0,.54,.19,2.64)}
 box(g,iron,0,.36,0,2.35,.16,.51)
 cyl(g,cyan,0,.68,0,.39,.52)
 for(let i=0;i<3;i++){let blade=group(g,0,-.81,0);blade.rotation.z=i*2.094;box(blade,orange,0,.48,0,.26,.96,.13)}
 }else if(k===24){
 cyl(g,dark,0,0,0,.93,.64);cyl(g,yellow,0,.38,0,.97,.36)
 cyl(g,white,0,1.04,0,.52,1.05,.53);cyl(g,cyan,0,1.67,0,.21,.32)
 }else if(k===25){
 for(let x of [-1,1])for(let z of [-1,1])cyl(g,orange,x,.86,z,.08,1.72)
 for(let i of [-1,1]){box(g,yellow,0,1.55,i,2.1,.14,.1);box(g,yellow,i,1.55,0,.1,.14,2.1)}
 }else{for(let j of [-1,0,1])cyl(g,0x975632,0,0,j*.21,.12,.91).rotation.z=pi/2}
 batch(g);templates.push(g)}
 for(let i=0;i<6;i++){
 let g=new T.Group(),accent=[orange,cyan,0x56dcb4,0x8fb9ff,0xc195f3,yellow][i]
 box(g,dark,0,.18,0,1.94,.36,1.83);box(g,white,0,.79,0,1.78,.92,1.61)
 box(g,iron,0,.82,.83,1.53,.54,.12);box(g,accent,0,.85,.91,1.22,.11,.08)
 cyl(g,accent,0,1.31,0,.77,.14)
 if(i===0)cyl(g,iron,0,1.93,0,.54,1.17,.74)
 if(i===1)for(let j of [-1,0,1])cyl(g,cyan,j*.39,1.87,0,.15,1.01)
 if(i===2)cyl(g,0x677999,0,1.99,0,.42,1.16)
 if(i===3)for(let j=0;j<4;j++)cyl(g,j%2?0x768ade:0x7acbe3,0,1.46+.14*j,0,.59,.08)
 if(i>=4){box(g,black,0,1.69,0,1.16,.51,1.16)
 for(let j=-2;j<=2;j++)box(g,yellow,j*.2,1.56,0,.086,.09,1.49)}
 batch(g);templates.push(g)}
 const models=new Map(),visible=new Set()
 function draw(id,k,x,y,z,angle,show=true){
 visible.add(id)
 let g=models.get(id)
 if(!g||g.k!==k){if(g)s.remove(g);g=templates[k].clone();g.k=k;s.add(g);models.set(id,g)}
 g.visible=show;g.position.set(x,y,z);g.rotation.y=angle;return g
 }
 const mineRay=new T.Raycaster(),aimPoint=new T.Vector2(),oreBox=new T.Box3(),outline=new T.Box3Helper(oreBox,0xffe472)
 outline.visible=false;s.add(outline)
 let hovered=null
 function mineTarget(clientX,clientY){
 if(!me||!awake||dialog)return null
 if(document.pointerLockElement||!Number.isFinite(clientX))aimPoint.set(0,0)
 else aimPoint.set(clientX/innerWidth*2-1,1-clientY/innerHeight*2)
 mineRay.setFromCamera(aimPoint,cam);mineRay.far=first?24:zoom*1.2+24
 let objects=[]
 for(let [a,nodes] of drops){
 let island=world.islands[a]
 if(!terrain.get(a).visible||Math.hypot(island.x-cameraPos.x,island.z-cameraPos.z)>island.radius+24)continue
 for(let node of nodes)if(node.visible)objects.push(node)}
 let hit=mineRay.intersectObjects(objects,true)[0]
 if(!hit)return null
 if(hit.distance>0){
 let blockers=[...terrain.values()].filter(g=>g.visible).map(g=>g.children[0])
 for(let [id,g] of models)if(id.startsWith('base')&&g.visible)blockers.push(g)
 mineRay.far=hit.distance-.05
 if(mineRay.intersectObjects(blockers,true).length)return null}
 let m=hit.object.parent
 return {m,...m.userData,range:cameraPos.distanceTo(m.getWorldPosition(v()))}
 }
 function clickMine(x,y,assign=false){
 let h=mineTarget(x,y)
 if(!h)return false
 if(h.range>(extra.kit.lens?20:12)+.15){toast('Move closer to gather');return true}
 send('gather',{island:h.island,node:h.node,...(assign?{assign:true}:{})});return true
 }
 let hints=false,snapshotAt=0,historyBuffer,lastBearing,locator=0,nextAction=0,awake=false,waitingLook=false,freeLook=false,prevPoint=null,ws,id,world,snap,me,first=true,dragging=null,yaw=.88,pitch=-.14,zoom=16,near,dialog='',nextInput=0,lastUI=0,cameraPos=new V(),last=0
 const actions=['Gather','Craft','Board','Throw','Eat','Orbit'],ops=['gather','research','vehicle','shoot','eat','orbit'],hot=['e','r','f',' ','n','o']
 function send(op,v={}){if(ws?.readyState===1)ws.send(JSON.stringify({op,...v}))}
 const head=document.querySelector('header'),nav=document.querySelector('nav')
 head.innerHTML='<h1>'+head.querySelector('h1').innerHTML+'</h1><button id="council">Tribe</button><button id="sc">Scenarios</button><button id="view">V · View</button><button id="wide">⛶</button>'
 const st=document.createElement('style')
 st.textContent=`body{overscroll-behavior:none}header button{width:auto;padding:0 14px;font:19px C}#wide{font-size:27px}#stock,#route,#cross{position:fixed;pointer-events:none}#stock{top:84px;right:24px;padding:10px 14px;background:#132226e8;border-radius:9px;font:16px/1.55 B;text-align:right}#route{transform:translate(-50%,-50%);font:19px C;text-shadow:0 2px 3px #123,0 0 5px #123}#cross{left:50%;top:50%;transform:translate(-50%,-50%);font-size:22px;text-shadow:0 1px 3px #123}nav button{height:60px;font:18px C;padding-bottom:8px;width:clamp(62px,8vw,115px)}nav button i{position:static;font-size:13px;color:#ffbf52}#info{bottom:83px;padding:6px 12px}#menu{z-index:7;width:min(550px,92vw)}#menu h2{margin-top:14px}#menu button{display:inline-flex;width:auto;margin:3px;font-size:17px}#menu input{font:16px B;width:130px;padding:7px;border-radius:5px}#menu p{margin:6px 0}#toast{z-index:9}canvas:focus{outline:none}#roster{max-height:25vh;overflow:auto} @media(max-width:760px){#stock{font-size:12px;top:55px;right:10px}header button{font-size:15px;padding:0 7px}#info{bottom:80px}#keys{display:none}}`
 document.head.append(st)
 document.body.insertAdjacentHTML('beforeend','<div id="stock"></div><div id="route"></div><div id="cross">+</div>')
 nav.innerHTML=''
 document.querySelector('aside').hidden=true; $('route').hidden=true
 for(let [i,a] of actions.entries()){
 let b=document.createElement('button')
 b.innerHTML='<i>'+(i===3?'SPACE':hot[i].toUpperCase())+'</i><span>'+a+'</span>';b.onclick=()=>{if(i===1)openPanel('craft');else send(ops[i]);focusGame()};nav.append(b)}
 $('keys').innerHTML='<kbd>WASD</kbd> Move <kbd>Drag / two fingers</kbd> Look <kbd>Tap</kbd> Gather <kbd>Tab</kbd> Tribe <kbd>H</kbd> Home <kbd>Esc</kbd> Menu'
 $('phase').textContent='ARCHIPELAGO';$('goal').textContent='Joining islands…';$('desc').textContent='';$('info').textContent='Connecting to the world'
 canvas.tabIndex=0
 function focusGame(){if(!dialog)canvas.focus({preventScroll:true})}
 document.body.insertAdjacentHTML('beforeend','<section id="wake"><span>DAY ONE　 /　 THE ARCHIPELAGO</span><h2>Cast ashore</h2><button id="rise">Wake up　 ↵</button></section>')
 document.body.classList.add('sleeping')
 st.textContent+=`
 body:after{content:"";position:fixed;inset:0;pointer-events:none;box-shadow:inset 0 0 105px #4828042e}
 body.sleeping header,body.sleeping aside,body.sleeping footer,body.sleeping #stock,body.sleeping #cross,body.sleeping #route{display:none}
 #wake{position:fixed;bottom:10vh;left:7vw;text-shadow:0 3px 12px #3e21199c;z-index:3}
 #wake span{font:18px C;letter-spacing:3px}#wake h2{font:clamp(54px,6vw,99px) C;letter-spacing:-.024em;line-height:1;margin:7px 0 24px}
 #wake button{padding:12px 26px;color:#302921;background:#ffcc6b;font:23px C}
 body.sleeping:after{background:linear-gradient(0deg,#2c1a18aa,transparent 47%)}
 header h1{font-size:23px}header h1 svg{width:35px}
 aside{top:75px;background:linear-gradient(90deg,#122725b8,#12272565);box-shadow:none;border:0;border-left:3px solid #f6bd59;padding:12px 15px;border-radius:2px}
 #stock{top:75px;font:17px C;background:#122620b0}nav{background:#102421ab}nav button{height:50px;font:16px C;background:transparent}
 #route{background:#162725a1;font:16px C;padding:4px 10px;border-radius:5px}
 #info{bottom:116px;font:18px C;background:#102421e8;color:#ffe29a}
 `
 function grab(){
 if(document.pointerLockElement||!awake||dialog)return
 freeLook=true;prevPoint=null
 try{let lock=canvas.requestPointerLock?.();lock?.catch(()=>{freeLook=true})}catch{freeLook=true}
 }
 function wake(lock=true){
 if(awake)return
 awake=true;document.body.classList.remove('sleeping');$('wake').hidden=true;focusGame();send('wake');if(lock)grab()
 }
 $('rise').onclick=()=>wake()
 let buildButton=document.createElement('button');buildButton.textContent='B · Build';buildButton.onclick=()=>openPanel('build');head.insertBefore(buildButton,$('council'))
 document.onpointerlockchange=()=>{prevPoint=null;freeLook=false;dragging=null;if(document.pointerLockElement)focusGame()}
 document.onpointerlockerror=()=>{freeLook=true}
 document.addEventListener('mousemove',e=>{if(document.pointerLockElement===canvas&&!dialog&&awake)look(e.movementX,e.movementY)})
 $('keys').innerHTML='<kbd>WASD</kbd> Move <kbd>Mouse / trackpad</kbd> Look <kbd>Esc</kbd> Cursor <kbd>E</kbd> Gather <kbd>B</kbd> Build <kbd>M</kbd> Scenarios'
 
 function release(){keys.clear();dragging=null;send('move',{keys:'',yaw})}
 let extra={kit:{},speed:0,energy:100,water:0,rations:0,shield:0},tab='Fieldcraft'
 const workButton=document.createElement('button')
 workButton.textContent='Tools';workButton.title='Expedition tools · X';workButton.onclick=()=>openPanel('tools');head.insertBefore(workButton,$('council'))
 document.body.insertAdjacentHTML('beforeend','<div id="readout"></div><canvas hidden width="240" height="240" id="mapPane"></canvas>')
 st.textContent+='#mapPane{position:fixed;bottom:30px;left:24px;max-width:25vw;border-radius:50%;border:2px solid #e9f8ff7a;pointer-events:auto;z-index:4}#mapPane[hidden]{display:none}#readout:empty{display:none}#readout{position:fixed;right:24px;top:126px;background:#102421d9;padding:9px 13px;border-radius:8px;color:white;text-shadow:0 1px 3px #123;font:17px/1.45 C;white-space:pre-line;text-align:right;pointer-events:none}.tasks{display:grid;grid-template-columns:1fr 1fr;gap:7px}.tasks button{display:block!important;text-align:left;font-size:19px!important;margin:0!important;padding:10px!important}.tasks small{display:block;font:14px/1.28 B;color:#d1ddd9;margin-top:3px}.tasks em{font:13px B;color:#ffc264}#summary{font:14px/1.35 B;color:#ffdb9a}#menu button.on{border-color:#ffbb47;color:#ffbb47}#menu{width:min(700px,94vw)}@media(max-width:850px){header h1{font-size:0;gap:0}header button{font-size:14px;padding:0 6px}.tasks{grid-template-columns:1fr}}'
 function reportTools(){
 if(!snap)return
 let c=snap.crew,m=c.mill,g=c.gov,e=extra
 if($('chain')){
 let lines=['White rocks give quartz. Dark rocks give coal. Each batch uses shared power.']
 world.stages.forEach(([name,input,n,out,qty,power,lesson,extra],i)=>{
 let units=c.built.filter(b=>b.k===27+i)
 let state=units.some(b=>!b.off&&b.busy)?'running':!units.length?'unbuilt':units.every(b=>b.off)?'paused':'waiting for '+(units.find(b=>!b.off)?.wait||'next cycle')
 lines.push((i+1)+'  '+name+'  ·  '+c.parts[input]+' '+input+' → '+c.parts[out]+' '+out+'  ·  '+state)})
 $('chain').textContent=lines.join('\n')}
 if($('summary')){
 let leader=snap.members.find(a=>a[0]===g.deputy)
 let items=world.resources.map((r,i)=>r+' '+c.stock[i]).join(' · ')
 let vote=g.ballot?' · Vote '+['balanced','farm','industry'][g.ballot.votes[id]??9]:''
 let govt='Trust '+c.trust+' · Deputy '+(leader?.[1]||'none')+' · Partner '+(snap.ranking[e.partner]?.[0]||'choose')+' · Reputation '+(g.rep[e.partner]||0)+vote
 $('summary').textContent=items+' · meals '+c.food+' · water '+e.water+' · rations '+e.rations+' · shield '+e.shield+' · energy '+e.energy+'\nPower '+m.power+'/'+m.capacity+' · generation '+m.generation+' · draw '+m.used+' · coal '+m.coal+' · charcoal '+m.fuel+' · steel '+m.steel+' · circuits '+m.boards+' · planks '+m.planks+' · scrap '+m.scrap+' · compost '+m.compost+'\n'+govt
 for(let button of $('menu').querySelectorAll('[data-task]')){
 let k=button.dataset.task
 button.classList.toggle('on',!!e.kit[k]||g[k]===true||k==='workday'&&g.long||k==='market'&&g.market===e.partner||k==='embargo'&&g.embargo[e.partner])}}
 let k=e.kit,pos={x:me[3],z:me[5]},angle=r=>Math.round((r*180/Math.PI%360+360)%360)+'°'
 let lines=[]
 if(me[7]===1||me[7]===2){
 lines.push((k.anchor?'Anchored':k.autopilot?'Autopilot':'Helm')+' · '+e.speed+' m/s · '+angle(me[13]))
 lines.push('T chart · P autopilot · J '+(k.anchor?'weigh':'drop')+' anchor')
 }
 if(c.built.some(b=>b.lifted===id))lines.push('Carrying a machine · U to place')
 if(c.sites.length)lines.push('Crew · '+c.sites.length+' projects · '+Math.round(c.sites[0].progress*100)+'%')
 if(c.harvests.length)lines.push('Crew · '+c.harvests.length+' gathering orders')
 if(k.compass)lines.push('Looking '+angle(yaw))
 if(k.meter)lines.push(e.speed+' m/s · '+Math.round(me[4])+' m altitude · '+Math.round(pos.x)+', '+Math.round(pos.z))
 if((k.weather||me[7]===1||me[7]===2)&&e.flow){
 let {wx,wz,cx,cz,wave}=e.flow
 lines.push('Wind '+angle(Math.atan2(wx,-wz))+' '+Math.hypot(wx,wz).toFixed(1)+' m/s · '+(k.sail?'Sail up':'Sail down'))
 lines.push('Current '+angle(Math.atan2(cx,-cz))+' '+Math.hypot(cx,cz).toFixed(1)+' m/s · Wave power '+wave)}
 if(k.sonar)lines.push('Depth '+e.depth+' m')
 function point(label,x,z){lines.push(label+' · '+Math.round(Math.hypot(x-pos.x,z-pos.z))+' m · '+angle(Math.atan2(x-pos.x,pos.z-z)))}
 if(e.pin)point(world.resources[e.pin.tier]||'Waypoint',e.pin.x,e.pin.z)
 if(c.flare?.until>snap.t)point('Flare',c.flare.x,c.flare.z)
 if(k.threats&&snap.mobs.length){
 let d=q=>Math.hypot(q[1]-pos.x,q[2]-pos.z),q=snap.mobs.reduce((a,b)=>d(a)<d(b)?a:b)
 point('Threat',q[1],q[2])}
 if(e.energy<97)lines.push('Stamina '+e.energy)
 $('readout').textContent=lines.join('\n')
 let chart=$('mapPane');chart.hidden=!k.chart
 if(k.chart){
 let pen=chart.getContext('2d');pen.fillStyle='#10313b';pen.fillRect(0,0,240,240)
 function circle(q,size,col){pen.fillStyle=col;pen.beginPath();pen.arc(120+q.x*.15,120+q.z*.15,size,0,Math.PI*2);pen.fill()}
 for(let i=-8;i<=8;i++){
 let x=120+i*84*.15,d=i%2?1:-1
 pen.strokeStyle=d===1?'#89d7ef65':'#ffdc8c88'
 for(let y=16;y<238;y+=32){
 pen.beginPath();pen.moveTo(x,y-d*11);pen.lineTo(x,y+d*8);pen.lineTo(x-2,y+d*4);pen.stroke()}}
 if(e.course?.length&&k.autopilot){
 pen.strokeStyle='#ffcf57';pen.lineWidth=1.5;pen.beginPath()
 pen.moveTo(120+pos.x*.15,120+pos.z*.15)
 for(let q of e.course)pen.lineTo(120+q.x*.15,120+q.z*.15)
 pen.stroke()}
 for(let r of snap.ships)circle(r,2,'#f8af57')
 for(let a of world.islands)circle(a,a.radius*.15,['#b7cb70','#94aebb','#ec9751','#9985c4','#7cece7'][a.tier])
 if(e.pin)circle(e.pin,5,'#fbbc35')
 for(let p of snap.people)circle({x:p[3],z:p[5]},2,'#6de7ac')
 for(let b of snap.parked)if(b.crew===me[2])circle(b,2,'#fbd19c')
 circle(pos,3,'#fff')
 }
 }
 const chartCanvas=$('mapPane')
 chartCanvas.style.cursor='crosshair'
 chartCanvas.title='Click an island to mark it. P starts navigation.'
 chartCanvas.onclick=event=>{
 if(!world||!me||dialog)return
 const box=chartCanvas.getBoundingClientRect()
 const x=((event.clientX-box.left)*240/box.width-120)/.15
 const z=((event.clientY-box.top)*240/box.height-120)/.15
 const distance=a=>Math.hypot(a.x-x,a.z-z)
 const a=world.islands.reduce((a,b)=>distance(a)<distance(b)?a:b)
 if(distance(a)<=a.radius+24)send('destination',{n:a.id})
 else toast('Click a colored island to mark it')
 focusGame()
 }
 let delegate=false
 function laborControls(btn,line,panel){
 let c=snap.crew
 if(!c.jobs.reduce((n,k)=>n+k,0)&&!c.robots){
 btn('Wake a helper · bring food',()=>{send('helper');openPanel('')})
 line('Q catches fish at the shore. Workers need meals to work.');return}
 btn(delegate?'Crew assigned · switch to hand building':'Assign construction to crew',()=>{delegate=!delegate;openPanel(panel)})
 line((delegate?'Workers build here using shared supplies.':'Switch to crew to assign construction.')+' • '+c.sites.length+' queued · '+c.completed+' finished')
 line('Shift-click a resource for a worker to collect. '+c.harvests.length+' pending.')
 }
 function toolMenu(btn,line,el){
 line('Expedition','h2');laborControls(btn,line,'tools')
 let info=document.createElement('div');info.id='summary';info.style.whiteSpace='pre-line';el.append(info)
 for(let name of new Set(world.actions.map(a=>a.page))){
 let b=document.createElement('button');b.textContent=name;b.classList.toggle('on',tab===name)
 b.onclick=()=>{tab=name;openPanel('tools');el.scrollTop=0};el.append(b)}
 if(tab==='Chip factory'){
 line('Super hands · instant batches','h2')
 line('In our world each step works on the first try. In real life pure silicon and tiny circuits take special tools and many steps.')
 for(let [i,[name,input,n,out,qty,,lesson,extra]] of world.stages.entries()){
 btn(n+' '+input+(extra?' + '+extra:'')+' → '+qty+' '+out,()=>send('refine',{n:i}))}
 let chain=document.createElement('div');chain.id='chain';chain.style.cssText='white-space:pre-line;font:16px/1.5 B;margin:10px 0';el.append(chain)}
 let grid=document.createElement('div');grid.className='tasks';el.append(grid)
 for(let action of world.actions.filter(a=>a.page===tab)){
 let b=document.createElement('button');b.dataset.task=action.id;b.textContent=action.title
 let tip=document.createElement('small');tip.textContent=action.tip;b.append(tip)
 let cost=document.createElement('em');cost.textContent=action.cost.map((v,i)=>v?v+' '+(world.resources[i]||'food'):'').filter(Boolean).join(' · ')
 b.append(cost);b.onclick=()=>{send('action',{action:action.id,delegate});if(['Structures','Marine power','Chip factory'].includes(action.page)||['dash','volley','lash','decimate','autopilot','rest','parachute','smoke','lure','wards','embassy','reflect','rally'].includes(action.id))openPanel('')}
 grid.append(b)}
 reportTools()
 }

 function openPanel(which){
 release();if(which)document.exitPointerLock?.();freeLook=false;dialog=which;let el=$('menu');el.hidden=!which
 if(!which){focusGame();return}
 el.innerHTML='<b>RIDGEWORKS  /  '+which.toUpperCase()+'</b>'
 function btn(name,fn){let b=document.createElement('button');b.textContent=name;b.onclick=fn;el.append(b)}
 function line(text,type='p'){let p=document.createElement(type);p.textContent=text;el.append(p)}
 btn('Return · Esc',()=>openPanel(''))
 if(['tools','build'].includes(which)&&!snap)return line('Waiting for the server…')
 if(which==='tools'){toolMenu(btn,line,el);return}
 if(which==='craft'){
 line('Craft','h2')
 if(!world||!snap)return line('Waiting for your tribe…')
 let c=snap.crew;laborControls(btn,line,'craft')
 line(world.resources.map((n,i)=>n+' '+c.stock[i]).join(' · '))
 btn('Forge steel · 1 iron + 1 coal',()=>send('refine',{n:6}))
 btn('Make chips by hand',()=>{tab='Chip factory';openPanel('tools')})
 for(let [i,n] of ['Axe','Fishing net','Spear'].entries())if(!c.tools.includes(i))btn(n+' · 2 wood',()=>{send('tool',{n:i});openPanel('')})
 for(let [i,n] of world.tech.entries()){
 if(!i)continue
 if(c.known.includes(i)){
 if(![1,2,4].includes(i))continue
 const free=snap.parked.filter(b=>b.crew===c.id&&b.type===i)
 if(free.length)btn('Find '+n+' · '+free.length+' parked',()=>{locator=i;openPanel('')})
 }
 const missing=world.prereq[i-1].filter(t=>!c.known.includes(t));if(missing.length){line(n+' needs '+missing.map(t=>world.tech[t]).join(' and '));continue}
 line(world.recipes[i-1].map((v,j)=>v+' '+world.resources[j]).join(' · ')+(i>=4?' · '+(i===4?2:4)+' steel':''))
 if(c.sites.some(b=>b.tech===i))line('Crew crafting '+n)
 else btn((delegate?'Assign ':'Build ')+n,()=>{send('research',{n:i,delegate});openPanel('')})}
 btn('Construction',()=>openPanel('build'));return}
 if(which==='build'){
 line('Construction','h2');laborControls(btn,line,'build')
 line('Choose a structure to build in front of you. Gather wood from driftwood piles.')
 for(let [i,title] of ['Campfire · 3 wood','Shelter · 6 wood','Pier · 4 wood','Garden · 5 wood','Bench · 8 wood'].entries())btn(title,()=>{send('place',{n:i,delegate});openPanel('')})
 btn('Rock to CPU',()=>{tab='Chip factory';openPanel('tools')})
 btn('Lift or place a machine · U',()=>{send('lift');openPanel('')})
 btn('Machines and marine generators',()=>{tab='Marine power';openPanel('tools')})
 let c=snap.crew
 if(c.known.includes(1)){
 line('Sailing routes','h2')
 line('Build on an ore island to claim it. Each cargo boat costs six wood and delivers up to eight ore per trip.')
 btn(extra.kit.sail?'Lower sail':'Raise sail',()=>{send('action',{action:'sail'});openPanel('')})
 for(let a of world.islands.filter(a=>c.owned.includes(a.id)&&!c.routes.some(r=>r.target===a.id))){
 btn('Send sailboat · '+world.resources[a.tier]+' #'+a.id,()=>{send('charter',{n:a.id});openPanel('')})}
 for(let [i,r] of c.routes.entries()){
 btn((r.off?'Resume':'Pause')+' #'+r.target+' · '+r.load+' aboard · '+r.deliveries+' delivered trips',()=>{send('route',{n:i});openPanel('')})}}
 btn('Fish · Q',()=>{send('fish');openPanel('')});btn('Forage for food',()=>{send('forage');openPanel('')});return}
 if(which==='scenarios'){
 btn(hints?'Hide hints':'Show hints',()=>{hints=!hints;openPanel('')});line('Choose a scenario','h2')
 for(let a of scenarios){btn(a.name,()=>goScenario(a.id));line(a.desc)}
 return}
 if(!snap)return
 let c=snap.crew,l=c.leader===id
 line(c.name+' · '+snap.members.length+' members','h2')
 let input=document.createElement('input');input.value=me[1];input.maxLength=18;el.append(input)
 btn('Set name',()=>{send('name',{name:input.value});openPanel('')})
 line('Vote for a leader. A majority changes leadership immediately. Low trust can trigger a revolt.')
 let roster=document.createElement('div');roster.id='roster';el.append(roster)
 for(let [n,name,work] of snap.members){
 let b=document.createElement('button');b.textContent=(n===c.leader?'★ ':'')+name+' · '+work+' work · '+Object.values(c.votes).filter(x=>x===n).length+' votes';b.onclick=()=>{send('vote',{n});openPanel('')};roster.append(b)}
 line('Labor · '+c.trust+'% trust','h2')
 let roles=['Miners','Farmers','Builders','Guards']
 line(roles.map((n,i)=>n+' '+c.jobs[i]).join(' · ')+' · Robots '+c.robots)
 line('Miners, builders and robots gather timber and construct queued projects. Farmers supply meals. Guards reduce damage.')
 if(l||c.gov.deputy===id){
 function action(label,op,n,from){btn(label,()=>{send(op,{n,from});setTimeout(()=>{if(dialog==='tribe')openPanel('tribe')},220)})}
 action('Hire · 4 meals','hire');if(l)action('Robot · 3 iron + 2 copper','bot')
 for(let i=0;i<4;i++)if(c.jobs[i])action(roles[i]+' → '+roles[(i+1)%4],'job',(i+1)%4,i)
 if(l)line('Tribal policy')
 if(l)for(let [i,name] of ['Balanced','Farm subsidy','Extraction'].entries())action((c.policy===i?'✓ ':'')+name,'policy',i)
 }
 line('Island council','h2')
 for(let [i,[name,score,leader,tech,trust]] of snap.ranking.entries()){
 line(name+' · '+world.tech[tech]+' · '+score+' influence · '+trust+'% trust')
 if(i!==c.id){btn('Join',()=>{send('join',{n:i});openPanel('')})
 if(l){let allied=c.treaties.includes(i)
 btn(allied?'End treaty':c.offers.includes(i)?'Accept treaty':'Offer treaty',()=>{send('treaty',{n:i});openPanel('')})
 if(allied)btn('Trade 3 wood for 2 ore',()=>{send('trade',{n:i});openPanel('')})}}
 }
 }
 $('council').onclick=()=>openPanel('tribe');$('sc').onclick=()=>openPanel('scenarios')
 $('wide').onclick=fullScreen
 function switchCam(){first=!first;$('cross').hidden=!first;focusGame()}
 $('view').onclick=switchCam
 function look(x,y){yaw+=x*.0055;pitch=clamp(pitch-y*.0055,-1.47,1.47)}
 canvas.onpointerdown=e=>{if(dialog)return;if(!awake){wake();return}
 focusGame();if(!document.pointerLockElement){canvas.setPointerCapture(e.pointerId)}
 dragging={x:e.clientX,y:e.clientY,b:e.button,assign:e.shiftKey}}
 canvas.onpointermove=e=>{
 if(document.pointerLockElement||dialog||!awake)return
 if(!dragging){if(freeLook&&prevPoint)look(e.clientX-prevPoint.x,e.clientY-prevPoint.y);prevPoint={x:e.clientX,y:e.clientY};return}
 let dx=e.clientX-dragging.x,dy=e.clientY-dragging.y
 if(!dragging.moved&&Math.hypot(dx,dy)<3)return
 dragging.moved=true;look(dx,dy);dragging.x=e.clientX;dragging.y=e.clientY}
 canvas.onpointerup=()=>{if(dragging&&!dragging.moved){if(dragging.b===2)send('shoot')
 else if(!clickMine(dragging.x,dragging.y,dragging.assign)&&!document.pointerLockElement)grab()}dragging=null}
 canvas.onpointerleave=null;canvas.onpointercancel=release;canvas.ondblclick=null
 canvas.addEventListener('wheel',e=>{if(dialog)return;e.preventDefault();let factor=e.deltaMode===1?12:1
 if(e.ctrlKey||!first&&!e.deltaX)zoom=clamp(zoom*Math.exp(e.deltaY*.005*factor),5,64)
 else look(e.deltaX*factor,e.deltaY*factor)},{passive:false});canvas.onwheel=null
 onblur=()=>{release();freeLook=false;prevPoint=null};onfocus=focusGame
 onkeydown=e=>{
 let k=e.key.toLowerCase()
 if(e.target instanceof HTMLInputElement&&k!=='escape')return
 if(!awake&&!dialog&&!e.ctrlKey&&!e.altKey){wake();if(k==='enter'||k===' '){e.preventDefault();return}}
 if(k==='escape'&&freeLook){freeLook=false;return}
 if(k==='tab'||k===' ')e.preventDefault()
 if(e.repeat)return
 if(k==='escape'||k==='tab'){openPanel(dialog?'':k==='tab'?'tribe':'scenarios');return}
 if(dialog)return
 if(k==='v')switchCam()
 if(k==='x'){openPanel('tools');return}
 if(k==='b'){openPanel('build');return}
 if(k==='r'){openPanel('craft');return}
 if(k==='t'){
 if(!extra.kit.chart){freeLook=false;document.exitPointerLock?.();toast('Click an island on the chart · P to navigate')}
 send('action',{action:'chart'});return}
 if(k==='p'){send('action',{action:'autopilot'});return}
 if(k==='j'){send('action',{action:'anchor'});return}
 if(k==='q')send('fish')
 if(k==='l')grab();if(k==='i'){hints=!hints;toast(hints?'Hints on':'Hints off')}
 if(k==='h')send('home')
 if(k==='u'){send('lift');return}
 if(k==='m')openPanel('scenarios')
 if(k==='g')fullScreen()
 if(hot.includes(k)&&k!=='e')send(ops[hot.indexOf(k)])
 keys.add(k)}
 onkeyup=e=>keys.delete(e.key.toLowerCase())
 function conn(){
 ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/mp')
 ws.binaryType='arraybuffer'
 ws.onmessage=e=>{
 let d=typeof e.data==='string'?JSON.parse(e.data):unpackMotion(e.data,snap)
 if(d.islands){world=d;id=d.id;historyBuffer=motionBuffer(d.motionHz||10);if(d.personal){wake(false);yaw=1.8;pitch=-.42;$('phase').textContent='PRIVATE · MIDGAME';} if(awake)send('wake');let group=sessionStorage.getItem('crew');if(group&&!world.personal)send('join',{n:+group});return}
 if(d.private){extra=d.private;return}
 if(d.notice)return toast(d.notice)
 if(d.launch){goScenario('launch');return}
 const before=me?.[7];snap=d;snapshotAt=performance.now();me=d.people.find(p=>p[0]===id);if(!me)return
 if(me[7]&&!before){yaw=me[13];lastBearing=yaw;pitch=-.14;locator=0}
 historyBuffer.push(d,snapshotAt);if(sessionStorage.getItem('crew')!==String(me[2]))sessionStorage.setItem('crew',me[2]);if(d.local!==world.lastLocal)for(let [i,n,c,empty] of d.local){world.islands[i].empty=empty;world.islands[i].ore=n;world.islands[i].owner=c}
 world.lastLocal=d.local
 }
 ws.onclose=()=>{release();$('goal').textContent='Reconnecting…';snap=null;setTimeout(conn,2000)}
 }
 function bounds(){resize();cam.aspect=innerWidth/innerHeight;cam.updateProjectionMatrix()}
 onresize=bounds;bounds();focusGame();conn()
 function drawFrame(now){
 requestAnimationFrame(drawFrame)
 if(!snap||!me||document.hidden)return
 let dt=Math.min(.1,(now-last)/1000);last=now
 if(!dialog){
 let dx=+keys.has('arrowright')-keys.has('arrowleft'),dy=+keys.has('arrowdown')-keys.has('arrowup')
 if(dx||dy)look(dx*dt*390,dy*dt*275)}
 if(now>nextInput){
 nextInput=Math.max(nextInput+1000/30,now)
 send('move',{yaw,keys:[...keys].filter(k=>['a','w','s','d','c'].includes(k)).join('')+(keys.has('shift')?'u':'')})
 }
 if(now>nextAction){nextAction=now+90
 if(keys.has('e')&&!clickMine())send('gather');if(keys.has(' '))send('shoot')}
 const sample=historyBuffer.sample(now),people=snap.people.map(sample)
 const rider=sample(me)
 let [,,crew,x,y,z,,mode,hp,hunger]=rider,c=snap.crew
 if(mode){
 const angle=rider[13]-lastBearing
 yaw+=Math.atan2(X(angle),Z(angle));lastBearing=rider[13]
 }
 cameraPos.set(x,y,z)
 let f=v(X(yaw)*Z(pitch),X(pitch),-Z(yaw)*Z(pitch))
 let anchor=cameraPos.clone().add(v(0,!awake?.69:mode?2.12:1.59,0))
 if(first&&mode===2)anchor.add(v(-.62*X(rider[13]),-.21,.62*Z(rider[13])))
 if(first){cam.position.copy(anchor);cam.lookAt(anchor.clone().add(f))}
 else{cam.position.copy(anchor).add(v(-X(yaw)*zoom*.65,zoom*.82,Z(yaw)*zoom*.65));cam.lookAt(anchor)}
 cam.fov=extra.kit.scope?29:68;cam.updateMatrixWorld();cam.updateProjectionMatrix()
 heavens.position.copy(cam.position);clouds.position.copy(cam.position);clouds.rotation.y=snap.t*.001
 sun.position.copy(cameraPos).add(v(9,14,-24));sun.target.position.copy(cameraPos)
 const tide=snap.t+Math.min(.1,(now-snapshotAt)/1000)-2/world.motionHz
 sea.position.set(Math.round(x),0,Math.round(z));drawWind(tide,x,z)
 skyDome.position.copy(cam.position);water.uniforms.clock.value=tide
 let dist=a=>Math.hypot(a.x-x,a.z-z)
 near=world.islands.reduce((a,b)=>dist(a)-a.radius<dist(b)-b.radius?a:b)
 water.uniforms.isle.value.set(near.x,near.z,near.radius,near.id)
 for(let a of world.islands){
 if(dist(a)<215&&!terrain.has(a.id))terrain.set(a.id,island(a))
 if(terrain.has(a.id)&&dist(a)>285){
 let old=terrain.get(a.id);s.remove(old)
 old.traverse(m=>{if(m.geometry&&m.geometry!==treeModel.children[0].geometry)m.geometry.dispose()})
 terrain.delete(a.id);drops.delete(a.id)}
 if(terrain.has(a.id)){terrain.get(a.id).visible=dist(a)<215;drops.get(a.id).forEach((g,i)=>g.visible=(i>=18||a.ore>0)&&!(a.empty[i]>snap.t))}}
 visible.clear()
 let closest=null,marked=null
 for(const b of snap.parked){
 if(dist(b)<215){
 const y=b.type===4?b.y:Math.max(b.y-.12,b.y+.1*X(b.x*.36+tide*1.4)+.07*Z(b.z*.64+tide))
 draw('hull'+b.crew+'-'+b.id,Math.min(3,b.type),b.x,y,b.z,-b.r)}
 if(b.crew!==crew)continue
 if(Math.abs(b.y-y)<=2.2&&(!closest||dist(b)<dist(closest)))closest=b
 if(b.type===locator&&(!marked||dist(b)<dist(marked)))marked=b
 }
 for(let [n,name,team,px,py,pz,theta,k,hp,hn,asleep,hullPitch,hullRoll,heading] of people){
 let g=draw('p'+n,k,px,py,pz,-theta,n!==id||!first||k>0);if(!k){g.rotation.z=asleep?0:1.54;g.position.y+=asleep?0:.22}
 if(k===1&&n===id&&first)g.visible=false
 if(k){g.rotation.order='YXZ';g.rotation.set(hullPitch,-heading,hullRoll,'YXZ')}
 }
 for(let [n,mx,mz] of snap.mobs){let a=world.islands[n];draw('m'+n,4,mx,Math.hypot(a.x-mx,a.z-mz)<a.radius?1.6:.18,mz,Math.atan2(x-mx,z-mz))}
 for(let [i,w] of snap.workers.entries()){
 let h=w.y+.055*Math.abs(X(snap.t*9))
 if(w.boat)draw('ferry'+i,1,w.x,.28,w.z,-w.r)
 draw('w'+i,w.bot?5:0,w.x,h,w.z,-w.r)
 if(w.load)draw('log'+i,32,w.x,h+1.1,w.z,-w.r)}
 for(let [i,b] of snap.sites.entries())draw('site'+i,31,b.x,b.y,b.z,-b.r).scale.y=.32+b.progress
 for(let [i,r] of snap.ships.entries()){
 draw('ship'+i,1,r.x,.29+.12*X(snap.t*1.4+r.x*.36),r.z,-r.r)
 if(r.load)draw('cargo'+i,32,r.x,.71,r.z,-r.r).scale.setScalar(1.8)}
 for(let i=0;i<Math.min(24,c.jobs[1]+c.jobs[3]);i++){
 let a=world.islands[c.id],farm=c.built.find(b=>b.k===3)||a,guard=i>=c.jobs[1],q=i*2.4+snap.t*(guard?.19:.38),xx=(guard?a:farm).x+X(q)*(guard?18:2),zz=(guard?a:farm).z+Z(q)*(guard?18:2)
 if(dist(a)<120)draw('post'+i,0,xx,beachHeight(a,xx,zz),zz,-q)}
 let beach=world.islands[crew]
 for(let j=0;j<3;j++){
 let xx=beach.x+3+j*2.2,zz=beach.z-beach.radius+6.45+j*.22
 if(dist(beach)<90){
 if(j<c.jobs.reduce((a,b)=>a+b,0))continue;let sl=draw('s'+j,0,xx,beachHeight(beach,xx,zz)+.22,zz,.38+j*.51)
 sl.rotation.z=1.59;sl.rotation.x=.08*X(now*.0015+j)}}
 for(let [i,b] of snap.built.entries()){
 let carrier=b.lifted&&people.find(p=>p[0]===b.lifted)
 if(carrier)draw('base'+i,b.k+6,carrier[3],carrier[4]+2.24,carrier[5],-carrier[6])
 else if(!b.lifted)draw('base'+i,b.k+6,b.x,b.y+(b.k===24?.16*X(snap.t*1.4+b.x*.36):0),b.z,-b.r)}
 
 for(let [i,p] of snap.shots.entries()){
 let id='b'+i,g=models.get(id);if(!g){g=mesh(s,rock,yellow,0,0,0,.24,.24,.24);models.set(id,g)}
 visible.add(id);g.visible=true;g.position.set(...p)}
 for(let [i,g] of models)if(!visible.has(i))g.visible=false
 if(now>lastUI){
 hovered=mineTarget(prevPoint?.x,prevPoint?.y)
 outline.visible=!!hovered
 if(hovered)oreBox.setFromObject(hovered.m).expandByScalar(.045)
 canvas.style.cursor=hovered?'pointer':'default'
 lastUI=now+120;reportTools()
 let cost=world.recipes[c.tech],need=cost?cost.map((n,i)=>Math.max(0,n-c.stock[i])):[],i=need.findIndex(n=>n>0)
 let dest=world.islands.filter(a=>a.tier===i&&a.ore>0&&(a.owner<0||a.owner===crew||c.treaties.includes(a.owner))).sort((a,b)=>dist(a)-dist(b))[0]
 document.querySelector('aside').hidden=!hints
 $('phase').textContent=c.name.toUpperCase()
 $('goal').textContent=world.tech[c.tech+1]||'Orbital travel'
 $('desc').textContent='E gathers nearby resources. Q fishes at the water. B builds and R crafts. I hides hints.'
 if(c.tech===3||c.tech===4){
 let steel=(c.tech===3?2:4)-c.mill.steel
 if(steel>0)$('desc').textContent='Smelt '+steel+' more steel. Mine dark coal rocks and iron. Forge in R, or automate with a blast furnace.'}
 $('progress').innerHTML='<span>Health '+Math.round(hp)+'</span><span>Hunger '+Math.round(hunger)+'%</span>';$('bar').style.width=hp+'%'
 $('stock').innerHTML=world.resources.map((n,j)=>c.stock[j]?n+' '+c.stock[j]:'').filter(Boolean).concat(['Coal '+c.mill.coal,'Steel '+c.mill.steel,'Meals '+c.food,'HP '+Math.round(hp)]).join('　')
 $('info').textContent=mode===3?'Plane · W + Shift climb · C descend':mode?'F · Disembark':'Q · Fish　　 B · Build　　 I · Hints'
 
if(hovered)$('info').textContent=hovered.range>(extra.kit.lens?20:12)?'Approach · '+Math.round(hovered.range)+' m':'Click · Gather '+(hovered.resource||world.resources[world.islands[hovered.island].tier])
 const ready=!mode&&closest&&dist(closest)<=world.reach
 nav.children[2].querySelector('span').textContent=mode?'Exit':ready?world.tech[closest.type]:'Board'
 if(ready)$('info').textContent='F · Board '+world.tech[closest.type]+'  ·  '+dist(closest).toFixed(1)+' m'
 if(mode&&extra.kit.anchor&&mode!==3)$('info').textContent='Anchored · J to sail · F to step out'
 else if(mode&&extra.kit.autopilot)$('info').textContent='Autopilot · P to take the helm'
 else if(mode)$('info').textContent=(mode===3?'Plane · W + Shift climb · C descend':world.tech[mode]+' · W throttle · A/D steer')+' · V view · F exit'
 let route=$('route');route.hidden=!hints||!dest
 if(dest&&dest.id===near.id){let q=Array.from({length:18},(_,j)=>j).filter(j=>!(near.empty[j]>snap.t)).map(j=>gatherAt(near,j)).sort((a,b)=>dist(a)-dist(b))[0];if(q)dest={...q,radius:-.3}}
 for(let [j,btn] of [...nav.children].entries())btn.style.display=[true,true,c.known.some(x=>[1,2,4].includes(x)),true,c.food>0,c.tech===5][j]?'flex':'none'
 if(marked){
 route.hidden=false
 const a=Math.atan2(marked.x-x,z-marked.z)-yaw
 route.style.left=clamp(50+X(a)*42,14,86)+'%';route.style.top='38%'
 route.textContent=(Z(a)<0?'↶ ':'◆ ')+world.tech[marked.type]+' · '+Math.ceil(dist(marked))+' m'
 }else if(dest&&hints){
 let a=Math.atan2(dest.x-x,z-dest.z)-yaw,d=dist(dest)
 route.style.left=clamp(50+X(a)*42,14,86)+'%';route.style.top=first?'34%':clamp(50-Z(a)*28,25,73)+'%'
 route.textContent=d<dest.radius+4?'◆ '+world.resources[i]+' · E':(Z(a)<0?'↶ ':'◆ ')+world.resources[i]+' · '+Math.round(d)+' m'}
 }
 renderer.render(s,cam)
 }
 requestAnimationFrame(drawFrame)
 if(scenario==='sea-test'){
 let report=document.createElement('output');report.id='report';report.style.cssText='position:fixed;top:32%;left:25%;padding:22px;background:#142726;color:#ffd253;font:21px C';document.body.append(report)
 let checks=setInterval(()=>{
 if(!me)return
 clearInterval(checks)
 wake(false);let old=yaw
 canvas.dispatchEvent(new WheelEvent('wheel',{deltaX:30,deltaY:12,cancelable:true}))
 let ok=yaw!==old;old=yaw;keys.add('w')
 for(let [type,x] of [['pointerdown',20],['pointermove',200],['pointerup',200]]){if(type==='pointerdown'){dragging={x:20,y:0,b:0};continue}canvas.dispatchEvent(new PointerEvent(type,{clientX:x,clientY:0}))}
 ok=ok&&Math.abs(yaw-old)>.8&&keys.has('w');keys.add('w');release();ok=ok&&!keys.size
 openPanel('tribe');openPanel('');ok=ok&&document.activeElement===canvas
 switchCam();ok=ok&&!first;switchCam();yaw=.88
 report.textContent=ok?'PASS · connection, world, trackpad, focus, input release, camera':'FAIL · campaign controls'
 },200)}
}

const scenarios=[
 {id:'islands',name:'Archipelago · Campaign',desc:'Start ashore. Gather wood, build a sailing raft and sail to new ore islands. Hold Shift while flying to climb.'},
 {id:'valley',name:'Foundry Valley',desc:'Repair the conveyor, smelt ore and defend the factory.'},
 {id:'workshop',name:'Orbital workshop',desc:'Free build. F pilots the starter craft, J flies the jetpack. K opens farming and fleet logistics.'},
 {id:'defense',name:'Incoming raid',desc:'An armed ship, a crew and three interceptors. Keep your hull intact.'},
 {id:'diagnostics',name:'Run engineering checks',desc:'Exercise the vehicle, circuit, flight, combat, farming and logistics scenarios in an isolated save.'},
 {id:'sea-test',name:'Run campaign checks',desc:'Verify the scene, focus recovery, trackpad controls and multiplayer connection.'}]
function fullScreen(){(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>toast('Use the browser fullscreen control'));canvas.focus({preventScroll:true})}
const isStandalone=!location.host||location.protocol==='file:'||location.protocol==='about:'
function goScenario(id){if(isStandalone){try{sessionStorage.setItem('rw_scn',id)}catch{}}location.hash=id;location.reload()}
let savedScn='';try{savedScn=sessionStorage.getItem('rw_scn')||''}catch{}
let scenario=location.hash.slice(1)||savedScn||(isStandalone?'workshop':'islands')
const campaign=['islands','sea-test'].includes(scenario)
canvas.tabIndex=0
document.addEventListener('visibilitychange',()=>{if(document.hidden){keys.clear();window.onblur?.()}else if($('menu').hidden)canvas.focus({preventScroll:true})})
if(campaign&&isStandalone){scenario='workshop'}
if(!isStandalone&&campaign)islandRun()
else{
 if(['valley','test'].includes(scenario))requestAnimationFrame(frame)
 else sandbox()
 let head=document.querySelector('header')
 function control(label,fn){let b=document.createElement('button');b.textContent=label;b.style.width='auto';b.style.padding='0 11px';b.onclick=fn;head.append(b)}
 control('Scenarios',()=>{
 let panel=$('switchboard')
 if(panel){panel.remove();return}
 panel=document.createElement('div');panel.id='switchboard'
 panel.style.cssText='position:fixed;top:12%;left:50%;transform:translateX(-50%);background:#142529f5;padding:18px;border-radius:12px;z-index:10;width:min(460px,95vw);max-height:80vh;overflow:auto'
 for(let a of scenarios){
 if(isStandalone&&['islands','sea-test'].includes(a.id))continue
 let b=document.createElement('button');b.textContent=a.name;b.style.cssText='padding:9px;width:100%;margin:6px 0';b.onclick=()=>goScenario(a.id);panel.append(b)}
 document.body.append(panel)
});control('⛶',fullScreen)
 window.addEventListener('keydown',e=>{if(e.key==='F11'&&!e.repeat){e.preventDefault();fullScreen()}})
 canvas.addEventListener('pointerdown',()=>canvas.focus({preventScroll:true}))
 if(scenario==='diagnostics'){
 let report=$('report');if(report){report.style.cssText='position:fixed;top:28%;left:22%;width:56%;padding:24px;background:#15282af5;color:#ffca48;font:22px C;line-height:1.5';report.prepend('Engineering checks · ')}}
}


