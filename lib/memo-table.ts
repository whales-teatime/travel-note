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
      // A single pasted column has no tabs. Separate it from ordinary prose.
    if(lines[i].startsWith('\u2063')){rows.push([lines[i].slice(1)]);continue}
    if(!lines[i].includes('\t')){flush();blocks.push(lines[i]);continue}
      rows.push(lines[i].split('\t'));
    }else rows.push([...row,cell]);
  }
  flush();
  return blocks;
}
