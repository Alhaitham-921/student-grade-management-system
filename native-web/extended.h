static const char* extended(const char*op,cJSON*p){
 if (!strcmp(op, "batch")) {
     if (currentUser.type != TEACHER) return "无权导入";
     cJSON *rows = cJSON_GetObjectItem(p, "rows"), *row;
     int classId = num(p, "classId"), seen[MAX_STUDENTS] = {0};
     int overwrite = cJSON_IsTrue(cJSON_GetObjectItem(p, "overwrite"));
     if (!cJSON_IsArray(rows) || cJSON_GetArraySize(rows) < 1 || cJSON_GetArraySize(rows) > MAX_STUDENTS)
         return "导入行数无效";
     if (classId < 0 || classId >= classCount || classInactive[classId]) return "班级无效或已停用";
     cJSON_ArrayForEach(row, rows) {
         int i = findStudentIndex(str(row, "id"));
         if (i < 0 || seen[i]++) return "学生不存在或重复";
         Student *s = &students[i];
         int k = courseIndex(s, currentUser.teachCourse);
         double score = cJSON_GetNumberValue(cJSON_GetObjectItem(row, "score"));
         if (!hasTeacherAccess(s) || studentClass(s->stuNum) != classId ||
             strcmp(str(row, "course"), currentUser.teachCourse) ||
             (*str(row, "name") && strcmp(str(row, "name"), s->name)) ||
             (k >= 0 && !overwrite) || (k < 0 && s->courseCount >= MAX_COURSES) ||
             !isfinite(score) || score < 0 || score > 100) return "导入校验失败，整批拒绝";
     }
     cJSON_ArrayForEach(row, rows) {
         Student *s = &students[findStudentIndex(str(row, "id"))];
         int k = courseIndex(s, currentUser.teachCourse);
         float score = (float)cJSON_GetNumberValue(cJSON_GetObjectItem(row, "score"));
         if (k < 0) {
             k = s->courseCount++;
             strcpy(s->courses[k].course, currentUser.teachCourse);
         } else {
             char detail[256];
             snprintf(detail, sizeof(detail), "student=%s course=%s before=%.9g after=%.9g target=latest current=1",
                 s->stuNum, currentUser.teachCourse, s->courses[k].score, score);
             auditEvent("score-correction", detail);
         }
         s->courses[k].score = score;
     }
     auditEvent("csv-import", currentUser.teachCourse);
     return saveAll()?NULL:"保存失败，已回滚";
 }
 if(currentUser.type!=ADMIN||!verifyPassword(str(p,"password"),currentUser.password))return "管理员密码错误或无权操作";
 if(!strcmp(op,"delete")){const char*id=str(p,"id");if(strcmp(str(p,"confirm"),id))return "确认文字不匹配";int s=findStudentIndex(id);if(s<0)return "学生不存在";removeClassMember(id);for(int i=s;i<studentCount-1;i++)students[i]=students[i+1];studentCount--;for(int u=0;u<userCount;u++)if(users[u].type==STUDENT&&!strcmp(users[u].username,id)){for(int k=u;k<userCount-1;k++){users[k]=users[k+1];strcpy(userDisplayNames[k],userDisplayNames[k+1]);}userCount--;break;}auditEvent("student-delete",id);return saveAll()?NULL:"保存失败";}
 if(!strcmp(op,"clear")){if(strcmp(str(p,"confirm"),"清空全部用户"))return "确认文字不匹配";users[0]=currentUser;userCount=1;studentCount=0;demoSeedVersion=0;memset(userDisplayNames,0,sizeof(userDisplayNames));for(int c=0;c<classCount;c++)schoolClasses[c].count=0;auditEvent("users-clear","web confirmed");return saveAll()?NULL:"保存失败";}
 return "未知操作";
}
