"""Run against a fresh local test deployment only."""
import os,uuid,requests
base="http://localhost:3000/api/v1/"
def call(path,auth='',**kw):
 r=requests.post(base+path,headers={'Authorization':'Bearer '+auth},json=kw,timeout=12)
 assert r.ok,(path,r.status_code,r.text[:180])
 return r.json()['data']
admin=call('auth/login',email=os.getenv('SEED_ADMIN_EMAIL','geonovaanalytics@gmail.com'),password=os.environ['SEED_ADMIN_PASSWORD'])['accessToken']
student=call('auth/register',fullName='Student QA',email=uuid.uuid4().hex+'@example.com',password=uuid.uuid4().hex+'A!')['accessToken']
c=call('courses',admin,title='Test '+uuid.uuid4().hex)['id']
m=call('courses/'+c+'/modules',admin,title='Module')['id']
call('modules/'+m+'/lessons',admin,title='Point data',type='ARTICLE',contentMd='A point stores location.')
call('courses/'+c+'/submit-review',admin)
call('courses/'+c+'/publish',admin)
call('courses/'+c+'/enroll',student)
bank=call('question-banks',admin,courseId=c,name='Basics')['id']
q=call('question-banks/'+bank+'/questions',admin,type='MCQ',stemMd='Which is a point?',options=[dict(id='a',text='Bus stop',isCorrect=True),dict(id='b',text='Route',isCorrect=False)])['id']
e=call('courses/'+c+'/exams',admin,title='Quiz',durationMinutes=10,questions=[dict(questionId=q,marks=2)])['examId']
call('exams/'+e+'/publish',admin)
paper=call('exams/'+e+'/attempts',student)
assert 'isCorrect' not in str(paper)
path='attempts/'+paper['attemptId']
call(path+'/answers',student,answers=[dict(questionId=q,selectedOptions=['a'])])
assert call(path+'/submit',student)['percentage']==100
print('Quiz passed')
a=call('courses/'+c+'/assignments',admin,title='Geometry',instructionsMd='Give one example of a point')['id']
s=call('assignments/'+a+'/submissions',student,files=[],notesMd='Stop')['submissionId']
call('submissions/'+s+'/submit',student)
call('submissions/'+s+'/grade',admin,finalScore=85,feedbackMd='Good')
print('Manual grading passed')
