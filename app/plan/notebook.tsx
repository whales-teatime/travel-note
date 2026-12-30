'use client';

import { useState, useRef } from 'react';
import { NotebookPen, Backpack, Package, AlignLeft, Plus, Minus, X, Check, Undo2 } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { tr, useLanguage } from '@/lib/i18n';
import type { TripNotebook } from '@/lib/plan-store';
import './notebook.css';

const empty:TripNotebook = {memo:'',packing:[],stock:[]};
type Section = keyof TripNotebook;
type Props = {
  book?: TripNotebook;
  editable: boolean;
  saving: boolean;
  onChange: (value:TripNotebook)=>void;
  onSave: ()=>void;
};

export function NotebookButton({book=empty,editable,saving,onChange,onSave}:Props){
  const {language}=useLanguage();
  const t=(ko:string,en:string)=>tr(language,ko,en);
  const [open,setOpen]=useState(false);
  const [page,setPage]=useState<Section>('packing');
  const [draft,setDraft]=useState({packing:'',stock:''});
  const input=useRef<HTMLInputElement>(null);
  const pending=page!=='memo'&&!!draft[page].trim()&&book[page].length<100;
  const [undo,setUndo]=useState<{page:Section;name:string;before:TripNotebook}|null>(null);
  const packed=book.packing.filter(item=>item.done).length;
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
    if(page==='packing')update({packing:[{name,done:false},...book.packing]});
    else update({stock:[{name,count:1},...book.stock]});
    setDraft({...draft,[page]:''});
    input.current?.focus();
    input.current?.closest('section')?.querySelector('ul')?.scrollTo(0,0);
  };
  const count=(i:number,value:number)=>update({stock:book.stock.map((item,j)=>i===j?{...item,count:Math.max(0,Math.min(9999,value))}:item)});
  const name=t('여행 메모','Trip notes');
  return <>
    <button className="book-launch" onClick={()=>setOpen(true)}><NotebookPen/>{name}
      {total>0&&<b>{packed}/{total}</b>}
    </button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="trip-book" initialFocus={false}>
        <header><DialogTitle><NotebookPen/>{name}</DialogTitle>
          <DialogDescription>{editable?t('계획을 열 수 있는 사람에게 보여요.','Visible to everyone who can view this plan.'):t('보기 전용','View only')}</DialogDescription></header>
        <nav>{pages.map(({id,title,Icon})=><button key={id} aria-pressed={page===id} onClick={()=>setPage(id)}><Icon/>{title}</button>)}</nav>
        {page==='memo'?<div className="book-writing">
          <textarea aria-label={name} maxLength={5000} placeholder={t('예약 시간, 장보기 목록, 잊지 말아야 할 것들…','Reservations, shopping lists, reminders…')} readOnly={!editable} value={book.memo} onChange={e=>update({memo:e.target.value})}/>
          <small>{book.memo.length} / 5000</small>
        </div>:<section key={page}>
          {page==='packing'&&total>0&&<div className="book-progress">
            <progress value={packed} max={total} aria-label={t('준비한 짐','Packed')}/>
            {packed===total?t('모두 챙겼어요!','All packed!'):t(packed+' / '+total+'개 준비',packed+' / '+total+' packed')}
          </div>}
          {editable&&(book[page].length>=100?<small>{t('최대 100개까지 추가할 수 있어요.','Limit reached (100 items).')}</small>:
            <div className="book-add">
              <input ref={input} maxLength={80} autoComplete="off" enterKeyHint="done" aria-label={t('항목 이름','Item name')}
                placeholder={page==='packing'?t('챙길 물건 추가 · 여권, 충전기','Add an item, e.g. passport'):t('물품 추가 · 생수, 종이컵','Add supplies, e.g. water')}
                value={draft[page]} onChange={e=>setDraft({...draft,[page]:e.target.value})}
                onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();add()}}}/>
              <button onClick={add} aria-label={t('추가','Add')} disabled={!draft[page].trim()}><Plus/></button>
            </div>)}
          {undo?.page===page&&<button className="book-undo" onClick={()=>update(undo.before)}><Undo2/>{t('삭제 취소','Undo delete')} · <span>{undo.name}</span></button>}
          <ul>
            {!book[page].length&&<li className="book-empty">{page==='packing'?<Backpack/>:<Package/>}
              {page==='packing'?t('아직 준비물이 없어요.','No packing items yet.'):t('등록한 물품이 없어요.','No supplies yet.')}
            </li>}
            {book[page].map((item,i)=><li key={i}>
              {'done' in item?<button className="book-check" aria-pressed={item.done} disabled={!editable}
                onClick={()=>update({packing:book.packing.map((row,j)=>i===j?{...row,done:!row.done}:row)})}>
                <i>{item.done&&<Check/>}</i><span>{item.name}</span></button>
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
