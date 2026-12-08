import 'dart:io';
import 'dart:typed_data';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:url_launcher/url_launcher.dart';
import 'main.dart';

const learningKinds=<String>{'multi_select','true_false','matching','ordering',
  'fill_blank','image','calculation','situation','photo','voice','document','trainer'};

class LearningTaskPage extends StatefulWidget {
  final Map<String,dynamic> task;
  const LearningTaskPage({super.key,required this.task});
  @override
  State<LearningTaskPage> createState()=>_LearningTaskPageState();
}
class _LearningTaskPageState extends State<LearningTaskPage> {
  final recorder=AudioRecorder();
  final explanation=TextEditingController();
  List<Map<String,dynamic>> questions=[];
  List<dynamic> answers=[];
  List<TextEditingController> entries=[];
  List<TextEditingController> units=[];
  List<List<int>> orders=[];
  List<Map<String,dynamic>> files=[];
  bool loading=true,sending=false,recording=false;
  String? error,decision;
  late final DateTime started=DateTime.now();
  String get kind=>textOf(widget.task,'kind');
  List<dynamic> get items=>(widget.task['items'] as List?)??[];
  @override
  void initState(){super.initState();load();}
  @override
  void dispose(){recorder.dispose();explanation.dispose();for(final c in entries){c.dispose();}for(final c in units){c.dispose();}super.dispose();}
  Future<void> load() async {
    try {
      final q=learningKinds.contains(kind)&&!['trainer','situation','photo','voice','document'].contains(kind)
        ? rows(await db.from('task_questions').select('id,position,prompt,options')
            .eq('task_id',widget.task['id']).order('position')):<Map<String,dynamic>>[];
      if(!mounted)return;
      setState((){
        questions=q;
        answers=List<dynamic>.generate(q.length,(_)=>kind=='multi_select'?<int>[]:null);
        entries=List.generate(q.length,(_)=>TextEditingController());
        units=List.generate(q.length,(_)=>TextEditingController());
        orders=q.map((x)=>List<int>.generate((x['options'] as List?)?.length??0,(i)=>i)).toList();
        loading=false;
      });
    }catch(e){if(mounted)setState((){error='$e';loading=false;});}
  }
  Future<void> pick() async {
    try {
      if(kind=='photo'){
        final choice=await showModalBottomSheet<ImageSource>(context:context,builder:(c)=>SafeArea(child:Column(
          mainAxisSize:MainAxisSize.min,children:[
          ListTile(leading:const Icon(Icons.camera_alt),title:const Text('Сделать фото'),onTap:()=>Navigator.pop(c,ImageSource.camera)),
          ListTile(leading:const Icon(Icons.photo_library),title:const Text('Выбрать фото'),onTap:()=>Navigator.pop(c,ImageSource.gallery))])));
        if(choice==null)return;
        final image=await ImagePicker().pickImage(source:choice,imageQuality:75,maxWidth:1800);
        if(image==null)return;
        final data=await image.readAsBytes();
        if(data.length>15*1024*1024)throw Exception('Фото должно быть меньше 15 МБ');
        if(mounted)setState(()=>files.add({'name':image.name,'bytes':data,'mime':'image/jpeg'}));
      }else{
        final file=await FilePicker.pickFile(type:kind=='voice'?FileType.audio:FileType.custom,
          allowedExtensions:kind=='voice'?null:['pdf','doc','docx','pptx','xlsx','txt']);
        if(file==null)return;
        final bytes=await file.readAsBytes();
        if(bytes.length>15*1024*1024)throw Exception('Файл должен быть меньше 15 МБ');
        if(mounted)setState(()=>files=[{'name':file.name,'bytes':bytes,
          'mime':kind=='voice'?'audio/mpeg':'application/octet-stream'}]);
      }
    }catch(e){if(mounted)setState(()=>error='Не удалось выбрать файл: $e');}
  }
  Future<void> toggleRecording() async {
    try {
      if(recording){
        final path=await recorder.stop();
        if(path!=null){final bytes=await File(path).readAsBytes();
          if(bytes.length>15*1024*1024)throw Exception('Запись больше 15 МБ');
          if(mounted)setState(()=>files=[{'name':'Голосовой ответ.m4a','bytes':bytes,'mime':'audio/mp4'}]);}
        if(mounted)setState(()=>recording=false);
      }else{
        if(!await recorder.hasPermission())throw Exception('Разрешите доступ к микрофону');
        final dir=await getTemporaryDirectory();
        await recorder.start(const RecordConfig(),path:'${dir.path}/answer_${DateTime.now().millisecondsSinceEpoch}.m4a');
        if(mounted)setState(()=>recording=true);
      }
    }catch(e){if(mounted)setState((){recording=false;error='Не удалось записать голос: $e';});}
  }
  Future<List<Map<String,String>>> upload() async {
    final result=<Map<String,String>>[];
    for(var i=0;i<files.length;i++){
      final f=files[i],data=f['bytes'] as Uint8List;
      final name=(f['name'] as String).replaceAll(RegExp(r'[^a-zA-Z0-9а-яА-ЯёЁ._-]'),'_');
      final path='${db.auth.currentUser!.id}/${widget.task['id']}/${DateTime.now().microsecondsSinceEpoch}_${i}_$name';
      await db.storage.from('student-answers').uploadBinary(path,data,
        fileOptions:FileOptions(contentType:f['mime'] as String,upsert:false));
      result.add({'path':path,'name':f['name'] as String});
    }
    return result;
  }
  Future<void> submit() async {
    if(sending)return;
    try {
      final values=<dynamic>[];
      if(['photo','voice','document'].contains(kind)){
        if(files.isEmpty)throw Exception('Прикрепите файл перед отправкой');
      }else if(kind=='trainer'){
        if(answers.length!=items.length||answers.any((x)=>x==null))
          throw Exception('Отметьте каждый этап');
        values.addAll(answers);
      }else if(kind=='situation'){
        if(decision==null||explanation.text.trim().length<5)
          throw Exception('Выберите решение и объясните его');
        values.add({'choice':decision,'explanation':explanation.text.trim()});
      }else{
        for(var i=0;i<questions.length;i++){
          final options=(questions[i]['options'] as List?)??[];
          if(kind=='multi_select'){
            final choices=(answers[i] as List<int>);if(choices.isEmpty)throw Exception('Отметьте ответы на вопрос ${i+1}');
            values.add([...choices]..sort());
          }else if(kind=='ordering'){
            if(orders[i].length!=options.length)throw Exception('Проверьте порядок');values.add(orders[i]);
          }else if(kind=='fill_blank'){
            if(entries[i].text.trim().isEmpty)throw Exception('Заполните пропуск ${i+1}');values.add(entries[i].text.trim());
          }else if(kind=='calculation'){
            final n=entries[i].text.trim().replaceAll(',','.');
            if(double.tryParse(n)==null)throw Exception('Введите число в вопросе ${i+1}');
            values.add({'value':n,'unit':units[i].text.trim()});
          }else{
            if(answers[i]==null)throw Exception('Ответьте на вопрос ${i+1}');values.add(answers[i]);
          }
        }
      }
      setState((){sending=true;error=null;});
      if(['photo','voice','document'].contains(kind))values.addAll(await upload());
      await db.rpc('submit_task',params:{'p_task_id':widget.task['id'],
        'p_answers':values,'p_started_at':started.toUtc().toIso8601String()});
      if(mounted){ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Работа отправлена')));Navigator.pop(context);}
    }catch(e){if(mounted)setState(()=>error='$e');}
    finally{if(mounted)setState(()=>sending=false);}
  }
  Widget questionCard(Map<String,dynamic> q,int i){
    final options=(q['options'] as List?)??[];
    Widget content;
    if(kind=='multi_select'){
      content=Column(children:options.asMap().entries.map((o)=>CheckboxListTile(
        title:Text('${o.value}'),value:(answers[i] as List<int>).contains(o.key),
        onChanged:(v)=>setState((){final a=answers[i] as List<int>;v==true?a.add(o.key):a.remove(o.key);}))).toList());
    }else if(kind=='ordering'){
      content=ReorderableListView(shrinkWrap:true,physics:const NeverScrollableScrollPhysics(),
        onReorder:(oldIndex,newIndex)=>setState((){if(newIndex>oldIndex)newIndex--;final item=orders[i].removeAt(oldIndex);orders[i].insert(newIndex,item);}),
        children:orders[i].map((index)=>ListTile(key:ValueKey('$i-$index'),leading:const Icon(Icons.drag_handle),
          title:Text('${options[index]}'))).toList());
    }else if(kind=='fill_blank'){
      content=TextField(controller:entries[i],decoration:const InputDecoration(labelText:'Впишите термин',border:OutlineInputBorder()));
    }else if(kind=='calculation'){
      content=Row(children:[Expanded(child:TextField(controller:entries[i],keyboardType:const TextInputType.numberWithOptions(decimal:true,signed:true),
        decoration:const InputDecoration(labelText:'Число',border:OutlineInputBorder()))),const SizedBox(width:8),
        Expanded(child:TextField(controller:units[i],decoration:const InputDecoration(labelText:'Единица',border:OutlineInputBorder())))]);
    }else if(kind=='matching'){
      content=DropdownButtonFormField<int>(initialValue:answers[i] as int?,
        decoration:const InputDecoration(labelText:'Сопоставьте с определением',border:OutlineInputBorder()),
        items:options.asMap().entries.map((o)=>DropdownMenuItem(value:o.key,child:Text('${o.value}',overflow:TextOverflow.ellipsis))).toList(),
        onChanged:(v)=>setState(()=>answers[i]=v));
    }else{
      content=Column(children:options.asMap().entries.map((o)=>RadioListTile<int>(title:Text('${o.value}'),
        value:o.key,groupValue:answers[i] as int?,onChanged:(v)=>setState(()=>answers[i]=v))).toList());
    }
    return Card(margin:const EdgeInsets.only(bottom:14),child:Padding(padding:const EdgeInsets.all(15),child:Column(
      crossAxisAlignment:CrossAxisAlignment.start,children:[Text('${i+1}. ${q['prompt']}',style:const TextStyle(fontWeight:FontWeight.w700)),
        const SizedBox(height:10),content])));
  }
  @override
  Widget build(BuildContext context){
    final title=textOf(widget.task,'title');
    return Scaffold(appBar:AppBar(title:const Text('Практическое задание')),
      body:loading?const Center(child:CircularProgressIndicator()):ListView(padding:const EdgeInsets.all(18),children:[
        Text(title,style:const TextStyle(fontSize:23,fontWeight:FontWeight.w800,color:navy)),
        if(textOf(widget.task,'instruction').isNotEmpty)Padding(padding:const EdgeInsets.symmetric(vertical:14),child:Text(textOf(widget.task,'instruction'))),
        if(kind=='image'&&items.isNotEmpty&&items.first is Map)
          ClipRRect(borderRadius:BorderRadius.circular(12),child:Image.network('${items.first['image_url']}',height:220,fit:BoxFit.contain,
            errorBuilder:(_,__,___)=>const Text('Изображение недоступно'))),
        if(kind=='document'&&items.isNotEmpty&&items.first is Map)
          OutlinedButton.icon(onPressed:()=>launchUrl(Uri.parse('${items.first['template_url']}'),mode:LaunchMode.externalApplication),
            icon:const Icon(Icons.download),label:const Text('Открыть шаблон документа')),
        ...questions.asMap().entries.map((q)=>questionCard(q.value,q.key)),
        if(kind=='trainer')...items.asMap().entries.map((e){
          final item=e.value,step=item is Map?'${item['text']}':'$item';
          final hint=item is Map?'${item['hint']??''}':'';
          if(answers.length!=items.length)answers=List<dynamic>.filled(items.length,null);
          return Card(child:Column(children:[CheckboxListTile(title:Text(step),value:answers[e.key] as bool? ?? false,
            onChanged:(v)=>setState(()=>answers[e.key]=v)),if(hint.isNotEmpty)Padding(padding:const EdgeInsets.all(8),child:Text('Подсказка: $hint'))]));
        }),
        if(kind=='situation')...[
          DropdownButtonFormField<String>(initialValue:decision,
            decoration:const InputDecoration(labelText:'Выберите решение',border:OutlineInputBorder()),
            items:items.map((o)=>DropdownMenuItem(value:'$o',child:Text('$o'))).toList(),
            onChanged:(v)=>setState(()=>decision=v)),
          const SizedBox(height:12),TextField(controller:explanation,minLines:3,maxLines:7,
            decoration:const InputDecoration(labelText:'Объясните решение',border:OutlineInputBorder()))
        ],
        if(['photo','voice','document'].contains(kind))...[
          if(kind=='voice')OutlinedButton.icon(onPressed:toggleRecording,
            icon:Icon(recording?Icons.stop:Icons.mic),label:Text(recording?'Остановить запись':'Записать голос')),
          OutlinedButton.icon(onPressed:kind=='photo'&&files.length>=5?null:pick,
            icon:const Icon(Icons.attach_file),label:Text(kind=='photo'?'Добавить фото':'Выбрать файл')),
          ...files.map((f)=>ListTile(leading:const Icon(Icons.attachment),title:Text('${f['name']}'),
            trailing:IconButton(icon:const Icon(Icons.close),onPressed:()=>setState(()=>files.remove(f)))))
        ],
        if(error!=null)Padding(padding:const EdgeInsets.all(12),child:Text(error!,style:const TextStyle(color:Colors.red))),
        const SizedBox(height:16),FilledButton(onPressed:sending||recording?null:submit,
          child:Padding(padding:const EdgeInsets.all(13),child:Text(sending?'Отправка...':'Завершить задание'))),
      ]));
  }
}
