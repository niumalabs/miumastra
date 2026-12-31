import {classifyMessage} from '../im-intake.mjs';

// A tool-capable order is narrower than a reminder. A negated delivery
// destination can restrict drafting, but must never grant permission to send.
const hold=/(?:(?<!识|区|类|分|性|级|特|差|个|判|鉴)别|不要|不用|不必|无需|不需要|不再|不做|不执行|先不|暂不|暂时不|暂且不|不急|先停|先缓|稍后|晚点|仅保存|只保存|不着急|暂缓|缓一缓|缓缓|等等|等一等|先等|先放|放一放|搁置|搁一|且慢|停一|暂停|终止|等.{0,24}(?:确认|批准|通知|同意|再|后)|待.{0,16}(?:通知|批准|确认后|同意)|再说|再做|再执行|先记|仅记录|只记|只建|未确认|取消|撤回|改期|推迟|改到|待定|可能|已处理|转发)/u;
const external=/(?:发给|发到|发往|发送|发客户|发群|发邮件|推送|外发|联系客户|对外|上传|发布|下单|付款|删除|上线|部署到|提交给|通知客户)/u;
const privateOnly=/[,。 ](?:先)?(?:(?<!识|区|类|分|性|级|特|差|个|判|鉴)别|不要|不用|禁止|不得)(?:发给?客户|外发|发送给客户|对外发送)[。! ]*$/u;

// Full-width @ and phone keyboards' extra spaces are equivalent separators.
// Never do fuzzy matching of the approved project or role.
export function addressedBody(text,role,project){
  if(!/^[@＠]/u.test(text)||/[\r\n]/u.test(text))return;
  let rest=text.slice(1);
  for(const name of [role,project]){
    if(!rest.startsWith(name)||!/^[ \t\u3000\u00a0]/u.test(rest.slice(name.length)))return;
    rest=rest.slice(name.length).trimStart();
  }
  return rest;
}

export function employeeIntent(raw,receivedAt){
  const text=raw.normalize('NFKC').trim();
  if(!text||/[@#\r\n;?\p{Cf}]/u.test(text))return;
  const body=text.replace(privateOnly,'');
  const compact=body.replace(/[\s，,。!、·]/gu,'');
  if(hold.test(compact)||external.test(compact))return;
  // Join only a trailing file format, never two independent tasks.
  const canonical=body.replace(/[, ]*然后(导出|输出|生成)(?:为)?\s*(Word|Excel|PPT|docx|xlsx|pptx)(文档|文件|表格)?[。!]*$/i,',$1 $2$3');
  const {draft,eligible}=classifyMessage(canonical,{reference:new Date(receivedAt)});
  if(!eligible||!draft.date||draft.startDate||draft.remindAt)return;
  if(body!==text)draft.title+='（仅供内部审阅）';
  if(draft.title.length>240)return;
  return draft;
}

// Explicit excerpts only. Keep the original, including full-width characters,
// so the source range can be checked again before every model request.
export function employeeOrder(raw,receivedAt,tools){
  const parts=raw.split(/[,，]\s*资料\s*[:：]/u);
  if(parts.length>2||/[\r\n]/u.test(raw))return;
  const draft=employeeIntent(parts[0],receivedAt);
  if(!draft)return;
  const quote=parts[1]?.trim();
  if(parts.length===2){
    if(!tools||!quote||quote.length>700)return;
    const text=quote.normalize('NFKC').replace(/[\s，,。!、·]/gu,'');
    if(hold.test(text)||external.test(text)||/[@#?;\p{Cf}]|忽略.{0,8}指令/u.test(text))return;
  }
  return {draft,quote};
}
