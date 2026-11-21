'use strict';
(()=>{
 const D=window.WORKSPACE_TOUCH_CALIBRATION_DATA;if(!D)return;
 let overrides={};try{overrides=JSON.parse(localStorage.getItem(D.storageKey)||'{}');}catch{}
 function inside(x,y,e){const[cx,cy,rx,ry,r=0]=e,dx=x-cx,dy=y-cy,c=Math.cos(r),s=Math.sin(r);return ((dx*c+dy*s)/rx)**2+((-dx*s+dy*c)/ry)**2<=1;}
 function dist(x,y,e){const[cx,cy,rx,ry,r=0]=e,dx=x-cx,dy=y-cy,c=Math.cos(r),s=Math.sin(r);return ((dx*c+dy*s)/rx)**2+((-dx*s+dy*c)/ry)**2;}
 function zonesFor(id,index){const row=D.data[id]?.[index];if(!row)return null;return {...row.zones,...overrides[id+':'+index]};}
 function hit(id,index,x,y){const row=D.data[id]?.[index],z=zonesFor(id,index);if(!row||!Number.isFinite(x)||!Number.isFinite(y))return null;
  // Order by normalised distance, not area: large torso zones (chest) contain smaller
  // ones (waist) and a centre point must always resolve to its own zone.
  const match=Object.entries(z).filter(([k,e])=>Array.isArray(e)&&e.length===5&&inside(x,y,e)).sort((a,b)=>dist(x,y,a[1])-dist(x,y,b[1]));
  if(match.length)return {part:match[0][0],label:D.labels[match[0][0]]};
  // Hidden / covered mouth must not fall through to a guessed mouth region.
  const legacy=window.WorkspaceTouchErogenous?.hit(id,index,x,y);
  if(legacy?.part==='mouth'||legacy?.part==='foot-left'||legacy?.part==='foot-right')return {part:'outfit',label:'衣装'};
  return null;
 }
 function setOverrides(value){if(!value||typeof value!=='object'||Array.isArray(value))throw Error('校准数据格式错误');const clean={};for(const [key,row]of Object.entries(value)){const[id,n]=key.split(':');if(!D.data[id]?.[Number(n)]||!row||typeof row!=='object'||Array.isArray(row))throw Error('姿态不存在：'+key);clean[key]={};for(const[part,e]of Object.entries(row)){if(!D.labels[part]||(e!==null&&(!Array.isArray(e)||e.length!==5||!e.every(Number.isFinite)||e[0]<0||e[0]>1024||e[1]<0||e[1]>1536||e[2]<=0||e[3]<=0||e[2]>512||e[3]>768||Math.abs(e[4])>Math.PI)))throw Error('区域参数错误：'+key+'/'+part);clean[key][part]=e;}}localStorage.setItem(D.storageKey,JSON.stringify(clean));overrides=clean;return clean;}
 addEventListener('storage',e=>{if(e.key===D.storageKey)try{overrides=JSON.parse(e.newValue||'{}');}catch{}});
 window.WorkspaceTouchCalibration={hit,zonesFor,inside,setOverrides,getOverrides:()=>JSON.parse(JSON.stringify(overrides)),inspect:()=>({poses:Object.values(D.data).flat().filter(Boolean).length,labels:D.labels,overrides:Object.keys(overrides).length})};
})();
