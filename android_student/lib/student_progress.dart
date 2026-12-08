import 'package:flutter/material.dart';

class StudentProgressView extends StatelessWidget {
  final List<Map<String,dynamic>> subjects,sections,tasks,submissions;
  final Future<void> Function() onRefresh;
  const StudentProgressView({super.key,required this.subjects,required this.sections,
    required this.tasks,required this.submissions,required this.onRefresh});
  String label(Map<String,dynamic> m,String key)=>'${m[key]??''}';
  List<Map<String,dynamic>> forTasks(List<Map<String,dynamic>> ts)=>submissions
    .where((a)=>ts.any((t)=>t['id']==a['task_id'])).toList();
  int? average(List<Map<String,dynamic>> a){
    final graded=a.where((x)=>x['graded']==true&&x['score']!=null).toList();
    if(graded.isEmpty)return null;
    return (graded.fold<num>(0,(v,x)=>v+(x['score'] as num))/graded.length).round();
  }
  Widget bar(String title,int? value,String subtitle){
    final color=value==null?Colors.grey:value<60?const Color(0xFFD65758):value<80?
      const Color(0xFFD8A034):const Color(0xFF2A9D71);
    return Padding(padding:const EdgeInsets.symmetric(vertical:9),child:Column(
      crossAxisAlignment:CrossAxisAlignment.start,children:[Row(children:[
        Expanded(child:Text(title,style:const TextStyle(fontWeight:FontWeight.w700))),
        Text(value==null?'Нет оценки':'$value%',style:TextStyle(color:color,fontWeight:FontWeight.w700))]),
      const SizedBox(height:6),ClipRRect(borderRadius:BorderRadius.circular(6),
        child:LinearProgressIndicator(value:(value??0)/100,color:color,minHeight:8,
          backgroundColor:const Color(0xFFE8E7EF))),
      const SizedBox(height:4),Text(subtitle,style:const TextStyle(fontSize:12,color:Colors.black54))]));
  }
  @override
  Widget build(BuildContext context){
    final scored=submissions.where((x)=>x['graded']==true&&x['score']!=null).toList()
      ..sort((a,b)=>label(a,'submitted_at').compareTo(label(b,'submitted_at')));
    final avg=average(submissions);
    final pending=submissions.where((x)=>x['graded']==false).length;
    final weak=<String>[];
    for(final sec in sections){
      final st=tasks.where((t)=>t['section_id']==sec['id']).toList();
      final n=average(forTasks(st));if(n!=null&&n<60)weak.add(label(sec,'name'));
    }
    return RefreshIndicator(onRefresh:onRefresh,child:ListView(padding:const EdgeInsets.all(18),children:[
      Text('Мои результаты',style:Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight:FontWeight.w800)),
      const SizedBox(height:14),Card(child:Padding(padding:const EdgeInsets.all(18),child:Column(
        crossAxisAlignment:CrossAxisAlignment.start,children:[
        Text(avg==null?'Нет оценок':'$avg%',style:const TextStyle(fontSize:31,fontWeight:FontWeight.w800,color:Color(0xFF29166B))),
        Text('${submissions.length} работ сдано · $pending на проверке'),
        const SizedBox(height:16),
        const Text('Динамика оценок',style:TextStyle(fontWeight:FontWeight.w800,fontSize:16)),
        const Text('Проверенные работы по времени сдачи',style:TextStyle(fontSize:12,color:Colors.black54)),
        if(scored.isEmpty)const Padding(padding:EdgeInsets.symmetric(vertical:12),child:Text(
          'График появится после первой оценки.')),
        if(scored.isNotEmpty)...[
          const SizedBox(height:12),
          SizedBox(height:110,child:CustomPaint(painter:_TrendPainter(
            scored.map((a)=>(a['score'] as num).toDouble()).toList()),child:const SizedBox.expand())),
          Row(mainAxisAlignment:MainAxisAlignment.spaceBetween,children:[
            Text(label(scored.first,'submitted_at').split('T').first,style:const TextStyle(fontSize:11)),
            Text(label(scored.last,'submitted_at').split('T').first,style:const TextStyle(fontSize:11))]),
          if(scored.length==1)const Text('Следующая оценка соединит точки линией.',
            style:TextStyle(fontSize:12,color:Colors.black54))]
      ]))),
      const SizedBox(height:12),Text('По предметам и разделам',style:Theme.of(context).textTheme.titleLarge),
      ...subjects.map((sub){
        final sec=sections.where((x)=>x['subject_id']==sub['id']).toList();
        final st=tasks.where((x)=>sec.any((y)=>y['id']==x['section_id'])).toList();
        final attempts=forTasks(st);
        return Card(margin:const EdgeInsets.only(top:11),child:ExpansionTile(
          title:Text(label(sub,'name'),style:const TextStyle(fontWeight:FontWeight.w700)),
          subtitle:Text('${attempts.length}/${st.length} заданий выполнено'),
          trailing:Text(average(attempts)==null?'—':'${average(attempts)}%'),
          childrenPadding:const EdgeInsets.fromLTRB(16,0,16,14),children:[
            ...sec.map((x){final ts=st.where((t)=>t['section_id']==x['id']).toList();
              final results=forTasks(ts);return bar(label(x,'name'),average(results),
                '${results.length}/${ts.length} заданий');}),
          ]));
      }),
      const SizedBox(height:18),Text('Что повторить',style:Theme.of(context).textTheme.titleLarge),
      Card(child:Padding(padding:const EdgeInsets.all(16),child:Text(weak.isNotEmpty?
        'Вернитесь к теории разделов: ${weak.join(', ')}. Затем решите новые задания и обсудите ошибки с преподавателем.':
        scored.isEmpty?'Пройдите первое задание. После проверки появятся рекомендации по разделам.':
        'Продолжайте практику. Разделов с оценкой ниже 60% сейчас нет.'))),
      const Padding(padding:EdgeInsets.symmetric(vertical:10),child:Text(
        'Рекомендации основаны на оценках. Работы без оценки не учитываются в среднем балле.',
        style:TextStyle(fontSize:12,color:Colors.black54))),
      const SizedBox(height:12),Text('История оценок',style:TextStyle(fontSize:18,fontWeight:FontWeight.w800)),
      ...submissions.map((a){
        final t=tasks.where((x)=>x['id']==a['task_id']).firstOrNull;
        return Card(child:ListTile(title:Text(t==null?'Задание из архива':label(t,'title')),
          subtitle:Text(label(a,'submitted_at').length>16?
            label(a,'submitted_at').replaceFirst('T',' ').substring(0,16):
            label(a,'submitted_at')),
          trailing:Text(a['graded']==true?'${a['score']}%':'На проверке')));
      })
    ]));
  }
}
class _TrendPainter extends CustomPainter{
  final List<double> scores;
  _TrendPainter(this.scores);
  @override
  void paint(Canvas canvas,Size size){
    if(scores.isEmpty)return;
    final grid=Paint()..color=const Color(0xFFE8E3F0)..strokeWidth=1;
    for(final value in [0.0,0.5,1.0]){
      final y=size.height*(1-value);
      canvas.drawLine(Offset(0,y),Offset(size.width,y),grid);
    }
    final paint=Paint()..color=const Color(0xFF542DB4)..strokeWidth=3
      ..style=PaintingStyle.stroke..strokeCap=StrokeCap.round;
    final path=Path();
    for(var i=0;i<scores.length;i++){
      final x=scores.length==1?size.width/2:i*size.width/(scores.length-1);
      final y=size.height-(scores[i].clamp(0,100)*size.height/100);
      if(i==0)path.moveTo(x,y);else path.lineTo(x,y);
    }
    if(scores.length>1)canvas.drawPath(path,paint);
    final dot=Paint()..color=const Color(0xFF2A9D71);
    for(var i=0;i<scores.length;i++)canvas.drawCircle(Offset(scores.length==1?size.width/2:i*size.width/(scores.length-1),
      size.height-(scores[i].clamp(0,100)*size.height/100)),3,dot);
  }
  @override
  bool shouldRepaint(covariant _TrendPainter old)=>
    old.scores.length!=scores.length||
    List.generate(scores.length,(i)=>i).any((i)=>old.scores[i]!=scores[i]);
}
