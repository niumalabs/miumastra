export const defaultAiBase = 'https://api.openai.com/v1';
export const anthropicAiBase = 'https://api.anthropic.com/v1';
// Match URL-normalized IP literals only. Never trust a hostname prefix or a DNS lookup.
export function isLocalModelHost(hostname) {
  if(['127.0.0.1','localhost','[::1]'].includes(hostname))return true;
  if(!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname))return false;
  const octets=hostname.split('.').map(Number);
  if(octets.some(n=>n>255))return false;
  const [a,b]=octets;
  return a===10||a===172&&b>=16&&b<=31||a===192&&b===168;
}
export function aiModelEndpoint(baseUrl,format='openai') {
  if(!['openai','anthropic'].includes(format)) throw Error('不支持的模型接口类型');
  const endpoint = new URL(baseUrl || (format==='anthropic'?anthropicAiBase:defaultAiBase));
  if (!(endpoint.protocol === 'https:' || (endpoint.protocol === 'http:' && isLocalModelHost(endpoint.hostname))) ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw Error('HTTP 仅支持本机和局域网私有 IPv4 地址，其他地址请使用 HTTPS');
  }
  const path=endpoint.pathname.replace(/\/+$/, '');
  if(format==='anthropic') {
    if(path.endsWith('/chat/completions')) throw Error('Anthropic 接口不使用 chat/completions');
    endpoint.pathname=path.endsWith('/messages')?path:path+(path.endsWith('/v1')?'/messages':'/v1/messages');
  } else {
    if(path.endsWith('/messages')) throw Error('此地址使用 Anthropic Messages 格式');
    endpoint.pathname=path.endsWith('/chat/completions')?path:path+'/chat/completions';
  }
  return endpoint;
}


// Shared wire format. Callers own authorization, timeout, and retry policy;
// the preview never uses actual keys or a production endpoint.
export function modelRequest({format='openai',model,apiKey,system='',content,maxTokens,stream}) {
  if(!['openai','anthropic'].includes(format))throw Error('不支持的模型接口类型');
  const user={role:'user',content};
  const anthropic=format==='anthropic';
  const auth=anthropic?{'anthropic-version':'2023-06-01',...(apiKey?{'x-api-key':apiKey}:{})}:
    apiKey?{Authorization:'Bearer '+apiKey}:{};
  const body={model,...(maxTokens!==undefined?{max_tokens:maxTokens}:{}),...(stream!==undefined?{stream}:{}),
    ...(anthropic?{...(system?{system}:{}),messages:[user]}:{messages:[...(system?[{role:'system',content:system}]:[]),user]})};
  return {auth,body};
}

export async function boundedModelJson(response) {
  if(!response.body||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')??'')) {
    await response.body?.cancel();return null;
  }
  const chunks=[];let bytes=0;
  const reader=response.body.getReader();
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.length;
      if(bytes>64*1024){await reader.cancel();return null;}
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,bytes)));
  }catch{return null;}
  finally{reader.releaseLock();}
}

// Accept only a complete text response; refuse calls to tools or partial completions.
export function completedModelText(value,format) {
  if(format==='anthropic') {
    if(value?.stop_reason!=='end_turn'||!Array.isArray(value.content)||!value.content.length||
      value.content.some(part=>part?.type!=='text'||typeof part.text!=='string'))return null;
    return value.content.map(part=>part.text).join('');
  }
  if(format!=='openai')return null;
  const choice=value?.choices?.[0];
  return choice?.finish_reason==='stop'&&typeof choice.message?.content==='string'&&!choice.message.refusal&&
    !choice.message.tool_calls?.length&&!choice.message.function_call?choice.message.content:null;
}

// Only the isolated employee runner exchanges tool calls. All other consumers
// still require plain, complete text via completedModelText.
export function employeeTurnRequest({format,model,apiKey,messages,tools,endpoint}){
  const {auth}=modelRequest({format,model,apiKey});
  const common={model,max_tokens:8192,stream:false};
  if(format==='openai'){
    const body={...common,messages,tools};
    if(endpoint.hostname==='api.deepseek.com')body.thinking={type:'disabled'};
    return {auth,body};
  }
  const system=[],turns=[];
  const text=value=>Array.isArray(value)?value.map(p=>p.text).join('\n'):value||'';
  for(const m of messages){
    if(m.role==='system'){system.push(text(m.content));continue;}
    const role=m.role==='assistant'?'assistant':'user';
    if(turns.at(-1)?.role!==role)turns.push({role,content:[]});
    const parts=turns.at(-1).content;
    if(m.role==='tool'){
      parts.push({type:'tool_result',tool_use_id:m.tool_call_id,content:text(m.content)});
      continue;
    }
    if(text(m.content))parts.push({type:'text',text:text(m.content)});
    if(role==='assistant')for(const c of m.tool_calls||[])
      parts.push({type:'tool_use',id:c.id,name:c.function.name,input:JSON.parse(c.function.arguments)});
  }
  return {auth,body:{...common,system:system.join('\n'),messages:turns,
    tools:tools.map(({function:f})=>({name:f.name,description:f.description,input_schema:f.parameters}))}};
}

export function employeeTurnMessage(response,format,tools){
  let finish,message;
  if(format==='anthropic'){
    if(response?.type!=='message'||!['tool_use','end_turn'].includes(response.stop_reason)||!Array.isArray(response.content))return;
    finish=response.stop_reason==='tool_use'?'tool_calls':'stop';
    const calls=response.content.filter(p=>p.type==='tool_use').map(p=>({
      id:p.id,type:'function',function:{name:p.name,arguments:JSON.stringify(p.input)}}));
    message={content:response.content.filter(p=>p.type==='text').map(p=>p.text).join('\n'),tool_calls:calls};
  }else{
    const choice=response?.choices?.[0];
    finish=choice?.finish_reason;message=choice?.message;
  }
  if(!message||message.refusal||message.function_call||message.content!=null&&typeof message.content!=='string')return;
  const calls=message.tool_calls??[];
  if(!Array.isArray(calls)||calls.length>16||new Set(calls.map(c=>c?.id)).size!==calls.length)return;
  if(calls.length){
    if(finish!=='tool_calls')return;
    for(const c of calls){
      if(!c?.id||typeof c.id!=='string'||c.type!=='function'||typeof c.function?.arguments!=='string'||
         !tools.some(t=>t.function.name===c.function.name))return;
      try{
        const input=JSON.parse(c.function.arguments);
        if(!input||typeof input!=='object'||Array.isArray(input))return;
      }catch{return;}
    }
  }else if(finish!=='stop'||!message.content?.trim())return;
  return {role:'assistant',content:message.content??'',...(calls.length?{tool_calls:calls}:{})};
}
