// Describes supported modes only. Installation, grants and device ownership are checked on the server.
export const runnerLimit=12;
export const runnerScope='本单在独立容器内读写文件和运行脚本，最多请求所选模型 '+runnerLimit+' 次，包含工具返回内容。';
const runner={icon:'robot',via:'工具与文件',model:true,description:runnerScope};
export const runnerLabels=Object.freeze({'hermes-agent':'Hermes Agent',dsh:'DeepSeek Harness'});
export const runnerNames=new Map(Object.entries(runnerLabels));
const modes=new Map(Object.entries({
  manual:{icon:'transfer',via:'手动',model:false,description:'复制协作单并自行转交。'},
  mcp:{icon:'link',via:'MCP',model:false,description:''},
  model:{icon:'model',via:'模型',model:true,description:'按岗位或本次委派选择模型，确认后执行。'},
  hermes:{icon:'robot',via:'OrbStack',model:true,description:'每个内置岗位使用独立容器。模型和密钥由罗盘管理。'},
}));
for(const mode of runnerNames.keys())modes.set(mode,runner);
const unknown={icon:'link',via:'不可用',model:false,description:'请重新选择执行渠道。'};
for(const info of [...modes.values(),unknown])Object.freeze(info);
export const channelInfo=mode=>modes.get(mode)??unknown;
export const isRunner=mode=>typeof mode==='string'&&Object.hasOwn(runnerLabels,mode);
export const usesModel=mode=>channelInfo(mode).model;
export const localOrder=r=>r.kind==='assignment'&&r.data.target==='agent'&&usesModel(r.data.mode);
export const pendingPhase=phase=>['offered','accepted','rework'].includes(phase);
export const pendingEmployeeOrder=r=>!r.archived&&localOrder(r)&&pendingPhase(r.phase);
