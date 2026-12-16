// Draw the scene on an integer grid. Cosmetic motion never consumes gameplay RNG.
export function paintSky(canvas,c) {
  const ctx=canvas.getContext('2d');
  const W=canvas.width,H=canvas.height;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const box=(x,y,w,h,color)=>{
    ctx.fillStyle=color;
    ctx.fillRect(Math.round(x),Math.round(y),w,h);
  };
  function oval(x,y,rx,ry,color) {
    for(let k=-ry;k<=ry;k++){
      const w=Math.round(rx*Math.sqrt(1-(k/ry)**2));
      box(x-w,y+k,2*w+1,1,color);
    }
  }
  const noise=i=>Math.abs(Math.sin(i*382.5+1)*718.13)%1;
  function cloud(x,y,size,shade,lit){
    for(let j=0;j<6;j++){
      const r=Math.floor(size*(.35+noise(j)*.75));
      oval(x+j*size,y,r+5,r,lit);
      oval(x+j*size,y+2,r+6,r,shade);
    }
    box(x-size,y+4,size*7,4,shade);
  }
  function island(x,y,on,index){
    const dark='#26264b';
    const wall=on?'#ffcf7d':'#af8093';
    const roof=on?'#d94e45':'#684a70';
    for(let j=0;j<23;j++) {
      const r=Math.floor(23-j*.87-noise(j+index)*4);
      if(r<=0) break;
      box(x-r,y+j,r*2,1,dark);
      box(x-r,y+j,Math.ceil(r*.65),1,'#574270');
      if(j<12) box(x+3,y+j,3,1,'#413358');
    }
    for(const dx of [-12,10,15]){
      box(x+dx,y+1,1,7+Math.floor(noise(dx)*10),'#295660');
      box(x+dx-1,y+6,3,2,'#40817d');
    }
    box(x-23,y-2,46,4,'#295362');
    box(x-21,y-4,42,3,on?'#7dd69c':'#4e9792');
    box(x-18,y-4,26,1,on?'#faef9a':'#a5c599');
    for(const dx of [-16,14,18]){
      const h=dx===14?20:13;
      box(x+dx,y-h,2,h-4,dark);
      for(let j=0;j<10;j++){
        const w=Math.floor(j/2);
        box(x+dx-w,y-h+j,w*2+1,2,'#214555');
        box(x+dx-w,y-h+j,w+1,1,'#407574');
      }
    }
    box(x-9,y-19,19,15,dark);
    box(x-8,y-18,16,13,wall);
    box(x+4,y-18,5,13,'#845277');
    box(x+4,y-27,3,8,dark);
    for(let i=0;i<=9;i++){
      box(x-i-2,y-28+i,2*i+5,2,dark);
      box(x-i-1,y-28+i,2*i+2,1,roof);
      box(x-i-1,y-28+i,2,1,'#ffa566');
    }
    box(x-6,y-13,4,8,dark);
    box(x,y-14,5,6,dark);
    box(x+1,y-13,3,4,on?'#fff6a8':'#525379');
    if(on){
      box(x-1,y-38,1,11,dark);
      box(x,y-38,9,4,'#ffdf6c');
      box(x-5,y-12,2,3,'#fff4bc');
      for(let i=0;i<5;i++) box(x-15+i*8,y-31-Math.round(6*noise(i)),1,2,'#fffcb4');
    }
  }
  function ship(x,y){
    const ink='#282444';
    box(x-29,y-7,11,14,ink);
    box(x-28,y-6,9,12,'#ee6851');
    box(x-27,y-3,6,3,'#ffd671');
    oval(x,y,25,14,ink);
    oval(x,y-1,23,12,'#bc444e');
    oval(x,y-3,22,10,'#f77954');
    oval(x,y-6,19,6,'#ffb960');
    for(const off of [-12,0,12]){
      for(let i=-12;i<=10;i++){
        const d=Math.round(off*Math.sqrt(1-(i/14)**2));
        box(x+d,y+i,3,1,i<=-3?'#fff2bc':'#ffcc74');
      }
    }
    box(x-16,y-8,7,2,'#fff8ce');
    box(x-22,y+3,45,2,'#863550');
    box(x-10,y+11,2,7,ink);
    box(x+9,y+11,2,7,ink);
    box(x-13,y+16,27,5,ink);
    box(x-10,y+21,20,3,ink);
    box(x-10,y+18,22,2,'#bf7252');
    for(let i=0;i<4;i++) box(x-8+5*i,y+17,3,2,'#fff6a6');
    box(x-17,y+16,4,2,ink);
    box(x-18,y+13,2,8,'#e1edf1');
    box(x+14,y+15,3,4,'#fff4a5');
  }
  let pos=0,to=0,lit=0,last=0;
  const stop=i=>Math.round(47+i*(W-91)/c.stops);
  const level=i=>[128,111,134,103,123,109,130][i];
  function frame(t) {
    const time=reduced.matches?0:t/1000;
    pos+= (to-pos)*(reduced.matches?1:Math.min(1,(t-last)/130));
    last=t;
    const sky=ctx.createLinearGradient(0,0,0,H);
    for(const [p,color] of [[0,'#242551'],[.26,'#635591'],[.54,'#d97a93'],[.74,'#ffbf87'],[1,'#fff2b9']]) sky.addColorStop(p,color);
    box(0,0,W,H,sky);
    for(let i=0;i<90;i++){
      const x=Math.floor(W*noise(i)),y=Math.floor(70*noise(i+300));
      box(x,y,1,1,'#fff4cd');
      if(i%11===0 && Math.sin(time+i)>-.2){
        box(x-1,y,3,1,'#fff4cd');box(x,y-2,1,5,'#fff4cd');
      }
    }
    oval(372,78,35,35,'#ffbf8f');oval(372,78,32,32,'#ffe9ae');
    for(let i=0;i<8;i++){
      const x=(i*147+time*2)%610-80;
      cloud(x,52+i*9,6+i%4,'#e691a0','#ffc9a4');
    }
    for(let i=0;i<W;i++){
      const y=Math.round(122+12*Math.sin(i*.036)+11*Math.sin(i*.08)+3*noise(i));
      box(i,y,1,H-y,'#9b668e');
    }
    for(let i=0;i<12;i++) cloud(i*49-30,144+Math.round(11*Math.sin(i)),14,'#725b90','#e5a4ac');
    for(let j=1;j<=c.stops;j++){
      const a=stop(j-1),b=stop(j);
      for(let i=0;i<b-a;i+=6){
        const f=i/(b-a);
        box(a+i,level(j-1)*(1-f)+level(j)*f-9-16*Math.sin(f*Math.PI),3,2,j<=lit?'#fffda9':'#fff3da');
      }
    }
    for(let i=0;i<=c.stops;i++) island(stop(i),level(i),i<=lit,i);
    for(let i=0;i<8;i++)cloud(i*78-82+Math.round(6*Math.cos(time*.4)),177+Math.round(9*Math.cos(i)),17,'#383761','#54517c');
    const left=Math.floor(pos),f=pos-left;
    ship(Math.round(stop(left)*(1-f)+stop(left+1)*f),
      Math.round(level(left)*(1-f)+level(left+1)*f-68+2*Math.sin(time*2)));
  }
  let next=0;
  function draw(t) {
    if(t-last>=32 || reduced.matches) frame(t);
    if(!reduced.matches) next=requestAnimationFrame(draw);
  }
  reduced.addEventListener('change',()=>{cancelAnimationFrame(next);draw(performance.now());});
  frame(0);
  if(!reduced.matches) next=requestAnimationFrame(draw);
  return (delivered,snap)=>{
    to=lit=delivered;
    if(snap||reduced.matches) pos=to;
    frame(performance.now());
  };
}
