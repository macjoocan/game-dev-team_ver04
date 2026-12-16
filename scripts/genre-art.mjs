export function drawStage(canvas,game,run) {
  const ctx=canvas.getContext('2d'),{s}=run,W=360,H=192;
  const box=(x,y,w,h,c)=>{
    ctx.fillStyle=c;ctx.fillRect(Math.floor(x),Math.floor(y),Math.ceil(w),Math.ceil(h));
  };
  function sky(a,b,c){
    const g=ctx.createLinearGradient(0,0,0,H);
    g.addColorStop(0,a);g.addColorStop(.55,b);g.addColorStop(1,c);box(0,0,W,H,g);
  }
  function disk(x,y,r,c){
    for(let i=-r;i<=r;i++){
      const d=Math.round(Math.sqrt(r*r-i*i));box(x-d,y+i,2*d+1,1,c);
    }
  }
  const n=i=>Math.abs(Math.sin(i*37.19)*158.33)%1;
  const ink='#171834',cream='#fff0bb',gold='#ffbf55',teal='#72efc6',red='#fa5663';
  function star(x,y,c,r=3){
    box(x-1,y-r,3,2*r+1,c);box(x-r,y-1,2*r+1,3,c);box(x,y,1,1,cream);
  }
  function skyDots(){
    for(let i=0;i<90;i++){
      const x=n(i)*360,y=n(i+200)*185;
      if(i%15===0)star(x,y,'#a0bad6',2);else box(x,y,1,1,'#ddd9ef');
    }
  }
  function sprite(x,y,rows,palette,scale=1){
    rows.forEach((row,j)=>[...row].forEach((v,i)=>{
      if(palette[v])box(x+i*scale,y+j*scale,scale,scale,palette[v]);
    }));
  }
  const hero=['...rrr...','..rwwwr..','.rrrrrrr.','.ibbwwiw.','.ibbwwww.','..rrrri..','rrwbbbwi.','..biibi..','..ii.ii..'];
  const colors={r:red,w:cream,b:'#377f99',i:ink};
  function spike(x,y,h){
    for(let i=0;i<h;i++){
      const w=Math.floor(i*8/h);
      box(x-w,y-h+i,w*2+1,1,ink);box(x-w,y-h+i,w+1,1,red);
    }
  }
  if(game.genre==='action'){
    sky('#372858','#ee8190','#ffcb86');skyDots();
    disk(276,75,39,'#ffa77b');disk(276,75,34,cream);
    for(let i=0;i<7;i++){
      const x=(i*87+440-Math.floor(s.x/12))%440-60,y=25+Math.floor(n(i+1)*66);
      box(x,y,46,2,'#ffbaad');box(x+9,y-3,20,3,'#ffbaad');box(x+14,y-5,7,2,'#ffd4be');
    }
    for(let j=0;j<2;j++) for(let i=0;i<30;i++){
      const x=i*22-Math.floor(s.x/(8-j*4))%22-25,y=70+j*26+Math.floor(n(i+Math.floor(s.x/(8-j*4)/22)+j*11)*45);
      const c=j?'#49365e':'#985271';
      box(x,y,23,100,c);box(x+6,y-5,12,6,c);box(x+11,y-13,2,10,c);
      for(let k=0;k<4;k++)box(x+4+k%2*10,y+4+Math.floor(k/2)*12,4,5,k%3?'#d78275':'#fdb073');
    }
    box(0,154,W,38,ink);box(0,154,W,3,'#ffc67b');box(0,157,W,5,'#ca5864');
    for(let i=0;i<18;i++)box(i*24-s.x%24,164,22,7,'#3d2948');
    for(const o of s.hurdles){
      const x=o.x-s.x+56;
      if(x<-14||x>375)continue;
      if(!o.hit)spike(x,154,o.h);
      if(!o.star){disk(x,91,6,'#813852');star(x,91,gold,4);}
    }
    const end=s.finish-s.x+56;
    box(end,98,2,56,cream);box(end,98,20,12,teal);
    sprite(47,136-s.y,hero,colors,2);
    box(0,0,360,2,'#49365e');box(0,0,360*Math.min(1,s.x/s.finish),2,gold);
  } else if(game.genre==='rogue'){
    sky('#0b212e','#295547','#142333');
    for(let i=0;i<56;i++){
      const x=~~(n(i)*79),y=~~(n(i+80)*190);
      disk(i%2?x:360-x,y,~~(n(i+90)*12)+5,['#18433f','#225349','#2e6454'][i%3]);
      box(i%2?x:360-x,y-2,2,2,i%4?teal:gold);
    }
    const X=i=>80+i%8*25,Y=i=>21+~~(i/8)*25;
    box(75,16,209,160,ink);
    for(let i=0;i<48;i++){
      const x=X(i),y=Y(i);
      box(x,y,24,24,(i+~~(i/8))%2?'#456462':'#38575b');
      box(x,y,23,2,'#577575');box(x+3,y+4,4,2,'#52726f');
      if(s.traps.includes(i)) {spike(x+8,y+19,10);spike(x+16,y+19,12);}
      if(i===47){box(x+4,y+3,16,20,s.key?teal:gold);box(x+7,y+6,10,17,ink);box(x+8,y+14,2,2,cream);}
      if(s.chest===i){disk(x+8,y+10,5,gold);disk(x+8,y+10,2,ink);box(x+12,y+9,10,3,gold);box(x+18,y+11,3,5,gold);}
      if(s.potion===i){box(x+10,y+5,5,8,cream);disk(x+12,y+14,5,red);box(x+10,y+12,2,2,cream);}
      if(s.gold===i)star(x+12,y+12,gold,6);
      if(s.shades.includes(i)){
        disk(x+12,y+10,7,'#d4b1f4');box(x+5,y+11,15,7,'#d4b1f4');
        box(x+11,y+9,2,4,ink);box(x+16,y+9,2,4,ink);
        box(x+2,y+20,19,1,'#d4b1f4');
      }
    }
    const x=X(s.at),y=Y(s.at);
    box(x,y,24,2,cream);box(x,y+22,24,2,cream);
    sprite(x+3,y+3,hero,colors,2);
  } else if(game.genre==='puzzle'){
    sky('#101539','#293770','#134964');skyDots();
    disk(52,62,20,'#8ac4ec');disk(60,55,19,'#273667');
    for(let i=0;i<13;i++)star(274+n(i+500)*80,18+n(i+57)*146,teal,2);
    box(93,9,174,174,ink);
    for(let i=0;i<16;i++){
      const x=97+(i%4)*42,y=13+~~(i/4)*42;
      const on=s.cells[i];
      box(x,y,40,40,s.tip===i?gold:on?'#73dcdd':'#39466b');
      box(x+3,y+3,34,34,on?'#286381':'#1b274c');
      if(on){disk(x+20,y+20,12,'#457d99');star(x+20,y+20,cream,10);star(x+27,y+13,teal,2);}
      else {disk(x+20,y+20,6,'#586994');disk(x+20,y+20,4,'#1b274c');}
    }
  } else {
    sky('#342648','#9b5256','#f6aa55');skyDots();
    disk(264,68,38,'#ffab41');disk(264,68,31,cream);
    for(let i=0;i<18;i++){
      const x=i*22,h=n(i)*63;
      box(x,155-h,22,h,'#653b50');box(x+3,140-h,5,22,'#653b50');
    }
    box(0,146,360,46,ink);box(0,146,360,3,gold);
    box(86,65,150,81,'#372c44');box(92,68,138,64,'#9d5b48');
    for(let i=0;i<3;i++){
      const x=104+i*42;
      box(x,84,32,51,ink);
      for(let j=0;j<6;j++)box(x+4,124-j*7,24,4,j<=s.units+i%2?gold:'#54405c');
    }
    box(77,57,166,12,ink);box(78,57,164,3,gold);
    for(let i=0;i<2;i++){
      const x=95+i*28;
      box(x,23,17,34,'#593752');box(x-2,22,21,5,'#ff935d');
      for(let j=0;j<3;j++) disk(x+9+j*7,16-j*7-(s.seconds%3),4+j,'#c28a8c');
    }
    disk(275,120,29,ink);disk(275,120,25,s.burst?teal:gold);disk(275,120,21,'#77404b');
    for(let i=0;i<8;i++){
      const angle=s.seconds*.23+Math.PI/4*i;
      disk(Math.round(275+18*Math.cos(angle)),Math.round(120+18*Math.sin(angle)),3,gold);
    }
    star(275,120,cream,8);
    sprite(48,119,hero,colors,3);
    for(let i=0;i<11;i++)box((i*36+s.seconds*7)%390-25,156,26,7,'#63506a');
    box(16,174,328,8,'#563957');box(16,174,Math.min(328,s.total*328/game.settings.target),8,teal);
  }
}
