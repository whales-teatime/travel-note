'use client';

import { useState, useRef, useEffect } from 'react';
import { NotebookPen, Backpack, Package, AlignLeft, Plus, Minus, X, Check, Undo2 } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { tr, useLanguage } from '@/lib/i18n';
import type { TripNotebook } from '@/lib/plan-store';
import './notebook.css';
import { MemoEditor } from './memo';

const empty:TripNotebook = {memo:'',packing:[],stock:[]};
type Section = keyof TripNotebook;
type Props = {
  planId: string|null;
  book?: TripNotebook;
  editable: boolean;
  saving: boolean;
  onChange: (value:TripNotebook)=>void;
  onSave: ()=>void;
};

const packingKey=(id:string|null)=>'route-note-packing:'+(id??'draft');
export function moveDraftPacking(id:string){
  try{
    const saved=localStorage.getItem(packingKey(null));
    if(saved)localStorage.setItem(packingKey(id),saved);
    localStorage.removeItem(packingKey(null));
  }catch{ /* Local storage may be unavailable. */ }
}
function readChecks(key:string):string[]{
  try{
    const data=JSON.parse(localStorage.getItem(key)??'[]');
    if(Array.isArray(data))return data.filter(id=>typeof id==='string');
  }catch{ /* Keep the checklist usable in memory. */ }
  return [];
}
export function NotebookButton({planId,book=empty,editable,saving,onChange,onSave}:Props){
  const {language}=useLanguage();
  const t=(ko:string,en:string)=>tr(language,ko,en);
  const [open,setOpen]=useState(false);
  const [page,setPage]=useState<Section>('packing');
  const [draft,setDraft]=useState({packing:'',stock:''});
  const input=useRef<HTMLInputElement>(null);
  const pending=page!=='memo'&&!!draft[page].trim()&&book[page].length<100;
  const [undo,setUndo]=useState<{page:Section;name:string;before:TripNotebook}|null>(null);
  const key=packingKey(planId);
  const [checked,setChecked]=useState<string[]>([]);
  const [temporary,setTemporary]=useState(false);
  useEffect(()=>{
    const refresh=()=>setChecked(readChecks(key));
    const sync=(event:StorageEvent)=>{if(event.key===key||event.key===null)refresh()};
    refresh();
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[key]);
  // A legacy list can contain several items with the same name.
  const seen=new Map<string,number>();
  const ids=book.packing.map(({id,name})=>{
    if(id)return id;
    const n=seen.get(name)??0;
    seen.set(name,n+1);
    return 'legacy:'+n+':'+name;
  });
  const packed=ids.filter(id=>checked.includes(id)).length;
  const toggle=(id:string)=>{
    const next=checked.includes(id)?checked.filter(x=>x!==id):[...checked,id].slice(-200);
    setChecked(next);
    try{
      localStorage.setItem(key,JSON.stringify(next));
      setTemporary(false);
    }catch{setTemporary(true)}
  };
  const total=book.packing.length;
  const pages=[
    {id:'packing',title:t('준비물','Packing'),Icon:Backpack},
    {id:'stock',title:t('재고','Supplies'),Icon:Package},
    {id:'memo',title:t('메모','Notes'),Icon:AlignLeft},
  ] as const;
  const update=(patch:Partial<TripNotebook>)=>{
    setUndo(null);
    onChange({...book,...patch});
  };
  const add=()=>{
    if(!editable||page==='memo'||book[page].length>=100)return;
    const name=draft[page].trim();
    if(!name)return;
    if(page==='packing')update({packing:[{name,id:crypto.randomUUID()},...book.packing]});
    else update({stock:[{name,count:1},...book.stock]});
    setDraft({...draft,[page]:''});
    input.current?.focus();
    input.current?.closest('section')?.querySelector('ul')?.scrollTo(0,0);
  };
  const count=(i:number,value:number)=>update({stock:book.stock.map((item,j)=>i===j?{...item,count:Math.max(0,Math.min(9999,value))}:item)});
  const name=t('여행 메모','Trip notes');
  return <>
    <button className="book-launch" onClick={()=>setOpen(true)}><NotebookPen/>{name}
    </button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className={page==='memo'?'trip-book writing-open':'trip-book'} initialFocus={false}>
        <header><DialogTitle><NotebookPen/>{name}</DialogTitle>
          {!editable&&<DialogDescription>{t('보기 전용','View only')}</DialogDescription>}</header>
        <nav>{pages.map(({id,title,Icon})=><button key={id} aria-pressed={page===id} onClick={()=>setPage(id)}><Icon/>{title}</button>)}</nav>
        {page==='memo'?<div className="book-writing">
          <MemoEditor large readOnly={!editable} value={book.memo} onChange={memo=>update({memo})}/>
          <small>{book.memo.length} / 5000</small>
        </div>:<section key={page}>
          {page==='packing'&&total>0&&<div className="book-progress">
            <span>{temporary?t('일시 저장','Session only'):t('내 준비물','My packing')}</span>
            <progress value={packed} max={total} aria-label={t('준비한 짐','Packed')}/>
            {packed===total?t('모두 챙겼어요!','All packed!'):t(packed+' / '+total+'개 준비',packed+' / '+total+' packed')}
          </div>}
          {editable&&(book[page].length>=100?<small>{t('최대 100개까지 추가할 수 있어요.','Limit reached (100 items).')}</small>:
            <div className="book-add">
              <input ref={input} maxLength={80} autoComplete="off" enterKeyHint="done" aria-label={t('항목 이름','Item name')}
                placeholder={page==='packing'?t('준비물 추가','Add item'):t('물품 추가','Add supply')}
                value={draft[page]} onChange={e=>setDraft({...draft,[page]:e.target.value})}
                onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();add()}}}/>
              <button onClick={add} aria-label={t('추가','Add')} disabled={!draft[page].trim()}><Plus/></button>
            </div>)}
          {undo?.page===page&&<button className="book-undo" onClick={()=>update(undo.before)}><Undo2/>{t('삭제 취소','Undo delete')} · <span>{undo.name}</span></button>}
          <ul>
            {!book[page].length&&<li className="book-empty">{page==='packing'?<Backpack/>:<Package/>}
              {page==='packing'?t('준비물 없음','No items'):t('물품 없음','No supplies')}
            </li>}
            {book[page].map((item,i)=><li key={i}>
              { !('count' in item)?<button className="book-check" aria-pressed={checked.includes(ids[i])}
                onClick={()=>toggle(ids[i])}>
                <i>{checked.includes(ids[i])&&<Check/>}</i><span>{item.name}</span></button>
              :<><span>{item.name}</span><div className="book-stepper" data-empty={item.count===0}>
                {editable&&<button aria-label={item.name+t(' 줄이기',' decrease')} disabled={!item.count} onClick={()=>count(i,item.count-1)}><Minus/></button>}
                <input aria-label={item.name+t(' 수량',' quantity')} inputMode="numeric" maxLength={4} readOnly={!editable} value={item.count}
                  onFocus={e=>e.target.select()} onClick={e=>{if(!item.count)e.currentTarget.select()}} onChange={e=>count(i,Number(e.target.value.replace(/[^0-9]/g,'').slice(0,4)))}/>
                {editable&&<button aria-label={item.name+t(' 늘리기',' increase')} disabled={item.count===9999} onClick={()=>count(i,item.count+1)}><Plus/></button>}
              </div></>}
              {editable&&<button className="book-remove" aria-label={item.name+t(' 삭제',' remove')} onClick={()=>{
                onChange({...book,[page]:book[page].filter((_,j)=>j!==i)});
                setUndo({before:book,page,name:item.name});
              }}><X/></button>}
            </li>)}
          </ul>
        </section>}
        <footer>
          {pending&&<small>{t('＋로 항목을 추가해 주세요.','Tap + to add the item.')}</small>}
          <button onClick={()=>setOpen(false)}>{t('닫기','Close')}</button>
          {editable&&<button disabled={saving||pending} onClick={()=>{setOpen(false);onSave()}}>{t('계획 저장','Save plan')}</button>}
        </footer>
      </DialogContent>
    </Dialog>
  </>
}
