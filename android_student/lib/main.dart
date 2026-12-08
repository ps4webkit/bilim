import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:youtube_player_flutter/youtube_player_flutter.dart';
import 'student_portal.dart';
import 'learning_tasks.dart';
import 'student_progress.dart';

const projectUrl = String.fromEnvironment('SUPABASE_URL');
const publishableKey = String.fromEnvironment('SUPABASE_PUBLISHABLE_KEY');
const navy = Color(0xFF29166B);
const blue = Color(0xFF542DB4);
const paper = Color(0xFFF7F6FB);

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  if (projectUrl.isNotEmpty && publishableKey.isNotEmpty) {
    await Supabase.initialize(url: projectUrl, anonKey: publishableKey);
  }
  runApp(const CollegeApp());
}

SupabaseClient get db => Supabase.instance.client;
List<Map<String, dynamic>> rows(dynamic value) =>
    (value as List).map((v) => Map<String, dynamic>.from(v as Map)).toList();
String textOf(Map<String, dynamic> item, String key) => '${item[key] ?? ''}';

class CollegeApp extends StatelessWidget {
  const CollegeApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'BilimAI College', debugShowCheckedModeBanner: false,
        theme: ThemeData(useMaterial3: true, colorScheme: ColorScheme.fromSeed(seedColor: blue),
            scaffoldBackgroundColor: paper, appBarTheme: const AppBarTheme(backgroundColor: navy,
                foregroundColor: Colors.white, centerTitle: false),
            cardTheme: CardThemeData(color: Colors.white, elevation: 0,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16),
                    side: const BorderSide(color: Color(0xFFE5EAF1))))),
        home: projectUrl.isEmpty || publishableKey.isEmpty
            ? const Scaffold(body: Center(child: Padding(padding: EdgeInsets.all(25),
                child: Text('Приложение ещё не подключено к Supabase. Добавьте Project URL и publishable key при сборке APK.'))))
            : const LoginGate(),
      );
}

class LoginGate extends StatefulWidget {
  const LoginGate({super.key});
  @override
  State<LoginGate> createState() => _LoginGateState();
}
class _LoginGateState extends State<LoginGate> {
  @override
  Widget build(BuildContext context) => StreamBuilder<AuthState>(
      stream: db.auth.onAuthStateChange,
      builder: (context, snapshot) => db.auth.currentSession == null
          ? const LoginPage() : const StudentHome());
}

class LoginPage extends StatefulWidget {
  const LoginPage({super.key});
  @override
  State<LoginPage> createState() => _LoginPageState();
}
class _LoginPageState extends State<LoginPage> {
  final email = TextEditingController(), password = TextEditingController();
  bool waiting = false;
  String? error;
  @override
  void dispose() { email.dispose(); password.dispose(); super.dispose(); }
  Future<void> signIn() async {
    setState(() { waiting = true; error = null; });
    try {
      await db.auth.signInWithPassword(email: email.text.trim(), password: password.text);
    } catch (e) { if (mounted) setState(() => error = 'Не удалось войти. Проверьте логин и пароль.'); }
    finally { if (mounted) setState(() => waiting = false); }
  }
  @override
  Widget build(BuildContext context) => Scaffold(body: SafeArea(child: Center(
      child: SingleChildScrollView(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 430),
        child: Padding(padding: const EdgeInsets.all(24), child: Column(
            crossAxisAlignment: CrossAxisAlignment.start, children: [
          const CollegeLogo(size: 75),
          const SizedBox(height: 30), const Text('КГКП «Федоровский сельскохозяйственный колледж»',
              style: TextStyle(fontSize: 23, fontWeight: FontWeight.w800,color: navy)),
          const SizedBox(height: 6), const Text('BilimAI College · кабинет студента',
              style: TextStyle(color: Color(0xFF74849C),fontSize: 16)),
          const SizedBox(height: 34), TextField(controller: email,
              keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(
                  labelText: 'Логин (электронная почта)', border: OutlineInputBorder())),
          const SizedBox(height: 15), TextField(controller: password, obscureText: true,
              decoration: const InputDecoration(labelText: 'Пароль', border: OutlineInputBorder())),
          if (error != null) Padding(padding: const EdgeInsets.only(top: 12),
              child: Text(error!, style: const TextStyle(color: Colors.red))),
          const SizedBox(height: 20), SizedBox(width: double.infinity,
              child: FilledButton(onPressed: waiting ? null : signIn,
                  child: Padding(padding: const EdgeInsets.all(13),
                      child: Text(waiting ? 'Вход...' : 'Войти')))),
          const SizedBox(height: 16), const Text('Учётную запись и группу выдаёт колледж.',
              style: TextStyle(color: Color(0xFF74849C))),
        ])))))));
}

class StudentHome extends StatefulWidget {
  const StudentHome({super.key});
  @override
  State<StudentHome> createState() => _StudentHomeState();
}
class _StudentHomeState extends State<StudentHome> {
  bool loading = true;
  int currentTab = 0, unreadMessages = 0;
  String? error;
  Map<String,dynamic>? profile, studentGroup;
  List<Map<String,dynamic>> subjects = [], sections = [], tasks = [], reads = [], submissions = [];
  @override
  void initState() { super.initState(); load(); }
  Future<void> load() async {
    if (mounted) setState(() { loading = true; error = null; });
    try {
      final uid = db.auth.currentUser!.id;
      Map<String,dynamic> p;
      try {p=Map<String,dynamic>.from(await db.from('profiles')
          .select('id,full_name,role,group_id,login_name,avatar_path,active')
          .eq('id',uid).single());}
      catch (_) {p=Map<String,dynamic>.from(await db.from('profiles')
          .select('id,full_name,role,group_id').eq('id',uid).single());}
      if(p['active']==false){await db.auth.signOut();throw Exception('Учётная запись отключена');}
      if (p['role'] != 'student') throw Exception('Для этой учётной записи нужен кабинет преподавателя.');
      final gid = p['group_id'] as String?;
      final g = gid == null ? null : Map<String,dynamic>.from(
          await db.from('groups').select('id,name,owner_id,curator_id').eq('id',gid).single());
      final ss = gid == null ? <Map<String,dynamic>>[] : rows(await db.from('subjects')
          .select('id,name,group_id').eq('group_id',gid).order('name'));
      final sec = ss.isEmpty ? <Map<String,dynamic>>[] : rows(await db.from('sections')
          .select('id,name,subject_id,sort_order').inFilter('subject_id',ss.map((x)=>x['id']).toList())
          .order('sort_order'));
      final tt = sec.isEmpty ? <Map<String,dynamic>>[] : rows(await db.from('tasks')
           .select('id,title,kind,instruction,items,due_at,section_id,status')
           .inFilter('section_id',sec.map((x)=>x['id']).toList()).inFilter('status',['published','archived']));
      final rr = rows(await db.from('task_reads').select('task_id').eq('student_id',uid));
      final aa = rows(await db.from('submissions').select('task_id,score,graded,submitted_at')
          .eq('student_id',uid));
      int unread=0;try{final msgs=rows(await db.from('portal_messages')
          .select('id').eq('recipient_id',uid).isFilter('read_at',null));unread=msgs.length;}catch(_){}
      if (mounted) setState(() {profile=p;studentGroup=g;subjects=ss;sections=sec;tasks=tt;
        reads=rr;submissions=aa;unreadMessages=unread;loading=false;});
    } catch(e) { if(mounted) setState(() {error=e.toString(); loading=false;}); }
  }
  bool done(String tid) => submissions.any((x)=>x['task_id']==tid);
  bool unread(String tid) => !done(tid) && !reads.any((x)=>x['task_id']==tid);
  Future<void> openTask(Map<String,dynamic> t) async {
    final tid = textOf(t,'id');
    if (unread(tid)) {
      try { await db.from('task_reads').insert({'student_id':db.auth.currentUser!.id,'task_id':tid}); }
      catch (_) { /* A read receipt may already exist on another device. */ }
    }
    if (!mounted) return;
     await Navigator.push(context,MaterialPageRoute(builder: (_)=>learningKinds.contains(textOf(t,'kind'))
       ? LearningTaskPage(task:t):TaskPage(task:t,
         existing:submissions.where((a)=>a['task_id']==tid).firstOrNull)));
    load();
  }
  Future<void> openMaterial(Map<String,dynamic> m) async {
    await Navigator.push(context,MaterialPageRoute(builder: (_)=>MaterialPage(material:m)));
  }
  Widget statusChip(Map<String,dynamic> t) {
    final id=textOf(t,'id');
    final result=submissions.where((x)=>x['task_id']==id).firstOrNull;
    if (result!=null) return Chip(label: Text(result['graded']==false?'На проверке':'${result['score']}%'),
        backgroundColor: const Color(0xFFE5F6EF));
    if (unread(id)) return const Chip(label: Text('● Новое'),backgroundColor: Color(0xFFEAF0FF));
    return const Chip(label: Text('Ожидает'));
  }
  Widget learning(BuildContext context) => RefreshIndicator(onRefresh:load,
      child:ListView(padding:const EdgeInsets.all(18),children:[
        Container(padding:const EdgeInsets.all(20),decoration:BoxDecoration(
          gradient:const LinearGradient(colors:[navy,Color(0xFF55389C)]),
          borderRadius:BorderRadius.circular(20)),
          child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
            Text('Здравствуйте, ${profile?['full_name'] ?? ''}',
                style:const TextStyle(color:Colors.white,fontSize:21,fontWeight:FontWeight.bold)),
            const SizedBox(height:6),Text('Группа ${studentGroup?['name'] ?? ''} · ${subjects.length} предметов',
                style:const TextStyle(color:Color(0xFFE5DEFF))),
            const SizedBox(height:13),const Text('Мои предметы и задания',
                style:TextStyle(color:Color(0xFFFFD85B),fontWeight:FontWeight.bold)),
          ])),
        const SizedBox(height:18),...subjects.map((s){
          final sec=sections.where((x)=>x['subject_id']==s['id']).toList();
           final subjectTasks=tasks.where((t)=>sec.any((x)=>x['id']==t['section_id'])&&t['status']=='published').toList();
          final completed=subjectTasks.where((x)=>done(textOf(x,'id'))).length;
          final newCount=subjectTasks.where((x)=>unread(textOf(x,'id'))).length;
          return Card(margin:const EdgeInsets.only(bottom:17),child:Padding(
              padding:const EdgeInsets.all(17),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
            Row(children:[const Icon(Icons.menu_book_outlined,color:blue),const SizedBox(width:10),
              Expanded(child:Text(textOf(s,'name'),style:const TextStyle(fontSize:18,fontWeight:FontWeight.bold))),
              if(newCount>0) const CircleAvatar(radius:5,backgroundColor:Colors.white,
                  child:CircleAvatar(radius:3,backgroundColor:blue))
              else if (subjectTasks.isNotEmpty && completed==subjectTasks.length)
                const Icon(Icons.check_circle,color:Color(0xFF1B9A71))]),
            Padding(padding:const EdgeInsets.symmetric(vertical:11),
                child:Text('${sec.length} разделов · $completed/${subjectTasks.length} заданий',
                  style:const TextStyle(color:Color(0xFF75849C)))),
            LinearProgressIndicator(value:subjectTasks.isEmpty?0:completed/subjectTasks.length,
                backgroundColor:const Color(0xFFEAF0F6),color:const Color(0xFF1B9A71)),
            const SizedBox(height:10),...sec.map((section){
               final inSection=tasks.where((x)=>x['section_id']==section['id']&&x['status']=='published'&&!done(textOf(x,'id'))).toList();
              return ExpansionTile(title:Text(textOf(section,'name')),
                  childrenPadding:const EdgeInsets.only(left:12,bottom:10),children:[
                FutureBuilder<List<Map<String,dynamic>>>(
                    future:db.from('materials').select('id,title,body,source_url,file_path')
                        .eq('section_id',section['id']).then(rows),
                    builder:(context,snap)=>Column(children:(snap.data??[]).map((m)=>ListTile(
                        leading:const Icon(Icons.description_outlined),title:Text(textOf(m,'title')),
                        onTap:()=>openMaterial(m))).toList())),
                 ...inSection.map((t)=>ListTile(leading:const Icon(Icons.assignment_outlined),
                    title:Text(textOf(t,'title')),subtitle:Text(textOf(t,'kind')),
                     trailing:statusChip(t),onTap:()=>openTask(t))),
                 if(inSection.isEmpty)const ListTile(title:Text('Новых заданий нет. Оценки — во вкладке «Результаты».'))
              ]);
            })
          ])));
        })
      ]));
  @override
  Widget build(BuildContext context) {
    Widget body;
    if(loading) body=const Center(child:CircularProgressIndicator());
    else if(error!=null) body=Center(child:Padding(padding:const EdgeInsets.all(24),
        child:Column(mainAxisSize:MainAxisSize.min,children:[Text(error!),
          TextButton(onPressed:load,child:const Text('Повторить'))])));
    else if(profile?['group_id']==null) body=const Center(
        child:Text('Вас ещё не добавили в группу. Обратитесь к преподавателю.'));
     else if(currentTab==1) body=StudentProgressView(subjects:subjects,sections:sections,
         tasks:tasks,submissions:submissions,onRefresh:load);
     else if(currentTab==2) body=StudentInbox(subjects:subjects,group:studentGroup??{},
        onUnread:(count){if(mounted&&count!=unreadMessages)setState(()=>unreadMessages=count);});
     else if(currentTab==3) body=StudentProfileView(
        key:ValueKey(profile?['avatar_path']),profile:profile!,group:studentGroup??{},onSaved:load);
    else body=learning(context);
    return Scaffold(
      appBar:AppBar(title:const Row(children:[CollegeLogo(size:37),SizedBox(width:10),
          Expanded(child:Text('Федоровский колледж',style:TextStyle(fontSize:16)))]),actions:[
        IconButton(tooltip:'Обновить',onPressed:load,icon:const Icon(Icons.refresh)),
      ]),
      body:body,
      bottomNavigationBar:NavigationBar(selectedIndex:currentTab,onDestinationSelected:(i)=>
          setState(()=>currentTab=i),destinations:[
        const NavigationDestination(icon:Icon(Icons.school_outlined),selectedIcon:Icon(Icons.school),label:'Учёба'),
         const NavigationDestination(icon:Icon(Icons.bar_chart_outlined),selectedIcon:Icon(Icons.bar_chart),label:'Результаты'),
        NavigationDestination(icon:Badge(isLabelVisible:unreadMessages>0,
            label:Text('$unreadMessages'),child:const Icon(Icons.chat_bubble_outline)),label:'Сообщения'),
        const NavigationDestination(icon:Icon(Icons.person_outline),selectedIcon:Icon(Icons.person),label:'Профиль'),
      ]));
  }
}

class MaterialPage extends StatelessWidget {
  final Map<String,dynamic> material;
  const MaterialPage({super.key,required this.material});
  Future<void> openUrl(BuildContext context, String source) async {
    final uri=Uri.tryParse(source);
    if(uri==null || !['https','http'].contains(uri.scheme)) return;
    final videoId=YoutubePlayerController.convertUrlToId(source);
    if(videoId!=null){
      await Navigator.push(context,MaterialPageRoute(builder:(_)=>CollegeVideoPage(videoId:videoId)));
      return;
    }
    if(!await launchUrl(uri,mode:LaunchMode.inAppBrowserView) && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Не удалось открыть ссылку')));
    }
  }
  @override
  Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('Теория')),
      body:ListView(padding:const EdgeInsets.all(22),children:[
        Text(textOf(material,'title'),style:const TextStyle(fontSize:24,fontWeight:FontWeight.bold,color:navy)),
        const SizedBox(height:17),SelectableText(textOf(material,'body'),style:const TextStyle(fontSize:16,height:1.65)),
        if (textOf(material,'source_url').isNotEmpty) Padding(
            padding:const EdgeInsets.only(top:18),child:FilledButton.icon(
            onPressed:()=>openUrl(context,textOf(material,'source_url')),
            icon:Icon(YoutubePlayerController.convertUrlToId(textOf(material,'source_url'))!=null
                ?Icons.play_circle:Icons.open_in_new),
            label:Text(YoutubePlayerController.convertUrlToId(textOf(material,'source_url'))!=null
                ?'Смотреть видео в приложении':'Открыть источник'))),
        if (textOf(material,'file_path').isNotEmpty) Padding(
            padding:const EdgeInsets.only(top:10),child:OutlinedButton.icon(
            onPressed:()=>openCollegeFile(context,textOf(material,'file_path')),
            icon:const Icon(Icons.description_outlined),label:const Text('Открыть учебный файл'))),
        if (textOf(material,'file_path').toLowerCase().endsWith('.pptx') ||
            textOf(material,'file_path').toLowerCase().endsWith('.docx'))
          const Padding(padding:EdgeInsets.only(top:8),child:Text(
              'Чтобы читать презентацию или документ прямо в приложении, попросите преподавателя прикрепить PDF.',
              style:TextStyle(color:Colors.black54))),
      ]));
}

class CollegeVideoPage extends StatefulWidget {
  final String videoId;
  const CollegeVideoPage({super.key,required this.videoId});
  @override
  State<CollegeVideoPage> createState()=>_CollegeVideoPageState();
}
class _CollegeVideoPageState extends State<CollegeVideoPage> {
  late final YoutubePlayerController controller;
  @override
  void initState(){super.initState();controller=YoutubePlayerController.fromVideoId(
      videoId:widget.videoId,autoPlay:false,params:const YoutubePlayerParams());}
  @override
  void dispose(){controller.close();super.dispose();}
  @override
  Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('Учебное видео')),
      body:Center(child:SingleChildScrollView(child:Column(children:[
        YoutubePlayer(controller:controller,builder:(context,player,controller)=>Column(children:[
          player,
          Padding(padding:const EdgeInsets.all(14),child:Row(children:[
            IconButton(onPressed:controller.playVideo,icon:const Icon(Icons.play_arrow)),
            IconButton(onPressed:controller.pauseVideo,icon:const Icon(Icons.pause)),
            const Spacer(),const FullscreenButton(),
          ])),
        ])),
        const Padding(padding:EdgeInsets.all(20),child:Text('Видео открыто внутри приложения. Для полного экрана нажмите ⛶.')),
      ]))));
}

class TaskPage extends StatefulWidget {
  final Map<String,dynamic> task;
  final Map<String,dynamic>? existing;
  const TaskPage({super.key,required this.task,this.existing});
  @override
  State<TaskPage> createState()=>_TaskPageState();
}
class _TaskPageState extends State<TaskPage> {
  final answer = TextEditingController();
  List<Map<String,dynamic>> questions=[];
  List<int?> selections=[];
  List<bool> checks=[];
  bool loading=true,sending=false;
  String? error;
  late DateTime started;
  @override
  void initState(){super.initState();started=DateTime.now();load();}
  @override
  void dispose(){answer.dispose();super.dispose();}
  Future<void> load() async {
    try {
      final q=widget.task['kind']=='quiz' ? rows(await db.from('task_questions')
          .select('id,position,prompt,options').eq('task_id',widget.task['id']).order('position'))
          : <Map<String,dynamic>>[];
      if(mounted)setState(() {questions=q;selections=List<int?>.filled(q.length,null);
        checks=List<bool>.filled((widget.task['items'] as List?)?.length??0,false);loading=false;});
    }catch(e){if(mounted)setState((){error=e.toString();loading=false;});}
  }
  Future<void> submit() async {
    final kind=widget.task['kind'];
    if (kind=='quiz' && selections.any((x)=>x==null)) {
      setState(()=>error='Ответьте на каждый вопрос');return;
    }
    if (kind=='text' && answer.text.trim().length<5) {
      setState(()=>error='Введите ответ длиной не менее 5 символов');return;
    }
    setState((){sending=true;error=null;});
    try {
      final values=kind=='quiz'?selections:kind=='text'?[answer.text.trim()]:checks;
      await db.rpc('submit_task',params:{'p_task_id':widget.task['id'],
        'p_answers':values,'p_started_at':started.toUtc().toIso8601String()});
      if(mounted){ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content:Text('Задание завершено и отправлено')));Navigator.pop(context);}
    }catch(e){if(mounted)setState(()=>error='Не удалось отправить работу: $e');}
    finally{if(mounted)setState(()=>sending=false);}
  }
  @override
  Widget build(BuildContext context) {
    final t=widget.task,kind=t['kind'];
    return Scaffold(appBar:AppBar(title:const Text('Задание')),
        body:loading?const Center(child:CircularProgressIndicator()):ListView(
          padding:const EdgeInsets.all(20),children:[
        Text(textOf(t,'title'),style:const TextStyle(fontSize:23,fontWeight:FontWeight.bold,color:navy)),
        const SizedBox(height:8),Text(kind=='quiz'?'Тест':kind=='text'?'Развёрнутый ответ':'Практический чек-лист',
            style:const TextStyle(color:blue)),
        if(textOf(t,'instruction').isNotEmpty) Padding(padding:const EdgeInsets.symmetric(vertical:16),
            child:Text(textOf(t,'instruction'))),
        if(widget.existing!=null) Card(child:Padding(padding:const EdgeInsets.all(18),
          child:Text(widget.existing!['graded']==false?'Ответ на проверке у преподавателя.':
          'Задание выполнено. Результат: ${widget.existing!['score']}%',
              style:const TextStyle(color:Color(0xFF168A66),fontWeight:FontWeight.bold))))
        else ...[
          if(kind=='quiz') ...questions.asMap().entries.map((entry){
            final i=entry.key,q=entry.value;
            final options=(q['options'] as List).cast<dynamic>();
            return Card(margin:const EdgeInsets.only(bottom:13),child:Padding(
              padding:const EdgeInsets.all(15),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
                Text('${i+1}. ${q['prompt']}',style:const TextStyle(fontWeight:FontWeight.bold)),
                ...options.asMap().entries.map((option)=>RadioListTile<int>(
                    title:Text('${option.value}'),value:option.key,groupValue:selections[i],
                    onChanged:(v)=>setState(()=>selections[i]=v)))
              ])));
          }),
          if(kind=='text') TextField(controller:answer,minLines:5,maxLines:12,
              decoration:const InputDecoration(labelText:'Ваш ответ',border:OutlineInputBorder())),
          if(kind=='checklist') ...(t['items'] as List? ?? []).asMap().entries.map((entry)=>Card(
              child:CheckboxListTile(title:Text('${entry.value}'),value:checks[entry.key],
                  onChanged:(v)=>setState(()=>checks[entry.key]=v??false)))),
          if(error!=null) Padding(padding:const EdgeInsets.all(12),
              child:Text(error!,style:const TextStyle(color:Colors.red))),
          const SizedBox(height:16),FilledButton(onPressed:sending?null:submit,
              child:Padding(padding:const EdgeInsets.all(13),
                  child:Text(sending?'Отправка...':'Завершить задание')))
        ]
      ]));
  }
}

