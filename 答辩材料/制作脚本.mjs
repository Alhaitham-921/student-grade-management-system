import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const runtime='C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies';
const {Presentation,PresentationFile}=await import(pathToFileURL(runtime+'/node/node_modules/@oai/artifact-tool/dist/artifact_tool.mjs'));
const skill='C:/Users/krist/.codex/plugins/cache/openai-primary-runtime/presentations/26.1130.10127/skills/presentations';
const {defineLayoutSlot,fillLayoutSlot,addSlideNumber}=await import(pathToFileURL(skill+'/container_tools/native_layout_slots.mjs'));
const {makeSpeakerNotesParagraphs,finalizePresentation}=await import(pathToFileURL(skill+'/container_tools/artifact_tool_utils.mjs'));
const root='F:/study/软件质量保证与测试/答辩材料';
const p=Presentation.create({slideSize:{width:1280,height:720}});
const font='Microsoft YaHei'; const navy='#12304A',teal='#007E87',ink='#233B4D',muted='#586D7B';
const master=p.masters.add('Academic body');
addSlideNumber(master,{position:{left:1195,top:669,width:38,height:25},style:{typeface:font,fontSize:'11pt',color:muted}});
const layout=p.layouts.add('答辩正文'); layout.setParentLayoutId(master.id);
const ttl=defineLayoutSlot(layout,{name:'Title',type:'title',index:0,position:{left:64,top:50,width:1150,height:65},style:{typeface:font,fontSize:'32pt',bold:true,color:navy}});
const sub=defineLayoutSlot(layout,{name:'Subtitle',type:'subtitle',index:1,position:{left:64,top:125,width:1150,height:48},style:{typeface:font,fontSize:'17pt',color:muted}});
function box(s,x,y,w,h,fill){return s.shapes.add({geometry:'rect',position:{left:x,top:y,width:w,height:h},fill,line:{fill:'none',width:0}})}
function txt(s,t,x,y,w,h,size=22,color=ink,bold=false,name='Body'){let a=s.shapes.add({name,geometry:'textbox',position:{left:x,top:y,width:w,height:h},fill:'none',line:{fill:'none',width:0}});a.text=t;a.text.style={typeface:font,fontSize:size+'pt',color,bold,insets:0};return a;}
function slide(title,subtitle,cue,source){let s=p.slides.add({layoutId:layout.id});s.background.fill='#F8FAFC';fillLayoutSlot(s,ttl,title);if(subtitle)fillLayoutSlot(s,sub,subtitle);s.speakerNotes.text=makeSpeakerNotesParagraphs({cues:[cue],sources:[source]});return s;}
function cols(s,heads,lists){heads.forEach((h,i)=>{let x=64+i*590;txt(s,h,x,205,540,44,23,teal,true,'Panel heading');box(s,x,260,540,2,'#C7D6DF');lists[i].forEach((v,j)=>txt(s,v,x,288+j*90,530,78,21));});}
function table(s,rows,widths=[220,430,500],top=205,height=390){let t=s.tables.add({rows:rows.length,columns:rows[0].length,left:64,top,width:1150,height,columnWidths:widths,values:rows});for(let r=0;r<rows.length;r++)for(let c=0;c<rows[0].length;c++){let a=t.getCell(r,c);a.fill=r===0?navy:(r%2?'#FFFFFF':'#EAF0F5');a.text.style={typeface:font,fontSize:'17pt',color:r===0?'#FFFFFF':ink,bold:r===0};}return t;}
function foot(s,t){txt(s,t,64,661,1090,36,10,muted);}
const cover=p.slides.add();cover.background.fill=navy;
box(cover,64,93,64,7,'#31C1C6');txt(cover,'软件质量保证与测试课程答辩',64,132,1110,45,22,'#B5D8E5');
txt(cover,'学生成绩管理系统',64,230,1140,100,48,'#FFFFFF',true,'Title');
txt(cover,'从控制台缺陷修复到网页端升级',64,354,1120,64,27,'#D6E6EE',false,'Subtitle');
txt(cover,'代码对比、质量改进与验证证据',64,466,1100,48,21,'#B5D8E5');
txt(cover,'2026年12月',64,622,600,40,17,'#B5D8E5');
cover.speakerNotes.text=makeSpeakerNotesParagraphs({cues:['建议主讲约10–12分钟。开场：我们以原始C语言成绩系统为基础，先修复影响正确性和数据安全的问题，再保留C核心扩展网页入口。重点解释每项改进如何验证。'],sources:['本地当前提交0fb9fe0；修复前备份/；README.md；web/运行说明.md']});
let s=slide('项目目标：让成绩管理更可靠、更易用','围绕学生档案、教师录分和学生查询，完成一次可验证的系统改进','先说明实际场景：教师录分、学生查分、管理员维护资料。课程重点是质量保证，因此把数据正确和权限明确放在界面美化之前。','README.md；web/app.tsx');
cols(s,['原来的使用痛点','本次答辩重点'],[['命令行输入步骤多，缺少直观反馈','账号与档案关联、输入边界需要加强','数据保存失败时需要保护已有结果'],['01 版本与源码对比','02 网页架构与关键改进','03 测试证据、演示与局限']]);
s=slide('三个版本分别解决了什么问题','以目录和提交记录区分版本，避免混用历史限制','说明修复版手工测试是历史副本，当前开发以zuoyezuihou和web为准。','修复前备份/；修复版手工测试/运行说明.md；README.md');
table(s,[['阶段','项目形态','主要变化'],['原始版本','C语言控制台，基础三角色','学生档案与成绩录入，直接读写DAT'],['修复阶段','控制台继续保留','身份隔离、输入校验、班级和CSV、存储恢复'],['当前版本','React网页 + Node服务 + C核心','可视化管理、排名与趋势、网页会话和权限校验']],[180,400,570]);
s=slide('三种角色有明确的操作边界','网页隐藏入口的同时，C核心继续检查写入权限','面对权限问题，回答不能只靠前端按钮。即使请求直接到达接口，业务核心仍会验证身份和授课关系。','native-web/worker.c；native-web/extended.h；web/server.mjs');
table(s,[['角色','可以做什么','关键限制'],['管理员','维护师生、班级、授课关系，查询和导出','仅查询和导出，不直接改分'],['教师','录入或修改任教科目，批量导入、排名','仅能操作已授权学生及任教科目'],['学生','查询本人班级、成绩和趋势，修改密码','不能访问他人成绩或修改分数']],[180,530,440]);
s=slide('旧版与新版的核心差异','从交互、身份、存储和维护方式对比改进','旧版已有三角色和基础成绩功能，新版是在此基础上改进，不将已有能力包装为新功能。','修复前备份/system.c、system.h；zuoyezuihou/input.c、storage.c；web/');
table(s,[['维度','原始版本','当前版本'],['交互','数字菜单，逐项输入','网页导航、筛选、表格和弹窗预览'],['身份与密码','姓名关联风险，明文密码字段','学号/工号标识，加盐密码哈希'],['批量与统计','以手工录入为主','CSV整批校验、并列排名、历史趋势'],['持久化','直接读写多个DAT文件','版本化数据集、提交指针与失败恢复'],['维护验证','业务代码集中，回归支撑不足','按职责拆分模块，自动化脚本和CI']],[175,420,555],193,435);
s=slide('缺陷案例：先验证输入，再修改成绩','数字尾随字符、超长输入和非法分数都必须被明确拒绝','旧版sscanf只确认读到数字前缀，可能把80abc识别为80。新版输入和CSV逻辑验证完整输入，并检查有限值与范围。可以用80abc和101分讲解边界。','修复前备份/system.c safeReadInt/safeReadFloat；zuoyezuihou/input.c；csv.c');
cols(s,['原始实现与风险',['当前处理与收益'][0]],[['sscanf读取到数字前缀即可成功','80abc可能被当作80','EOF循环或残留输入影响后续步骤'],['完整解析，拒绝尾随非空白内容','成绩限定0–100，拒绝NaN等非法值','错误可重试，取消和EOF有明确出口']]);
s=slide('缺陷案例：同名学生也必须互不影响','姓名用于展示，学号用于识别账号与档案','举例：两个李同名属于不同学号。按姓名关联可能找到错误档案。当前脚本主动构造同名学生，用唯一学号进行查询和权限绑定。','修复前备份/system.c findStudentByUsername；zuoyezuihou/records.c；web/load-grade-fixture.mjs');
cols(s,['原来：姓名承担身份识别','现在：使用稳定的学号和工号'],[['姓名可能重复，不能保证唯一','删除档案必须只影响对应账号','修改显示姓名不应改变登录身份'],['学生以完整数字字符串学号识别','教师使用T开头工号，姓名独立保存','用同名、前导零等场景做回归']]);
s=slide('新版架构：保留C核心，增加网页入口','前端负责展示，Node组织请求，C核心负责业务校验与保存','这里不宣称重写了整个后端。Node通过JSON协议与C子进程通信，原控制台仍可使用同一数据格式。目录锁避免两个进程同时写入同一目录。','web/server.mjs；native-web/worker.c；zuoyezuihou/storage.c');
[['React + TypeScript','页面、表格、筛选与趋势'],['Node.js / Express','HTTP接口、会话、请求协调'],['C业务核心','权限、成绩规则、版本化DAT']].forEach((a,i)=>{let x=64+i*395;box(s,x,228,360,170,i===2?navy:'#E5EEF3');txt(s,a[0],x+20,254,320,50,24,i===2?'#FFFFFF':navy,true);txt(s,a[1],x+20,321,320,65,18,i===2?'#D6E6EE':ink);});
txt(s,'浏览器提交请求，业务结果按原路径返回',64,454,1120,45,24,teal,true);txt(s,'控制台与网页共享数据格式，但不能同时占用同一数据目录',64,530,1130,70,22);
s=slide('网页端把操作入口和结果放在同一屏','实际运行界面，使用新建隔离演示目录','演示时先介绍左侧角色导航，再说明筛选、记录表格与操作反馈如何配合。截图使用独立目录中的虚构样本，三角色流程检查通过，不使用原有业务数据。','2026-12-02 本地隔离演示服务截图；web/app.tsx');
const screen=root+'/素材/网页首页.png';
try{const b=await fs.readFile(screen);s.images.add({blob:b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),contentType:'image/png',alt:'当前网页端真实运行界面',fit:'contain',position:{left:64,top:190,width:865,height:445}});txt(s,'界面组织',965,210,260,48,23,teal,true,'Panel heading');txt(s,'按职责组织导航\n\n首页显示数据概况\n\n虚构样本：10人、2班',965,280,250,310,21);}catch{cols(s,['管理员与教师工作台','学生查询界面'],[['学生、教师和班级分别维护','成绩可筛选、导出和查看排名','高风险操作显示影响范围'],['只显示本人档案和成绩','区分零分与尚未录入','图表展示历史记录变化']]);}
s=slide('CSV导入把错误拦在保存之前','预览和确认分开，任一行不合法时整批拒绝','举例：一个班的表格中有一位学生姓名不匹配。系统先指出错误，不把前面几行写入。确认还要验证数据修订号，避免预览后数据已改变。','zuoyezuihou/csv.c；web/server.mjs CSV preview/commit；native-web/extended.h batch');
table(s,[['步骤','检查内容','对使用者的意义'],['上传与解析','编码、表头、列数、引号和行内容','识别格式问题'],['逐行校验','学号、姓名、科目、分数和授课权限','给出可定位的错误'],['预览确认','重复记录、已有成绩、当前数据版本','先核对，再决定是否提交'],['整批提交','全部通过后保存，失败不留半批结果','减少手工修补成本']],[175,545,430]);
s=slide('数据保存从分散写入升级为版本化提交','保存失败不能让账号、档案与班级处于不一致状态','用文件夹副本解释：先写一套新版本，验证完成后才切换当前版本指针。中断时保留已提交版本。不要称其覆盖所有硬件灾难。','zuoyezuihou/storage.c；全面复测报告-2026-11-06.md 存储故障');
cols(s,['旧版保存','当前保存'],[['直接分别写入users.dat和students.dat','中断可能只写完其中一个文件','缺少完整记录边界检查'],['在.sgms中保存完整版本数据集','提交前失败回滚，启动时检查有效版本','目录锁限制单实例写入，保留迁移副本']]);
s=slide('排名和趋势展示两类不同信息','当前排名回答“现在怎样”，历史趋势回答“变化怎样”','趋势来自成绩修改历史，不等同于不同学期或不同考试的可比成绩。学期和考试批次尚未建模，答辩时应明确这个边界。','web/class-ranking.tsx；web/grade-trend.tsx；web/server.mjs /api/grade-trend');
cols(s,['成绩排名','成绩趋势'],[['按班级与科目比较当前成绩','同分采用并列名次，如1、1、3','零分参与统计，未录入单独展示'],['按学生或班级查看历史变化','展示已有成绩记录的更新轨迹','尚未建立正式学期与考试批次模型']]);
s=slide('测试覆盖正常、异常和故障恢复','历史报告提供可追溯证据，网页验证使用独立演示数据','报告中的51组是场景组，不等于51条独立用例。四配置共204组执行，不应当表述成204种不同功能。网页新增能力有独立检查记录，不能用旧控制台通过率覆盖全部新版。','全面复测报告-2026-11-06.md；web/验证记录.md（2026-11-07）；build-test.ps1');
table(s,[['证据范围','记录结果','解释'],['控制台四种配置','每配置9个脚本、51组场景通过','Debug/Release × x64/Win32，2026-11-06'],['存储与输入边界','容量、写入失败、中断恢复','隔离夹具和故障专用进程'],['网页验证','权限、CSV、数据互通和手机布局','2026-11-07记录，不代表本次完整复测'],['本次制作检查','构建、界面与三角色演示检查','样本流程通过，未重跑全部回归']],[230,430,490]);
foot(s,'历史报告覆盖控制台场景，本次只补充网页演示验证');
s=slide('年级规模样本让边界更接近实际使用','当前脚本定义四个班，共200名虚构学生','48+49+51+52=200。脚本设计不等于本次已经重新导入验证。本次截图使用独立的小型内置样本。容量以当前system.h为准，README中的100用户说明落后于当前代码。','web/load-grade-fixture.mjs；zuoyezuihou/system.h；本地提交0fb9fe0');
table(s,[['项目','当前源码或脚本','用途'],['班级学生数量','48、49、51、52人，总计200人','跨班筛选与统计样本'],['学生容量上限','250人，原始版本100人','为更大样本预留空间'],['共享用户上限','300个，原始版本100个','管理员、教师、学生共同占用'],['固定边界','50个班，每生最多10科、10位教师','超限必须明确拒绝']],[260,480,410]);
foot(s,'200人为脚本设定规模，本次未重新执行该批量导入或性能压测');
s=slide('现场演示围绕一条完整业务流程','建议控制在2分钟，使用独立演示目录','先备好服务和数据，现场只演示已准备的数据。不要临场清空或删除。若服务不可用，使用第9页截图继续说明。','启动网页端.ps1 -Demo；web/运行说明.md');
[['01 管理员','查看班级、学生和授课关系'],['02 教师','筛选班级，展示成绩与CSV预览'],['03 学生','只查询本人成绩与变化趋势'],['04 异常检查','用越界分数展示拒绝与提示']].forEach((a,i)=>{txt(s,a[0],64,208+i*100,250,55,25,teal,true);txt(s,a[1],350,211+i*100,830,60,23);});
s=slide('现阶段边界与后续计划','适用于课程演示、本机和可信局域网','不要把公开GitHub仓库和公网系统混为一谈。公开的是源码，网页服务默认本机HTTP。以后扩展数据库与认证需要重新评估迁移和并发模型。','web/运行说明.md；zuoyezuihou/system.h；web/server.mjs');
cols(s,['已经明确的边界','下一步改进方向'],[['Windows与VS2022运行环境','固定容量，网页与控制台互斥写入','成绩历史尚未区分学期与考试'],['引入SQLite和可管理的数据迁移','建立课程、学期与考试批次模型','公网前增加HTTPS、持久会话和压测']]);
s=slide('项目收获：每项改进都要有验证依据','功能演进之外，建立可追溯的软件质量改进过程','结束语：通过原版对照，定位输入、身份和存储问题，使用模块重构与网页扩展改进体验，并用隔离回归和故障验证检查关键规则。接下来进入提问。','项目源码与各阶段测试报告');
txt(s,'从“能录入成绩”到“可靠地管理成绩”',64,222,1120,80,32,teal,true);
txt(s,'对照原始代码，解释缺陷为什么发生\n\n保留C语言核心，让多个入口共享业务规则\n\n用正常、异常与故障场景验证改进',64,342,1120,240,25);
s=slide('备选问答：答辩中可能被问到的问题','可作为答辩备用页，不计入主讲时长','为什么不用数据库：这是基于原C课程工程的渐进式改进，当前先解决数据一致性，SQLite为后续工作。为什么保留C：复用业务和验证，避免两套权限逻辑漂移。如何证明安全：只能说明验证范围，不能宣称绝对安全。','README.md；web/运行说明.md；zuoyezuihou/storage.c');
table(s,[['问题','建议回答'],['为什么增加网页而不重写全部逻辑？','C核心继续负责校验与保存，网页改善操作体验。'],['为什么前后端都要校验？','前端请求可以被绕过，权限与分数规则必须由核心再次验证。'],['趋势图是否代表跨学期成绩？','目前展示成绩更新历史，正式学期、考试批次还未建模。'],['测试全过是否说明没有缺陷？','只能证明记录所列平台与场景通过，还需要持续回归。']],[390,760],205,390);
await fs.mkdir(root+'/.build/previews',{recursive:true});
for(let i=0;i<p.slides.items.length;i++){let b=await p.export({slide:p.slides.items[i],format:'png',scale:1});await fs.writeFile(root+'/.build/previews/'+String(i+1).padStart(2,'0')+'.png',new Uint8Array(await b.arrayBuffer()));}
await (await PresentationFile.exportPptx(p)).save(root+'/.build/candidate.pptx');
await fs.writeFile(root+'/.build/slide-count.txt',String(p.slides.items.length));
const result=await finalizePresentation({workspaceDir:root,candidatePath:root+'/.build/candidate.pptx',finalPath:root+'/成品/学生成绩管理系统_答辩汇报.pptx',pythonExecutable:runtime+'/python/python.exe',integrityValidatorPath:skill+'/container_tools/inspect_presentation_package_integrity.py',layoutValidatorPath:skill+'/container_tools/inspect_presentation_layout_geometry.py',layoutArgs:['--expected-slide-size-emu','12192000,6858000'],fontPolicy:{basis:'design',families:[font]},verifyArtifactToolImport:true,receiptPath:root+'/.build/validation-release.json'});
console.log(JSON.stringify(result));





