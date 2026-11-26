import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

const projectUrl = String.fromEnvironment('SUPABASE_URL');
const publishableKey = String.fromEnvironment('SUPABASE_PUBLISHABLE_KEY');
const navy = Color(0xFF10243E);
const blue = Color(0xFF285BDA);
const paper = Color(0xFFF5F7FB);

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
          const CircleAvatar(radius: 26, backgroundColor: blue,
              child: Text('B', style: TextStyle(color: Colors.white,fontSize: 25,fontWeight: FontWeight.bold))),
          const SizedBox(height: 30), const Text('BilimAI College',
              style: TextStyle(fontSize: 30, fontWeight: FontWeight.w800,color: navy)),
          const SizedBox(height: 6), const Text('Личный кабинет студента',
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
  String? error;
  Map<String,dynamic>? profile, studentGroup;
  List<Map<String,dynamic>> subjects = [], sections = [], tasks = [], reads = [], submissions = [];
  @override
  void initState() { super.initState(); load(); }
  Future<void> load() async {
    if (mounted) setState(() { loading = true; error = null; });
    try {
      final uid = db.auth.currentUser!.id;
      final p = Map<String,dynamic>.from(await db.from('profiles').select('id,full_name,role,group_id')
          .eq('id',uid).single());
      if (p['role'] != 'student') throw Exception('Для этой учётной записи нужен кабинет преподавателя.');
      final gid = p['group_id'] as String?;
      final g = gid == null ? null : Map<String,dynamic>.from(
          await db.from('groups').select('id,name').eq('id',gid).single());
      final ss = gid == null ? <Map<String,dynamic>>[] : rows(await db.from('subjects')
          .select('id,name,group_id').eq('group_id',gid).order('name'));
      final sec = ss.isEmpty ? <Map<String,dynamic>>[] : rows(await db.from('sections')
          .select('id,name,subject_id,sort_order').inFilter('subject_id',ss.map((x)=>x['id']).toList())
          .order('sort_order'));
      final tt = sec.isEmpty ? <Map<String,dynamic>>[] : rows(await db.from('tasks')
          .select('id,title,kind,instruction,items,due_at,section_id')
          .inFilter('section_id',sec.map((x)=>x['id']).toList()).eq('status','published'));
      final rr = rows(await db.from('task_reads').select('task_id').eq('student_id',uid));
      final aa = rows(await db.from('submissions').select('task_id,score,graded,submitted_at')
          .eq('student_id',uid));
      if (mounted) setState(() {profile=p;studentGroup=g;subjects=ss;sections=sec;tasks=tt;
        reads=rr;submissions=aa;loading=false;});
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
    await Navigator.push(context,MaterialPageRoute(builder: (_)=>TaskPage(task:t,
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
  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: const Text('BilimAI College'), actions: [
        IconButton(tooltip:'Обновить',onPressed:load,icon:const Icon(Icons.refresh)),
        IconButton(tooltip:'Выйти',onPressed:()=>db.auth.signOut(),icon:const Icon(Icons.logout)),
      ]),
      body: loading ? const Center(child:CircularProgressIndicator())
          : error != null ? Center(child:Padding(padding: const EdgeInsets.all(24),
              child:Column(mainAxisSize:MainAxisSize.min,children:[Text(error!),
                TextButton(onPressed:load,child:const Text('Повторить'))])))
          : profile?['group_id']==null ? const Center(child: Text('Вас ещё не добавили в группу. Обратитесь к преподавателю.'))
          : RefreshIndicator(onRefresh:load, child:ListView(padding:const EdgeInsets.all(18),children:[
        Text('Здравствуйте, ${profile?['full_name'] ?? ''}',style:const TextStyle(
            fontSize:25,fontWeight:FontWeight.w800,color:navy)),
        const SizedBox(height:5),Text('Группа ${studentGroup?['name'] ?? ''} · ${subjects.length} предмета',
            style:const TextStyle(color:Color(0xFF75849C))),
        const SizedBox(height:20),...subjects.map((s){
          final sec=sections.where((x)=>x['subject_id']==s['id']).toList();
          final subjectTasks=tasks.where((t)=>sec.any((x)=>x['id']==t['section_id'])).toList();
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
              final inSection=tasks.where((x)=>x['section_id']==section['id']).toList();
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
                    trailing:statusChip(t),onTap:()=>openTask(t)))
              ]);
            })
          ])));
        })
      ])));
}

class MaterialPage extends StatelessWidget {
  final Map<String,dynamic> material;
  const MaterialPage({super.key,required this.material});
  Future<void> openUrl(BuildContext context, String url) async {
    final uri=Uri.tryParse(url);
    if(uri==null || !['https','http'].contains(uri.scheme)) return;
    if(!await launchUrl(uri,mode:LaunchMode.externalApplication) && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Не удалось открыть ссылку')));
    }
  }
  @override
  Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('Теория')),
      body:ListView(padding:const EdgeInsets.all(22),children:[
        Text(textOf(material,'title'),style:const TextStyle(fontSize:24,fontWeight:FontWeight.bold,color:navy)),
        const SizedBox(height:17),SelectableText(textOf(material,'body'),style:const TextStyle(fontSize:16,height:1.65)),
        if (textOf(material,'source_url').isNotEmpty) TextButton.icon(
            onPressed:()=>openUrl(context,textOf(material,'source_url')),
            icon:const Icon(Icons.open_in_new),label:const Text('Открыть источник')),
        if (textOf(material,'file_path').isNotEmpty) TextButton.icon(
            onPressed:() async { try {final url=await db.storage.from('course-files')
                .createSignedUrl(textOf(material,'file_path'),60);
              if(context.mounted) await openUrl(context,url);
            } catch (_) {if(context.mounted) ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(content:Text('Файл недоступен')));}},
            icon:const Icon(Icons.download_outlined),label:const Text('Открыть прикреплённый файл')),
      ]));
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
