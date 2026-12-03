export const baseId='appInventory00001';
export const archiveBase='appInventory00002';
export const table='tblInventory00001';
export const archiveTable='tblInventory00002';
export const obsolete='recInventory00001';
export const sibling='recInventory00002';
export const formula='{Status}="Reorder"';
export const matchIds=Array.from({length:101},(_,i)=>'recStock'+String(i+1).padStart(9,'0'));
