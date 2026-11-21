'use strict';
// One indexed surface and one draw call: no independently composited strips or triangle clips.
window.WorkspaceRigMesh=class {
 constructor(parent,spec){
  this.canvas=document.createElement('canvas');this.canvas.className='rig-surface';this.canvas.width=1024;this.canvas.height=1536;
  // antialias off: the mesh is one full-rect sheet, silhouettes come from texture alpha, so MSAA only costs CPU under SwiftShader.
  const gl=this.canvas.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false,preserveDrawingBuffer:true});if(!gl)throw Error('WebGL unavailable');this.gl=gl;
  const compile=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
  const vs=compile(gl.VERTEX_SHADER,`attribute vec2 position;attribute vec2 texcoord;varying vec2 uv;void main(){uv=texcoord;gl_Position=vec4(position.x/512.-1.,1.-position.y/768.,0.,1.);}`);
  const fs=compile(gl.FRAGMENT_SHADER,`precision mediump float;varying vec2 uv;uniform sampler2D image;void main(){gl_FragColor=texture2D(image,uv);}`);
  const program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));this.program=program;gl.deleteShader(vs);gl.deleteShader(fs);gl.useProgram(program);
  const points=[],indices=[],nx=32,ny=64;for(let y=0;y<=ny;y++)for(let x=0;x<=nx;x++)points.push(x*1024/nx,y*1536/ny);for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){const i=y*(nx+1)+x;indices.push(i,i+1,i+nx+1,i+1,i+nx+2,i+nx+1);}
  this.skeleton=new window.WorkspaceSkeleton.Skeleton(spec.id,new Float32Array(points),spec.registration);this.debug=false;this.overlay=document.createElement('canvas');this.overlay.className='rig-surface rig-bones';this.overlay.width=1024;this.overlay.height=1536;this.overlay.style.zIndex=2;this.overlay.hidden=true;this.debugCtx=this.overlay.getContext('2d');
  this.buffers=[gl.createBuffer(),gl.createBuffer(),gl.createBuffer()];gl.bindBuffer(gl.ARRAY_BUFFER,this.buffers[0]);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(points),gl.DYNAMIC_DRAW);const loc=gl.getAttribLocation(program,'position');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.buffers[1]);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices),gl.STATIC_DRAW);this.count=indices.length;gl.bindBuffer(gl.ARRAY_BUFFER,this.buffers[2]);const uv=points.map((v,i)=>v/(i%2?1536:1024));gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(uv),gl.STATIC_DRAW);const uvLoc=gl.getAttribLocation(program,'texcoord');gl.enableVertexAttribArray(uvLoc);gl.vertexAttribPointer(uvLoc,2,gl.FLOAT,false,0,0);
  this.texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);this.uniforms=Object.fromEntries(['pivot','motion','secondary'].map(k=>[k,gl.getUniformLocation(program,k)]));parent.append(this.canvas,this.overlay);
 }
 draw(texture,pivot,angle,x,y,breath,hair,upload,rect){const gl=this.gl;if(gl.isContextLost())throw Error('Character graphics context lost');gl.useProgram(this.program);gl.bindTexture(gl.TEXTURE_2D,this.texture);if(upload)this.upload(texture,rect);const positions=this.skeleton.animate({angle:angle*180/Math.PI,nod:y,breath,hair});gl.bindBuffer(gl.ARRAY_BUFFER,this.buffers[0]);gl.bufferSubData(gl.ARRAY_BUFFER,0,positions);gl.viewport(0,0,this.canvas.width,this.canvas.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawElements(gl.TRIANGLES,this.count,gl.UNSIGNED_SHORT,0);this.drawBones();}
 // Backing store follows the on-screen size (CSS box stays 1024×1536 in world space); returns true when it changed.
 // Render about 1.5× the on-screen size: enough supersampling to hide sub-pixel resampling from the idle sway, far cheaper than a full 1024×1536 sheet.
 resolution(k){k=Math.max(.25,Math.min(1,k||1));const w=Math.round(1024*k),h=Math.round(1536*k);if(this.canvas.width===w&&this.canvas.height===h)return false;this.canvas.width=w;this.canvas.height=h;return true;}
 // Blinks / mouth only touch the head box: upload just that rectangle (texSubImage2D) instead of the whole 1024×1536 sheet.
 upload(texture,rect){const gl=this.gl;if(!rect||!this.uploaded){gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,texture);this.uploaded=true;return;}
  const x0=Math.max(0,Math.floor(rect[0])),y0=Math.max(0,Math.floor(rect[1])),x1=Math.min(texture.width,Math.ceil(rect[2])),y1=Math.min(texture.height,Math.ceil(rect[3]));if(x1<=x0||y1<=y0)return;
  gl.texSubImage2D(gl.TEXTURE_2D,0,x0,y0,gl.RGBA,gl.UNSIGNED_BYTE,texture.getContext('2d').getImageData(x0,y0,x1-x0,y1-y0));}
 pointAt(x,y){
   // Interpolate the rendered triangle, including skin-safety blending.
   const gx=Math.max(0,Math.min(31.999999,x/32)),gy=Math.max(0,Math.min(63.999999,y/24));
   const col=Math.floor(gx),row=Math.floor(gy),u=gx-col,v=gy-row,i=row*33+col,p=this.skeleton.positions;
   const ids=u+v<=1?[i,i+1,i+33]:[i+1,i+34,i+33],w=u+v<=1?[1-u-v,u,v]:[1-v,u+v-1,1-u];
   return ids.reduce((out,id,k)=>[out[0]+p[id*2]*w[k],out[1]+p[id*2+1]*w[k]],[0,0]);
  }
 sourceAt(x,y){
   const p=this.skeleton.positions,r=this.skeleton.rest;
   for(const [a,b,c] of this.skeleton.triangles){
    const ax=p[a*2],ay=p[a*2+1],ux=p[b*2]-ax,uy=p[b*2+1]-ay,vx=p[c*2]-ax,vy=p[c*2+1]-ay,d=ux*vy-uy*vx;
    if(Math.abs(d)<1e-8)continue;
    const u=((x-ax)*vy-(y-ay)*vx)/d,v=(ux*(y-ay)-uy*(x-ax))/d;
    if(u>=-1e-5&&v>=-1e-5&&u+v<=1.00001)return [r[a*2]*(1-u-v)+r[b*2]*u+r[c*2]*v,r[a*2+1]*(1-u-v)+r[b*2+1]*u+r[c*2+1]*v];
   }
   return null;
  }
 drawBones(){this.overlay.hidden=!this.debug;if(!this.debug)return;const c=this.debugCtx;c.clearRect(0,0,1024,1536);c.lineWidth=3;c.font='15px sans-serif';const joints=this.skeleton.joints(),by=Object.fromEntries(joints.map(j=>[j.name,j]));for(const b of joints){const [x,y]=b.position;if(b.parent){const p=by[b.parent].position;c.strokeStyle=b.limit?'#55ffc8':'#ffbd66';c.beginPath();c.moveTo(...p);c.lineTo(x,y);c.stroke();}c.fillStyle='#fff';c.beginPath();c.arc(x,y,5,0,Math.PI*2);c.fill();c.fillStyle='#173b4f';c.fillRect(x+6,y-15,c.measureText(b.name).width+5,18);c.fillStyle='#fff';c.fillText(b.name,x+8,y);}}
 setDebug(value){this.debug=!!value;this.drawBones();}
 dispose(){const gl=this.gl;this.buffers.forEach(b=>gl.deleteBuffer(b));gl.deleteTexture(this.texture);gl.deleteProgram(this.program);gl.getExtension('WEBGL_lose_context')?.loseContext();this.canvas.remove();this.overlay.remove();}
};
