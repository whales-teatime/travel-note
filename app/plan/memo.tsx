'use client';

import { useState, type ClipboardEvent } from 'react';
import { AlignLeft, Table2, Pencil, Check } from 'lucide-react';
import { useLanguage, tr } from '@/lib/i18n';
import { Textarea } from '@/components/ui/textarea';
import { memoBlocks, splitMemo, joinMemo } from '@/lib/memo-table';
import './memo.css';

function Grid({value}:{value:string}){
  return <div className="memo-scroll"><table><tbody>
    {memoBlocks(joinMemo('',value)).flatMap(block=>typeof block==='string'?[[block]]:block).map((row,j)=>
      <tr key={j}>{row.map((cell,k)=><td key={k}>{cell}</td>)}</tr>)}
  </tbody></table></div>
}

export function MemoContent({value}:{value:string}){
  const {note,grid}=splitMemo(value);
  return <div className="memo-content">
    {note&&<div className="memo-prose">{note}</div>}
    {grid&&<Grid value={grid}/>}
  </div>
}

type Props={value:string;onChange:(value:string)=>void;readOnly?:boolean;large?:boolean};
export function MemoEditor({value,onChange,readOnly,large}:Props){
  const {language}=useLanguage();
  const t=(ko:string,en:string)=>tr(language,ko,en);
  const [editing,setEditing]=useState(false),[warning,setWarning]=useState(false);
  // Keep raw table edits stable while a row or quote is still incomplete.
  const [draft,setDraft]=useState<{raw:string;grid:string;note:string}|null>(null);
  const {note,grid}=draft?.raw===value?draft:splitMemo(value);
  const title=large?t('여행 메모','Trip notes'):t('메모','Note');
  const table=t('표','Table');
  const update=(text:string,cells:string)=>{
    const raw=joinMemo(text,cells);
    if(raw.length>5000){setWarning(true);return false}
    setWarning(false);setDraft({raw,note:text,grid:cells});onChange(raw);
    return true;
  };
  const paste=(event:ClipboardEvent<HTMLTextAreaElement>,right:boolean)=>{
    if(readOnly)return;
    const raw=event.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n');
    const spreadsheet=raw.includes('\t')||/<table[\s>]/i.test(event.clipboardData.getData('text/html'));
    if(!raw||(!right&&!spreadsheet))return;
    event.preventDefault();
    const {selectionStart:start,selectionEnd:end}=event.currentTarget;
    const cells=raw.replace(/\n$/,'');
    const next=right?grid.slice(0,start)+cells+grid.slice(end):grid?grid+'\n'+cells:cells;
    if(update(note,next))setEditing(false);
  };
  return <div className={'memo-editor '+(large?'memo-full':'memo-field')}>
    <div className="memo-panes">
      <div className="memo-pane memo-left">
        <div className="memo-head"><AlignLeft/>{t('메모','Note')}</div>
        <Textarea aria-label={title} readOnly={readOnly} rows={3} value={note} onPaste={e=>paste(e,false)}
          onChange={e=>update(e.target.value,grid)}/>
      </div>
      <div className="memo-pane memo-right">
        <div className="memo-head"><Table2/>{table}
          {!readOnly&&grid&&<button type="button" onClick={()=>setEditing(!editing)}>
            {editing?<><Check/>{t('완료','Done')}</>:<><Pencil/>{t('수정','Edit')}</>}
          </button>}
        </div>
        {grid&&(!editing||readOnly)?<Grid value={grid}/>:<Textarea aria-label={table} rows={3} readOnly={readOnly}
          placeholder={readOnly?'':t('셀 붙여넣기','Paste cells')} value={grid}
          onPaste={e=>paste(e,true)} onChange={e=>{setEditing(true);update(note,e.target.value)}}/>}
      </div>
    </div>
    {warning&&<output>{t('메모와 표를 합쳐 5,000자까지 저장할 수 있어요.','Notes and table are limited to 5,000 characters combined.')}</output>}
  </div>
}
