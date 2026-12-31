import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import {connectDesktopLaunch} from './api/desktop-session'
import './style.css'
import './classic-shell.css'

async function start(){
  await connectDesktopLaunch(window.location,window.history,document.body.dataset.niumaLocalLaunch==='true')
  if(document.body.dataset.niumaWeb==='true'&&'serviceWorker' in navigator){
    void navigator.serviceWorker.register('/offline.js',{updateViaCache:'none'}).catch(()=>{})
  }
  const {router}=await import('./router')
  createApp(App).use(createPinia()).use(router).mount('#app')
}
void start()
