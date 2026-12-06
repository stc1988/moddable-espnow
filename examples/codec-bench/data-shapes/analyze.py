from pathlib import Path
import json,bisect,re,statistics,hashlib,sys
root=Path(sys.argv[1]).resolve()
if not (root/"run-metadata.json").is_file(): raise SystemExit("Expected a run directory containing run-metadata.json")
all_runs=[]
for p in sorted(root.glob("*.jsonl")):
 rows=[json.loads(s) for s in p.read_text().splitlines()]
 lines=[r for r in rows if r['type']=='stdout']; text=''; ends=[]
 for r in lines: text+=r['text']+'\n'; ends.append(len(text))
 dec=json.JSONDecoder(); events=[]; i=0
 while i<len(text):
  try: event,n=dec.raw_decode(text,i)
  except ValueError: i+=1; continue
  i=n
  if isinstance(event,dict) and 'event' in event:
   event['host_ms']=lines[bisect.bisect_left(ends,n)]['ms']; events.append(event)
 phases=[]; bench=[]; snapshots=[]; seen=set()
 for e in events:
  if e['event']=='log':
   s=e['data']['text']
   if s.startswith('BENCH '): bench.append(json.loads(s[6:]))
   m=re.search(r'phase=(\S+) start t_ms=([\d.]+)',s)
   if m: phases.append({'name':m[1],'host_ms':e['host_ms'],'app_ms':float(m[2])})
  elif e['event']=='info_instruments' and e.get('thread')==1:
   h=e['data']['historyCount']
   if h in seen: continue
   seen.add(h)
   ss={'host_ms':e['host_ms'],'historyCount':h,'instruments':e['data']['instruments']}
   if snapshots: ss['interval_start_lower_ms']=snapshots[-1]['host_ms']-1000
   snapshots.append(ss)
 stats={}
 for a,b in zip(phases,phases[1:]):
  ss=[s for s in snapshots if s.get('interval_start_lower_ms',-1)>=a['host_ms'] and s['host_ms']<b['host_ms']-500]
  metrics={}
  if ss:
   for k in ss[0]['instruments']:
    vs=[float(next(v['value'] for v in s['instruments'] if v['name']==k['name'])) for s in ss]
    metrics[k['name']]={'min':min(vs),'max':max(vs),'sample_mean':sum(vs)/len(vs),'unit':k['unit']}
  stats[a['name']]={'samples':len(ss),'host_ms':[s['host_ms'] for s in ss],'metrics':metrics}
 completed=any(a['name']=='done' for a in phases)
 out={'codec':p.stem,'completed':completed,'raw_log':str(p),'bench':bench,'phases':phases,'distinct_snapshots':len(snapshots),'stats':stats,'snapshots':snapshots,'stops':[e for e in events if e['event']=='stopped'],'threads':[e for e in events if e['event']=='info_threads'],'last_record':rows[-1]}
 (root/(p.stem+'-analysis.json')).write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
 all_runs.append(out)
 print(p.stem,'completed',completed,'snapshots',len(snapshots),'stops',len(out['stops']))
 for x in bench:
  if x['event']=='validated': print(' ',x['case'],'B=',x['size_mean'])
  else: print(' ',x['case'],x['direction'],'us/op=',round(x['us_per_op'],2),'us/record=',round(x['us_per_record'],2))
metadata=json.load(open(Path(__file__).with_name("protocol.json")))
metadata.update(json.load(open(root/"run-metadata.json")))
metadata['runs']=all_runs
metadata['summary']=[]
for run in all_runs:
 if not run['completed'] or run['stops']: raise SystemExit(f"Incomplete run: {run['codec']}")
 for case in (('imu-packet',) if run['codec'] in ('imu-cbor','imu-cbor-numbers') else ('integer6','float6','integer48')):
  val=next(x for x in run['bench'] if x['event']=='validated' and x['case']==case)
  en=next(x for x in run['bench'] if x['event']=='result' and x['case']==case and x['direction']=='encode')
  de=next(x for x in run['bench'] if x['event']=='result' and x['case']==case and x['direction']=='decode')
  metadata['summary'].append({'codec':run['codec'],'case':case,'size_mean_bytes':val['size_mean'],'encode_us_per_record':en['us_per_record'],'decode_us_per_record':de['us_per_record'],'encode_us_per_payload':en['us_per_op'],'decode_us_per_payload':de['us_per_op']})
(root/'comparison.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2)+'\n')
if len(sys.argv)>2:
 baseline=json.load(open(sys.argv[2]))
 print('Change vs baseline: positive means larger/slower; each time normalized per six-value record.')
 for key in ('target','build','sdk_commit','protocol_version'):
  if metadata.get(key)!=baseline.get(key): print('Condition differs:',key,baseline.get(key),'->',metadata.get(key))
 for s in metadata['summary']:
  old=next((x for x in baseline['summary'] if (x['codec'],x['case'])==({'cbor-numbers':'cbor','cdr-array':'cdr'}.get(s['codec'],s['codec']),s['case'])),None)
  if old:
   print(s['case'],s['codec'],{k:f"{(s[k]/old[k]-1)*100:+.2f}%" for k in ('encode_us_per_record','decode_us_per_record','size_mean_bytes')})
