/* Motion Lab 08 · An idle wall can refile itself. The clock has no
   knowledge of card contents and no access to the system's idle time. */
'use strict';
const WallIdle=(()=>{
  let ready=false,delay=0,timer=0,last=0,disabled=false,quality=null;
  let composing=false,dragging=false;
  const pressed=new Set();
  function stop(){
    clearTimeout(timer);timer=0;
  }
  function eligible(pending=false){
    if(!delay||disabled||document.hidden||!document.hasFocus()||(!pending&&Space.active())||Studio.changing||Studio.quiet())return false;
    if(S.offline||S.route!=='wall'||!S.cards.length||S.selected.size||S.detailId||S.detailPending||S.draft||S.stale)return false;
    if(pressed.size||dragging||composing||!window.getSelection()?.isCollapsed)return false;
    const focus=document.activeElement;
    if(focus?.isContentEditable||focus?.matches('input,textarea,select,[role="textbox"]'))return false;
    if($('layer').childElementCount||$('main').inert||document.querySelector('dialog[open],#lab-loading,.ea-progress,.m-shot,[aria-busy="true"]:not(#lab-space),#lab-shade'))return false;
    const wall=$('wall-scroll'),search=$('search');
    return Space.room(wall)&&search&&search.value.trim()===S.query.trim();
  }
  function due(){
    timer=0;
    if(!delay||disabled)return;
    const remaining=last+delay-performance.now();
    if(remaining>1){timer=setTimeout(due,Math.ceil(remaining));return}
    if(eligible())Space.stow();
  }
  function activity(){
    if(!ready||!delay||disabled||document.hidden||Space.active())return;
    last=performance.now();
    // pointermove can fire hundreds of times per second. Update a timestamp
    // and let one deadline recheck it, without churning timers or reading layout.
    if(!timer&&document.hasFocus())timer=setTimeout(due,delay);
  }
  function sync(){
    if(!ready)return;
    const prefs=Studio.prefs;
    const ms=prefs.quality==='flat'||Studio.quiet()||prefs.idle==='off'?0:Number(prefs.idle)*1000;
    if(ms===delay&&quality===prefs.quality)return;
    quality=prefs.quality;delay=Number.isFinite(ms)?ms:0;
    disabled=false;stop();activity();
  }
  // Never retry failed graphics unattended. An explicit quality change or a
  // successful user-initiated scene can enable automatic stow again.
  function block(){disabled=true;stop()}
  function visible(){
    stop();pressed.clear();dragging=composing=false;
    if(!document.hidden&&document.hasFocus())activity();
    else Space.leaveIdle();
  }
  function init(){
    if(ready)return;
    ready=true;
    const on=(el,type,fn)=>el.addEventListener(type,fn,{capture:true,passive:true});
    on(window,'blur',e=>{if(e.target===window)visible()});
    on(window,'focus',e=>{if(e.target===window)visible()});
    on(document,'visibilitychange',visible);
    on(document,'pointerdown',e=>{pressed.add(e.pointerId);activity()});
    for(const type of ['pointerup','pointercancel','lostpointercapture'])
      on(document,type,e=>{pressed.delete(e.pointerId);activity()});
    on(document,'pointermove',e=>{
      if(e.pointerType==='mouse'&&!e.buttons)pressed.delete(e.pointerId);
      activity();
    });
    on(document,'compositionstart',()=>{composing=true;activity()});
    on(document,'compositionend',()=>{composing=false;activity()});
    on(document,'dragstart',e=>{
      dragging=true;activity();
      // A file handed to Windows cancels the HTML drag, so no DOM
      // dragend is guaranteed. Keep the idle timer eligible afterwards.
      setTimeout(()=>{if(e.defaultPrevented){dragging=false;activity();}});
    });
    for(const type of ['drop','dragend'])on(document,type,()=>{dragging=false;activity()});
    for(const type of ['keydown','keyup','focusin','focusout','input','change','wheel','scroll','click','dragover','selectionchange'])
      on(document,type,activity);
    sync();
  }
  return {init,sync,activity,block,canShow:()=>eligible(true),started:()=>{stop();disabled=false}};
})();
