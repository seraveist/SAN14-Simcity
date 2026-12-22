import {normalizeUnit} from './mobility.mjs?v=11';

// A replaceable trap may be legal terrain for itself. It is never a new user action.
export function choices(board,tile) {
  const {allowed}=board.constructionAt(tile);
  return board.kind[tile]?allowed.filter(kind=>kind!==board.kind[tile]):allowed;
}

export function activate(state,line) {
  state.origin=null;
  state.active=line?.slot??-1;
  if(line)state.newUnit=normalizeUnit(line.unit);
}

// Route recovery only keeps inputs. Results must reflect any intervening facility edits.
export function removeLine(state,line) {
  const index=state.lines.indexOf(line);
  if(index<0)return;
  const {slot,from,to,color,unit}=line;
  const selected=slot===state.active;
  state.deleted={index,selected,line:{slot,from,to,color,unit:normalizeUnit(unit)}};
  state.lines.splice(index,1);
  state.origin=null;
  if(selected)activate(state,state.lines[Math.min(index,state.lines.length-1)]);
}

export function recoverLine(state) {
  if(!state.deleted)return null;
  const {line,index,selected}=state.deleted;
  state.deleted=null;
  state.lines.splice(index,0,line);
  state.origin=null;
  if(selected||state.active===-1)activate(state,line);
  return line;
}
