import type { MeetingDetail } from '../api/types'
export function renderMeetingImage(row:MeetingDetail): HTMLCanvasElement | null
export function hearingSections(summary:string): {id:string;title:string;lines:string[];ranges?:string[]}[]
export function hearingImagePoint(value:string):{title:string;detail:string}
export function renderMeetingCard(row:Pick<MeetingDetail,'title'|'recordedAt'>,content:{
  excerpts:{title:string;text:string;action:boolean}[]
  tasks:{title:string;status:string;date?:string|null;assignee?:string}[]
}):HTMLCanvasElement|null
