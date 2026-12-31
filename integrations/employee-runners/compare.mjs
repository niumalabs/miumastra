// Explicit CLI only. Never read the business database, use only the fixed case below.
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createWorkbenchModelSettings} from '../../database/workbench-model-settings.mjs';
import {runnerNames,orderFor} from '../../database/employee-runners.mjs';
import {hashOf} from '../../database/sales-fields.mjs';

const [runnerDirectory,out,...engines]=process.argv.slice(2);
if(!process.env.MODEL_WORKSPACE||!process.env.COMPARE_MODEL||!out||!engines.length||engines.some(e=>!runnerNames.has(e)))
  throw Error('请明确指定测试工作区、模型、输出目录和渠道');
const usage=[];
const models=createWorkbenchModelSettings(process.env.MODEL_WORKSPACE,{runnerDirectory,record:event=>usage.push(event)});
const choice=models.employeeChoices().find(m=>m.label===process.env.COMPARE_MODEL);
if(!choice||!models.assistRunner)throw Error('模型或运行环境未就绪');
const input={mode:'run',role:'方案工程师',title:'星河试点网关切换操作手册及验收清单',due:'2027-01-08',
  output:'交付一份面向首次值班人员的 Word 操作手册和一份 Excel 验收清单。逐步说明切换、核验与回退，标注来源编号。表格按批次列实测、阈值、判定、处置。明确是否可以扩量。只交付这两个文件。',
  instruction:'中文，结论先行。不能虚构命令和缺失的数据。交付前重新读取文件核对数字。',
  quotes:[
    'S1 星河试点。变更窗口 2027-01-07 22:00 至 23:00（北京时间）。值班员林青执行，周屿复核。切换前备份路由并核对校验值，保留旧网关 G1。灰度时新网关 G2 占 10%，G1 占 90%。',
    'S2 连续两个 5 分钟窗口均满足错误率 ≤ 0.50% 且 P95 ≤ 180 ms 才可申请扩量。任一指标超限立即停止，切回 G1 100%，核对路由校验值并再观察 10 分钟，通知周屿。禁止自动扩量。未提供具体命令和审批人。',
    'S3 试点记录。A 窗口 22:10–22:15，共 2000 次请求，错误 10 次，P95 180 ms。B 窗口 22:15–22:20，共 2500 次请求，错误 15 次，P95 175 ms。回退后观测数据尚未提供。'
  ]};
for(const engine of engines){
  const dir=join(out,engine);
  mkdirSync(dir,{recursive:true,mode:0o700});
  const {rules,prompt,materials}=orderFor(engine,input);
  const caseHash=hashOf([rules,prompt,materials]);
  writeFileSync(join(dir,'input.json'),JSON.stringify({rules,input,caseHash},null,2),{flag:'wx',mode:0o600});
  usage.length=0;
  let calls=0;
  console.log('START',engine,choice.label,caseHash);
  try{
    const report=await models.assistRunner(engine,models.reportTarget('employee',choice.key).target,65432,input,
      AbortSignal.timeout(435000),choice.key,async()=>console.log(engine,'turn',++calls));
    const {result,files,run}=report;
    const summary={model:choice.label,caseHash,run,usage,files:files.map(({data,...meta})=>meta),result};
    for(const f of files)writeFileSync(join(dir,f.name),Buffer.from(f.data,'base64'),{flag:'wx',mode:0o600});
    writeFileSync(join(dir,'result.json'),JSON.stringify(summary,null,2),{flag:'wx',mode:0o600});
    console.log('DONE',engine,run,summary.files);
  }catch(err){
    console.log('FAIL',engine,err.status,err.message.slice(0,120),err.stack?.split('\n').slice(1,4),usage);
    process.exitCode=1;
  }
}
