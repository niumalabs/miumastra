// Shared by the router and the services. Keep this module free of platform APIs.
export const statusLabels=Object.freeze({todo:'待处理',doing:'进行中',waiting:'等反馈',done:'已完成',closed:'已关闭'});
const active=/** @type {const} */ (['todo','doing','waiting']);
export const boardStages=Object.freeze(/** @type {const} */ ([...active,'done']));
export const isOpenStatus=status=>active.includes(status);
export const taskIsOpen=task=>isOpenStatus(task.status);

// Only these columns can be supplied by an editor. Completion and deletion use transitions.
export const taskColumns=Object.freeze(['title','notes','status','listId','projectId','priority','startDate','startTime','dueDate','dueTime']);
export const draftFields=Object.freeze([...taskColumns,'milestone','tags','steps','repeat','reminders']);
