/* Screen-space picking for the actual projected 3D faces. All coordinates are
   CSS pixels relative to the wall. No GPU readback, passive events or timers. */
'use strict';
window.makePlaces=function makePlaces(state,T,camera){
  const {width:w,height:h,landings}=state;
  const xy=new T.Vector3();
  const action={i:-2,active:false,points:new Float32Array(8)};
  const marks=[],areas=landings.map((_,i)=>({i,active:false,points:new Float32Array(8)}));
  const project=(out,j)=>{
    xy.project(camera);
    out[j]=(xy.x+1)*w*.5;out[j+1]=(1-xy.y)*h*.5;
    return xy.z;
  };
  function tag(parent,i,x,y,z,r=.135){
    if(i!==-2&&!areas[i])return;
    marks.push({parent,i,x,y,z,r});
  }
  // A grip can be much smaller than a record. Reproject the attachment
  // after the rig moves. In particular the two knobs cannot be screen boxes.
  const grips=[];
  function grip(parent,i,x,y,z,r=.18,kind='pull'){
    const d={parent,i,x,y,z,radius:r,kind,active:false,points:new Float32Array(8),corners:new Float32Array(8)};
    grips.push(d);return d;
  }
  function surface(d,center,q,width,height){
    d.surface=true;
    for(let j=0;j<4;j++){
      xy.set((j===1||j===2?.5:-.5)*width,(j<2?.5:-.5)*height,0);
      xy.applyQuaternion(q).add(center);project(d.corners,2*j);
    }
  }
  function covers(d,x,y){
    if(!d.surface)return false;
    const a=d.corners;
    let pos=0;
    for(let j=0;j<8;j+=2){
      const k=(j+2)%8;
      if((x-a[j])*(a[k+1]-a[j+1])>(y-a[j+1])*(a[k]-a[j]))pos++;
    }
    return pos===0||pos===4;
  }
  const world=new T.Vector3(),ext=new T.Vector3(),q=new T.Quaternion();
  function spot(d,position,r){
    xy.copy(position);d.depth=project(d.points,0);
    xy.copy(position);xy.x+=r;project(d.points,2);
    d.r=Math.min(72,Math.max(20,Math.abs(d.points[2]-d.points[0])));
    d.active=d.depth>0&&d.depth<1;
  }
  function begin(){
    action.active=false;
    for(const d of grips){
      d.active=false;
      if(!d.parent||state.entry<1||state.idle||state.paused)continue;
      if((state.reading||state.t>0)&&!(d.kind==='index'&&state.reading&&!state.direction))continue;
      const m=d.parent.matrixWorld;
      xy.set(d.x,d.y,d.z).applyMatrix4(m);
      const scale=m.getMaxScaleOnAxis();
      world.copy(xy);
      spot(d,world,d.radius*scale);
      if(d.kind==='tear'){
        m.decompose(world,q,ext);surface(d,world,q,ext.x,ext.y);
      }
    }
    for(const d of areas)d.active=false;
    if(state.entry<1||state.idle||state.paused)return;
    for(const {parent,i,x,y,z,r} of marks){
      if((state.reading||state.t>0)&&!(i===-2&&state.reading))continue;
      if(state.style==='neko'&&i===-2&&(state.reading||parent.matrixWorld.elements[10]<=0))continue;
      const d=i===-2?action:areas[i];
      xy.set(x,y,z).applyMatrix4(parent.matrixWorld);
      const a=xy.x;
      d.depth=project(d.points,0);
      xy.set(x,y,z).applyMatrix4(parent.matrixWorld);
      xy.x=a+r*parent.matrixWorld.getMaxScaleOnAxis();project(d.points,2);
      d.r=Math.min(i===-2?58:38,Math.max(13,d.points[2]-d.points[0]));
      d.active=d.depth>0&&d.depth<1;
    }
  }
  function face(i,center,q,width,height,shear=0){
    if(!state.reading||!areas[i])return;
    const d=areas[i];
    d.r=0;d.active=true;let depth=0;
    for(let j=0;j<4;j++){
      xy.set((j===1||j===2?.5:-.5)*width,(j<2?.5:-.5)*height,0);
      xy.x+=shear*xy.y;
      xy.applyQuaternion(q).add(center);depth+=project(d.points,2*j);
    }
    d.depth=depth*.25;
  }
  function hit(x,y){
    if(action.active&&Math.hypot(x-action.points[0],y-action.points[1])<=action.r)return -2;
    let best=-1,score=Infinity;
    for(const d of areas){
      if(!d.active)continue;
      const p=d.points;
      let distance=0;
      if(d.r){
        distance=Math.hypot(x-p[0],y-p[1])/d.r;
        if(distance>1)continue;
      }else{
        let plus=0,minus=0;distance=Infinity;
        for(let j=0;j<8;j+=2){
          const k=(j+2)%8,dx=p[k]-p[j],dy=p[k+1]-p[j+1],a=x-p[j],b=y-p[j+1];
          if(a*dy-b*dx<0)minus++;else plus++;
          const v=Math.max(0,Math.min(1,(a*dx+b*dy)/Math.max(.01,dx*dx+dy*dy)));
          distance=Math.min(distance,Math.hypot(a-dx*v,b-dy*v));
        }
        if(!minus||!plus)distance=0;
        if(distance>10)continue;
      }
      const rank=distance+d.depth;
      if(rank<score){score=rank;best=d.i}
    }
    return best;
  }
  return {begin,face,hit,tag,areas,action,grip,grips,spot,marks,surface,covers};
};
