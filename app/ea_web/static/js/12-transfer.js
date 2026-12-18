/* 08 · 一張卡的兩次交接
   Only the current print, never the editor or the wall, crosses the aperture.
   Each theme supplies one release and one catch. Both meet at 'float', at rest,
   even when rebuilding the next renderer takes longer than either movement. */
'use strict';
const Transfer=(()=>{
  // x / y in percent of print width / height, pitch, yaw, roll, scale, stretch
  const home=[0,0,0,0,0,1],float=[0,-2,4,-6,-1,1.035];
  const cut={
    standard:[[0,-7,7,0,0,1.01],[0,5,-5,1,0,1],[0,-.9,1,0,0,1]],
    slash:[[-8,1,1,15,-6,1],[8,-1,0,-16,4,1],[-1,0,0,2,-1,1]],
    phantom:[[5,2,-2,8,7,.95],[-3,0,9,-13,-7,1.095],[1,0,-3,2,1.3,.99]],
    reload:[[2,4,-7,10,2,.97],[-2,-6,9,-12,-3,1.03],[.7,1,-2,1,1,.999]],
    revival:[[0,-1,0,0,0,1.03,.79],[0,0,0,0,0,1.01,.89],[0,0,0,0,0,.99,1.03]],
    viridian:[[-3,0,5,-9,-5,1.02],[3,-4,10,8,4,1.02],[-.6,0,0,-2,-.7,1]],
    neko:[[6,2,5,-9,-4,.995],[-5,-5,8,14,5,1.025],[.5,1,0,-2,-1,1]],
    cyberpunk:[[0,0,0,0,4,.95],[0,0,0,0,-5,1.05],[0,0,0,0,0,.99]],
    dragon:[[-1,3,-4,0,2,1.03,.95],[2,-7,8,0,-3,1.02],[0,2,-2,0,.5,1.02,.975]],
    paper:[[-4,-1,-3,17,2,1.02],[3,-1,2,-25,-2,1],[0,.6,.7,4,.5,1]]
  };
  const ornaments={
    // Strokes and solids live just outside the title and body of the print.
    standard:['#f7bc65','M-9 67V-7H28L34-14H98L106-7H172M309 158V231H198','M5-6V-24H57L72-6ZM255 231H306V239H255Z'],
    slash:['#ff783b','M-36 199L1 98M-21 75L7-4H132M197 232H300L331 150','M-45 118L-15 33H-6L-38 118ZM316 170L342 105H346L325 170ZM139-11H191L187-5H136Z'],
    phantom:['#fd2246','M-37 162L-15 134L-46 109L-17 110L-39 60L-8 83M312 122L355 100L330 73L351 37L314 48M148-5L115-27L84-16L68-36','M310 91L351 58L327 94L365 88L311 124L336 96ZM-14 21L-9 34L3 39L-10 44L-16 56L-20 43L-34 37L-21 33Z'],
    reload:['#63eaff','M39 234Q9 231-3 211T-14 153M-35 150Q-34 142-27 142Q-17 142-17 151T-26 160Q-36 161-35 150M310 78Q323 27 292 2T201-10M340 63a9 9 0 1 1-18 0a9 9 0 1 1 18 0','M321 139a6 6 0 1 0 .01 0M-26 175a3 3 0 1 0 .01 0M296-9a7 7 0 1 0 .01 0'],
    revival:['#ffd441','M-8 61Q-9 8 4-1Q20-11 73-9M223 233Q307 240 308 219L309 152M-27 145H-10M-31 152H-10M315 67H340M315 73H346','M-24 119H-9V139H-24ZM308 79H333V84H308ZM315 88H341V91H315Z'],
    viridian:['#ff526c','M-44 185Q-8 175-7 112T-4 40L42-13L113-24M341 43Q305 51 306 107T307 172L257 233L215 242M-15 111L-7 100L1 111L-7 122ZM298 111L306 100L314 111L306 122Z','M41-22L50-13L41-4L32-13ZM257 225L265 233L257 241L249 233Z'],
    neko:['#55f3ff','M-14 169Q-80 82 25-7M304 158Q358 132 333 53M280-8L299-24L305 13M-4 28L-4-12L22-5','M-30 153Q-39 143-28 137L-17 137Q-6 142-11 152Q-21 164-30 153M-39 130a4 5 0 1 0 .1 0M-29 124a4 5 0 1 0 .1 0M-18 125a4 5 0 1 0 .1 0M319 37L324 47L335 51L324 55L319 66L315 55L303 51L315 47Z'],
    cyberpunk:['#ffe739','M-12 62V4L6-14H70M235 238H295L312 221V162M-9 165V216L5 230H31M267-7H295L308 7V59','M-21 73H-13V92H-21ZM-21 97H-13V104H-21ZM-21 109H-13V116H-21ZM321 106H313V131H321ZM321 135H313V151H321Z'],
    dragon:['#ffe3a3','M-29 120C-64 175-30 224 78 233M228-10Q338-10 323 78M310 89a17 17 0 1 0 21-22M-21 190a6 6 0 1 0 .1 0','M-13 134Q-10 155 8 157Q-10 159-13 180Q-18 159-35 157Q-17 155-13 134M324 68Q328 83 341 85Q328 88 324 103Q320 88 307 85Q321 83 324 68M242-25L246-15L257-12L246-9L242 1L239-9L228-12L239-15Z'],
    paper:['#cb7145','M-4 165Q-16 123-7 51L-4-12L122-9M115 232Q250 238 309 228Q303 185 309 111M16 229H66','M250-18L268-19L269 10L260 4L252 11ZM23 224H36V252L29 246L23 252Z']
  };
  function ornament(parent,key){
    const [color,line,fill]=ornaments[key]||ornaments.standard;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 300 224');svg.setAttribute('preserveAspectRatio','none');
    svg.setAttribute('class','ea-wing');svg.style.color=color;
    svg.setAttribute('data-scene',key);
    for(const [d,solid] of [[line,false],[fill,true]]){
      const p=document.createElementNS(svg.namespaceURI,'path');
      p.setAttribute('d',d);p.setAttribute('stroke-linejoin','round');
      p.setAttribute('stroke',solid?'#15131d55':'currentColor');
      p.setAttribute('stroke-width',solid?1:key==='phantom'?3:1.35);
      p.setAttribute('fill',solid?'currentColor':'none');
      svg.append(p);
    }
    parent.append(svg);
    return svg;
  }
  function print(mark,before,prev,next,play,aperture,polygon){
    const a=before.box;
    const pose=(v,offset,r=a)=>{
      const [x,y,pitch,yaw,roll,scale,height=1]=v;
      const left=r.left-a.left+(r.width-a.width)/2+x*r.width/100;
      const top=r.top-a.top+(r.height-a.height)/2+y*r.height/100;
      return {offset,transform:'perspective(1040px) translate('+left+'px,'+top+'px) rotateX('+pitch+'deg) rotateY('+yaw+'deg) rotateZ('+roll+'deg) scale('+
        scale*r.width/a.width+','+scale*height*r.height/a.height+')'};
    };
    // At either side of the asynchronous handoff link the first paint to
    // the actual double-sided print. No copy of the GL buffer is needed.
    const opening=(key,u)=>'polygon('+polygon(aperture(key,u,true,1.33))+')';
    const settle='cubic-bezier(.34,.12,.38,1)';
    const wing=(key,ms,arriving)=>{
      const art=ornament(mark,key),drift=key==='slash'?13:key==='neko'?-11:0;
      const frames=[
        {opacity:0,transform:'translateX('+drift+'%) scale(1.14)'},
        {opacity:1,transform:'translateX(0%) scale(1.015)'},
        {opacity:0,transform:'translateX(0%) scale(.96)'}
      ];
      play(art,'edition-'+(arriving?'catch':'cast'),arriving?frames:frames.reverse(),ms,'linear');
    };
    return {
      release(ms){
        const [swing]=cut[prev]||cut.standard;
        play(mark,'edition-cast-print',[pose(home,0),pose(swing,.42),pose(float,1)],ms,settle);
        wing(prev,ms,false);
      },
      catch(now,ms){
        const [,tilt,brake]=cut[next]||cut.standard;
        mark.append(now.copy);
        play(mark,'edition-image-pair',[pose(float,0),pose(tilt,.36,now.box),pose(brake,.74,now.box),pose(home,1,now.box)],ms,settle);
        const frames=Array.from({length:15},(_,i)=>({clipPath:opening(next,i/14),offset:i/14}));
        play(now.copy,'edition-new',frames,ms*.81,'cubic-bezier(.35,.11,.42,1)');
        play(before.copy,'edition-old',[{opacity:1,offset:0},{opacity:1,offset:.777},{opacity:0,offset:.91},{opacity:0,offset:1}],ms,'linear');
        wing(next,ms,true);
      }
    };
  }
  return {print};
})();
