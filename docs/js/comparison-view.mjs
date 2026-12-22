// A saved layout may still contain walls from the original map. Count these exactly
// as in the placement list, even when a user placed a new wall on the same tile.
export function comparisonLayout(board, current, pinned){
  const {referenceWalls,facilities}=board.data;
  const count=current.plan.length+referenceWalls.length-current.removedWalls.length;
  const result={count,pinned:false,identical:false,title:''};
  if(!pinned)return result;
  const walls=referenceWalls.filter(tile=>!pinned.removedWalls.includes(tile));
  const total=pinned.plan.length+walls.length;
  if(!total)return result; // Older files could pin an empty layout.
  const kind=walls.length?9:pinned.plan[0][1];
  const name=pinned.plan.every(p=>p[1]===kind)?facilities[kind].name:'시설';
  const identical=total===count&&walls.every(tile=>board.kind[tile]===9)&&
    pinned.plan.every(([tile,kind])=>board.kind[tile]===kind);
  return {count,pinned:true,identical,title:'비교용 배치 · '+name+' '+total+'개'};
}

// Use the search worker's comparison. The number of new tiles is not a distance delta.
export function routeSummary(line,context){
  const visible=!!line&&(context.pinned||context.count>0);
  const origin=context.pinned?'고정한 배치':'시설 없음';
  const label=context.pinned?'고정한 배치의 경로':'시설이 없을 때의 경로';
  const view={visible,label,dashes:false,note:'',detail:''};
  if(!line)return view;
  if(line.pending||line.error){
    view.note=line.pending?'경로 계산 중':'경로 계산 실패';
    return view;
  }
  const steps=r=>r?(r.tiles.length-1)+'칸':'도달 불가';
  const now=steps(line.result),before=steps(line.baseline);
  const change=line.change;
  view.note=now;
  if(!visible||!change)return view;
  view.dashes=!!line.baseline&&['changed','blocked'].includes(change.status);
  const path=origin+' '+before+' → 현재 '+now;
  switch(change.status){
    case 'blocked':
      view.note=path+' · '+line.blocked;
      break;
    case 'unreachable':
      view.note='두 배치 모두 도달 불가 · '+line.blocked;
      break;
    case 'opened':
      view.note=path;
      view.highlight='현재 '+now;
      break;
    case 'same':
      view.note=context.identical?'고정한 배치와 현재 배치가 같습니다.':now+' 유지 · 경로 변화 없음';
      break;
    case 'changed': {
      const changes=[];
      if(change.added)changes.push('새로 지나는 타일 '+change.added+'칸');
      if(change.removed)changes.push('더 이상 지나지 않는 타일 '+change.removed+'칸');
      if(!changes.length)changes.push('통과 순서 변경');
      if(change.delta===0){
        view.highlight=now+' 유지';
        view.note=view.highlight+' · '+changes[0];
      }else{
        view.highlight='현재 '+now;
        view.note=path;
        view.detail=changes.join(' · ');
      }
      break;
    }
  }
  return view;
}
