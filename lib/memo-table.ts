// Excel supplies plain TSV alongside HTML. Store only text, never clipboard markup.
export function memoBlocks(value:string) {
  const blocks:(string|string[][])[]=[];
  let rows:string[][]=[];
  function flush(){
    if(rows.length)blocks.push(rows);
    rows=[];
  }
  const lines=value.split('\n');
  for(let i=0;i<lines.length;i++){
    // A single pasted column has no tabs. Separate it from ordinary prose.
    if(lines[i].startsWith('\u2063')){rows.push([lines[i].slice(1)]);continue}
    if(!lines[i].includes('\t')&&!lines[i].startsWith('"')){
      flush();blocks.push(lines[i]);continue;
    }
    const start=i,row:string[]=[];
    let cell='',quoted=false,hasTab=false;
    for(let j=0;j<lines[i].length;j++){
      const c=lines[i][j];
      if(quoted&&c==='"'&&lines[i][j+1]==='"'){cell+='"';j++}
      else if(c==='"'&&quoted)quoted=false;
      else if(c==='"'&&!cell)quoted=true;
      else if(c==='\t'&&!quoted){row.push(cell);cell='';hasTab=true}
      else cell+=c;
      if(quoted&&j===lines[i].length-1&&i+1<lines.length){
        do{cell+='\n';i++}while(!lines[i]&&i+1<lines.length);
        j=-1;
      }
    }
    if(quoted||!hasTab){
      i=start;
      if(!lines[i].includes('\t')){flush();blocks.push(lines[i]);continue}
      rows.push(lines[i].split('\t'));
    }else rows.push([...row,cell]);
  }
  flush();
  return blocks;
}

export function splitMemo(value:string){
  const notes:string[]=[],tables:string[]=[];
  for(const block of memoBlocks(value)){
    if(typeof block==='string')notes.push(block);
    else tables.push(block.map(row=>row.length===1?row[0]:row.map(cell=>/[\t\n"]/.test(cell)?'"'+cell.replaceAll('"','""')+'"':cell).join('\t')).join('\n'));
  }
  return {note:notes.join('\n'),grid:tables.join('\n')};
}

// Keep the existing TSV storage format so older plans and clients still work.
export function joinMemo(note:string,grid:string){
  if(!grid)return note;
  const lines=grid.split('\n');
  let quoted=false;
  const table=lines.map(line=>{
    const continued=quoted;
    if(!continued&&!line.includes('\t')&&(!line.startsWith('"')||line.endsWith('"')))return '\u2063'+line;
    for(let j=0;j<line.length;j++){
      if(line[j]!=='"')continue;
      if(quoted&&line[j+1]==='"'){j++;continue}
      if(quoted||j===0||line[j-1]==='\t')quoted=!quoted;
    }
    return line;
  }).join('\n');
  return note?note+'\n'+table:table;
}

export type SheetMemo={note:string;rows:string[][]};

// Keep simple notes and normal rectangular TSV readable by previous clients.
// Tag ambiguous content (literal tabs in notes, single empty cells, etc.).
const prefix='\u2063sheet:1:';
export function readSheet(value:string):SheetMemo {
  if(value.startsWith(prefix)){
    try{
      const [note,rows]=JSON.parse(value.slice(prefix.length));
      if(typeof note==='string'&&Array.isArray(rows)&&rows.every(row=>Array.isArray(row)&&row.length&&row.every((cell:unknown)=>typeof cell==='string'))){
        return {note,rows};
      }
    }catch{ /* Treat malformed markers as existing text. */ }
  }
  const note:string[]=[],rows:string[][]=[];
  for(const block of memoBlocks(value)){
    if(typeof block==='string')note.push(block);
    else rows.push(...block);
  }
  return {note:note.join('\n'),rows};
}

export function writeSheet({note,rows}:SheetMemo){
  const safe=!/[\t\u2063]/.test(note)&&!/(^|\n)"/.test(note)
    &&rows.every(row=>!row[0].startsWith('\u2063')&&(row.length>1||!/[\t\n"]/.test(row[0])));
  if(!safe)return prefix+JSON.stringify([note,rows]);
  const table=rows.map(row=>row.length===1?'\u2063'+row[0]:
    row.map(cell=>/[\t\n"]/.test(cell)?'"'+cell.replaceAll('"','""')+'"':cell).join('\t')).join('\n');
  return note&&table?note+'\n'+table:note||table;
}

export function clipboardRows(raw:string){
  const text=raw.replace(/\r\n?/g,'\n').replace(/\n$/,'');
  const rows:string[][]=[];
  let row:string[]=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'&&quoted&&text[i+1]==='"'){cell+='"';i++}
    else if(c==='"'&&quoted)quoted=false;
    else if(c==='"'&&!cell&&/^"(?:[^"]|"")*"(?:[\t\n]|$)/.test(text.slice(i)))quoted=true;
    else if(!quoted&&(c==='\n'||c==='\t')){
      row.push(cell);cell='';
      if(c==='\n'){rows.push(row);row=[]}
    }else cell+=c;
  }
  rows.push([...row,cell]);
  return rows;
}

export function placeCells(rows:string[][],patch:string[][],r:number,c:number){
  const next=rows.slice();
  patch.forEach((cells,i)=>{
    const row=next[r+i]?.slice()??[];
    while(row.length<c)row.push('');
    cells.forEach((cell,j)=>{row[c+j]=cell});
    next[r+i]=row;
  });
  return next;
}

export function columnLabel(index:number):string{
  return (index>=26?columnLabel(Math.floor(index/26)-1):'')+String.fromCharCode(65+index%26);
}
