<script setup lang="ts">
import {computed,onMounted,ref} from 'vue'
import {drawSky} from './skyline'
const props=defineProps<{done:number;total:number}>()
const percent=computed(()=>props.total?Math.round(100*props.done/props.total):0)
const sky=ref<HTMLCanvasElement>()
onMounted(()=>{if(sky.value)drawSky(sky.value)})
</script>

<template>
  <div class="landscape" aria-hidden="true"><canvas ref="sky"/>
    <div class="aurora"/><div class="aurora polar"/>
    <span v-for="n in 24" :key="n" class="star" :style="{left:(10+n*37%89)+'%',top:(2+n*11%27)+'%',animationDelay:-n*.87+'s'}"/>
    <div class="lake"><span v-for="n in 18" :key="n" :style="{left:(20+n*43%60)+'%',top:(n*31%96)+'%',animationDelay:-n*.73+'s'}"/></div>
    <i/><i/></div>
  <RouterLink class="planet" to="/today" :aria-label="'今日完成 '+done+' 项，待办 '+(total-done)+' 项，查看今日任务'">
    <svg viewBox="-130 -130 260 260" aria-hidden="true">
      <defs>
        <radialGradient id="eclipse" cx=".38" cy=".25" r=".77">
          <stop stop-color="#060922"/><stop offset=".72" stop-color="#171034"/><stop offset=".95" stop-color="#643661"/><stop offset="1" stop-color="#ffca9b"/>
        </radialGradient>
        <linearGradient id="light"><stop stop-color="#88eeff"/><stop offset=".55" stop-color="#fff"/><stop offset="1" stop-color="#ffcb84"/></linearGradient>
      </defs>
      <circle r="84" fill="url(#eclipse)" stroke="#ffdca5" stroke-width="1.6" class="sun"/>
      <g fill="none">
        <circle r="91" stroke="#8f91d8" stroke-opacity=".5" stroke-width="4"/>
        <circle r="91" class="arc" stroke="url(#light)" stroke-width="5" stroke-linecap="round" pathLength="100" :stroke-dasharray="percent+' 100'" transform="rotate(-90)"/>
        <g stroke="#fff" opacity=".84"><path v-for="n in 100" :key="n" :d="n%5?'M0 -101v3':'M0 -106v9'" :transform="'rotate('+n*3.6+')'"/></g>
        <circle r="114" stroke="#ffffff66"/>
        <g class="satellite">
          <circle r="121" stroke="#b6faff" stroke-width="1.4" stroke-dasharray="27 735"/>
          <circle cx="118" cy="27" r="2.7" fill="white"/>
          <circle cx="-121" r="1.8" fill="#ffdeaf"/>
        </g>
        <g class="pointer" :style="{transform:'rotate('+percent*3.6+'deg)'}"><path fill="white" d="M0-98l-6-16h12Z"/><circle cy="-114" r="3" fill="#fff"/></g>
      </g>
    </svg>
    <div><span>今日完成</span><strong>{{total?percent:'—'}}<span v-if="total">%</span></strong><span>{{done}} / {{total}} 项</span></div>
  </RouterLink>
</template>

<style scoped>
.landscape{position:absolute;inset:0 -1px auto;height:440px;overflow:hidden;z-index:-1;pointer-events:none;mask-image:linear-gradient(black 55%,transparent)}
canvas{width:100%;height:100%;display:block}
.landscape:after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,#090d23ee,#111534a6 25%,transparent 55%)}
.planet{position:absolute;top:50%;left:65%;transform:translate(-50%,-50%);width:215px;aspect-ratio:1;text-align:center;color:white}
.planet svg{display:block;width:100%;height:100%}
.planet div{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;line-height:1.2;flex-direction:column;font-size:12px;color:#e9e5ff;letter-spacing:1px}
.planet strong{font-size:38px;letter-spacing:-1px;color:white;margin:3px 0}
.planet strong span{font-size:18px}
.sun{filter:drop-shadow(0 0 9px #ffb97f)}
.arc{filter:drop-shadow(0 0 4px #95f6ff)}
.planet:hover .sun{filter:drop-shadow(0 0 16px #ffb97f)}
@media(prefers-reduced-motion:no-preference){
 .aurora{position:absolute;inset:-10% -15% 60%;background:radial-gradient(ellipse at 52% 38%,#9942ffb0,transparent 34%),radial-gradient(ellipse at 82% 34%,#0bfad5c9,transparent 24%);mix-blend-mode:screen;animation:drift 9s ease-in-out infinite alternate}
 .polar{background:repeating-linear-gradient(104deg,#8fffff18 0,transparent 5px,#72ffe629 13px,transparent 31px),linear-gradient(100deg,transparent 20%,#9456ffb0 45%,#5cfbffab 76%,transparent);mask-image:radial-gradient(ellipse 42% 25% at 58% 46%,black,transparent);animation:drift 6s -3s ease-in-out infinite alternate-reverse}
 .star{position:absolute;width:3px;height:3px;background:white;box-shadow:0 0 8px 1px #9bfaff;border-radius:50%;animation:twinkle 3.8s ease-in-out infinite}
 .star:nth-child(3n){animation-duration:5.6s}
 .lake{position:absolute;left:42%;width:46%;top:49.9%;height:9%;overflow:hidden}
 .lake span{position:absolute;height:1px;width:17%;background:linear-gradient(90deg,transparent,#ffedd0,transparent);animation:ripple 3.5s ease-out infinite}
 .lake span:nth-child(even){animation-duration:2.6s}
 .satellite{animation:orbit 19s linear infinite;filter:drop-shadow(0 0 3px #6affff)}
 .pointer{transition:transform .7s;animation:point 1s ease-out}
 .arc{transition:stroke-dasharray .7s;animation:charge 1s ease-out}
 .landscape i{position:absolute;left:52%;top:4%;width:155px;height:1px;background:linear-gradient(90deg,#fff,transparent);animation:shoot 11s linear infinite;opacity:0}
 .landscape i+i{left:95%;top:9%;animation-delay:4s}
}
@media(prefers-reduced-motion:reduce){.satellite{display:none}}
@keyframes drift{from{opacity:.42;transform:translate(-9%,4%) skewX(-14deg)}to{opacity:.93;transform:translate(9%,-8%) skewX(18deg)}}
@keyframes ripple{0%{opacity:0;transform:translate(-25%,-4px) scaleX(.1)}35%{opacity:.95}100%{opacity:0;transform:translate(24%,6px) scaleX(1.4)}}
@keyframes twinkle{0%,100%{opacity:.08;transform:scale(.35)}50%{opacity:1;transform:scale(1.15)}}
@keyframes point{from{transform:rotate(0deg)}}
@keyframes orbit{to{transform:rotate(360deg)}}
@keyframes shoot{0%{transform:rotate(-28deg)}4%{opacity:.9}12%,100%{transform:translate(-285px,151px) rotate(-28deg);opacity:0}}
@keyframes charge{from{stroke-dasharray:0 100}}
@media(max-width:950px){.planet{width:178px}.planet strong{font-size:30px}}
@media(max-width:650px){.planet{left:78%;width:40%;max-width:157px}.planet div{font-size:10px}.planet strong{font-size:23px}.planet strong span{font-size:13px}.landscape{height:430px}.landscape:after{background:linear-gradient(90deg,#090d23de,transparent)}}
</style>
