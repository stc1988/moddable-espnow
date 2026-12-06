import json,re,sys
from pathlib import Path
root=Path(sys.argv[1])
rows=[json.loads(s) for s in (root/'benchmark.jsonl').read_text().splitlines()]
snapshots=[]; events=[]; current={}; times={}; history=None
for row in rows:
 if row['type']!='stdout':continue
 line=re.sub(r'\x1b\[[0-9;]*[A-Za-z]','',row['text']).replace('(xsdb) ','')
 m=re.search(r'MPACK_BENCH (\{.*\})',line)
 if m: events.append(dict(json.loads(m[1]),host_ms=row['ms']))
 m=re.match(r'  (.*?)\s{2,}([\d,]+)(?: / ([\d,]+))? (.*)$',line)
 if m:
  name,used,capacity,unit=m.groups(); current[name]={'value':int(used.replace(',','')),'unit':unit}
  if capacity: current[name]['capacity']=int(capacity.replace(',',''))
 m=re.search(r'\(Captured (\d+) snapshots\)',line)
 if m:
  count=int(m[1])
  if current and count!=history: snapshots.append({'host_ms':row['ms'],'history_count':count,'instruments':current})
  current={};history=count
start=next(e['host_ms'] for e in events if e['event']=='start')
done=next((e['host_ms'] for e in events if e['event']=='done'),float('inf'))
phases={'baseline': [s for s in snapshots if start+1000<s['host_ms']<start+4900], 'workload':[s for s in snapshots if start+6000<s['host_ms']<done], 'recovery':[s for s in snapshots if s['host_ms']>done+1000]}
metrics=['Chunk used','Slot used','Stack used','System bytes free','CPU 0','CPU 1','Timers','Network sockets','Files','Garbage collections']
summary={}
for name,ss in phases.items():
 summary[name]={'count':len(ss),'metrics':{}}
 for metric in metrics:
  vals=[s['instruments'][metric]['value'] for s in ss if metric in s['instruments']]
  if vals:summary[name]['metrics'][metric]={'min':min(vals),'max':max(vals),'unit':ss[0]['instruments'][metric]['unit']}
output={'phases':summary,'snapshots':snapshots,'events':events,'interval_policy':'One reading per changed history count; excludes first 1s after start marker and first 1s after done; workload includes warmups, waits, and both implementations.'}
(root/'resource-analysis.json').write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(summary,ensure_ascii=False,indent=2))
