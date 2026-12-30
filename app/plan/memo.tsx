'use client';

import { useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react';
import { AlignLeft, Table2, Undo2, Plus, Minus, Maximize2, Minimize2 } from 'lucide-react';
import { useLanguage, tr } from '@/lib/i18n';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { clipboardRows, columnLabel, placeCells, readSheet, writeSheet } from '@/lib/memo-table';
import { useMemoKeys, listEdit, setBullet } from './memo-keys';
import './memo.css';

function Grid({rows}:{rows:string[][]}){
  return <div className="memo-scroll"><table><tbody>
    {rows.map((row,j)=><tr key={j}>{row.map((cell,k)=><td key={k}>{cell}</td>)}</tr>)}
  </tbody></table></div>
}

export function MemoContent({value}:{value:string}){
  const {note,rows}=useMemo(()=>readSheet(value),[value]);
  const {language}=useLanguage();
  const [wide,setWide]=useState(false);
  const label=tr(language,'메모 크게 보기','Expand note');
  return <div className="memo-content">
    <button type="button" className="memo-read-expand" aria-label={label} title={label} onClick={()=>setWide(true)}><Maximize2/></button>
    <Dialog open={wide} onOpenChange={setWide}>
      <DialogContent className="memo-screen memo-reader" initialFocus={false}>
        <DialogTitle>{tr(language,'메모','Note')}</DialogTitle>
        {note&&<div className="memo-prose">{note}</div>}
        {rows.length>0&&<Grid rows={rows}/>}
      </DialogContent>
    </Dialog>
    {note&&<div className="memo-prose">{note}</div>}
    {rows.length>0&&<Grid rows={rows}/>}
  </div>
}

type Props={value:string;onChange:(value:string)=>void;readOnly?:boolean;large?:boolean};
export function MemoEditor({value,onChange,readOnly,large}:Props){
  const {language}=useLanguage();
  const t=(ko:string,en:string)=>tr(language,ko,en);
  const {note,rows}=useMemo(()=>readSheet(value),[value]);
  const [mode,setMode]=useState<'both'|'table'|null>(null);
  const [warning,setWarning]=useState(false);
  const [selection,select]=useState([0,0]);
  const [undo,setUndo]=useState<{rows:string[][];at:number[]}|null>(null);
  const sheet=useRef<HTMLDivElement>(null);
  const width=rows.reduce((n,row)=>Math.max(n,row.length),1);
  const r=Math.min(selection[0],Math.max(0,rows.length-1)),c=Math.min(selection[1],width-1);
  const title=large?t('여행 메모','Trip notes'):t('메모','Note');
  const table=t('표','Table');
  const keys=useMemoKeys(value,raw=>{setUndo(null);setWarning(false);onChange(raw)},readOnly);
  const update=(text:string,cells:string[][],group='',restore?:{start:number;end:number;cell?:string})=>{
    const raw=writeSheet({note:text,rows:cells});
    if(raw.length>5000){setWarning(true);return false}
    setWarning(false);keys.save(raw,group,restore);
    return true;
  };
  const pendingFocus=useRef<number[]|null>(null);
  const focus=(i:number,j:number)=>{
    pendingFocus.current=[i,j];
    select([i,j]);
  };
  useLayoutEffect(()=>{
    if(pendingFocus.current){
      const [i,j]=pendingFocus.current;pendingFocus.current=null;
      const el=sheet.current?.querySelector<HTMLTextAreaElement>('[data-cell="'+i+'-'+j+'"]');
      el?.focus({preventScroll:true});el?.select();el?.scrollIntoView({block:'nearest',inline:'nearest'});
    }
  });
  const replace=(cells:string[][],i:number,j:number)=>{
    if(!update(note,cells))return;
    setUndo({rows,at:[r,c]});focus(i,j);
  };
  const resize=(axis:'row'|'col',remove:boolean)=>{
    if(axis==='row'){
      const next=rows.slice();
      if(remove)next.splice(r,1);
      else next.splice(r+1,0,Array(width).fill(''));
      replace(next,remove?Math.max(0,Math.min(r,next.length-1)):r+1,c);
    }else{
      if(remove&&width===1){replace([],0,0);return}
      const next=rows.map(row=>{
        const copy=row.slice();
        if(remove)copy.splice(c,1);
        else if(copy.length>c)copy.splice(c+1,0,'');
        return copy.length?copy:[''];
      });
      replace(next,r,remove?Math.min(c,width-2):c+1);
    }
  };
  const paste=(event:ClipboardEvent<HTMLTextAreaElement>,i:number,j:number)=>{
    if(readOnly)return;
    const raw=event.clipboardData.getData('text/plain');
    if(!raw)return;
    event.preventDefault();
    if(raw.length>10002){setWarning(true);return}
    const patch=clipboardRows(raw);
    if(patch.length*(j+1)>10000){setWarning(true);return}
    replace(placeCells(rows,patch,i,j),i,j);
  };
  const tools=[
    ['row',false,t('행 추가','Add row')],['row',true,t('행 삭제','Delete row')],
    ['col',false,t('열 추가','Add column')],['col',true,t('열 삭제','Delete column')],
  ] as const;
  // Avoid expanding a sparse imported table to millions of blank inputs.
  const compact=width*rows.length>5000;
  const expand=t('메모 크게 보기','Expand note');
  const zoom=t('표 크게 보기','Expand table');
  const editor=<div ref={keys.root} className={'memo-editor '+(large||mode?'memo-full':'memo-field')}>
    <div className="memo-panes">
      <div className="memo-pane memo-left">
        <div className="memo-head"><AlignLeft/>{t('메모','Note')}
          {!readOnly&&<select className="memo-bullet" aria-label={t('말머리','List style')} defaultValue="" onChange={e=>{
            const el=keys.root.current?.querySelector<HTMLTextAreaElement>('.memo-left textarea');
            const style=e.currentTarget.value;
            e.currentTarget.value='';
            if(!el||!style)return;
            keys.remember(el);
            const change=setBullet(note,el.selectionStart,el.selectionEnd,style);
            update(change.text,rows,'',change);
          }}>
            <option disabled value="">{t('말머리','List')}</option>
            <option value="•">• {t('기본','Bullet')}</option>
            <option value="▸">▸ {t('삼각형','Triangle')}</option>
            <option value="→">→ {t('화살표','Arrow')}</option>
            <option value="☐">☐ {t('할 일','To do')}</option>
            <option value="☑">☑ {t('완료','Done')}</option>
            <option value="1.">1. {t('번호','Numbered')}</option>
            <option value="none">{t('말머리 제거','Remove')}</option>
          </select>}
          {!mode&&<button type="button" aria-label={expand} title={expand} onClick={()=>setMode('both')}><Maximize2/>{t('크게 보기','Expand')}</button>}
        </div>
        <Textarea aria-label={title} readOnly={readOnly} rows={3} value={note}
          onSelect={e=>keys.remember(e.currentTarget)}
          onKeyDown={e=>{
            const change=keys.key(e);
            if(change)update(change.text,rows,'',change);
          }}
          onChange={e=>{
            const el=e.currentTarget, input=e.nativeEvent as InputEvent;
            const at=el.selectionStart-1;
            if(!input.isComposing&&input.inputType==='insertText'&&input.data===' '&&at>=0){
              const change=listEdit(el.value.slice(0,at)+el.value.slice(at+1),at,at,' ');
              if(change){update(change.text,rows,'',change);return}
            }
            const typing=keys.typing(e);
            if(update(el.value,rows,typing.group))typing.after();
          }}/>
      </div>
      <div className="memo-pane memo-right" ref={sheet}>
        <div className="memo-head"><Table2/>{table}
          {!readOnly&&undo&&<button type="button" onClick={()=>{
            if(update(note,undo.rows)){focus(undo.at[0],undo.at[1]);setUndo(null)}
          }}><Undo2/>{t('되돌리기','Undo')}</button>}
          {!readOnly&&!rows.length&&<button type="button" onClick={()=>replace([['',''],['','']],0,0)}>
            <Plus/>{t('표 만들기','New table')}</button>}
          {!mode&&<button type="button" className="sheet-expand" title={zoom} aria-label={zoom} onClick={()=>setMode('table')}><Maximize2/></button>}
        </div>
        {readOnly?<Grid rows={rows}/>:<>
            {rows.length>0&&<div className="sheet-tools">
              {tools.map(([axis,remove,label])=><button key={label} type="button" title={label} aria-label={label}
                onClick={()=>resize(axis,remove)} data-remove={remove}>
                {remove?<Minus/>:<Plus/>}{axis==='row'?t('행','Row'):t('열','Col')}
              </button>)}
            </div>}
            <div className="memo-scroll sheet-grid">
              <table aria-label={table}>
                <thead><tr><th aria-label={table}/>{Array.from({length:width},(_,j)=><th key={j} scope="col" data-current={j===c}>{columnLabel(j)}</th>)}</tr></thead>
                <tbody>{(rows.length?rows:[['']]).map((row,i)=><tr key={i}>
                  <th scope="row" data-current={i===r}>{i+1}</th>
                  {Array.from({length:compact?row.length:width},(_,j)=><td key={j} data-active={i===r&&j===c}>
                    <textarea aria-label={columnLabel(j)+(i+1)} data-cell={i+'-'+j} rows={1} spellCheck={false}
                      placeholder={!rows.length?t('셀 붙여넣기','Paste cells'):undefined} value={row[j]??''} onFocus={()=>select([i,j])}
                      onSelect={e=>keys.remember(e.currentTarget)}
                      onChange={e=>{
                        const typing=keys.typing(e);
                        if(update(note,placeCells(rows,[[e.target.value]],i,j),typing.group))typing.after();
                      }}
                      onPaste={e=>paste(e,i,j)}
                      onKeyDown={e=>{
                        const change=keys.key(e);
                        if(change)update(note,placeCells(rows,[[change.text]],i,j),'',change);
                        if(e.nativeEvent.isComposing||e.key==='Process'||e.altKey||e.ctrlKey||e.metaKey)return;
                        const step=e.shiftKey?-1:1;
                        if(e.key==='Enter'){
                          e.preventDefault();
                          if(rows[i+step])focus(i+step,compact?Math.min(j,rows[i+step].length-1):j);
                          else if(rows.length&&step>0)resize('row',false);
                        }
                        if(e.key==='Tab'){
                          const end=compact?row.length:width;
                          const dest=j+step<0?i-1:j+step>=end?i+1:i;
                          if(!rows[dest])return;
                          e.preventDefault();focus(dest,dest===i?j+step:step>0?0:(compact?rows[dest].length:width)-1);
                        }
                      }}/>
                  </td>)}
                </tr>)}</tbody>
              </table>
            </div>
          </>}
      </div>
    </div>
    {warning&&<output>{t('메모와 표를 합쳐 5,000자까지 저장할 수 있어요.','Notes and table are limited to 5,000 characters combined.')}</output>}
  </div>

  return <>
    {!mode&&editor}
    <Dialog open={!!mode} onOpenChange={open=>{if(!open)setMode(null)}}>
      <DialogContent className="memo-screen" initialFocus={false} showCloseButton={false}>
        <div className="screen-bar">
          <DialogTitle>{mode==='table'?table:title}</DialogTitle>
          <button type="button" onClick={()=>setMode(mode==='table'?'both':'table')}>
            {mode==='table'?<AlignLeft/>:<Table2/>}{mode==='table'?t('함께 보기','Show both'):t('표만 보기','Table only')}
          </button>
          <button type="button" onClick={()=>setMode(null)}><Minimize2/>{t('접기','Collapse')}</button>
        </div>
        <div className="screen-body" data-table={mode==='table'}>{mode&&editor}</div>
      </DialogContent>
    </Dialog>
  </>
}
