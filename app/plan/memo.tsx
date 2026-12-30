'use client';

import { useState, type ClipboardEvent } from 'react';
import { Table2, Pencil } from 'lucide-react';
import { useLanguage, tr } from '@/lib/i18n';
import { Textarea } from '@/components/ui/textarea';
import { memoBlocks } from '@/lib/memo-table';
import './memo.css';

export function MemoContent({value}:{value:string}){
  return <div className="memo-content">{memoBlocks(value).map((block,i)=>
    typeof block==='string'?<div key={i}>{block}</div>:
    <div className="memo-scroll" key={i}><table><tbody>
      {block.map((row,j)=><tr key={j}>{row.map((cell,k)=><td key={k}>{cell}</td>)}</tr>)}
    </tbody></table></div>)}</div>
}

type Props={value:string;onChange:(value:string)=>void;placeholder?:string;readOnly?:boolean;large?:boolean};
export function MemoEditor({value,onChange,placeholder,readOnly,large}:Props){
  const {language}=useLanguage();
  const t=(ko:string,en:string)=>tr(language,ko,en);
  const [editing,setEditing]=useState(false),[warning,setWarning]=useState(false);
  const tabular=value.includes('\t')||value.includes('\u2063');
  const preview=tabular&&(!editing||readOnly);
  const limit=5000;
  const title=large?t('여행 메모','Trip notes'):t('메모','Note');
  const paste=(event:ClipboardEvent<HTMLTextAreaElement>)=>{
    const raw=event.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n');
    const {selectionStart:start,selectionEnd:end}=event.currentTarget;
    const before=value.slice(0,start),after=value.slice(end);
    const column=raw&&!raw.includes('\t')&&/<table[\s>]/i.test(event.clipboardData.getData('text/html'));
    const grid=column||raw.includes('\t');
    const cells=raw.replace(/\n$/,'').replace(/^/gm,column?'\u2063':'');
    const next=grid?before+(before&&!before.endsWith('\n')?'\n':'')+cells+
      (after&&!after.startsWith('\n')?'\n':'')+after:before+raw+after;
    if(next.length>limit){event.preventDefault();setWarning(true);return}
    if(!grid)return;
    event.preventDefault();setWarning(false);onChange(next);setEditing(false);
  };
  return <div className={'memo-editor '+(large?'memo-full':'memo-field')}>
    <div className="memo-head">
      {!large&&<span>{title}</span>}
      {tabular&&!readOnly&&<button type="button" onClick={()=>setEditing(!editing)}>
        {preview?<><Pencil/>{t('내용 수정','Edit text')}</>:<><Table2/>{t('표로 보기','View table')}</>}
      </button>}
    </div>
    {preview?<MemoContent value={value}/>:<Textarea aria-label={title} readOnly={readOnly} rows={2}
      value={value} maxLength={limit} placeholder={placeholder} onPaste={paste}
      onChange={e=>{setWarning(false);onChange(e.target.value)}}/>}
    {warning&&<output>{t('5,000자를 넘어 붙여넣지 못했어요. 범위를 줄여 주세요.','Too long to paste. Select fewer cells (5,000 characters max).')}</output>}
    {!readOnly&&large&&<small>{t('엑셀에서 복사한 셀은 표로 보여요.','Paste cells from Excel to make a table.')}</small>}
  </div>
}
