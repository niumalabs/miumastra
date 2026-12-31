import {currentActivity} from './sales-records.mjs';
import {proofSheet} from './report-proof.mjs';
import {readLegacyLayoutPreference} from './legacy-layout.mjs';
import {workspaceBackupLimit} from './workbench-json-backup.mjs';

// A synchronous read model shared by the desktop and preview APIs.
export function readWorkspaceSnapshot({db,kind,day,extended,localRelease,canBackup=localRelease,projectTarget},
  {reports,tasks,intake,catalog,reminders,attachmentService,organizer,filtersService},
  {reportBody,manualReport,reportCandidates}){
  const materials=reports.getMaterials(kind,day),draft=reports.getReport(kind,day);
  const taskOrigins=extended?db.prepare(`SELECT DISTINCT s.task_id AS taskId,m.id AS hearingRecordId,m.title AS hearingRecordTitle
    FROM task_sources s JOIN meetings m ON m.id=s.source_id
      OR (m.source_key=s.source_id AND NOT EXISTS(SELECT 1 FROM meetings WHERE id=s.source_id))
    JOIN tasks t ON t.id=s.task_id
    WHERE s.source_kind='hearing' AND t.deleted_at IS NULL AND m.deleted_at IS NULL ORDER BY s.task_id,m.id`).all():undefined;
  const visible=currentActivity(db);
  const taskActivities=db.prepare(
    "SELECT taskId,kind,detail,whenAt,projectId,actor FROM (SELECT a.task_id AS taskId,t.project_id AS projectId,a.actor,a.kind,a.detail,a.occurred_at AS whenAt,ROW_NUMBER() OVER (PARTITION BY a.task_id ORDER BY a.recorded_at DESC,a.rowid DESC) AS position FROM task_activities a JOIN tasks t ON t.id=a.task_id WHERE t.deleted_at IS NULL) WHERE position<=25 ORDER BY taskId,position"
  ).all().filter(r=>visible(r,r.taskId,r.projectId)).map(({actor,projectId,...row})=>{
    const origin=actor?.startsWith('sales/')?'项目':({weixin:'微信',dingtalk:'钉钉',hearing:'听记',feishu:'飞书'})[actor];
    return origin?{...row,origin}:row;
  });
  const taskReminders=extended?reminders.list():undefined;
  const taskAttachments=db.prepare(`SELECT a.task_id AS taskId,a.id,a.name,a.mime AS type,a.byte_length AS size
    FROM attachments a JOIN tasks t ON t.id=a.task_id WHERE t.deleted_at IS NULL ORDER BY a.task_id,a.id`).all();
  return {
    hasDeletedTasks:extended?!!db.prepare('SELECT 1 FROM tasks WHERE deleted_at IS NOT NULL LIMIT 1').get():undefined,
    tasks:tasks.list({includeClosed:true}),
    projects:catalog.listProjects(),
    lists:catalog.listLists({includeArchived:true}),
    messageOrigins:extended?intake.messageOrigins():undefined,
    taskOrigins,taskActivities,taskAttachments,taskReminders,
    attachmentFiles:Boolean(attachmentService),
    ...(canBackup?{backup:{maxBytes:workspaceBackupLimit}}:{}),
    ...(localRelease?{projectAi:projectTarget()}:{}),
    organizer:extended?organizer.list():undefined,
    savedFilters:filtersService.list(),
    legacyLayout:readLegacyLayoutPreference(db),
    report:{
      draft,materials,proof:proofSheet(reports,materials,draft),manualAi:Boolean(manualReport),
      ...(reportBody?{canUndo:reportBody.canUndo(draft)}:{}),
      ...(reportCandidates?{candidateStatus:reportCandidates.inspect({kind,day})}:{})
    },
    reviews:reports.listReviews({from:materials.periodStart,to:materials.periodEnd}),
    kind:materials.kind,day
  };
}
