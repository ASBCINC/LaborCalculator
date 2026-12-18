import fs from 'fs';
const h=fs.readFileSync('calendar.html','utf8'),m=h.match(/const DT_BOOKMARK = ("(?:[^"\\]|\\.)*");/);const bm=JSON.parse(m[1]);const a=bm.indexOf('const tasks=async T=>{'),b=bm.indexOf('R.push(r)}return R};',a);const src=bm.slice(a,b+20);
const calls=[];globalThis.fetch=async(u,o={})=>{const p=u.replace('https://api.d-tools.cloud/','');calls.push((o.method||'GET')+' '+p.split('?')[0].split('/').pop());let b='';
if(/GetUsers/.test(p))b=[{id:26666,name:'Anthony Ward'}];else if(/GetProjectsByStages/.test(p))b=JSON.parse(o.body).page===1?[{projects:[{id:52191,name:'BC - 45 Mission Trail Rd',number:'BC-P-283'}]}]:[{projects:[]}];else if(/GetProjectTaskGroups/.test(p))b=[{id:28736,name:'Rough-In'}];else if(/CreateProjectTask/.test(p))b={id:9};else if(/GetProjectFiles/.test(p))b=[{id:1}];else if(/GetProjectItems/.test(p))b={items:[{id:3}],hasMoreItems:false};
return{ok:true,status:200,text:async()=>typeof b==='string'?b:JSON.stringify(b)}};
const tasks=new Function('A','h',src+';return tasks;')('https://api.d-tools.cloud/',{});
console.log(JSON.stringify(await tasks([{id:'x',number:'BC-P-283',name:'T',group:'Rough-In',people:['Anthony Ward'],dates:['2026-12-31'],start:'09:00',end:'10:00',files:true,parts:true}])),calls.length);
