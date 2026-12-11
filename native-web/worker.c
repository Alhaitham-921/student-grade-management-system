#include "../zuoyezuihou/maintenance.h"
#include "cJSON.h"
#include <windows.h>
#include <io.h>
#include <math.h>
static unsigned revision=1;
static int portableDemo;
static const char *str(cJSON*j,const char*k){cJSON*v=cJSON_GetObjectItemCaseSensitive(j,k);return cJSON_IsString(v)?v->valuestring:"";}
static int num(cJSON*j,const char*k){double v=cJSON_GetNumberValue(cJSON_GetObjectItemCaseSensitive(j,k));return isfinite(v)&&v>=-1&&v<=2147483647&&v==floor(v)?(int)v:-1;}
static void text(cJSON*j,const char*k,const char*v){cJSON_AddStringToObject(j,k,v);}
static int actor(const char*id){for(int i=0;i<userCount;i++)if(!strcmp(id,users[i].username)){currentUser=users[i];return i;}return -1;}
static int visible(Student*s){return currentUser.type==ADMIN||(currentUser.type==TEACHER&&hasTeacherAccess(s))||(currentUser.type==STUDENT&&!strcmp(currentUser.username,s->stuNum));}
static int requiresPasswordChange(const User *user){return !portableDemo&&user->type==ADMIN&&verifyPassword("admin",user->password);}
static cJSON* userView(int i){cJSON*j=cJSON_CreateObject();text(j,"username",users[i].username);text(j,"name",displayName(users[i].username));cJSON_AddNumberToObject(j,"role",users[i].type);text(j,"course",users[i].teachCourse);cJSON_AddBoolToObject(j,"mustChangePassword",requiresPasswordChange(&users[i]));return j;}
static cJSON* snapshot(void){cJSON*j=cJSON_CreateObject(),*ss=cJSON_AddArrayToObject(j,"students"),*cc=cJSON_AddArrayToObject(j,"classes"),*uu=cJSON_AddArrayToObject(j,"users");for(int i=0;i<studentCount;i++){Student*s=&students[i];if(!visible(s))continue;cJSON*r=cJSON_CreateObject();text(r,"id",s->stuNum);text(r,"name",s->name);cJSON_AddNumberToObject(r,"classId",studentClass(s->stuNum));cJSON*cs=cJSON_AddArrayToObject(r,"grades");for(int k=0;k<s->courseCount;k++){cJSON*g=cJSON_CreateObject();text(g,"course",s->courses[k].course);cJSON_AddNumberToObject(g,"score",s->courses[k].score);cJSON_AddItemToArray(cs,g);}cJSON*t=cJSON_AddArrayToObject(r,"teachers");for(int k=0;k<s->teacherCount;k++)cJSON_AddItemToArray(t,cJSON_CreateString(s->teachers[k]));cJSON_AddItemToArray(ss,r);}for(int c=0;c<classCount;c++){int show=currentUser.type==ADMIN;for(int i=0;i<studentCount;i++)if(visible(&students[i])&&studentClass(students[i].stuNum)==c)show=1;if(!show)continue;cJSON*r=cJSON_CreateObject();cJSON_AddNumberToObject(r,"id",c);text(r,"name",schoolClasses[c].name);cJSON_AddBoolToObject(r,"inactive",classInactive[c]);cJSON_AddItemToArray(cc,r);}for(int i=0;i<userCount;i++)if(currentUser.type==ADMIN||!strcmp(users[i].username,currentUser.username))cJSON_AddItemToArray(uu,userView(i));return j;}
static void addClassRanking(cJSON *data) {
    cJSON *members = cJSON_AddArrayToObject(data, "classRanking");
    int classId = studentClass(currentUser.username);
    if (classId < 0 || classId >= classCount) return;
    for (int i = 0; i < studentCount; i++) {
        Student *student = &students[i];
        if (studentClass(student->stuNum) != classId) continue;
        cJSON *member = cJSON_CreateObject();
        text(member, "id", student->stuNum);
        text(member, "name", student->name);
        cJSON *grades = cJSON_AddArrayToObject(member, "grades");
        for (int k = 0; k < student->courseCount; k++) {
            cJSON *grade = cJSON_CreateObject();
            text(grade, "course", student->courses[k].course);
            cJSON_AddNumberToObject(grade, "score", student->courses[k].score);
            cJSON_AddItemToArray(grades, grade);
        }
        cJSON_AddItemToArray(members, member);
    }
}
#include "extended.h"
static const char *saveExamEvents(cJSON *params)
{
    const char *kind = str(params, "kind");
    const char *event = NULL;
    if (!strcmp(kind, "create") && (currentUser.type == ADMIN || currentUser.type == TEACHER))
        event = "assessment-create";
    else if (!strcmp(kind, "category") && (currentUser.type == ADMIN || currentUser.type == TEACHER))
        event = "assessment-category";
    else if (!strcmp(kind, "grades") && currentUser.type == TEACHER)
        event = "assessment-grades";
    else if (!strcmp(kind, "rule") && currentUser.type == TEACHER)
        event = "assessment-rule";
    else if (!strcmp(kind, "submit") && currentUser.type == TEACHER)
        event = "assessment-submit";
    else if ((!strcmp(kind, "publish") || !strcmp(kind, "return")) && currentUser.type == ADMIN)
        event = !strcmp(kind, "publish") ? "assessment-publish" : "assessment-return";
    else if (!strcmp(kind, "request") && currentUser.type == STUDENT)
        event = "assessment-request";
    else if (!strcmp(kind, "resolve") && currentUser.type == TEACHER)
        event = "assessment-resolve";
    if (!event) return "无权操作";

    cJSON *parts = cJSON_GetObjectItemCaseSensitive(params, "parts"), *part;
    if (!cJSON_IsArray(parts) || cJSON_GetArraySize(parts) < 1) return "没有变更可保存";
    cJSON_ArrayForEach(part, parts) {
        if (!cJSON_IsString(part) || !part->valuestring || strlen(part->valuestring) >= 1900 ||
            strpbrk(part->valuestring, "\r\n\t")) return "考试数据超出单条记录容量";
    }
    cJSON_ArrayForEach(part, parts) auditEvent(event, part->valuestring);
    return saveAll() ? NULL : "保存失败，已回滚";
}
static const char* mutate(const char*op,cJSON*p){
 if(!strcmp(op,"assessment"))return saveExamEvents(p);
 if(!strcmp(op,"password")){const char*old=str(p,"oldPassword"),*pass=str(p,"password");if(!verifyPassword(old,currentUser.password))return "当前密码错误";if(strlen(pass)<6||strlen(pass)>19||!strcmp(pass,"admin"))return "密码须为6–19字节，不能使用默认密码";int i=actor(currentUser.username);hashPassword(pass,users[i].password);auditEvent("password-change",currentUser.username);return saveAll()?NULL:"保存失败，已回滚";}
 if(!strcmp(op,"grade")){int i=findStudentIndex(str(p,"id"));cJSON*v=cJSON_GetObjectItem(p,"score");if(currentUser.type!=TEACHER||i<0||!hasTeacherAccess(&students[i]))return "无权操作";if(!cJSON_IsNumber(v)||!isfinite(v->valuedouble)||v->valuedouble<0||v->valuedouble>100)return "成绩必须为0–100";Student*s=&students[i];int k=courseIndex(s,currentUser.teachCourse);
 const char *mode = str(p, "mode");
 if (*mode && strcmp(mode, "new") && strcmp(mode, "correct")) return "录入方式无效";
 if (!strcmp(mode, "correct")) {
     if (k < 0 || num(p, "record") < 0) return "没有可更正的成绩";
     double original = cJSON_GetNumberValue(cJSON_GetObjectItem(p, "original"));
     if (!isfinite(original)) return "原成绩无效";
     int current = cJSON_IsTrue(cJSON_GetObjectItem(p, "current"));
     const char *reason = str(p, "reason");
     if (strlen(reason) > 300 || strpbrk(reason, "\r\n\t")) return "更正原因过长或包含无效字符";
     char detail[556];
     snprintf(detail, sizeof(detail), "student=%s course=%s before=%.9g after=%.9g target=%d current=%d%s%s",
         s->stuNum, currentUser.teachCourse, original, (float)v->valuedouble, num(p, "record"), current,
         *reason ? " reason=" : "", reason);
     if (current) s->courses[k].score = (float)v->valuedouble;
     auditEvent("score-correction", detail);
     return saveAll()?NULL:"保存失败，已回滚";
 }
 if (!strcmp(mode, "new") && !*str(p, "exam")) return "请输入考试名称";
 char before[32] = "NA";
 if (k >= 0) snprintf(before, sizeof(before), "%.9g", s->courses[k].score);
 const char *exam = str(p, "exam");
 if (strlen(exam) > 60 || strpbrk(exam, "\r\n\t")) return "考试名称过长或包含无效字符";
 if(k<0){int c=studentClass(s->stuNum);if(c<0||classInactive[c]||s->courseCount>=MAX_COURSES)return "班级停用或课程容量已满";k=s->courseCount++;strcpy(s->courses[k].course,currentUser.teachCourse);}s->courses[k].score=(float)v->valuedouble;
 char detail[256];
 snprintf(detail, sizeof(detail), "student=%s course=%s before=%s after=%.9g%s%s",
     s->stuNum, currentUser.teachCourse, before, s->courses[k].score,
     *exam ? " exam=" : "", exam);
 if (num(p, "roundId") > 0) {
     snprintf(detail, sizeof(detail), "student=%s course=%s before=%s after=%.9g round=%d exam=%s",
         s->stuNum, currentUser.teachCourse, before, s->courses[k].score, num(p, "roundId"), exam);
 }
 if (*exam) auditEvent("exam-score", detail);
 return saveAll()?NULL:"保存失败，已回滚";}
 if(!strcmp(op,"batch"))return extended(op,p);
 if(currentUser.type!=ADMIN)return "无权操作";
 if (!strcmp(op, "exam-round")) {
     char *detail = cJSON_PrintUnformatted(p);
     if (!detail) return "创建考试失败";
     if (strlen(detail) >= 1900) { free(detail); return "科目清单过长"; }
     auditEvent("exam-round", detail);
     free(detail);
     return saveAll() ? NULL : "保存失败，已回滚";
 }
 if(!strcmp(op,"seed"))return seedDemoData(1)?NULL:"示例数据初始化失败或已执行";
 if (!strcmp(op, "class-teachers")) {
     const char *teacher = str(p, "teacher"), *mode = str(p, "mode");
     int c = num(p, "id"), adding = !strcmp(mode, "add"), found = 0;
     if (c < 0 || c >= classCount || !schoolClasses[c].count) return "班级不存在或没有学生";
     if (!adding && strcmp(mode, "remove")) return "授课调整方式无效";
     for (int i = 0; i < userCount; i++)
         if (users[i].type == TEACHER && !strcmp(users[i].username, teacher)) found = 1;
     if (!found) return "教师不存在";
     for (int apply = 0; apply <= 1; apply++) {
         for (int i = 0; i < schoolClasses[c].count; i++) {
             int index = findStudentIndex(schoolClasses[c].members[i]);
             if (index < 0) return "班级成员记录无效";
             Student *student = &students[index];
             int slot = 0;
             while (slot < student->teacherCount && strcmp(student->teachers[slot], teacher)) slot++;
             if (adding && slot == student->teacherCount) {
                 if (student->teacherCount >= MAX_TEACHERS_PER_STUDENT) return "班内有学生已达到教师数量上限";
                 if (apply) strcpy(student->teachers[student->teacherCount++], teacher);
             } else if (!adding && slot < student->teacherCount) {
                 if (student->teacherCount <= 1) return "班内有学生仅剩此教师，请先添加其他教师";
                 if (apply) {
                     student->teacherCount--;
                     memmove(student->teachers[slot], student->teachers[slot + 1],
                         (student->teacherCount - slot) * sizeof(student->teachers[0]));
                     memset(student->teachers[student->teacherCount], 0, sizeof(student->teachers[0]));
                 }
             }
         }
     }
     char detail[160];
     snprintf(detail, sizeof(detail), "class=%d teacher=%s mode=%s", c, teacher, mode);
     auditEvent("web-class-teachers", detail);
     return saveAll() ? NULL : "保存失败，已回滚";
 }
 if(!strcmp(op,"class")){const char*n=str(p,"name");int c=num(p,"id");if(!*n||strlen(n)>=CLASS_NAME_LEN)return "班级名称无效";for(int i=0;i<classCount;i++)if(i!=c&&!strcmp(n,schoolClasses[i].name))return "班级重名";if(c<0){if(classCount>=MAX_CLASSES)return "班级容量已满";c=classCount++;memset(&schoolClasses[c],0,sizeof(SchoolClass));}if(c>=classCount)return "班级不存在";strcpy(schoolClasses[c].name,n);classInactive[c]=cJSON_IsTrue(cJSON_GetObjectItem(p,"inactive"));auditEvent("web-class",n);return saveAll()?NULL:"保存失败";}
 if(!strcmp(op,"teacher")){User u={0};const char*id=str(p,"id"),*name=str(p,"name"),*course=str(p,"course"),*pass=str(p,"password");if(strlen(id)>=20||strlen(course)>=30||!validTeacherId(id)||!validPersonName(name)||strlen(name)>=60||!*course||strspn(course," \t\r\n")==strlen(course)||strpbrk(course,"\r\n\t"))return "教师字段无效";int x=-1;for(int i=0;i<userCount;i++)if(!strcmp(users[i].username,id))x=i;if(x>=0){if(users[x].type!=TEACHER)return "账号冲突";char detail[256];snprintf(detail,sizeof(detail),"teacher=%s course-before=%s course-after=%s",id,users[x].teachCourse,course);strcpy(userDisplayNames[x],name);strcpy(users[x].teachCourse,course);auditEvent("web-teacher",detail);return saveAll()?NULL:"保存失败，已回滚";}if(strlen(pass)<6||strlen(pass)>19)return "密码须6–19字节";strcpy(u.username,id);strcpy(u.teachCourse,course);u.type=TEACHER;hashPassword(pass,u.password);return createTeacher(&u,name)==RESULT_OK?NULL:"创建失败";}
 if(!strcmp(op,"student")){Student s={0};const char*id=str(p,"id"),*name=str(p,"name");int c=num(p,"classId");if(!validStudentId(id)||!validPersonName(name)||strlen(name)>=20||c<0||c>=classCount||classInactive[c])return "学生字段或班级无效";strcpy(s.stuNum,id);strcpy(s.name,name);cJSON*t=cJSON_GetObjectItem(p,"teachers");if(!cJSON_IsArray(t)||cJSON_GetArraySize(t)<1||cJSON_GetArraySize(t)>10)return "须选择1–10位教师";cJSON*v; cJSON_ArrayForEach(v,t){if(!cJSON_IsString(v)||strlen(v->valuestring)>=20)return "教师无效";int found=0;for(int i=0;i<userCount;i++)if(users[i].type==TEACHER&&!strcmp(users[i].username,v->valuestring))found=1;if(!found)return "教师不存在";for(int k=0;k<s.teacherCount;k++)if(!strcmp(s.teachers[k],v->valuestring))return "教师重复";strcpy(s.teachers[s.teacherCount++],v->valuestring);}int i=findStudentIndex(id);if(i<0)return createStudent(&s,c)==RESULT_OK?NULL:"创建失败";strcpy(students[i].name,name);memcpy(students[i].teachers,s.teachers,sizeof(s.teachers));students[i].teacherCount=s.teacherCount;for(int u=0;u<userCount;u++)if(!strcmp(users[u].username,id))strcpy(userDisplayNames[u],name);removeClassMember(id);strcpy(schoolClasses[c].members[schoolClasses[c].count++],id);auditEvent("web-student",id);return saveAll()?NULL:"保存失败";}
 return extended(op,p);
}
int main(int argc, char **argv){portableDemo=argc==2&&!strcmp(argv[1],"--portable-demo");FILE*out=_fdopen(_dup(_fileno(stdout)),"w");_dup2(_fileno(stderr),_fileno(stdout));if(!storageOpen())return 1;loadAll();initSystem();if(!migrateTeachers())return 1;fprintf(out,"{\"ready\":true}\n");fflush(out);char*line=malloc(1024*1024);while(fgets(line,1024*1024,stdin)){cJSON*q=cJSON_Parse(line),*r=cJSON_CreateObject(),*p=cJSON_GetObjectItem(q,"params");const char*op=str(q,"op");const char*error=NULL;cJSON_AddNumberToObject(r,"id",num(q,"id"));memset(&currentUser,0,sizeof(currentUser));if(!strcmp(op,"login")){int i=actor(str(p,"username"));if(i<0||!verifyPassword(str(p,"password"),users[i].password)||(users[i].type==TEACHER&&!validPersonName(userDisplayNames[i])))error="账号、密码错误或教师姓名待完善";else cJSON_AddItemToObject(r,"data",userView(i));auditLogin(str(p,"username"),error==NULL);}else{int i=actor(str(q,"actor"));if(i<0)error="登录已失效";else if(requiresPasswordChange(&currentUser)&&strcmp(op,"password"))error="请先修改默认密码";else if(!strcmp(op,"snapshot")){
    cJSON *data = snapshot();
    if (currentUser.type == STUDENT) addClassRanking(data);
    cJSON_AddItemToObject(r,"data",data);
}else if((unsigned)num(q,"revision")!=revision)error="数据已更新，请刷新后重试";else{error=mutate(op,p);if(!error){revision++;cJSON_AddBoolToObject(r,"data",1);}}}if(error)text(r,"error",error);cJSON_AddNumberToObject(r,"revision",revision);char*s=cJSON_PrintUnformatted(r);fprintf(out,"%s\n",s);fflush(out);free(s);cJSON_Delete(r);cJSON_Delete(q);memset(&currentUser,0,sizeof(currentUser));}free(line);return 0;}
