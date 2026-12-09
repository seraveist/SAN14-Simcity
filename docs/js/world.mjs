import {Board} from './board.mjs';
import {W, size} from './data.mjs';

export const maxRoutes = 5;
export const colors = ['#924614','#176977','#643f98','#a02b52','#32652e'];
export const defaultBuilder = 3;
export function openWorld(source) {
  const areas = Array.from({length:501}, () => ({name:'지역 밖', valid:false, center:0, cap:0}));
  for (const [id,name,center,cap] of source.regions) areas[id] = {name,center,cap,valid:true};
  const tiles = [];
  for (const [count,terrain,area,scenery] of source.runs) {
    for (let i=0; i<count; i++) tiles.push([terrain,area,0,0,0,scenery]);
  }
  if (tiles.length !== size) throw new Error('지도 크기를 확인하세요.');
  for (const [tile,kind] of source.landmarks) tiles[tile][3] = kind;
  for (const tile of source.referenceWalls) tiles[tile][3] = 9;
  const cities = areas.filter(a => a.valid && tiles[a.center][3] === 1);
  const initial = ['광릉','수춘','건업'];
  const builder = (city,force) => ({name:city,city,force,allowed:Array(18).fill(true),relations:Array(256).fill(true)});
  const builders = [...initial.map((c,i)=>builder(c,i+1)),builder('공통 방어 측',0),
    ...cities.filter(c=>!initial.includes(c.name)).map((c,i)=>builder(c.name,i+4))];
  return new Board({publicWorld:true,areas,tiles,builders,cities,referenceWalls:source.referenceWalls,facilities:source.facilities,
    terrain_names:source.terrain,bounds:[0,0,W-1,W-1]});
}
export function cityAt(data,tile) {
  const cell=data.tiles[tile];
  return cell?.[3]===1 ? data.areas[cell[1]].center : null;
}
export function passable(data,tile) {
  const cell=data.tiles[tile];
  return Number.isInteger(tile) && !!cell && cell[1]!==0 && (cell[0]>=1 && cell[0]<=18 || cell[0]===24);
}
export function validateRoutes(data,routes) {
  if (!Array.isArray(routes) || routes.length>maxRoutes) throw new Error('경로는 최대 5개입니다.');
  const keys=new Set();
  for (const item of routes) {
    if (!Array.isArray(item) || item.length!==2) throw new Error('경로 형식을 확인하세요.');
    const [from,to]=item, key=from+'-'+to;
    if (!Number.isInteger(from) || cityAt(data,from)!==from || !passable(data,to) || from===to || keys.has(key))
      throw new Error('경로의 출발 도시와 목표 타일을 확인하세요.');
    keys.add(key);
  }
  return routes.map(r => [...r]);
}
