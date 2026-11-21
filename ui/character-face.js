'use strict';
(()=>{
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 const finite=(n,fallback=0)=>Number.isFinite(n)?n:fallback;
 // Work in head-local coordinates, preserve alpha, and composite eyelid ink
 // inside the feature mask instead of drawing strokes across the whole face.
 function warpFaceFeature(a,output,feature,amount,kind,smile=0){
  const [hx,hy]=a.headBox,w=a.canvas.width,h=a.canvas.height;
  const src=a.facePixels.data,dst=output.data;
  const reference=a.spec.eyes?.find(e=>Array.isArray(e)&&e[0]===feature.center[0]&&e[1]===feature.center[1]);
  const cx=feature.center[0]-hx,cy=feature.center[1]-hy;
  const rx=feature.rx??reference?.[2],ry=feature.ry??reference?.[3],angle=finite(feature.angle);
  if(!(rx>0&&ry>0)||!Number.isFinite(cx+cy+rx+ry))return;
  const co=Math.cos(angle),si=Math.sin(angle),pad=kind==='eye'?Math.max(6,ry*.85):7;
  const radius=Math.ceil(Math.hypot(rx+pad,ry+pad));
  const x0=Math.max(0,Math.floor(cx-radius)),x1=Math.min(w-1,Math.ceil(cx+radius));
  const y0=Math.max(0,Math.floor(cy-radius)),y1=Math.min(h-1,Math.ceil(cy+radius));
  function sample(x,y,k){
   x=clamp(x,0,w-1);y=clamp(y,0,h-1);
   const ix=Math.floor(x),iy=Math.floor(y),jx=Math.min(w-1,ix+1),jy=Math.min(h-1,iy+1),fx=x-ix,fy=y-iy;
   return (src[(iy*w+ix)*4+k]*(1-fx)+src[(iy*w+jx)*4+k]*fx)*(1-fy)+(src[(jy*w+ix)*4+k]*(1-fx)+src[(jy*w+jx)*4+k]*fx)*fy;
  }
  const skin=[];
  if(kind==='eye')for(let row=0;row<3;row++)for(let col=-4;col<=4;col++){
   const u=col*rx/4,v=ry+4+row*3,x=cx+u*co-v*si,y=cy+u*si+v*co;
   const rgb=[sample(x,y,0),sample(x,y,1),sample(x,y,2)];
   if(sample(x,y,3)>240&&Math.min(...rgb)>145&&rgb[0]>=rgb[1]*.97&&rgb[0]>=rgb[2]*.98)skin.push({u,v,rgb});
  }
  function skinAt(u,v,k){let sum=0,weight=0;for(const p of skin){const t=1/(30+(p.u-u)**2+(p.v-v)**2);sum+=p.rgb[k]*t;weight+=t;}return weight?sum/weight:sample(cx-si*(ry+6),cy+co*(ry+6),k);}
  const eyeIndex=(a.eyes||[]).indexOf(feature);
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
   const dx=x-cx,dy=y-cy,u=dx*co+dy*si,v=-dx*si+dy*co;
   if(Math.abs(u)>=rx)continue;
   const contour=Math.sqrt(Math.max(0,1-(u/rx)**2)),inner=ry*contour,outer=(ry+pad)*contour;
   if(inner<.15||Math.abs(v)>=outer)continue;
   let mapped;
   if(kind==='eye'){
    const close=clamp(amount,0,1),open=1-close,center=inner*.12*close,half=inner*open;
    const top=-inner*1.06,bottom=inner*1.02,edge=2.4;
    if(v<top-edge||v>bottom+edge)continue;
    // The inner edge of DeepSeek's eyes sits under the slanted fringe.
    // Keep that artwork, rather than replacing it with sampled cheek colors.
    const t=u/rx;
    const fringe=a.spec.id==='deepseek'?(eyeIndex===0?(-1.10+.95*clamp((t+.25)/1.25,0,1)):(-.15-.95*clamp((t+.8)/1.1,0,1))):-1.12;
    const occlusion=clamp((v/ry-fringe)*ry/1.3,0,1);
    const mask=clamp((v-top+edge)/edge,0,1)*clamp((bottom+edge-v)/edge,0,1)*clamp((rx-Math.abs(u))/2,0,1)*occlusion;
    const visible=open<.04?0:clamp((half-Math.abs(v-center))/.9,0,1);
    const originalV=open<.04?0:(v-center)/Math.max(open,.04);
    const sx=cx+u*co-originalV*si,sy=cy+u*si+originalV*co;
    const lid=-inner*open+inner*.12*close+close*1.5*(1-t*t);
    const ink=clamp(1-Math.abs(v-lid)/.85,0,1)*Math.min(1,close*2),lidColor=[89,68,80];
    const i=(y*w+x)*4;
    for(let k=0;k<3;k++){const color=skinAt(u,v,k)*(1-visible)+sample(sx,sy,k)*visible;dst[i+k]=Math.round(src[i+k]*(1-mask)+(color*(1-ink)+lidColor[k]*ink)*mask);}
    continue;
   }else{
    const scale=1+clamp(amount,0,1)*.65,innerOut=Math.min(outer-.5,inner*scale);
    const shifted=v+smile*1.5*(u/rx)**2;
    if(shifted < -innerOut)mapped=-inner+(shifted+innerOut)*(outer-inner)/(outer-innerOut);
    else if(shifted>innerOut)mapped=inner+(shifted-innerOut)*(outer-inner)/(outer-innerOut);
    else mapped=shifted/scale;
   }
   const sx=cx+u*co-mapped*si,sy=cy+u*si+mapped*co;
   const feather=clamp((outer-Math.abs(v))/Math.max(1.5,pad*.45),0,1)*clamp((rx-Math.abs(u))/2,0,1);
   const i=(y*w+x)*4;
   // Keep the source silhouette/alpha exactly; change only color inside the art.
   for(let k=0;k<3;k++)dst[i+k]=Math.round(src[i+k]*(1-feather)+sample(sx,sy,k)*feather);
  }
 }
 function face(a,blink,mouth,settings={},channels={}){
  if(a.spec.faceVisible===false)return;
  const smile=clamp(Math.max(settings.expression==='happy'?1:0,finite(channels.smile)),0,1);
  const sad=clamp(Math.max(settings.expression==='sad'?1:0,finite(channels.sad)),0,1);
  // Preserve original painted eyes until pose-specific eyelid artwork is verified.
   // Generic iris compression and sampled skin caused visible half-blink artifacts.
   const closure=0,opening=clamp(finite(mouth),0,1);
  const eyes=a.spec.eyesVisible===false?[]:(a.eyes||[]);
  const mouthVisible=a.spec.mouthVisible!==false&&Array.isArray(a.spec.mouth)&&a.spec.mouth.every(Number.isFinite);
  const key=[Math.round(closure*35),Math.round(opening*30),Math.round(smile*20),Math.round(sad*20)].join(':');
  if(a.lastFace===key)return;
  a.lastFace=key;a.draws=(a.draws||0)+1;
  const c=a.ctx,[hx,hy]=a.headBox,w=a.canvas.width,h=a.canvas.height;
  if(!a.facePixels){c.clearRect(0,0,w,h);c.drawImage(a.source,hx,hy,w,h,0,0,w,h);a.facePixels=c.getImageData(0,0,w,h);}
  const out=c.createImageData(w,h);out.data.set(a.facePixels.data);
  if(closure>.001)for(const e of eyes)warpFaceFeature(a,out,e,closure,'eye');
  if(mouthVisible&&(opening>.001||smile>.001||sad>.001)){
   const [x,y,angle]=a.spec.mouth;
   const p=window.WORKSPACE_POSE_RIG_DATA?.[a.spec.id]?.[a.spec.poseIndex]?.mouth;
   warpFaceFeature(a,out,{center:[x,y],rx:p?.rx??16,ry:p?.ry??6,angle},opening,'mouth',smile-sad);
  }
  c.putImageData(out,0,0);
 }
 window.CharacterFaceRenderer={draw:face};
})();
