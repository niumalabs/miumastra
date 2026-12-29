export type PraxisSales={extended?:true;materials:boolean;assignments:'none'|'read'|'submit';only?:boolean;tasks?:boolean;projectId:string}
export type PraxisStatus={
  sales?:PraxisSales
  command:string;active:boolean;revision?:string|null;invalid?:boolean;offline?:boolean
  reports?:boolean;write?:boolean;drafts?:boolean;reminders?:boolean
  issuedAt?:number;expiresAt?:number|null;expired?:boolean
}

// Keep the preset explicit. Adding a connector capability must not grant it implicitly.
export const fullPermissions=Object.freeze({
  tasks:true,write:true,materials:true,reminders:true,read:true,submit:true,reports:true,drafts:true
})
export type Capability=keyof typeof fullPermissions
export function permissionsOf(access:PraxisStatus):Record<Capability,boolean>{
  const sales=access.sales
  return {
    tasks:sales?.tasks??!sales?.only,write:!!access.write,
    materials:!!sales?.materials,reminders:!!access.reminders,
    read:!!sales&&sales.assignments!=='none',submit:sales?.assignments==='submit',
    reports:!!access.reports,drafts:!!access.drafts
  }
}
export function isFullAccess(access:PraxisStatus){
  return access.sales?.projectId===''&&Object.values(permissionsOf(access)).every(Boolean)
}
