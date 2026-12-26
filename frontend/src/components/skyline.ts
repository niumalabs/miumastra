// The landscape never contains workspace data. Cache only a detached bitmap,
// not a mounted node, so leaving Home can release its Vue instance.
let landscape:HTMLCanvasElement|undefined
export function drawSky(canvas:HTMLCanvasElement){
 if(!landscape){
   const bitmap=document.createElement('canvas')
   if(!paintLandscape(bitmap))return
   landscape=bitmap
 }
 canvas.width=landscape.width
 canvas.height=landscape.height
 canvas.getContext('2d')?.drawImage(landscape,0,0)
}

function paintLandscape(canvas:HTMLCanvasElement){
 const c=canvas.getContext('2d')
 if(!c)return
 const W=2400,H=940,shore=468,center=1560
 canvas.width=W
 canvas.height=H
 let seed=138
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 function haze(x:number,y:number,w:number,h:number,color:string){
   if(!c)return
   c.save()
   c.translate(x,y)
   c.scale(w,h)
   const g=c.createRadialGradient(0,0,0,0,0,1)
   g.addColorStop(0,color)
   g.addColorStop(1,color.slice(0,7)+'00')
   c.fillStyle=g
   c.fillRect(-1,-1,2,2)
   c.restore()
 }
 const sky=c.createLinearGradient(0,0,0,shore)
 ;['#080d2a','#22296a','#734db0','#e18dc3','#ffcc99'].forEach((s,i)=>sky.addColorStop(i/4,s))
 c.fillStyle=sky
 c.fillRect(0,0,W,H)
 c.globalCompositeOperation='screen'
 haze(2150,245,680,400,'#00cafa99')
 haze(center,420,510,300,'#ff7848cc')
 for(let i=0;i<450;i++){
   const x=rand()*W,y=190+110*Math.sin(x/210)+rand()*100
   haze(x,y,30+rand()*120,10+rand()*46,'#9449ea12')
 }
 // Vertical curtains of polar light.
 for(let x=0;x<W;x+=2){
   const p=x/260
   const y=135+96*Math.sin(p)+32*Math.sin(p*3)+14*Math.sin(p*6)
   const a=0.3+0.7*Math.sin(p*2)**2
   const g=c.createLinearGradient(0,y-210-rand()*65,0,y+60)
   const tint=x>1500?'#23ffe2':'#986cff'
   g.addColorStop(0,tint+'00')
   g.addColorStop(.79,tint)
   g.addColorStop(1,tint+'00')
   c.globalAlpha=a*(.2+rand()*.18)
   c.fillStyle=g
   c.fillRect(x,0,2,shore)
 }
 for(let i=0;i<2500;i++){
   const x=rand()*W,y=rand()*355,r=rand()**6*2+.45
   c.globalAlpha=rand()*(1-y/440)
   c.fillStyle='#fff'
   c.fillRect(x,y,r,r)
   if(i%48===0){
     haze(x,y,14,14,'#b7faffae')
     c.fillStyle='white'
     c.fillRect(x-7,y,15,1)
     c.fillRect(x,y-7,1,15)
   }
 }
 c.globalAlpha=1
 c.globalCompositeOperation='source-over'
 const layers=['#985d9d','#604a92','#423e80','#252956','#121934','#090f25']
 for(let i=0;i<layers.length;i++){
   const base=shore-88+i*24
   const ridge=Array.from({length:W},(_,x)=>base-Math.min(1,Math.abs(x-center)/720)*(
      135+68*Math.sin(x/91+i*2)+31*Math.cos(x/33+i)+15*Math.sin(x/14)+8*Math.sin(x/6)+rand()*10))
   const g=c.createLinearGradient(0,base-170,0,shore)
   g.addColorStop(0,layers[i])
   g.addColorStop(1,['#ffbaab','#ac82ca','#7767b6','#4f4e94','#222e5f','#0b102b'][i])
   c.fillStyle=g
   for(let x=0;x<W;x++){
     const y=ridge[x]
     if(y>=shore)continue
     c.fillRect(x,y,1,shore-y)
     if(i>=4&&x%4===0){
       const h=(rand()**3*31+5)*(i-3)*Math.min(1,Math.abs(x-center)/680)
       for(let j=0;j<9;j++)c.fillRect(x-j*h*.018,y-h+j*h/9,1+.036*h*j,h/8+1)
     }
   }
 }
 haze(center,shore,420,60,'#ffaf7eef')
 haze(center,shore,148,13,'#fffce2')
 // Read from a single snapshot. Reading and writing the same large canvas
 // in a loop otherwise forces a copy of the surface for every ripple.
 const reflection=document.createElement('canvas')
 reflection.width=W
 reflection.height=shore
 const source=reflection.getContext('2d')
 if(!source)return
 source.drawImage(canvas,0,0)
 for(let y=0;y<shore;y++){
   const dx=Math.round((rand()-.5)*(6+y*.25))
   c.drawImage(reflection,0,shore-y-1,W,1,dx,shore+y,W,1)
   c.fillStyle='rgba(12,17,54,'+(.24+rand()*.28)+')'
   c.fillRect(0,shore+y,W,1)
   c.fillStyle='rgba(255,218,166,'+rand()*.75+')'
   c.fillRect(center+(rand()-.5)*(88+y*.6),shore+y,rand()*55,1)
 }
 return true
}
