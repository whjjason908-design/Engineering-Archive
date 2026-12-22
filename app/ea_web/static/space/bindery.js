/* Small shared stage for an object which opens into the visible archive.
   Scene builders use local units. The final plane z=0 maps one unit to one CSS pixel. */
'use strict';
window.createBindery=function createBindery(input){
  const {width:w,height:h,style,gl,canvas,day,landings,images}=input;
  const T=window.THREE,pi=Math.PI,tau=2*pi;
  const {sin,cos,abs}=Math;
  const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(x,b));
  const mix=(a,b,u)=>a+(b-a)*u;
  const ramp=(a,b,x)=>{const n=clamp((x-a)/(b-a));return n*n*(3-2*n)};
  const rng=(()=>{let n=68963;return()=>{n=(n*16807)%2147483647;return(n-1)/2147483646}})();
  const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
  // Keep the depth range close to the object. At 4K two facing paper surfaces
  // are often less than one CSS pixel apart, even on a 16-bit depth buffer.
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(28,w/h,.32*h,5*h);
  camera.position.z=h/(2*Math.tan(camera.fov*pi/360));
  const r=new T.WebGLRenderer({canvas,context:gl,alpha:true,antialias:input.quality!=='low',powerPreference:'low-power'});
  r.setClearColor(0x000000,0);r.outputColorSpace=T.SRGBColorSpace;
  const resources=new Set();
  const hold=o=>{resources.add(o);return o};
  const parent=(a,o,x=0,y=0,z=0)=>{o.position.set(x,y,z);a.add(o);return o};
  const group=(a,x,y,z)=>parent(a,new T.Group(),x,y,z);
  const basic=(props={})=>hold(new T.MeshBasicMaterial(props));
  // Analytic reflections of a broad window and a narrow strip light. Brushed
  // metal, glazed plastic and a satin book clasp need different highlight widths.
  // No external environment image or prefilter render targets are needed.
  function finishSurface(shader){
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 eyeDir=normalize(vViewPosition);
      vec3 rr=reflect(-eyeDir,normal);
      float rimLight=pow(clamp(1.-dot(normal,eyeDir),0.,1.),3.);
      float windowBand=1.-smoothstep(.055,.21+roughnessFactor*.37,abs(rr.y+.32*rr.x-.42));
      float stripLight=pow(max(0.,1.-abs(rr.x+.14*rr.y+.47)),19.);
      float coating=.055+rimLight*.57;
      vec3 reflectionLight=vec3(.61,.78,.96)*windowBand+vec3(1.,.806,.581)*stripLight;
      outgoingLight+=reflectionLight*(.32+.68*metalnessFactor)*(coating+.16*metalnessFactor)*(1.-.62*roughnessFactor);
      #include <opaque_fragment>
    `);
  }
  // The reflected strip light lives in screen space. Pigment and tool
  // marks live in object space so they do not swim when the object turns.
  // Only tagged solids use this pass. There is no framebuffer, no texture
  // upload, no change to the live card text.
  const touchLight={value:new T.Vector4(0,0,0,1)};
  const treatments={
    gilt:`
      // Slightly imperfect brushed leaf around the letters and filigree.
      float track=eaPos.x-.32*eaPos.y+.15*sin(11.*eaPos.y);
      float swathe=exp(-36.*(eaRay.x+.46*eaRay.y)*(eaRay.x+.46*eaRay.y));
      float ridges=eaGroove(ef*7.+track*89.+eaPos.y*261.);
      outgoingLight*=vec3(1.,.934,.911)*(.904+.16*ridges);
      outgoingLight+=vec3(1.14,.789,.392)*swathe*(.52+.59*ridges+.26*eaFinger.z);
    `,
    linen:`
      float warp=eaGroove(eaPos.x*207.+.46*sin(69.*eaPos.y));
      float weft=eaGroove(eaPos.y*183.+.38*sin(28.*eaPos.x));
      float pile=warp*.6+weft*.4;
      float grazing=1.-max(dot(normal,normalize(vViewPosition)),0.);
      outgoingLight*=.892+.209*pile;
      outgoingLight+=vec3(.072,.089,.055)*grazing*grazing*(.61+.72*pile);
    `,
    fibre:`
      float deckle=eaGroove(eaPos.y*192.+3.*sin(eaPos.x*7.+eaPos.y*2.));
      outgoingLight*=.976+.032*deckle+.019*eaGroove(eaPos.x*227.+eaPos.y*4.);
      outgoingLight+=vec3(.048,.024,.006)*smoothstep(.79,1.02,1.-abs(ef))*(.47+.41*eaFinger.z);
    `,
    steel:`
      float brush=eaGroove(462.*(eaPos.x-.391*eaPos.y)+2.4*sin(eaPos.y*11.));
      float cut=abs(eaRay.x-.27*eaRay.y+.162);
      float strip=1.-smoothstep(.007,.056,cut);
      float glowLine=1.-smoothstep(.035,.348,cut);
      outgoingLight+=vec3(.478,.349,.242)*(.084+.94*brush)*(.19*strip+.236*glowLine);
      outgoingLight+=vec3(.175,.23,.32)*(.6+.47*brush)*(1.-smoothstep(.0,.075,abs(cut-.131)));
    `,
    ink:`
      // Rotated 45° screen, with a spot size controlled by the press.
      vec2 pt=mat2(.71,-.71,.71,.71)*eaPos.xy*32.;
      float grain=length(fract(pt)-.5),dp=max(fwidth(pt.x),fwidth(pt.y));
      float amount=.105+.159*smoothstep(-.73,.69,ef)+.055*eaFinger.z;
      float black=1.-smoothstep(amount-.035,amount+.061,grain);
      outgoingLight*=1.-black*.541*(1.-smoothstep(.24,.67,dp));
    `,
    crt:`
      // Three adjacent phosphor stripes share the texture of the bowed tube.
      float rgb=eaPos.x*853.;
      float rows=eaGroove(eaPos.y*407.);
      vec3 slits=cos(vec3(rgb)+vec3(0.,2.094,4.188));
      outgoingLight*=vec3(.927+.099*rows)+slits*.146*(1.-smoothstep(.88,3.15,fwidth(rgb)));
      vec2 film=eaPos.xy-vec2(-.31,.29)-eaFinger.xy*.107;
      film.y+=.31*film.x+.39*film.x*film.x;
      float glare=length(film*vec2(1.44,5.74));
      outgoingLight+=vec3(.118,.167,.193)*(1.-smoothstep(.19,.91,glare));
      outgoingLight*=.992-.066*length(eaPos.xy);
    `,
    jade:`
      vec2 xy=eaPos.xy;
      float vein=xy.y-.493*xy.x+.021*sin(19.*xy.x-xy.y*3.)+.005*sin(42.*xy.y+xy.x*57.);
      float facet=abs(fract(vein*2.391)-.5);
      float quartz=1.-smoothstep(.004,.008+min(.053,fwidth(vein)*2.),facet);
      float echo=exp(-18.*ef*ef);
      vec3 mineral=mix(vec3(.015,.194,.092),vec3(.654,.018,.079),eaFinger.z);
      outgoingLight+=mineral*(.032+.055*echo+.067*eaGroove(vein*155.)+quartz*(.129+.653*echo));
    `,
    visor:`
      vec2 uv=eaPos.xy-vec2(.04,-.01)-.17*eaFinger.xy;
      float tint=eaPos.x*.61+eaPos.y*.73;
      float sheen=1.-smoothstep(.003,.115,abs(uv.y+.285*uv.x-.362+uv.x*uv.x*.25));
      float edge=pow(1.-max(0.,min(1.,dot(normal,normalize(vViewPosition)))),2.);
      vec2 mark=vec2(eaPos.x,eaPos.y-.328)*16.;
      mark.y-=sqrt(abs(mark.x))*.613;
      float heart=1.-smoothstep(.71,.83,length(mark));
      outgoingLight+=heart*eaFinger.z*vec3(.99,.123,.408);
      outgoingLight+=mix(vec3(.114,.311,.489),vec3(.494,.105,.318),clamp(.48+.93*tint,0.,1.))*(sheen*.173+edge);
    `,
    lathe:`
      float turn=length(eaPos.xy);
      float grooves=eaGroove(turn*313.);
      float brushing=.62+.48*grooves;
      float angle=atan(eaPos.y+.001,eaPos.x+.002)-eaFinger.x*1.542;
      float n=pow(abs(cos(angle+.526)),18.);
      outgoingLight+=vec3(.158,.225,.294)*brushing*(n+.145)*(.68+.42*eaFinger.z);
      outgoingLight+=vec3(.16,.015,.039)*brushing*(1.-smoothstep(.0,.041,abs(ef-.104)));
    `
  };
  function finish(material,kind){
    if(input.quality==='low')return material;
    const glint=material.onBeforeCompile===finishSurface;
    material.customProgramCacheKey=()=>'touch-'+kind+'-'+glint;
    material.onBeforeCompile=shader=>{
      if(glint)finishSurface(shader);
      shader.uniforms.eaFinger=touchLight;
      const common='varying vec3 eaPos; varying vec3 eaClip;\n';
      shader.vertexShader=common+shader.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        eaPos=position;eaClip=gl_Position.xyw;
      `);
      shader.fragmentShader=common+`
        uniform vec4 eaFinger;
        float eaGroove(float u){return .5+.5*sin(u)*(1.-smoothstep(.78,3.11,fwidth(u)));}
      `+shader.fragmentShader.replace('#include <opaque_fragment>',`
        {
          vec2 eaRay=eaClip.xy/max(.01,eaClip.z)-eaFinger.xy*.784;
          float ef=eaRay.x+.573*eaRay.y;
          vec3 untreated=outgoingLight;
          ${treatments[kind]}
          outgoingLight=mix(untreated,outgoingLight,eaFinger.w);
        }
        #include <opaque_fragment>
      `);
    };
    return material;
  }
  const paint=(colour,opts={})=>{
    const material=hold(new T.MeshStandardMaterial({color:colour,roughness:.53,metalness:.09,...opts}));
    if(input.quality!=='low'&&(material.metalness>.2||material.roughness<.34))material.onBeforeCompile=finishSurface;
    return material;
  };
  const mesh=(a,geo,mat,x,y,z)=>{
    const o=parent(a,new T.Mesh(hold(geo),mat?.isMaterial?mat:paint(mat)),x,y,z);
    o.castShadow=!!o.material.isMeshStandardMaterial;
    o.receiveShadow=o.castShadow;return o;
  };
  function texture(source,lit=true){
    const tex=hold(new T.CanvasTexture(source));
    if(lit)tex.colorSpace=T.SRGBColorSpace;
    tex.anisotropy=Math.min(input.quality==='low'?2:8,r.capabilities.getMaxAnisotropy());
    return tex;
  }
  function graphic(width,height,draw,lit=true){
    const c=document.createElement('canvas');c.width=width;c.height=height;
    const g=c.getContext('2d');draw(g,width,height);return texture(c,lit);
  }
  function flat(a,width,height,mat,x,y,z){
    return mesh(a,new T.PlaneGeometry(width,height),mat,x,y,z);
  }
  function rounded(width,height,rad){
    const x=width/2,y=height/2,d=Math.min(rad,x,y);
    const s=new T.Shape();s.moveTo(-x+d,-y);s.lineTo(x-d,-y);s.quadraticCurveTo(x,-y,x,-y+d);
    s.lineTo(x,y-d);s.quadraticCurveTo(x,y,x-d,y);s.lineTo(-x+d,y);s.quadraticCurveTo(-x,y,-x,y-d);
    s.lineTo(-x,-y+d);s.quadraticCurveTo(-x,-y,-x+d,-y);s.closePath();return s;
  }
  function box(a,width,height,deep,mat,x=0,y=0,z=0,radius=0,edge=.008){
    let geo;
    if(radius){
      const bevel=Math.min(edge,deep*.44,width*.2,height*.2);
      const s=rounded(width-2*bevel,height-2*bevel,radius);
      geo=new T.ExtrudeGeometry(s,{depth:deep-2*bevel,steps:1,curveSegments:5,bevelEnabled:bevel>.0001,bevelThickness:bevel,bevelSize:bevel,bevelSegments:2});
      geo.translate(0,0,bevel-deep/2);
      const uv=geo.attributes.uv,pos=geo.attributes.position;
      for(let i=0;i<pos.count;i++)uv.setXY(i,pos.getX(i)/width+.5,pos.getY(i)/height+.5);
    }else geo=new T.BoxGeometry(width,height,deep);
    return mesh(a,geo,mat,x,y,z);
  }
  function ring(a,radius,wire,mat,x=0,y=0,z=0,span=tau){
    return mesh(a,new T.TorusGeometry(radius,wire,7,100,span),mat,x,y,z);
  }
  function cord(a,points,wire,mat,closed=false,steps=40){
    const curve=new T.CatmullRomCurve3(points.map(v=>V(...v)),closed,'catmullrom',.46);
    return mesh(a,new T.TubeGeometry(curve,steps,wire,7,closed),mat);
  }
  function disc(a,radius,deep,mat,x,y,z,segments=48){
    const d=mesh(a,new T.CylinderGeometry(radius,radius,deep,segments),mat,x,y,z);
    d.rotation.x=pi/2;return d;
  }
  function shape(a,vertices,deep,mat,x=0,y=0,z=0,b=.009){
    const form=new T.Shape(vertices.map(([i,j])=>new T.Vector2(i,j)));
    const geo=new T.ExtrudeGeometry(form,{depth:deep,bevelEnabled:b>0,bevelThickness:b,bevelSize:b,bevelSegments:2});
    geo.translate(0,0,-deep/2);return mesh(a,geo,mat,x,y,z);
  }
  function text(g,word,x,y,font,ink,align='center'){
    g.save();g.textAlign=align;g.textBaseline='middle';g.font=font;g.fillStyle=ink;g.fillText(word,x,y);g.restore();
  }
  function glow(a,color,width,height,x=0,y=0,z=0,opacity=.32){
    const map=graphic(128,128,g=>{
      const p=g.createRadialGradient(64,64,0,64,64,64);
      for(const [at,alpha] of [[0,1],[.32,.53],[.64,.17],[1,0]])p.addColorStop(at,'rgba(255,255,255,'+alpha+')');
      g.fillStyle=p;g.fillRect(0,0,128,128);
    });
    const mat=basic({color,map,transparent:true,depthWrite:false,opacity,blending:day?T.NormalBlending:T.AdditiveBlending});
    return flat(a,width,height,mat,x,y,z);
  }
  const ground=graphic(256,90,(g,width,height)=>{
    const p=g.createRadialGradient(0,0,0,0,0,1);
    p.addColorStop(0,'rgba(0,0,0,.7)');p.addColorStop(.43,'rgba(0,0,0,.39)');p.addColorStop(1,'rgba(0,0,0,0)');
    g.translate(width/2,height/2);g.scale(width/2,height/2);g.fillStyle=p;g.fillRect(-1,-1,2,2);
  });
  const shade=flat(scene,1,1,basic({map:ground,transparent:true,depthWrite:false}),0,0,-.3*h);
  const root=group(scene);
  const paper=style==='paper';
  const unit=Math.max(24,Math.min((h-64)/3.17,(w-30)/(paper?2.89:style==='dragon'&&landings.length>2?3.89:3.47),300));
  root.scale.setScalar(unit);
  const ambient=parent(scene,new T.HemisphereLight(0xfff9f0,0xaabacc,paper?1.2:1.35));
  const sun=parent(scene,new T.DirectionalLight(0xfff5dd,2.05),-unit*3.9,unit*5.7,unit*6.8);
  const rim=parent(scene,new T.DirectionalLight(paper?0xffcb88:0xe7efff,1.4),unit*3,unit*1,-unit*4.5);
  const bounce=parent(scene,new T.DirectionalLight(0xffffff,.41),unit*1,-unit*3,unit*4);
  sun.shadow.camera.near=unit;sun.shadow.camera.far=unit*18;
  Object.assign(sun.shadow.camera,{top:unit*2.8,left:-unit*2.8,bottom:-unit*2.8,right:unit*2.8});
  sun.shadow.camera.updateProjectionMatrix();sun.shadow.mapSize.setScalar(1024);
  sun.shadow.bias=-.00025;sun.shadow.normalBias=.005*unit;sun.shadow.radius=2.2;
  r.shadowMap.type=T.PCFSoftShadowMap;
  const places=window.makePlaces(input,T,camera);
  const ctx={T,places,total:input.total,style,day,unit,w,h,camera,pi,tau,sin,cos,abs,rng,clamp,ramp,mix,root,scene,group,mesh,flat,paint,basic,graphic,texture,
    finish,hold,box,ring,cord,disc,shape,glow,text,images,landings,V,ambient,sun,rim,bounce,quality:input.quality};
  const build=paper?window.createLedger:style==='dragon'?window.createDragon:window.createObject;
  const object=build(ctx);
  ctx.object=object;
  // The standalone turntable has no cards or grips.
  ctx.live=input.landings.length?window.Living.scene(ctx):{grip(){}};
  const score=window.makeChoreography(ctx);
  const flight=window.makeCarriers(ctx,score);
  const colors=object.dust||[0xc69d62,0xe6cb9c];
  const flecks=new T.BufferGeometry(),positions=[],pigments=[];
  for(let j=0;j<132;j++){
    positions.push((rng()-.5)*w*1.17,(rng()-.5)*h*1.2,(rng()-.5)*unit*2.6);
    const colour=new T.Color(colors[j%colors.length]);
    pigments.push(colour.r,colour.g,colour.b);
  }
  flecks.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  flecks.setAttribute('color',new T.Float32BufferAttribute(pigments,3));
  const dustMap=graphic(32,32,(g)=>{
    g.fillStyle='#fff';g.beginPath();g.arc(16,16,12,0,tau);g.fill();
  });
  const dust=parent(scene,new T.Points(hold(flecks),hold(new T.PointsMaterial({map:dustMap,transparent:true,vertexColors:true,
    depthWrite:false,sizeAttenuation:false,size:2.35,opacity:.5,blending:day?T.NormalBlending:T.AdditiveBlending}))));
  dust.visible=style!=='standard'&&style!=='slash'&&style!=='revival';
  function render(s){
    const {t,clock}=s;
    const purr=s.clock-(s.nudgeAt??-9);
    const pressure=style==='neko'?ramp(0,.145,purr)*(1-ramp(.451,1.16,purr)):
      s.links?.dragging?1:Math.max(s.grasp?.force||0,s.drag&&!s.direction?.35:0);
    touchLight.value.set(s.lookX||0,s.lookY||0,clamp(pressure),s.quality==='low'?0:s.quality==='mid'?.74:1);
    score.direct(s);object.backdrop?.();ctx.live.grip(s);places.begin();
    const shrink=clamp(root.scale.x/unit,0,1.12)*(1-ramp(.34,.77,t));
    const lift=clamp(root.position.y/unit,-.33,.64);
    shade.position.set(root.position.x*.89,-unit*1.42,-.30*h);
    shade.scale.set(unit*3.07*(1+lift*.2)*shrink,unit*(.375+.15*lift)*shrink,1);
    shade.material.opacity=(day?.39:.66)*shrink*clamp(1-lift*.68);
    shade.visible=root.visible&&style!=='dragon';
    dust.position.set(sin(clock*.25)*17+s.lookX*9,cos(clock*.26)*21+s.lookY*9,0);
    dust.rotation.z=sin(clock*.17)*.13;
    dust.material.opacity=(day?.56:.68)*(1-ramp(.42,.78,t));
    sun.position.x=unit*(-3.86+s.lookX*.68);
    rim.position.y=unit*(1.17+s.lookY*.47);
    flight.render(s);
    r.render(scene,camera);
  }
  function resize(s){
    const limits={high:[2,3500000],mid:[1.25,1690000],low:[w*h<260000?1.25:.9,740000]};
    const [pixel,budget]=limits[s.quality];
    r.setPixelRatio(Math.min(devicePixelRatio||1,pixel,Math.sqrt(budget/(w*h))));
    r.setSize(Math.round(w),Math.round(h),false);
    sun.castShadow=r.shadowMap.enabled=['paper','neko','standard','cyberpunk','dragon'].includes(style)&&s.quality==='high';
    flecks.setDrawRange(0,s.quality==='low'?36:132);
  }
  function dispose(reuseContext=false){
    sun.shadow.dispose?.();
    for(const resource of resources)resource.dispose();
    resources.clear();
    // Closing the inspector rebuilds the scene on this same WebGL canvas.
    // A 2D cover can leave Y-flip on, which invalidates the next renderer's
    // initial 3D texture upload. Restore defaults only for a live handoff.
    if(reuseContext&&!gl.isContextLost()){
      r.resetState();
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    }
    r.dispose();
  }
  resize(input);
  // A closing animation starts on the wall, before the model is visible.
  // Prepare its programs and textures now to avoid compiling mid-flight.
  if(input.t===1||input.entry<1){
    r.compile(scene,camera);
    for(const item of resources)if(item.isTexture)r.initTexture(item);
  }
  return {render,resize,dispose,places,contact:object.contact,centers:flight.centers};
};
