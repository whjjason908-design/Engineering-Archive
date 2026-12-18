/* A little foley bench shared by the browser and the offline film mixer.
   No samples, sound files, downloads, microphone or persistent settings. */
'use strict';
const ArchiveSound=(()=>{
  // Produce a dry impulse at the requested rate. r() is deterministic, so a
  // dial tooth has the same grain when revisiting the same station.
  function synth(world,event,step=0,rate=24000){
    const tau=Math.PI*2,pi=Math.PI,fall=event==='return',seat=event==='land',
      tick=event==='tooth',tap=event==='touch';
    const out=new Float32Array(Math.ceil(rate*(tick?.18:event==='chime'?1.3:.86)));
    let last=0,seed=(5381+step*11261)>>>0;
    for(const ch of world+event)seed=(Math.imul(seed,33)+ch.charCodeAt(0))>>>0;
    const rnd=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const ratio=fall?.783:seat?.892:1;
    const play=(offset,length,hit,decay,fn)=>{
      const start=Math.round(offset*rate),n=Math.min(out.length-start,Math.ceil(length*rate));
      if(n<3)return;
      const attack=Math.max(1,hit*rate),end=Math.min(.032*rate,n*.37);
      for(let i=0;i<n;i++){
        const x=i/n,a=Math.min(1,i/attack,(n-1-i)/end);
        out[start+i]+=a*a*(3-2*a)*Math.exp(-x*decay)*fn(i/rate,x);
      }
      last=Math.max(last,start+n);
    };
    const ring=(at,hz,len,vol,glide=1,hit=.002,decay=5.4,bloom=0)=>{
      let phase=0;
      play(at,len,hit,decay,(t,x)=>{
        phase+=tau*hz*ratio*(1+(glide-1)*x)/rate;
        return vol*(Math.sin(phase)+bloom*Math.sin(phase*2.007)*Math.exp(-x*7));
      });
    };
    const rasp=(at,len,vol,lo,hi,hit=.004,decay=3,flutter=0)=>{
      let top=0,base=0;
      const a=1-Math.exp(-tau*lo/rate),b=1-Math.exp(-tau*hi/rate);
      play(at,len,hit,decay,(t,x)=>{
        top+=b*(rnd()*2-1-top);base+=a*(top-base);
        const ripple=flutter?(.67+.22*Math.sin(t*flutter*tau)+.11*Math.sin(t*1051)):1;
        return (top-base)*ripple*vol;
      });
    };
    const tapWood=(at,f,level)=>{
      ring(at,f,.114,.15*level,.72,.0008,6,.23);
      ring(at,f*2.325,.052,.122*level,.93,.001);
      rasp(at,.034,.365*level,550,5800,.0012,6);
    };
    const leaf=(at,v,k=1)=>{
      // Soft tension, then the shorter rustle of the loose edge.
      rasp(at,.291*k,.128*v,760,3720,.054,2.1,59);
      rasp(at+.046*k,.173*k,.143*v,270,1392,.039,2.74,33);
      rasp(at+.113*k,.147*k,.057*v,1530,6370,.027,2.36,83);
      for(let j=0;j<8;j++)rasp(at+(.035+j*.019+rnd()*.016)*k,.014,.042*v,1900,6100,.003);
    };
    const droplet=(at,hz,v)=>{
      ring(at,hz,.112,.163*v,2.28,.0045,4.8,.081);
      ring(at+.013,hz*1.408,.072,.042*v,1.88,.003,5);
    };
    const note=[293.665,329.628,369.994,440,493.883,587.33][Math.abs(step)%6];
    if(event==='stamp'){
      tapWood(.002,148,1.14);ring(.002,99,.131,.19,.73,.002);
      rasp(0,.102,.244,250,1220,.0038,5.8);tapWood(.079,275,.48);
      rasp(.093,.059,.077,1760,7110);
    }else if(event==='chime'){
      for(const [k,v] of [[1,.106],[2.003,.037],[3.014,.017],[5.11,.007]])
        ring(0,note*k,1.23/Math.sqrt(k),v,1,.014,5);
    }else if(event==='flip'){
      leaf(0,.85,.81);rasp(.053,.21,.17,90,720,.073,1.84);tapWood(.2,316,.36);
    }else if(tick){
      if(world==='revival'){
        tapWood(0,253+(step%3)*31,.85);
        ring(.003,836,.083,.071,.98,.0018);
        tapWood(.023,321,.35);rasp(.024,.062,.093,670,4500,.003,4);
      }else if(world==='cyberpunk'){
        tapWood(.002,197,.65);ring(0,1701,.08,.072,.96,.001);
        ring(.02,893,.113,.042,1.044);rasp(.014,.041,.18,1218,7301,.001);
      }else if(world==='paper')leaf(0,.72,.63);
      else if(world==='reload')droplet(.002,note,.74);
      else if(world==='viridian')ring(0,note*1.5,.16,.109,.998,.003,4,.5);
      else tapWood(.002,652,.59);
    }else switch(world){
      case 'standard':
        leaf(0,.68,.96);tapWood(seat?.081:.022,205,seat?1.07:.53);
        if(!seat)rasp(.076,.211,.132,220,985,.018,2.8,60);break;
      case 'paper':
        leaf(.002,1.19,seat?.68:1.32);
        if(seat||fall){tapWood(.064,224,.321);rasp(.022,.152,.244,160,790,.024,3.51)}
        else leaf(.104,.618,.866);
        break;
      case 'phantom':
        if(seat||fall){
          tapWood(0,145,.878);ring(.006,170,.126,.09,.39,.007);
          rasp(.001,.104,.225,370,2420,.0022);break;
        }
        // A perforation parts in short, irregular fibres.
        for(let j=0;j<28;j++){
          const x=j/28,k=1-Math.abs(.55-x);
          rasp(.268*x+.006*rnd(),.015+rnd()*.021,k*(.23+.21*rnd()),360+x*500,2500+2400*rnd(),.0018,3);
        }
        rasp(.001,.353,.19,590,2604,.1,1.94,96);
        tapWood(.256,310,.47);break;
      case 'reload':
        rasp(0,.648,.255,57,748,.09,3.78,10);
        if(seat){droplet(.01,246,.76);droplet(.06,424,.48)}
        else {droplet(.027,317,.82);droplet(.077,176,.83);droplet(.227,474,.38)}
        ring(.015,seat?587:440,.557,.065,.973,.015);break;
      case 'revival':
        tapWood(.001,209,.86);rasp(.018,.19,.14,1404,5390,.004,5.4,69);
        if(seat)ring(.035,601,.201,.055,1.019,.007);break;
      case 'viridian':
        // A bowed overtone follows a short string impulse.
        for(const n of [1,2.003,3.011,4.026,6.074])
          ring(.002,n*note,.778/Math.pow(n,.34),.163/Math.pow(n,1.24),.992,.003,4.9);
        rasp(.001,.093,.082,157,1658,.0024);ring(.019,note*.5,.53,.074,.98,.046);break;
      case 'slash':
        rasp(0,.125,.37,281,1883,.038,2);rasp(.033,.135,.28,1300,5412,.029,2.2);
        ring(.017,seat?734:408,.131,.077,seat?.6:1.72,.007);
        tapWood(.097,396,.666);break;
      case 'cyberpunk':
        ring(0,102,.25,.151,seat?.54:1.784,.016,4,.48);
        ring(.009,897,.184,.046,seat?.603:1.448,.022);
        rasp(.002,.22,.179,347,3141,.033,3.3,124);tapWood(.128,185,.91);break;
      case 'neko':
        ring(.012,note*1.5,.152,.105,seat?.769:1.398,.009,4,.13);
        ring(.084,seat?554:739.989,.346,.088,1.047,.009,5,.33);
        tapWood(0,246,.452);break;
      case 'dragon':
        if(tap){
          droplet(.001,352,.89);ring(.041,note*1.79,.286,.082,1.072,.011,4.14,.1);
          if(step===2)ring(.134,880,.491,.087,1.01,.008,3.84,.11);
        }else if(seat||fall){
          tapWood(.009,137,.65);ring(.014,189,.198,.128,.59,.009);
          ring(.099,587.33,.494,.073,.986,.017,4.65,.075);
        }else{
          droplet(.005,276,.85);droplet(.089,433,.552);
          ring(.045,369.994,.44,.048,1.065,.02);
        }
        break;
      default:tapWood(.002,361,.65);
    }
    return out.slice(0,last);
  }
  // An explicit opt-in applies to this page only. Apart from a single
  // acknowledgement, nothing plays without a deliberate 3D interaction.
  let active=false,ctx=null,lastAt=-200,stopper=0;
  const table=new Map(),voices=new Set();
  function silence(){
    clearTimeout(stopper);
    for(const v of voices){v.onended=null;try{v.stop();v.disconnect()}catch{}}
    voices.clear();table.clear();
    const previous=ctx;ctx=null;
    if(previous&&previous.state!=='closed')previous.close().catch(()=>{});
  }
  function set(enable,world){
    if(!enable){active=false;silence();return}
    if(active)return;
    active=true;lastAt=-200;
    play(world,'land',0,.54);
  }
  function play(world,event,step=0,strength=1){
    if(!active||document.hidden||Studio.quiet()||Studio.prefs.quality==='flat')return;
    const now=performance.now(),tooth=event==='tooth';
    if(now-lastAt<(tooth?42:68)||voices.size>=4)return;
    lastAt=now;
    try{
      if(!ctx||ctx.state==='closed')ctx=new AudioContext({latencyHint:'interactive'});
      const local=ctx;
      if(local.state==='suspended')local.resume().catch(()=>{});
      step=Math.abs(step|0)%6;
      const key=world+':'+event+':'+step;
      let buffer=table.get(key);
      if(!buffer){
        const pcm=synth(world,event,step);
        buffer=local.createBuffer(1,pcm.length,24000);
        buffer.copyToChannel(pcm,0);
        table.set(key,buffer);
        if(table.size>18)table.delete(table.keys().next().value);
      }
      const source=local.createBufferSource(),gain=local.createGain();
      source.buffer=buffer;
      gain.gain.value=.332*Math.min(1,Math.max(.24,strength));
      source.connect(gain);gain.connect(local.destination);
      voices.add(source);
      source.onended=()=>{voices.delete(source);gain.disconnect();source.disconnect()};
      source.start();
      clearTimeout(stopper);
      stopper=setTimeout(silence,3200);
    }catch{active=false;silence()}
  }
  function hit(s,event,step=s.choice,level=1){
    if(!active||s.idle||s.paused||s.waiting||s.auto)return;
    play(s.style,event,step,level);
  }
  if(typeof document!=='undefined'){
    window.addEventListener('pagehide',silence);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)silence()});
  }
  return {synth,hit,set,get enabled(){return active}};
})();
