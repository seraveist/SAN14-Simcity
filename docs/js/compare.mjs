// Compare the actual routes returned by the CE search. Length alone misses lateral detours.
export function compareRoutes(before,after){
  if(!before||!after)return {status:before?'blocked':after?'opened':'unreachable'};
  const a=new Set(before.tiles),b=new Set(after.tiles);
  const added=after.tiles.filter(t=>!a.has(t)).length,removed=before.tiles.filter(t=>!b.has(t)).length;
  const changed=!!(added||removed||before.tiles.some((t,i)=>t!==after.tiles[i]));
  return {status:changed?'changed':'same',delta:after.tiles.length-before.tiles.length,added,removed};
}
export function changeText({status,delta,added,removed}){
  switch(status){
    case 'blocked':return '새로 차단됨';
    case 'opened':return '통행 가능해짐';
    case 'unreachable':return '계속 도달 불가';
    case 'same':return '변화 없음';
    default:{
      const distance=delta===0?'칸 수 동일':(delta>0?'+':'')+delta+'칸';
      const detail=added?'새로 통과 '+added+'칸':removed?'제외 '+removed+'칸':'순서 변경';
      return distance+' · '+detail;
    }
  }
}
export function sameBlocks(a,b){
  return a.size===b.size&&[...a].every(t=>b.has(t));
}
