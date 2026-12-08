#!/usr/bin/env python3
"""Convert an offline JSON export of Taskm [{id,...fields}] to idempotent D1 SQL."""
import json,sys,datetime
roles={'masteradmin':'master_admin','admin':'admin','developer':'developer','devloper':'developer','templateuploader':'template_uploader','designer':'designer'}
labels={'master_admin':'Master Admin','admin':'Admin','developer':'Developer','template_uploader':'Template Uploader','designer':'Designer'}
def quote(s): return "'"+str(s).replace("'","''")+"'"
def date(v):
 if isinstance(v,dict):
  sec=v.get('seconds',v.get('_seconds'))
  if sec is not None:return datetime.datetime.fromtimestamp(sec,datetime.timezone.utc).isoformat()
 return v if isinstance(v,str) and v else '1970-01-01T00:00:00Z'
rows=json.load(open(sys.argv[1])); assert isinstance(rows,list)
for row in rows:
 d=dict(row); id=d.pop('id'); role=roles.get(''.join(c for c in str(d.get('assignedRoleKey') or d.get('assignedRole') or '').lower() if c.isalpha()),'')
 if not role: raise ValueError(f'{id}: missing/unsupported role; explicitly assign before import')
 d['assignedRoleKey']=role;d['assignedRole']=labels[role];d['createdAt']=date(d.get('createdAt'));d['updatedAt']=date(d.get('updatedAt'));creator=d.pop('migrationCreatorKey',None) or d.get('createdByUid',''); team=d.get('createdByMteamId','')
 print('INSERT OR IGNORE INTO tasks VALUES('+','.join(map(quote,[id,json.dumps(d,ensure_ascii=False),role,team,creator,'legacy:'+id,d['createdAt']]))+');')
