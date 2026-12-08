import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:file_picker/file_picker.dart';
import 'package:image_picker/image_picker.dart';
import 'package:pdfrx/pdfrx.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

const collegePurple = Color(0xFF29166B);
const collegeGold = Color(0xFFF4BC25);
SupabaseClient get portalDb => Supabase.instance.client;
String field(Map<String, dynamic> p, String key) => '${p[key] ?? ''}';
List<Map<String, dynamic>> mapRows(dynamic value) =>
    (value as List).map((x) => Map<String, dynamic>.from(x as Map)).toList();

class CollegeLogo extends StatelessWidget {
  final double size;
  const CollegeLogo({super.key, this.size = 45});
  @override
  Widget build(BuildContext context) => Container(
      width: size, height: size, padding: const EdgeInsets.all(2),
      decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
      child: ClipOval(child: Image.asset('assets/college-logo.webp', fit: BoxFit.contain)));
}

Future<void> openCollegeFile(BuildContext context, String path, {String bucket = 'course-files'}) async {
  try {
    final url = await portalDb.storage.from(bucket).createSignedUrl(path, 180);
    if (!context.mounted) return;
    if (path.toLowerCase().endsWith('.pdf')) {
      await Navigator.push(context, MaterialPageRoute(builder: (_) =>
          Scaffold(appBar: AppBar(title: const Text('Учебный документ')),
              body: PdfViewer.uri(Uri.parse(url)))));
    } else {
      // Office formats need an installed document viewer; PDF stays in this app.
      if (!await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication) &&
          context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Установите приложение для просмотра этого файла')));
      }
    }
  } catch (_) {
    if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Документ недоступен')));
  }
}

class StudentInbox extends StatefulWidget {
  final List<Map<String, dynamic>> subjects;
  final Map<String, dynamic> group;
  final ValueChanged<int>? onUnread;
  const StudentInbox({super.key, required this.subjects, required this.group, this.onUnread});
  @override
  State<StudentInbox> createState() => _StudentInboxState();
}
class _StudentInboxState extends State<StudentInbox> {
  final input=TextEditingController();
  List<Map<String,dynamic>> messages=[],teachers=[],assignments=[];
  Timer? timer;
  bool loading=true,sending=false;
  String? error,selectedId,selectedSubject,fileName;
  Uint8List? attachment;
  String get myId=>portalDb.auth.currentUser!.id;
  @override
  void initState(){super.initState();load();timer=Timer.periodic(const Duration(seconds:30),(_)=>load(quiet:true));}
  @override
  void dispose(){timer?.cancel();input.dispose();super.dispose();}
  Future<void> load({bool quiet=false}) async {
    if(!quiet&&mounted)setState(()=>loading=true);
    try{
      final ids=widget.subjects.map((x)=>x['id']).toList();
      final all=mapRows(await portalDb.from('portal_messages').select(
        'id,sender_id,recipient_id,subject_id,body,file_path,file_name,is_announcement,read_at,created_at')
        .order('created_at',ascending:false).limit(300));
      final staff=mapRows(await portalDb.from('profiles')
        .select('id,full_name,role,position').inFilter('role',['teacher','admin']));
      final linked=ids.isEmpty?<Map<String,dynamic>>[]:mapRows(await portalDb.from('subject_teachers')
        .select('subject_id,teacher_id').inFilter('subject_id',ids));
      if(!mounted)return;
      setState((){messages=all;teachers=staff;assignments=linked;loading=false;error=null;
        selectedId??=all.where((m)=>m['sender_id']==myId||m['recipient_id']==myId)
          .map((m)=>m['sender_id']==myId?m['recipient_id']:m['sender_id']).firstOrNull?.toString();});
      widget.onUnread?.call(all.where((m)=>m['recipient_id']==myId&&m['read_at']==null).length);
    }catch(e){if(mounted)setState((){error='Сообщения недоступны: $e';loading=false;});}
  }
  String name(String? id)=>teachers.where((x)=>x['id']==id).firstOrNull?['full_name']?.toString()??'Колледж';
  List<Map<String,dynamic>> get contacts{
    final ids=<String>{...messages.map((m)=>(m['sender_id']==myId?m['recipient_id']:m['sender_id']).toString())};
    for(final p in teachers){
      final id=field(p,'id');
      if(p['role']=='admin'||id==widget.group['owner_id']||id==widget.group['curator_id']||
        assignments.any((x)=>x['teacher_id']==id))ids.add(id);
    }
    return teachers.where((p)=>ids.contains(p['id'])&&p['id']!=myId).toList()..sort((a,b)=>
      name(field(a,'id')).compareTo(name(field(b,'id'))));
  }
  List<Map<String,dynamic>> get thread=>messages.where((m)=>(m['sender_id']==myId&&m['recipient_id']==selectedId)||
    (m['sender_id']==selectedId&&m['recipient_id']==myId)).toList().reversed.toList();
  List<Map<String,dynamic>> subjectsFor(String id)=>widget.subjects.where((s)=>
    id==widget.group['owner_id']||id==widget.group['curator_id']||
    assignments.any((x)=>x['teacher_id']==id&&x['subject_id']==s['id'])).toList();
  Future<void> select(String id) async {
    setState((){selectedId=id;selectedSubject=subjectsFor(id).firstOrNull?['id']?.toString();});
    try{
      for(final m in messages.where((m)=>m['sender_id']==id&&m['recipient_id']==myId&&m['read_at']==null)){
        await portalDb.from('portal_messages').update({'read_at':DateTime.now().toUtc().toIso8601String()}).eq('id',m['id']);
      }
      await load(quiet:true);
    }catch(_){}
  }
  Future<void> chooseFile() async {
    try{
      final file=await FilePicker.pickFile();if(file==null)return;
      final bytes=await file.readAsBytes();if(bytes.length>10*1024*1024)throw Exception('Файл больше 10 МБ');
      if(mounted)setState((){attachment=bytes;fileName=file.name;});
    }catch(e){if(mounted)setState(()=>error='$e');}
  }
  Future<void> send() async {
    if(selectedId==null||sending||input.text.trim().isEmpty&&attachment==null)return;
    final recipient=teachers.where((p)=>p['id']==selectedId).firstOrNull;
    final subject=recipient?['role']=='admin'?null:(selectedSubject??subjectsFor(selectedId!).firstOrNull?['id']?.toString());
    if(recipient?['role']!='admin'&&subject==null){setState(()=>error='Выберите предмет для преподавателя');return;}
    setState((){sending=true;error=null;});
    try{
      String? path;
      if(attachment!=null){
        path='$myId/${DateTime.now().microsecondsSinceEpoch}/${fileName!.replaceAll(RegExp(r'[^a-zA-Z0-9а-яА-ЯёЁ._-]'),'_')}';
        await portalDb.storage.from('portal-chat-files').uploadBinary(path,attachment!,
          fileOptions:const FileOptions(contentType:'application/octet-stream'));
      }
      await portalDb.from('portal_messages').insert({'sender_id':myId,'recipient_id':selectedId,
        'subject_id':subject,'body':input.text.trim(),'file_path':path,'file_name':fileName});
      input.clear();if(mounted)setState((){attachment=null;fileName=null;});
      await load(quiet:true);
    }catch(e){if(mounted)setState(()=>error='Не удалось отправить: $e');}
    finally{if(mounted)setState(()=>sending=false);}
  }
  Future<void> compose() async {
    final result=await Navigator.push<bool>(context,MaterialPageRoute(builder:(_)=>
      ComposeStudentMessage(subjects:widget.subjects,group:widget.group,
        teachers:teachers,assignments:assignments)));
    if(result==true)load();
  }
  @override
  Widget build(BuildContext context){
    final selected=teachers.where((p)=>p['id']==selectedId).firstOrNull;
    final topics=selectedId==null?<Map<String,dynamic>>[]:subjectsFor(selectedId!);
    final announcements=messages.where((m)=>m['is_announcement']==true&&m['recipient_id']==myId).take(2);
    return Column(children:[
      Padding(padding:const EdgeInsets.fromLTRB(16,13,16,3),child:Row(children:[
        Expanded(child:Text('Сообщения',style:Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight:FontWeight.w800))),
        IconButton(onPressed:compose,icon:const Icon(Icons.edit_square),tooltip:'Новый диалог')])),
      if(error!=null)Padding(padding:const EdgeInsets.all(8),child:Text(error!,style:const TextStyle(color:Colors.red))),
      if(loading)const LinearProgressIndicator(),
      if(announcements.isNotEmpty)SizedBox(height:77,child:ListView(scrollDirection:Axis.horizontal,
        children:announcements.map((m)=>Card(color:const Color(0xFFFFF4D0),child:Padding(
          padding:const EdgeInsets.all(12),child:SizedBox(width:260,child:Column(crossAxisAlignment:CrossAxisAlignment.start,
          children:[const Text('📣 Администрация',style:TextStyle(fontWeight:FontWeight.bold)),
            Text(field(m,'body'),maxLines:2,overflow:TextOverflow.ellipsis)]))))).toList())),
      SizedBox(height:67,child:ListView(scrollDirection:Axis.horizontal,padding:const EdgeInsets.symmetric(horizontal:12),
        children:contacts.map((p)=>Padding(padding:const EdgeInsets.only(right:7),child:ChoiceChip(
          label:Text(field(p,'full_name'),overflow:TextOverflow.ellipsis),
          selected:selectedId==p['id'],onSelected:(_)=>select(field(p,'id'))))).toList())),
      if(selected!=null)Container(width:double.infinity,padding:const EdgeInsets.all(12),
        color:Colors.white,child:Text(field(selected,'full_name'),style:const TextStyle(fontWeight:FontWeight.w700))),
      Expanded(child:RefreshIndicator(onRefresh:load,child:ListView(padding:const EdgeInsets.all(14),
        children:thread.isEmpty?[const Center(child:Padding(padding:EdgeInsets.all(35),child:Text('Выберите преподавателя и начните переписку')))] :
        thread.map((m){final mine=m['sender_id']==myId;
          return Align(alignment:mine?Alignment.centerRight:Alignment.centerLeft,
            child:ConstrainedBox(constraints:const BoxConstraints(maxWidth:310),child:Card(
              color:mine?const Color(0xFFDCF4E7):Colors.white,
              child:Padding(padding:const EdgeInsets.all(11),child:Column(
                crossAxisAlignment:CrossAxisAlignment.start,children:[
                if(m['is_announcement']==true)const Text('📣 Администрация',style:TextStyle(fontWeight:FontWeight.bold)),
                if(field(m,'body').isNotEmpty)Text(field(m,'body')),
                if(field(m,'file_path').isNotEmpty)TextButton.icon(
                  onPressed:()=>openCollegeFile(context,field(m,'file_path'),bucket:'portal-chat-files'),
                  icon:const Icon(Icons.attach_file),label:Text(field(m,'file_name'))),
                const SizedBox(height:5),Text(field(m,'created_at').replaceFirst('T',' ').substring(0,16),
                  style:const TextStyle(fontSize:10,color:Colors.black54))])))));
        }).toList()))),
      if(selected!=null)Container(color:Colors.white,padding:const EdgeInsets.all(10),child:Column(children:[
        if(topics.isNotEmpty)DropdownButton<String>(value:topics.any((x)=>x['id']==selectedSubject)?selectedSubject:topics.first['id'].toString(),
          isExpanded:true,items:topics.map((x)=>DropdownMenuItem(value:field(x,'id'),child:Text(field(x,'name')))).toList(),
          onChanged:(v)=>setState(()=>selectedSubject=v)),
        if(attachment!=null)Row(children:[Expanded(child:Text('📎 $fileName',overflow:TextOverflow.ellipsis)),
          IconButton(onPressed:()=>setState((){attachment=null;fileName=null;}),icon:const Icon(Icons.close))]),
        Row(children:[IconButton(onPressed:chooseFile,icon:const Icon(Icons.attach_file),tooltip:'Прикрепить документ'),
          Expanded(child:TextField(controller:input,minLines:1,maxLines:4,decoration:InputDecoration(
            hintText:'Напишите сообщение...',filled:true,fillColor:const Color(0xFFF0F4F2),
            border:OutlineInputBorder(borderRadius:BorderRadius.circular(18),borderSide:BorderSide.none)))),
          IconButton(onPressed:sending?null:send,icon:const Icon(Icons.send,color:collegePurple))])]))
    ]);
  }
}

class ComposeStudentMessage extends StatefulWidget {
  final List<Map<String,dynamic>> subjects,teachers,assignments;
  final Map<String,dynamic> group;
  const ComposeStudentMessage({super.key,required this.subjects,required this.group,
    required this.teachers,required this.assignments});
  @override
  State<ComposeStudentMessage> createState()=>_ComposeStudentMessageState();
}
class _ComposeStudentMessageState extends State<ComposeStudentMessage> {
  final body=TextEditingController();
  String? subjectId,teacherId;
  bool sending=false;
  @override
  void initState(){super.initState();if(widget.subjects.isNotEmpty)subjectId=field(widget.subjects.first,'id');}
  @override
  void dispose(){body.dispose();super.dispose();}
  List<Map<String,dynamic>> get recipients {
    final ids=widget.assignments.where((a)=>a['subject_id']==subjectId).map((a)=>a['teacher_id']).toSet();
    ids.add(widget.group['owner_id']);
    if(widget.group['curator_id']!=null)ids.add(widget.group['curator_id']);
    return widget.teachers.where((p)=>ids.contains(p['id'])).toList();
  }
  Future<void> send() async {
    if(teacherId==null||body.text.trim().isEmpty)return;
    setState(()=>sending=true);
    try {
      await portalDb.from('portal_messages').insert({
        'sender_id':portalDb.auth.currentUser!.id,'recipient_id':teacherId,
        'subject_id':subjectId,'body':body.text.trim()});
      if(mounted)Navigator.pop(context,true);
    } catch (_) {
      if(mounted)ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content:Text('Сообщение не отправлено. Проверьте адресата и подключение.')));
    } finally {if(mounted)setState(()=>sending=false);}
  }
  @override
  Widget build(BuildContext context) {
    final available=recipients;
    if(teacherId!=null&&!available.any((p)=>p['id']==teacherId))teacherId=null;
    teacherId??=available.firstOrNull?['id']?.toString();
    return Scaffold(appBar:AppBar(title:const Text('Сообщение преподавателю')),
      body:ListView(padding:const EdgeInsets.all(20),children:[
        DropdownButtonFormField<String>(
          initialValue:subjectId,decoration:const InputDecoration(labelText:'Предмет',border:OutlineInputBorder()),
          items:widget.subjects.map((s)=>DropdownMenuItem<String>(
              value:field(s,'id'),child:Text(field(s,'name')))).toList(),
          onChanged:(id)=>setState((){subjectId=id;teacherId=null;})),
        const SizedBox(height:16),
        DropdownButtonFormField<String>(
          key:ValueKey(subjectId),initialValue:teacherId,
          decoration:const InputDecoration(labelText:'Преподаватель',border:OutlineInputBorder()),
          items:available.map((p)=>DropdownMenuItem<String>(
              value:field(p,'id'),child:Text(field(p,'full_name')))).toList(),
          onChanged:(id)=>setState(()=>teacherId=id)),
        if(available.isEmpty) const Padding(padding:EdgeInsets.all(10),
            child:Text('Преподаватель ещё не назначен на этот предмет.')),
        const SizedBox(height:16),
        TextField(controller:body,minLines:5,maxLines:10,maxLength:4000,
            decoration:const InputDecoration(labelText:'Сообщение',border:OutlineInputBorder())),
        const SizedBox(height:16),
        FilledButton.icon(onPressed:sending||available.isEmpty?null:send,
            icon:const Icon(Icons.send),label:Text(sending?'Отправка...':'Отправить')),
      ]));
  }
}

class StudentProfileView extends StatefulWidget {
  final Map<String,dynamic> profile, group;
  final VoidCallback onSaved;
  const StudentProfileView({super.key,required this.profile,required this.group,required this.onSaved});
  @override
  State<StudentProfileView> createState()=>_StudentProfileViewState();
}
class _StudentProfileViewState extends State<StudentProfileView> {
  late final TextEditingController name;
  Uint8List? chosenPhoto;
  String? photoUrl;
  bool saving=false;
  @override
  void initState(){super.initState();name=TextEditingController(text:field(widget.profile,'full_name'));photo();}
  @override
  void dispose(){name.dispose();super.dispose();}
  Future<void> photo() async {
    if(field(widget.profile,'avatar_path').isEmpty)return;
    try{
      final link=await portalDb.storage.from('student-photos')
          .createSignedUrl(field(widget.profile,'avatar_path'),3600);
      if(mounted)setState(()=>photoUrl=link);
    }catch(_){}
  }
  Future<void> choosePhoto() async {
    final file=await ImagePicker().pickImage(source:ImageSource.gallery,maxWidth:900,imageQuality:80);
    if(file==null)return;
    final bytes=await file.readAsBytes();
    if(bytes.length>5*1024*1024){
      if(mounted)ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content:Text('Выберите фото до 5 МБ')));
      return;
    }
    if(mounted)setState(()=>chosenPhoto=bytes);
  }
  Future<void> save() async {
    if(name.text.trim().isEmpty)return;
    setState(()=>saving=true);
    try {
      String? path=widget.profile['avatar_path']?.toString();
      if(chosenPhoto!=null){
        path='${portalDb.auth.currentUser!.id}/${DateTime.now().millisecondsSinceEpoch}.jpg';
        await portalDb.storage.from('student-photos').uploadBinary(path,chosenPhoto!,
            fileOptions:const FileOptions(contentType:'image/jpeg',upsert:false));
      }
      await portalDb.from('profiles').update({'full_name':name.text.trim(),'avatar_path':path})
          .eq('id',portalDb.auth.currentUser!.id);
      widget.onSaved();
      if(mounted)ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content:Text('Профиль сохранён')));
    } catch (_) {
      if(mounted)ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content:Text('Не удалось сохранить профиль')));
    } finally {if(mounted)setState(()=>saving=false);}
  }
  @override
  Widget build(BuildContext context)=>ListView(padding:const EdgeInsets.all(22),children:[
      const SizedBox(height:12),
      Center(child:Stack(children:[
        CircleAvatar(radius:55,backgroundColor:const Color(0xFFE6DEFA),
            backgroundImage:chosenPhoto!=null?MemoryImage(chosenPhoto!):
                photoUrl!=null?NetworkImage(photoUrl!) as ImageProvider:null,
            child:chosenPhoto==null&&photoUrl==null?const Icon(Icons.person,size:54,color:collegePurple):null),
        Positioned(right:0,bottom:0,child:IconButton.filledTonal(
            icon:const Icon(Icons.photo_camera),onPressed:choosePhoto)),
      ])),
      const SizedBox(height:20),
      Center(child:Text(field(widget.profile,'full_name'),
          style:Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight:FontWeight.bold))),
      Center(child:Text('Группа ${field(widget.group,'name')}',
          style:const TextStyle(color:Colors.black54))),
      const SizedBox(height:30),
      TextField(controller:name,decoration:const InputDecoration(labelText:'ФИО',border:OutlineInputBorder())),
      const SizedBox(height:14),
      ListTile(tileColor:Colors.white,shape:RoundedRectangleBorder(borderRadius:BorderRadius.circular(12)),
          leading:const Icon(Icons.alternate_email),title:const Text('Логин'),
          subtitle:Text(field(widget.profile,'login_name'))),
      const SizedBox(height:20),
      FilledButton(onPressed:saving?null:save,child:Text(saving?'Сохранение...':'Сохранить профиль')),
      const SizedBox(height:14),
      OutlinedButton.icon(onPressed:()=>portalDb.auth.signOut(),
          icon:const Icon(Icons.logout),label:const Text('Выйти')),
    ]);
}

