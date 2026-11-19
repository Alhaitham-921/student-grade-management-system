"""Isolated teacher-course regression; creates fixtures, never deletes files or records."""
from pathlib import Path
import subprocess,os,json,urllib.request,urllib.error,http.cookiejar,time
ROOT=Path(__file__).resolve().parents[1]
worker=max((p for p in (ROOT/'build').glob('web-*/sgms-worker.exe')),key=lambda p:p.stat().st_mtime)
fixture=ROOT/'build'/('teacher-edit-'+time.strftime('%Y%m%d-%H%M%S'))
fixture.mkdir()
env=dict(os.environ,SGMS_WORKER=str(worker),SGMS_DATA=str(fixture),SGMS_DEMO='1',PORT='38001',HOST='127.0.0.1')
class Client:
 def __init__(self):
  self.http=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()));self.csrf='';self.rev=1
  assert self.call('session')['testMode']
 def call(self,route,body=None,fail=False):
  req=urllib.request.Request('http://127.0.0.1:38001/api/'+route,data=None if body is None else json.dumps(body).encode(),headers={'Content-Type':'application/json','x-csrf-token':self.csrf})
  try:
   with self.http.open(req,timeout=10) as r:j=json.load(r)
  except urllib.error.HTTPError as e:j=json.load(e)
  self.csrf=j.get('csrf',self.csrf);self.rev=j.get('revision',self.rev)
  assert bool(j.get('error'))==fail,j
  return j
 def act(self,op,params,fail=False,rev=None):return self.call('action/'+op,{'params':params,'revision':self.rev if rev is None else rev},fail)
def start():
 p=subprocess.Popen(['node',str(ROOT/'web/server.mjs')],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,encoding='utf8')
 assert 'http://localhost:38001' in p.stdout.readline();return p
p=start()
try:
 a=Client();a.call('login',{'username':'admin','password':'admin'});a.act('password',{'oldPassword':'admin','password':'TestAdmin123'})
 a.act('class',{'id':-1,'name':'测试班','inactive':False});a.act('teacher',{'id':'T0001','name':'张三','course':'111','password':'TestTeacher123'})
 a.act('student',{'id':'001','name':'测试学生','classId':0,'teachers':['T0001']})
 t=Client();t.call('login',{'username':'T0001','password':'TestTeacher123'});t.call('snapshot');t.act('grade',{'id':'001','score':80})
 a.call('snapshot');before=a.call('snapshot')['data'];old=a.rev
 a.act('teacher',{'id':'T0001','name':'张三','course':'物理'})
 t.call('snapshot',fail=True) # Old course session invalidated.
 data=a.call('snapshot')['data'];assert next(u for u in data['users']if u['username']=='T0001')['course']=='物理'
 assert data['students']==before['students'] # History/teaching assignments unaffected.
 a.act('teacher',{'id':'T0001','name':'张三','course':'英语'},True,old)
 for course in ['', '   ', '物理\n', '物'*10]:a.act('teacher',{'id':'T0001','name':'张三','course':course},True)
 t=Client();u=t.call('login',{'username':'T0001','password':'TestTeacher123'})['data'];assert u['course']=='物理'
 t.call('snapshot');t.act('grade',{'id':'001','score':90});t.act('teacher',{'id':'T0001','name':'张三','course':'英语'},True)
 data=t.call('snapshot')['data'];assert data['students'][0]['grades']==[{'course':'111','score':80},{'course':'物理','score':90}]
 logs=a.call('audit')['data'];assert 'course-before=111 course-after=物理' in logs
 p.terminate();p.wait(timeout=5);p=start();a=Client();a.call('login',{'username':'admin','password':'TestAdmin123'});data=a.call('snapshot')['data'];assert next(u for u in data['users']if u['username']=='T0001')['course']=='物理'
 print('PASS: course edit without password, old password preserved, historical grades preserved, teacher sessions refreshed, new-course writes, validation, stale revisions, audit, restart persistence.')
finally:
 p.terminate();p.wait(timeout=5)
