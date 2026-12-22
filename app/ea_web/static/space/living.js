/* Lab 08 · project a captured finger onto the mechanism's own moving plane.
   The same clamped motion is used on touch displays, in low quality and
   during the full-resolution presentation. No physics worker or extra RAF. */
'use strict';
window.Living=(()=>{
  const sat=v=>Math.max(0,Math.min(1,v)),mix=(x,y,t)=>x+(y-x)*t;
  function scene(c){
    const {root,object,style,unit:U,camera,w,h,ramp,pi,sin,T}=c;
    const p=new T.Vector3(),v=new T.Vector3(),a=new T.Vector3();
    function project(x,y,z,out){
      v.set(0,0,z).project(camera);
      return out.set(x*2/w-1,1-y*2/h,v.z).unproject(camera);
    }
    // The print leaves a ragged hole on its own hinge. A handful of
    // triangular shavings fly off that perforation, not the centre logo.
    function ripPaper(){
      const {scene,graphic,flat,basic,hold,mesh,quality}=c;
      const ground=graphic(336,356,(g,w,h)=>{
        g.beginPath();
        for(let i=0;i<=32;i++)g.lineTo(5+Math.sin(i*14.525)*4.87,i*h/32);
        for(let i=32;i>=0;i--)g.lineTo(w-6+Math.cos(i*11.742)*5.87,i*h/32);
        g.closePath();g.clip();
        g.fillStyle='#fff7df';g.fillRect(0,0,w,h);
        g.fillStyle='#0b090f';g.fillRect(13,12,w-26,h-24);
        g.fillStyle='#d5002b';g.save();g.translate(w*.5,h*.5);g.rotate(-.256);
        for(let y=-228;y<=256;y+=16)for(let x=-242;x<252;x+=16){
          g.beginPath();g.arc(x,y,Math.max(1,3.52-y*.011),0,pi*2);g.fill();
        }
        g.restore();
        g.strokeStyle='white';g.lineWidth=3;g.setLineDash([14,10]);g.strokeRect(17,17,w-34,h-34);
      });
      const remnant=flat(scene,1,1,basic({map:ground,transparent:true,depthWrite:false,side:T.DoubleSide}));
      remnant.renderOrder=7.14;remnant.visible=false;
      const triangle=hold(new T.BufferGeometry());
      triangle.setAttribute('position',new T.Float32BufferAttribute([-.5,-.25,0,.5,0,0,-.29,.43,0],3));
      const bits=Array.from({length:quality==='low'?8:21},(_,i)=>{
        const o=mesh(scene,triangle,basic({color:[0xffffff,0x17151b,0xff0a2a,0xffeed6][i%4],
          transparent:true,side:T.DoubleSide,depthWrite:false,depthTest:false}));
        o.renderOrder=10;o.visible=false;return o;
      });
      const local=new T.Vector3(),span=new T.Vector3();
      return (s,joint)=>{
        const g=s.grasp,show=joint&&g&&!g.leaf&&g.force>.003;
        remnant.visible=!!show;
        if(!show){for(const o of bits)o.visible=false;return}
        const arc=Math.sin(pi*sat(g.value)),power=g.force*(.24+.76*arc);
        joint.matrixWorld.decompose(remnant.position,remnant.quaternion,span);
        remnant.position.z-=.052*U;remnant.scale.set(span.x*.958,span.y*.96,1);
        remnant.material.opacity=power;
        const dx=g.x-g.pinX,dy=g.pinY-g.y,heading=Math.atan2(dy,dx);
        for(const [j,o] of bits.entries()){
          const u=(j*.61803+.451*g.value)%1;
          const edge=j%2?1:-1,t=.43*Math.cos(j*1.471);
          local.set(.47*edge,t,.031).applyMatrix4(joint.matrixWorld);
          const angle=heading+edge*(.74+Math.sin(j*3.71)*.71);
          const distance=U*(.057+.337*u)*power;
          o.position.set(local.x+Math.cos(angle)*distance+u*dx*.512,
            local.y+Math.sin(angle)*distance+u*dy*.512-U*.114*u*u,
            local.z+U*u*.41);
          o.rotation.set(.288*arc,1.214*sin(u*9),angle+.732*edge*arc);
          o.scale.set(U*(j%4?.107:.457)*power,U*(j%3?.045:.097)*sin(pi*u),1);
          o.material.opacity=power*sin(pi*u);o.visible=true;
        }
      };
    }
    const rip=style==='phantom'?ripPaper():null;
    // The tab belongs to the sleeve, the star to the bubble, and the ink to
    // its wing. Move the joint carrying the whole assembly before measuring it.
    function grip(s){
      const g=s.grasp;
      if(rip)rip(s,g&&!g.leaf?object.mount(g.i):null);
      if(!g||g.leaf||!object.pull)return;
      const body=object.pull(g.i);
      if(!body)return;
      const marker=c.places.marks.find(d=>d.i===g.i);
      const attach=style==='standard'||style==='slash';
      if(attach&&marker)p.set(marker.x,marker.y,marker.z).applyMatrix4(marker.parent.matrixWorld);
      else p.setFromMatrixPosition(object.mount(g.i).matrixWorld);
      const force=g.force;
      const x=g.x+g.dx,y=g.y+g.dy;
      let z=p.z;
      if(style==='phantom')z=mix(z,U*.868,force);
      // Lift off the cheek before travelling sideways. On release, bring
      // the top edge underneath the round paws before decaying the depth.
      if(style==='dragon')z=U*1.34;
      if(style==='neko')z=Math.max(z,U*1.291);
      project(x,y,z,a);
      if(style==='slash'){
        const along=Math.max(-.15*U,Math.min(.71*U,((a.x-p.x)*.39+a.y-p.y)/1.1521));
        project(x,y,p.z+U*.104,a);
        a.set(mix(a.x,p.x+.39*along,.031),mix(a.y,p.y+along,.031),a.z);
      }
      if(style==='standard'){
        project(x,y,p.z+.134*U,a);a.y=Math.min(a.y,h*.465);
      }
      const parent=body.parent;
      if(style==='dragon'||style==='neko'){
        const dz=(z-p.z)*(1-(1-force)**3);
        a.sub(p).multiplyScalar(force*force*(3-2*force));
        a.z=dz;
      }else a.sub(p).multiplyScalar(force);
      if(style==='neko'&&!g.hold&&g.goal){
        const hop=sin(pi*sat(g.duration/.32));
        a.x+=U*hop*(g.side*.187+g.speedX*.00023);
        a.y+=U*hop*(.302+Math.min(.49,.00029*Math.abs(g.speedY)));
      }
      a.add(p.setFromMatrixPosition(body.matrixWorld));
      parent.worldToLocal(a);
      body.position.copy(a);
      body.updateMatrixWorld(true);
      object.follow?.(g);
    }
    function card(s,d){
      const g=s.grasp,side=d.i%2?1:-1;
      if(!g)return;
      if(g.leaf){
        if(d.i!==g.from||s.landings.length<2)return;
        const u=g.amount,q=g.dir;
        // The paper stays attached at its inside edge. A drag curls from
        // the outside edge first; a release settles over the other leaf.
        if(style==='paper'){
          d.z+=u*U*.663;d.bend+=u*(1.06*q-.24*g.dragY);
          d.ry+=u*q*.48;d.rx-=u*.196*g.dragY;
          d.x-=q*u*U*.326;d.y+=u*U*(.122-g.dragY*.102);
          d.rz-=q*u*.154;
        }else if(style==='revival'){
          // Retune the signal without pushing a channel through the glass.
          d.bend+=u*.293;
        }else if(style==='viridian'){
          d.z+=u*U*.256;d.x-=u*U*.27*q;
        }else if(style==='dragon'){
          d.y+=u*.17*U;d.rz+=u*.187*q;d.z+=u*.34*U;
        }else{
          d.z+=u*U*.35;d.x-=u*U*.202*q;d.rz+=q*u*.131;
        }
        return;
      }
      const f=g.force*(.5+.5*sin(pi*sat(g.value)));
      if(g.i===d.i){
        if(style==='phantom'){
          d.attach*=1-.827*g.force;
          d.rz+=g.side*f*(.108+.095*g.dragY);
          d.ry-=g.side*f*.226;
          d.tear=Math.max(d.tear,f*.79);d.bend=g.side*f*.83;
          d.z+=.094*U*f;
        }else if(style==='standard'){
          d.bend+=f*.395;
        }else if(style==='slash'){
          d.split+=f*.158;d.shear-=.182*f;
        }else if(style==='neko'){
          d.rz+=f*(g.side*-.193+g.dragX*.336);
          d.bend=.149*f;
        }else if(style==='dragon'){
          const turn=f*g.force*g.dragX;
          d.ry+=turn*.074;d.rz+=turn*.272;
        }
      }else if(style==='phantom'){
        d.rz+=side*f*.052;d.z-=f*.072*U;
      }
    }
    return {grip,card,project};
  }
  // A portable pose has no model-local axes. Bring the same mesh to a
  // camera-aligned plane before exchanging the two live WebGL contexts.
  // Each world supplies an independent exit and reception; there is no
  // table indexed by (source,destination).
  function passage(s,camera,d,U){
    const p=s.port;
    if(!p||p.amount<=0)return;
    const k=p.amount,r=1-k;
    if(d.i!==s.choice){
      d.alpha*=1-.67*k;return;
    }
    const side=d.x<0?-1:1,a=p.arriving?-1:1;
    const lift=Math.sin(Math.PI*k),swivel=Math.sin(Math.PI*2*k)*lift;
    const endZ=camera.position.z*.229;
    const ratio=(camera.position.z-endZ)*(2*Math.tan(camera.fov*Math.PI/360))/s.height;
    const lock=sat(k*1.134),latch=lock*lock*(3-2*lock);
    d.x=mix(d.x,camera.position.x,lock);d.y=mix(d.y,camera.position.y,lock);
    d.z=mix(d.z,endZ,Math.sqrt(k));
    d.w=mix(d.w,p.width*ratio,lock);d.h=mix(d.h,p.height*ratio,lock);
    d.rx*=r;d.ry*=r;d.rz*=r;d.attach*=r;
    d.bend*=r;d.shear*=r;d.ink*=1-latch;d.tear*=1-latch;d.split*=r;
    d.alpha=mix(d.alpha,1,latch);
    if(d.cell)d.curve*=r;
    switch(s.style){
      case 'paper':
        d.x+=U*side*.139*swivel;d.y+=U*lift*(a>0?.31:.16);
        d.bend+=side*lift*(a>0?.817:-.549);d.rz+=side*lift*.195*a;
        d.rx+=lift*(a>0?-.18:.19);d.ry+=side*swivel*.154;break;
      case 'standard':
        d.y+=U*lift*(a>0?.485:.175);d.x+=U*side*.098*lift;
        d.bend+=lift*(a>0?.345:-.228);d.rx-=lift*.154;break;
      case 'slash':
        d.split+=lift*(a>0?.192:-.148);d.shear+=.239*lift;
        d.x+=a*.114*U*swivel;d.y+=a*.306*U*swivel;break;
      case 'phantom':
        d.w*=1+.215*lift;d.h*=1+.215*lift;d.rz-=side*lift*.241;
        d.ry-=a*side*swivel*.238;d.tear+=lift*.584;break;
      case 'revival':
        d.h*=1-(a>0?.499:.322)*lift*lift;
        d.x+=.049*U*lift*Math.sin(23*k);d.bend+=.211*lift;break;
      case 'viridian':
        d.ry-=a*side*.374*lift;d.y-=U*.156*swivel;
        d.rz+=.078*lift*Math.sin(14*k);d.tear+=.211*lift;break;
      case 'neko':
        d.x+=U*(a>0?.251:-.386)*swivel;
        d.y+=U*lift*(a>0?.597:.357);d.rz+=.263*a*swivel;break;
      case 'cyberpunk':
        d.x+=side*U*.136*swivel;d.rz+=a*.084*lift;
        d.w*=1-.17*Math.pow(lift,5);d.ry+=.097*swivel;break;
      case 'dragon':
        d.x+=U*(a>0?.397:-.381)*lift;d.y+=U*(a>0?.176:-.143)*swivel;
        d.rz+=a*.212*swivel;d.bend+=lift*.248;break;
      case 'reload':
        d.x+=U*(a>0?.135:-.104)*swivel;d.y+=U*lift*(a>0?.166:-.234);break;
    }
    if(k>=.999)d.alpha=0;
  }
  return {scene,passage};
})();
