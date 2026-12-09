importScripts('../vendor/unicorn_x86.js');
let engine, fixture, calculate;
self.onmessage=async ({data})=>{
  try{
    if(data.type==='load'){
      const {loadFixture,route}=await import('./route.mjs');
      const {unzip,hash,snapshotHash}=await import('./data.mjs');
      const raw=await unzip(data.file,5207996);
      if(await hash(raw)!==snapshotHash)throw new Error('지원하는 CE 1.0.2 경로 기록과 다릅니다.');
      engine=await MUnicorn();fixture=loadFixture(raw);calculate=route;
      postMessage({type:'ready',id:data.id});return;
    }
    if(!fixture)throw new Error('계산 기록을 먼저 연결하세요.');
    const result=calculate(engine,fixture,data.unit,data.plan);
    postMessage({type:'result',id:data.id,result});
  }catch(err){postMessage({type:'error',id:data.id,message:err.message||String(err)});}
};
