import {useLayoutEffect, useRef, type KeyboardEvent, type ChangeEvent} from 'react';

const item=/^( *)([-•◦▪▸→☐☑]|\d+\.) /;
const shortcuts:Record<string,string>={'-':'•','*':'•','+':'•','>':'▸','->':'→','[]':'☐','[ ]':'☐','[x]':'☑'};
export function setBullet(text:string,start:number,end:number,style:string){
  const head=text.slice(0,start).lastIndexOf('\n')+1;
  const stop=text.indexOf('\n',Math.max(start,end-1));
  const block=text.slice(head,stop<0?text.length:stop);
  let caret=start;
  const next=block.split('\n').map((line,i)=>{
    const old=line.match(item)?.[0]??line.match(/^ */)![0];
    const indent=line.match(/^ */)![0];
    const prefix=style==='none'?'':indent+(style==='1.'?(i+1)+'.':style)+' ';
    if(!i)caret=head+prefix.length+Math.max(0,start-head-old.length);
    return prefix+line.slice(old.length);
  }).join('\n');
  return {text:text.slice(0,head)+next+text.slice(head+block.length),start:start===end?caret:head,end:start===end?caret:head+next.length};
}
function marker(depth:number,style='•'){
  if(!'-•◦▪'.includes(style))return '  '.repeat(depth)+style+' ';
  return '  '.repeat(depth)+'•◦▪'[depth%3]+' ';
}

export function listEdit(text:string,start:number,end:number,key:string,shift=false){
  if(key==='Enter')return; // Let the textarea insert a plain newline, even on empty bullets.
  const head=text.slice(0,start).lastIndexOf('\n')+1;
  const before=text.slice(head,start);
  const match=text.slice(head).match(item);
  const cut=(from:number,to:number,insert:string)=>{
    const pos=from+insert.length;
    return {text:text.slice(0,from)+insert+text.slice(to),start:pos,end:pos};
  };
  if(key===' '&&start===end){
    const token=before.trimStart();
    if(Object.hasOwn(shortcuts,token))
      return cut(head,start,marker(Math.floor((before.length-token.length)/2),shortcuts[token]));
  }
  if(!match)return;
  const depth=Math.floor(match[1].length/2);
  const content=head+match[0].length;
  if(key==='Tab'){
    const lines=text.slice(head).split('\n');
    const selected=text.slice(head,Math.max(start,end-1)).split('\n').length;
    let parent=Infinity,move=false,offset=head,delta=0,first=0;
    for(let i=0;i<lines.length;i++){
      const line=lines[i],m=line.match(item);
      const level=m?Math.floor(m[1].length/2):Infinity;
      if(i>=selected&&(!m||level<=parent))break;
      if(!m)parent=Infinity;
      else{
        if(level<=parent){
          parent=level;
          move=!shift||level>0;
        }
        if(move){
          const prefix=marker(level+(shift?-1:1),m[2]);
          const diff=prefix.length-m[0].length;
          if(!i)first=diff;
          if(offset<end)delta+=diff;
          lines[i]=prefix+line.slice(m[0].length);
        }
      }
      offset+=line.length+1;
    }
    const a=start===head?head:Math.max(head,start+first);
    return {text:text.slice(0,head)+lines.join('\n'),start:a,end:start===end?a:Math.max(a,end+delta)};
  }
  if(start<content||shift)return;
  if(key==='Backspace'&&start===content&&end===start)
    return cut(head,content,depth?marker(depth-1,match[2]):'');
}

type Field=HTMLTextAreaElement;
type Point={cell?:string;start:number;end:number};
type Step=Point & {raw:string};
const point=(el:Field):Point=>({cell:el.dataset.cell,start:el.selectionStart,end:el.selectionEnd});
export function useMemoKeys(value:string,commit:(raw:string)=>void,readOnly?:boolean){
  const root=useRef<HTMLDivElement>(null);
  const h=useRef({past:[] as Step[],future:[] as Step[],current:value,at:{start:0,end:0} as Point,
    restore:null as Point|null,group:'',time:0,caret:-1}).current;
  useLayoutEffect(()=>{
    if(h.current!==value){
      h.current=value;h.past=[];h.future=[];h.group='';h.restore=null;
    }
    const pos=h.restore;
    h.restore=null;
    if(!pos)return;
    const field=root.current?.querySelector<Field>(pos.cell?'[data-cell="'+pos.cell+'"]':'.memo-left textarea');
    field?.focus({preventScroll:true});
    field?.setSelectionRange(pos.start,pos.end);
  });
  function save(raw:string,group='',restore?:Point){
    const now=Date.now();
    if(raw!==value){
      if(!group||h.group!==group||now-h.time>900||h.caret!==h.at.start||h.at.start!==h.at.end){
        h.past.push({...h.at,raw:value});
        if(h.past.length>100)h.past.shift();
      }
      h.future=[];h.current=raw;h.time=now;h.group=group;
      h.restore=restore??null;
      commit(raw);
    }
  }
  function typing(e:ChangeEvent<Field>){
    const el=e.currentTarget,type=(e.nativeEvent as InputEvent).inputType;
    const group=['insertText','insertCompositionText','deleteContentBackward','deleteContentForward'].includes(type)?(el.dataset.cell??'note')+type:'';
    return {group,after:()=>{h.caret=el.selectionStart;h.at=point(el)}};
  }
  function key(e:KeyboardEvent<Field>){
    if(readOnly||e.nativeEvent.isComposing||e.key==='Process')return;
    const el=e.currentTarget;
    h.at=point(el);
    if((e.ctrlKey||e.metaKey)&&!e.altKey&&['z','y'].includes(e.key.toLowerCase())){
      e.preventDefault();e.stopPropagation();
      const redo=e.shiftKey||e.key.toLowerCase()==='y';
      const step=(redo?h.future:h.past).pop();
      if(step){
        (redo?h.past:h.future).push({...h.at,raw:value});
        h.current=step.raw;h.restore=step;h.group='';
        commit(step.raw);
      }
      return;
    }
    if(e.ctrlKey||e.metaKey)return;
    const {cell,start,end}=h.at;
    if(cell){
      if(e.altKey&&e.key==='Enter'){
        e.preventDefault();
        return {text:el.value.slice(0,start)+'\n'+el.value.slice(end),start:start+1,end:start+1,cell};
      }
    }else if(!e.altKey){
      const change=listEdit(el.value,start,end,e.key,e.shiftKey);
      if(change)e.preventDefault();
      return change;
    }
  }
  return {root,save,key,typing,remember:(el:Field)=>{h.at=point(el)}};
}
