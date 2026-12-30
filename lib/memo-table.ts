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
