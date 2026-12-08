const fs=require('node:fs/promises'),{execFileSync}=require('node:child_process');
async function ownedProcesses(root){
 if(process.platform==='linux'){
  const owned=[];for(const pid of await fs.readdir('/proc'))if(/^\d+$/.test(pid)){
   try{if((await fs.readFile('/proc/'+pid+'/cmdline','utf8')).includes(root))owned.push(Number(pid));}
   catch(error){if(!['ENOENT','EACCES','ESRCH'].includes(error.code))throw error;}
  }return owned;
 }
 const options={encoding:'utf8',timeout:15000,maxBuffer:16*1024*1024};
 if(process.platform==='darwin'){
  const lines=execFileSync('/bin/ps',['-axo','pid=,command='],options).split('\n').filter(line=>line.trim());
  if(!lines.length)throw Error('Inspect the empty macOS process table before claiming fixture cleanup.');
  return lines.flatMap(line=>{const row=/^\s*(\d+)\s+(.+)$/.exec(line);if(!row)throw Error('Inspect the macOS process-table response before claiming fixture cleanup.');return row[2].includes(root)?[Number(row[1])]:[];});
 }
 if(process.platform==='win32'){
  const rows=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';@{rows=@(Get-CimInstance Win32_Process | ForEach-Object {@{pid=[int]$_.ProcessId;command=[string]$_.CommandLine}})} | ConvertTo-Json -Depth 3 -Compress"],options)).rows;
  if(!Array.isArray(rows)||rows.some(row=>!Number.isSafeInteger(row.pid)||typeof row.command!=='string'))throw Error('Inspect the Windows process-table response before claiming fixture cleanup.');
  return rows.filter(row=>row.command.includes(root)).map(row=>row.pid);
 }
 throw Error('Provide an owned-process inspection for this platform before claiming fixture cleanup.');
}
module.exports={ownedProcesses};
