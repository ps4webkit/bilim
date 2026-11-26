-- OPTIONAL example for a NEW project. Replace the two email addresses first.
-- Run after 001_college.sql and after creating these users in Authentication > Users.
do $$
declare teacher uuid; learner uuid; ay uuid; sp uuid; grp uuid; subj uuid;
  sec uuid; quiz uuid; question uuid;
begin
  select id into teacher from auth.users where email='teacher@example.com';
  select id into learner from auth.users where email='student@example.com';
  if teacher is null or learner is null then raise exception 'Create teacher and student in Authentication > Users first'; end if;
  update public.profiles set role='teacher',full_name='Преподаватель' where id=teacher;
  update public.profiles set full_name='Первый студент' where id=learner;
  insert into public.academic_years(label,owner_id) values('2026–2027',teacher) returning id into ay;
  insert into public.specialties(code,name,owner_id) values('07130100','Электрооборудование',teacher) returning id into sp;
  insert into public.groups(name,year_id,specialty_id,owner_id)
  values('3Э15',ay,sp,teacher) returning id into grp;
  update public.profiles set group_id=grp where id=learner;
  insert into public.subjects(name,group_id,created_by) values('Электротехника',grp,teacher) returning id into subj;
  insert into public.subject_teachers(subject_id,teacher_id) values(subj,teacher);
  insert into public.sections(name,subject_id,sort_order) values('Силовые трансформаторы',subj,1) returning id into sec;
  insert into public.materials(section_id,title,body,created_by) values(sec,'Устройство трансформатора',
    'Трансформатор преобразует переменное напряжение. Изучите магнитопровод, обмотки, изоляцию и охлаждение.',teacher);
  insert into public.tasks(section_id,title,kind,status,created_by)
    values(sec,'Проверка знаний: трансформатор','quiz','published',teacher) returning id into quiz;
  insert into public.task_questions(task_id,position,prompt,options)
    values(quiz,0,'Какой принцип лежит в основе работы трансформатора?',
      '["Электромагнитная индукция","Теплопроводность","Электролиз"]'::jsonb) returning id into question;
  insert into public.task_answer_keys(question_id,correct_index) values(question,0);
end $$;
