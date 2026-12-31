import {historicalClient} from './legacy-client.mjs'
// VM fixtures have a minimal document, without a Vue mount target. Run the
// shipped model functions in that same realm so dates and canvas use its DOM.
import {Script} from 'node:vm';
import {readFileSync} from 'node:fs';

const board=new Script(historicalClient('workbench-board.js'),{filename:'workbench-board.js'});
export function loadClassicModels(context) {
  const doc=context.document,create=doc.createElement;
  if(!create)doc.createElement=()=>({});
  try{board.runInContext(context);}
  finally{if(!create)delete doc.createElement;}
  const ui=context.NiumaBoardUI;
  context.NiumaBoardUI=Object.fromEntries(Object.entries(ui).filter(([key])=>!/^render(?!MeetingCard)|^mount|^unmount|^install/.test(key)));
}
